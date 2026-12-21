// src/services/contractInvoiceGenerator.ts
// Genererar fakturaplan för avtalskunder: beräknar vilka invoices som ska finnas
// baserat på avtalstid, frekvens och årspremie, och applicerar diff mot befintliga.
// Event-driven: anropas från BillingSettingsModal, avtalskartan, uppsägningsflöde
// och cron.
//
// Avtalskartan som motor (fas 2, docs/avtalskarta-motor-plan.md):
//   * Periodmatematiken bor i src/shared/contractPlanner.ts och delas med cronen.
//   * Beloppet per period kommer ur premietrappan (contract_premium_events);
//     annual_value är fallback.
//   * § 4-raderna (billing_model = premium) på avtalets EGET innehåll blir
//     fakturarader, för alla riktiga avtal, inte bara importcontainrar.
//   * § 5-rader "per styck och år" blir egna rader (line_kind equipment_annual).
//   * Samlad faktura (gemet): en faktura per period för kunden, en rad per
//     avtal, invoice_items.contract_id pekar på avtalet, invoices.contract_id
//     är null och is_consolidated = true.
//   * Riktiga avtal får ALDRIG automatisk "betald historik". En period som
//     redan passerat utan faktura visas som 'uncovered' (importera från
//     Fortnox). Synth-avtal (kunder utan avtalsrad) behåller dagens beteende.
//   * Fakturadatum = periodstart minus ledtid (DEFAULT_INVOICE_LEAD_DAYS), så
//     fakturan är betald innan kundens nya avtalsår börjar. Månadsfakturor
//     har fakturadatum periodstart (contractPlanner, sedan 3.120.0).
//     Planera fakturor skapar alla perioder i bindningsfönstret direkt;
//     bara nattjobbet väntar på skapandedagen (isDueForCreation).

import { supabase } from '../lib/supabase'
import { ImportedCustomerContractService } from './importedCustomerContractService'
import { PaymentTermsService } from './paymentTermsService'
import { InvoiceService } from './invoiceService'
import { ContractInvoiceImportService } from './contractInvoiceImportService'
import { ContractScopeService } from './contractScopeService'
import { ContractService, isSyntheticContract } from './contractService'
import { resolveOrganizationNumber } from '../utils/multisiteHelpers'
import { SiteHierarchyService } from './siteHierarchyService'
import { adhocInvoiceParty, resolveSiteMarking } from '../shared/siteHierarchy'
import {
  buildConsolidatedInvoiceNotes,
  buildContractInvoiceNotes,
  buildContractInvoiceRows,
  consolidatedInvoiceMarking,
  contractSourcesFromRows,
  CONTRACT_SOURCE_ITEM_COLUMNS,
  CONTRACT_SOURCE_PART_COLUMNS,
  periodLabel,
  premiumLabel,
  toInvoiceItemRows,
  type ContractPartSource,
  type ContractSourceItemRow,
  type ContractSourceLedgerRow,
  type ContractSourceStepRow,
  type ContractServiceItem,
  type InvoiceRowSpec,
} from '../shared/contractInvoiceRows'
import { addonInvoicePeriod, matchInvoiceAddonLines, type AddonCaseRow } from '../shared/invoiceAddonLines'
import { addonDraftEntriesToApply } from '../shared/addonAutoDecision'
import type { ContractWithBilling } from '../types/database'
import {
  buildGapDiff,
  computeAddonPlanV2,
  decorateV2Period,
  dedupeLockedWithoutPlan,
  existingByMarkingGroup,
  isAddonRulesV2,
  planGapGroups,
  planIndexSlots,
  bucketKeyColumn,
  type AddonPlanV2,
  type CoverageRange,
  type GapCandidate,
} from '../shared/addonPlanV2'
import { markingKey, markingKeyColumn } from '../shared/addonMarking'
import { INDEX_CONTRACT_COLUMNS, INDEX_STEP_COLUMNS, type IndexContractRow } from '../shared/contractIndexLoader'
import { addonUpliftDays, upliftAddonItems, virtualUpliftRows, withVirtualIndexStep, type IndexStepLike } from '../shared/contractIndexation'
import { draftSignatureReady, loadAddonUplifts, replaceContractDraftRows, runDraftSync, signatureFields } from '../shared/contractDraftSyncRunner'
import { handEditedBySignature, type DraftSyncAction } from '../shared/contractDraftSync'
import { ContractIndexService } from './contractIndexService'
import { loadAddonV2Inputs } from '../shared/addonV2Loader'
import { blockedGroupSlots, blockedSlotKey, GROUP_BLOCKED_REASON, type AddonBillingGroup, type IndexSlot } from '../shared/addonBillingGroups'
import {
  buildContractDiff,
  consolidationGroupKey,
  EDITABLE_STATUSES,
  isAutoDeletable,
  LOCKED_STATUSES,
  matchModeFor,
  periodOverlapShare,
  SAME_PERIOD_SHARE,
  terminationDeletableIds,
  type DeletionGuardFields,
  type MatchMode,
} from '../shared/contractInvoiceMatch'

import {
  computePlannedEquipmentPeriods,
  computePlannedMonthlyEquipmentPeriods,
  computePlannedPeriods,
  computeTerminationCutoff,
  type ContractInvoiceKind,
  type EquipmentInvoiceMode,
  parseLocalDate,
  periodDivisor,
  toLocalIsoDate,
  todayLocal,
  DEFAULT_INVOICE_LEAD_DAYS,
  type BillingFrequency,
  type EquipmentLine,
  type PlannedPeriod,
  type PlanningContract,
  type PremiumStep,
} from '../shared/contractPlanner'

/** Kolumnerna som raderingsspärren (isAutoDeletable) läser. */
const DELETION_GUARD_COLUMNS = 'id, status, billing_period_start, fortnox_document_number, is_historical, invoice_number'
type GuardRow = DeletionGuardFields & { id: string; billing_period_start: string | null }

export type { BillingFrequency } from '../shared/contractPlanner'
// Radtyperna bor i src/shared/contractInvoiceRows.ts (delas med signeringen server-side)
export type { InvoiceLineKind, InvoiceRowSpec } from '../shared/contractInvoiceRows'

/** En planerad faktura: en period med belopp. Fälten från PlannedPeriod plus etikett. */
export type PlannedInvoice = PlannedPeriod

// Publika actions visas i preview, _historical-actions filtreras bort där
// men räknas i summary.
export type BillingPlanAction =
  | 'keep'
  | 'create'
  | 'update'
  | 'delete'
  | 'locked'
  | 'create-historical'
  | 'backfill-historical-paid'
  /** Passerad period utan faktura på ett riktigt avtal: importera från Fortnox, skapas aldrig här */
  | 'uncovered'
  /** Perioden ligger på kundens samlingsfaktura (per-avtal-planen rör den inte) */
  | 'consolidated'
  /**
   * Används inte längre (sedan 2026-10-15): förlängningsperioder kommer med i
   * planen först när sista uppsägningsdag passerat och skapas då direkt
   * (contractPlanner.bindingWindow). Kvar i typen för äldre vyer.
   */
  | 'later'
  /**
   * Fortnox-kontrollen (fortnoxPlanCheck.ts) hittade fakturan för en passerad
   * period i Fortnox med samma belopp: utkastet görs om till F-{nr}.
   */
  | 'link-fortnox'
  /** Som link-fortnox men beloppet är indexerat (0 till 8 % över planen): kopplas + indexsteg i trappan */
  | 'link-fortnox-indexed'
  /** Perioden har börjat, utkastet ligger kvar och fakturan finns inte i Fortnox: godkänn och skicka */
  | 'overdue-send'

/** En Fortnox-faktura som kan vara periodens faktura. */
export interface FortnoxCandidate {
  documentNumber: string
  invoiceDate: string
  dueDate: string | null
  finalPayDate: string | null
  /** Inkl. moms, ur fakturalistan */
  total: number
  /** Exkl. moms, uppskattad ur Total och planens momssats (listan saknar Net) */
  net: number
  balance: number
  sent: boolean
  booked: boolean
  match: 'exact' | 'indexed'
}

/** Resultatet av Fortnox-kontrollen på en planpost. */
export interface FortnoxCheckInfo {
  /** match = en träff, choose = flera träffar (användaren väljer), missing = ingen träff */
  status: 'match' | 'choose' | 'missing'
  candidates: FortnoxCandidate[]
  /** Valt Fortnox-nummer; null tills användaren valt vid flera träffar */
  chosen: string | null
  /** Åtgärden planen hade före kontrollen (återställs om användaren väljer bort alla) */
  originalAction: BillingPlanAction
  /** Beloppet träffarna jämfördes mot, exkl. moms */
  baseSubtotal: number
}

export interface BillingPlanEntry {
  action: BillingPlanAction
  /** Fakturatyp (premium om inget annat sägs) */
  kind?: ContractInvoiceKind
  planned?: PlannedInvoice
  existingId?: string
  existingStatus?: string
  existingAmount?: number
  /** Exkl. moms, samma tal som pappret visar */
  existingSubtotal?: number
  reason?: string
  /** Avtalet raden gäller (null = synth/kundnivå) */
  contractId?: string | null
  contractLabel?: string | null
  /** Färdiga fakturarader; saknas de byggs generiska rader vid apply (synth) */
  rows?: InvoiceRowSpec[]
  /** Er referens på fakturan */
  marking?: string | null
  /** Fakturans anteckning (Remarks i Fortnox) */
  notes?: string
  /** Raden hör till en samlad faktura (invoices.contract_id null, is_consolidated) */
  consolidated?: boolean
  /** Kundraden fakturan hör till: enhetens vid enhetsavtal, annars planens */
  customerId?: string
  /** Befintliga fakturans Fortnox-nummer (null = aldrig skickad till Fortnox) */
  existingFortnoxNumber?: string | null
  /** Andra redigerbara utkast för samma period (dubbletter), utan Fortnox-nummer */
  duplicateIds?: string[]
  /** Fortnox-kontrollen för passerade perioder (sätts efter grundplanen) */
  fortnox?: FortnoxCheckInfo
  /**
   * Nya tilläggsregler (steg 11): värdet som skrivs i invoices.marking_key
   * (null = ingen märkningsnyckel). undefined = gamla regler, kolumnen rörs inte.
   */
  markingKey?: string | null
  /** Posten hör till nya tilläggsregler: apply raderar sådana utkast först */
  addonRulesV2?: boolean
  /**
   * Faktureringsgrupp (2026-11-03): värdet som skrivs i
   * invoices.addon_billing_group_id. undefined = kolumnen rörs inte.
   */
  billingGroupId?: string | null
  /** Gruppens namn, för förhandsvisningen */
  billingGroupName?: string
  /**
   * Glappfaktura per ärende (2026-11-04): värdet som skrivs i invoices.case_id
   * (ärendet som satte ut stationerna). undefined = kolumnen rörs inte.
   */
  caseId?: string | null
}

export interface BillingPlan {
  customerId: string
  // Multi-kontrakt-refaktor: när planen är scopad till ett specifikt kontrakt
  // sätts contractId. För synth-kontrakt (kunder utan riktig contracts-rad)
  // är contractId null så att invoices.contract_id inte sätts.
  contractId: string | null
  contractLabel?: string | null
  /** Samlad plan för flera avtal (gemet) */
  consolidated?: boolean
  /**
   * Automatiska indexsteg som planen räknade på i minnet (de fanns inte i
   * trappan när planen räknades). apply skriver dem först och avbryter om
   * något av dem inte finns efteråt, så att inget indexerat pris skrivs utan steg.
   */
  virtualIndexSteps?: VirtualIndexStep[]
  entries: BillingPlanEntry[]
  summary: {
    create: number
    update: number
    delete: number
    locked: number
    keep: number
    historical: number // create-historical + backfill-historical-paid
    uncovered: number
    /** Förlängningsperioder som väntar på sitt fakturadatum */
    later: number
    /** Passerade perioder som finns i Fortnox och kopplas (link-fortnox + indexerade) */
    linkFortnox: number
    /** Passerade perioder med flera möjliga Fortnox-fakturor: användaren väljer */
    fortnoxChoose: number
    /** Passerade perioder som inte finns i Fortnox: godkänn och skicka */
    overdueSend: number
  }
}

export interface ApplyResult {
  createdIds: string[]
  updatedIds: string[]
  deletedIds: string[]
  historicalIds: string[]
  skippedLocked: number
  /** Passerade perioder utan faktura som väntar på Fortnox-import */
  uncovered: number
  /** Utkast/perioder som kopplats till sin Fortnox-faktura */
  linkedIds?: string[]
  /** Indexsteg som lagts i premietrappan vid indexerad koppling */
  indexedSteps?: number
  /** Kopplingar som väntar på att användaren väljer Fortnox-faktura, eller som hoppades över */
  fortnoxSkipped?: number
  /** Indexsteg som inte kunde läggas (kopplingen är ändå gjord) */
  indexErrors?: string[]
  /** Automatiska indexsteg (prisjustering enligt AKI) som lades in före fakturorna */
  autoIndexSteps?: number
  /**
   * Utkast som lämnades för att de ändrats för hand (signaturen stämmer inte).
   * Bara med apply(plan, { protectHandEdited: true }), som regenerateForCustomer använder.
   */
  handEditedIds?: string[]
}

/** Resultatet av omräkningen före sändning (refreshContractInvoiceBeforeSend). */
export interface SendRefreshResult {
  /** Raderna byttes */
  changed: boolean
  /** Fakturans rader efter omräkningen */
  items: Array<Record<string, unknown>>
  /** Nya tilläggsregler: tilläggsraderna delas till högst 50 tecken i Fortnox */
  splitAddonRows?: boolean
  /** Utkastet är ändrat för hand: skickas som det är, sändningen bör säga det */
  handEdited?: boolean
  /** Varför utkastet lämnades (hand_edited, no_plan, locked) */
  action?: DraftSyncAction
  leftReason?: string
  /** Fel i omräkningen (fakturan skickas med raderna den har) */
  errors?: string[]
}

/**
 * Minimalt subset av customer-fält som krävs för att räkna fakturaplan.
 * Används av både ContractInvoiceGenerator och BillingSettingsModal
 * (UI:t har inga kund-id-fält när man redigerar nya inställningar).
 */
export interface CustomerForPlanning {
  annual_value: number | null
  contract_start_date: string | null
  contract_end_date: string | null
  terminated_at: string | null
  billing_frequency: BillingFrequency | null
  billing_anchor_month: number | null
  billing_active: boolean | null
  notice_period_months: number | null
  /** Uppsägningens sista giltiga dag: kunden betalar till och med den */
  effective_end_date?: string | null
}

type CustomerRow = CustomerForPlanning & {
  id: string
  company_name: string
  organization_number: string | null
  billing_email: string | null
  billing_address: string | null
  billing_reference?: string | null
  contact_email: string | null
  contact_phone: string | null
  contact_address: string | null
  monthly_value: number | null
  contract_invoice_mode?: string | null
}

type ExistingInvoice = {
  id: string
  case_id?: string | null
  invoice_number?: string | null
  status: string | null
  billing_period_start: string | null
  billing_period_end: string | null
  total_amount: number
  subtotal: number
  is_historical: boolean | null
  is_consolidated?: boolean | null
  contract_id?: string | null
  invoice_type?: string | null
  contract_invoice_kind?: string | null
  marking_key?: string | null
  addon_billing_group_id?: string | null
  invoice_items?: Array<{ article_name: string | null; line_kind?: string | null; contract_id?: string | null; total_price?: number | null }> | null
  fortnox_document_number?: string | null
  has_generic_items?: boolean
  rowSignature?: string
}

/** Ett automatiskt indexsteg som planen räknat på men som inte finns i trappan än. */
export interface VirtualIndexStep {
  contractId: string
  effective_from: string
  annual_value: number
}

type ContractSources = {
  /** Det tänkta indexsteget (se loadContractSources), saknas när inget räknats in */
  virtualIndexStep?: VirtualIndexStep
  steps: PremiumStep[]
  /** Tilläggssteg i trappan med text ("Tilläggsstationer adderade …"): textrad på periodens premiefaktura */
  additionNotes: Array<{ effective_from: string; note: string }>
  premiumItems: ContractServiceItem[]
  /** § 5-rader per år och per månad (billing_model på raden) */
  equipment: EquipmentLine[]
  equipmentInvoiceMode: EquipmentInvoiceMode
  label: string | null
  invoiceReference: string | null
  diaryNumber: string | null
}

/** Underlaget för nya tilläggsregler (addon_rules = 'v2'), se loadAddonV2. */
type AddonV2Context = {
  /** invoice_marking_split_ready: en tilläggsfaktura per märkning och glappfakturor */
  split: boolean
  lines: EquipmentLine[]
  coverage: CoverageRange[]
  fallbackMarking: string | null
  plan: AddonPlanV2
  gaps: GapCandidate[]
  /** Avtalets faktureringsgrupper */
  billingGroups: AddonBillingGroup[]
  /** Gamla unika indexet borta (invoice_group_split_ready) */
  groupSplit: boolean
}

const EMPTY_SUMMARY = (): BillingPlan['summary'] => ({
  keep: 0,
  create: 0,
  update: 0,
  delete: 0,
  locked: 0,
  historical: 0,
  uncovered: 0,
  later: 0,
  linkFortnox: 0,
  fortnoxChoose: 0,
  overdueSend: 0,
})

/**
 * Ren funktion: planerade fakturor från kund- eller avtalsfält, utan trappa och
 * utrustning. Behålls för BillingSettingsModal (fakturaschemat i UI) och
 * contractAdditionService (periodberäkning). Inga DB-anrop.
 */
export function computePlannedInvoicesPure(customer: CustomerForPlanning, paymentTermsDays: number = 30): PlannedInvoice[] {
  return computePlannedPeriods(customer, { paymentTermsDays })
}

export function summarize(entries: BillingPlanEntry[]): BillingPlan['summary'] {
  return entries.reduce((acc, e) => {
    // Fortnox-kontrollen: kopplingar och perioder som saknas i Fortnox
    if (e.action === 'link-fortnox' || e.action === 'link-fortnox-indexed') {
      if (e.fortnox?.chosen) acc.linkFortnox += 1
      else acc.fortnoxChoose += 1
      return acc
    }
    if (e.action === 'overdue-send') {
      acc.overdueSend += 1
      return acc
    }
    if (e.fortnox?.status === 'missing') acc.overdueSend += 1
    if (e.action === 'create-historical' || e.action === 'backfill-historical-paid') acc.historical += 1
    else if (e.action === 'uncovered') acc.uncovered += 1
    else if (e.action === 'later') acc.later += 1
    else if (e.action === 'consolidated') acc.keep += 1
    else acc[e.action] += 1
    return acc
  }, EMPTY_SUMMARY())
}

function rowSignature(rows: Array<{ contract_id?: string | null; line_kind?: string | null; total_price?: number | null }>): string {
  return rows
    .map((r) => `${r.contract_id ?? ''}|${r.line_kind ?? ''}|${Math.round(Number(r.total_price ?? 0) * 100)}`)
    .sort()
    .join(';')
}

export class ContractInvoiceGenerator {
  /**
   * Skapa fakturaplan för en kund. Returnerar diff mot befintliga invoices.
   *
   * Behålls för äldre anropare: returnerar planen för kundens FÖRSTA avtal
   * (display_order). Använd planCombinedForCustomer för alla avtal och för
   * samlad faktura.
   */
  static async planForCustomer(customerId: string): Promise<BillingPlan> {
    const contracts = await ContractService.getActiveContracts(customerId)
    if (contracts.length === 0) {
      return { customerId, contractId: null, entries: [], summary: EMPTY_SUMMARY() }
    }
    return this.planForContract(contracts[0], { customerId })
  }

  /**
   * Fakturaplaner för ALLA aktiva kontrakt på en kund, en plan per avtal.
   */
  static async planAllForCustomer(customerId: string): Promise<BillingPlan[]> {
    const contracts = await this.liveContractsForFamily(customerId)
    // Avtalen planeras parallellt (oberoende av varandra, samma ordning ut).
    // Enhetsavtal faktureras på sin egen kundrad: planen (och fakturan)
    // hör till enheten, inte till huvudkontoret.
    return Promise.all(contracts.map((contract) => this.planForContract(contract, { customerId: contract.customer_id ?? customerId })))
  }

  /**
   * Levande avtal för kunden OCH dess enheter. Huddinge Pastorat har sina tre
   * avtal på enheterna (enhetsavtal), så en sökning enbart på huvudkontorets
   * customer_id gav noll avtal och "Fakturorna stämmer redan med avtalen".
   */
  private static async liveContractsForFamily(customerId: string): Promise<ContractWithBilling[]> {
    const { data: unitRows } = await supabase.from('customers').select('id').eq('parent_customer_id', customerId)
    const unitIds = (unitRows ?? []).map((u) => (u as { id: string }).id)
    // Kundens och alla enheters avtal i en läsning (förut två frågor per
    // enhet: WBAB:s 53 enheter gav över hundra anrop per plan)
    const byCustomer = await ContractService.getActiveContractsForCustomers([customerId, ...unitIds])
    const own = byCustomer.get(customerId) ?? []
    if (unitIds.length === 0) return own

    const seen = new Set(own.map((c) => c.id))
    const all = [...own]
    // Enheternas avtal gås igenom i samma ordning som förut
    const perUnit = unitIds.map((unitId) => byCustomer.get(unitId) ?? [])
    for (const unitContracts of perUnit) {
      for (const c of unitContracts) {
        // Synth-avtal från en enhets kundrad är inte ett eget avtal att
        // fakturera när huvudkontoret redan har riktiga avtal.
        if (isSyntheticContract(c) && own.some((o) => !isSyntheticContract(o))) continue
        if (seen.has(c.id)) continue
        seen.add(c.id)
        all.push(c)
      }
    }
    return all
  }

  /**
   * Planer enligt kundens faktureringsläge (gemet): samlad faktura när
   * customers.contract_invoice_mode = 'consolidated' och kunden har flera
   * riktiga avtal som delar frekvens och ankarmånad, annars en plan per avtal.
   */
  static async planCombinedForCustomer(customerId: string): Promise<BillingPlan[]> {
    const { data: customer } = await supabase
      .from('customers')
      .select('contract_invoice_mode')
      .eq('id', customerId)
      .maybeSingle()
    const mode = (customer as { contract_invoice_mode?: string | null } | null)?.contract_invoice_mode ?? 'per_contract'
    if (mode === 'consolidated') return this.planConsolidatedForCustomer(customerId)
    return this.planAllForCustomer(customerId)
  }

  /** Senaste delade planen per kund (planCombinedShared) */
  private static delade = new Map<string, { at: number; fresh: boolean; promise: Promise<BillingPlan[]> }>()

  /**
   * planCombinedForCustomer delad mellan vyer som visar samma kund (kundkortets
   * kommande fakturor och avtalets inställningsgrupper i flera avsnitt).
   * Planeraren läser många tabeller och synkar tilläggsraderna före varje
   * plan; samma plan räknad parallellt flera gånger gav statement timeout.
   *
   * - Utan fresh: en plan som räknas eller räknats de senaste maxAgeMs (60 s)
   *   återanvänds. Används när en vy monteras.
   * - fresh: räknar om (efter en ändring). Vyer som räknar om i samma
   *   ögonblick (inom 1 s) delar körningen. Den nya planen blir den delade.
   *
   * Planerna får inte ändras av anroparen (mergePlans gör nya listor).
   */
  static planCombinedShared(customerId: string, opts: { fresh?: boolean; maxAgeMs?: number } = {}): Promise<BillingPlan[]> {
    const now = Date.now()
    const hit = this.delade.get(customerId)
    if (hit) {
      const age = now - hit.at
      if (!opts.fresh && age < (opts.maxAgeMs ?? 60000)) return hit.promise
      if (opts.fresh && hit.fresh && age < 1000) return hit.promise
    }
    const promise = this.planCombinedForCustomer(customerId)
    const entry = { at: now, fresh: !!opts.fresh, promise }
    this.delade.set(customerId, entry)
    // Ett fel delas inte vidare: nästa anrop räknar om
    promise.catch(() => {
      if (this.delade.get(customerId) === entry) this.delade.delete(customerId)
    })
    return promise
  }

  /** Slå ihop flera planer till en för förhandsvisning. Apply klarar den ihopslagna planen. */
  static mergePlans(customerId: string, plans: BillingPlan[]): BillingPlan {
    const entries = plans.flatMap((p) =>
      p.entries.map((e) => ({
        ...e,
        contractId: e.contractId ?? p.contractId,
        contractLabel: e.contractLabel ?? p.contractLabel ?? null,
        consolidated: e.consolidated ?? p.consolidated ?? false,
        // Enhetsavtalets faktura hör till enheten: den ihopslagna planen bär
        // huvudkundens id, så varje post måste minnas sin egen kundrad.
        customerId: e.customerId ?? p.customerId,
      }))
    )
    entries.sort((a, b) => (a.planned?.periodStart ?? '').localeCompare(b.planned?.periodStart ?? ''))
    return {
      customerId,
      contractId: plans.length === 1 ? plans[0].contractId : null,
      consolidated: plans.some((p) => p.consolidated),
      virtualIndexSteps: plans.flatMap((p) => p.virtualIndexSteps ?? []),
      entries,
      summary: summarize(entries),
    }
  }

  /**
   * Skapa fakturaplan för ett enskilt kontrakt. Diff:fas mot invoices för det
   * specifika contract_id (eller, för synth-kontrakt, alla contract-invoices
   * på kunden, vilket motsvarar dagens beteende).
   */
  static async planForContract(
    contractOrId: string | ContractWithBilling,
    opts?: { customerId?: string }
  ): Promise<BillingPlan> {
    const contract =
      typeof contractOrId === 'string' ? await ContractService.getContractWithBillingById(contractOrId) : contractOrId

    if (!contract) throw new Error('Kontrakt hittades inte')
    if (!contract.customer_id) throw new Error('Kontrakt saknar customer_id')

    const customerId = opts?.customerId ?? contract.customer_id
    const isSynth = isSyntheticContract(contract)

    // Synth-avtal: kundradens fält, ingen trappa, generiska rader (eller
    // importcontainerns § 4-rader via legacy-vägen).
    if (isSynth) {
      const [paymentTermsDays, existing] = await Promise.all([PaymentTermsService.getDays('contract'), this.loadExisting(customerId, null)])
      const planned = computePlannedPeriods(contract as PlanningContract, { paymentTermsDays })
      const entries = this.buildDiff(planned, existing, { real: false })
      return { customerId, contractId: null, entries, summary: summarize(entries) }
    }

    // Oberoende läsningar parallellt (kommande fakturor i kundkortet väntar på dem)
    const [paymentTermsDays, sources, billingCustomer, existing, consolidatedInvoices] = await Promise.all([
      PaymentTermsService.getDays('contract'),
      this.loadContractSources(contract.id),
      this.loadCustomer(customerId),
      this.loadExisting(customerId, contract.id, { kind: 'premium' }),
      this.loadConsolidatedPeriodsForContract(customerId, contract.id),
    ])
    const marking = sources.invoiceReference ?? billingCustomer.billing_reference ?? null
    // Nya tilläggsregler (steg 11) bara när avtalet har addon_rules = 'v2'
    const v2 = isAddonRulesV2(contract) ? await this.loadAddonV2(contract, sources, paymentTermsDays, marking) : null
    const planned = this.premiumPeriodsFor(contract, sources, paymentTermsDays, v2)
    // Exakt avtalsdag matchar på datumöverlapp, övriga på månad (steg 7)
    const mode = matchModeFor(contract)

    const entries: BillingPlanEntry[] = this.buildDiff(planned, existing, { real: true, consolidatedInvoices, mode }).map((e) => {
      if (!e.planned) return { ...e, kind: 'premium' as const, contractId: contract.id, contractLabel: sources.label }
      return {
        ...e,
        kind: 'premium' as const,
        contractId: contract.id,
        contractLabel: sources.label,
        rows: this.buildRowsForContract(contract.id, sources, e.planned, contract.billing_frequency as BillingFrequency | null),
        marking,
        notes: this.buildNotes(e.planned, sources.label, sources.diaryNumber),
      }
    })

    // Egna fakturor för tillägg: per år (när avtalet fakturerar utrustning
    // separat) och per månad (alltid egna månadsfakturor). Diffen görs per typ.
    entries.push(
      ...(v2
        ? await this.planEquipmentEntriesV2(contract, sources, customerId, marking, v2)
        : await this.planEquipmentEntries(contract, sources, customerId, paymentTermsDays, marking))
    )
    entries.sort((a, b) => (a.planned?.periodStart ?? '').localeCompare(b.planned?.periodStart ?? ''))

    return {
      customerId,
      contractId: contract.id,
      contractLabel: sources.label,
      ...(sources.virtualIndexStep ? { virtualIndexSteps: [sources.virtualIndexStep] } : {}),
      entries,
      summary: summarize(entries),
    }
  }

  /**
   * Planposter för egna tilläggsfakturor (kind equipment / equipment_monthly)
   * på ett riktigt avtal. Tom lista när avtalet varken fakturerar utrustning
   * separat eller har per månad-rader.
   */
  private static async planEquipmentEntries(
    contract: ContractWithBilling,
    sources: ContractSources,
    customerId: string,
    paymentTermsDays: number,
    marking: string | null
  ): Promise<BillingPlanEntry[]> {
    const out: BillingPlanEntry[] = []
    const freq = contract.billing_frequency as BillingFrequency | null
    const mode = matchModeFor(contract)
    // Tilläggsfakturor är alltid en per avtal. consolidated sätts uttryckligen
    // till false: mergePlans ärver annars gruppens samlingsflagga, och då
    // sparas fakturan utan contract_id och krockar på invoices_consolidated_period_key.
    const decorate = (e: BillingPlanEntry, kind: ContractInvoiceKind): BillingPlanEntry => {
      if (!e.planned) return { ...e, kind, contractId: contract.id, contractLabel: sources.label, consolidated: false }
      return {
        ...e,
        kind,
        contractId: contract.id,
        contractLabel: sources.label,
        consolidated: false,
        rows: this.buildRowsForContract(contract.id, sources, e.planned, freq),
        marking,
        notes: this.buildNotes(e.planned, sources.label, sources.diaryNumber),
      }
    }
    // Båda typernas befintliga fakturor läses parallellt
    const [existingEquipment, existingMonthly] = await Promise.all([
      sources.equipmentInvoiceMode === 'separate' ? this.loadExisting(customerId, contract.id, { kind: 'equipment' }) : Promise.resolve([]),
      this.loadExisting(customerId, contract.id, { kind: 'equipment_monthly' }),
    ])
    if (sources.equipmentInvoiceMode === 'separate') {
      const planned = computePlannedEquipmentPeriods(contract as PlanningContract, {
        paymentTermsDays,
        steps: sources.steps,
        equipment: sources.equipment,
        leadDays: DEFAULT_INVOICE_LEAD_DAYS,
        window: 'binding',
      })
      out.push(...this.buildDiff(planned, existingEquipment, { real: true, mode }).map((e) => decorate(e, 'equipment')))
    }
    const monthly = computePlannedMonthlyEquipmentPeriods(contract as PlanningContract, {
      paymentTermsDays,
      equipment: sources.equipment,
      window: 'binding',
    })
    if (monthly.length > 0 || existingMonthly.length > 0) {
      out.push(...this.buildDiff(monthly, existingMonthly, { real: true, mode }).map((e) => decorate(e, 'equipment_monthly')))
    }
    return out
  }

  /**
   * Premieperioderna för ett avtal. Gamla tilläggsregler: som förut (§ 6 per
   * år på egna fakturor). Nya tilläggsregler med månadspremie: tilläggen
   * ligger på månadsfakturan med enhetens namn och periodens stationer.
   */
  private static premiumPeriodsFor(
    contract: ContractWithBilling,
    sources: ContractSources,
    paymentTermsDays: number,
    v2: AddonV2Context | null
  ): PlannedPeriod[] {
    const withPremium = v2?.plan.cadence === 'with_premium'
    const planned = computePlannedPeriods(contract as PlanningContract, {
      paymentTermsDays,
      steps: sources.steps,
      equipment: withPremium ? v2!.plan.premiumEquipment : v2 ? [] : sources.equipment,
      leadDays: DEFAULT_INVOICE_LEAD_DAYS,
      equipmentMode: withPremium ? 'with_premium' : v2 ? 'separate' : sources.equipmentInvoiceMode,
      // Nuvarande bindningstid; nästa bindningsperiod först när sista
      // uppsägningsdag passerat (samma regel som signeringen och cronen).
      window: 'binding',
    })
    if (!withPremium) return planned
    return planned.map((p) => decorateV2Period(p, v2!.plan.premiumEquipment, v2!.coverage, v2!.fallbackMarking))
  }

  /**
   * Underlaget för nya tilläggsregler (steg 11): enheternas namn och
   * referenskoder på § 6-raderna, stationernas täckning, glappen (SQL
   * addon_gap_candidates) och om databasen tar tilläggsfakturor per märkning
   * (invoice_marking_split_ready, falsk tills drop-raderna från steg 5 körts).
   */
  private static async loadAddonV2(
    contract: ContractWithBilling,
    sources: ContractSources,
    paymentTermsDays: number,
    fallbackMarking: string | null
  ): Promise<AddonV2Context> {
    const inputs = await loadAddonV2Inputs(supabase, {
      contractId: contract.id,
      contractCustomerId: contract.customer_id as string,
      invoiceReference: sources.invoiceReference,
      lines: sources.equipment,
    })
    if (inputs.gapError) console.warn('[ContractInvoiceGenerator] Glappen kunde inte läsas:', inputs.gapError)
    const plan = computeAddonPlanV2(contract as PlanningContract, inputs.lines, {
      paymentTermsDays,
      steps: sources.steps,
      leadDays: DEFAULT_INVOICE_LEAD_DAYS,
      window: 'binding',
      split: inputs.split,
      fallbackMarking,
      coverage: inputs.coverage,
      billingGroups: inputs.billingGroups,
    })
    return {
      split: inputs.split,
      lines: inputs.lines,
      coverage: inputs.coverage,
      fallbackMarking,
      plan,
      gaps: inputs.gaps,
      billingGroups: inputs.billingGroups,
      groupSplit: inputs.groupSplit,
    }
  }

  /**
   * Tilläggsfakturor med nya tilläggsregler: en per märkning och period
   * (eller en per period med märkning per rad så länge databasen inte tar
   * flera), plus glappfakturor. § 6-rader per månad (addonCadenceFor =
   * monthly) får egna månadsfakturor (kind equipment_monthly) som diffas som
   * vanligt: utkast behålls, uppdateras, skapas eller raderas, låsta lämnas.
   */
  private static async planEquipmentEntriesV2(
    contract: ContractWithBilling,
    sources: ContractSources,
    customerId: string,
    marking: string | null,
    v2: AddonV2Context
  ): Promise<BillingPlanEntry[]> {
    const mode = matchModeFor(contract)
    const out: BillingPlanEntry[] = []
    const namesOf = (rows: Array<{ article_name: string | null }>) => rows.map((r) => r.article_name ?? '').sort().join('|')
    const decorate = (
      e: BillingPlanEntry,
      kind: ContractInvoiceKind,
      groupMarking: string | null,
      key: string | null,
      existingById: Map<string, ExistingInvoice>
    ): BillingPlanEntry => {
      const base = { ...e, kind, contractId: contract.id, contractLabel: sources.label, consolidated: false, addonRulesV2: true }
      if (!e.planned) return base
      const rows = this.buildRowsForContract(contract.id, sources, e.planned, contract.billing_frequency as BillingFrequency | null)
      const snapped = e.planned.equipmentRows.filter((r) => r.billing_start_snapped)
      let action = e.action
      // Samma belopp men nya rader (enhetens namn, andra stationer): uppdatera
      if (action === 'keep' && e.existingId) {
        const ex = existingById.get(e.existingId)
        if (ex && namesOf(ex.invoice_items ?? []) !== namesOf(rows)) action = 'update'
      }
      return {
        ...base,
        action,
        rows,
        marking: groupMarking,
        markingKey: key,
        notes: this.buildNotes(e.planned, sources.label, sources.diaryNumber),
        ...(snapped.length && !e.reason
          ? { reason: `§ 6-raden börjar ${snapped[0].billing_start_snapped}, tas med från periodstart ${e.planned.periodStart}` }
          : {}),
      }
    }

    // Egna tilläggsfakturor per märkning
    // Faktureringsgrupper: fakturor med grupp diffas i gruppens hinkar nedan
    const loadedEq = await this.loadExisting(customerId, contract.id, { kind: 'equipment' })
    const loadedMonthly = await this.loadExisting(customerId, contract.id, { kind: 'equipment_monthly' })
    if (v2.plan.cadence !== 'with_premium' || v2.plan.groups.length > 0) {
      const existing = loadedEq.filter((e) => !e.addon_billing_group_id)
      const existingById = new Map(existing.map((e) => [e.id, e]))
      const byKey = existingByMarkingGroup(
        v2.plan.groups.map((g) => g.markingKey),
        v2.split ? existing : existing.map((e) => ({ ...e, marking_key: null }))
      )
      const groupEntries: BillingPlanEntry[] = []
      for (const [key, list] of byKey) {
        const g = v2.plan.groups.find((x) => x.markingKey === key)
        const groupMarking = g ? g.marking : (list.find((x) => x.marking_key)?.marking_key ?? marking)
        const keyColumn = v2.split ? markingKeyColumn(groupMarking ?? key) : null
        groupEntries.push(
          ...this.buildDiff(g?.periods ?? [], list as ExistingInvoice[], { real: true, mode }).map((e) =>
            decorate(e, 'equipment', groupMarking, keyColumn, existingById)
          )
        )
      }
      out.push(...dedupeLockedWithoutPlan(groupEntries))
    }

    // Månadsfakturor för tillägg per månad (steg 0). Utan sådana rader blir
    // planen tom och gamla utkast raderas som förut.
    const existingMonthly = loadedMonthly.filter((e) => !e.addon_billing_group_id)
    if (v2.plan.monthly.length > 0 || existingMonthly.length > 0) {
      const byId = new Map(existingMonthly.map((e) => [e.id, e]))
      out.push(
        ...this.buildDiff(v2.plan.monthly, existingMonthly, { real: true, mode }).map((e) =>
          decorate(e, 'equipment_monthly', marking, null, byId)
        )
      )
    }

    // Faktureringsgrupper: en diff per grupp, fakturatyp och märkning
    const groupedExisting = [...loadedEq, ...loadedMonthly].filter((e) => !!e.addon_billing_group_id)
    if (v2.plan.groupBuckets.length > 0 || groupedExisting.length > 0) {
      const existingSlots: IndexSlot[] = [...loadedEq, ...loadedMonthly]
        .filter((e) => !!e.billing_period_start && e.invoice_type === 'contract' && !(e.invoice_number ?? '').startsWith('F-'))
        .map((e) => ({
          kind: e.contract_invoice_kind ?? 'equipment',
          start: e.billing_period_start as string,
          key: e.marking_key ?? '',
          groupId: e.addon_billing_group_id ?? null,
        }))
      const blocked = blockedGroupSlots(planIndexSlots(v2.plan, v2.split), existingSlots, v2.groupSplit)
      const groupIds = [...new Set([...v2.plan.groupBuckets.map((b) => b.billingGroupId), ...groupedExisting.map((e) => e.addon_billing_group_id as string)])].sort()
      for (const gid of groupIds) {
        const name = v2.billingGroups.find((g) => g.id === gid)?.name ?? 'Borttagen grupp'
        for (const kind of ['equipment', 'equipment_monthly'] as const) {
          const buckets = v2.plan.groupBuckets.filter((b) => b.billingGroupId === gid && b.kind === kind)
          const ex = groupedExisting.filter((e) => e.addon_billing_group_id === gid && (e.contract_invoice_kind ?? 'equipment') === kind)
          if (buckets.length === 0 && ex.length === 0) continue
          const byId = new Map(ex.map((e) => [e.id, e]))
          const byKey = existingByMarkingGroup(
            buckets.map((b) => b.markingKey),
            v2.split ? ex : ex.map((e) => ({ ...e, marking_key: null }))
          )
          const entries: BillingPlanEntry[] = []
          for (const [key, list] of byKey) {
            const b = buckets.find((x) => x.markingKey === key)
            const bMarking = b ? b.marking : (list.find((x) => x.marking_key)?.marking_key ?? marking)
            const keyColumn = b ? bucketKeyColumn(b, v2.split) : v2.split ? markingKeyColumn(bMarking ?? key) : null
            for (const e of this.buildDiff(b?.periods ?? [], list as ExistingInvoice[], { real: true, mode })) {
              const entry: BillingPlanEntry = { ...decorate(e, kind, bMarking, keyColumn, byId), billingGroupId: gid, billingGroupName: name }
              if (entry.action === 'create' && entry.planned && blocked.has(blockedSlotKey(gid, kind, entry.planned.periodStart, keyColumn))) {
                entry.action = 'later'
                entry.reason = GROUP_BLOCKED_REASON
              }
              entries.push(entry)
            }
          }
          out.push(...dedupeLockedWithoutPlan(entries))
        }
      }
    }

    // Glappfakturor
    if (v2.gaps.length > 0) {
      const markingByKey = new Map<string, string | null>()
      for (const l of v2.lines) markingByKey.set(markingKey(l.marking ?? null), l.marking ?? null)
      for (const g of v2.billingGroups) if (g.marking?.trim()) markingByKey.set(markingKey(g.marking), g.marking.trim())
      const codeFor = (unitId: string, typeId: string | null) =>
        v2.lines.find((l) => l.site_customer_id === unitId && (l.station_type_id ?? null) === typeId)?.code ?? null
      const groups = planGapGroups(
        v2.gaps.map((g) => (v2.split ? g : { ...g, marking_key: '' })),
        {
          today: toLocalIsoDate(todayLocal()),
          paymentTermsDays: await PaymentTermsService.getDays('contract'),
          markingFor: (k) => (v2.split ? (markingByKey.get(k) ?? (k || null)) : marking),
          codeFor,
        }
      )
      if (!v2.split) {
        for (const g of groups) {
          out.push({
            action: 'later',
            kind: 'equipment_gap',
            planned: g.period,
            contractId: contract.id,
            contractLabel: sources.label,
            consolidated: false,
            addonRulesV2: true,
            reason:
              'Glappfaktura för tilläggsstationer. Skapas först när databasändringen för fakturatypen (steg 5) är körd.',
          })
        }
      } else {
        const existingGap = await this.loadExisting(customerId, contract.id, { kind: 'equipment_gap' })
        const byId = new Map(existingGap.map((e) => [e.id, e]))
        for (const e of buildGapDiff(groups, existingGap)) {
          const groupMarking = e.gap ? e.gap.marking : marking
          const entry = decorate(e, 'equipment_gap', groupMarking, e.gap ? markingKeyColumn(e.gap.markingKey) : null, byId)
          // Ärendet som satte ut stationerna: märkning, arbetsorder och adress vid sändning
          if (e.gap?.caseId) entry.caseId = e.gap.caseId
          if (e.gap?.billingGroupId) {
            entry.billingGroupId = e.gap.billingGroupId
            entry.billingGroupName = v2.billingGroups.find((g) => g.id === e.gap!.billingGroupId)?.name
          }
          if (e.gap?.missingPrice.length) entry.reason = `${e.gap.missingPrice.length} stationer saknar årspris och är inte med`
          out.push(entry)
        }
      }
    }
    return out
  }

  /**
   * Planera om en enskild avtalsfaktura före sändning till Fortnox:
   * debiteringstillfället är sändningen, så antalet tilläggsstationer,
   * utrustningsraderna och årets indexsteg ska spegla läget just då. Samma
   * rutin som nattjobbet (runDraftSync): bara redigerbara utkast utan
   * Fortnox-nummer, även samlade fakturor. Ett utkast som ändrats för hand
   * räknas inte om: det skickas som det är och handEdited säger det, så att
   * sändningen kan tala om det. Returnerar de aktuella raderna.
   */
  static async refreshContractInvoiceBeforeSend(invoiceId: string): Promise<SendRefreshResult> {
    const { data: inv } = await supabase
      .from('invoices')
      .select('id, invoice_type, contract_id, customer_id, status, is_consolidated')
      .eq('id', invoiceId)
      .maybeSingle()
    const loadItems = async () => {
      const { data } = await supabase.from('invoice_items').select('*').eq('invoice_id', invoiceId).order('created_at')
      return (data ?? []) as Array<Record<string, unknown>>
    }
    if (!inv || inv.invoice_type !== 'contract') return { changed: false, items: await loadItems() }
    if (!EDITABLE_STATUSES.has(inv.status ?? '')) return { changed: false, items: await loadItems() }
    try {
      let contractIds: string[] = inv.contract_id ? [inv.contract_id] : []
      if (inv.is_consolidated) {
        const { data: rows } = await supabase.from('invoice_items').select('contract_id').eq('invoice_id', invoiceId)
        contractIds = [...new Set(((rows ?? []) as Array<{ contract_id: string | null }>).map((r) => r.contract_id).filter((x): x is string => !!x))]
      }
      if (contractIds.length === 0) return { changed: false, items: await loadItems() }
      // Prisjustering: årets indexsteg skrivs innan raderna räknas om. Rutinen
      // räknar bara på steg som finns i trappan, så ett steg som inte kom in
      // ger aldrig indexerat pris.
      const ensured = await ContractIndexService.ensureIndexSteps(contractIds)
      if (ensured.errors.length > 0) console.warn('[ContractInvoiceGenerator] Indexsteget kunde inte läggas in:', ensured.errors)
      // Antal tilläggsstationer vid debiteringstillfället
      for (const id of contractIds) {
        try {
          await supabase.rpc('sync_addon_period_lines', { p_customer_id: null, p_contract_id: id, p_annual_price: null })
          await supabase.rpc('sync_addon_article_lines', { p_contract_id: id })
        } catch (err) {
          console.warn('[ContractInvoiceGenerator] Antalssynk av tilläggsstationer misslyckades:', err)
        }
      }
      const { data: rules } = await supabase.from('contracts').select('addon_rules').in('id', contractIds)
      const splitAddonRows = ((rules ?? []) as Array<{ addon_rules: string | null }>).some((r) => r.addon_rules === 'v2') || undefined
      const report = await runDraftSync(supabase, {
        contractIds,
        invoiceIds: [invoiceId],
        today: toLocalIsoDate(todayLocal()),
        dryRun: false,
        includeStarted: true,
        // Som före 3.134: utkast per avtal utan signatur räknas om före sändning.
        // Bara utkast med signatur som inte stämmer skickas som de är.
        unsignedIsUntouched: true,
      })
      const updated = report.updated.find((u) => u.invoiceId === invoiceId && u.written)
      const left = report.left.find((l) => l.invoiceId === invoiceId)
      if (updated && !inv.is_consolidated && inv.contract_id) {
        // Som före 3.134 för orörda utkast per avtal: kunduppgifter, period,
        // fakturadatum, förfallodag, anteckning och märkning enligt planen
        // (updateContractInvoice). Samma rader som rutinen just skrev.
        const plan = await this.planForContract(inv.contract_id, { customerId: inv.customer_id ?? undefined })
        const entry = plan.entries.find((e) => e.existingId === invoiceId && e.action === 'update' && e.planned)
        // Planen får inte räkna på ett indexsteg som inte finns i trappan
        const virtualOk = (plan.virtualIndexSteps ?? []).length === 0
        if (entry && virtualOk) {
          const customer = await this.loadCustomer(plan.customerId)
          await this.updateContractInvoice(invoiceId, customer, entry.planned!, entry.contractId ?? plan.contractId, entry)
        }
      }
      return {
        changed: !!updated,
        items: await loadItems(),
        splitAddonRows,
        ...(left ? { action: left.action, handEdited: left.action === 'hand_edited', leftReason: left.reason } : {}),
        ...(report.errors.length > 0 ? { errors: report.errors.map((e) => e.message) } : {}),
      }
    } catch (err) {
      console.warn('[ContractInvoiceGenerator] Omplanering före sändning misslyckades:', err)
      return { changed: false, items: await loadItems() }
    }
  }

  /**
   * Samlad faktura per kund (gemet): avtal som delar frekvens och ankarmånad
   * (exakt avtalsdag: frekvens och avtalsdag, consolidationGroupKey)
   * hamnar på samma faktura med en rad per avtal. Avtal som avviker faller ut
   * som egna planer. Synth-avtal samfaktureras aldrig (de har inget avtal).
   */
  static async planConsolidatedForCustomer(customerId: string): Promise<BillingPlan[]> {
    // Enhetsavtal räknas med: en samlad faktura kan bära flera enheters avtal.
    const contracts = (await this.liveContractsForFamily(customerId)).filter((c) => !isSyntheticContract(c))
    if (contracts.length === 0) return this.planAllForCustomer(customerId)

    const groups = new Map<string, ContractWithBilling[]>()
    for (const c of contracts) {
      const key = consolidationGroupKey(c)
      groups.set(key, [...(groups.get(key) ?? []), c])
    }

    const plans: BillingPlan[] = []
    const [paymentTermsDays, billingCustomer] = await Promise.all([PaymentTermsService.getDays('contract'), this.loadCustomer(customerId)])

    for (const group of groups.values()) {
      if (group.length === 1) {
        plans.push(await this.planForContract(group[0], { customerId }))
        continue
      }

      // Per avtal: perioder med rader
      type PerContract = { contract: ContractWithBilling; sources: ContractSources; periods: PlannedPeriod[] }
      const perContract: PerContract[] = []
      const equipmentEntries: BillingPlanEntry[] = []
      for (const contract of group) {
        const sources = await this.loadContractSources(contract.id)
        const contractMarking = sources.invoiceReference ?? billingCustomer.billing_reference ?? null
        const v2 = isAddonRulesV2(contract) ? await this.loadAddonV2(contract, sources, paymentTermsDays, contractMarking) : null
        const periods = this.premiumPeriodsFor(contract, sources, paymentTermsDays, v2)
        perContract.push({ contract, sources, periods })
        // Tillägg på egna fakturor samlas aldrig: de planeras per avtal
        equipmentEntries.push(
          ...(v2
            ? await this.planEquipmentEntriesV2(contract, sources, customerId, contractMarking, v2)
            : await this.planEquipmentEntries(contract, sources, customerId, paymentTermsDays, contractMarking))
        )
      }

      // Union av perioder
      const byPeriod = new Map<string, { planned: PlannedPeriod; rows: InvoiceRowSpec[]; labels: string[]; diaries: string[] }>()
      for (const pc of perContract) {
        for (const p of pc.periods) {
          const slot = byPeriod.get(p.periodStart) ?? {
            planned: { ...p, amount: 0, subtotal: 0, vatAmount: 0, totalAmount: 0, equipmentRows: [] },
            rows: [],
            labels: [],
            diaries: [],
          }
          slot.rows.push(
            ...this.buildRowsForContract(pc.contract.id, pc.sources, p, pc.contract.billing_frequency as BillingFrequency | null)
          )
          slot.planned.amount += p.amount
          slot.planned.subtotal = Math.round((slot.planned.subtotal + p.subtotal) * 100) / 100
          slot.planned.vatAmount = Math.round((slot.planned.vatAmount + p.vatAmount) * 100) / 100
          slot.planned.totalAmount = Math.round((slot.planned.subtotal + slot.planned.vatAmount) * 100) / 100
          // Tidigaste fakturadatum och förfallodag vinner
          if (p.invoiceDate < slot.planned.invoiceDate) slot.planned.invoiceDate = p.invoiceDate
          if (p.dueDate < slot.planned.dueDate) slot.planned.dueDate = p.dueDate
          if (p.periodEnd > slot.planned.periodEnd) slot.planned.periodEnd = p.periodEnd
          if (pc.sources.label) slot.labels.push(pc.sources.label)
          if (pc.sources.diaryNumber && !slot.diaries.includes(pc.sources.diaryNumber)) slot.diaries.push(pc.sources.diaryNumber)
          byPeriod.set(p.periodStart, slot)
        }
      }
      const planned = [...byPeriod.values()]
        .map((s) => s.planned)
        .sort((a, b) => a.periodStart.localeCompare(b.periodStart))
        .map((p, i, arr) => ({ ...p, sequenceNumber: i + 1, totalSequenceCount: arr.length }))

      const existing = await this.loadExisting(customerId, null, { consolidated: true })
      // Alla avtal i gruppen har samma läge (nyckeln skiljer exakt avtalsdag från den 1:a)
      const mode: MatchMode = matchModeFor(group[0])
      const entries: BillingPlanEntry[] = this.buildDiff(planned, existing, { real: true, compareRows: true, mode }).map((e) => {
        if (!e.planned) return { ...e, kind: 'premium' as const, contractId: null, consolidated: true }
        const slot = byPeriod.get(e.planned.periodStart)!
        // Beslut 2026-09-02: huvudkundens referens i huvudet, avtalen som rader.
        // Samma text och märkning som nattjobbet (src/shared/contractInvoiceRows.ts).
        const marking = consolidatedInvoiceMarking(
          billingCustomer.billing_reference,
          perContract.map((pc) => pc.sources.invoiceReference)
        )
        return {
          ...e,
          kind: 'premium' as const,
          contractId: null,
          consolidated: true,
          rows: slot.rows,
          marking,
          notes: buildConsolidatedInvoiceNotes(e.planned, slot.labels, slot.diaries),
        }
      })

      // Per-avtal-fakturor för samma perioder ersätts av samlingsfakturan
      const groupIds = new Set(group.map((c) => c.id))
      const perContractExisting = (await this.loadExisting(customerId, null)).filter(
        (e) => e.contract_id && groupIds.has(e.contract_id)
      )
      // Samma period: legacy exakt samma startdag (som förut), exakt avtalsdag
      // minst hälften överlapp mot någon av gruppens perioder.
      const coversSlot = (ex: ExistingInvoice): string | null => {
        if (!ex.billing_period_start) return null
        if (mode === 'legacy') return byPeriod.has(ex.billing_period_start) ? ex.billing_period_start : null
        const exRange = { start: ex.billing_period_start, end: ex.billing_period_end ?? ex.billing_period_start }
        for (const [start, slot] of byPeriod) {
          if (periodOverlapShare({ start, end: slot.planned.periodEnd }, exRange) >= SAME_PERIOD_SHARE) return start
        }
        return null
      }
      for (const ex of perContractExisting) {
        const slotStart = coversSlot(ex)
        if (!slotStart) continue
        const status = ex.status ?? 'draft'
        if (isAutoDeletable(ex)) {
          entries.push({
            action: 'delete',
            existingId: ex.id,
            existingStatus: status,
            existingAmount: ex.total_amount, existingSubtotal: ex.subtotal,
            contractId: ex.contract_id ?? null,
            reason: 'Ersätts av samlingsfakturan',
          })
        } else if (LOCKED_STATUSES.has(status) || EDITABLE_STATUSES.has(status)) {
          // Redigerbar men med Fortnox-nummer eller historik: rörs inte, som låst
          entries.push({
            action: 'locked',
            existingId: ex.id,
            existingStatus: status,
            existingAmount: ex.total_amount, existingSubtotal: ex.subtotal,
            contractId: ex.contract_id ?? null,
            reason: 'Redan skickad per avtal, samlingsfakturan hoppar över perioden',
          })
          // Perioden ska då inte skapas samlat
          const idx = entries.findIndex((en) => en.planned?.periodStart === slotStart && en.action === 'create')
          if (idx >= 0) entries.splice(idx, 1)
        }
      }

      entries.push(...equipmentEntries)
      entries.sort((a, b) => (a.planned?.periodStart ?? '').localeCompare(b.planned?.periodStart ?? ''))
      plans.push({
        customerId,
        contractId: null,
        contractLabel: group
          .map((c) => (c as { label?: string | null }).label ?? c.contract_type ?? 'Avtal')
          .join(' + '),
        consolidated: true,
        virtualIndexSteps: perContract.flatMap((pc) => (pc.sources.virtualIndexStep ? [pc.sources.virtualIndexStep] : [])),
        entries,
        summary: summarize(entries),
      })
    }

    return plans
  }

  // ------- Källor -------

  private static async loadCustomer(customerId: string): Promise<CustomerRow> {
    const { data, error } = await supabase.from('customers').select('*').eq('id', customerId).single()
    if (error || !data) throw new Error(`Kunde inte hämta kund: ${error?.message ?? 'okänt fel'}`)
    const row = data as CustomerRow
    row.organization_number = await resolveOrganizationNumber(row.id, row.organization_number)
    return row
  }

  /** Premietrappa, § 4-rader (premium) och § 5-rader (per_year, per_month) för ett riktigt avtal. */
  private static async loadContractSources(contractId: string): Promise<ContractSources> {
    // Antal tilläggsstationer vid debiteringstillfället: § 5-raderna synkas
    // från utplacerade stationer innan planen räknas (SECURITY DEFINER-RPC).
    try {
      await supabase.rpc('sync_addon_period_lines', { p_customer_id: null, p_contract_id: contractId, p_annual_price: null })
      await supabase.rpc('sync_addon_article_lines', { p_contract_id: contractId })
    } catch (err) {
      console.warn('[ContractInvoiceGenerator] Antalssynk av tilläggsstationer misslyckades:', err)
    }
    const [{ data: contract }, { data: steps }, { data: items }, { data: ledgerRows }, { data: parts }, upliftsByContract] = await Promise.all([
      supabase
        .from('contracts')
        .select(`label, contract_type, display_name, invoice_reference, diary_number, ${INDEX_CONTRACT_COLUMNS}`)
        .eq('id', contractId)
        .maybeSingle(),
      supabase.from('contract_premium_events').select(INDEX_STEP_COLUMNS).eq('contract_id', contractId),
      supabase
        .from('case_billing_items')
        .select(CONTRACT_SOURCE_ITEM_COLUMNS)
        .eq('case_id', contractId)
        .eq('case_type', 'contract')
        .eq('item_type', 'service')
        .neq('status', 'cancelled'),
      supabase.rpc('contract_addon_ledger', { p_contract_id: contractId }),
      // Avtalets delar (Avtalskarta 2): en premierad per del
      supabase.from('contract_parts').select(CONTRACT_SOURCE_PART_COLUMNS).eq('contract_id', contractId),
      loadAddonUplifts(supabase, [contractId]),
    ])
    // Prisjustering (2026-12-01): årets automatiska indexsteg räknas in i
    // minnet om det ska läggas in men inte finns än. Förhandsvisningen visar
    // då det nya priset och textraden; apply (och sändningen) skriver steget
    // med ContractIndexService.ensureIndexSteps innan fakturorna skrivs.
    let stepRows = ((steps ?? []) as IndexStepLike[]).map((s) => ({ ...s, effective_from: String(s.effective_from).slice(0, 10) }))
    let itemRows = (items ?? []) as unknown as ContractSourceItemRow[]
    let virtualIndexStep: VirtualIndexStep | undefined
    // Avtalsdagar där tilläggen räknats upp (textraden på tilläggsfakturan)
    const addonUplifts = [...(upliftsByContract.get(contractId) ?? [])]
    const addonIndexDays = addonUpliftDays(addonUplifts)
    if (contract) {
      try {
        const resolved = await ContractIndexService.previewIndexStep(contract as unknown as IndexContractRow, stepRows)
        if (resolved?.shouldInsert && resolved.result && resolved.result.priceAfter != null && resolved.result.percent != null) {
          stepRows = withVirtualIndexStep(stepRows, resolved.result)
          // Tilläggen följer indexet: samma uppräkning i minnet som apply_auto_index_step gör
          // Perioder före avtalsdagen behåller det gamla priset (price_history)
          addonUplifts.push(...virtualUpliftRows(itemRows, resolved.result.percent, resolved.result.contractDay))
          itemRows = upliftAddonItems(itemRows, resolved.result.percent)
          addonIndexDays.push(resolved.result.contractDay)
          virtualIndexStep = { contractId, effective_from: resolved.result.contractDay, annual_value: resolved.result.priceAfter }
        }
      } catch (err) {
        console.warn('[ContractInvoiceGenerator] Indexsteget kunde inte räknas:', err)
      }
    }
    // Samma mappning som nattjobbet (src/shared/contractInvoiceRows.ts)
    const sources = contractSourcesFromRows(
      contractId,
      contract,
      stepRows as ContractSourceStepRow[],
      itemRows,
      (ledgerRows ?? []) as ContractSourceLedgerRow[],
      { addonIndexDays, addonUplifts, parts: (parts ?? []) as ContractPartSource[] }
    )
    return {
      ...sources,
      // Tillägg ligger bredvid avtalet och faktureras ALLTID på en egen faktura
      // i samband med årsfakturan (beslut 2026-09-30). customers.addon_invoice_mode
      // ('with_contract') läses inte längre, kolumnen finns kvar som historik.
      equipmentInvoiceMode: 'separate',
      ...(virtualIndexStep ? { virtualIndexStep } : {}),
    }
  }

  /**
   * Befintliga avtalsfakturor. contractId = avtalets egna (+ legacy utan
   * contract_id); null = kundens alla per-avtal-fakturor; consolidated =
   * kundens samlingsfakturor. Fortnox-importer (F-) av typ contract och adhoc
   * följer alltid med, eftersom de kan täcka perioder.
   */
  private static async loadExisting(
    customerId: string,
    contractId: string | null,
    opts?: { consolidated?: boolean; kind?: ContractInvoiceKind }
  ): Promise<ExistingInvoice[]> {
    // Diffen är alltid per fakturatyp: premie, tillägg per år, tillägg per månad
    const kind: ContractInvoiceKind = opts?.kind ?? 'premium'
    let q = supabase
      .from('invoices')
      .select(
        'id, invoice_number, status, billing_period_start, billing_period_end, total_amount, subtotal, is_historical, is_consolidated, contract_id, invoice_type, contract_invoice_kind, marking_key, addon_billing_group_id, case_id, fortnox_document_number, invoice_items(article_name, line_kind, contract_id, total_price)'
      )
      .eq('customer_id', customerId)
      .in('invoice_type', ['contract', 'adhoc'])
      .eq('contract_invoice_kind', kind)
      // Makulerade fakturor täcker ingen period: de unika indexen släpper
      // igenom en ny faktura för perioden, och planen ska göra detsamma.
      .neq('status', 'cancelled')
    if (opts?.consolidated) q = q.eq('is_consolidated', true)
    else if (contractId) q = q.or(`contract_id.eq.${contractId},contract_id.is.null`).eq('is_consolidated', false)
    else q = q.eq('is_consolidated', false)

    const { data, error } = await q
    if (error) throw new Error(`Kunde inte hämta befintliga fakturor: ${error.message}`)
    return ((data ?? []) as unknown as ExistingInvoice[])
      .filter((e) => e.invoice_type === 'contract' || (e.invoice_number ?? '').startsWith('F-'))
      .map((e) => ({
        ...e,
        has_generic_items: (e.invoice_items ?? []).length > 0 && (e.invoice_items ?? []).every((it) => !it.line_kind),
        rowSignature: rowSignature(e.invoice_items ?? []),
      }))
  }

  /**
   * Samlade fakturor där avtalet redan ligger (rad med contract_id), i
   * hämtordning. Matchningen mot perioderna görs i buildContractDiff (legacy:
   * samma månad, sista vinner som förut; exakt avtalsdag: överlapp).
   */
  private static async loadConsolidatedPeriodsForContract(customerId: string, contractId: string): Promise<ExistingInvoice[]> {
    const rows = await this.loadExisting(customerId, null, { consolidated: true })
    return rows.filter(
      (inv) => !!inv.billing_period_start && (inv.invoice_items ?? []).some((it) => it.contract_id === contractId)
    )
  }

  // ------- Rader -------

  /** Fakturaraderna för en period: src/shared/contractInvoiceRows.ts (samma rader server-side vid signering). */
  private static buildRowsForContract(
    contractId: string,
    sources: ContractSources,
    planned: PlannedPeriod,
    freq: BillingFrequency | null
  ): InvoiceRowSpec[] {
    // Frekvensen behövs inte längre för premieraderna: beloppet är periodens
    // premie ur trappan och fördelas efter andelar, inte skalat radpris.
    void freq
    return buildContractInvoiceRows(contractId, sources, planned)
  }

  private static buildNotes(planned: PlannedPeriod, label: string | null, diary: string | null): string {
    return buildContractInvoiceNotes(planned, label, diary)
  }

  // ------- Diff -------

  /**
   * Bygg diff: planerade vs befintliga. Matchningen bor i
   * src/shared/contractInvoiceMatch.ts (buildContractDiff), samma kod som
   * cronen, signeringen och regressionsskriptet använder.
   * real = riktigt avtal: passerade perioder utan faktura blir 'uncovered'
   * (aldrig automatisk betald historik). compareRows = jämför radmängden,
   * inte bara beloppet (samlad faktura, görs i refineWithRows).
   */
  private static buildDiff(
    planned: PlannedInvoice[],
    existing: ExistingInvoice[],
    opts: { real: boolean; compareRows?: boolean; consolidatedInvoices?: ExistingInvoice[]; mode?: MatchMode }
  ): BillingPlanEntry[] {
    return buildContractDiff(planned, existing, opts)
  }

  /** Efterjustering vid radjämförelse (samlad faktura): 'keep' blir 'update' när radmängden ändrats. */
  private static refineWithRows(entries: BillingPlanEntry[], existing: ExistingInvoice[]): BillingPlanEntry[] {
    const byId = new Map(existing.map((e) => [e.id, e]))
    return entries.map((e) => {
      if (e.action !== 'keep' || !e.existingId || !e.rows) return e
      const ex = byId.get(e.existingId)
      if (!ex) return e
      if (ex.rowSignature !== rowSignature(e.rows)) return { ...e, action: 'update' }
      return e
    })
  }

  // ------- Apply -------

  /**
   * Applicera plan: skapa/uppdatera/radera invoices + invoice_items.
   * 'uncovered' och 'consolidated' rörs aldrig.
   */
  /**
   * Glappfakturorna för ett avtal direkt, efter beslut om tilläggsstationer
   * (avtalskarta 2, etapp 1). Samma plan som Planera fakturor och nattjobbet,
   * men bara nya glappfakturor skapas: inga andra utkast rörs, inget raderas.
   * Perioden räknas från utsättningsdagen, så summan blir densamma oavsett när
   * beslutet tas. Stationer på ett öppet ärende får pro rata på ärendet i
   * stället (addon_gap_candidates kräver stängt ärende) och ger ingen faktura här.
   */
  static async createGapInvoicesNow(contractId: string): Promise<{ createdIds: string[]; invoiceNumbers: string[]; subtotal: number }> {
    const plan = await this.planForContract(contractId)
    const gaps = plan.entries.filter((e) => e.kind === 'equipment_gap' && e.action === 'create')
    if (gaps.length === 0) return { createdIds: [], invoiceNumbers: [], subtotal: 0 }
    const result = await this.apply({ ...plan, entries: gaps, summary: summarize(gaps) })
    const createdIds = result.createdIds
    let invoiceNumbers: string[] = []
    if (createdIds.length > 0) {
      const { data } = await supabase.from('invoices').select('invoice_number').in('id', createdIds)
      invoiceNumbers = ((data ?? []) as { invoice_number: string | null }[]).map((r) => r.invoice_number ?? '').filter(Boolean)
    }
    const subtotal = gaps.reduce((s, e) => s + (e.planned?.subtotal ?? 0), 0)
    return { createdIds, invoiceNumbers, subtotal }
  }

  /**
   * Kommande tilläggsutkast direkt efter ett beslut om tillägg utöver avtalet
   * (efter glappfakturan). Samma plan som Planera fakturor, men bara
   * tilläggsfakturorna (per år och per månad) som ska skapas eller räknas om
   * (addonDraftEntriesToApply): en enhet med egen referenskod får sitt
   * årsutkast direkt, ett befintligt utkast får de nya stationerna. Premien,
   * glappfakturor och radering rörs inte. Utkast som ändrats för hand lämnas.
   * Utan detta kom ändringen först med nattens omräkning och en ny märknings
   * årsutkast först på skapandedagen (INV-202611-0145, Lugnet Sporthallen).
   */
  static async syncAddonDraftsNow(contractId: string): Promise<{ createdIds: string[]; updatedIds: string[]; handEditedIds: string[] }> {
    const plan = await this.planForContract(contractId)
    const entries = addonDraftEntriesToApply(plan.entries)
    if (entries.length === 0) return { createdIds: [], updatedIds: [], handEditedIds: [] }
    const result = await this.apply({ ...plan, entries, summary: summarize(entries) }, { protectHandEdited: true })
    return { createdIds: result.createdIds, updatedIds: result.updatedIds, handEditedIds: result.handEditedIds ?? [] }
  }

  static async apply(plan: BillingPlan, opts: { protectHandEdited?: boolean } = {}): Promise<ApplyResult> {
    const customer = await this.loadCustomer(plan.customerId)

    const result: ApplyResult = { createdIds: [], updatedIds: [], deletedIds: [], historicalIds: [], skippedLocked: 0, uncovered: 0 }

    // Prisjustering: årets automatiska indexsteg skrivs före fakturorna
    // (planen har redan räknat på det i minnet, se loadContractSources).
    const writesInvoices = plan.entries.some((e) => e.action === 'create' || e.action === 'update')
    if (writesInvoices) {
      const ids = new Set<string>()
      if (plan.contractId) ids.add(plan.contractId)
      for (const e of plan.entries) {
        if (e.contractId) ids.add(e.contractId)
        for (const r of e.rows ?? []) if (r.contract_id) ids.add(r.contract_id)
      }
      const ensured = await ContractIndexService.ensureIndexSteps([...ids])
      if (ensured.inserted > 0) result.autoIndexSteps = ensured.inserted
      if (ensured.errors.length > 0) result.indexErrors = [...(result.indexErrors ?? []), ...ensured.errors]
      // Planen räknade på steg i minnet: de måste finnas nu, annars skrivs inget
      await this.assertVirtualIndexStepsPersisted(plan.virtualIndexSteps ?? [], ensured.errors)
    }

    const entries = plan.consolidated
      ? this.refineWithRows(plan.entries, await this.loadExisting(plan.customerId, null, { consolidated: true }))
      : plan.entries

    // Kundraden per post: enhetsavtalets faktura skrivs på enheten.
    const customerCache = new Map<string, CustomerRow>([[plan.customerId, customer]])
    const customerFor = async (entry: BillingPlanEntry): Promise<CustomerRow> => {
      const id = entry.consolidated ? plan.customerId : (entry.customerId ?? plan.customerId)
      const cached = customerCache.get(id)
      if (cached) return cached
      const loaded = await this.loadCustomer(id)
      customerCache.set(id, loaded)
      return loaded
    }

    // Nya tilläggsregler: utkast som ska bort raderas före allt annat, så att
    // en ny faktura för en annan märkning inte krockar med det gamla utkastet
    // för samma period (gamla unika indexet, överlappsvakten).
    const v2Deletes = entries.filter((e) => e.addonRulesV2 && e.action === 'delete' && e.existingId)
    for (const entry of v2Deletes) {
      if (await this.deleteDraftInvoice(entry.existingId!)) result.deletedIds.push(entry.existingId!)
      else result.skippedLocked++
    }

    for (const entry of entries) {
      const contractId = entry.consolidated ? null : (entry.contractId ?? plan.contractId)
      if (v2Deletes.includes(entry)) continue
      if (entry.action === 'keep' || entry.action === 'consolidated' || entry.action === 'later') continue
      // Perioden har börjat och fakturan saknas i Fortnox: utkastet står kvar
      // för godkännande, planen ändrar ingenting automatiskt.
      if (entry.action === 'overdue-send') continue
      if (entry.action === 'link-fortnox' || entry.action === 'link-fortnox-indexed') {
        const chosen = entry.fortnox?.candidates.find((c) => c.documentNumber === entry.fortnox?.chosen)
        if (!chosen || !entry.planned) {
          result.fortnoxSkipped = (result.fortnoxSkipped ?? 0) + 1
          continue
        }
        const linked = await this.linkFortnoxInvoice(plan, entry, chosen, contractId)
        if (!linked) {
          result.fortnoxSkipped = (result.fortnoxSkipped ?? 0) + 1
          continue
        }
        result.linkedIds = [...(result.linkedIds ?? []), linked.invoiceId]
        if (linked.indexed) result.indexedSteps = (result.indexedSteps ?? 0) + 1
        if (linked.indexError) result.indexErrors = [...(result.indexErrors ?? []), linked.indexError]
        continue
      }
      if (entry.action === 'uncovered') {
        result.uncovered++
        continue
      }
      if (entry.action === 'locked') {
        result.skippedLocked++
        continue
      }
      if (entry.action === 'delete' && entry.existingId) {
        if (await this.deleteDraftInvoice(entry.existingId)) result.deletedIds.push(entry.existingId)
        else result.skippedLocked++
        continue
      }
      if (entry.action === 'create' && entry.planned) {
        const id = await this.insertContractInvoice(await customerFor(entry), entry.planned, contractId, entry)
        result.createdIds.push(id)
        continue
      }
      if (entry.action === 'create-historical' && entry.planned) {
        const id = await this.insertHistoricalPaidInvoice(await customerFor(entry), entry.planned, contractId)
        result.historicalIds.push(id)
        continue
      }
      if (entry.action === 'backfill-historical-paid' && entry.existingId && entry.planned) {
        await this.backfillHistoricalPaid(entry.existingId, await customerFor(entry), entry.planned, contractId)
        result.historicalIds.push(entry.existingId)
        continue
      }
      if (entry.action === 'update' && entry.existingId && entry.planned) {
        // Automatisk omräkning (regenerateForCustomer): utkast som ändrats för
        // hand efter att generatorn skrev dem lämnas. Planera fakturor (en
        // människa som valt) skriver över.
        if (opts.protectHandEdited && (await this.isHandEdited(entry.existingId))) {
          result.handEditedIds = [...(result.handEditedIds ?? []), entry.existingId]
          continue
        }
        const written = await this.updateContractInvoice(entry.existingId, await customerFor(entry), entry.planned, contractId, entry)
        if (written) result.updatedIds.push(entry.existingId)
        else result.skippedLocked++
      }
    }

    return result
  }

  /**
   * Kontroll före skrivning: varje indexsteg som planen räknade på i minnet
   * ska finnas i trappan (indexering samma dag och samma årspremie). Annars
   * kastas ett fel och ingen faktura skrivs med indexerat pris.
   */
  private static async assertVirtualIndexStepsPersisted(steps: VirtualIndexStep[], errors: string[]): Promise<void> {
    if (steps.length === 0) return
    for (const v of steps) {
      const { data, error } = await supabase
        .from('contract_premium_events')
        .select('id, annual_value')
        .eq('contract_id', v.contractId)
        .eq('effective_from', v.effective_from)
        .eq('event_type', 'indexation')
      if (error) throw new Error(`Indexsteget kunde inte läggas in, fakturorna är inte ändrade: ${error.message}`)
      const ok = ((data ?? []) as Array<{ annual_value: number | string }>).some((r) => Math.round(Number(r.annual_value)) === Math.round(v.annual_value))
      if (!ok) {
        const why =
          errors.length > 0
            ? errors.join('; ')
            : `steget ${v.effective_from} (${v.annual_value.toLocaleString('sv-SE')} kr/år) finns inte i premietrappan`
        throw new Error(`Indexsteget kunde inte läggas in, fakturorna är inte ändrade: ${why}`)
      }
    }
  }

  /**
   * Kundraden vars plan bär avtalets fakturor: avtalets kund, eller
   * huvudkontoret när det fakturerar samlat (enhetsavtal på samlad faktura).
   */
  static async billingCustomerForContract(contractId: string): Promise<string | null> {
    const { data: c } = await supabase.from('contracts').select('customer_id').eq('id', contractId).maybeSingle()
    const customerId = (c as { customer_id?: string | null } | null)?.customer_id ?? null
    if (!customerId) return null
    const { data: cust } = await supabase.from('customers').select('parent_customer_id').eq('id', customerId).maybeSingle()
    const parentId = (cust as { parent_customer_id?: string | null } | null)?.parent_customer_id ?? null
    if (!parentId) return customerId
    const { data: parent } = await supabase.from('customers').select('contract_invoice_mode').eq('id', parentId).maybeSingle()
    return (parent as { contract_invoice_mode?: string | null } | null)?.contract_invoice_mode === 'consolidated' ? parentId : customerId
  }

  /**
   * Utkasten för ett avtal som räknas om efter en prisändring: redigerbara
   * avtalsfakturor (EDITABLE_STATUSES) utan Fortnox-nummer, vars period slutar
   * på eller efter datumet. Per avtal och samlade.
   */
  static async draftsForContract(
    contractId: string,
    fromDate: string
  ): Promise<Array<{ id: string; invoice_number: string | null; status: string | null; billing_period_start: string | null; billing_period_end: string | null; subtotal: number; is_consolidated: boolean }>> {
    const cols = 'id, invoice_number, status, fortnox_document_number, billing_period_start, billing_period_end, subtotal, is_consolidated, contract_invoice_kind'
    const [{ data: own }, { data: viaItems }] = await Promise.all([
      supabase
        .from('invoices')
        .select(cols)
        .eq('contract_id', contractId)
        .eq('invoice_type', 'contract')
        .in('status', [...EDITABLE_STATUSES])
        .is('fortnox_document_number', null)
        .gte('billing_period_end', fromDate),
      supabase
        .from('invoice_items')
        .select(`invoice:invoices!inner(${cols})`)
        .eq('contract_id', contractId)
        .eq('invoice.invoice_type', 'contract')
        .in('invoice.status', [...EDITABLE_STATUSES])
        .is('invoice.fortnox_document_number', null)
        .gte('invoice.billing_period_end', fromDate),
    ])
    type Row = { id: string; invoice_number: string | null; status: string | null; fortnox_document_number: string | null; billing_period_start: string | null; billing_period_end: string | null; subtotal: number | string | null; is_consolidated: boolean | null; contract_invoice_kind: string | null }
    const byId = new Map<string, Row>()
    for (const r of (own ?? []) as unknown as Row[]) byId.set(r.id, r)
    for (const x of (viaItems ?? []) as unknown as Array<{ invoice: Row | Row[] | null }>) {
      const r = Array.isArray(x.invoice) ? x.invoice[0] : x.invoice
      if (r) byId.set(r.id, r)
    }
    return [...byId.values()]
      .filter((r) => !(r.invoice_number ?? '').startsWith('F-') && (r.contract_invoice_kind ?? 'premium') === 'premium')
      .sort((a, b) => (a.billing_period_start ?? '').localeCompare(b.billing_period_start ?? ''))
      .map((r) => ({
        id: r.id,
        invoice_number: r.invoice_number,
        status: r.status,
        billing_period_start: r.billing_period_start,
        billing_period_end: r.billing_period_end,
        subtotal: Number(r.subtotal ?? 0),
        is_consolidated: r.is_consolidated === true,
      }))
  }

  /**
   * Är utkastet ändrat för hand sedan generatorn skrev det? Bara utkast med
   * signatur kan avgöras; utan signatur (skrivna före 3.134) svarar den nej.
   */
  static async isHandEdited(invoiceId: string): Promise<boolean> {
    if (!(await draftSignatureReady(supabase))) return false
    const { data } = await supabase
      .from('invoices')
      .select('generated_signature, invoice_marking, notes, invoice_items(contract_id, line_kind, article_code, article_name, quantity, unit_price, total_price, vat_rate, discount_percent)')
      .eq('id', invoiceId)
      .maybeSingle()
    if (!data) return false
    const d = data as unknown as { generated_signature: string | null; invoice_marking: string | null; notes: string | null; invoice_items: Array<Record<string, unknown>> | null }
    return handEditedBySignature(d, (d.invoice_items ?? []) as never) === true
  }

  /**
   * Plan + apply i ett anrop, enligt kundens faktureringsläge (gemet).
   */
  static async regenerateForCustomer(customerId: string): Promise<ApplyResult> {
    const plans = await this.planCombinedForCustomer(customerId)
    const merged: ApplyResult = { createdIds: [], updatedIds: [], deletedIds: [], historicalIds: [], skippedLocked: 0, uncovered: 0 }
    for (const plan of plans) {
      // Automatisk väg: handändrade utkast lämnas
      const r = await this.apply(plan, { protectHandEdited: true })
      if (r.handEditedIds) merged.handEditedIds = [...(merged.handEditedIds ?? []), ...r.handEditedIds]
      merged.createdIds.push(...r.createdIds)
      merged.updatedIds.push(...r.updatedIds)
      merged.deletedIds.push(...r.deletedIds)
      merged.historicalIds.push(...r.historicalIds)
      merged.skippedLocked += r.skippedLocked
      merged.uncovered += r.uncovered
    }
    return merged
  }

  /**
   * När en kund sägs upp: radera framtida icke-låsta fakturor efter cutoff.
   * Bindningstiden respekteras — fakturor inom contract_start→contract_end raderas aldrig.
   */
  static async cancelFutureAfterTermination(customerId: string): Promise<number> {
    const { data: customer, error } = await supabase.from('customers').select('*').eq('id', customerId).single()
    if (error || !customer) return 0

    const cutoff = computeTerminationCutoff(customer as CustomerRow)
    if (!cutoff) return 0

    // Satt slutdatum (effective_end_date) är sista giltiga dag och betalas:
    // bara perioder som börjar EFTER det tas bort. Utan slutdatum är cutoff
    // dagen då avtalet upphör, och en period som startar där tas bort.
    const lastDayKnown = !!(customer as CustomerRow).effective_end_date
    // Makulerade, Fortnox-kopplade och historiska fakturor rörs aldrig (isAutoDeletable)
    const { data: candidates, error: fErr } = await supabase
      .from('invoices')
      .select(DELETION_GUARD_COLUMNS)
      .eq('customer_id', customerId)
      .eq('invoice_type', 'contract')
      .neq('status', 'cancelled')
      .gte('billing_period_start', toLocalIsoDate(cutoff))

    if (fErr) throw new Error(fErr.message)

    let deleted = 0
    for (const id of terminationDeletableIds((candidates ?? []) as unknown as GuardRow[], toLocalIsoDate(cutoff), !lastDayKnown)) {
      try {
        if (await this.deleteDraftInvoice(id)) deleted++
      } catch (err) {
        console.error('[ContractInvoiceGenerator] Kunde inte radera framtida faktura:', err)
      }
    }
    return deleted
  }

  /**
   * Radera ett utkast, bara om isAutoDeletable säger ja enligt databasens
   * aktuella värden: aldrig makulerade (cancelled), skickade/bokförda/betalda,
   * fakturor med Fortnox-nummer, historik eller Fortnox-importer (F-).
   * Raderingen villkoras på status och Fortnox-nummer också i själva DELETE.
   * Returnerar true när fakturan raderades.
   */
  private static async deleteDraftInvoice(invoiceId: string): Promise<boolean> {
    const { data: current, error: readErr } = await supabase
      .from('invoices')
      .select(DELETION_GUARD_COLUMNS)
      .eq('id', invoiceId)
      .maybeSingle()
    if (readErr) throw new Error(`Kunde inte läsa fakturan: ${readErr.message}`)
    if (!current || !isAutoDeletable(current as unknown as GuardRow)) return false
    await supabase.from('invoice_items').delete().eq('invoice_id', invoiceId)
    const { data: gone, error } = await supabase
      .from('invoices')
      .delete()
      .eq('id', invoiceId)
      .in('status', [...EDITABLE_STATUSES])
      .is('fortnox_document_number', null)
      .select('id')
    if (error) throw new Error(`Kunde inte radera faktura: ${error.message}`)
    return (gone ?? []).length > 0
  }

  /**
   * När ETT avtal sägs upp: ta bort framtida icke-låsta avtalsfakturor som hör
   * till just det avtalet, och avtalets rader på kundens samlingsfakturor.
   * Kundens andra avtal rörs aldrig. Rader utan contract_id lämnas orörda.
   *
   * effectiveEndDate = sista giltiga dagen, och kunden betalar till och med
   * den. Bara perioder som STARTAR efter slutdatumet tas bort (gt).
   */
  static async cancelFutureForContract(contractId: string, effectiveEndDate: string): Promise<number> {
    if (!contractId || contractId.startsWith('synth-') || contractId.startsWith('kundrad-')) return 0

    // Makulerade, Fortnox-kopplade och historiska fakturor rörs aldrig (isAutoDeletable)
    const { data: candidates, error } = await supabase
      .from('invoices')
      .select(DELETION_GUARD_COLUMNS)
      .eq('contract_id', contractId)
      .eq('invoice_type', 'contract')
      .neq('status', 'cancelled')
      .gt('billing_period_start', effectiveEndDate)
    if (error) throw new Error(`Kunde inte hämta framtida fakturor: ${error.message}`)

    let deleted = 0
    for (const id of terminationDeletableIds((candidates ?? []) as unknown as GuardRow[], effectiveEndDate, false)) {
      try {
        if (await this.deleteDraftInvoice(id)) deleted++
      } catch (err) {
        console.error('[ContractInvoiceGenerator] Kunde inte radera framtida faktura:', err)
      }
    }

    // Samlade fakturor: ta bort avtalets rader, räkna om, radera tomma.
    // Bara på samlingsfakturor som själva får raderas (aldrig makulerade).
    const { data: consolidatedRows } = await supabase
      .from('invoice_items')
      .select(`id, invoice_id, invoice:invoices!inner(${DELETION_GUARD_COLUMNS}, is_consolidated)`)
      .eq('contract_id', contractId)
    type ConsRow = { id: string; invoice_id: string; invoice: (GuardRow & { is_consolidated: boolean | null }) | null }
    const touched = new Set<string>()
    for (const r of (consolidatedRows ?? []) as unknown as ConsRow[]) {
      const inv = r.invoice
      if (!inv?.is_consolidated || !inv.billing_period_start || inv.billing_period_start <= effectiveEndDate) continue
      if (!isAutoDeletable(inv)) continue
      await supabase.from('invoice_items').delete().eq('id', r.id)
      touched.add(inv.id)
    }
    for (const invoiceId of touched) {
      const { data: left } = await supabase.from('invoice_items').select('id').eq('invoice_id', invoiceId).limit(1)
      if (!left || left.length === 0) {
        try {
          if (await this.deleteDraftInvoice(invoiceId)) deleted++
        } catch (err) {
          console.error('[ContractInvoiceGenerator] Kunde inte radera tom samlingsfaktura:', err)
        }
      } else {
        await this.recalculateInvoiceTotals(invoiceId)
      }
    }
    return deleted
  }

  /**
   * Skapa/uppdatera en adhoc-faktura för contract_billing_items (item_type=ad_hoc).
   */
  static async generateAdhocInvoiceForCase(params: {
    customerId: string
    caseId: string
    completedAt: Date | string
    grouping: 'per_case' | 'monthly_batch'
    /** Kunden är inte ärendets kund (flyttade pro rata-rader): ärendets märkning gäller inte */
    ignoreCaseMarking?: boolean
  }): Promise<string | null> {
    const { customerId, caseId, completedAt } = params

    const customer = await this.loadCustomer(customerId)
    // Region eller enhet hos en regionskund utan eget kundnummer faktureras på
    // huvudkundens Fortnox-kort: huvudkundens namn och gruppering, sitens
    // fakturaadress om den finns, aldrig en intern region-adress, och siten
    // syns i fakturans anteckning. Övriga kunder som förut (src/shared/siteHierarchy.ts).
    const chain = await SiteHierarchyService.loadChain(customerId)
    const party = chain ? adhocInvoiceParty(chain.site, chain.hq) : null
    const grouping = party?.grouping ?? params.grouping
    // Märkningskedjan enhet -> region -> huvudkund, reserv när ärendet saknar märkning
    const chainMarking = chain ? resolveSiteMarking(chain.site, chain.region, chain.hq).marking : customer.billing_reference?.trim() || null

    const completedDate = typeof completedAt === 'string' ? new Date(completedAt) : completedAt
    const y = completedDate.getFullYear()
    const m = completedDate.getMonth()
    const monthStart = toLocalIsoDate(new Date(y, m, 1))
    const monthEnd = toLocalIsoDate(new Date(y, m + 1, 0))

    let q = supabase
      .from('contract_billing_items')
      .select('id, total_price, article_name, article_code, quantity, unit, unit_price, vat_rate, discount_percent, case_id, billing_period_start, visit_id, visit_number, case_billing_item_id')
      .eq('customer_id', customerId)
      .eq('item_type', 'ad_hoc')
      .is('invoice_id', null)
      .neq('status', 'cancelled')

    if (grouping === 'per_case') q = q.eq('case_id', caseId)
    else q = q.gte('billing_period_start', monthStart).lte('billing_period_start', monthEnd)

    const { data: items, error: iErr } = await q
    if (iErr) throw new Error(`Kunde inte hämta faktureringsrader: ${iErr.message}`)
    if (!items || items.length === 0) return null

    const subtotal = items.reduce((sum, i) => sum + Number(i.total_price), 0)
    const vatAmount = items.reduce((sum, i) => sum + Number(i.total_price) * (Number(i.vat_rate) / 100), 0)
    const total = subtotal + vatAmount

    let existingInvoiceId: string | null = null
    if (grouping === 'monthly_batch') {
      const { data: existing } = await supabase
        .from('invoices')
        .select('id, status')
        .eq('customer_id', customerId)
        .eq('invoice_type', 'adhoc')
        .eq('billing_period_start', monthStart)
        .in('status', ['draft', 'pending_approval', 'ready'])
        .maybeSingle()
      if (existing) existingInvoiceId = existing.id
    }

    // 0 kr-regeln: en ny merförsäljningsfaktura skapas aldrig på 0 kr.
    // createAdHocItemsFromCase stoppar redan 0 kr-ärenden innan raderna skapas;
    // det här skyddar återkörningen från Merförsäljning-fliken och månadsbatchen.
    // En befintlig öppen batchfaktura fylls på som förut.
    if (!existingInvoiceId && Math.abs(subtotal) < 0.005) return null

    // Fakturamärkning ("Er referens" i Fortnox): ärendets vid per_case, annars
    // enhetens fasta kod (månadsbatchen är per enhet, så koden gäller alla rader).
    // Saknar ärendet märkning (t.ex. skapat i kundportalen) eller enheten kod
    // gäller kedjan enhet -> region -> huvudkund.
    let invoiceMarking: string | null = null
    if (grouping === 'per_case') {
      // Pro rata-rader som följt en station till en annan enhet faktureras med
      // den enhetens kedja, aldrig med ärendets (den gamla enhetens) märkning.
      const { data: caseRow } = params.ignoreCaseMarking
        ? { data: null }
        : await supabase.from('cases').select('invoice_marking').eq('id', caseId).maybeSingle()
      invoiceMarking = caseRow?.invoice_marking?.trim() || chainMarking
    } else {
      invoiceMarking = chainMarking
    }

    // Besökskoppling: bara vid per_case OCH när samtliga rader hör till samma besök.
    const invoiceVisitId = grouping === 'per_case' ? InvoiceService.resolveSharedVisitId(items) : null

    // Tilläggsfaktura (per ärende): perioden är pro rata-perioden, från första
    // dagen som betalas till dagen före avtalets nästa periodstart, inte
    // avslutsmånaden. Månadsbatchen behåller månaden (den identifierar batchen).
    let invoicePeriod = { start: monthStart, end: monthEnd }
    if (grouping === 'per_case') {
      const addonPeriod = await this.addonPeriodForBillingItems(items)
      if (addonPeriod) invoicePeriod = { start: addonPeriod.start, end: addonPeriod.end }
    }

    let invoiceId: string
    if (existingInvoiceId) {
      invoiceId = existingInvoiceId
      await this.addItemsToAdhocInvoice(invoiceId, items)
      await this.recalculateInvoiceTotals(invoiceId)
    } else {
      const invNum = await this.generateInvoiceNumber()
      const due = new Date()
      const paymentTermsDays = await PaymentTermsService.getDays('contract')
      due.setDate(due.getDate() + paymentTermsDays)
      const { data: inv, error: insErr } = await supabase
        .from('invoices')
        .insert({
          invoice_number: invNum,
          invoice_type: 'adhoc',
          customer_id: customerId,
          case_id: grouping === 'per_case' ? caseId : null,
          case_type: null,
          visit_id: invoiceVisitId,
          customer_name: party?.name || customer.company_name,
          customer_email: party ? party.email : customer.billing_email ?? customer.contact_email,
          customer_phone: customer.contact_phone,
          customer_address: party ? party.address : customer.billing_address ?? customer.contact_address,
          organization_number: customer.organization_number,
          ...(party?.siteCaption ? { notes: `Avser ${party.siteCaption}` } : {}),
          subtotal: Math.round(subtotal),
          vat_amount: Math.round(vatAmount),
          total_amount: Math.round(total),
          status: 'pending_approval',
          requires_approval: true,
          billing_period_start: invoicePeriod.start,
          billing_period_end: invoicePeriod.end,
          due_date: toLocalIsoDate(due),
          invoice_marking: invoiceMarking,
        })
        .select('id')
        .single()
      if (insErr || !inv) return null
      invoiceId = inv.id
      await this.addItemsToAdhocInvoice(invoiceId, items)
    }

    // Raderna får fakturans period när den är tilläggsperioden, så att
    // kundkortets dubblettkontroll (kund + periodstart) matchar fakturan
    const periodUpdate = invoicePeriod.start !== monthStart
      ? { billing_period_start: invoicePeriod.start, billing_period_end: invoicePeriod.end }
      : {}
    await supabase
      .from('contract_billing_items')
      .update({ invoice_id: invoiceId, status: 'invoiced', ...periodUpdate })
      .in('id', items.map((i) => i.id))

    return invoiceId
  }

  /**
   * Pro rata-perioden för merförsäljningsrader som kommer från ärendets
   * tilläggsrader (case_billing_items.is_addon_prorata_line). Null när inga
   * rader är tillägg. Matten är tidslinjens (addonEconomics).
   */
  private static async addonPeriodForBillingItems(
    items: Array<{ id: string; case_id: string | null; article_code: string | null; case_billing_item_id?: string | null }>
  ): Promise<{ start: string; end: string; nextStart: string } | null> {
    const rowIds = items.map((i) => i.case_billing_item_id).filter((x): x is string => !!x)
    if (rowIds.length === 0) return null
    const { data: rows } = await supabase
      .from('case_billing_items')
      .select('id, case_id, item_type, status, service_code, article_code, quantity, unit_price, total_price, addon_annual_unit_price, billing_start_date, addon_model, is_addon_prorata_line, is_addon_labour_line, addon_labour_hours, addon_labour_hours_before')
      .in('id', rowIds)
    if (!rows || rows.length === 0) return null
    const lines = matchInvoiceAddonLines(
      items.map((i) => ({ id: i.id, article_code: i.article_code, contract_billing_item_id: i.id })),
      items.map((i) => ({ id: i.id, case_id: i.case_id, case_billing_item_id: i.case_billing_item_id ?? null, article_code: i.article_code })),
      rows as unknown as AddonCaseRow[]
    )
    return addonInvoicePeriod(lines)
  }

  private static async addItemsToAdhocInvoice(
    invoiceId: string,
    items: Array<{
      id: string
      article_name: string | null
      article_code: string | null
      quantity: number
      unit?: string | null
      unit_price: number
      total_price: number
      vat_rate: number
      discount_percent: number | null
    }>
  ): Promise<void> {
    const rows = items.map((i) => ({
      invoice_id: invoiceId,
      contract_billing_item_id: i.id,
      article_name: i.article_name ?? 'Merförsäljning',
      article_code: i.article_code,
      quantity: i.quantity,
      // Timrad från ärendet (Per timme i kundens prislista), annars styck
      unit: i.unit === 'timme' ? 'timme' : null,
      unit_price: i.unit_price,
      total_price: i.total_price,
      vat_rate: i.vat_rate,
      discount_percent: i.discount_percent ?? 0,
      line_kind: 'service',
    }))
    await supabase.from('invoice_items').insert(rows)
  }

  private static async recalculateInvoiceTotals(invoiceId: string): Promise<void> {
    const { data: items } = await supabase.from('invoice_items').select('total_price, vat_rate').eq('invoice_id', invoiceId)
    if (!items) return
    const subtotal = items.reduce((s, i) => s + Number(i.total_price), 0)
    const vat = items.reduce((s, i) => s + Number(i.total_price) * (Number(i.vat_rate) / 100), 0)
    await supabase
      .from('invoices')
      .update({ subtotal: Math.round(subtotal), vat_amount: Math.round(vat), total_amount: Math.round(subtotal + vat) })
      .eq('id', invoiceId)
  }

  /**
   * Cron-säkerhetsnät (webbvarianten): kunder vars avtalsslut passerat utan
   * uppsägning planeras om enligt sitt faktureringsläge. Den skarpa cronen
   * ligger i api/cron/generate-continuing-contracts.ts.
   */
  static async generateContinuingContracts(): Promise<{ customerId: string; created: number }[]> {
    const today = toLocalIsoDate(todayLocal())
    const { data: customers, error } = await supabase
      .from('customers')
      .select('id')
      .lt('contract_end_date', today)
      .is('terminated_at', null)
      .eq('billing_active', true)
    if (error) throw new Error(error.message)

    const results: { customerId: string; created: number }[] = []
    for (const c of customers ?? []) {
      try {
        const r = await this.regenerateForCustomer(c.id)
        if (r.createdIds.length > 0) results.push({ customerId: c.id, created: r.createdIds.length })
      } catch (err) {
        console.error(`Fel vid regenerering av ${c.id}:`, err)
      }
    }
    return results
  }

  /**
   * Legacy: kundens avtalsartiklar via importcontainern (synth-kunder).
   * Riktiga avtal läser sina egna rader i loadContractSources.
   */
  private static async getServiceItemsForCustomer(customerId: string, freq: BillingFrequency): Promise<ContractServiceItem[]> {
    try {
      const contractId = await ImportedCustomerContractService.findContract(customerId)
      if (!contractId) return []
      const { services } = await ImportedCustomerContractService.getItems(contractId)
      if (services.length === 0) return []
      const divisor = periodDivisor(freq)
      return services.map((s) => {
        const anyS = s as unknown as Record<string, unknown>
        return {
          case_billing_item_id: s.id,
          article_id: s.article_id,
          display_code: (anyS.service_code as string | null) ?? s.article_code ?? null,
          display_name: (anyS.service_name as string | null) ?? s.article_name ?? 'Avtalstjänst',
          quantity: s.quantity,
          unit_price: Math.round((Number(s.unit_price) * 100) / divisor) / 100,
          total_price: Math.round((Number(s.total_price) * 100) / divisor) / 100,
          vat_rate: Number(s.vat_rate),
          discount_percent: Number(s.discount_percent ?? 0),
          rot_rut_type: (anyS.rot_rut_type as string | null) ?? null,
          fastighetsbeteckning: (anyS.fastighetsbeteckning as string | null) ?? null,
        }
      })
    } catch (err) {
      console.error('Kunde inte hämta avtalsartiklar:', err)
      return []
    }
  }

  /** Rader för synth-avtal: importcontainerns § 4-rader, annars generisk. */
  private static async buildLegacyRows(customer: CustomerRow, planned: PlannedInvoice): Promise<InvoiceRowSpec[]> {
    const serviceItems = await this.getServiceItemsForCustomer(customer.id, customer.billing_frequency!)
    if (serviceItems.length > 0) {
      return serviceItems.map((it) => ({
        contract_id: null,
        line_kind: 'premium',
        case_billing_item_id: it.case_billing_item_id,
        article_id: null,
        article_code: it.display_code,
        article_name: it.display_name,
        quantity: it.quantity,
        unit_price: it.unit_price,
        total_price: it.total_price,
        vat_rate: it.vat_rate,
        discount_percent: it.discount_percent,
        rot_rut_type: it.rot_rut_type,
        fastighetsbeteckning: it.fastighetsbeteckning,
      }))
    }
    return [
      {
        contract_id: null,
        line_kind: 'generic',
        article_code: null,
        article_name: `${premiumLabel(planned)}, ${periodLabel(planned)}`,
        quantity: 1,
        unit_price: planned.amount,
        total_price: planned.amount,
        vat_rate: 25,
        discount_percent: 0,
      },
    ]
  }

  private static toItemRows(invoiceId: string, rows: InvoiceRowSpec[]): Array<Record<string, unknown>> {
    return toInvoiceItemRows(invoiceId, rows)
  }

  private static buildLegacyNotes(planned: PlannedInvoice): string {
    return `${premiumLabel(planned)} · Period ${periodLabel(planned)}`
  }

  // ------- Privata hjälpare för DB-skrivning -------

  private static async insertContractInvoice(
    customer: CustomerRow,
    planned: PlannedInvoice,
    contractId: string | null,
    entry?: BillingPlanEntry
  ): Promise<string> {
    const invoiceNumber = await this.generateInvoiceNumber()
    const rows = entry?.rows ?? (await this.buildLegacyRows(customer, planned))
    const notes = entry?.notes ?? this.buildLegacyNotes(planned)
    // Fakturadatum = planerarens invoiceDate (ledtid före periodstart, månad: periodstart)
    const createdAt = parseLocalDate(planned.invoiceDate).toISOString()
    const subtotal = Math.round(rows.reduce((s, r) => s + r.total_price, 0) * 100) / 100
    const vat = Math.round(rows.reduce((s, r) => s + (r.total_price * r.vat_rate) / 100, 0) * 100) / 100
    const marking = entry?.marking ?? customer.billing_reference ?? null
    // Signaturen av det som skrivs: ett utkast som senare inte stämmer med den är ändrat för hand
    const signature = await signatureFields(supabase, rows, { invoice_marking: marking, notes })

    const { data: inv, error } = await supabase
      .from('invoices')
      .insert({
        invoice_number: invoiceNumber,
        invoice_type: 'contract',
        customer_id: customer.id,
        contract_id: contractId,
        is_consolidated: entry?.consolidated ?? false,
        contract_invoice_kind: planned.kind ?? 'premium',
        // Glappfaktura per ärende: ärendet (cases.id). case_type är null som på
        // alla avtalsfakturor; fakturamodalen härleder 'contract'.
        case_id: entry?.caseId ?? null,
        case_type: null,
        customer_name: customer.company_name,
        customer_email: customer.billing_email ?? customer.contact_email,
        customer_phone: customer.contact_phone,
        customer_address: customer.billing_address ?? customer.contact_address,
        organization_number: customer.organization_number,
        subtotal,
        vat_amount: vat,
        total_amount: Math.round((subtotal + vat) * 100) / 100,
        status: 'pending_approval',
        requires_approval: false,
        billing_period_start: planned.periodStart,
        billing_period_end: planned.periodEnd,
        due_date: planned.dueDate,
        is_historical: false,
        invoice_marking: marking,
        notes,
        created_at: createdAt,
        ...signature,
        // Nya tilläggsregler: märkningsnyckeln (en tilläggsfaktura per referenskod)
        ...(entry?.markingKey !== undefined ? { marking_key: entry.markingKey } : {}),
        // Faktureringsgrupp (undefined = kolumnen skrivs inte)
        ...(entry?.billingGroupId !== undefined ? { addon_billing_group_id: entry.billingGroupId } : {}),
      })
      .select('id')
      .single()

    if (error) throw new Error(`Kunde inte skapa faktura: ${error.message}`)
    if (!inv) throw new Error('Faktura skapades ej')

    const { error: itemErr } = await supabase.from('invoice_items').insert(this.toItemRows(inv.id, rows))
    if (itemErr) throw new Error(`Kunde inte skapa fakturarad: ${itemErr.message}`)

    return inv.id
  }

  /**
   * Fortnox-kontrollens koppling: periodens utkast (eller den tomma perioden)
   * görs om till Fortnox-fakturan F-{nr} via samma import som § 6 använder.
   * Utkast som ändrats sedan planen räknades (skickats, fått Fortnox-nummer)
   * rörs inte. Indexerad träff på ett årsavtal lägger ett indexsteg i trappan
   * från periodstart, så att nästa års plan räknar på det nya beloppet.
   */
  private static async linkFortnoxInvoice(
    plan: BillingPlan,
    entry: BillingPlanEntry,
    candidate: FortnoxCandidate,
    contractId: string | null
  ): Promise<{ invoiceId: string; indexed: boolean; indexError?: string } | null> {
    if (!entry.planned) return null
    let customerId = entry.consolidated ? plan.customerId : (entry.customerId ?? plan.customerId)
    let periodStart = entry.planned.periodStart
    let periodEnd = entry.planned.periodEnd
    if (entry.existingId) {
      const { data: row } = await supabase
        .from('invoices')
        .select('customer_id, status, fortnox_document_number, billing_period_start, billing_period_end')
        .eq('id', entry.existingId)
        .maybeSingle()
      const r = row as { customer_id: string | null; status: string | null; fortnox_document_number: string | null; billing_period_start: string | null; billing_period_end: string | null } | null
      if (!r || !EDITABLE_STATUSES.has(r.status ?? 'draft') || r.fortnox_document_number) return null
      customerId = r.customer_id ?? customerId
      periodStart = r.billing_period_start ?? periodStart
      periodEnd = r.billing_period_end ?? periodEnd
    }
    const consolidated = !!entry.consolidated
    const coveredContractIds = consolidated
      ? [...new Set((entry.rows ?? []).map((r) => r.contract_id).filter((id): id is string => !!id))]
      : undefined
    const imported = await ContractInvoiceImportService.importForPeriod({
      fortnoxNumber: candidate.documentNumber,
      customerId,
      contractId: consolidated ? null : contractId,
      kind: entry.kind === 'equipment' ? 'equipment' : 'premium',
      periodStart,
      periodEnd,
      coveredContractIds,
      replaceInvoiceId: entry.existingId ?? null,
      removeInvoiceIds: entry.duplicateIds,
    })

    let indexed = false
    let indexError: string | undefined
    if (entry.action === 'link-fortnox-indexed' && !consolidated && contractId && (entry.kind ?? 'premium') === 'premium') {
      try {
        indexed = await this.addIndexStepFromFortnox(contractId, entry.planned, imported.subtotal, candidate.documentNumber)
      } catch (err) {
        indexError = err instanceof Error ? err.message : 'Kunde inte lägga indexsteget'
      }
    }
    return { invoiceId: imported.invoiceId, indexed, indexError }
  }

  /**
   * Indexsteg ur en indexerad Fortnox-faktura. Bara årsavtal: en period är
   * ett år, så fakturans belopp är årspremien. Delperiod (pro rata) eller
   * utrustning på samma faktura skalas med samma faktor. Finns redan en
   * indexering från periodstart görs ingenting.
   */
  private static async addIndexStepFromFortnox(
    contractId: string,
    planned: PlannedPeriod,
    net: number,
    fortnoxNumber: string
  ): Promise<boolean> {
    const { data: c } = await supabase.from('contracts').select('billing_frequency').eq('id', contractId).maybeSingle()
    if ((c as { billing_frequency?: string | null } | null)?.billing_frequency !== 'annual') return false
    const { data: same } = await supabase
      .from('contract_premium_events')
      .select('id')
      .eq('contract_id', contractId)
      .eq('effective_from', planned.periodStart)
      .eq('event_type', 'indexation')
      .limit(1)
    if ((same ?? []).length > 0) return false
    const plain = Math.abs(planned.subtotal - planned.annualInForce) < 1
    const annual = plain || planned.subtotal <= 0 ? Math.round(net) : Math.round((planned.annualInForce * net) / planned.subtotal)
    if (!(annual > 0)) return false
    // Systemets steg (kontorsroll räcker), inte addPremiumEvent som bara admin får
    const r = await ContractScopeService.addFortnoxIndexStep(contractId, {
      effectiveFrom: planned.periodStart,
      annualValue: annual,
      fortnoxNumber,
      note: `Indexerat belopp enligt Fortnox ${fortnoxNumber}`,
      // Planera fakturor skriver själv utkasten i samma apply
    }, { skipDraftSync: true })
    return r.inserted
  }

  /**
   * Historisk faktura direkt som status=paid, is_historical=true. Bara för
   * synth-avtal (kunder utan avtalsrad); riktiga avtal får 'uncovered'.
   */
  /**
   * En passerad period som fakturerats utanför portalen (systemet före
   * Fortnox, manuell faktura) registreras som historisk, betald faktura så
   * att planen räknar perioden som täckt. Motsvarar "koppla Fortnox-faktura"
   * för perioder som inte finns i Fortnox. Beloppet är det användaren anger,
   * märkt som ej verifierat i noteringen.
   */
  static async markPeriodInvoicedOutside(
    customerId: string,
    contractId: string | null,
    planned: PlannedInvoice,
    input: { amount: number; invoicedAt: string; note: string | null }
  ): Promise<string> {
    // Ett enhetsavtal faktureras på enhetens kundrad, inte på huvudkontoret:
    // annars hamnar historiken på fel kund i fakturafliken (Huddinge Pastorat
    // 2026-09-18). Avtalets egen customer_id vinner över den som anropade.
    let billedCustomerId = customerId
    if (contractId) {
      const { data: c } = await supabase.from('contracts').select('customer_id').eq('id', contractId).maybeSingle()
      const owner = (c as { customer_id?: string | null } | null)?.customer_id
      if (owner) billedCustomerId = owner
    }
    const customer = await this.loadCustomer(billedCustomerId)
    const label = contractId ? (await this.loadContractSources(contractId)).label : null
    const invoiceNumber = `HIST-${planned.periodStart.slice(0, 7)}-${billedCustomerId.slice(0, 8)}`
    const { data: dup } = await supabase.from('invoices').select('id').eq('invoice_number', invoiceNumber).maybeSingle()
    if (dup) throw new Error('Perioden är redan registrerad som fakturerad utanför portalen')

    const amount = Math.round(input.amount * 100) / 100
    const vat = Math.round(amount * 25) / 100
    const invoicedAt = parseLocalDate(input.invoicedAt).toISOString()
    const notes = `${premiumLabel(planned)} · Period ${periodLabel(planned)} · Fakturerad utanför portalen ${input.invoicedAt}, belopp ej verifierat mot Fortnox.${
      input.note ? ` ${input.note}` : ''
    }`

    const { data: inv, error } = await supabase
      .from('invoices')
      .insert({
        invoice_number: invoiceNumber,
        invoice_type: 'contract',
        contract_invoice_kind: planned.kind ?? 'premium',
        is_consolidated: false,
        customer_id: customer.id,
        contract_id: contractId,
        case_id: null,
        case_type: null,
        customer_name: customer.company_name,
        customer_email: customer.billing_email ?? customer.contact_email,
        customer_phone: customer.contact_phone,
        customer_address: customer.billing_address ?? customer.contact_address,
        organization_number: customer.organization_number,
        subtotal: amount,
        vat_amount: vat,
        total_amount: Math.round((amount + vat) * 100) / 100,
        status: 'paid',
        requires_approval: false,
        billing_period_start: planned.periodStart,
        billing_period_end: planned.periodEnd,
        due_date: input.invoicedAt,
        booked_at: invoicedAt,
        sent_at: invoicedAt,
        paid_at: invoicedAt,
        is_historical: true,
        notes,
        created_at: invoicedAt,
      })
      .select('id')
      .single()
    if (error) throw new Error(`Kunde inte registrera perioden: ${error.message}`)
    if (!inv) throw new Error('Perioden registrerades inte')

    const { error: itemErr } = await supabase.from('invoice_items').insert(
      this.toItemRows(inv.id, [
        {
          contract_id: contractId,
          line_kind: 'premium',
          article_code: null,
          article_name: `${premiumLabel(planned)} ${label ?? 'avtal'}, ${periodLabel(planned)} (fakturerad utanför portalen)`,
          quantity: 1,
          unit_price: amount,
          total_price: amount,
          vat_rate: 25,
          discount_percent: 0,
        },
      ])
    )
    if (itemErr) throw new Error(`Kunde inte skapa fakturarad: ${itemErr.message}`)
    return inv.id
  }

  private static async insertHistoricalPaidInvoice(customer: CustomerRow, planned: PlannedInvoice, contractId: string | null): Promise<string> {
    const invoiceNumber = await this.generateInvoiceNumber()
    const periodStart = parseLocalDate(planned.periodStart)
    const bookedSentAt = periodStart.toISOString()
    const paidAt = parseLocalDate(planned.dueDate).toISOString()
    const rows = await this.buildLegacyRows(customer, planned)
    const notes = `${this.buildLegacyNotes(planned)} · Autogenererad historik utan Fortnox-verifikat`

    const { data: inv, error } = await supabase
      .from('invoices')
      .insert({
        invoice_number: invoiceNumber,
        invoice_type: 'contract',
        customer_id: customer.id,
        contract_id: contractId,
        case_id: null,
        case_type: null,
        customer_name: customer.company_name,
        customer_email: customer.billing_email ?? customer.contact_email,
        customer_phone: customer.contact_phone,
        customer_address: customer.billing_address ?? customer.contact_address,
        organization_number: customer.organization_number,
        subtotal: planned.amount,
        vat_amount: planned.vatAmount,
        total_amount: planned.totalAmount,
        status: 'paid',
        requires_approval: false,
        billing_period_start: planned.periodStart,
        billing_period_end: planned.periodEnd,
        due_date: planned.dueDate,
        booked_at: bookedSentAt,
        sent_at: bookedSentAt,
        paid_at: paidAt,
        is_historical: true,
        notes,
        created_at: bookedSentAt,
      })
      .select('id')
      .single()

    if (error) throw new Error(`Kunde inte skapa historisk faktura: ${error.message}`)
    if (!inv) throw new Error('Historisk faktura skapades ej')

    const { error: itemErr } = await supabase.from('invoice_items').insert(this.toItemRows(inv.id, rows))
    if (itemErr) throw new Error(`Kunde inte skapa fakturarad: ${itemErr.message}`)

    return inv.id
  }

  private static async backfillHistoricalPaid(invoiceId: string, customer: CustomerRow, planned: PlannedInvoice, contractId: string | null): Promise<void> {
    const periodStart = parseLocalDate(planned.periodStart)
    const bookedSentAt = periodStart.toISOString()
    const paidAt = parseLocalDate(planned.dueDate).toISOString()
    const rows = await this.buildLegacyRows(customer, planned)

    const updatePayload: Record<string, unknown> = {
      status: 'paid',
      requires_approval: false,
      booked_at: bookedSentAt,
      sent_at: bookedSentAt,
      paid_at: paidAt,
      is_historical: true,
      notes: `${this.buildLegacyNotes(planned)} · Autogenererad historik utan Fortnox-verifikat`,
      created_at: bookedSentAt,
    }
    if (contractId) updatePayload.contract_id = contractId

    // Makulerade fakturor ändras aldrig
    const { data: hit, error } = await supabase.from('invoices').update(updatePayload).eq('id', invoiceId).neq('status', 'cancelled').select('id')
    if (error) throw new Error(`Kunde inte backfilla historisk: ${error.message}`)
    if (!hit || hit.length === 0) return

    await supabase.from('invoice_items').delete().eq('invoice_id', invoiceId)
    const { error: itemErr } = await supabase.from('invoice_items').insert(this.toItemRows(invoiceId, rows))
    if (itemErr) throw new Error(`Kunde inte uppdatera fakturarader: ${itemErr.message}`)
  }

  /**
   * Skriver om ett avtalsutkast enligt planen (Planera fakturor, regenerering).
   * Bara redigerbara utkast utan Fortnox-nummer: villkoret gäller i själva
   * skrivningen, inte bara i planen. Raderna, summorna och signaturen byts i
   * en transaktion (contract_draft_replace_rows) när migrationen 20261202 är
   * körd, annars som förut. Returnerar false när fakturan inte längre fick skrivas.
   */
  private static async updateContractInvoice(
    invoiceId: string,
    customer: CustomerRow,
    planned: PlannedInvoice,
    contractId: string | null,
    entry?: BillingPlanEntry
  ): Promise<boolean> {
    const rows = entry?.rows ?? (await this.buildLegacyRows(customer, planned))
    const notes = entry?.notes ?? this.buildLegacyNotes(planned)
    const { data: current, error: readErr } = await supabase
      .from('invoices')
      .select('id, status, fortnox_document_number, invoice_number, invoice_marking')
      .eq('id', invoiceId)
      .maybeSingle()
    if (readErr) throw new Error(`Kunde inte läsa fakturan: ${readErr.message}`)
    const cur = current as { status: string | null; fortnox_document_number: string | null; invoice_number: string | null; invoice_marking: string | null } | null
    if (!cur || !EDITABLE_STATUSES.has(cur.status ?? '') || cur.fortnox_document_number || (cur.invoice_number ?? '').startsWith('F-')) return false
    const marking = entry?.marking !== undefined ? entry.marking : cur.invoice_marking

    const updatePayload: Record<string, unknown> = {
      customer_name: customer.company_name,
      customer_email: customer.billing_email ?? customer.contact_email,
      customer_phone: customer.contact_phone,
      customer_address: customer.billing_address ?? customer.contact_address,
      organization_number: customer.organization_number,
      billing_period_start: planned.periodStart,
      billing_period_end: planned.periodEnd,
      due_date: planned.dueDate,
      created_at: parseLocalDate(planned.invoiceDate).toISOString(),
      notes,
      requires_approval: false,
    }
    if (contractId) updatePayload.contract_id = contractId
    if (entry?.marking !== undefined) updatePayload.invoice_marking = entry.marking
    if (entry?.markingKey !== undefined) updatePayload.marking_key = entry.markingKey
    if (entry?.billingGroupId !== undefined) updatePayload.addon_billing_group_id = entry.billingGroupId
    if (entry?.caseId !== undefined) updatePayload.case_id = entry.caseId
    if (entry?.consolidated) updatePayload.is_consolidated = true
    if (planned.kind) updatePayload.contract_invoice_kind = planned.kind

    const { data: hit, error } = await supabase
      .from('invoices')
      .update(updatePayload)
      .eq('id', invoiceId)
      .in('status', [...EDITABLE_STATUSES])
      .is('fortnox_document_number', null)
      .select('id')
    if (error) throw new Error(`Kunde inte uppdatera faktura: ${error.message}`)
    if (!hit || hit.length === 0) return false

    // Rader, summor och signatur: i en transaktion när contract_draft_replace_rows
    // finns, annars från klienten med färsk kontroll. Planera fakturor är ett val
    // av en människa: raderna skrivs över även om de ändrats för hand
    // (expectedItems null), men aldrig på en faktura som fått Fortnox-nummer.
    const w = await replaceContractDraftRows(supabase, { invoiceId, expectedItems: null, rows, marking, notes })
    if (!w.ok) {
      // Låst, borta eller räknas om av en annan körning: inget skrivet
      if (w.reason === 'locked_fortnox' || w.reason === 'locked_status' || w.reason === 'not_found' || w.reason === 'concurrent') return false
      throw new Error(`Kunde inte skriva fakturaraderna: ${w.reason}`)
    }
    return true
  }

  // Bara ett förslag med rätt prefix: databasens trigger trg_invoices_assign_free_number
  // sätter det slutliga numret ur invoice_number_counters (alltid uppåt, 3.132.20).
  // Läs numret från den sparade raden om det behövs.
  private static async generateInvoiceNumber(): Promise<string> {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const prefix = `INV-${year}${month}`
    // Högsta befintliga sekvensnummer i stället för count(): count räknar inte
    // raderade rader, vilket kolliderar när rader städats bort.
    const { data } = await supabase
      .from('invoices')
      .select('invoice_number')
      .like('invoice_number', `${prefix}-%`)
      .order('invoice_number', { ascending: false })
      .limit(1)
      .maybeSingle()
    let nextSeq = 1
    if (data?.invoice_number) {
      const match = /-(\d+)$/.exec(data.invoice_number)
      if (match) nextSeq = parseInt(match[1], 10) + 1
    }
    return `${prefix}-${String(nextSeq).padStart(4, '0')}`
  }
}
