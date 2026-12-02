// src/shared/contractIndexLoader.ts
// Läser och säkrar årets indexsteg med den Supabase-klient anroparen har:
// webbens (Planera fakturor, contractIndexService) och cronens (service role,
// generate-continuing-contracts). Beslutet tas i den rena modulen
// contractIndexation.ts; här finns bara läsningen och den enda skrivningen
// (ett automatiskt steg i contract_premium_events).
//
// Tål att migrationen 20261201_contract_index_settings.sql inte är körd:
// saknas kolumnerna räknas alla avtal som "ej bestämt" och inget läggs in.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { IndexSeriesKey, IndexValueRow } from './indexSeries'
import { computeTerminationCutoff, toLocalIsoDate, todayLocal, type PlanningContract } from './contractPlanner'
import { EDITABLE_STATUSES } from './contractInvoiceMatch'
import {
  autoIndexStepRow,
  computeIndexation,
  dueIndexDay,
  INDEX_SETTINGS_COLUMNS,
  parseIndexSettings,
  EMPTY_INDEX_SETTINGS,
  type ContractIndexSettings,
  type IndexationResult,
  type IndexStepLike,
} from './contractIndexation'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>

/** Kolumnerna på contracts som säkringen läser (utöver inställningarna). */
export const INDEX_CONTRACT_COLUMNS =
  'id, customer_id, status, annual_value, contract_start_date, contract_end_date, terminated_at, effective_end_date, billing_frequency, billing_anchor_month, billing_anchor_mode, billing_active, notice_period_months, renewal_mode'

/** Avtalsstatusar som får indexsteg (samma urval som nattjobbet, LIVE_STATUSES). */
export const INDEX_LIVE_STATUSES: ReadonlyArray<string> = ['signed', 'active']

/** Kolumnerna på contract_premium_events som indexeringen läser. */
export const INDEX_STEP_COLUMNS = 'id, effective_from, annual_value, event_type, source, percent, index_reference, note, created_at'

export type IndexContractRow = PlanningContract & {
  id: string
  customer_id?: string | null
  status?: string | null
  billing_anchor_mode?: string | null
}

const PAGE = 1000

const isMissingColumn = (error: { code?: string; message?: string } | null | undefined) =>
  !!error && (error.code === '42703' || /index_(mode|series|floor|cap|notify|notified)/.test(error.message ?? ''))

/** Alla indexvärden (bläddrar med range, PostgREST klipper annars vid 1 000). */
export async function loadIndexValues(sb: AnyClient, series?: ReadonlyArray<IndexSeriesKey>): Promise<IndexValueRow[]> {
  const out: IndexValueRow[] = []
  for (let from = 0; ; from += PAGE) {
    let q = sb.from('index_values').select('series, period, value_preliminary, value_definitive')
    if (series && series.length > 0) q = q.in('series', [...series])
    const { data, error } = await q.order('series').order('period').range(from, from + PAGE - 1)
    if (error) throw new Error(`Kunde inte läsa indexvärden: ${error.message}`)
    const rows = (data ?? []) as Array<{ series: string; period: string; value_preliminary: number | string | null; value_definitive: number | string | null }>
    for (const r of rows) {
      out.push({
        series: r.series,
        period: String(r.period).slice(0, 10),
        value_preliminary: r.value_preliminary == null ? null : Number(r.value_preliminary),
        value_definitive: r.value_definitive == null ? null : Number(r.value_definitive),
      })
    }
    if (rows.length < PAGE) break
  }
  return out
}

/** Indexinställningar per avtal. Före migrationen: förval (ej bestämt) för alla. */
export async function loadIndexSettings(sb: AnyClient, contractIds: ReadonlyArray<string>): Promise<Map<string, ContractIndexSettings>> {
  const ids = [...new Set(contractIds.filter(Boolean))]
  const out = new Map<string, ContractIndexSettings>()
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100)
    const { data, error } = await sb.from('contracts').select(`id, ${INDEX_SETTINGS_COLUMNS}`).in('id', part)
    if (error) {
      if (isMissingColumn(error)) {
        for (const id of ids) out.set(id, { ...EMPTY_INDEX_SETTINGS })
        return out
      }
      throw new Error(`Kunde inte läsa indexinställningar: ${error.message}`)
    }
    for (const row of (data ?? []) as Array<Record<string, unknown>>) out.set(String(row.id), parseIndexSettings(row))
  }
  for (const id of ids) if (!out.has(id)) out.set(id, { ...EMPTY_INDEX_SETTINGS })
  return out
}

/** Premietrappan med indexfälten, äldst först. */
export async function loadPremiumSteps(sb: AnyClient, contractId: string): Promise<IndexStepLike[]> {
  const { data, error } = await sb
    .from('contract_premium_events')
    .select(INDEX_STEP_COLUMNS)
    .eq('contract_id', contractId)
    .order('effective_from', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw new Error(`Kunde inte läsa premietrappan: ${error.message}`)
  return ((data ?? []) as IndexStepLike[]).map((s) => ({ ...s, effective_from: String(s.effective_from).slice(0, 10) }))
}

type LockInvoice = {
  id: string
  status: string | null
  invoice_number: string | null
  fortnox_document_number: string | null
  billing_period_start: string | null
  billing_period_end: string | null
  contract_invoice_kind: string | null
  invoice_type: string | null
}

const LOCK_COLUMNS = 'id, status, invoice_number, fortnox_document_number, billing_period_start, billing_period_end, contract_invoice_kind, invoice_type'

export function isLockedInvoice(inv: Pick<LockInvoice, 'status' | 'invoice_number' | 'fortnox_document_number'>): boolean {
  return !!inv.fortnox_document_number || (inv.invoice_number ?? '').startsWith('F-') || !EDITABLE_STATUSES.has(inv.status ?? 'draft')
}

/**
 * Premiefakturorna (per avtal och samlade) vars period innehåller dagen,
 * makulerade borträknade.
 */
export async function premiumInvoicesCovering(sb: AnyClient, contractId: string, day: string): Promise<LockInvoice[]> {
  const [{ data: own, error: e1 }, { data: viaItems, error: e2 }] = await Promise.all([
    sb
      .from('invoices')
      .select(LOCK_COLUMNS)
      .eq('contract_id', contractId)
      .in('invoice_type', ['contract', 'adhoc'])
      .eq('contract_invoice_kind', 'premium')
      .neq('status', 'cancelled')
      .lte('billing_period_start', day)
      .gte('billing_period_end', day),
    sb
      .from('invoice_items')
      .select(`invoice:invoices!inner(${LOCK_COLUMNS})`)
      .eq('contract_id', contractId)
      .eq('invoice.contract_invoice_kind', 'premium')
      .neq('invoice.status', 'cancelled')
      .lte('invoice.billing_period_start', day)
      .gte('invoice.billing_period_end', day),
  ])
  if (e1) throw new Error(`Kunde inte läsa fakturorna: ${e1.message}`)
  if (e2) throw new Error(`Kunde inte läsa fakturorna: ${e2.message}`)
  const byId = new Map<string, LockInvoice>()
  for (const inv of (own ?? []) as LockInvoice[]) byId.set(inv.id, inv)
  for (const row of (viaItems ?? []) as unknown as Array<{ invoice: LockInvoice | LockInvoice[] | null }>) {
    const inv = Array.isArray(row.invoice) ? row.invoice[0] : row.invoice
    if (inv) byId.set(inv.id, inv)
  }
  return [...byId.values()]
}

export interface ResolvedIndexStep {
  contractId: string
  /** Avtalsdagen som är aktuell i dag (dueIndexDay), null = ingen */
  contractDay: string | null
  settings: ContractIndexSettings
  steps: IndexStepLike[]
  result: IndexationResult | null
  /** Fakturan för perioden har redan gått till Fortnox: inget steg läggs in */
  locked: boolean
  /** Varför inget steg läggs in trots läget apply */
  skipReason: string | null
  /** Läget apply och inget som stoppar: steget ska läggas in */
  shouldInsert: boolean
}

/**
 * Årets indexsteg för ett avtal i dag, utan att skriva. Används av
 * förhandsvisningen (tänkt steg) och av ensureIndexStep.
 */
export async function resolveIndexStep(
  sb: AnyClient,
  args: {
    contract: IndexContractRow
    indexRows: ReadonlyArray<IndexValueRow>
    today?: string
    settings?: ContractIndexSettings
    steps?: IndexStepLike[]
    /**
     * Framförhållning och efterhand för avtalsdagen (dueIndexDay). Förval
     * INDEX_LEAD_DAYS och INDEX_GRACE_DAYS. Aviseringsjobbet
     * (api/cron/contract-index-notice) säkrar steget 60 dagar före med
     * graceDays -1, alltså bara avtalsdagar från och med i morgon.
     */
    leadDays?: number
    graceDays?: number
  }
): Promise<ResolvedIndexStep> {
  const c = args.contract
  const today = args.today ?? toLocalIsoDate(todayLocal())
  const settings = args.settings ?? (await loadIndexSettings(sb, [c.id])).get(c.id) ?? { ...EMPTY_INDEX_SETTINGS }
  const steps = args.steps ?? (await loadPremiumSteps(sb, c.id))
  const base: ResolvedIndexStep = {
    contractId: c.id,
    contractDay: null,
    settings,
    steps,
    result: null,
    locked: false,
    skipReason: null,
    shouldInsert: false,
  }
  const day = dueIndexDay(c, today, { leadDays: args.leadDays, graceDays: args.graceDays })
  if (!day) return base
  const result = computeIndexation({
    settings,
    steps,
    contractDay: day,
    indexRows: args.indexRows,
    fallbackAnnual: c.annual_value == null ? null : Number(c.annual_value),
  })
  const out: ResolvedIndexStep = { ...base, contractDay: day, result }
  if (result.state !== 'apply') return out
  if (c.billing_active === false) return { ...out, skipReason: 'Avtalet faktureras inte' }
  // Samma urval som nattjobbet: bara signerade och aktiva avtal
  if (!INDEX_LIVE_STATUSES.includes(String(c.status ?? ''))) {
    return { ...out, skipReason: c.status === 'ended' ? 'Avtalet är avslutat' : 'Avtalet är inte signerat eller aktivt' }
  }
  const cutoff = computeTerminationCutoff(c)
  if (cutoff && toLocalIsoDate(cutoff) < day) return { ...out, skipReason: 'Avtalet är uppsagt före avtalsdagen' }
  const covering = await premiumInvoicesCovering(sb, c.id, day)
  if (covering.some(isLockedInvoice)) {
    return { ...out, locked: true, skipReason: 'Fakturan för perioden har redan gått till Fortnox' }
  }
  return { ...out, shouldInsert: true }
}

export interface EnsureIndexStepResult extends ResolvedIndexStep {
  inserted: boolean
  error: string | null
  /** Tilläggsrader och tilläggsstationer som räknades upp med steget (apply_auto_index_step) */
  addonLines?: number
  addonStations?: number
}

/** Databasfunktionen saknas (migrationen 20261202_invoice_generated_signature.sql inte körd). */
const isMissingFunction = (error: { code?: string; message?: string } | null | undefined) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883' || /apply_auto_index_step/.test(error.message ?? ''))

/**
 * Säkrar årets indexsteg: lägger in det automatiska steget när läget är apply
 * och fakturan för perioden inte har gått till Fortnox. Idempotent: unika
 * indexet (contract_id, effective_from, event_type) och regel 7 i
 * computeIndexation gör att steget aldrig dubbleras. dryRun skriver inget.
 */
export async function ensureIndexStep(
  sb: AnyClient,
  args: {
    contract: IndexContractRow
    indexRows: ReadonlyArray<IndexValueRow>
    today?: string
    settings?: ContractIndexSettings
    createdBy?: string | null
    dryRun?: boolean
    /** Se resolveIndexStep. Förval oförändrat. */
    leadDays?: number
    graceDays?: number
  }
): Promise<EnsureIndexStepResult> {
  const resolved = await resolveIndexStep(sb, args)
  if (!resolved.shouldInsert || !resolved.result) return { ...resolved, inserted: false, error: null }
  const row = autoIndexStepRow(args.contract.id, resolved.result, args.createdBy ?? 'system')
  if (!row) return { ...resolved, inserted: false, error: null }
  if (args.dryRun) return { ...resolved, inserted: false, error: null }
  // Steget och uppräkningen av tilläggen i en transaktion, exakt en gång
  // (apply_auto_index_step, 20261202_invoice_generated_signature.sql)
  const { data, error } = await sb.rpc('apply_auto_index_step', {
    p_contract_id: row.contract_id,
    p_effective_from: row.effective_from,
    p_annual_value: row.annual_value,
    p_percent: row.percent,
    p_index_reference: row.index_reference,
    p_note: row.note,
    p_created_by: row.created_by,
  })
  if (error) {
    if (error.code === '23505') {
      // Unikt fel från loggen över uppräknade tillägg: ett tidigare automatiskt
      // steg togs bort men loggen ligger kvar. Får inte tolkas som "finns redan".
      if (/contract_index_addon_uplifts/.test(`${error.message ?? ''} ${(error as { details?: string }).details ?? ''}`)) {
        return {
          ...resolved,
          inserted: false,
          error: `Tilläggen är redan uppräknade för avtalsdagen ${row.effective_from} men steget saknas i trappan`,
        }
      }
      // Någon hann före (samma dag och typ): steget finns redan
      return { ...resolved, inserted: false, error: null }
    }
    if (isMissingFunction(error)) {
      return { ...resolved, inserted: false, error: 'Databasfunktionen apply_auto_index_step saknas (migrationen 20261202_invoice_generated_signature.sql)' }
    }
    return { ...resolved, inserted: false, error: error.message }
  }
  const res = (data ?? {}) as { inserted?: boolean; lines?: number; stations?: number }
  if (!res.inserted) return { ...resolved, inserted: false, error: null }
  return { ...resolved, steps: [...resolved.steps, row], inserted: true, error: null, addonLines: res.lines ?? 0, addonStations: res.stations ?? 0 }
}

/** Läser avtalet med de fält säkringen behöver. */
export async function loadIndexContract(sb: AnyClient, contractId: string): Promise<IndexContractRow | null> {
  const { data, error } = await sb.from('contracts').select(INDEX_CONTRACT_COLUMNS).eq('id', contractId).maybeSingle()
  if (error) throw new Error(`Kunde inte läsa avtalet: ${error.message}`)
  return (data as IndexContractRow | null) ?? null
}
