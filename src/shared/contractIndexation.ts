// src/shared/contractIndexation.ts
// Prisjustering och indexering av avtal (2026-12-01). Ren modul utan supabase
// och import.meta.env: används av webben (contractIndexService, Planera
// fakturor), cron-jobbet generate-continuing-contracts (via
// contractIndexLoader) och fakturaradernas textrad (contractInvoiceRows).
//
// Reglerna (beslut 2026-12-01):
// - Justering en gång per år på avtalsdagen, avtalsårets första dag. Första
//   avtalsåret justeras aldrig.
// - Jämförelsemånad: avtalsdagens månad minus fem (1 december ger juli), mot
//   samma månad året innan. Definitivt värde om det finns, annars preliminärt.
// - Procenten avrundas till en decimal, nytt pris = Math.round(före × (1 + p/100)).
// - Gränserna Högst och Lägst. Blir procenten 0 eller lägre läggs inget steg in.
// - Underlaget är premien dagen före avtalsdagen (en tidigare korrigering räknas).
// - Finns redan ett steg indexation eller adjustment på avtalsdagen görs inget.
// - Automatiska steg: event_type 'indexation', source 'auto_index', note = texten
//   på fakturan, index_reference i klartext.

import { addMonthsClampedIso, isStartDayMode } from './contractPeriods'
import { annualValueInForce, addDaysIso, periodDivisor, type PremiumStep } from './contractPlanner'
import { indexChangePercent, indexValue, type IndexSeriesKey, type IndexValueRow } from './indexSeries'

// ---------------------------------------------------------------------------
// Inställningar

export type IndexMode = 'none' | 'manual' | 'aki'

/** Läget inklusive "ej bestämt" (index_mode null) */
export type IndexModeKey = IndexMode | 'not_set'

export interface ContractIndexSettings {
  index_mode: IndexMode | null
  index_series: IndexSeriesKey | null
  index_floor_percent: number | null
  index_cap_percent: number | null
  index_notify: boolean
  index_notified_for: string | null
}

/** Kolumnerna på contracts som inställningarna läses ur */
export const INDEX_SETTINGS_COLUMNS =
  'index_mode, index_series, index_floor_percent, index_cap_percent, index_notify, index_notified_for'

export const DEFAULT_INDEX_SERIES: IndexSeriesKey = 'AKI_ARB_N'

/** Dagar före periodstart som årsfakturan skapas (och steget räknas) */
export const INDEX_LEAD_DAYS = 40

/**
 * Så många dagar efter avtalsdagen räknas steget fortfarande in (om fakturan
 * för perioden inte har gått till Fortnox). Täcker att index publiceras sent
 * eller att Planera fakturor körs strax efter avtalsdagen.
 */
export const INDEX_GRACE_DAYS = 31

export const EMPTY_INDEX_SETTINGS: ContractIndexSettings = {
  index_mode: null,
  index_series: null,
  index_floor_percent: null,
  index_cap_percent: null,
  index_notify: false,
  index_notified_for: null,
}

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Läser inställningarna defensivt ur en contracts-rad (saknade kolumner ger förval). */
export function parseIndexSettings(row: Record<string, unknown> | null | undefined): ContractIndexSettings {
  if (!row) return { ...EMPTY_INDEX_SETTINGS }
  const mode = row.index_mode
  const series = row.index_series
  return {
    index_mode: mode === 'none' || mode === 'manual' || mode === 'aki' ? mode : null,
    index_series: series === 'AKI_ARB_N' || series === 'AKI_TJM_N' ? series : null,
    index_floor_percent: numOrNull(row.index_floor_percent),
    index_cap_percent: numOrNull(row.index_cap_percent),
    index_notify: row.index_notify === true,
    index_notified_for: typeof row.index_notified_for === 'string' ? row.index_notified_for.slice(0, 10) : null,
  }
}

/** Serien som gäller: AKI_ARB_N när fältet är tomt. */
export function effectiveIndexSeries(settings: Pick<ContractIndexSettings, 'index_series'>): IndexSeriesKey {
  return settings.index_series ?? DEFAULT_INDEX_SERIES
}

export const INDEX_MODE_LABEL: Record<IndexModeKey, string> = {
  aki: 'Följer AKI',
  manual: 'Manuellt',
  none: 'Justeras inte',
  not_set: 'Ej bestämt',
}

export function indexModeKey(mode: IndexMode | null | undefined): IndexModeKey {
  return mode ?? 'not_set'
}

export function indexModeLabel(mode: IndexMode | null | undefined): string {
  return INDEX_MODE_LABEL[indexModeKey(mode)]
}

/** Kort namn på serien: "AKI arbetare, näringsgren N" */
export const INDEX_SERIES_SHORT: Record<IndexSeriesKey, string> = {
  AKI_ARB_N: 'AKI arbetare, näringsgren N',
  AKI_TJM_N: 'AKI tjänstemän, näringsgren N',
}

/** Kortaste namnet, för listor: "Arbetare N" */
export const INDEX_SERIES_TINY: Record<IndexSeriesKey, string> = {
  AKI_ARB_N: 'Arbetare N',
  AKI_TJM_N: 'Tjänstemän N',
}

/** Fel i inställningarna (tom lista = giltiga). */
export function validateIndexSettings(s: Partial<ContractIndexSettings>): string[] {
  const out: string[] = []
  const floor = s.index_floor_percent ?? null
  const cap = s.index_cap_percent ?? null
  if (floor != null && !Number.isFinite(floor)) out.push('Lägst måste vara ett tal')
  if (cap != null && !Number.isFinite(cap)) out.push('Högst måste vara ett tal')
  if (floor != null && cap != null && floor > cap) out.push('Lägst kan inte vara större än Högst')
  if (cap != null && cap < 0) out.push('Högst kan inte vara negativt')
  return out
}

// ---------------------------------------------------------------------------
// Format

const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']

/** 3.6 -> "3,6", 3 -> "3", -0.5 -> "-0,5". En decimal, ",0" tas bort. */
export function formatIndexPercent(n: number): string {
  const r = Math.round(n * 10) / 10
  const s = Number.isInteger(r) ? String(r) : r.toFixed(1)
  return s.replace('.', ',')
}

/** 157.1 -> "157,1" (indexvärden, en decimal som SCB) */
export function formatIndexValue(n: number): string {
  const r = Math.round(n * 10) / 10
  return r.toFixed(1).replace('.', ',')
}

/** 25377 -> "25 377 kr" (vanliga mellanslag) */
export function formatKr(n: number): string {
  const rounded = Math.round(n)
  const sign = rounded < 0 ? '-' : ''
  return `${sign}${String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} kr`
}

/** '2026-07-01' -> "juli 2026" */
export function monthText(periodIso: string): string {
  const y = periodIso.slice(0, 4)
  const m = Number(periodIso.slice(5, 7))
  return `${MONTHS[m - 1] ?? ''} ${y}`.trim()
}

/** '2026-07-01' -> "juli" */
export function monthName(periodIso: string): string {
  return MONTHS[Number(periodIso.slice(5, 7)) - 1] ?? ''
}

// ---------------------------------------------------------------------------
// Avtalsdagen

/** Fälten avtalsdagen räknas ur (samma som periodregeln). */
export interface IndexPeriodContract {
  contract_start_date: string | null
  billing_frequency: string | null
  billing_anchor_month?: number | null
  billing_anchor_mode?: string | null
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/**
 * Avtalsårets första dag det första året. Exakt avtalsdag: startdagen.
 * Gamla läget: den 1:a, årsvis i ankarmånaden (ankare eller startmånad, som
 * planeraren), för kvartal och halvår startmånaden (perioderna räknas därifrån).
 * Ankardagen läggs inte före startmånaden (då är det nästa år, som planeraren).
 */
export function contractYearBase(c: IndexPeriodContract): string | null {
  if (!c.contract_start_date) return null
  const start = c.contract_start_date.slice(0, 10)
  if (isStartDayMode(c)) return start
  const [y, m] = start.split('-').map(Number)
  const freq = c.billing_frequency
  const useAnchor = freq !== 'quarterly' && freq !== 'semi_annual'
  const a = c.billing_anchor_month
  const anchor = useAnchor && a && a >= 1 && a <= 12 ? a : m
  const year = anchor < m ? y + 1 : y
  return `${year}-${pad2(anchor)}-01`
}

/** Avtalsdag nummer k (k = 0 är första avtalsårets start). */
export function contractDayAt(c: IndexPeriodContract, k: number): string | null {
  const base = contractYearBase(c)
  return base ? addMonthsClampedIso(base, 12 * k) : null
}

/**
 * Nästa avtalsdag då priset kan justeras, från och med dagen (inclusive) eller
 * efter dagen. Första avtalsårets start räknas aldrig.
 */
export function nextContractDay(c: IndexPeriodContract, fromIso: string, opts: { inclusive?: boolean } = {}): string | null {
  const base = contractYearBase(c)
  if (!base) return null
  const inclusive = opts.inclusive !== false
  const years = Number(fromIso.slice(0, 4)) - Number(base.slice(0, 4))
  for (let k = Math.max(1, years - 1); k < Math.max(1, years - 1) + 4; k++) {
    const d = addMonthsClampedIso(base, 12 * k)
    if (inclusive ? d >= fromIso : d > fromIso) return d
  }
  return null
}

/** Senaste avtalsdagen (k ≥ 1) på eller före dagen, null om ingen. */
export function previousContractDay(c: IndexPeriodContract, onOrBeforeIso: string): string | null {
  const base = contractYearBase(c)
  if (!base) return null
  let found: string | null = null
  const years = Number(onOrBeforeIso.slice(0, 4)) - Number(base.slice(0, 4))
  for (let k = 1; k <= Math.max(1, years + 1); k++) {
    const d = addMonthsClampedIso(base, 12 * k)
    if (d <= onOrBeforeIso) found = d
    else break
  }
  return found
}

/**
 * Avtalsdagen vars indexsteg ska säkras i dag: den senaste avtalsdagen som
 * ligger högst leadDays fram (årsfakturan skapas då) och högst graceDays bakåt.
 * null när ingen avtalsdag är aktuell.
 */
export function dueIndexDay(
  c: IndexPeriodContract,
  todayIso: string,
  opts: { leadDays?: number; graceDays?: number } = {}
): string | null {
  const lead = opts.leadDays ?? INDEX_LEAD_DAYS
  const grace = opts.graceDays ?? INDEX_GRACE_DAYS
  const latest = previousContractDay(c, addDaysIso(todayIso, lead))
  if (!latest) return null
  if (latest < addDaysIso(todayIso, -grace)) return null
  return latest
}

/** Dagen steget räknas: avtalsdagen minus ledtiden (årsfakturans skapandedag). */
export function indexCalculationDay(contractDay: string, leadDays: number = INDEX_LEAD_DAYS): string {
  return addDaysIso(contractDay, -leadDays)
}

/** Förra avtalsåret före avtalsdagen: avtalsdagen minus ett år till dagen före. */
export function previousContractYear(contractDay: string): { start: string; end: string } {
  return { start: addMonthsClampedIso(contractDay, -12), end: addDaysIso(contractDay, -1) }
}

/** Jämförelsemånaderna: avtalsdagens månad minus fem, mot samma månad året innan. */
export function comparisonMonths(contractDay: string): { from: string; to: string } {
  const y = Number(contractDay.slice(0, 4))
  const m = Number(contractDay.slice(5, 7))
  const d = new Date(y, m - 1 - 5, 1)
  const to = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`
  const from = `${d.getFullYear() - 1}-${pad2(d.getMonth() + 1)}-01`
  return { from, to }
}

// ---------------------------------------------------------------------------
// Premietrappan

/** Ett steg i trappan med fälten indexeringen läser. */
export interface IndexStepLike {
  id?: string
  effective_from: string
  annual_value: number | string
  event_type?: string | null
  source?: string | null
  percent?: number | string | null
  index_reference?: string | null
  note?: string | null
  /** När steget skapades (timestamptz). Manuella indexsteg ger text bara från INDEX_NOTE_SINCE. */
  created_at?: string | null
}

/**
 * Manuella indexsteg (indexation utan source auto_index) ger textrad på
 * fakturan bara om de skapats från och med den här dagen, när funktionen
 * infördes. Stegen som redan fanns i trappan ger aldrig textrad på något
 * utkast. Automatiska steg och prisändring via fakturan ger alltid text.
 */
export const INDEX_NOTE_SINCE = '2026-12-01'

const dayOf = (s: { effective_from: string }) => s.effective_from.slice(0, 10)

function asPremiumSteps(steps: ReadonlyArray<IndexStepLike>): PremiumStep[] {
  return steps.map((s) => ({ effective_from: dayOf(s), annual_value: Number(s.annual_value), event_type: s.event_type ?? null, created_at: s.created_at ?? null }))
}

/** Premien som gäller dagen före avtalsdagen (trappan, annars avtalets annual_value). */
export function premiumBeforeDay(steps: ReadonlyArray<IndexStepLike>, day: string, fallbackAnnual?: number | null): number {
  return annualValueInForce({ annual_value: fallbackAnnual ?? 0 }, asPremiumSteps(steps), addDaysIso(day, -1))
}

/** Värdet på senaste steget före dagen, null om inget steg ligger före. */
export function previousStepValue(steps: ReadonlyArray<IndexStepLike>, day: string): number | null {
  const before = steps.filter((s) => dayOf(s) < day).sort((a, b) => dayOf(a).localeCompare(dayOf(b)))
  const last = before[before.length - 1]
  if (!last) return null
  const v = Number(last.annual_value)
  return Number.isFinite(v) && v > 0 ? v : null
}

/** Steget som redan bestämmer priset på avtalsdagen (justering före indexering). */
export function existingPriceStepOn(steps: ReadonlyArray<IndexStepLike>, day: string): IndexStepLike | null {
  const same = steps.filter((s) => dayOf(s) === day && (s.event_type === 'indexation' || s.event_type === 'adjustment'))
  return same.find((s) => s.event_type === 'adjustment') ?? same[0] ?? null
}

/**
 * Steget som stoppar årets automatiska indexering: en justering (adjustment)
 * exakt på avtalsdagen, annars en indexering med effective_from i intervallet
 * (avtalsdagen minus ett år, avtalsdagen]. En indexering exakt ett år före
 * gäller förra avtalsåret och stoppar inte. En justering tidigare under året
 * stoppar inte heller, den ändrar bara underlaget. Senaste indexeringen vinner.
 */
export function blockingIndexStep(steps: ReadonlyArray<IndexStepLike>, day: string): IndexStepLike | null {
  const adj = steps.find((s) => dayOf(s) === day && s.event_type === 'adjustment')
  if (adj) return adj
  const yearBefore = addMonthsClampedIso(day, -12)
  const idx = steps
    .filter((s) => s.event_type === 'indexation' && dayOf(s) > yearBefore && dayOf(s) <= day)
    .sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))
  return idx[idx.length - 1] ?? null
}

/** Procentuell ändring mellan två priser, en decimal. null utan tidigare pris. */
export function changePercent(before: number | null | undefined, after: number): number | null {
  if (before == null || !(before > 0)) return null
  return Math.round(((after - before) / before) * 1000) / 10
}

// ---------------------------------------------------------------------------
// Årets justering

export type IndexationState =
  | 'not_set'
  | 'none'
  | 'manual_missing'
  | 'manual_done'
  | 'waiting_for_index'
  | 'no_increase'
  | 'already_done'
  | 'apply'

export type IndexLimit = 'floor' | 'cap'

export interface IndexationInput {
  settings: ContractIndexSettings
  steps: ReadonlyArray<IndexStepLike>
  /** Avtalsdagen (ÅÅÅÅ-MM-DD) */
  contractDay: string
  indexRows: ReadonlyArray<IndexValueRow>
  /** contracts.annual_value, används när trappan saknar steg */
  fallbackAnnual?: number | null
}

export interface IndexationResult {
  state: IndexationState
  contractDay: string
  mode: IndexMode | null
  series: IndexSeriesKey
  /** Procenten som gäller (efter gränser), null när ingen räknats ut */
  percent: number | null
  /** AKI:s egen procent före gränserna */
  indexPercent: number | null
  priceBefore: number | null
  priceAfter: number | null
  /** Jämförelsemånaderna, 'ÅÅÅÅ-MM-01' */
  fromMonth: string
  toMonth: string
  fromValue: number | null
  toValue: number | null
  /** Om värdet är preliminärt (inget definitivt finns) */
  fromPreliminary: boolean
  toPreliminary: boolean
  limitApplied: IndexLimit | null
  /** Gränsen som slog till, procent */
  limitPercent: number | null
  /** index_reference i klartext (sätts i läget apply och när ett automatiskt steg finns) */
  indexReference: string | null
  /** Textraden på fakturan */
  invoiceText: string | null
  /** Steget som redan finns på avtalsdagen (already_done, manual_done) */
  existingStep: IndexStepLike | null
  /** Förklaring på svenska till läget */
  reason: string
}

function seriesRows(rows: ReadonlyArray<IndexValueRow>, series: IndexSeriesKey): IndexValueRow[] {
  return rows.filter((r) => r.series === series)
}

function rowFor(rows: ReadonlyArray<IndexValueRow>, period: string): IndexValueRow | undefined {
  return rows.find((r) => r.period.slice(0, 10) === period)
}

/** index_reference: "AKI arbetare, näringsgren N, juli 2025 till juli 2026: 157,1 till 162,8" */
export function buildIndexReference(args: {
  series: IndexSeriesKey
  fromMonth: string
  toMonth: string
  fromValue: number
  toValue: number
  indexPercent: number
  limitApplied: IndexLimit | null
  limitPercent: number | null
}): string {
  const base = `${INDEX_SERIES_SHORT[args.series]}, ${monthText(args.fromMonth)} till ${monthText(args.toMonth)}: ${formatIndexValue(
    args.fromValue
  )} till ${formatIndexValue(args.toValue)}`
  if (!args.limitApplied || args.limitPercent == null) return base
  const word = args.limitApplied === 'cap' ? 'högst' : 'lägst'
  return `${base} (${formatIndexPercent(args.indexPercent)} %), ${word} ${formatIndexPercent(args.limitPercent)} % enligt avtalet`
}

/** Fakturatexten för ett automatiskt AKI-steg. */
export function autoIndexInvoiceText(args: {
  percent: number
  fromMonth: string
  toMonth: string
  limitApplied: IndexLimit | null
  limitPercent: number | null
}): string {
  const base = `Indexuppräkning ${formatIndexPercent(args.percent)} % enligt Arbetskostnadsindex (AKI), ${monthText(args.fromMonth)} till ${monthText(
    args.toMonth
  )}`
  if (!args.limitApplied || args.limitPercent == null) return base
  return `${base}, ${args.limitApplied === 'cap' ? 'högst' : 'lägst'} ${formatIndexPercent(args.limitPercent)} % enligt avtalet`
}

/** Fakturatexten för en manuell prisjustering: "Prisjustering 4,5 % från 2026-12-01" */
export function manualIndexInvoiceText(percent: number, day: string): string {
  return `Prisjustering ${formatIndexPercent(percent)} % från ${day}`
}

/** Fakturatexten för en korrigering: "Prisjustering 12,3 % från 2026-12-01, enligt överenskommelse" */
export function adjustmentInvoiceText(percent: number, day: string): string {
  return `Prisjustering ${formatIndexPercent(percent)} % från ${day}, enligt överenskommelse`
}

/**
 * Årets justering på avtalsdagen. Räknar bara, skriver ingenting. Läget
 * 'apply' betyder att ett automatiskt steg ska läggas in (se autoIndexStepRow).
 */
export function computeIndexation(input: IndexationInput): IndexationResult {
  const { settings, steps, contractDay } = input
  const series = effectiveIndexSeries(settings)
  const { from, to } = comparisonMonths(contractDay)
  const sRows = seriesRows(input.indexRows, series)
  const fromRow = rowFor(sRows, from)
  const toRow = rowFor(sRows, to)
  const fromValue = indexValue(fromRow)
  const toValue = indexValue(toRow)
  const priceBefore = premiumBeforeDay(steps, contractDay, input.fallbackAnnual)
  const base: IndexationResult = {
    state: 'not_set',
    contractDay,
    mode: settings.index_mode,
    series,
    percent: null,
    indexPercent: null,
    priceBefore: priceBefore > 0 ? priceBefore : null,
    priceAfter: null,
    fromMonth: from,
    toMonth: to,
    fromValue,
    toValue,
    fromPreliminary: !!fromRow && fromRow.value_definitive == null && fromRow.value_preliminary != null,
    toPreliminary: !!toRow && toRow.value_definitive == null && toRow.value_preliminary != null,
    limitApplied: null,
    limitPercent: null,
    indexReference: null,
    invoiceText: null,
    existingStep: null,
    reason: '',
  }

  // Regel 7 (skärpt 2026-12-01): en justering på avtalsdagen, eller en
  // indexering under avtalsåret fram till och med avtalsdagen, gäller. Annars
  // kan ett avtal som slås om till AKI få dubbel höjning.
  const existing = blockingIndexStep(steps, contractDay)
  if (existing) {
    const existingDay = dayOf(existing)
    const onDay = existingDay === contractDay
    const after = Number(existing.annual_value)
    const prevForStep = previousStepValue(steps, existingDay)
    const pct = numOrNull(existing.percent) ?? changePercent(onDay ? base.priceBefore : prevForStep, after)
    const auto = existing.source === 'auto_index'
    const what = existing.event_type === 'adjustment'
      ? 'Priset är satt manuellt för avtalsdagen'
      : auto
        ? 'Indexeringen är inlagd'
        : 'Indexeringen är inlagd manuellt'
    return {
      ...base,
      state: settings.index_mode === 'manual' ? 'manual_done' : 'already_done',
      existingStep: existing,
      percent: pct,
      priceAfter: after,
      indexReference: existing.index_reference ?? null,
      invoiceText: onDay ? premiumStepInvoiceText(existing, previousStepValue(steps, contractDay)) : null,
      reason: onDay ? what : `${what} ${existingDay} och gäller avtalsåret`,
    }
  }

  if (settings.index_mode == null) return { ...base, state: 'not_set', reason: 'Prisjusteringen är inte bestämd för avtalet' }
  if (settings.index_mode === 'none') return { ...base, state: 'none', reason: 'Avtalet justeras inte' }
  if (settings.index_mode === 'manual') return { ...base, state: 'manual_missing', reason: 'Nytt pris saknas' }

  if (fromValue == null || toValue == null) {
    const missing = [fromValue == null ? monthText(from) : null, toValue == null ? monthText(to) : null].filter(Boolean).join(' och ')
    return { ...base, state: 'waiting_for_index', reason: `Väntar på AKI för ${missing}` }
  }
  const indexPercent = indexChangePercent(sRows, from, to)
  if (indexPercent == null) return { ...base, state: 'waiting_for_index', reason: 'Indexvärdet går inte att räkna på' }

  let percent = indexPercent
  let limitApplied: IndexLimit | null = null
  let limitPercent: number | null = null
  const cap = settings.index_cap_percent
  const floor = settings.index_floor_percent
  if (cap != null && percent > cap) {
    percent = cap
    limitApplied = 'cap'
    limitPercent = cap
  } else if (floor != null && percent < floor) {
    percent = floor
    limitApplied = 'floor'
    limitPercent = floor
  }

  const withIndex = { ...base, indexPercent, limitApplied, limitPercent }
  if (!(base.priceBefore && base.priceBefore > 0)) {
    return { ...withIndex, percent, state: 'no_increase', reason: 'Avtalet saknar premie' }
  }
  if (!(percent > 0)) {
    return { ...withIndex, percent, state: 'no_increase', reason: 'Ingen höjning, priset sänks aldrig automatiskt' }
  }
  const priceAfter = Math.round(base.priceBefore * (1 + percent / 100))
  if (!(priceAfter > base.priceBefore)) {
    return { ...withIndex, percent, priceAfter, state: 'no_increase', reason: 'Höjningen blir mindre än en krona' }
  }
  const indexReference = buildIndexReference({ series, fromMonth: from, toMonth: to, fromValue, toValue, indexPercent, limitApplied, limitPercent })
  return {
    ...withIndex,
    state: 'apply',
    percent,
    priceAfter,
    indexReference,
    invoiceText: autoIndexInvoiceText({ percent, fromMonth: from, toMonth: to, limitApplied, limitPercent }),
    reason: limitApplied ? `Gränsen ${limitApplied === 'cap' ? 'Högst' : 'Lägst'} slog till` : 'Följer AKI',
  }
}

/** Kolumnerna för ett automatiskt indexsteg (contract_premium_events). Bara i läget apply. */
export function autoIndexStepRow(
  contractId: string,
  result: IndexationResult,
  createdBy: string | null = 'system'
): {
  contract_id: string
  effective_from: string
  annual_value: number
  event_type: 'indexation'
  source: 'auto_index'
  percent: number
  index_reference: string
  note: string
  created_by: string | null
} | null {
  if (result.state !== 'apply' || result.priceAfter == null || result.percent == null || !result.indexReference || !result.invoiceText) return null
  return {
    contract_id: contractId,
    effective_from: result.contractDay,
    annual_value: result.priceAfter,
    event_type: 'indexation',
    source: 'auto_index',
    percent: result.percent,
    index_reference: result.indexReference,
    // Texten på fakturan (contractInvoiceRows läser note för automatiska steg)
    note: result.invoiceText,
    created_by: createdBy,
  }
}

/**
 * Trappan med det tänkta steget, för förhandsvisningen (Planera fakturor
 * räknar på steget utan att skriva det). Oförändrad trappa utom i läget apply.
 */
export function withVirtualIndexStep<T extends IndexStepLike>(steps: ReadonlyArray<T>, result: IndexationResult): Array<T | IndexStepLike> {
  const row = autoIndexStepRow('virtual', result)
  if (!row) return [...steps]
  return [
    ...steps,
    {
      effective_from: row.effective_from,
      annual_value: row.annual_value,
      event_type: row.event_type,
      source: row.source,
      percent: row.percent,
      index_reference: row.index_reference,
      note: row.note,
    },
  ]
}

/** Läget som text i listor (indexsidan, kartan). */
export const INDEXATION_STATE_LABEL: Record<IndexationState, string> = {
  not_set: 'Ej bestämt',
  none: 'Justeras inte',
  manual_missing: 'Nytt pris saknas',
  manual_done: 'Nytt pris satt',
  waiting_for_index: 'Väntar på index',
  no_increase: 'Ingen höjning',
  already_done: 'Inlagd',
  apply: 'Räknas',
}

// ---------------------------------------------------------------------------
// Textraden på fakturan

/**
 * Texten som står under premieraden på första fakturan efter steget, eller
 * null. Automatiskt AKI-steg: stegets note. Manuell indexering skapad från och med INDEX_NOTE_SINCE: "Prisjustering
 * p % från datum". Prisändring via fakturan (source invoice_price) med tidigare
 * pris: "Prisjustering p % från datum, enligt överenskommelse". Korrigera pris i
 * avtalskartan (source price_correction) ger aldrig text: den rättar vårt
 * register, ofta ett felaktigt importerat pris, och är ingen prishöjning som
 * kunden ska läsa om på fakturan.
 */
export function premiumStepInvoiceText(step: IndexStepLike, previousAnnual: number | null): string | null {
  const day = dayOf(step)
  const value = Number(step.annual_value)
  if (step.event_type === 'indexation') {
    if (step.source === 'auto_index' && step.note && step.note.trim()) return step.note.trim()
    if (step.source === 'auto_index') return null
    const created = step.created_at ? String(step.created_at).slice(0, 10) : null
    if (!created || created < INDEX_NOTE_SINCE) return null
    const pct = numOrNull(step.percent) ?? changePercent(previousAnnual, value)
    if (pct == null || pct === 0) return null
    return manualIndexInvoiceText(pct, day)
  }
  if (step.event_type === 'adjustment' && step.source === 'invoice_price') {
    if (previousAnnual == null || !(previousAnnual > 0)) return null
    const pct = numOrNull(step.percent) ?? changePercent(previousAnnual, value)
    if (pct == null || pct === 0) return null
    return adjustmentInvoiceText(pct, day)
  }
  return null
}

/** Textraderna för trappans prisjusteringar, en per dag (korrigering före indexering). */
export function premiumStepNotes(steps: ReadonlyArray<IndexStepLike>): Array<{ effective_from: string; text: string; event_type: string }> {
  const byDay = new Map<string, IndexStepLike>()
  for (const s of steps) {
    if (s.event_type !== 'indexation' && s.event_type !== 'adjustment') continue
    const prev = byDay.get(dayOf(s))
    if (!prev || (prev.event_type !== 'adjustment' && s.event_type === 'adjustment')) byDay.set(dayOf(s), s)
  }
  const out: Array<{ effective_from: string; text: string; event_type: string }> = []
  for (const [day, s] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const text = premiumStepInvoiceText(s, previousStepValue(steps, day))
    if (text) out.push({ effective_from: day, text: text.slice(0, 200), event_type: String(s.event_type) })
  }
  return out
}

/**
 * Periodens längd i hela månader, räknad med månadsaritmetiken i
 * contractPeriods (klampning vid månadsslut, skottår). Dagen efter periodslut
 * jämförs med periodstart plus n månader; en period som inte är hela månader
 * avrundas nedåt, dock minst en månad.
 */
export function periodLengthMonths(periodStart: string, periodEnd: string): number {
  const next = addDaysIso(periodEnd, 1)
  const [y1, m1] = periodStart.split('-').map(Number)
  const [y2, m2] = next.split('-').map(Number)
  let months = (y2 - y1) * 12 + (m2 - m1)
  while (months > 1 && addMonthsClampedIso(periodStart, months) > next) months -= 1
  return Math.max(1, months)
}

/**
 * Hör textraden till perioden? Steget hör till första perioden som börjar på
 * eller efter steget: föregående periodstart < stegdag ≤ periodstart.
 * Föregående periodstart är periodstart minus periodens antal månader
 * (periodLengthMonths), eller previousPeriodStart när anroparen vet den
 * (exakt avtalsdag med dag efter 28, där klampningen annars ger fel dag).
 * Snäppregeln: indexsteg högst 31 dagar in i en halvårs- eller årsperiod hör
 * till perioden (exakt avtalsdag, som planeraren gör med indexsteg).
 */
export function priceNoteBelongsToPeriod(
  stepDay: string,
  period: { periodStart: string; periodEnd: string },
  opts: { snaps?: boolean; previousPeriodStart?: string | null } = {}
): boolean {
  const ps = period.periodStart
  const prevStart = opts.previousPeriodStart ?? addMonthsClampedIso(ps, -periodLengthMonths(ps, period.periodEnd))
  if (stepDay <= ps) return stepDay > prevStart
  if (opts.snaps && stepDay <= period.periodEnd) {
    const day = 86_400_000
    const toMs = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number)
      return new Date(y, m - 1, d).getTime()
    }
    const len = Math.round((toMs(period.periodEnd) - toMs(ps)) / day) + 1
    return len >= 180 && Math.round((toMs(stepDay) - toMs(ps)) / day) <= 31
  }
  return false
}

/**
 * Föregående periodstart vid exakt avtalsdag: perioderna räknas alltid från
 * startdagen (addMonthsClamped(start, k × steg)), så föregående start är
 * period k − 1. null om periodstart inte är en av avtalets periodstarter.
 */
export function exactPreviousPeriodStart(contractStart: string, periodStart: string, periodEnd: string): string | null {
  const step = periodLengthMonths(periodStart, periodEnd)
  const [sy, sm] = contractStart.split('-').map(Number)
  const [py, pm] = periodStart.split('-').map(Number)
  const k = Math.round(((py - sy) * 12 + (pm - sm)) / step)
  for (const kk of [k - 1, k, k + 1]) {
    if (kk < 1) continue
    if (addMonthsClampedIso(contractStart, kk * step) === periodStart) return addMonthsClampedIso(contractStart, (kk - 1) * step)
  }
  return null
}

// ---------------------------------------------------------------------------
// Korrigera pris (avtalskartan)

export interface CorrectionPreview {
  oldAnnual: number | null
  newAnnual: number
  effectiveFrom: string
  /** Ändring mot priset som gällde före, en decimal */
  percent: number | null
  /** Bekräftelsetexten i dialogen */
  confirmText: string
}

/**
 * Förhandsbeskedet för "Korrigera pris": "Årspremien ändras från 25 377 kr till
 * 26 400 kr från 2026-12-01. Nästa indexering räknas på 26 400 kr. Utkast som
 * inte har gått till Fortnox räknas om."
 */
export function correctionPreview(args: {
  steps: ReadonlyArray<IndexStepLike>
  fallbackAnnual?: number | null
  newAnnual: number
  effectiveFrom: string
}): CorrectionPreview {
  const newAnnual = Math.round(args.newAnnual)
  const old = annualValueInForce({ annual_value: args.fallbackAnnual ?? 0 }, asPremiumSteps(args.steps), args.effectiveFrom)
  const oldAnnual = old > 0 ? old : null
  const from = oldAnnual != null ? `från ${formatKr(oldAnnual)} ` : ''
  const confirmText =
    `Årspremien ändras ${from}till ${formatKr(newAnnual)} från ${args.effectiveFrom}. ` +
    `Nästa indexering räknas på ${formatKr(newAnnual)}. Utkast som inte har gått till Fortnox räknas om.`
  return { oldAnnual, newAnnual, effectiveFrom: args.effectiveFrom, percent: changePercent(oldAnnual, newAnnual), confirmText }
}

// ---------------------------------------------------------------------------
// Prisändring på en avtalsfaktura

/** Antal hela månader i perioden (1, 3, 6, 12 ...), null om perioden inte är hela månader. */
export function wholeMonthsInPeriod(periodStart: string, periodEnd: string): number | null {
  const next = addDaysIso(periodEnd, 1)
  const [y1, m1, d1] = periodStart.split('-').map(Number)
  const [y2, m2, d2] = next.split('-').map(Number)
  const months = (y2 - y1) * 12 + (m2 - m1)
  if (months <= 0) return null
  return addMonthsClampedIso(periodStart, months) === next && (d1 === d2 || d1 > 28) ? months : null
}

/**
 * Fakturans premiebelopp (exkl. moms, alla premierader för avtalet) till
 * årspremie. Hel period (månad, kvartal, halvår, år): belopp × antal perioder
 * per år. Annars i proportion mot årspremien som gällde.
 */
export function annualFromInvoicePremium(args: {
  newPremiumTotal: number
  oldPremiumTotal: number
  oldAnnual: number
  periodStart: string
  periodEnd: string
}): number {
  const months = wholeMonthsInPeriod(args.periodStart, args.periodEnd)
  if (months && 12 % months === 0) return Math.round(args.newPremiumTotal * (12 / months))
  if (args.oldPremiumTotal > 0 && args.oldAnnual > 0) return Math.round((args.oldAnnual * args.newPremiumTotal) / args.oldPremiumTotal)
  return Math.round(args.newPremiumTotal * periodDivisor('annual'))
}

export interface InvoicePriceChangePreview {
  /** Årspremien som gäller från periodstart i dag */
  oldAnnual: number | null
  newAnnual: number
  effectiveFrom: string
  /** Priset förra avtalsåret (dagen före avtalsdagen) */
  previousYearAnnual: number | null
  /** Höjningen mot förra avtalsåret, en decimal */
  increasePercent: number | null
  capPercent: number | null
  overCap: boolean
  /** "Höjningen mot förra avtalsåret blir 12,3 %." (null utan tidigare pris) */
  increaseText: string | null
  /** Varningen när taket är satt och överskrids, annars null */
  warning: string | null
  /** Ersätter ett automatiskt indexsteg samma dag */
  replacesAutoIndex: boolean
  /** Texten som kommer att stå på fakturan */
  invoiceText: string | null
}

/**
 * Förhandsbeskedet när priset ändras på en avtalsfaktura. contractDay är
 * avtalsåret som fakturan hör till (förra avtalsåret räknas dagen före);
 * utan den används periodstart.
 */
export function invoicePriceChangePreview(args: {
  steps: ReadonlyArray<IndexStepLike>
  fallbackAnnual?: number | null
  periodStart: string
  periodEnd: string
  oldPremiumTotal: number
  newPremiumTotal: number
  settings: Pick<ContractIndexSettings, 'index_cap_percent'>
  contractDay?: string | null
}): InvoicePriceChangePreview {
  const ps = args.periodStart
  const oldA = annualValueInForce({ annual_value: args.fallbackAnnual ?? 0 }, asPremiumSteps(args.steps), ps)
  const oldAnnual = oldA > 0 ? oldA : null
  const newAnnual = annualFromInvoicePremium({
    newPremiumTotal: args.newPremiumTotal,
    oldPremiumTotal: args.oldPremiumTotal,
    oldAnnual: oldAnnual ?? 0,
    periodStart: ps,
    periodEnd: args.periodEnd,
  })
  const yearDay = args.contractDay ?? ps
  const prevSteps = args.steps.filter((s) => dayOf(s) < yearDay)
  const prevYear = prevSteps.length > 0 ? premiumBeforeDay(prevSteps, yearDay, null) : null
  const previousYearAnnual = prevYear != null && prevYear > 0 ? prevYear : null
  const increasePercent = changePercent(previousYearAnnual, newAnnual)
  const cap = args.settings.index_cap_percent ?? null
  const overCap = cap != null && increasePercent != null && increasePercent > cap
  const increaseText = increasePercent != null ? `Höjningen mot förra avtalsåret blir ${formatIndexPercent(increasePercent)} %.` : null
  const warning = overCap ? `${increaseText} Avtalets tak är ${formatIndexPercent(cap as number)} % per år.` : null
  const sameDay = args.steps.find((s) => dayOf(s) === ps && s.event_type === 'indexation' && s.source === 'auto_index')
  const pctVsBefore = changePercent(previousStepValue(args.steps, ps), newAnnual)
  return {
    oldAnnual,
    newAnnual,
    effectiveFrom: ps,
    previousYearAnnual,
    increasePercent,
    capPercent: cap,
    overCap,
    increaseText,
    warning,
    replacesAutoIndex: !!sameDay,
    invoiceText: pctVsBefore != null && pctVsBefore !== 0 ? adjustmentInvoiceText(pctVsBefore, ps) : null,
  }
}

// ---------------------------------------------------------------------------
// Varningar vid manuell indexjustering ("+ indexjustering", "indexera alla")

export function manualIndexWarnings(
  percent: number,
  settings: Pick<ContractIndexSettings, 'index_floor_percent' | 'index_cap_percent'>
): string[] {
  const out: string[] = []
  if (!Number.isFinite(percent)) return out
  const cap = settings.index_cap_percent
  const floor = settings.index_floor_percent
  if (cap != null && percent > cap) {
    out.push(`${formatIndexPercent(percent)} % är mer än avtalets högsta justering, ${formatIndexPercent(cap)} % per år.`)
  }
  if (floor != null && percent < floor) {
    out.push(`${formatIndexPercent(percent)} % är mindre än avtalets lägsta justering, ${formatIndexPercent(floor)} % per år.`)
  }
  return out
}

// ---------------------------------------------------------------------------
// Översikten (indexsidan)

/** Förändring på tolv månader för senaste månaden i serien. */
export function latestTwelveMonthChange(
  rows: ReadonlyArray<IndexValueRow>,
  series: IndexSeriesKey
): { period: string; value: number; preliminary: boolean; percent: number | null } | null {
  const s = seriesRows(rows, series)
    .filter((r) => indexValue(r) != null)
    .sort((a, b) => a.period.localeCompare(b.period))
  const last = s[s.length - 1]
  if (!last) return null
  const period = last.period.slice(0, 10)
  const prev = `${Number(period.slice(0, 4)) - 1}${period.slice(4)}`
  return {
    period,
    value: indexValue(last) as number,
    preliminary: last.value_definitive == null,
    percent: indexChangePercent(s, prev, period),
  }
}

export interface PremiumYearRow {
  year: number
  /** Avtal med steg det året */
  contracts: number
  /** Avtal som har ett tidigare pris och räknas in i höjningen */
  contractsWithPrevious: number
  /** Summan av höjningarna (steget minus föregående steg) */
  increase: number
  /** Snitt av procenten, en decimal (bara avtal med tidigare pris) */
  averagePercent: number | null
  /** Summan av premierna efter årets sista steg */
  premiumAfter: number
}

/**
 * Summor per år ur premietrappan. Räknar steg av typerna i eventTypes (förval
 * indexering). Höjning = steget minus föregående steg i trappan; avtal utan
 * tidigare pris räknas i antal och premiesumma men inte i höjningen.
 */
export function premiumYearSummary(
  contracts: ReadonlyArray<{ id: string; steps: ReadonlyArray<IndexStepLike> }>,
  opts: { eventTypes?: string[] } = {}
): PremiumYearRow[] {
  const types = new Set(opts.eventTypes ?? ['indexation'])
  const byYear = new Map<number, { ids: Set<string>; withPrev: Set<string>; increase: number; percents: number[]; after: Map<string, number> }>()
  for (const c of contracts) {
    const sorted = [...c.steps].sort((a, b) => dayOf(a).localeCompare(dayOf(b)))
    for (const s of sorted) {
      if (!types.has(String(s.event_type))) continue
      const year = Number(dayOf(s).slice(0, 4))
      const slot = byYear.get(year) ?? { ids: new Set<string>(), withPrev: new Set<string>(), increase: 0, percents: [] as number[], after: new Map<string, number>() }
      const value = Number(s.annual_value)
      const prev = previousStepValue(sorted, dayOf(s))
      slot.ids.add(c.id)
      slot.after.set(c.id, value)
      if (prev != null) {
        slot.withPrev.add(c.id)
        slot.increase += value - prev
        const pct = changePercent(prev, value)
        if (pct != null) slot.percents.push(pct)
      }
      byYear.set(year, slot)
    }
  }
  return [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, s]) => ({
      year,
      contracts: s.ids.size,
      contractsWithPrevious: s.withPrev.size,
      increase: Math.round(s.increase),
      averagePercent: s.percents.length ? Math.round((s.percents.reduce((x, y) => x + y, 0) / s.percents.length) * 10) / 10 : null,
      premiumAfter: Math.round([...s.after.values()].reduce((x, y) => x + y, 0)),
    }))
}

export type PayerGroup = 'annual' | 'monthly' | 'other'

export const PAYER_GROUP_LABEL: Record<PayerGroup, string> = {
  annual: 'Per år',
  monthly: 'Per månad',
  other: 'Övriga',
}

export interface PremiumTodayRow {
  group: PayerGroup
  label: string
  contracts: number
  premium: number
  /** Räkneexemplet: premien × procent */
  increase: number | null
  /** Andel av premiesumman, hela procent */
  share: number
}

/**
 * Premiesumman i dag uppdelad på betalar per år, per månad och övriga, med
 * räkneexemplet för en procentsats. Avtal utan premie räknas inte.
 */
export function premiumTodaySummary(
  contracts: ReadonlyArray<{ annual: number; billing_frequency: string | null }>,
  percent?: number | null
): { total: number; contracts: number; increase: number | null; rows: PremiumTodayRow[] } {
  const groups: Record<PayerGroup, { n: number; sum: number }> = { annual: { n: 0, sum: 0 }, monthly: { n: 0, sum: 0 }, other: { n: 0, sum: 0 } }
  for (const c of contracts) {
    if (!(c.annual > 0)) continue
    const g: PayerGroup = c.billing_frequency === 'annual' ? 'annual' : c.billing_frequency === 'monthly' ? 'monthly' : 'other'
    groups[g].n += 1
    groups[g].sum += c.annual
  }
  const total = groups.annual.sum + groups.monthly.sum + groups.other.sum
  const inc = (sum: number) => (percent == null ? null : Math.round((sum * percent) / 100))
  const rows = (['annual', 'monthly', 'other'] as PayerGroup[]).map((g) => ({
    group: g,
    label: PAYER_GROUP_LABEL[g],
    contracts: groups[g].n,
    premium: Math.round(groups[g].sum),
    increase: inc(groups[g].sum),
    share: total > 0 ? Math.round((groups[g].sum / total) * 100) : 0,
  }))
  return {
    total: Math.round(total),
    contracts: groups.annual.n + groups.monthly.n + groups.other.n,
    increase: inc(total),
    rows,
  }
}

/** Räknaren "Följer AKI N · Manuellt N · Justeras inte N · Ej bestämt N" */
export function countIndexModes(modes: ReadonlyArray<IndexMode | null | undefined>): Record<IndexModeKey, number> {
  const out: Record<IndexModeKey, number> = { aki: 0, manual: 0, none: 0, not_set: 0 }
  for (const m of modes) out[indexModeKey(m ?? null)] += 1
  return out
}

export function indexModeCounterText(counts: Record<IndexModeKey, number>): string {
  return (['aki', 'manual', 'none', 'not_set'] as IndexModeKey[]).map((k) => `${INDEX_MODE_LABEL[k]} ${counts[k]}`).join(' · ')
}

// ---------------------------------------------------------------------------
// Tilläggen följer indexet (2026-12-02)
//
// När ett automatiskt indexsteg läggs in räknar databasfunktionen
// apply_auto_index_step upp avtalets tilläggsrader (§ 6, per år och per månad)
// och tilläggsstationernas årspris med samma procent, i samma transaktion och
// exakt en gång per steg. Funktionerna här gör samma sak i minnet
// (förhandsvisningen och torrkörningen) och tar fram priset före uppräkningen
// (planen före ändringen för utkast utan signatur).

/** Nytt à-pris: samma avrundning som indexContracts (hela ören). */
export function upliftedUnitPrice(old: number, percent: number): number {
  return Math.round(old * (1 + percent / 100) * 100) / 100
}

/** En § 6-rad som kan räknas upp (case_billing_items i källorna). */
export interface UpliftableItem {
  id: string
  unit_price: number | string
  quantity: number | string
  total_price: number | string
  billing_model: string | null
}

const isAddonModel = (m: string | null | undefined) => m === 'per_year' || m === 'per_month'

/**
 * Tilläggsraderna (§ 6, per år och per månad) med uppräknat à-pris i minnet,
 * samma regel som apply_auto_index_step: à-pris på hela ören, summa = à-pris ×
 * antal på hela ören. Övriga rader oförändrade.
 */
export function upliftAddonItems<T extends UpliftableItem>(items: ReadonlyArray<T>, percent: number): T[] {
  if (!(percent > 0)) return [...items]
  return items.map((it) => {
    const unit = Number(it.unit_price)
    if (!isAddonModel(it.billing_model) || !(unit > 0)) return it
    const next = upliftedUnitPrice(unit, percent)
    return { ...it, unit_price: next, total_price: Math.round(next * Number(it.quantity ?? 0) * 100) / 100 }
  })
}

/** En rad i contract_index_addon_uplifts. */
export interface AddonUpliftRow {
  effective_from: string
  target_kind: string
  target_id: string
  old_price: number | string | null
  new_price?: number | string | null
}

/**
 * Tilläggsraderna med à-priset före alla automatiska uppräkningar (äldsta
 * old_price per rad i loggen). Används för planen före ändringen.
 */
export function revertAddonItems<T extends UpliftableItem>(items: ReadonlyArray<T>, uplifts: ReadonlyArray<AddonUpliftRow>): T[] {
  const oldest = new Map<string, AddonUpliftRow>()
  for (const u of uplifts) {
    if (u.target_kind !== 'line' || u.old_price == null) continue
    const prev = oldest.get(u.target_id)
    if (!prev || String(u.effective_from) < String(prev.effective_from)) oldest.set(u.target_id, u)
  }
  if (oldest.size === 0) return [...items]
  return items.map((it) => {
    const u = oldest.get(it.id)
    if (!u) return it
    const old = Number(u.old_price)
    return { ...it, unit_price: old, total_price: Math.round(old * Number(it.quantity ?? 0) * 100) / 100 }
  })
}

/** Avtalsdagarna där tilläggen räknats upp (för textraden på tilläggsfakturan). */
export function addonUpliftDays(uplifts: ReadonlyArray<AddonUpliftRow>): string[] {
  return [...new Set(uplifts.map((u) => String(u.effective_from).slice(0, 10)))].sort()
}

// ---------------------------------------------------------------------------
// Väntar på index (2026-12-02)

export interface WaitingForIndexResult {
  waiting: boolean
  /** Avtalsdagen som gäller för fakturans period (senaste avtalsdagen på eller före periodstart) */
  contractDay: string | null
  /** Fakturans period börjar på avtalsdagen (årsfakturan, första månadsfakturan) */
  startsOnContractDay: boolean
  result: IndexationResult | null
}

/**
 * Väntar utkastet på index? Avtalet följer AKI, perioden hör till ett
 * avtalsår vars avtalsdag saknar steg, och computeIndexation säger
 * waiting_for_index. Gäller fakturan som börjar på avtalsdagen och, för
 * månadsbetalare, månaderna efter i samma avtalsår (de får också det gamla
 * priset tills steget finns). När värdet kommer läggs steget in och
 * rutinen "utkasten i fas" räknar om utkastet.
 */
export function waitingForIndex(args: {
  settings: Pick<ContractIndexSettings, 'index_mode' | 'index_series' | 'index_floor_percent' | 'index_cap_percent'> & Partial<ContractIndexSettings>
  contract: IndexPeriodContract
  steps: ReadonlyArray<IndexStepLike>
  periodStart: string
  indexRows: ReadonlyArray<IndexValueRow>
  fallbackAnnual?: number | null
}): WaitingForIndexResult {
  const none: WaitingForIndexResult = { waiting: false, contractDay: null, startsOnContractDay: false, result: null }
  if (args.settings.index_mode !== 'aki') return none
  const day = previousContractDay(args.contract, args.periodStart.slice(0, 10))
  if (!day) return none
  const result = computeIndexation({
    settings: { ...EMPTY_INDEX_SETTINGS, ...args.settings },
    steps: args.steps,
    contractDay: day,
    indexRows: args.indexRows,
    fallbackAnnual: args.fallbackAnnual ?? null,
  })
  return { waiting: result.state === 'waiting_for_index', contractDay: day, startsOnContractDay: day === args.periodStart.slice(0, 10), result }
}

/**
 * Loggrader för ett automatiskt steg som bara finns i minnet (förhandsvisning,
 * torrkörning): samma uppräkning som apply_auto_index_step skulle ge, så att
 * perioder före avtalsdagen prissätts med det gamla priset.
 */
export function virtualUpliftRows<T extends UpliftableItem>(items: ReadonlyArray<T>, percent: number, day: string): AddonUpliftRow[] {
  if (!(percent > 0)) return []
  return items
    .filter((it) => (it.billing_model === 'per_year' || it.billing_model === 'per_month') && Number(it.unit_price) > 0)
    .map((it) => ({
      effective_from: day,
      target_kind: 'line',
      target_id: it.id,
      old_price: Number(it.unit_price),
      new_price: upliftedUnitPrice(Number(it.unit_price), percent),
    }))
}
