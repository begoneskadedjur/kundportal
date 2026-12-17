// src/shared/addonAutoDecision.ts
// Alternativ B (Christian 2026-12-17): "Tilläggsstationer beslutas" per avtal.
// Rena regler som delas av kundkortet (visning och förval), api-lagret
// (api/_lib/addonAutoDecision.ts) och testerna. Själva beslutet görs i
// databasen (addon_auto_decide_case, migration 20261217_tillagg_beslutas_per_avtal.sql)
// med samma regler som här:
//
// Förval (contracts.addon_decision_mode är null):
//   - avtal utan premie (annual_value saknas eller 0, t.ex. Avropsavtal):
//     direkt som tillägg utöver avtalet när ärendet stängs
//   - avtal med premie: av kontoret, varje gång
// Ett uttryckligt val på avtalet gäller alltid.
//
// Automatiken hoppar över (stationerna står kvar för kontorets beslut) när:
// ärendet inte är stängt, avtalet saknas eller är oklart, avtalet beslutas av
// kontoret, pris saknas i prislistan eller något fel uppstår. Modellen per
// kontroll beslutas aldrig (den är ingen bricka). Allt eller inget per enhet
// och avtal.

export type AddonDecisionSetting = 'office' | 'direct'

export interface AddonDecisionContract {
  addon_decision_mode?: string | null
  annual_value?: number | string | null
}

/** Det val avtalet har uttryckligen, null = förval */
export function explicitAddonDecisionMode(c: AddonDecisionContract): AddonDecisionSetting | null {
  return c.addon_decision_mode === 'office' || c.addon_decision_mode === 'direct' ? c.addon_decision_mode : null
}

/** Har avtalet en premie (årsvärde större än 0)? */
export function contractHasPremium(c: AddonDecisionContract): boolean {
  const v = Number(c.annual_value ?? 0)
  return Number.isFinite(v) && v > 0
}

/** Förvalet när inget är valt: direkt utan premie, annars av kontoret */
export function defaultAddonDecisionMode(c: AddonDecisionContract): AddonDecisionSetting {
  return contractHasPremium(c) ? 'office' : 'direct'
}

/** Det som gäller för avtalet (samma regel som addon_decision_mode_effective i databasen) */
export function effectiveAddonDecisionMode(c: AddonDecisionContract): AddonDecisionSetting {
  return explicitAddonDecisionMode(c) ?? defaultAddonDecisionMode(c)
}

export const ADDON_DECISION_LABEL: Record<AddonDecisionSetting, string> = {
  office: 'Av kontoret, varje gång',
  direct: 'Direkt som tillägg utöver avtalet, när ärendet stängs',
}

// ---------------------------------------------------------------------------
// Resultatet från addon_auto_decide_case

export type AutoDecisionSkipReason = 'office' | 'price_missing' | 'contract_unclear' | 'no_contract' | 'error'

export const AUTO_SKIP_TEXT: Record<AutoDecisionSkipReason, string> = {
  office: 'avtalet beslutas av kontoret',
  price_missing: 'pris saknas i prislistan',
  contract_unclear: 'enheten ligger i flera avtal eller stationerna pekar på olika avtal',
  no_contract: 'enheten ligger inte i något levande avtal',
  error: 'beslutet kunde inte sparas',
}

export interface AutoDecisionGroup {
  unit_id: string
  unit_name: string
  contract_id?: string
  stations: number
  status: 'decided' | 'would_decide' | 'skipped'
  reason?: AutoDecisionSkipReason
  message?: string
  annual_kr?: number
}

export interface AutoDecisionResult {
  ok: boolean
  /** case_open, case_missing: inget prövades */
  reason?: string
  case_number?: string | null
  groups: AutoDecisionGroup[]
  decided_contract_ids: string[]
}

/** Tolkar svaret från RPC:n (okänd form ger ett tomt resultat) */
export function parseAutoDecisionResult(raw: unknown): AutoDecisionResult {
  const r = (raw ?? {}) as Partial<AutoDecisionResult>
  return {
    ok: r.ok === true,
    reason: typeof r.reason === 'string' ? r.reason : undefined,
    case_number: r.case_number ?? null,
    groups: Array.isArray(r.groups) ? (r.groups as AutoDecisionGroup[]) : [],
    decided_contract_ids: Array.isArray(r.decided_contract_ids) ? r.decided_contract_ids.filter((x): x is string => typeof x === 'string') : [],
  }
}

/** Kort svensk sammanfattning för loggar och svar */
export function describeAutoDecision(r: AutoDecisionResult): string {
  if (r.reason === 'case_open') return 'Ärendet är inte stängt, inget beslutat'
  if (r.reason === 'case_missing') return 'Ärendet finns inte'
  if (r.groups.length === 0) return 'Inga obeslutade tilläggsstationer på ärendet'
  return r.groups
    .map((g) => {
      if (g.status === 'decided') return `${g.unit_name}: ${g.stations} st beslutade automatiskt`
      if (g.status === 'would_decide') return `${g.unit_name}: ${g.stations} st skulle beslutas`
      return `${g.unit_name}: ${g.stations} st kvar för kontoret (${AUTO_SKIP_TEXT[g.reason ?? 'error'] ?? g.reason}${g.message ? `: ${g.message}` : ''})`
    })
    .join(' · ')
}

// ---------------------------------------------------------------------------
// Kommande tilläggsutkast efter ett beslut

/**
 * Planposterna som ska skrivas direkt efter ett beslut om tillägg utöver
 * avtalet: tilläggsfakturor (per år och per månad) som ska skapas eller
 * räknas om. Inga premiefakturor, inga glappfakturor (skapas för sig), och
 * aldrig radering. Samma poster som Planera fakturor skulle skriva för
 * tilläggen, så att en ny märkning (enhet med egen referenskod) får sitt
 * årsutkast direkt och befintliga utkast får de nya stationerna.
 */
export function addonDraftEntriesToApply<T extends { kind?: string | null; action: string }>(entries: ReadonlyArray<T>): T[] {
  return entries.filter(
    (e) => (e.kind === 'equipment' || e.kind === 'equipment_monthly') && (e.action === 'create' || e.action === 'update')
  )
}
