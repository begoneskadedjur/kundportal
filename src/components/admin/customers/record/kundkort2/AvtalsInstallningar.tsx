// src/components/admin/customers/record/kundkort2/AvtalsInstallningar.tsx
// Avtalets inställningsgrupper i nya kundkortet. Sedan 3.160.0 i kundkortets
// egen stil: de åtta grupperna (Avtalet, Omfattning, Prislista, Uppföljning,
// Innehåll och utrustning, Fakturering, Referenser, Löptid) och Puls sist är
// avsnitt i samma kort som avetableringsavgiften, en grupp öppen i taget.
// Det som saknas i en grupp står i dess rubrikrad. Grupperna ligger i
// AvtalsGrupper.tsx och pulsen i AvtalsPuls.tsx; gamla panelen
// (ContractSettingsDrawer) används inte här längre.
//
// Skrivningarna är desamma som gamla avtalskartans: samma tjänster
// (ContractScopeService, PremiumReviewService, ContractReviewService m.fl.),
// samma texter, och uppföljningen och fakturaplanen räknas med de utbrutna
// modulerna contractFollowup.ts och contractPlanEntries.ts.
//
// Det kartan gjorde med drag och släpp görs här med knappar: Lägg till
// enheter i § 1 (LaggTillEnheter), Besluta tillägg (kundkortets
// AddonDecisionModal via onDecideBricks) och Planera fakturor
// (useFakturaKontroll via onOpenPlan).
//
// Kundkort 3, etapp 6: med children ritar avsnittet (Avtal och innehåll)
// själv grupperna som egna sektioner, flera synliga samtidigt. Datan,
// skrivningarna och rutorna stannar här (AvtalsVy).

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../../../ui/Modal'
import Button from '../../../../ui/Button'
import { Icon } from '../../../../icons/Icon'
import {
  contractDisplayName,
  contractEffectiveAnnualValue,
  customerRowName,
  formatKr,
  isEndedContract,
  isImportedContract,
  oneflowContractUrl,
  type CustomerRecordData,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
} from '../../../../../hooks/useCustomerRecord'
import { isTerminatedButRunning, todayKey } from '../../../../../utils/contractLifecycle'
import { ContractScopeService, FrameworkAgreementService } from '../../../../../services/contractScopeService'
import { PremiumReviewService } from '../../../../../services/premiumReviewService'
import { ContractReviewService, type ContractReviewInfo } from '../../../../../services/contractReviewService'
import { ContractInvoiceGenerator, type BillingPlan } from '../../../../../services/contractInvoiceGenerator'
import { checkPlanAgainstFortnox, hasFortnoxCheckCandidates, type FortnoxInvoiceCache } from '../../../../../services/fortnoxPlanCheck'
import { ContractDraftSync } from '../../../../../services/contractDraftSync'
import { PriceListService } from '../../../../../services/priceListService'
import { adhocGroupingOf } from '../../../../../services/customerBillingService'
import type { PriceList } from '../../../../../types/articles'
import type { AddonBrick } from '../../../../../types/addonStations'
import type { CaseBillingItemWithRelations } from '../../../../../types/caseBilling'
import type { StationCount } from '../../../../../hooks/useAddonBricks'
import { useAuth } from '../../../../../contexts/AuthContext'
import { useTechnicians } from '../../../../../hooks/useTechnicians'
import { useContractTypeOptions } from '../../../../../hooks/useContractTypeOptions'
import { useFrameworkAgreements } from '../../../../../hooks/useFrameworkAgreements'
import {
  SETTINGS_GROUPS,
  SETTINGS_GROUP_HINT,
  SETTINGS_GROUP_LABEL,
  computeCompleteness,
  type CompletenessItem,
  type CompletenessResult,
  type SettingsGroup,
} from '../contractCompleteness'
import { useContractContent } from '../ContractContentSection'
import { useAvropCatalog } from '../ContractPriceListSection'
import { indexStatusSignal, useContractIndexStatus } from '../ContractIndexPanels'
import { useAddonLedger } from '../../../../../hooks/useAddonLedger'
import { useContractFinancials } from '../../../../../hooks/useContractFinancials'
import {
  AvtaletGrupp,
  FaktureringGrupp,
  InnehallGrupp,
  LoptidGrupp,
  OmfattningGrupp,
  PrislistaGrupp,
  ReferenserGrupp,
  UppfoljningGrupp,
  type GruppData,
} from './AvtalsGrupper'
import AvtalsPuls, { type AvtalsPulsProps } from './AvtalsPuls'
import { InfoTip, Sektion, StatusPunkt } from './ui'
import { TABELL_HUVUD } from './styles'
import { GRUPP_HJALP } from './installningarHjalp'

const PULS_HINT = 'Nästa faktura, besök, ärenden, marginal och stationer'
/** Grupplistans kolumner: grupp, läge och pilen (läget under gruppen på mobil) */
const GRUPP_KOLUMNER = 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_22px]'
import ContractHistoryModal, { type HistoryTab } from '../ContractHistoryModal'
import LinkFortnoxInvoiceModal, { type LinkFortnoxTarget } from '../LinkFortnoxInvoiceModal'
import { toastWithDraftSync } from '../draftSyncFeedback'
import { AngraUppsagningModal, SagUppAvtaletModal, angraUppsagningen, sagUppAvtalet } from '../AvtalUppsagning'
import SagUppEnhetModal from '../../SagUppEnhetModal'
import ContractCaseServiceSelector from '../../ContractCaseServiceSelector'
import { SignedAtModal, SitePlanModal, VisitFrequencyModal } from '../contractSettingsModals'
import {
  activeScopeByContractOf,
  buildContractFollowup,
  contractLocations,
  coveredLocationsOf,
  type UnitFollowup,
} from '../contractFollowup'
import { buildPlanEntriesByContract, fortnoxCheckKeys, hasPlannedInvoice } from '../contractPlanEntries'
import LaggTillEnheter from './LaggTillEnheter'
import { isoDate } from './agreement'

interface Props {
  data: CustomerRecordData
  contract: RecordContract
  /** Öppen grupp (null = alla ihopfällda) */
  group: SettingsGroup | null
  /** Ändras vid varje hopp utifrån: gruppen öppnas, scrollas fram och markeras */
  jumpKey?: number
  onChangeGroup: (g: SettingsGroup | null) => void
  /** Läs om kundkortet efter en skrivning */
  onChanged: () => void | Promise<void>
  /** Arbetslistans Avtalsdag att kontrollera: kontrollformuläret öppet direkt */
  focusAnchor?: boolean
  /** Obeslutade tilläggsstationer i avtalets omfattning */
  bricks: AddonBrick[]
  stationCount: StationCount | null
  /** Besluta tillägg i kundkortets beslutsruta */
  onDecideBricks: (bricks: AddonBrick[], zone: 'premium' | 'equipment') => void
  /** Kontrollera fakturorna (kundkortets fakturakontroll) */
  onOpenPlan: () => void
  /** Bumpas när fakturakontrollen skrivit eller ett tillägg beslutats: fakturaplanen läses om */
  reloadKey: number
  /** Avtalet raderades (bara portalskapade avtal utan historik) */
  onDeleted: () => void
  /**
   * Kundkortets avsnitt (4.0.0): bara de här grupperna visas, i den här
   * ordningen, och den första är öppen när ingen grupp är vald. Saknas =
   * alla åtta grupperna och Puls.
   */
  grupper?: (SettingsGroup | 'puls')[]
  /** Rubriken över grupperna, annars Inställningar för <avtalet> */
  rubrik?: string
  /**
   * Säg upp avtalet och Ångra uppsägning visas inte i gruppen Löptid (avsnittet
   * Löptid och uppsägning har redan knappen, samma rutor)
   */
  utanUppsagning?: boolean
  /**
   * Kundkort 3, etapp 6: avsnittet ritar grupperna själv i stället för
   * grupplistan (flera grupper synliga samtidigt). Rutorna ritas ändå här.
   */
  children?: (vy: AvtalsVy) => ReactNode
  /**
   * Tilläggsstationer att besluta beslutas under Stationer och tillägg: gruppen
   * Innehåll visar då antalet och en länk dit i stället för beslutslistan
   */
  onOppnaBeslut?: () => void
}

/**
 * Det ett avsnitt behöver för att rita avtalets grupper själv: gruppernas
 * gemensamma data, vad som saknas, pulsen och handlingarna. Redigerar är den
 * grupp vars ändringsläge är öppet (samma state som grupplistans öppna grupp,
 * så ett hopp utifrån öppnar och markerar den).
 */
export interface AvtalsVy {
  d: GruppData
  completeness: CompletenessResult
  /** Det som saknas och varningarna, i den ordningen */
  saknas: CompletenessItem[]
  /** Pulsen (kompakt = fyra siffror och resten bakom Visa hela pulsen) */
  puls: (extra?: Pick<AvtalsPulsProps, 'kompakt'>) => ReactNode
  /** Gruppens redigerbara innehåll (samma komponent som i grupplistan) */
  grupp: (g: SettingsGroup) => ReactNode
  redigerar: (g: SettingsGroup | 'puls') => boolean
  vaxla: (g: SettingsGroup | 'puls') => void
  /** Öppna gruppens ändringsläge, scrolla fram och markera */
  hoppaTill: (g: SettingsGroup) => void
  /** Ref för gruppens sektion (scroll och markering vid hopp) */
  gruppRef: (g: SettingsGroup | 'puls') => (el: HTMLElement | null) => void
  markerad: SettingsGroup | 'puls' | null
  oppnaHistorik: (tab: HistoryTab) => void
  review: ContractReviewInfo | null
  /** Markera avtalet som kontrollerat (samma skrivning som gruppen Fakturering) */
  markeraKontrollerat: () => Promise<void>
}

/**
 * Fortnox-kontrollen per fakturaplan. Planen delas mellan avsnitten
 * (planCombinedShared), så samma plan behöver bara kontrolleras en gång.
 */
const FORTNOX_KONTROLL = new WeakMap<BillingPlan[], Promise<Set<string>>>()

export default function AvtalsInstallningar(p: Props) {
  const { data, contract } = p
  const { root, units, contracts, contractSites, premiumEvents, cases, inspections, schedules, contractEvents, additions, billingItems } = data
  const { profile } = useAuth()
  const { technicians } = useTechnicians()
  const { options: contractTypes } = useContractTypeOptions()
  const [contentReloadKey, setContentReloadKey] = useState(0)
  const [plansKey, setPlansKey] = useState(0)
  const frameworks = useFrameworkAgreements(root.id, contracts.map((c) => c.framework_id ?? null), contentReloadKey)
  const [priceLists, setPriceLists] = useState<PriceList[]>([])
  const [busy, setBusy] = useState(false)

  // Rutorna som panelen öppnar
  const [signedAtOpen, setSignedAtOpen] = useState(false)
  const [frequencyOpen, setFrequencyOpen] = useState(false)
  const [sitePlan, setSitePlan] = useState<UnitFollowup | null>(null)
  const [priceListOpen, setPriceListOpen] = useState(false)
  const [contentOpen, setContentOpen] = useState(false)
  const [history, setHistory] = useState<{ tab: HistoryTab; unitFilter: string } | null>(null)
  const [fortnoxTarget, setFortnoxTarget] = useState<LinkFortnoxTarget | null>(null)
  const [terminateOpen, setTerminateOpen] = useState(false)
  const [reactivateOpen, setReactivateOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [siteTerminate, setSiteTerminate] = useState<{ cs: RecordContractSite; unitName: string } | null>(null)
  const [addUnitsOpen, setAddUnitsOpen] = useState(false)

  useEffect(() => {
    PriceListService.getActivePriceLists()
      .then(setPriceLists)
      .catch(() => setPriceLists([]))
  }, [])

  // ---- Härledd data (samma regler som gamla avtalskartan) ----
  const today = todayKey()
  const derived = useMemo(() => {
    const family = [root, ...units]
    const customerById = new Map(family.map((c) => [c.id, c]))
    const unitIds = new Set(units.map((u) => u.id))
    const isSingleSite = units.length === 0
    const locations = contractLocations(root, units)
    const locationIds = new Set(locations.map((l) => l.id))
    const activeScopeByContract = activeScopeByContractOf(contractSites, today)
    // Papper = riktiga levande avtal (kartans papper)
    const papers = contracts.filter((c) => !c.fromCustomerRow && !isImportedContract(c) && !isEndedContract(c))
    return { customerById, unitIds, isSingleSite, locations, locationIds, activeScopeByContract, papers }
  }, [root, units, contractSites, contracts, today])
  const { customerById, unitIds, isSingleSite, locations, locationIds, activeScopeByContract, papers } = derived

  const followup = useMemo(
    () => buildContractFollowup(contract, { activeScopeByContract, cases, inspections, locations, locationIds, schedules, today }),
    [contract, activeScopeByContract, cases, inspections, locations, locationIds, schedules, today]
  )
  const events = useMemo(() => premiumEvents.filter((e) => e.contract_id === contract.id), [premiumEvents, contract.id])
  const scope = activeScopeByContract.get(contract.id) ?? []
  const coveredLocations = coveredLocationsOf(contract, locations, customerById, activeScopeByContract)
  const unitNameOf = (id: string) => customerRowName(customerById.get(id) ?? ({ company_name: 'Enhet' } as RecordCustomer))
  const priceListName = (id: string | null | undefined) => priceLists.find((pl) => pl.id === id)?.name ?? null
  const invoiceMode: 'per_contract' | 'consolidated' =
    (root as unknown as { contract_invoice_mode?: string | null }).contract_invoice_mode === 'consolidated' ? 'consolidated' : 'per_contract'
  const isAvrop = contract.contract_type === 'Avropsavtal' || contract.label === 'Avropsavtal'
  const canEditAdhoc =
    profile?.role === 'admin' || profile?.role === 'koordinator' || !!profile?.is_admin || !!profile?.is_koordinator
  const confirmerName = () => profile?.display_name || profile?.technicians?.name || profile?.email || null

  // ---- Fakturaplanen för § 6 och kompletthetens fakturadelar ----
  const [billingPlans, setBillingPlans] = useState<BillingPlan[]>([])
  // Planen när gruppen monteras delas med kundkortets kommande fakturor och
  // andra avsnitt (planCombinedShared). Ändras något av underlaget (efter en
  // sparning eller när kundkortet lästs om) räknas den färskt.
  const planUnderlag = useRef<unknown[] | null>(null)
  useEffect(() => {
    let cancelled = false
    const underlag: unknown[] = [root.id, contentReloadKey, plansKey, p.reloadKey, contracts]
    const fresh = planUnderlag.current !== null && underlag.some((v, i) => v !== planUnderlag.current?.[i])
    planUnderlag.current = underlag
    ContractInvoiceGenerator.planCombinedShared(root.id, { fresh })
      .then((plans) => {
        if (!cancelled) setBillingPlans(plans)
      })
      .catch((err) => {
        console.error('[Kundkortet] Kunde inte planera fakturor:', err)
        if (!cancelled) setBillingPlans([])
      })
    return () => {
      cancelled = true
    }
  }, [root.id, contentReloadKey, plansKey, p.reloadKey, contracts])

  // Fortnox-kontrollen i bakgrunden: utkast för perioder som börjat och vars
  // faktura redan finns i Fortnox räknas som okopplade.
  const fortnoxCache = useRef<FortnoxInvoiceCache>(new Map())
  useEffect(() => {
    fortnoxCache.current = new Map()
  }, [plansKey, p.reloadKey, root.id])
  const [fortnoxUnlinked, setFortnoxUnlinked] = useState<Set<string>>(() => new Set())
  const [handEditedIds, setHandEditedIds] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    let cancelled = false
    const merged = billingPlans.length ? ContractInvoiceGenerator.mergePlans(root.id, billingPlans) : null
    const existingIds = [...new Set((merged?.entries ?? []).map((e) => e.existingId).filter((id): id is string => !!id))]
    ContractDraftSync.getHandEditedFlags(existingIds)
      .then((flags) => {
        if (!cancelled) setHandEditedIds(new Set([...flags.entries()].filter(([, v]) => v === 'hand_edited').map(([k]) => k)))
      })
      .catch((err) => console.warn('[Kundkortet] Handflaggorna kunde inte läsas:', err))
    if (!merged || !hasFortnoxCheckCandidates(merged)) {
      setFortnoxUnlinked(new Set())
      return () => {
        cancelled = true
      }
    }
    // Samma plan (delad mellan avsnitten) kontrolleras mot Fortnox en gång
    let kontroll = FORTNOX_KONTROLL.get(billingPlans)
    if (!kontroll) {
      kontroll = checkPlanAgainstFortnox(merged, fortnoxCache.current).then((r) => fortnoxCheckKeys(r.plan.entries).unlinked)
      FORTNOX_KONTROLL.set(billingPlans, kontroll)
      kontroll.catch(() => FORTNOX_KONTROLL.delete(billingPlans))
    }
    kontroll
      .then((unlinked) => {
        if (!cancelled) setFortnoxUnlinked(unlinked)
      })
      .catch((err) => {
        console.warn('[Kundkortet] Fortnox-kontrollen misslyckades:', err)
        if (!cancelled) setFortnoxUnlinked(new Set())
      })
    return () => {
      cancelled = true
    }
  }, [billingPlans, root.id])
  const planEntries = useMemo(
    () => buildPlanEntriesByContract(billingPlans, fortnoxUnlinked).get(contract.id) ?? [],
    [billingPlans, fortnoxUnlinked, contract.id]
  )

  // ---- Kontrollerat avtal ----
  const [review, setReview] = useState<ContractReviewInfo | null>(null)
  const [reviewKey, setReviewKey] = useState(0)
  useEffect(() => {
    let cancelled = false
    ContractReviewService.getReviewStates([contract.id])
      .then((m) => {
        if (!cancelled) setReview(m.get(contract.id) ?? null)
      })
      .catch((err) => console.warn('[Kundkortet] Avtalskontrollen kunde inte läsas:', err))
    return () => {
      cancelled = true
    }
  }, [contract, events, reviewKey])

  const afterBilling = async () => {
    await p.onChanged()
    setPlansKey((k) => k + 1)
  }

  // ---- Skrivningarna, samma som gamla avtalskartan ----
  const c = contract
  const name = contractDisplayName(c)

  const run = async (fn: () => Promise<void>, fail: string) => {
    setBusy(true)
    try {
      await fn()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : fail)
    } finally {
      setBusy(false)
    }
  }

  const savePremium = async (input: { annualValue: number | null; billingFrequency: string | null; billingAnchorMonth: number | null }) => {
    // Har avtalet en premietrappa ändras årspremien bara via Korrigera pris
    // (admin och bekräftelse, 2026-12-01). Här sparas då bara frekvens och
    // ankarmånad. Första startpriset (ingen trappa) sätts som förut.
    const steps = [...events].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
    const lockedPrice = steps.length > 0
    if (lockedPrice) {
      const target = steps.filter((s) => s.effective_from <= today).pop() ?? steps[0]
      input = { ...input, annualValue: Number(target.annual_value) }
    }
    try {
      const { draftSync } = await ContractScopeService.setPremium(c.id, input)
      // Premie att bekräfta: att ändra premien är en bekräftelse
      const prevAnnual = c.annual_value == null ? null : Number(c.annual_value)
      if (!lockedPrice && c.premium_needs_review && input.annualValue != null && input.annualValue > 0 && Math.round(input.annualValue) !== prevAnnual) {
        await PremiumReviewService.confirmPremium(c.id, profile?.id ?? null, confirmerName())
      }
      const rhythmChanged =
        (input.billingFrequency ?? null) !== (c.billing_frequency ?? null) ||
        (input.billingAnchorMonth ?? null) !== (c.billing_anchor_month ?? null)
      toastWithDraftSync(
        (lockedPrice
          ? `Faktureringen sparad för ${name}.`
          : input.annualValue
            ? `Årspremie ${formatKr(input.annualValue)} sparad för ${name}.`
            : `Premien borttagen från ${name}.`) + (rhythmChanged ? ' Kontrollera fakturorna, utkast med gammal rytm kan behöva tas bort.' : ''),
        draftSync
      )
      await afterBilling()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara premien')
      throw err
    }
  }

  const confirmPremium = async () => {
    try {
      await PremiumReviewService.confirmPremium(c.id, profile?.id ?? null, confirmerName())
      toast.success(`Premien är bekräftad för ${name}.`)
      await p.onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte bekräfta premien')
      throw err
    }
  }

  const addPremiumEvent = async (input: { eventType: 'step_up' | 'indexation' | 'adjustment'; effectiveFrom: string; annualValue: number; note: string | null }) => {
    try {
      const { draftSync } = await ContractScopeService.addPremiumEvent(c.id, input)
      toastWithDraftSync(
        `${input.eventType === 'indexation' ? 'Indexjustering' : 'Nytt steg'} från ${isoDate(input.effectiveFrom)}: ${formatKr(input.annualValue)}/år.`,
        draftSync
      )
      await afterBilling()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara steget')
      throw err
    }
  }

  // Korrigera pris är skrivet: premie att bekräfta släpps, sedan läses kortet och planen om
  const afterPriceCorrection = async () => {
    if (c.premium_needs_review) {
      try {
        await PremiumReviewService.confirmPremium(c.id, profile?.id ?? null, confirmerName())
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte bekräfta premien')
      }
    }
    await afterBilling()
  }

  const markReviewed = async () => {
    try {
      await ContractReviewService.markReviewed(c.id, { profileId: profile?.id ?? null, name: confirmerName() })
      toast.success(`${name} är markerat som kontrollerat.`)
      setReviewKey((k) => k + 1)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte markera avtalet som kontrollerat')
      throw err
    }
  }

  const saveTerm = async (input: { startDate: string | null; endDate: string | null; noticePeriodMonths: number | null }) => {
    try {
      await ContractScopeService.setTerm(c.id, input)
      toast.success(`Löptid sparad för ${name}.`)
      await p.onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara löptiden')
      throw err
    }
  }

  const saveRenewal = async (input: { renewalMode: 'rolling' | 'fixed' | 'option'; optionUntil: string | null; optionDecisionDeadline: string | null; reminderDays: number | null }) => {
    try {
      await ContractScopeService.setRenewal(c.id, input)
      toast.success(
        input.renewalMode === 'option'
          ? 'Option registrerad. Kundansvarig påminns före beslutsdatumet.'
          : input.renewalMode === 'fixed'
            ? 'Fast slutdatum med påminnelse registrerat.'
            : 'Avtalet löper vidare tills det sägs upp.'
      )
      await p.onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara förlängningsläget')
      throw err
    }
  }

  const exerciseOption = async () => {
    try {
      const newEnd = await ContractScopeService.exerciseOption(c.id)
      toast.success(`Option nyttjad: ${name} gäller nu till ${isoDate(newEnd)}. Fakturorna för nästa period skapas på sitt fakturadatum, kontrollera fakturorna om du vill se dem.`)
      await afterBilling()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte nyttja optionen')
      throw err
    }
  }

  const saveInvoiceReference = async (input: { invoiceReference: string | null; diaryNumber: string | null }) => {
    try {
      await ContractScopeService.setInvoiceReference(c.id, input)
      toast.success('Avtalets referens sparad. Skrivs på årspremiefakturan.')
      await p.onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara referensen')
      throw err
    }
  }

  const saveUnitReference = async (unit: RecordCustomer, code: string | null) => {
    try {
      await ContractScopeService.setUnitBillingReference(unit.id, code, { contractId: c.id, unitName: customerRowName(unit) })
      toast.success(
        code
          ? `Er referens ${code} sparad på ${customerRowName(unit)} (Märkning faktura). Förifylls på enhetens ärenden.`
          : `Er referens borttagen från ${customerRowName(unit)}.`
      )
      await p.onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara referenskoden')
      throw err
    }
  }

  /**
   * Kundansvarig följer AVTALET och dess omfattning: speglas bara till
   * kundraden avtalet bor på och enheterna i § 1, aldrig hela familjen.
   */
  const saveAccountManager = (managerName: string | null, email: string | null) =>
    run(async () => {
      const covered = new Set<string>()
      if (c.customer_id) covered.add(c.customer_id)
      if (c.covers_all_sites) locations.forEach((l) => covered.add(l.id))
      else for (const cs of scope) covered.add(cs.customer_id)
      await ContractScopeService.setAccountManager(c.id, managerName, email, [...covered])
      toast.success(
        managerName ? `Kundansvarig för ${name} är nu ${managerName}, gäller enheterna i avtalets omfattning.` : 'Kundansvarig borttagen från avtalet.'
      )
      await p.onChanged()
    }, 'Kunde inte spara kundansvarig')

  const changeContractType = (typeName: string) =>
    run(async () => {
      await ContractScopeService.setContractType(c.id, typeName)
      toast.success(`Avtalstyp satt till ${typeName}.`)
      await p.onChanged()
    }, 'Kunde inte ändra avtalstyp')

  const clearCoversAll = () =>
    run(async () => {
      await ContractScopeService.setCoversAllSites(c.id, false)
      toast.success(`${name} styrs nu per enhet. Lägg till enheterna som ska omfattas.`)
      await p.onChanged()
    }, 'Kunde inte ändra omfattningsläget')

  const changeLineBillingModel = async (item: CaseBillingItemWithRelations, model: 'premium' | 'per_year' | 'per_month' | 'per_round') => {
    try {
      await ContractScopeService.setLineBillingModel(c.id, item.id, model, item.service_name ?? item.article_name)
      toast.success(`${item.service_name ?? item.article_name}: ${model === 'per_year' ? 'per styck och år' : model === 'per_round' ? 'per kontrollrunda' : 'ingår i premien'}.`)
      setContentReloadKey((k) => k + 1)
      setPlansKey((k) => k + 1)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte ändra faktureringsläge')
      throw err
    }
  }

  const changePriceList = (priceListId: string | null) =>
    run(async () => {
      setPriceListOpen(false)
      if ((c.price_list_id ?? null) === priceListId) return
      await ContractScopeService.setPriceList(c.id, priceListId, { from: priceListName(c.price_list_id), to: priceListName(priceListId) })
      toast.success(
        priceListId
          ? `Prislistan för ${name} är nu ${priceListName(priceListId) ?? 'uppdaterad'}, gäller nya ärenden direkt.`
          : `Prislistan togs bort från ${name}, kundens prislista gäller.`
      )
      await p.onChanged()
    }, 'Kunde inte byta prislista')

  const saveFrequency = (frequency: string | null, visitsPerYear: number | null) =>
    run(async () => {
      setFrequencyOpen(false)
      await ContractScopeService.setVisitFrequency(c.id, frequency, visitsPerYear)
      toast.success(
        frequency
          ? `Besöksfrekvens sparad${visitsPerYear ? `, ${visitsPerYear} besök per år` : ''}. Syns nu vid schemaläggning.`
          : 'Avtalet har ingen fast besöksfrekvens.'
      )
      await p.onChanged()
    }, 'Kunde inte spara besöksfrekvensen')

  const saveSignedAt = (date: string | null) =>
    run(async () => {
      setSignedAtOpen(false)
      await ContractScopeService.setSignedAt(c.id, date)
      toast.success(date ? `Signeringsdatum satt till ${isoDate(date)}.` : 'Signeringsdatum borttaget.')
      await p.onChanged()
    }, 'Kunde inte spara signeringsdatum')

  const saveSitePlan = (unit: UnitFollowup, input: { serviceMode: 'inspection' | 'on_demand'; frequency: string | null; visitsPerYear: number | null }) =>
    run(async () => {
      if (!unit.scopeRowId) {
        toast.error('Enheten står inte i § 1 Omfattning på det här avtalet. Besökstakten sätts på avtalet under Uppföljning.')
        return
      }
      const unitName = unitNameOf(unit.unitId)
      await ContractScopeService.setSiteVisitPlan(c.id, unit.scopeRowId, input, unitName)
      toast.success(
        input.serviceMode === 'on_demand' ? `${unitName} arbetar på avrop. Inget schema förväntas.` : `Besökstakt sparad för ${unitName}.`
      )
      setSitePlan(null)
      await p.onChanged()
    }, 'Kunde inte spara enhetens besöksplan')

  const deleteContract = () =>
    run(async () => {
      setDeleteOpen(false)
      await ContractScopeService.deleteContract(c.id)
      toast.success(`${name} raderat.`)
      p.onDeleted()
      await p.onChanged()
    }, 'Kunde inte radera avtalet')

  const openLinkFortnox = (period: { periodStart: string; periodEnd: string; expectedSubtotal: number | null; kind?: string }) => {
    // Tilläggsfakturor är alltid per avtal, aldrig samlade
    const isEquipment = period.kind === 'equipment' || period.kind === 'equipment_monthly'
    const consolidated = !isEquipment && invoiceMode === 'consolidated' && papers.length > 1
    setFortnoxTarget({
      customerId: root.id,
      customerName: customerRowName(root),
      contractId: consolidated ? null : c.id,
      contractLabel: consolidated ? null : name,
      coveredContractIds: consolidated ? papers.map((x) => x.id) : undefined,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      expectedSubtotal: period.expectedSubtotal,
      kind: isEquipment ? 'equipment' : 'premium',
    })
  }

  const scopeRow = siteTerminate ? siteTerminate.cs : null

  // ---- Grupperna: underlaget som gamla panelen hämtade själv ----
  const reloadAll = contentReloadKey + p.reloadKey
  const contentData = useContractContent(c.id, reloadAll)
  const content = contentData.content
  const avrop = useAvropCatalog(
    c.price_list_id ?? root.price_list_id ?? null,
    content.services.map((s) => s.service_id).filter((id): id is string => !!id)
  )
  const { ledger } = useAddonLedger(c, reloadAll)
  const fin = useContractFinancials(c.id, reloadAll)
  // Prisjusteringen i gruppen Fakturering (läses om efter sparning och omladdning)
  const indexStatus = useContractIndexStatus(c.id, indexStatusSignal(c, events))
  const isUnitContract = !isSingleSite && unitIds.has(c.customer_id ?? '')
  const annualInForce = contractEffectiveAnnualValue(c, events)
  const completeness = computeCompleteness({
    contract: c,
    scope,
    isAvrop,
    isUnitContract,
    followupUnits: followup.units,
    pendingBricks: p.bricks.length,
    uncoveredPeriods: planEntries.filter((e) => e.action === 'uncovered' || e.fortnoxUnlinked).length,
    fortnoxUnlinkedPeriods: planEntries.filter((e) => e.fortnoxUnlinked).length,
    hasPlannedInvoice: hasPlannedInvoice(planEntries, today),
    coveredUnits: coveredLocations,
    breakdown: content.summary?.parts?.premium ?? content.summary?.breakdown ?? null,
  })
  // Vad som saknas per grupp: visas diskret i gruppens rubrikrad
  const itemsByGroup = new Map<SettingsGroup, typeof completeness.missing>()
  for (const item of [...completeness.missing, ...completeness.warnings]) {
    itemsByGroup.set(item.group, [...(itemsByGroup.get(item.group) ?? []), item])
  }

  // ---- En grupp öppen i taget. Hopp utifrån (§ 1–5 Ändra, Att göra, ?panel=)
  // scrollar till gruppen och markerar den en stund. ----
  const [open, setOpen] = useState<SettingsGroup | 'puls' | null>(p.group ?? (p.children ? null : (p.grupper?.[0] ?? null)))
  const [highlight, setHighlight] = useState<SettingsGroup | 'puls' | null>(null)
  const sectionRefs = useRef<Partial<Record<SettingsGroup | 'puls', HTMLElement | null>>>({})
  const scrollToGroup = (g: SettingsGroup | 'puls', mark: boolean) => {
    window.setTimeout(() => {
      sectionRefs.current[g]?.scrollIntoView({ behavior: 'smooth', block: mark ? 'start' : 'nearest' })
    }, 60)
    if (mark) {
      setHighlight(g)
      window.setTimeout(() => setHighlight((h) => (h === g ? null : h)), 1800)
    }
  }
  useEffect(() => {
    if (!p.group) return
    setOpen(p.group)
    scrollToGroup(p.group, true)
    // Bara vid hopp utifrån (jumpKey) och när avtalet öppnas med en grupp vald
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.jumpKey])
  const toggle = (g: SettingsGroup | 'puls') => {
    const next = open === g ? null : g
    setOpen(next)
    p.onChangeGroup(next && next !== 'puls' ? next : null)
    if (next) scrollToGroup(next, false)
  }
  /** Från pulsens Att åtgärda: öppna gruppen och visa den */
  const jumpTo = (g: SettingsGroup) => {
    setOpen(g)
    p.onChangeGroup(g)
    scrollToGroup(g, true)
  }

  const d: GruppData = {
    contract: c,
    root,
    contentReloadKey: reloadAll,
    contractTypes: contractTypes.map((t) => t.value),
    frameworks: frameworks.list,
    staff: technicians,
    oneflowUrl: oneflowContractUrl(c),
    onChangeType: (t) => void changeContractType(t),
    onSaveDisplayName: async (displayName) => {
      try {
        await ContractScopeService.setDisplayName(c.id, displayName)
        toast.success(displayName ? `Avtalet heter nu ${displayName}.` : 'Avtalets namn borttaget, avtalstypen visas.')
        await p.onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte spara namnet')
      }
    },
    onEditSignedAt: () => setSignedAtOpen(true),
    onSetFramework: async (id) => {
      try {
        await FrameworkAgreementService.setFramework(c.id, id)
        toast.success(id ? 'Avtalet ärver nu ramavtalets prislista, löptid, option, referens och rytm.' : 'Ramavtalet bortkopplat, avtalets egna värden gäller.')
        setContentReloadKey((k) => k + 1)
        await p.onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte koppla ramavtalet')
      }
    },
    onCreateFramework: async (fwName) => {
      try {
        await FrameworkAgreementService.createFromContract(c.id, fwName)
        toast.success(`Ramavtal ${fwName} skapat ur avtalet. Koppla kundens andra avtal under Avtalet.`)
        setContentReloadKey((k) => k + 1)
        await p.onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte skapa ramavtalet')
      }
    },
    onSyncFramework: async () => {
      try {
        await FrameworkAgreementService.syncFromContract(c.id)
        toast.success('Ramavtalet uppdaterat, alla avtal som ärver fick de nya värdena.')
        setContentReloadKey((k) => k + 1)
        await p.onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte uppdatera ramavtalet')
      }
    },
    onSaveSalesPerson: async (salesName) => {
      try {
        await ContractScopeService.setSalesPerson(c.id, salesName)
        toast.success(salesName ? `Säljare satt till ${salesName}.` : 'Säljare borttagen.')
        await p.onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte spara säljare')
      }
    },
    onSaveAccountManager: (managerName, email) => saveAccountManager(managerName, email),
    scope,
    customerById,
    isSingleSite,
    isUnitContract,
    onClearCoversAll: () => void clearCoversAll(),
    onEndCoverage: (cs) => setSiteTerminate({ cs, unitName: unitNameOf(cs.customer_id) }),
    onAddUnits: () => setAddUnitsOpen(true),
    onSaveAgreementText: async (text) => {
      try {
        await ContractScopeService.setAgreementText(c.id, text)
        toast.success('Avtalsobjektet sparat.')
        await p.onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte spara avtalsobjektet')
      }
    },
    priceListLabel: priceListName(c.price_list_id),
    avrop,
    onEditPriceList: () => setPriceListOpen(true),
    followup,
    onEditFrequency: () => setFrequencyOpen(true),
    onEditSitePlan: (unit) => setSitePlan(unit),
    onChanged: p.onChanged,
    content,
    contentLoading: contentData.loading,
    bricks: p.bricks,
    unitNameOf,
    onEditContent: () => setContentOpen(true),
    onChangeLineModel: changeLineBillingModel,
    onChangeLineShare: async (item, share) => {
      try {
        await ContractScopeService.setLineShare(item.id, share)
        setContentReloadKey((k) => k + 1)
        setPlansKey((k) => k + 1)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Kunde inte spara andelen')
      }
    },
    onDecideBricks: (bricks, zone) => p.onDecideBricks(bricks, zone),
    canApprove: !!profile?.can_approve_invoices,
    onBillingModeChanged: async () => {
      setContentReloadKey((k) => k + 1)
      setPlansKey((k) => k + 1)
      await p.onChanged()
    },
    premiumEvents: events,
    annualInForce,
    invoiceMode: papers.length > 1 ? invoiceMode : 'per_contract',
    planEntries,
    handEditedIds,
    indexStatus,
    review,
    focusAnchor: !!p.focusAnchor,
    adhoc: isAvrop
      ? {
          customerId: c.customer_id ?? root.id,
          value: adhocGroupingOf((customerById.get(c.customer_id ?? '') ?? root).adhoc_invoice_grouping),
          canEdit: canEditAdhoc,
        }
      : null,
    onLinkFortnox: openLinkFortnox,
    onSavePremium: savePremium,
    onConfirmPremium: confirmPremium,
    onAddPremiumEvent: addPremiumEvent,
    onPriceCorrected: afterPriceCorrection,
    onMarkReviewed: markReviewed,
    onOpenPlan: p.onOpenPlan,
    coveredLocations,
    onSaveInvoiceReference: saveInvoiceReference,
    onSaveUnitReference: saveUnitReference,
    onSaveTerm: saveTerm,
    onSaveRenewal: saveRenewal,
    onExerciseOption: exerciseOption,
    onTerminate: p.utanUppsagning || isTerminatedButRunning(c) ? undefined : () => setTerminateOpen(true),
    onReactivate: !p.utanUppsagning && isTerminatedButRunning(c) ? () => setReactivateOpen(true) : undefined,
    onDelete: c.template_id === 'local' ? () => setDeleteOpen(true) : undefined,
    onOppnaBeslut: p.onOppnaBeslut,
  }

  const pulsProps: AvtalsPulsProps = {
    contract: c,
    root,
    customerById,
    followup,
    content,
    ledger,
    fin,
    completeness,
    annualInForce,
    planEntries,
    bricks: p.bricks,
    stationCount: p.stationCount,
    onOpenHistory: (t) => setHistory({ tab: t, unitFilter: '' }),
    onOpenGroup: (target) => jumpTo(target),
    onLinkFortnox: openLinkFortnox,
  }
  const gruppen = (g: SettingsGroup): ReactNode => {
    switch (g) {
      case 'avtalet':
        return <AvtaletGrupp d={d} />
      case 'omfattning':
        return <OmfattningGrupp d={d} />
      case 'prislista':
        return <PrislistaGrupp d={d} />
      case 'uppfoljning':
        return <UppfoljningGrupp d={d} />
      case 'innehall':
        return <InnehallGrupp d={d} />
      case 'fakturering':
        return <FaktureringGrupp d={d} />
      case 'referenser':
        return <ReferenserGrupp d={d} />
      case 'loptid':
        return <LoptidGrupp d={d} />
    }
  }
  const vy: AvtalsVy | null = p.children
    ? {
        d,
        completeness,
        saknas: [...completeness.missing, ...completeness.warnings],
        puls: (extra) => <AvtalsPuls {...pulsProps} {...extra} />,
        grupp: gruppen,
        redigerar: (g) => open === g,
        vaxla: toggle,
        hoppaTill: jumpTo,
        gruppRef: (g) => (el) => {
          sectionRefs.current[g] = el
        },
        markerad: highlight,
        oppnaHistorik: (tab) => setHistory({ tab, unitFilter: '' }),
        review,
        markeraKontrollerat: markReviewed,
      }
    : null

  return (
    <>
      {vy && p.children ? (
        p.children(vy)
      ) : (
      <Sektion rubrik={p.rubrik ?? `Inställningar för ${name}`} label={p.rubrik ?? `Inställningar för ${name}`} hoger={(p.grupper?.length ?? 2) > 1 ? "En grupp öppnas i taget" : undefined}>
        {/* Ingen overflow-hidden: datumväljare och menyer i grupperna får inte klippas */}
        <div className="rounded-2xl border border-slate-700">
          <div className={`hidden sm:grid ${GRUPP_KOLUMNER} ${TABELL_HUVUD}`}>
            <span>Grupp</span>
            <span>Läge</span>
            <span />
          </div>
          <div>
          {(p.grupper ?? [...SETTINGS_GROUPS, 'puls' as const]).map((g) => {
            const isOpen = open === g
            const label = g === 'puls' ? 'Puls' : SETTINGS_GROUP_LABEL[g]
            const hint = g === 'puls' ? PULS_HINT : SETTINGS_GROUP_HINT[g]
            const items = g === 'puls' ? [] : itemsByGroup.get(g) ?? []
            const status = g === 'puls' ? 'none' : completeness.groupStatus[g]
            const marker =
              items.length > 0 ? (
                <StatusPunkt ton={status === 'warn' ? 'gul' : 'gra'} className="!text-xs !font-normal">
                  {items[0].label}
                  {items.length > 1 ? ` och ${items.length - 1} till` : ''}
                </StatusPunkt>
              ) : null
            return (
              <section
                key={g}
                ref={(el) => {
                  sectionRefs.current[g] = el
                }}
                aria-label={label}
                className={`scroll-mt-24 border-t border-slate-800/70 first:border-t-0 first:rounded-t-2xl last:rounded-b-2xl transition-shadow ${
                  highlight === g ? 'ring-2 ring-inset ring-[#20c58f]/60' : ''
                }`}
              >
                {/* Raden är en knapp som täcker hela ytan (absolut, bakom innehållet);
                    (i)-ikonen ligger ovanpå och öppnar aldrig gruppen. Ingen knapp i knapp. */}
                <div
                  className={`relative grid ${GRUPP_KOLUMNER} gap-3 w-full px-4 py-2.5 min-h-[48px] items-center text-left rounded-[inherit] transition-colors hover:bg-slate-800/40 ${
                    isOpen ? 'bg-slate-800/30' : ''
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={label}
                    aria-describedby={`grupp-${c.id}-${g}-hint`}
                    onClick={() => toggle(g)}
                    className="absolute inset-0 w-full h-full rounded-[inherit] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]"
                  />
                  <span className="relative flex flex-col min-w-0 pointer-events-none">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span className={`text-[13.5px] font-semibold ${isOpen ? 'text-slate-50' : 'text-slate-200'}`}>{label}</span>
                      <span className="pointer-events-auto inline-flex">
                        <InfoTip text={GRUPP_HJALP[g]} etikett={label} />
                      </span>
                    </span>
                    <span id={`grupp-${c.id}-${g}-hint`} className="text-xs text-slate-500 truncate">
                      {hint}
                    </span>
                    {marker && <span className="sm:hidden pt-0.5">{marker}</span>}
                  </span>
                  <span className="relative hidden sm:flex min-w-0 pointer-events-none">{marker}</span>
                  <span className="relative flex justify-end pointer-events-none">
                    <Icon name="allman.chevron" size={16} className={`text-slate-500 transition-transform ${isOpen ? 'rotate-90 text-[#20c58f]' : ''}`} />
                  </span>
                </div>
                {isOpen && (
                  <div className="px-4 pt-2 pb-5 border-t border-slate-800/70">
                    {g === 'puls' ? <AvtalsPuls {...pulsProps} /> : gruppen(g)}
                  </div>
                )}
              </section>
            )
          })}
          </div>
        </div>
      </Sektion>
      )}

      {signedAtOpen && <SignedAtModal contract={c} busy={busy} onClose={() => setSignedAtOpen(false)} onSave={(date) => void saveSignedAt(date)} />}

      {frequencyOpen && (
        <VisitFrequencyModal contract={c} busy={busy} onClose={() => setFrequencyOpen(false)} onSave={(freq, visits) => void saveFrequency(freq, visits)} />
      )}

      {sitePlan && (
        <SitePlanModal
          unitName={unitNameOf(sitePlan.unitId)}
          unit={sitePlan}
          contractFrequency={contractSites.find((cs) => cs.id === sitePlan.scopeRowId)?.part?.visit_frequency ?? c.visit_frequency ?? null}
          contractVisits={contractSites.find((cs) => cs.id === sitePlan.scopeRowId)?.part?.visits_per_year ?? c.visits_per_year ?? null}
          busy={busy}
          onClose={() => setSitePlan(null)}
          onSave={(input) => void saveSitePlan(sitePlan, input)}
        />
      )}

      {priceListOpen && (
        <PriceListModal
          contract={c}
          priceLists={priceLists}
          busy={busy}
          onClose={() => setPriceListOpen(false)}
          onChoose={(id) => void changePriceList(id)}
        />
      )}

      {/* Avtalsinnehåll: tjänster kunden får och de interna kostnaderna (samma
          redigerare som Oneflow-wizarden och gamla avtalskartan) */}
      {contentOpen && (
        <Modal
          isOpen
          onClose={() => {
            setContentOpen(false)
            setContentReloadKey((k) => k + 1)
            setPlansKey((k) => k + 1)
          }}
          usePortal
          size="xl"
          title={`Avtalsinnehåll, ${name}`}
          subtitle="Tjänster kunden får och de interna kostnaderna de medför. Marginalen räknas automatiskt."
        >
          <div className="p-4">
            <ContractCaseServiceSelector customerId={c.customer_id as string} contractId={c.id} />
          </div>
        </Modal>
      )}

      <ContractHistoryModal
        contract={history ? c : null}
        initialTab={history?.tab}
        initialUnitFilter={history?.unitFilter}
        onClose={() => setHistory(null)}
        additions={history ? additions.filter((a) => a.customer_id === c.customer_id) : []}
        billingItems={history ? billingItems.filter((b) => b.customer_id === c.customer_id) : []}
        premiumEvents={history ? events : []}
        contractSites={history ? contractSites.filter((cs) => cs.contract_id === c.id) : []}
        cases={cases}
        loggedEvents={history ? contractEvents.filter((e) => e.contract_id === c.id) : []}
        inspections={inspections}
        customerById={customerById}
        coveredCustomerIds={history ? followup.covered : []}
      />

      <LinkFortnoxInvoiceModal
        target={fortnoxTarget}
        onClose={() => setFortnoxTarget(null)}
        onLinked={async () => {
          await afterBilling()
        }}
      />

      {siteTerminate && scopeRow && (
        <SagUppEnhetModal
          isOpen
          contractId={c.id}
          contractName={name}
          siteCustomerId={scopeRow.customer_id}
          unitName={siteTerminate.unitName}
          onClose={() => setSiteTerminate(null)}
          onDone={() => p.onChanged()}
        />
      )}

      {terminateOpen && (
        <SagUppAvtaletModal
          contracts={[c]}
          busy={busy}
          onClose={() => setTerminateOpen(false)}
          onConfirm={async (target, reason) => {
            setTerminateOpen(false)
            setBusy(true)
            try {
              if (await sagUppAvtalet(target, reason)) await p.onChanged()
            } finally {
              setBusy(false)
            }
          }}
        />
      )}

      {reactivateOpen && (
        <AngraUppsagningModal
          contract={c}
          busy={busy}
          onClose={() => setReactivateOpen(false)}
          onConfirm={async () => {
            setReactivateOpen(false)
            setBusy(true)
            try {
              if (await angraUppsagningen(c)) await p.onChanged()
            } finally {
              setBusy(false)
            }
          }}
        />
      )}

      {deleteOpen && (
        <Modal
          isOpen
          onClose={() => setDeleteOpen(false)}
          usePortal
          size="sm"
          title={`Radera ${name}?`}
          footer={
            <div className="px-4 py-2.5 flex items-center justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDeleteOpen(false)}>
                Avbryt
              </Button>
              <Button variant="danger" size="sm" onClick={() => void deleteContract()} disabled={busy}>
                Radera avtalet
              </Button>
            </div>
          }
        >
          <div className="p-4">
            <p className="text-sm text-slate-300">
              Avtalet och dess innehåll, omfattning och premietrappa tas bort permanent. Avtal med fakturarader, ärenden eller
              kontrollbesök går inte att radera, säg upp dem i stället.
            </p>
          </div>
        </Modal>
      )}

      {addUnitsOpen && (
        <LaggTillEnheter
          contract={c}
          root={root}
          units={units}
          contracts={contracts}
          contractSites={contractSites}
          onClose={() => setAddUnitsOpen(false)}
          onDone={() => p.onChanged()}
        />
      )}
    </>
  )
}

/** Prislistan för avtalet (§ 2): styr avrops- och tilläggspriser i ärenden på avtalets enheter */
function PriceListModal({
  contract,
  priceLists,
  busy,
  onClose,
  onChoose,
}: {
  contract: RecordContract
  priceLists: PriceList[]
  busy: boolean
  onClose: () => void
  onChoose: (id: string | null) => void
}) {
  return (
    <Modal
      isOpen
      onClose={onClose}
      usePortal
      size="sm"
      title="Prislista för avtalet"
      subtitle="Styr avrops- och tilläggspriser i ärenden på avtalets enheter."
      footer={
        <div className="px-4 py-2.5 flex items-center justify-between gap-2">
          {contract.price_list_id ? (
            <Button variant="ghost" size="sm" onClick={() => onChoose(null)} disabled={busy}>
              Ta bort prislistan
            </Button>
          ) : (
            <span className="text-xs text-slate-500">Ingen prislista, kundens gäller</span>
          )}
          <Button variant="secondary" size="sm" onClick={onClose}>
            Stäng
          </Button>
        </div>
      }
    >
      <div className="p-4">
        {priceLists.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">Inga aktiva prislistor.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto space-y-1" role="radiogroup" aria-label="Prislista">
            {priceLists.map((pl) => {
              const selected = contract.price_list_id === pl.id
              return (
                <button
                  key={pl.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChoose(pl.id)}
                  disabled={busy}
                  className={`w-full min-h-[44px] flex items-center justify-between gap-2 text-left text-sm rounded-lg border px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] disabled:opacity-50 ${
                    selected ? 'border-[#20c58f]/60 bg-[#20c58f]/10 text-[#20c58f] font-semibold' : 'border-slate-700/60 text-slate-200 hover:border-[#20c58f]'
                  }`}
                >
                  {pl.name}
                  {selected && <Icon name="allman.bock" size={16} className="shrink-0" />}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </Modal>
  )
}
