// src/shared/contractDraftSyncRunner.ts
// "Håll avtalets utkast i fas" (2026-12-02): läsning, planering och skrivning
// med den Supabase-klient anroparen har. Webben (src/services/contractDraftSync.ts),
// nattjobbet (api/cron/generate-continuing-contracts.ts) och aviseringsjobbet
// (api/cron/contract-index-notice.ts) kör samma kod. Beslutet per utkast tas i
// den rena modulen contractDraftSync.ts.
//
// Per utkast: redigerbart avtalsutkast utan Fortnox-nummer, vars period inte
// har börjat före innevarande månad (samma gräns som nattjobbet). Planens
// rader räknas med samma byggstenar som Planera fakturor och nattjobbet
// (contractPlanner, contractInvoiceRows, addonPlanV2). Samlade fakturor räknas
// om med alla avtals aktuella rader, avtalen tas ur fakturans egna rader.
// Inget skapas, inget tas bort, ingen koppling mot Fortnox.
//
// Skrivningen går genom databasfunktionen contract_draft_replace_rows, som
// byter rader, summor och signatur i en transaktion och vägrar om fakturan
// under tiden fått Fortnox-nummer, annan status eller andra rader.
//
// Tål att migrationen 20261202_invoice_generated_signature.sql inte är körd:
// utan signaturkolumnen läses utkasten utan den, och utan databasfunktionen
// skrivs inget (rapporteras som fel).

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  computePlannedEquipmentPeriods,
  computePlannedMonthlyEquipmentPeriods,
  computePlannedPeriods,
  DEFAULT_INVOICE_LEAD_DAYS,
  type EquipmentLine,
  type PlannedPeriod,
  type PlanningContract,
} from './contractPlanner'
import { computeAddonPlanV2, decorateV2Period, existingByMarkingGroup, homeMarkingKey, isAddonRulesV2 } from './addonPlanV2'
import { markingKey, markingKeyColumn } from './addonMarking'
import { loadAddonV2Inputs, type AddonV2Inputs } from './addonV2Loader'
import {
  buildContractInvoiceRows,
  contractSourcesFromRows,
  CONTRACT_SOURCE_ITEM_COLUMNS,
  CONTRACT_SOURCE_PART_COLUMNS,
  CONTRACT_SOURCE_STEP_COLUMNS,
  invoiceTotals,
  toInvoiceItemRows,
  type ContractSourceItemRow,
  type ContractPartSource,
  type ContractSourceLedgerRow,
  type ContractSourcesData,
  type ContractSourceStepRow,
  type InvoiceRowSpec,
} from './contractInvoiceRows'
import { cronFortnoxCovers, EDITABLE_STATUSES, findPlannedFor, matchModeFor } from './contractInvoiceMatch'
import { addonUpliftDays, revertAddonItems, upliftAddonItems, virtualUpliftRows, type AddonUpliftRow } from './contractIndexation'
import { decideDraftSync, type DraftSyncAction, type DraftSyncDecision, type UntouchedBy } from './contractDraftSync'
import { draftSignature } from './draftSignature'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>

const LIVE_STATUSES = ['signed', 'active']

/** Kolumnerna på contracts som planeringen läser (samma som nattjobbets urval). */
export const SYNC_CONTRACT_COLUMNS =
  'id, customer_id, status, label, display_name, contract_type, invoice_reference, diary_number, annual_value, contract_start_date, contract_end_date, terminated_at, effective_end_date, billing_frequency, billing_anchor_month, billing_active, notice_period_months, renewal_mode, template_id, oneflow_contract_id, billing_anchor_mode, addon_rules'

export type SyncContractRow = PlanningContract & {
  id: string
  customer_id: string | null
  status?: string | null
  label?: string | null
  display_name?: string | null
  contract_type?: string | null
  invoice_reference?: string | null
  diary_number?: string | null
  effective_end_date?: string | null
  template_id?: string | null
  oneflow_contract_id?: string | null
  billing_anchor_mode?: string | null
  addon_rules?: string | null
}

/** Avtalets rader som de ligger i databasen (källorna före mappningen). */
export interface DraftSourcesRaw {
  steps: ContractSourceStepRow[]
  items: ContractSourceItemRow[]
  ledger: ContractSourceLedgerRow[]
  /** Avtalets delar (contract_parts). Saknas eller tom = inga delar. */
  parts?: ContractPartSource[]
}

/** Ett automatiskt indexsteg i minnet (torrkörning, förhandsvisning): steget plus uppräkningen av tilläggen. */
export interface VirtualAutoStep {
  effective_from: string
  annual_value: number
  percent: number
  note: string
  index_reference?: string | null
}

type Sources = ContractSourcesData & { equipmentInvoiceMode: 'separate' }

/** Planen för ett avtal: perioder med källor, som nattjobbet räknar dem. */
export interface DraftPlan {
  sources: Sources
  periods: PlannedPeriod[]
  equipmentPeriods: PlannedPeriod[]
  /** Nya tilläggsregler: nyckel, faktureringsgrupp och märkning per tilläggsperiod */
  meta: Map<PlannedPeriod, { key: string; groupId: string | null; marking: string | null }>
  v2: boolean
  /** v2: databasen tar en tilläggsfaktura per märkning */
  v2Split: boolean
}

export interface DraftContractContext {
  contract: SyncContractRow
  current: DraftPlan
  /** Planen före ändringen (utkast utan signatur); null när den är densamma som nu */
  baseline: DraftPlan | null
}

export interface ContextOptions {
  today: string
  /** Fortnox-importernas perioder för avtalets kund (F-fakturor), som nattjobbet */
  fortnoxRanges: Array<{ kind: string; start: string; end: string }>
  /** Kundens referens (fallback för märkningen i v2) */
  billingReference: string | null
  /** Nattjobbets v2-läge för Fortnox-täckningen (generatorns regel). Förval true. */
  fortnoxV2?: boolean
  /** Redan lästa rader (nattjobbet), annars läses de */
  raw?: DraftSourcesRaw
  /** Redan läst underlag för nya tilläggsregler (nattjobbet), annars läses det */
  v2Inputs?: AddonV2Inputs | null
  /** Uppräknade tillägg ur contract_index_addon_uplifts */
  uplifts?: AddonUpliftRow[]
  /** Automatiskt indexsteg i minnet (finns inte i databasen än) */
  virtualStep?: VirtualAutoStep | null
  /** Trappan före ändringen (anroparen läste den innan den skrev), annars trappan utan automatiska steg */
  baselineSteps?: ContractSourceStepRow[] | null
  /** Ta med perioder som börjat (sändningen: ett försenat utkast räknas om före sändning) */
  includeHistorical?: boolean
}

const PAGE = 1000

/** Läser trappan, § 4- och § 6-raderna och tilläggsstationerna (läser bara). */
export async function loadDraftSourcesRaw(sb: AnyClient, contractId: string): Promise<DraftSourcesRaw> {
  const [{ data: steps, error: e1 }, { data: items, error: e2 }, { data: ledger, error: e3 }, { data: parts, error: e4 }] = await Promise.all([
    sb.from('contract_premium_events').select(CONTRACT_SOURCE_STEP_COLUMNS).eq('contract_id', contractId),
    sb
      .from('case_billing_items')
      .select(CONTRACT_SOURCE_ITEM_COLUMNS)
      .eq('case_id', contractId)
      .eq('case_type', 'contract')
      .eq('item_type', 'service')
      .neq('status', 'cancelled'),
    sb.rpc('contract_addon_ledger', { p_contract_id: contractId }),
    sb.from('contract_parts').select(CONTRACT_SOURCE_PART_COLUMNS).eq('contract_id', contractId),
  ])
  if (e1) throw new Error(`Kunde inte läsa premietrappan: ${e1.message}`)
  if (e2) throw new Error(`Kunde inte läsa avtalsraderna: ${e2.message}`)
  if (e3) throw new Error(`Kunde inte läsa tilläggsstationerna: ${e3.message}`)
  if (e4) throw new Error(`Kunde inte läsa avtalets delar: ${e4.message}`)
  return {
    steps: (steps ?? []) as ContractSourceStepRow[],
    items: (items ?? []) as unknown as ContractSourceItemRow[],
    ledger: (ledger ?? []) as ContractSourceLedgerRow[],
    parts: (parts ?? []) as ContractPartSource[],
  }
}

/** Uppräknade tillägg per avtal. Tom karta före migrationen. */
export async function loadAddonUplifts(sb: AnyClient, contractIds: ReadonlyArray<string>): Promise<Map<string, AddonUpliftRow[]>> {
  const out = new Map<string, AddonUpliftRow[]>()
  const ids = [...new Set(contractIds.filter(Boolean))]
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb
      .from('contract_index_addon_uplifts')
      .select('contract_id, effective_from, target_kind, target_id, old_price, new_price')
      .in('contract_id', ids.slice(i, i + 100))
    if (error) return out
    for (const r of (data ?? []) as Array<AddonUpliftRow & { contract_id: string }>) {
      out.set(r.contract_id, [...(out.get(r.contract_id) ?? []), { ...r, effective_from: String(r.effective_from).slice(0, 10) }])
    }
  }
  return out
}

/** Fortnox-importernas perioder (F-fakturor) per kund, som nattjobbets loadCoveredPeriods. */
export async function loadFortnoxRanges(
  sb: AnyClient,
  customerId: string
): Promise<Array<{ kind: string; start: string; end: string; contract_id: string | null }>> {
  const { data, error } = await sb
    .from('invoices')
    .select('invoice_number, is_historical, contract_id, contract_invoice_kind, billing_period_start, billing_period_end')
    .eq('customer_id', customerId)
    .in('invoice_type', ['contract', 'adhoc'])
    .neq('status', 'cancelled')
    .like('invoice_number', 'F-%')
  if (error) throw new Error(`Kunde inte läsa Fortnox-importerna: ${error.message}`)
  return ((data ?? []) as Array<{ is_historical: boolean | null; contract_id: string | null; contract_invoice_kind: string | null; billing_period_start: string | null; billing_period_end: string | null }>)
    .filter((r) => r.is_historical && r.billing_period_start && r.billing_period_end)
    .map((r) => ({
      kind: r.contract_invoice_kind ?? 'premium',
      start: r.billing_period_start as string,
      end: r.billing_period_end as string,
      contract_id: r.contract_id ?? null,
    }))
}

/** v2-underlagets rader med varje variants priser (planen före och efter uppräkningen). */
function withVariantPrices(lines: EquipmentLine[], variant: EquipmentLine[]): EquipmentLine[] {
  const byId = new Map(variant.map((l) => [l.id, l]))
  return lines.map((l) => {
    const v = byId.get(l.id)
    if (!v) return l
    const { price_history: _h, ...rest } = l
    void _h
    return { ...rest, unit_price_annual: v.unit_price_annual, unit_price_month: v.unit_price_month, ...(v.price_history ? { price_history: v.price_history } : {}) }
  })
}

/**
 * Planen för ett avtal ur färdiga källor (ren): premieperioder och egna
 * tilläggsperioder, utan perioder som börjat före innevarande månad eller som
 * en Fortnox-import täcker. Samma beräkning som nattjobbets planering
 * (generateForCustomerContracts och planContractV2).
 */
export function planDrafts(
  contract: SyncContractRow,
  sources: Sources,
  args: {
    today: string
    billingReference: string | null
    v2Inputs: AddonV2Inputs | null
    fortnoxRanges: ContextOptions['fortnoxRanges']
    fortnoxV2: boolean
    includeHistorical?: boolean
  }
): DraftPlan {
  const fortnoxOpts = { mode: matchModeFor(contract), v2: args.fortnoxV2 }
  const keep = (p: PlannedPeriod) => (args.includeHistorical || !p.isHistorical) && !cronFortnoxCovers(p, args.fortnoxRanges, fortnoxOpts)
  const planOpts = { steps: sources.steps, equipment: sources.equipment, leadDays: DEFAULT_INVOICE_LEAD_DAYS, window: 'binding' as const, today: args.today }
  const meta: DraftPlan['meta'] = new Map()
  if (isAddonRulesV2(contract) && args.v2Inputs) {
    const inputs = args.v2Inputs
    const marking = sources.invoiceReference ?? args.billingReference ?? null
    const lines = withVariantPrices(inputs.lines, sources.equipment)
    const plan = computeAddonPlanV2(contract, lines, {
      ...planOpts,
      split: inputs.split,
      fallbackMarking: marking,
      coverage: inputs.coverage,
      billingGroups: inputs.billingGroups,
    })
    const withPremium = plan.cadence === 'with_premium'
    const periods = computePlannedPeriods(contract, {
      ...planOpts,
      equipment: withPremium ? plan.premiumEquipment : [],
      equipmentMode: withPremium ? 'with_premium' : 'separate',
    })
      .map((p) => (withPremium ? decorateV2Period(p, plan.premiumEquipment, inputs.coverage, marking) : p))
      .filter(keep)
    const equipmentPeriods: PlannedPeriod[] = []
    for (const g of plan.groups) {
      for (const p of g.periods) {
        if (!keep(p)) continue
        meta.set(p, { key: g.markingKey, groupId: null, marking: g.marking })
        equipmentPeriods.push(p)
      }
    }
    for (const p of plan.monthly) if (keep(p)) equipmentPeriods.push(p)
    for (const b of plan.groupBuckets) {
      for (const p of b.periods) {
        if (!keep(p)) continue
        meta.set(p, { key: b.markingKey, groupId: b.billingGroupId, marking: b.marking })
        equipmentPeriods.push(p)
      }
    }
    return { sources, periods, equipmentPeriods, meta, v2: true, v2Split: inputs.split }
  }
  const periods = computePlannedPeriods(contract, { ...planOpts, equipmentMode: sources.equipmentInvoiceMode }).filter(keep)
  const equipmentPeriods = [
    ...(sources.equipmentInvoiceMode === 'separate' ? computePlannedEquipmentPeriods(contract, planOpts) : []),
    ...computePlannedMonthlyEquipmentPeriods(contract, planOpts),
  ].filter(keep)
  return { sources, periods, equipmentPeriods, meta, v2: false, v2Split: false }
}

const sameSteps = (a: ReadonlyArray<ContractSourceStepRow>, b: ReadonlyArray<ContractSourceStepRow>) => {
  const key = (s: ContractSourceStepRow) => `${String(s.effective_from).slice(0, 10)}|${s.event_type ?? ''}|${Number(s.annual_value)}|${s.source ?? ''}`
  return a.map(key).sort().join(';') === b.map(key).sort().join(';')
}

/**
 * Planen nu och planen före ändringen för ett avtal. Före ändringen =
 * baselineSteps (anroparen läste trappan innan den skrev), annars trappan utan
 * automatiska indexsteg och tilläggen med priset före uppräkningen.
 */
export async function buildDraftContext(sb: AnyClient, contract: SyncContractRow, opts: ContextOptions): Promise<DraftContractContext> {
  const loaded = opts.raw ?? (await loadDraftSourcesRaw(sb, contract.id))
  // Steg samma dag: det senast skapade gäller (frågan lämnar ordningen öppen)
  const raw: DraftSourcesRaw = {
    ...loaded,
    steps: [...loaded.steps].sort(
      (a, b) => String(a.effective_from).slice(0, 10).localeCompare(String(b.effective_from).slice(0, 10)) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
    ),
  }
  const uplifts = opts.uplifts ?? []
  const v = opts.virtualStep ?? null
  const virtualInDb =
    !!v && raw.steps.some((s) => String(s.effective_from).slice(0, 10) === v.effective_from && s.event_type === 'indexation' && s.source === 'auto_index')
  const useVirtual = !!v && !virtualInDb

  const nowSteps: ContractSourceStepRow[] = useVirtual
    ? [
        ...raw.steps,
        {
          effective_from: v!.effective_from,
          annual_value: v!.annual_value,
          event_type: 'indexation',
          source: 'auto_index',
          percent: v!.percent,
          note: v!.note,
        },
      ]
    : raw.steps
  const nowItems = useVirtual ? upliftAddonItems(raw.items, v!.percent) : raw.items
  // Perioder före avtalsdagen prissätts med priset före uppräkningen
  const nowUplifts = [...uplifts, ...(useVirtual ? virtualUpliftRows(raw.items, v!.percent, v!.effective_from) : [])]
  const days = addonUpliftDays(nowUplifts)
  const toSources = (steps: ContractSourceStepRow[], items: ContractSourceItemRow[], addonDays: string[], addonUplifts: AddonUpliftRow[] = []): Sources => ({
    ...contractSourcesFromRows(contract.id, contract, steps, items, raw.ledger, { addonIndexDays: addonDays, addonUplifts, parts: raw.parts }),
    equipmentInvoiceMode: 'separate',
  })
  const isV2 = isAddonRulesV2(contract)
  const v2Inputs =
    opts.v2Inputs !== undefined
      ? opts.v2Inputs
      : isV2
        ? await loadAddonV2Inputs(sb, {
            contractId: contract.id,
            contractCustomerId: contract.customer_id as string,
            invoiceReference: contract.invoice_reference ?? null,
            lines: toSources(nowSteps, nowItems, days, nowUplifts).equipment,
          })
        : null
  const planArgs = {
    today: opts.today,
    billingReference: opts.billingReference,
    v2Inputs,
    fortnoxRanges: opts.fortnoxRanges,
    fortnoxV2: opts.fortnoxV2 ?? true,
    includeHistorical: opts.includeHistorical === true,
  }
  const current = planDrafts(contract, toSources(nowSteps, nowItems, days, nowUplifts), planArgs)

  const baseSteps = opts.baselineSteps ?? raw.steps.filter((s) => s.source !== 'auto_index')
  const baseItems = revertAddonItems(raw.items, uplifts)
  const differs = useVirtual || uplifts.length > 0 || !sameSteps(baseSteps, raw.steps)
  const baseline = differs ? planDrafts(contract, toSources(baseSteps, baseItems, []), planArgs) : null
  return { contract, current, baseline }
}

// ---------------------------------------------------------------------------
// Utkasten

export interface SyncDraftItem {
  id: string
  contract_id: string | null
  line_kind: string | null
  article_code: string | null
  article_name: string | null
  quantity: number | null
  unit_price: number
  total_price: number
  vat_rate: number | null
  discount_percent: number | null
  station_ids?: string[] | null
}

export interface SyncDraft {
  id: string
  customer_id: string | null
  invoice_number: string | null
  status: string | null
  fortnox_document_number: string | null
  billing_period_start: string | null
  billing_period_end: string | null
  is_consolidated: boolean | null
  contract_id: string | null
  contract_invoice_kind: string | null
  marking_key: string | null
  addon_billing_group_id: string | null
  invoice_marking: string | null
  notes: string | null
  subtotal: number | null
  generated_signature?: string | null
  invoice_items: SyncDraftItem[]
}

const DRAFT_COLUMNS =
  'id, customer_id, invoice_number, status, fortnox_document_number, billing_period_start, billing_period_end, is_consolidated, contract_id, contract_invoice_kind, marking_key, addon_billing_group_id, invoice_marking, notes, subtotal'
const DRAFT_ITEM_COLUMNS = 'invoice_items(id, contract_id, line_kind, article_code, article_name, quantity, unit_price, total_price, vat_rate, discount_percent, station_ids)'

const readyCache = new WeakMap<object, Promise<boolean>>()

/** Finns signaturkolumnen (migrationen 20261202 körd)? Läses en gång per klient. */
export function draftSignatureReady(sb: AnyClient): Promise<boolean> {
  const hit = readyCache.get(sb)
  if (hit) return hit
  const p = Promise.resolve(sb.from('invoices').select('generated_signature').limit(1)).then(
    ({ error }) => !error,
    () => false
  )
  readyCache.set(sb, p)
  return p
}

/** Fält för en ny avtalsfaktura: signaturen av det som skrivs (tomt före migrationen). */
export async function signatureFields(
  sb: AnyClient,
  rows: ReadonlyArray<InvoiceRowSpec>,
  meta: { invoice_marking: string | null; notes: string | null }
): Promise<{ generated_signature?: string; generated_at?: string }> {
  if (!(await draftSignatureReady(sb))) return {}
  return { generated_signature: draftSignature(rows, meta), generated_at: new Date().toISOString() }
}

/** Redigerbara avtalsutkast för avtalen: egna och samlade fakturor där avtalet har rader. */
export async function loadSyncDrafts(
  sb: AnyClient,
  contractIds: ReadonlyArray<string>,
  opts: { invoiceIds?: ReadonlyArray<string> } = {}
): Promise<SyncDraft[]> {
  const ready = await draftSignatureReady(sb)
  const cols = `${DRAFT_COLUMNS}${ready ? ', generated_signature' : ''}, ${DRAFT_ITEM_COLUMNS}`
  const byId = new Map<string, SyncDraft>()
  const add = (rows: unknown[] | null) => {
    for (const r of (rows ?? []) as SyncDraft[]) byId.set(r.id, { ...r, invoice_items: r.invoice_items ?? [] })
  }
  if (opts.invoiceIds && opts.invoiceIds.length > 0) {
    const { data, error } = await sb
      .from('invoices')
      .select(cols)
      .in('id', [...opts.invoiceIds])
      .eq('invoice_type', 'contract')
      .in('status', [...EDITABLE_STATUSES])
    if (error) throw new Error(`Kunde inte läsa utkasten: ${error.message}`)
    add(data)
    return [...byId.values()]
  }
  const ids = [...new Set(contractIds.filter(Boolean))]
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50)
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb
        .from('invoices')
        .select(cols)
        .in('contract_id', part)
        .eq('invoice_type', 'contract')
        .in('status', [...EDITABLE_STATUSES])
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`Kunde inte läsa utkasten: ${error.message}`)
      add(data)
      if (!data || data.length < PAGE) break
    }
    // Samlade fakturor där avtalet har rader
    const consolidatedIds = new Set<string>()
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb
        .from('invoice_items')
        .select('id, invoice_id, invoice:invoices!inner(id, is_consolidated, status, invoice_type)')
        .in('contract_id', part)
        .eq('invoice.is_consolidated', true)
        .eq('invoice.invoice_type', 'contract')
        .in('invoice.status', [...EDITABLE_STATUSES])
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`Kunde inte läsa de samlade fakturorna: ${error.message}`)
      for (const r of (data ?? []) as Array<{ invoice_id: string }>) consolidatedIds.add(r.invoice_id)
      if (!data || data.length < PAGE) break
    }
    const missing = [...consolidatedIds].filter((id) => !byId.has(id))
    for (let j = 0; j < missing.length; j += 50) {
      const { data, error } = await sb.from('invoices').select(cols).in('id', missing.slice(j, j + 50))
      if (error) throw new Error(`Kunde inte läsa de samlade fakturorna: ${error.message}`)
      add(data)
    }
  }
  return [...byId.values()]
}

const startOfMonth = (today: string) => `${today.slice(0, 7)}-01`

/** Avtalen på ett utkast: fakturans avtal, för samlade fakturor radernas. */
export function draftContractIds(d: Pick<SyncDraft, 'contract_id' | 'is_consolidated' | 'invoice_items'>): string[] {
  if (!d.is_consolidated) return d.contract_id ? [d.contract_id] : []
  return [...new Set(d.invoice_items.map((it) => it.contract_id).filter((x): x is string => !!x))]
}

/** Utkast som rutinen tittar på: inte glappfakturor och inte perioder som börjat före innevarande månad. */
export function isSyncCandidate(d: Pick<SyncDraft, 'contract_invoice_kind' | 'billing_period_start'>, today: string): boolean {
  if (!d.billing_period_start) return false
  if ((d.contract_invoice_kind ?? 'premium') === 'equipment_gap') return false
  return d.billing_period_start >= startOfMonth(today)
}

/** Varför planen saknar utkastets period (ren), på svenska. */
export function explainNoPlan(d: SyncDraft, contexts: ReadonlyMap<string, DraftContractContext>): string {
  const kind = d.contract_invoice_kind ?? 'premium'
  if (d.is_consolidated) {
    if (kind !== 'premium') return 'Samlad faktura av annan typ än premie, kontrollera'
    const missing = draftContractIds(d).filter((id) => !contexts.has(id))
    if (missing.length > 0) return 'Ett avtal på den samlade fakturan är inte levande eller faktureras inte, kontrollera'
    return 'Planen har ingen period för den samlade fakturan, kontrollera'
  }
  const ctx = d.contract_id ? contexts.get(d.contract_id) : null
  if (!ctx) return 'Avtalet är inte levande eller faktureras inte, kontrollera'
  if (ctx.current.v2 && kind === 'equipment' && ctx.current.v2Split && !d.marking_key) {
    return 'Tilläggsfakturan saknar märkningsnyckel och planen har ingen motsvarande märkning för perioden, kontrollera'
  }
  return 'Planen har ingen motsvarande period (utkastet ska tas bort eller perioden täcks av en Fortnox-import), kontrollera'
}

/** Märkningsnyckel och märkning som skrivs på ett utkast som saknar nyckel (skrivs med raderna). */
export interface DraftMarkingAssign {
  /** invoices.marking_key (null = gruppen utan märkning) */
  markingKey: string | null
  /** invoices.invoice_marking */
  marking: string | null
}

/**
 * Nya tilläggsregler med delning per märkning: hemgruppen för ett redigerbart
 * tilläggsutkast utan märkningsnyckel och utan faktureringsgrupp (skapat
 * innan delningen fanns). Samma fördelning som Planera fakturor
 * (existingByMarkingGroup), med hemgruppen ur utkastets märkning eller
 * stationer (homeMarkingKey). Övriga märkningar får egna fakturor av
 * nattjobbet på sitt fakturadatum. null = ingen grupp har perioden.
 */
export function homeGroupForDraft(
  d: SyncDraft,
  plan: DraftPlan,
  mode: ReturnType<typeof matchModeFor>
): { key: string; planned: PlannedPeriod; assign: DraftMarkingAssign } | null {
  const range = { start: d.billing_period_start as string, end: d.billing_period_end }
  const byKey = new Map<string, PlannedPeriod[]>()
  for (const p of plan.equipmentPeriods) {
    const meta = plan.meta.get(p)
    if (!meta || meta.groupId || (p.kind ?? 'premium') !== 'equipment') continue
    byKey.set(meta.key, [...(byKey.get(meta.key) ?? []), p])
  }
  if (byKey.size === 0) return null
  const matched = new Map<string, PlannedPeriod>()
  for (const [key, periods] of byKey) {
    const hit = findPlannedFor(periods, range, mode)
    if (hit) matched.set(key, hit)
  }
  const draftStations = d.invoice_items.flatMap((it) => it.station_ids ?? [])
  const groups = [...matched.entries()].map(([key, p]) => ({ key, stationIds: p.equipmentRows.flatMap((r) => r.station_ids ?? []) }))
  const placed = existingByMarkingGroup(
    [...byKey.keys()],
    [{ id: d.id, status: d.status, invoice_number: d.invoice_number, is_historical: false, marking_key: null, billing_period_start: d.billing_period_start, billing_period_end: d.billing_period_end, total_amount: Number(d.subtotal ?? 0), subtotal: Number(d.subtotal ?? 0), invoice_type: 'contract' }],
    () => homeMarkingKey(groups, { invoice_marking: d.invoice_marking, stationIds: draftStations })
  )
  const key = [...placed.entries()].find(([, list]) => list.some((e) => e.id === d.id))?.[0]
  if (key === undefined) return null
  const planned = matched.get(key)
  if (!planned) return null
  const marking = plan.meta.get(planned)?.marking ?? null
  return { key, planned, assign: { markingKey: markingKeyColumn(marking ?? key), marking } }
}

/** Planens period och rader för ett utkast (ren). null = planen saknar perioden. */
export function targetForDraft(
  d: SyncDraft,
  contexts: ReadonlyMap<string, DraftContractContext>,
  which: 'current' | 'baseline'
): { rows: InvoiceRowSpec[]; planned: PlannedPeriod; assign?: DraftMarkingAssign } | null {
  const range = { start: d.billing_period_start as string, end: d.billing_period_end }
  const planOf = (ctx: DraftContractContext) => (which === 'baseline' ? ctx.baseline ?? ctx.current : ctx.current)
  const kind = d.contract_invoice_kind ?? 'premium'
  if (d.is_consolidated) {
    if (kind !== 'premium') return null
    const ids = draftContractIds(d)
    if (ids.length === 0) return null
    const rows: InvoiceRowSpec[] = []
    let first: PlannedPeriod | null = null
    for (const cid of ids) {
      const ctx = contexts.get(cid)
      if (!ctx) return null
      const plan = planOf(ctx)
      const planned = findPlannedFor(plan.periods, range, matchModeFor(ctx.contract))
      if (!planned) return null
      first = first ?? planned
      rows.push(...buildContractInvoiceRows(cid, plan.sources, planned))
    }
    return first ? { rows, planned: first } : null
  }
  if (!d.contract_id) return null
  const ctx = contexts.get(d.contract_id)
  if (!ctx) return null
  const plan = planOf(ctx)
  // Nya tilläggsregler: ett gammalt utkast utan märkningsnyckel får sin
  // hemgrupp (nyckel och märkning skrivs med raderna), övriga märkningar
  // skapas av nattjobbet
  if (plan.v2 && kind === 'equipment' && plan.v2Split && !d.marking_key) {
    if (d.addon_billing_group_id) return null
    const home = homeGroupForDraft(d, plan, matchModeFor(ctx.contract))
    if (!home) return null
    const needsWrite = home.assign.markingKey !== null || (home.assign.marking ?? null) !== (d.invoice_marking ?? null)
    return {
      rows: buildContractInvoiceRows(d.contract_id, plan.sources, home.planned),
      planned: home.planned,
      ...(needsWrite ? { assign: home.assign } : {}),
    }
  }
  const invGroup = d.addon_billing_group_id ?? null
  const candidates = [...plan.periods, ...plan.equipmentPeriods].filter((p) => {
    if ((p.kind ?? 'premium') !== kind) return false
    const meta = plan.meta.get(p)
    if ((meta?.groupId ?? null) !== invGroup) return false
    if (meta?.groupId) return meta.key === markingKey(d.marking_key ?? '')
    return !plan.v2 || kind !== 'equipment' || (meta?.key ?? '') === markingKey(d.marking_key ?? '')
  })
  const planned = findPlannedFor(candidates, range, matchModeFor(ctx.contract))
  if (!planned) return null
  return { rows: buildContractInvoiceRows(d.contract_id, plan.sources, planned), planned }
}

// ---------------------------------------------------------------------------
// Skrivningen

export type DraftWriteResult = { ok: true; status: string | null; atomic: boolean } | { ok: false; reason: string }

/** Varför bytet vägrades, på svenska. */
export const DRAFT_WRITE_REASON: Record<string, string> = {
  not_found: 'Fakturan finns inte längre',
  not_contract: 'Inte en avtalsfaktura',
  locked_fortnox: 'Fakturan har fått Fortnox-nummer under tiden',
  locked_status: 'Fakturan har bytt status under tiden',
  changed: 'Raderna ändrades under tiden, lämnas',
  concurrent: 'Räknas om av en annan körning',
  key_changed: 'Fakturan fick märkningsnyckel under tiden',
  key_taken: 'En annan faktura har redan märkningen för perioden, kontrollera',
}

/** Raderna som anroparen läste (jämförs precis före bytet). */
export interface ExpectedDraftItem {
  id: string
  line_kind: string | null
  article_name: string | null
  quantity: number | null
  unit_price: number | string
  total_price: number | string
}

export interface ReplaceDraftRowsArgs {
  invoiceId: string
  /** Raderna som lästes; null = skriv över oavsett (Planera fakturor, en människas val) */
  expectedItems: ReadonlyArray<ExpectedDraftItem> | null
  rows: ReadonlyArray<InvoiceRowSpec>
  /** Fakturans märkning och anteckning efter skrivningen (ingår inte i signaturen sedan 2026-12-02) */
  marking: string | null
  notes: string | null
  /**
   * Utkast utan märkningsnyckel (2026-12-09): märkningsnyckeln och märkningen
   * skrivs i samma transaktion som raderna, via
   * contract_draft_replace_rows_keyed. Vägrar om fakturan under tiden fått en
   * nyckel. Ingen reservväg från klienten.
   */
  assign?: DraftMarkingAssign
}

/** Databasfunktionen saknas: kom ihåg det per klient, så att inte varje faktura provar först. */
const replaceRpcMissing = new WeakMap<object, boolean>()

const isMissingRpc = (error: { code?: string; message?: string } | null | undefined) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883')

const itemKey = (it: ExpectedDraftItem) =>
  [
    it.id,
    it.line_kind ?? '',
    (it.article_name ?? '').trim(),
    Math.round(Number(it.quantity ?? 0) * 100),
    Math.round(Number(it.unit_price) * 100),
    Math.round(Number(it.total_price) * 100),
  ].join('|')

/** Samma rader (id, typ, text, antal, à-pris, summa) oavsett ordning? */
export function sameDraftItems(a: ReadonlyArray<ExpectedDraftItem>, b: ReadonlyArray<ExpectedDraftItem>): boolean {
  if (a.length !== b.length) return false
  const x = a.map(itemKey).sort()
  const y = b.map(itemKey).sort()
  return x.every((k, i) => k === y[i])
}

const toItems = (invoiceId: string, rows: ReadonlyArray<InvoiceRowSpec>) =>
  toInvoiceItemRows(invoiceId, [...rows]).map((r) => {
    const { invoice_id, ...rest } = r
    void invoice_id
    return rest
  })

/**
 * Byter rader, summor och signatur på ett avtalsutkast. I första hand i en
 * transaktion med databasfunktionen contract_draft_replace_rows
 * (20261202_contract_draft_replace_rows.sql). Saknas funktionen görs bytet
 * från klienten som generatorn gjorde förut, med en färsk kontroll precis
 * före (redigerbar status, inget Fortnox-nummer, inte F-faktura, samma rader
 * som lästes) och atomic: false i resultatet. Godkänt går tillbaka till
 * kräver godkännande.
 */
export async function replaceContractDraftRows(sb: AnyClient, args: ReplaceDraftRowsArgs): Promise<DraftWriteResult> {
  const signature = (await draftSignatureReady(sb)) ? draftSignature(args.rows, { invoice_marking: args.marking, notes: args.notes }) : null
  const { subtotal, vat, total } = invoiceTotals([...args.rows])
  const params = {
    p_invoice_id: args.invoiceId,
    p_expected_items: args.expectedItems
      ? args.expectedItems.map((it) => ({
          id: it.id,
          line_kind: it.line_kind ?? null,
          article_name: it.article_name ?? null,
          quantity: Number(it.quantity ?? 0),
          unit_price: Number(it.unit_price),
          total_price: Number(it.total_price),
        }))
      : null,
    p_items: toItems(args.invoiceId, args.rows),
    p_subtotal: subtotal,
    p_vat: vat,
    p_total: total,
    p_signature: signature,
  }
  if (args.assign) {
    const { data, error } = await sb.rpc('contract_draft_replace_rows_keyed', {
      ...params,
      p_marking_key: args.assign.markingKey,
      p_invoice_marking: args.assign.marking,
    })
    if (error) return { ok: false, reason: isMissingRpc(error) ? 'Databasfunktionen contract_draft_replace_rows_keyed saknas' : error.message }
    const res = (data ?? {}) as { ok?: boolean; reason?: string; status?: string | null }
    return res.ok ? { ok: true, status: res.status ?? null, atomic: true } : { ok: false, reason: res.reason ?? 'unknown' }
  }
  if (!replaceRpcMissing.get(sb)) {
    const { data, error } = await sb.rpc('contract_draft_replace_rows', params)
    if (!error) {
      const res = (data ?? {}) as { ok?: boolean; reason?: string; status?: string | null }
      return res.ok ? { ok: true, status: res.status ?? null, atomic: true } : { ok: false, reason: res.reason ?? 'unknown' }
    }
    if (!isMissingRpc(error)) return { ok: false, reason: error.message }
    replaceRpcMissing.set(sb, true)
  }
  return replaceRowsFromClient(sb, args, { signature, subtotal, vat, total })
}

/** Reservvägen utan databasfunktionen: färsk kontroll, sedan fakturan, sedan raderna. */
async function replaceRowsFromClient(
  sb: AnyClient,
  args: ReplaceDraftRowsArgs,
  sums: { signature: string | null; subtotal: number; vat: number; total: number }
): Promise<DraftWriteResult> {
  const withSignature = sums.signature != null
  const { data, error } = await sb
    .from('invoices')
    .select(
      `id, status, invoice_type, invoice_number, fortnox_document_number, is_historical${withSignature ? ', generated_signature, generated_at' : ''}, invoice_items(id, line_kind, article_name, quantity, unit_price, total_price)`
    )
    .eq('id', args.invoiceId)
    .maybeSingle()
  if (error) return { ok: false, reason: error.message }
  const inv = data as {
    status: string | null
    invoice_type: string | null
    invoice_number: string | null
    fortnox_document_number: string | null
    is_historical: boolean | null
    generated_signature?: string | null
    generated_at?: string | null
    invoice_items: ExpectedDraftItem[] | null
  } | null
  if (!inv) return { ok: false, reason: 'not_found' }
  if (inv.invoice_type !== 'contract') return { ok: false, reason: 'not_contract' }
  if (inv.fortnox_document_number || (inv.invoice_number ?? '').startsWith('F-')) return { ok: false, reason: 'locked_fortnox' }
  // Redigerbar status utesluter makulerad; historiska (passerade, importerade) rörs aldrig
  if (!EDITABLE_STATUSES.has(inv.status ?? '') || inv.is_historical === true) return { ok: false, reason: 'locked_status' }
  const oldItems = inv.invoice_items ?? []
  if (args.expectedItems && !sameDraftItems(args.expectedItems, oldItems)) return { ok: false, reason: 'changed' }

  // a. Jämför-och-byt på fakturaraden: villkorat på exakt den signatur och det
  //    generated_at som lästes (null-säkert), plus status och Fortnox-nummer.
  //    generated_at sätts alltid till nu, så att en samtidig körning som läste
  //    samma värden inte får någon rad tillbaka och avbryter.
  const nextStatus = inv.status === 'ready' ? 'pending_approval' : inv.status
  let q = sb
    .from('invoices')
    .update({
      subtotal: sums.subtotal,
      vat_amount: sums.vat,
      total_amount: sums.total,
      status: nextStatus,
      ...(withSignature ? { generated_signature: sums.signature, generated_at: new Date().toISOString() } : {}),
    })
    .eq('id', args.invoiceId)
    .in('status', [...EDITABLE_STATUSES])
    .is('fortnox_document_number', null)
  if (withSignature) {
    q = inv.generated_at == null ? q.is('generated_at', null) : q.eq('generated_at', inv.generated_at)
    q = inv.generated_signature == null ? q.is('generated_signature', null) : q.eq('generated_signature', inv.generated_signature)
  }
  const { data: hit, error: updErr } = await q.select('id')
  if (updErr) return { ok: false, reason: updErr.message }
  // c. Ingen rad tillbaka: någon annan hann före, raderna rörs inte
  if (!hit || (hit as unknown[]).length === 0) return { ok: false, reason: 'concurrent' }

  // b. De nya raderna först (efter de gamla i tid, så att ordningen på
  //    created_at stämmer när de gamla är borta), sedan de gamla via sina id.
  //    Ett avbrott emellan lämnar för många rader och en signatur som inte
  //    stämmer: utkastet syns som avvikande i stället för att bli tomt.
  const base = Date.now()
  const items = toInvoiceItemRows(args.invoiceId, [...args.rows]).map((r, i) => ({ ...r, created_at: new Date(base + i).toISOString() }))
  const { error: insErr } = await sb.from('invoice_items').insert(items)
  if (insErr) return { ok: false, reason: `Fakturaraderna kunde inte skrivas: ${insErr.message}` }
  const oldIds = oldItems.map((it) => it.id)
  if (oldIds.length > 0) {
    const { error: delErr } = await sb.from('invoice_items').delete().in('id', oldIds)
    if (delErr) return { ok: false, reason: `De gamla fakturaraderna kunde inte tas bort: ${delErr.message}` }
  }
  return { ok: true, status: nextStatus, atomic: false }
}

/**
 * Byter rader, summor och signatur på ett utkast som rutinen har läst.
 * Signaturen räknas på de nya raderna. Märkning och anteckning rörs inte,
 * utom när utkastet saknar märkningsnyckel och får sin hemgrupp (assign).
 * Vägrar om raderna ändrats sedan de lästes.
 */
export async function writeDraftRows(
  sb: AnyClient,
  d: SyncDraft,
  rows: ReadonlyArray<InvoiceRowSpec>,
  assign?: DraftMarkingAssign
): Promise<DraftWriteResult> {
  return replaceContractDraftRows(sb, {
    invoiceId: d.id,
    expectedItems: d.invoice_items.map((it) => ({
      id: it.id,
      line_kind: it.line_kind ?? null,
      article_name: it.article_name ?? null,
      quantity: it.quantity,
      unit_price: it.unit_price,
      total_price: it.total_price,
    })),
    rows,
    marking: assign ? assign.marking : d.invoice_marking,
    notes: d.notes,
    ...(assign ? { assign } : {}),
  })
}

/** Utkastets rader (typ, artikel, text, antal, à-pris, summa, moms) är exakt planens. */
export function exactlyPlanned(d: Pick<SyncDraft, 'invoice_items' | 'invoice_marking' | 'notes'>, rows: ReadonlyArray<InvoiceRowSpec>): boolean {
  const meta = { invoice_marking: d.invoice_marking, notes: d.notes }
  return draftSignature(d.invoice_items, meta) === draftSignature(rows, meta)
}

/**
 * Skriver bara signaturen (generated_signature, generated_at) på ett utkast
 * som saknar den: inga rader, ingen status. Villkorat på att fakturan
 * fortfarande saknar signatur, är redigerbar och saknar Fortnox-nummer.
 */
export async function writeSignatureOnly(sb: AnyClient, d: SyncDraft): Promise<boolean> {
  const { data, error } = await sb
    .from('invoices')
    .update({
      generated_signature: draftSignature(d.invoice_items, { invoice_marking: d.invoice_marking, notes: d.notes }),
      generated_at: new Date().toISOString(),
    })
    .eq('id', d.id)
    .is('generated_signature', null)
    .in('status', [...EDITABLE_STATUSES])
    .is('fortnox_document_number', null)
    .select('id')
  if (error) throw new Error('Signaturen kunde inte skrivas: ' + error.message)
  return !!data && (data as unknown[]).length > 0
}

// ---------------------------------------------------------------------------
// Körningen

export interface DraftSyncItem {
  invoiceId: string
  invoiceNumber: string | null
  customerId: string | null
  contractIds: string[]
  kind: string
  periodStart: string | null
  periodEnd: string | null
  statusBefore: string | null
  action: DraftSyncAction
  reason: string
  untouchedBy?: UntouchedBy
  subtotalBefore: number
  /** Planens summa exkl. moms (update) */
  subtotalAfter?: number
  /** Skrivet (inte torrkörning) */
  written?: boolean
  /** false när bytet gjordes från klienten utan databasfunktionen (ingen transaktion) */
  atomic?: boolean
  statusAfter?: string | null
  /** Planens rader (bara i minnet, för torrkörningens jämförelse) */
  rows?: InvoiceRowSpec[]
  /** Planens period (för nattjobbets summering) */
  plannedStart?: string
  plannedEnd?: string
  /** Utkastet saknade märkningsnyckel och får den här (skrivs med raderna) */
  assign?: DraftMarkingAssign
}

export interface DraftSyncReport {
  dryRun: boolean
  /** Utkast som prövades */
  checked: number
  unchanged: number
  /** Uppdaterade (i torrkörning: skulle uppdateras) */
  updated: DraftSyncItem[]
  /** Lämnade: ändrade för hand, låsta, saknar period i planen, ändrade under tiden */
  left: DraftSyncItem[]
  errors: Array<{ contractId?: string; invoiceId?: string; message: string }>
  /** Signaturkolumnen finns (migrationen körd) */
  signatureReady: boolean
  /** Byten gjorda från klienten utan transaktion (contract_draft_replace_rows saknas) */
  nonAtomicWrites: number
  /**
   * Utkast utan signatur som exakt motsvarar planen (rader, text, belopp) och
   * fick signaturen skriven (i torrkörning: skulle få). Inga rader och ingen
   * status ändras.
   */
  signed: number
}

export interface RunDraftSyncArgs {
  /** Avtalen vars utkast ska hållas i fas (samlade fakturor där de har rader följer med) */
  contractIds: ReadonlyArray<string>
  today: string
  dryRun: boolean
  /** Bara de här fakturorna (sändningen) */
  invoiceIds?: ReadonlyArray<string>
  /** Redan byggda planer (nattjobbet) */
  contexts?: Map<string, DraftContractContext>
  /** Redan lästa rader och v2-underlag per avtal (nattjobbet) */
  raw?: ReadonlyMap<string, DraftSourcesRaw>
  v2Inputs?: ReadonlyMap<string, AddonV2Inputs | null>
  /** Automatiska steg i minnet per avtal (torrkörning) */
  virtualSteps?: ReadonlyMap<string, VirtualAutoStep>
  /** Trappan före ändringen per avtal (anroparen skrev ett steg) */
  baselineSteps?: ReadonlyMap<string, ContractSourceStepRow[]>
  /** Nattjobbets v2-läge för Fortnox-täckningen. Förval true. */
  fortnoxV2?: boolean
  /** Fakturor som redan prövats i körningen (nattjobbet kör en gång per kund) */
  seen?: Set<string>
  /** Ta med utkast vars period har börjat (sändningen). Förval nej, som nattjobbet. */
  includeStarted?: boolean
  /** Sändningen: utkast per avtal utan signatur räknas om som före 3.134 (se decideDraftSync) */
  unsignedIsUntouched?: boolean
}

/** Prövar avtalens utkast mot planen och räknar om de orörda. */
export async function runDraftSync(sb: AnyClient, args: RunDraftSyncArgs): Promise<DraftSyncReport> {
  const report: DraftSyncReport = { dryRun: args.dryRun, checked: 0, unchanged: 0, updated: [], left: [], errors: [], signatureReady: await draftSignatureReady(sb), nonAtomicWrites: 0, signed: 0 }
  let drafts: SyncDraft[]
  try {
    drafts = await loadSyncDrafts(sb, args.contractIds, { invoiceIds: args.invoiceIds })
  } catch (err) {
    report.errors.push({ message: err instanceof Error ? err.message : String(err) })
    return report
  }
  drafts = drafts.filter((d) => (args.includeStarted ? isSyncCandidate(d, '0000-01-01') : isSyncCandidate(d, args.today)) && !args.seen?.has(d.id))
  drafts.sort((a, b) => (a.billing_period_start ?? '').localeCompare(b.billing_period_start ?? '') || a.id.localeCompare(b.id))
  if (drafts.length === 0) return report

  // Planerna för alla avtal som utkasten bär
  const contexts = new Map(args.contexts ?? [])
  const needed = [...new Set(drafts.flatMap(draftContractIds))].filter((id) => !contexts.has(id))
  if (needed.length > 0) {
    const contracts: SyncContractRow[] = []
    for (let i = 0; i < needed.length; i += 100) {
      const { data, error } = await sb.from('contracts').select(SYNC_CONTRACT_COLUMNS).in('id', needed.slice(i, i + 100))
      if (error) {
        report.errors.push({ message: `Kunde inte läsa avtalen: ${error.message}` })
        return report
      }
      contracts.push(...((data ?? []) as unknown as SyncContractRow[]))
    }
    const uplifts = await loadAddonUplifts(sb, needed)
    const customerIds = [...new Set(contracts.map((c) => c.customer_id).filter((x): x is string => !!x))]
    const refs = new Map<string, string | null>()
    for (let i = 0; i < customerIds.length; i += 100) {
      const { data } = await sb.from('customers').select('id, billing_reference').in('id', customerIds.slice(i, i + 100))
      for (const c of (data ?? []) as Array<{ id: string; billing_reference: string | null }>) refs.set(c.id, c.billing_reference ?? null)
    }
    const fortnoxBy = new Map<string, Array<{ kind: string; start: string; end: string; contract_id: string | null }>>()
    for (const c of contracts) {
      try {
        const cust = c.customer_id ?? ''
        if (cust && !fortnoxBy.has(cust)) fortnoxBy.set(cust, await loadFortnoxRanges(sb, cust))
        contexts.set(
          c.id,
          await buildDraftContext(sb, c, {
            today: args.today,
            // Fortnox-importer för just avtalet (eller utan avtal): en F-faktura för
            // kundens ena avtal ska inte dölja det andra avtalets perioder
            fortnoxRanges: (fortnoxBy.get(cust) ?? []).filter((r) => !r.contract_id || r.contract_id === c.id),
            billingReference: refs.get(cust) ?? null,
            fortnoxV2: args.fortnoxV2,
            raw: args.raw?.get(c.id),
            v2Inputs: args.v2Inputs?.has(c.id) ? args.v2Inputs.get(c.id) : undefined,
            uplifts: uplifts.get(c.id) ?? [],
            virtualStep: args.virtualSteps?.get(c.id) ?? null,
            baselineSteps: args.baselineSteps?.get(c.id) ?? null,
            includeHistorical: args.includeStarted === true,
          })
        )
      } catch (err) {
        report.errors.push({ contractId: c.id, message: err instanceof Error ? err.message : String(err) })
      }
    }
  }

  for (const d of drafts) {
    args.seen?.add(d.id)
    report.checked++
    const ids = draftContractIds(d)
    const item: DraftSyncItem = {
      invoiceId: d.id,
      invoiceNumber: d.invoice_number,
      customerId: d.customer_id,
      contractIds: ids,
      kind: d.contract_invoice_kind ?? 'premium',
      periodStart: d.billing_period_start,
      periodEnd: d.billing_period_end,
      statusBefore: d.status,
      action: 'no_plan',
      reason: '',
      subtotalBefore: Number(d.subtotal ?? 0),
    }
    let decision: DraftSyncDecision
    let target: ReturnType<typeof targetForDraft> = null
    try {
      target = targetForDraft(d, contexts, 'current')
      const hasBaseline = ids.some((id) => !!contexts.get(id)?.baseline)
      const base = hasBaseline ? targetForDraft(d, contexts, 'baseline') : null
      decision = decideDraftSync({
        invoice: d,
        currentRows: d.invoice_items,
        targetRows: target?.rows ?? null,
        baselineRows: base?.rows ?? null,
        unsignedIsUntouched: args.unsignedIsUntouched === true,
      })
    } catch (err) {
      report.errors.push({ invoiceId: d.id, message: err instanceof Error ? err.message : String(err) })
      continue
    }
    // Utkast utan märkningsnyckel med samma belopp som hemgruppen: nyckeln
    // och märkningen ska ändå skrivas, så att utkastet bara täcker sin grupp
    if (decision.action === 'unchanged' && target?.assign) {
      decision = { action: 'update', reason: 'Får märkningsnyckel, beloppen stämmer redan' }
    }
    if (decision.action === 'update' && target?.assign) {
      item.assign = target.assign
      decision = { ...decision, reason: `${decision.reason}, får märkningsnyckel ${target.assign.markingKey ?? '(ingen)'}` }
    }
    item.action = decision.action
    item.reason = decision.action === 'no_plan' ? explainNoPlan(d, contexts) : decision.reason
    if (decision.untouchedBy) item.untouchedBy = decision.untouchedBy
    if (decision.action === 'unchanged') {
      report.unchanged++
      // Utkast utan signatur som är exakt vad generatorn ger nu är bevisligen
      // orört: signaturen skrivs, så att senare ändringar kan räknas om
      if (report.signatureReady && !d.generated_signature && target && exactlyPlanned(d, target.rows)) {
        if (args.dryRun) report.signed++
        else {
          try {
            if (await writeSignatureOnly(sb, d)) report.signed++
          } catch (err) {
            report.errors.push({ invoiceId: d.id, message: err instanceof Error ? err.message : String(err) })
          }
        }
      }
      continue
    }
    if (decision.action !== 'update' || !target) {
      report.left.push(item)
      continue
    }
    item.subtotalAfter = invoiceTotals(target.rows).subtotal
    item.rows = target.rows
    item.plannedStart = target.planned.periodStart
    item.plannedEnd = target.planned.periodEnd
    if (args.dryRun) {
      report.updated.push(item)
      continue
    }
    try {
      const w = await writeDraftRows(sb, d, target.rows, target.assign)
      if (w.ok) {
        item.written = true
        item.statusAfter = w.status
        item.atomic = w.atomic
        if (!w.atomic) report.nonAtomicWrites++
        report.updated.push(item)
      } else {
        item.reason = DRAFT_WRITE_REASON[w.reason] ?? w.reason
        if (DRAFT_WRITE_REASON[w.reason]) report.left.push(item)
        else report.errors.push({ invoiceId: d.id, message: item.reason })
      }
    } catch (err) {
      report.errors.push({ invoiceId: d.id, message: err instanceof Error ? err.message : String(err) })
    }
  }
  return report
}

/** Levande avtal med faktureringen på (samma urval som nattjobbet, alla avtal). */
export async function loadLiveBillingContracts(sb: AnyClient, today: string): Promise<SyncContractRow[]> {
  const out: SyncContractRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from('contracts')
      .select(SYNC_CONTRACT_COLUMNS)
      .in('status', LIVE_STATUSES)
      .eq('type', 'contract')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`Kunde inte läsa avtalen: ${error.message}`)
    out.push(...((data ?? []) as unknown as SyncContractRow[]))
    if (!data || data.length < PAGE) break
  }
  return out.filter((c) => {
    if (c.billing_active === false || !c.customer_id) return false
    if (c.template_id === 'imported' || (c.oneflow_contract_id ?? '').startsWith('imported-')) return false
    if (c.status === 'ended') return false
    if (!c.terminated_at) return true
    const last = c.effective_end_date ?? c.contract_end_date
    return !last || last >= today
  })
}
