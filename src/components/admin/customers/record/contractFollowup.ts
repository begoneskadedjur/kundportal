// src/components/admin/customers/record/contractFollowup.ts
// Uppföljningen för ett avtal (§ 3): täckta kundrader, besök, ärenden och
// takten per enhet i avtalsåret. Utbruten ur gamla avtalskartan
// (ContractMapSection) så att kundkortets inställningspanel räknar likadant.
// Ren modul, inga anrop.

import {
  VISITS_PER_YEAR_BY_FREQUENCY,
  type RecordCase,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
  type RecordInspectionSession,
  type RecordSchedule,
} from '../../../../hooks/useCustomerRecord'
import { isCompletedStatus, type ClickUpStatus } from '../../../../types/database'

/** § 3 per enhet: driftläge, takt och utfall i avtalsåret */
export interface UnitFollowup {
  unitId: string
  /** contract_sites-raden (null när enheten är avtalets egen kundrad eller täcks via covers_all_sites) */
  scopeRowId: string | null
  serviceMode: 'inspection' | 'on_demand'
  frequency: string | null
  visitsPerYear: number | null
  /** Takten kommer från avtalets förval, inte enhetens egen rad */
  inherited: boolean
  /** Förväntat antal utförda besök hittills i avtalsåret (pro rata) */
  expectedSoFar: number | null
  doneThisYear: number
  /** Nästa bokade besök, annars schemats startdag när ett aktivt schema finns */
  nextVisitAt: string | null
  /** Enheten har ett aktivt återkommande schema (även om inga besök genererats ännu) */
  hasSchedule: boolean
  /** Senast när nästa besök i avtalsåret borde vara gjort (pro rata ur takten) */
  nextDueBy: string | null
  casesThisYear: number
}

export interface ContractFollowup {
  /** Avtalsåret utfallet räknas i, "2026/27" */
  contractYear: string
  nextVisit: RecordInspectionSession | null
  visitsDone: number
  visitsBooked: number
  casesDone: number
  casesOpen: number
  casesTotal: number
  /** Kundraderna avtalet gäller: ägaren plus omfattningen */
  covered: string[]
  caseIds: string[]
  units: UnitFollowup[]
}

export interface FollowupInput {
  /** Aktiva och framtida omfattningsrader per avtal */
  activeScopeByContract: Map<string, RecordContractSite[]>
  cases: RecordCase[]
  inspections: RecordInspectionSession[]
  /** Platserna avtalen kan omfatta: enheterna, eller kunden själv utan enheter */
  locations: RecordCustomer[]
  locationIds: Set<string>
  schedules: RecordSchedule[] | null | undefined
  /** ÅÅÅÅ-MM-DD */
  today: string
}

/** Platserna avtalen kan omfatta: enheterna, eller kunden själv när enheter saknas */
export function contractLocations(root: RecordCustomer, units: RecordCustomer[]): RecordCustomer[] {
  return units.length === 0 ? [root] : units
}

/** Aktiva och framtida omfattningsrader per avtal (rader med active_to före i dag räknas inte) */
export function activeScopeByContractOf(contractSites: RecordContractSite[], today: string): Map<string, RecordContractSite[]> {
  const out = new Map<string, RecordContractSite[]>()
  for (const cs of contractSites) {
    if (cs.active_to && cs.active_to < today) continue
    const list = out.get(cs.contract_id) ?? []
    list.push(cs)
    out.set(cs.contract_id, list)
  }
  return out
}

export function buildContractFollowup(contract: RecordContract, input: FollowupInput): ContractFollowup {
  const { activeScopeByContract, cases, inspections, locations, locationIds, schedules, today: key } = input
  // Täckta kundrader: avtalets egen rad + omfattningen (eller alla enheter
  // när avtalet täcker hela verksamheten)
  const covered = (
    contract.covers_all_sites
      ? [contract.customer_id as string, ...locations.map((l) => l.id)]
      : [contract.customer_id as string, ...(activeScopeByContract.get(contract.id) ?? []).map((cs) => cs.customer_id)]
  )
    .filter(Boolean)
    .filter((id, i, arr) => arr.indexOf(id) === i)
  const coveredSet = new Set(covered)

  // Kontrollbesök: exakt avtalskoppling när sessionen har contract_id,
  // annars fallback på kundrad (äldre sessioner som inte kunnat kopplas).
  const visits = inspections.filter((s) => (s.contract_id ? s.contract_id === contract.id : coveredSet.has(s.customer_id)))
  const visitsDone = visits.filter((s) => s.completed_at).length
  const booked = visits.filter((s) => !s.completed_at && s.scheduled_at)
  const nextVisit =
    booked
      .filter((s) => (s.scheduled_at as string).slice(0, 10) >= key)
      .sort((a, b) => (a.scheduled_at as string).localeCompare(b.scheduled_at as string))[0] ?? null

  const list = cases.filter((c) => c.contract_id === contract.id || (c.customer_id && coveredSet.has(c.customer_id)))
  const casesDone = list.filter((c) => c.completed_date || isCompletedStatus(c.status as ClickUpStatus)).length

  // § 3 per enhet: driftläge, takt, utfall i avtalsåret och nästa besök.
  // Avtalsåret räknas från senaste årsdagen av avtalsstarten (annars 1 jan).
  const start = contract.contract_start_date ?? contract.start_date ?? null
  let yearStart = `${key.slice(0, 4)}-01-01`
  if (start) {
    const anniversary = `${key.slice(0, 4)}${start.slice(4)}`
    yearStart = anniversary <= key ? anniversary : `${Number(key.slice(0, 4)) - 1}${start.slice(4)}`
  }
  const daysIntoYear = Math.max(
    1,
    Math.round((new Date(`${key}T12:00:00`).getTime() - new Date(`${yearStart}T12:00:00`).getTime()) / 86400000)
  )
  const scopeRows = activeScopeByContract.get(contract.id) ?? []
  const unitIdsForRows = contract.covers_all_sites
    ? locations.map((l) => l.id)
    : [
        ...(locationIds.has(contract.customer_id ?? '') ? [contract.customer_id as string] : []),
        ...scopeRows.map((cs) => cs.customer_id),
      ].filter((id, i, arr) => arr.indexOf(id) === i)
  const units: UnitFollowup[] = unitIdsForRows.map((unitId) => {
    const scope = scopeRows.find((cs) => cs.customer_id === unitId) ?? null
    const serviceMode: 'inspection' | 'on_demand' = scope?.service_mode === 'on_demand' ? 'on_demand' : 'inspection'
    // Takt: enhet → del → avtal (samma ordning som contract_unit_effective)
    const frequency = scope?.visit_frequency ?? scope?.part?.visit_frequency ?? contract.visit_frequency ?? null
    const plan =
      scope?.visits_per_year ??
      scope?.part?.visits_per_year ??
      contract.visits_per_year ??
      (frequency ? (VISITS_PER_YEAR_BY_FREQUENCY[frequency] ?? null) : null)
    const unitVisits = visits.filter((s) => s.customer_id === unitId)
    const doneThisYear = unitVisits.filter((s) => s.completed_at && (s.completed_at as string).slice(0, 10) >= yearStart).length
    const nextUnit =
      unitVisits
        .filter((s) => !s.completed_at && s.scheduled_at && (s.scheduled_at as string).slice(0, 10) >= key)
        .sort((a, b) => (a.scheduled_at as string).localeCompare(b.scheduled_at as string))[0] ?? null
    // Ett aktivt schema utan genererade besök (start längre fram, eller
    // cron har inte hunnit) är inte "saknar schema": nästa besök är
    // schemats startdag tills en riktig session finns.
    const unitSchedule =
      (schedules ?? []).find(
        (s) => s.customer_id === unitId && s.status === 'active' && (!s.contract_id || s.contract_id === contract.id)
      ) ?? null
    const scheduleStart =
      unitSchedule?.schedule_start_date && unitSchedule.schedule_start_date >= key ? `${unitSchedule.schedule_start_date}T08:00:00` : null
    const unitCases = list.filter((c) => c.customer_id === unitId)
    // Nästa besök borde vara gjort senast: avtalsårets start + (gjorda + 1) andelar av året
    const nextDueBy =
      plan && doneThisYear < plan
        ? new Date(new Date(`${yearStart}T12:00:00`).getTime() + Math.round(((doneThisYear + 1) * 365) / plan) * 86400000).toISOString().slice(0, 10)
        : null
    return {
      unitId,
      scopeRowId: scope?.id ?? null,
      serviceMode,
      frequency,
      visitsPerYear: plan,
      inherited: !scope?.visit_frequency && !scope?.visits_per_year,
      expectedSoFar: plan ? Math.min(plan, Math.round((plan * daysIntoYear) / 365)) : null,
      doneThisYear,
      nextVisitAt: nextUnit?.scheduled_at ?? scheduleStart,
      hasSchedule: !!unitSchedule,
      nextDueBy,
      casesThisYear: unitCases.filter((c) => (c.completed_date ?? c.created_at).slice(0, 10) >= yearStart).length,
    }
  })

  return {
    contractYear: `${yearStart.slice(0, 4)}/${String(Number(yearStart.slice(0, 4)) + 1).slice(2)}`,
    nextVisit,
    visitsDone,
    visitsBooked: booked.length,
    casesDone,
    casesOpen: list.length - casesDone,
    casesTotal: list.length,
    covered,
    caseIds: list.map((c) => c.id),
    units,
  }
}

/** Lokalerna avtalet omfattar, i § 1:s ordning (samma regel som pappret) */
export function coveredLocationsOf(
  c: RecordContract,
  locations: RecordCustomer[],
  customerById: Map<string, RecordCustomer>,
  activeScopeByContract: Map<string, RecordContractSite[]>
): RecordCustomer[] {
  if (c.covers_all_sites) return locations
  const owner = customerById.get(c.customer_id ?? '')
  const sc = activeScopeByContract.get(c.id) ?? []
  return [
    ...(owner && locations.some((l) => l.id === owner.id) ? [owner] : []),
    ...sc.map((cs) => customerById.get(cs.customer_id)).filter((u): u is RecordCustomer => !!u && u.id !== owner?.id),
  ]
}
