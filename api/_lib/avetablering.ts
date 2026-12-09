// api/_lib/avetablering.ts
// Serverns uppsägning med avetablering (docs/avetablering/PLAN.md).
//
// En väg för allt: uppsägning av ett avtal, av en hel organisation och av en
// enskild enhet, torrkörning (planTermination), skarp körning
// (applyTermination), ångra (undoTermination) och nattjobbets kontroll
// (syncOpenTerminations). Körs med service role (RLS gäller inte här, rollen
// kontrolleras i api/avetablering.ts), så att alla rader nås oavsett vem som
// sagt upp. Testskriptet scripts/regression/avetablering-demo-ab.live.mts
// anropar samma funktioner.
//
// Allt som ändras skrivs i journalen (contract_terminations.journal) med värdet
// före. Ångra återställer bara det journalen tog och bara om raden fortfarande
// har uppsägningens värde, så att senare ändringar aldrig skrivs över.
//
// Det här görs INTE här (webben gör det efter svaret): planerade fakturor tas
// bort (ContractInvoiceGenerator, klientkod) och premiesteget vid uppsägning av
// en enhet med premie per enhet (ContractIndexService.correctPrice, bara admin).

import type { SupabaseClient } from '@supabase/supabase-js'
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz'
import { terminationLastDay } from '../../src/shared/scheduleHorizon'
import { addDaysIso, annualValueInForce } from '../../src/shared/contractPlanner'
import { loadPremiumSteps } from '../../src/shared/contractIndexLoader'
import {
  DECOMMISSION_SERVICE_ID,
  DECOMMISSION_SERVICE_TYPE,
  addonControlDates,
  caseFate,
  findDecommissionSlot,
  firstWorkdayAfter,
  groupAddonsByPaidThrough,
  siteTerminability,
  type AddonStationInfo,
  type BusyInterval,
  type CaseFate,
  type WorkDay,
} from '../../src/shared/avetablering'
import type { CustomFrequencyConfig, RecurringDayPattern, RecurringFrequency } from '../../src/types/recurringSchedule'
import type { WorkSchedule } from '../../src/types/database'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = SupabaseClient<any, any, any>

export const TZ = 'Europe/Stockholm'

// ─── Typer ───

export type TerminationScope =
  | { kind: 'contract'; contractId: string }
  | { kind: 'organization'; customerIds: string[] }
  | { kind: 'site'; contractId: string; siteCustomerId: string }

export interface Actor {
  userId: string | null
  name: string | null
  /** Admin får ändra premien (uppsägning av enhet med premie per enhet) */
  isAdmin: boolean
}

export interface PlannedDecommission {
  unitCustomerId: string
  unitName: string
  contractId: string | null
  date: string
  startIso: string
  endIso: string
  technicianId: string | null
  technicianName: string | null
  conflictFree: boolean
  includesContractStations: boolean
  contractStationCount: number
  addonStations: { id: string; indoor: boolean }[]
  /** Tilläggens betalda datum när besöket bara gäller tillägg */
  addonsPaidThrough: string | null
  price: number
}

/**
 * Kontroll som schemat lägger ut för tilläggen efter avtalets sista dag, fram
 * till tilläggens avetablering (Christian 2026-12-09). Gäller bara tilläggen.
 */
export interface PlannedAddonControl {
  unitCustomerId: string
  unitName: string
  scheduleId: string
  contractId: string | null
  date: string
  startIso: string
  endIso: string
  technicianId: string | null
  technicianName: string | null
  serviceType: string
  addonStations: { id: string; indoor: boolean }[]
  /** Senaste betalda dagen bland tilläggen som kontrolleras */
  paidThrough: string
  conflictWarning: boolean
}

export interface PlannedCase {
  id: string
  case_number: string | null
  title: string | null
  service_type: string | null
  status: string | null
  day: string | null
  customer_id: string | null
  fate: CaseFate
}

export interface PlanTarget {
  contractId: string | null
  label: string
  ownerCustomerId: string
  lastDay: string
  lastNoticeDay: string | null
  renewalDue: boolean
  units: { id: string; name: string }[]
}

export interface SitePlan {
  allowed: boolean
  reason: string | null
  siteRowId: string | null
  partId: string | null
  endsPart: boolean
  premiumChangePerYear: number
  premiumBefore: number | null
  premiumAfter: number | null
  /** Premien ändras från dagen efter sista dagen */
  effectiveFrom: string
}

export interface TerminationPlan {
  scope: TerminationScope
  today: string
  /** Senaste sista dag bland målen (samma för ett avtal och en enhet) */
  lastDay: string
  targets: PlanTarget[]
  decommissions: PlannedDecommission[]
  casesRemoved: PlannedCase[]
  casesKeptForAddons: PlannedCase[]
  /** Nya kontroller för tilläggen efter sista dagen (saknas i planer sparade före 3.150.1) */
  addonControls: PlannedAddonControl[]
  schedulesPaused: { id: string; customer_id: string }[]
  site: SitePlan | null
  warnings: string[]
  /** Satt när uppsägningen inte får göras (redan uppsagt, enheten ingår i fast premie) */
  blocked: string | null
}

interface Journal {
  contracts: { id: string; before: Record<string, unknown>; after: Record<string, unknown> }[]
  customers: { id: string; before: Record<string, unknown>; after: Record<string, unknown> }[]
  contract_sites: { id: string; before: { active_to: string | null }; after: { active_to: string } }[]
  contract_parts: { id: string; before: { active_to: string | null }; after: { active_to: string } }[]
  cases: { id: string; before: { status: string | null } }[]
  sessions: { id: string; before: { status: string } }[]
  schedules: { id: string; before: { status: string } }[]
  decommission_case_ids: string[]
  decommission_session_ids: string[]
  /** Kontroller som lades ut för tilläggen (ärende och kontrollbesök), tas bort vid ångra */
  addon_control_case_ids: string[]
  addon_control_session_ids: string[]
  decommission_billing_item_ids: string[]
  warnings: string[]
}

function emptyJournal(): Journal {
  return {
    contracts: [], customers: [], contract_sites: [], contract_parts: [], cases: [], sessions: [], schedules: [],
    decommission_case_ids: [], decommission_session_ids: [], decommission_billing_item_ids: [],
    addon_control_case_ids: [], addon_control_session_ids: [], warnings: [],
  }
}

// ─── Tid ───

export function todaySv(now: Date = new Date()): string {
  return formatInTimeZone(now, TZ, 'yyyy-MM-dd')
}

function nowIsoSv(): string {
  return formatInTimeZone(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX")
}

function isoSv(ms: number): string {
  return formatInTimeZone(new Date(ms), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX")
}

function toInstant(date: string, hhmm: string): number {
  return fromZonedTime(`${date}T${hhmm}:00`, TZ).getTime()
}

/** Sista giltiga dagens slut i svensk tid. Besök PÅ sista dagen genomförs. */
function endOfDayIso(date: string): string {
  return formatInTimeZone(fromZonedTime(`${date}T23:59:59`, TZ), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX")
}

function daySv(ts: string | null): string | null {
  return ts ? formatInTimeZone(new Date(ts), TZ, 'yyyy-MM-dd') : null
}

// ─── Läsning ───

const CONTRACT_COLS =
  'id, customer_id, status, type, contract_start_date, start_date, contract_end_date, notice_period_months, renewal_mode, contract_length, terminated_at, effective_end_date, termination_reason, billing_active, covers_all_sites, decommission_fee, company_name, label, display_name, annual_value, updated_at'

interface ContractRow {
  id: string
  customer_id: string | null
  status: string | null
  type: string | null
  contract_start_date: string | null
  start_date: string | null
  contract_end_date: string | null
  notice_period_months: number | null
  renewal_mode: string | null
  contract_length: string | null
  terminated_at: string | null
  effective_end_date: string | null
  termination_reason: string | null
  billing_active: boolean | null
  covers_all_sites: boolean | null
  decommission_fee: number | null
  company_name: string | null
  label: string | null
  display_name: string | null
  annual_value: number | null
}

interface CustomerRow {
  id: string
  company_name: string | null
  site_name: string | null
  parent_customer_id: string | null
  contact_address: string | null
  contact_person: string | null
  contact_phone: string | null
  contact_email: string | null
  contract_start_date: string | null
  contract_end_date: string | null
  notice_period_months: number | null
  contract_length: string | null
  terminated_at: string | null
  effective_end_date: string | null
  termination_reason: string | null
  billing_active: boolean | null
  contract_status: string | null
}

const CUSTOMER_COLS =
  'id, company_name, site_name, parent_customer_id, contact_address, contact_person, contact_phone, contact_email, contract_start_date, contract_end_date, notice_period_months, contract_length, terminated_at, effective_end_date, termination_reason, billing_active, contract_status'

function unitName(c: CustomerRow | undefined): string {
  if (!c) return 'Okänd enhet'
  return c.site_name?.trim() || c.company_name?.trim() || 'Okänd enhet'
}

function contractLabel(c: ContractRow): string {
  return c.display_name?.trim() || c.label?.trim() || c.company_name?.trim() || 'Avtalet'
}

async function loadContract(sb: SB, id: string): Promise<ContractRow | null> {
  const { data, error } = await sb.from('contracts').select(CONTRACT_COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(`Kunde inte läsa avtalet: ${error.message}`)
  return (data as ContractRow | null) ?? null
}

async function loadCustomers(sb: SB, ids: string[]): Promise<Map<string, CustomerRow>> {
  const out = new Map<string, CustomerRow>()
  const uniq = [...new Set(ids)].filter(Boolean)
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await sb.from('customers').select(CUSTOMER_COLS).in('id', uniq.slice(i, i + 200))
    if (error) throw new Error(`Kunde inte läsa kunderna: ${error.message}`)
    for (const r of (data ?? []) as CustomerRow[]) out.set(r.id, r)
  }
  return out
}

function isLive(c: Pick<ContractRow, 'status' | 'terminated_at' | 'effective_end_date' | 'contract_end_date'>, today: string): boolean {
  if (c.status !== 'signed' && c.status !== 'active') return false
  if (!c.terminated_at) return true
  const last = c.effective_end_date ?? c.contract_end_date
  return !last || last >= today
}

function lastDayFor(c: {
  contract_start_date: string | null
  start_date?: string | null
  contract_end_date: string | null
  notice_period_months: number | null
  renewal_mode?: string | null
  contract_length?: string | null
}, today: string) {
  return terminationLastDay(
    {
      contract_start_date: c.contract_start_date ?? c.start_date ?? null,
      contract_end_date: c.contract_end_date ?? null,
      notice_period_months: c.notice_period_months ?? null,
      renewal_mode: c.renewal_mode ?? null,
      contract_length: c.contract_length ?? null,
    },
    today
  )
}

interface SiteRow {
  id: string
  contract_id: string
  customer_id: string
  active_to: string | null
  part_id: string | null
  service_mode: string | null
}

async function activeSites(sb: SB, contractId: string, today: string): Promise<SiteRow[]> {
  const { data, error } = await sb
    .from('contract_sites')
    .select('id, contract_id, customer_id, active_to, part_id, service_mode')
    .eq('contract_id', contractId)
  if (error) throw new Error(`Kunde inte läsa avtalets enheter: ${error.message}`)
  return ((data ?? []) as SiteRow[]).filter((s) => !s.active_to || s.active_to >= today)
}

/** Enheterna avtalet täcker: omfattningen, hela verksamheten, annars avtalets kund. */
async function unitsForContract(sb: SB, c: ContractRow, today: string): Promise<string[]> {
  const sites = await activeSites(sb, c.id, today)
  const ids = new Set(sites.map((s) => s.customer_id))
  if (c.covers_all_sites && c.customer_id) {
    const { data } = await sb.from('customers').select('id').eq('parent_customer_id', c.customer_id)
    for (const r of (data ?? []) as { id: string }[]) ids.add(r.id)
  }
  if (ids.size === 0 && c.customer_id) ids.add(c.customer_id)
  return [...ids]
}

interface StationRow {
  id: string
  indoor: boolean
  is_addon: boolean
  addon_billing_model: string | null
  status: string
}

/** Utplacerade stationer på en enhet (aktiva och skadade). */
async function stationsOnUnit(sb: SB, customerId: string): Promise<StationRow[]> {
  const out: StationRow[] = []
  const { data: eq, error: eqErr } = await sb
    .from('equipment_placements')
    .select('id, is_addon, addon_billing_model, status')
    .eq('customer_id', customerId)
    .in('status', ['active', 'damaged'])
    .range(0, 4999)
  if (eqErr) throw new Error(`Kunde inte läsa stationerna: ${eqErr.message}`)
  for (const r of (eq ?? []) as { id: string; is_addon: boolean | null; addon_billing_model: string | null; status: string }[]) {
    out.push({ id: r.id, indoor: false, is_addon: r.is_addon === true, addon_billing_model: r.addon_billing_model, status: r.status })
  }
  const { data: plans } = await sb.from('floor_plans').select('id').eq('customer_id', customerId)
  const planIds = ((plans ?? []) as { id: string }[]).map((p) => p.id)
  if (planIds.length > 0) {
    const { data: ins, error: inErr } = await sb
      .from('indoor_stations')
      .select('id, is_addon, addon_billing_model, status')
      .in('floor_plan_id', planIds)
      .in('status', ['active', 'damaged'])
      .range(0, 4999)
    if (inErr) throw new Error(`Kunde inte läsa inomhusstationerna: ${inErr.message}`)
    for (const r of (ins ?? []) as { id: string; is_addon: boolean | null; addon_billing_model: string | null; status: string }[]) {
      out.push({ id: r.id, indoor: true, is_addon: r.is_addon === true, addon_billing_model: r.addon_billing_model, status: r.status })
    }
  }
  return out
}

/**
 * Stationer på flera enheter med få frågor (torrkörningen): samma rader som
 * stationsOnUnit per enhet, men i block om 100 enheter i stället för tre
 * frågor per enhet. Varje fråga kostar en tur till databasen, och funktionen
 * körs långt från den, så antalet frågor avgör tiden.
 */
async function stationsOnUnits(sb: SB, customerIds: string[]): Promise<Map<string, StationRow[]>> {
  const out = new Map<string, StationRow[]>(customerIds.map((id) => [id, []]))
  const chunks: string[][] = []
  for (let i = 0; i < customerIds.length; i += 100) chunks.push(customerIds.slice(i, i + 100))
  type Raw = { id: string; is_addon: boolean | null; addon_billing_model: string | null; status: string }
  // PostgREST lämnar högst 1 000 rader per svar: läs sida för sida
  const allPages = async <R,>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<R[]> => {
    const rows: R[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query(from, from + 999)
      if (error) throw new Error(`Kunde inte läsa ${what}: ${error.message}`)
      const page = (data ?? []) as R[]
      rows.push(...page)
      if (page.length < 1000) return rows
    }
  }
  await Promise.all(chunks.map(async (ids) => {
    const [eq, plans] = await Promise.all([
      allPages<Raw & { customer_id: string }>((f, t) => sb.from('equipment_placements').select('id, customer_id, is_addon, addon_billing_model, status').in('customer_id', ids).in('status', ['active', 'damaged']).order('id').range(f, t), 'stationerna'),
      allPages<{ id: string; customer_id: string }>((f, t) => sb.from('floor_plans').select('id, customer_id').in('customer_id', ids).order('id').range(f, t), 'planritningarna'),
    ])
    for (const r of eq) {
      out.get(r.customer_id)?.push({ id: r.id, indoor: false, is_addon: r.is_addon === true, addon_billing_model: r.addon_billing_model, status: r.status })
    }
    const planOwner = new Map(plans.map((p) => [p.id, p.customer_id]))
    const planIds = [...planOwner.keys()]
    for (let i = 0; i < planIds.length; i += 200) {
      const part = planIds.slice(i, i + 200)
      const ins = await allPages<Raw & { floor_plan_id: string }>((f, t) => sb.from('indoor_stations').select('id, floor_plan_id, is_addon, addon_billing_model, status').in('floor_plan_id', part).in('status', ['active', 'damaged']).order('id').range(f, t), 'inomhusstationerna')
      for (const r of ins) {
        const owner = planOwner.get(r.floor_plan_id)
        if (owner) out.get(owner)?.push({ id: r.id, indoor: true, is_addon: r.is_addon === true, addon_billing_model: r.addon_billing_model, status: r.status })
      }
    }
  }))
  return out
}

/** Kör fn för varje rad med högst `limit` samtidigt, resultatet i samma ordning. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function paidThrough(sb: SB, s: StationRow): Promise<string | null> {
  if (s.addon_billing_model !== 'per_year' && s.addon_billing_model !== 'per_month') return null
  const { data, error } = await sb.rpc('addon_station_paid_through', { p_station_id: s.id, p_indoor: s.indoor })
  if (error) return null
  const pt = (data as { paid_through?: string | null } | null)?.paid_through ?? null
  return pt ? String(pt).slice(0, 10) : null
}

interface TechInfo {
  id: string | null
  name: string | null
  email: string | null
  preferredTime: string | null
  durationMinutes: number
  workSchedule: Record<string, WorkDay> | null
}

/** Teknikern som äger enhetens schema, annars den senaste på enhetens ärenden. */
async function technicianForUnit(sb: SB, customerId: string, contractId: string | null): Promise<TechInfo> {
  const { data: scheds } = await sb
    .from('recurring_schedules')
    .select('technician_id, contract_id, status, preferred_time, estimated_duration_minutes, updated_at')
    .eq('customer_id', customerId)
    .in('status', ['active', 'paused'])
    .order('updated_at', { ascending: false })
  const rows = (scheds ?? []) as { technician_id: string | null; contract_id: string | null; status: string; preferred_time: string | null; estimated_duration_minutes: number | null }[]
  const pick =
    rows.find((r) => r.technician_id && r.contract_id === contractId && r.status === 'active') ??
    rows.find((r) => r.technician_id && r.contract_id === contractId) ??
    rows.find((r) => r.technician_id) ??
    null
  let techId = pick?.technician_id ?? null
  if (!techId) {
    const { data: last } = await sb
      .from('cases')
      .select('primary_technician_id')
      .eq('customer_id', customerId)
      .not('primary_technician_id', 'is', null)
      .order('scheduled_start', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle()
    techId = (last as { primary_technician_id: string | null } | null)?.primary_technician_id ?? null
  }
  let name: string | null = null
  let email: string | null = null
  let workSchedule: Record<string, WorkDay> | null = null
  if (techId) {
    const { data: t } = await sb.from('technicians').select('name, email, work_schedule').eq('id', techId).maybeSingle()
    const tr = t as { name: string | null; email: string | null; work_schedule: Record<string, WorkDay> | null } | null
    name = tr?.name ?? null
    email = tr?.email ?? null
    workSchedule = tr?.work_schedule ?? null
  }
  return {
    id: techId,
    name,
    email,
    preferredTime: pick?.preferred_time ? String(pick.preferred_time).slice(0, 5) : null,
    durationMinutes: pick?.estimated_duration_minutes || 60,
    workSchedule,
  }
}

/** Teknikerns bokningar i fönstret, utom ärenden som tas bort i samma uppsägning. */
async function bookingsFor(sb: SB, techId: string, fromIso: string, toIso: string, excludeCaseIds: Set<string>): Promise<BusyInterval[]> {
  const or3 = (a: string) => `primary_${a}.eq.${techId},secondary_${a}.eq.${techId},tertiary_${a}.eq.${techId}`
  const [pc, bc, cc, ss] = await Promise.all([
    sb.from('private_cases').select('start_date, due_date').or(or3('assignee_id')).lte('start_date', toIso).gte('due_date', fromIso).not('status', 'in', '("Avslutat","Borttaget")'),
    sb.from('business_cases').select('start_date, due_date').or(or3('assignee_id')).lte('start_date', toIso).gte('due_date', fromIso).not('status', 'in', '("Avslutat","Borttaget")'),
    sb.from('cases').select('id, scheduled_start, scheduled_end').or(or3('technician_id')).lte('scheduled_start', toIso).gte('scheduled_end', fromIso).neq('status', 'Borttaget'),
    sb.from('station_inspection_sessions').select('case_id, scheduled_at, scheduled_end').eq('technician_id', techId).lte('scheduled_at', toIso).gte('scheduled_end', fromIso).in('status', ['scheduled', 'in_progress']),
  ])
  const out: BusyInterval[] = []
  const push = (s: string | null, e: string | null) => {
    if (!s || !e) return
    const a = Date.parse(s)
    const b = Date.parse(e)
    if (b > a) out.push({ start: a, end: b })
  }
  for (const r of (pc.data ?? []) as { start_date: string; due_date: string }[]) push(r.start_date, r.due_date)
  for (const r of (bc.data ?? []) as { start_date: string; due_date: string }[]) push(r.start_date, r.due_date)
  for (const r of (cc.data ?? []) as { id: string; scheduled_start: string; scheduled_end: string }[]) {
    if (!excludeCaseIds.has(r.id)) push(r.scheduled_start, r.scheduled_end)
  }
  for (const r of (ss.data ?? []) as { case_id: string | null; scheduled_at: string; scheduled_end: string }[]) {
    if (!r.case_id || !excludeCaseIds.has(r.case_id)) push(r.scheduled_at, r.scheduled_end)
  }
  return out
}

async function absencesFor(sb: SB, techId: string, fromIso: string, toIso: string): Promise<{ from: string; to: string }[]> {
  const { data } = await sb
    .from('technician_absences')
    .select('start_date, end_date')
    .eq('technician_id', techId)
    .lte('start_date', toIso)
    .gte('end_date', fromIso)
  return ((data ?? []) as { start_date: string; end_date: string }[])
    .map((a) => ({ from: daySv(a.start_date) ?? '', to: daySv(a.end_date) ?? '' }))
    .filter((a) => a.from && a.to)
}

interface CaseRow {
  id: string
  case_number: string | null
  title: string | null
  service_type: string | null
  status: string | null
  scheduled_start: string | null
  customer_id: string | null
  contract_id: string | null
}

const CASE_COLS = 'id, case_number, title, service_type, status, scheduled_start, customer_id, contract_id'

/** Ärenden efter sista dagen på enheterna (och, i avtalsvägen, med avtalets id). */
async function futureCases(sb: SB, unitIds: string[], contractId: string | null, lastDay: string, onlyContract: boolean): Promise<CaseRow[]> {
  const after = endOfDayIso(lastDay)
  const byId = new Map<string, CaseRow>()
  for (let i = 0; i < unitIds.length; i += 100) {
    const { data, error } = await sb
      .from('cases')
      .select(CASE_COLS)
      .in('customer_id', unitIds.slice(i, i + 100))
      .gt('scheduled_start', after)
      .not('status', 'in', '("Avslutat","Borttaget")')
      .range(0, 4999)
    if (error) throw new Error(`Kunde inte läsa framtida ärenden: ${error.message}`)
    for (const r of (data ?? []) as CaseRow[]) {
      if (onlyContract && r.contract_id && r.contract_id !== contractId) continue
      byId.set(r.id, r)
    }
  }
  if (contractId) {
    const { data, error } = await sb
      .from('cases')
      .select(CASE_COLS)
      .eq('contract_id', contractId)
      .gt('scheduled_start', after)
      .not('status', 'in', '("Avslutat","Borttaget")')
      .range(0, 4999)
    if (error) throw new Error(`Kunde inte läsa avtalets framtida ärenden: ${error.message}`)
    for (const r of (data ?? []) as CaseRow[]) byId.set(r.id, r)
  }
  return [...byId.values()]
}

// ─── Kontroller för tilläggen ───

interface ScheduleRow {
  id: string
  customer_id: string
  contract_id: string | null
  technician_id: string | null
  frequency: string
  day_pattern: string | null
  preferred_day_of_month: number | null
  preferred_time: string | null
  estimated_duration_minutes: number | null
  schedule_start_date: string
  generated_until: string | null
  custom_frequency_config: CustomFrequencyConfig | null
}

const SCHEDULE_COLS =
  'id, customer_id, contract_id, technician_id, frequency, day_pattern, preferred_day_of_month, preferred_time, estimated_duration_minutes, schedule_start_date, generated_until, custom_frequency_config'

/** Samma tjänst som schemats ärenden (SCHEDULED_CASE_SERVICE_NAME i nattjobbet) */
const SCHEDULED_CASE_SERVICE_NAME = 'Återbesök / Uppföljning'

/** Schemats ärendetyp ärvs från dess senaste ärende (som nattjobbet), annars inspection. */
async function scheduleServiceType(sb: SB, scheduleId: string): Promise<string> {
  const { data } = await sb
    .from('station_inspection_sessions')
    .select('case:cases(service_type)')
    .eq('recurring_schedule_id', scheduleId)
    .not('case_id', 'is', null)
    .order('scheduled_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const c = (data as { case?: { service_type?: string | null } | { service_type?: string | null }[] | null } | null)?.case
  const t = Array.isArray(c) ? c[0]?.service_type : c?.service_type
  return t && t !== DECOMMISSION_SERVICE_TYPE ? t : 'inspection'
}

/**
 * Kontrollerna enhetens scheman ska lägga ut för tilläggen efter sista dagen
 * (src/shared/avetablering.ts addonControlDates). Teknikerns kalender och
 * avetableringarna i samma uppsägning räknas som krockar.
 */
async function planAddonControlsForUnit(
  sb: SB,
  a: {
    unitId: string
    unitName: string
    scheduleIds: string[]
    later: ReturnType<typeof groupAddonsByPaidThrough>['later']
    lastDay: string
    today: string
    removeIds: Set<string>
    busyByTech: Map<string, BusyInterval[]>
  }
): Promise<PlannedAddonControl[]> {
  const { data, error } = await sb.from('recurring_schedules').select(SCHEDULE_COLS).in('id', a.scheduleIds)
  if (error) throw new Error(`Kunde inte läsa schemat: ${error.message}`)
  const out: PlannedAddonControl[] = []
  for (const s of (data ?? []) as ScheduleRow[]) {
    // Kontroller som ligger kvar efter sista dagen (inte de som tas bort nu)
    const { data: sess } = await sb
      .from('station_inspection_sessions')
      .select('case_id, scheduled_at')
      .eq('recurring_schedule_id', s.id)
      .in('status', ['scheduled', 'in_progress', 'completed'])
      .gt('scheduled_at', endOfDayIso(a.lastDay))
      .range(0, 999)
    const existingDays = ((sess ?? []) as { case_id: string | null; scheduled_at: string | null }[])
      .filter((r) => !r.case_id || !a.removeIds.has(r.case_id))
      .map((r) => daySv(r.scheduled_at))
      .filter((d): d is string => !!d)

    let techName: string | null = null
    let workSchedule: WorkSchedule | null = null
    let busy: BusyInterval[] = []
    let absences: { start_date: string; end_date: string }[] = []
    if (s.technician_id) {
      const { data: t } = await sb.from('technicians').select('name, work_schedule').eq('id', s.technician_id).maybeSingle()
      techName = (t as { name: string | null } | null)?.name ?? null
      workSchedule = ((t as { work_schedule: WorkSchedule | null } | null)?.work_schedule ?? null)
      const cached = a.busyByTech.get(s.technician_id)
      busy = cached ?? (await bookingsFor(sb, s.technician_id, endOfDayIso(addDaysIso(a.lastDay, -1)), endOfDayIso(addDaysIso(a.lastDay, 500)), a.removeIds))
      a.busyByTech.set(s.technician_id, busy)
      const { data: abs } = await sb
        .from('technician_absences')
        .select('start_date, end_date')
        .eq('technician_id', s.technician_id)
        .gte('end_date', endOfDayIso(a.lastDay))
      absences = (abs ?? []) as { start_date: string; end_date: string }[]
    }

    const dates = addonControlDates({
      schedule: {
        frequency: s.frequency as RecurringFrequency,
        dayPattern: (s.day_pattern ?? 'first_weekday') as RecurringDayPattern,
        preferredDayOfMonth: s.preferred_day_of_month,
        preferredTime: String(s.preferred_time ?? '09:00'),
        durationMinutes: s.estimated_duration_minutes || 60,
        scheduleStart: s.schedule_start_date,
        generatedUntil: s.generated_until,
        customFrequencyConfig: s.custom_frequency_config,
      },
      later: a.later,
      lastDay: a.lastDay,
      today: a.today,
      existingDays,
      workSchedule,
      absences,
      bookings: busy.map((b) => ({ start: new Date(b.start), end: new Date(b.end) })),
      timeZone: TZ,
    })
    if (dates.length === 0) continue
    const serviceType = await scheduleServiceType(sb, s.id)
    for (const d of dates) {
      // Nästa schema och senare uppsägningar i samma körning får inte krocka med den här
      busy.push({ start: d.start.getTime(), end: d.end.getTime() })
      out.push({
        unitCustomerId: a.unitId,
        unitName: a.unitName,
        scheduleId: s.id,
        contractId: s.contract_id,
        date: d.day,
        startIso: isoSv(d.start.getTime()),
        endIso: isoSv(d.end.getTime()),
        technicianId: s.technician_id,
        technicianName: techName,
        serviceType,
        addonStations: d.stations.map((x) => ({ id: x.id, indoor: x.indoor })),
        paidThrough: d.stations.reduce((m, x) => (x.paidThrough && x.paidThrough > m ? x.paidThrough : m), a.lastDay),
        conflictWarning: d.conflictWarning,
      })
    }
  }
  return out
}

/** Skapar kontrollens ärende och kontrollbesök i par, som nattjobbet. */
async function createAddonControl(
  sb: SB,
  c: PlannedAddonControl,
  ctx: { serviceId: string | null; customer: CustomerRow | undefined }
): Promise<{ caseId: string; sessionId: string | null }> {
  const nr = await caseNumber(sb)
  const cu = ctx.customer
  const { data: created, error } = await sb
    .from('cases')
    .insert([
      {
        customer_id: c.unitCustomerId,
        contract_id: c.contractId,
        title: nr,
        description: `Schemalagd stationskontroll av ${c.addonStations.length} tilläggsstationer, som är betalda till och med ${c.paidThrough} och löper efter avtalets slut.`,
        status: 'Bokad',
        priority: 'normal',
        service_type: c.serviceType,
        service_id: ctx.serviceId,
        scheduled_start: c.startIso,
        scheduled_end: c.endIso,
        primary_technician_id: c.technicianId,
        primary_technician_name: c.technicianName,
        case_number: nr,
        contact_person: cu?.contact_person ?? null,
        contact_email: cu?.contact_email ?? null,
        contact_phone: cu?.contact_phone ?? null,
        address: cu?.contact_address ? { formatted_address: cu.contact_address } : null,
        send_booking_confirmation: false,
      },
    ])
    .select('id')
    .single()
  if (error || !created) throw new Error(`Kunde inte lägga ut kontrollen för tilläggen ${c.date}: ${error?.message ?? 'tomt svar'}`)
  const caseId = (created as { id: string }).id
  const { data: sess, error: sessErr } = await sb
    .from('station_inspection_sessions')
    .insert([
      {
        case_id: caseId,
        customer_id: c.unitCustomerId,
        contract_id: c.contractId,
        technician_id: c.technicianId,
        scheduled_at: c.startIso,
        scheduled_end: c.endIso,
        recurring_schedule_id: c.scheduleId,
        status: 'scheduled',
        total_outdoor_stations: c.addonStations.filter((s) => !s.indoor).length,
        total_indoor_stations: c.addonStations.filter((s) => s.indoor).length,
        notes: `Kontroll av tilläggsstationerna, betalda till och med ${c.paidThrough}`,
      },
    ])
    .select('id')
    .single()
  if (sessErr) console.error('[avetablering] Kontrollbesöket för tilläggen kunde inte skapas:', sessErr.message)
  return { caseId, sessionId: sessErr ? null : (sess as { id: string }).id }
}

// ─── Plan ───

interface UnitWork {
  target: PlanTarget
  contract: ContractRow | null
  unitId: string
  stations: StationRow[]
}

/**
 * Torrkörning: allt uppsägningen skulle göra, utan att skriva. Samma
 * beräkning som applyTermination använder.
 */
export async function planTermination(sb: SB, scope: TerminationScope, opts: { today?: string; actor?: Actor } = {}): Promise<TerminationPlan> {
  const today = opts.today ?? todaySv()
  const warnings: string[] = []
  const targets: PlanTarget[] = []
  const contractsById = new Map<string, ContractRow>()
  let site: SitePlan | null = null
  let blocked: string | null = null

  if (scope.kind === 'contract' || scope.kind === 'site') {
    const c = await loadContract(sb, scope.contractId)
    if (!c) throw new Error('Avtalet hittades inte')
    contractsById.set(c.id, c)
    if (!isLive(c, today)) blocked = 'Avtalet är redan avslutat.'
    else if (c.terminated_at && scope.kind === 'contract') blocked = `Avtalet är redan uppsagt till och med ${c.effective_end_date ?? 'okänt datum'}.`
    else if (c.terminated_at && scope.kind === 'site') blocked = 'Avtalet är uppsagt. Enheten följer avtalets uppsägning.'
    const ld = lastDayFor(c, today)
    let units = await unitsForContract(sb, c, today)
    if (scope.kind === 'site') {
      const sites = await activeSites(sb, c.id, today)
      const row = sites.find((s) => s.customer_id === scope.siteCustomerId) ?? null
      units = [scope.siteCustomerId]
      const effectiveFrom = addDaysIso(ld.lastDay, 1)
      if (!row) {
        site = { allowed: false, reason: 'Enheten ingår inte i avtalet längre.', siteRowId: null, partId: null, endsPart: false, premiumChangePerYear: 0, premiumBefore: null, premiumAfter: null, effectiveFrom }
      } else if (row.active_to) {
        site = { allowed: false, reason: `Enheten är redan uppsagd till och med ${row.active_to}.`, siteRowId: row.id, partId: row.part_id, endsPart: false, premiumChangePerYear: 0, premiumBefore: null, premiumAfter: null, effectiveFrom }
      } else {
        type PartRow = { id: string; pricing_model: string | null; unit_price: number | null; name: string | null }
        const part: PartRow | null = row.part_id
          ? (((await sb.from('contract_parts').select('id, pricing_model, unit_price, name').eq('id', row.part_id).maybeSingle()).data as PartRow | null) ?? null)
          : null
        const sitesInPart = sites.filter((s) => !s.active_to && (row.part_id ? s.part_id === row.part_id : !s.part_id) && s.service_mode !== 'on_demand').length
        const t = siteTerminability({ part, serviceMode: row.service_mode, sitesInPart: Math.max(1, sitesInPart) })
        let premiumBefore: number | null = null
        let premiumAfter: number | null = null
        let change = t.premiumChangePerYear
        if (t.endsPart && part) change = -(Number(part.unit_price) || 0)
        if (change !== 0) {
          const steps = await loadPremiumSteps(sb, c.id)
          premiumBefore = annualValueInForce(
            { annual_value: c.annual_value == null ? 0 : Number(c.annual_value) },
            steps.map((s) => ({ effective_from: s.effective_from, annual_value: Number(s.annual_value), event_type: s.event_type ?? null })),
            effectiveFrom
          )
          premiumAfter = Math.max(0, Math.round(premiumBefore + change))
        }
        let reason = t.reason
        let allowed = t.allowed
        if (allowed && change !== 0 && opts.actor && !opts.actor.isAdmin) {
          allowed = false
          reason = 'Premien ändras. Bara admin kan säga upp enheten.'
        }
        site = { allowed, reason, siteRowId: row.id, partId: row.part_id, endsPart: t.endsPart, premiumChangePerYear: change, premiumBefore, premiumAfter, effectiveFrom }
      }
      if (!site.allowed && !blocked) blocked = site.reason
    }
    const names = await loadCustomers(sb, units)
    targets.push({
      contractId: c.id,
      label: contractLabel(c),
      ownerCustomerId: c.customer_id ?? units[0],
      lastDay: ld.lastDay,
      lastNoticeDay: ld.lastNoticeDay,
      renewalDue: ld.renewalDue,
      units: units.map((id) => ({ id, name: unitName(names.get(id)) })),
    })
  } else {
    const ids = [...new Set(scope.customerIds)].filter(Boolean)
    if (ids.length === 0) throw new Error('Inga kunder att säga upp')
    const customers = await loadCustomers(sb, ids)
    const { data: cs, error } = await sb.from('contracts').select(CONTRACT_COLS).in('customer_id', ids).eq('type', 'contract')
    if (error) throw new Error(`Kunde inte läsa avtalen: ${error.message}`)
    const live = ((cs ?? []) as ContractRow[]).filter((c) => isLive(c, today) && !c.terminated_at)
    const covered = new Set<string>()
    for (const c of live) {
      contractsById.set(c.id, c)
      const ld = lastDayFor(c, today)
      const units = await unitsForContract(sb, c, today)
      units.forEach((u) => covered.add(u))
      const names = await loadCustomers(sb, units)
      targets.push({
        contractId: c.id,
        label: contractLabel(c),
        ownerCustomerId: c.customer_id ?? ids[0],
        lastDay: ld.lastDay,
        lastNoticeDay: ld.lastNoticeDay,
        renewalDue: ld.renewalDue,
        units: units.map((id) => ({ id, name: unitName(names.get(id)) })),
      })
    }
    // Kunder utan avtalsrad: sista dagen ur kundradens avtalsfält
    for (const id of ids) {
      if (covered.has(id)) continue
      const cu = customers.get(id)
      if (!cu || cu.terminated_at) continue
      const ld = lastDayFor({ ...cu, start_date: null }, today)
      targets.push({ contractId: null, label: unitName(cu), ownerCustomerId: id, lastDay: ld.lastDay, lastNoticeDay: ld.lastNoticeDay, renewalDue: ld.renewalDue, units: [{ id, name: unitName(cu) }] })
    }
    if (targets.length === 0) blocked = 'Kunden har inga avtal som löper.'
  }

  // Stationer per enhet
  // (alla enheter i ett svep, ärendena per avtal samtidigt: frågorna kostar tid)
  const allUnitIds = [...new Set(targets.flatMap((t) => t.units.map((u) => u.id)))]
  const [stationsByUnit, futureByTarget] = await Promise.all([
    stationsOnUnits(sb, allUnitIds),
    Promise.all(targets.map((t) => futureCases(sb, t.units.map((u) => u.id), t.contractId, t.lastDay, scope.kind !== 'organization'))),
  ])
  const work: UnitWork[] = []
  for (const t of targets) {
    for (const u of t.units) {
      const stations = stationsByUnit.get(u.id) ?? []
      work.push({ target: t, contract: t.contractId ? contractsById.get(t.contractId) ?? null : null, unitId: u.id, stations })
    }
  }

  // Ärenden efter sista dagen
  const casesByUnit = new Map<string, CaseRow[]>()
  for (const [ti] of targets.entries()) {
    const rows = futureByTarget[ti]
    for (const r of rows) {
      const k = r.customer_id ?? ''
      if (scope.kind === 'site' && k !== (scope as { siteCustomerId: string }).siteCustomerId) continue
      const list = casesByUnit.get(k) ?? []
      if (!list.some((x) => x.id === r.id)) list.push(r)
      casesByUnit.set(k, list)
    }
  }

  // Tilläggens grupper och avetableringarnas datum
  const decommissions: PlannedDecommission[] = []
  const casesRemoved: PlannedCase[] = []
  const casesKept: PlannedCase[] = []
  const busyByTech = new Map<string, BusyInterval[]>()

  // Ärenden som tas bort ska inte räknas som krock. Ta fram dem först.
  const removeIds = new Set<string>()
  const addonsUntilByUnit = new Map<string, string | null>()
  const groupsByUnit = new Map<string, ReturnType<typeof groupAddonsByPaidThrough>>()
  // Betald till och med för alla tillägg, tio anrop åt gången
  const addonStations = [...new Map(work.flatMap((w) => w.stations.filter((x) => x.is_addon)).map((s) => [s.id, s])).values()]
  const paidThroughs = await mapLimit(addonStations, 10, (s) => paidThrough(sb, s))
  const paidThroughById = new Map(addonStations.map((s, i) => [s.id, paidThroughs[i]]))
  for (const w of work) {
    const addons: AddonStationInfo[] = []
    for (const s of w.stations.filter((x) => x.is_addon)) addons.push({ id: s.id, indoor: s.indoor, paidThrough: paidThroughById.get(s.id) ?? null })
    const groups = groupAddonsByPaidThrough(addons, w.target.lastDay)
    groupsByUnit.set(w.unitId, groups)
    const lastGroup = groups.later[groups.later.length - 1]
    addonsUntilByUnit.set(w.unitId, lastGroup ? firstWorkdayAfter(lastGroup.paidThrough) : null)
    for (const r of casesByUnit.get(w.unitId) ?? []) {
      const pc: PlannedCase = { id: r.id, case_number: r.case_number, title: r.title, service_type: r.service_type, status: r.status, day: daySv(r.scheduled_start), customer_id: r.customer_id, fate: 'keep' }
      pc.fate = caseFate({ id: r.id, status: r.status, service_type: r.service_type, day: pc.day }, w.target.lastDay, addonsUntilByUnit.get(w.unitId) ?? null)
      if (pc.fate === 'remove') {
        if (!removeIds.has(r.id)) casesRemoved.push(pc)
        removeIds.add(r.id)
      } else if (pc.fate === 'keep_for_addons') casesKept.push(pc)
    }
  }
  // Ärenden på avtalet utan enhet i omfattningen (äldre besök med avtalets id)
  for (const [k, rows] of casesByUnit) {
    if (work.some((w) => w.unitId === k)) continue
    const t = targets[0]
    for (const r of rows) {
      const day = daySv(r.scheduled_start)
      const fate = caseFate({ id: r.id, status: r.status, service_type: r.service_type, day }, t.lastDay, null)
      if (fate === 'remove' && !removeIds.has(r.id)) {
        removeIds.add(r.id)
        casesRemoved.push({ id: r.id, case_number: r.case_number, title: r.title, service_type: r.service_type, status: r.status, day, customer_id: r.customer_id, fate })
      }
    }
  }

  // Befintliga avetableringar på enheterna (en tidigare uppsägning eller nattjobbet)
  const unitIds = work.map((w) => w.unitId)
  const existingDecomm = new Set<string>()
  if (unitIds.length > 0) {
    const { data: ex } = await sb
      .from('cases')
      .select('customer_id')
      .in('customer_id', unitIds)
      .eq('service_type', DECOMMISSION_SERVICE_TYPE)
      .not('status', 'in', '("Avslutat","Borttaget")')
    for (const r of (ex ?? []) as { customer_id: string }[]) existingDecomm.add(r.customer_id)
  }

  // Teknikerna, deras bokningar och frånvaro hämtas samtidigt före
  // slotsökningen (förut en enhet i taget). Bokningarna per tekniker gäller
  // fönstret från första enheten med teknikern, som förut. Frånvaron läses över
  // alla teknikerns besöksfönster: sökningen tittar bara på dagar inom besökets
  // eget fönster, så resultatet blir detsamma.
  const visitWork = work.filter((w) => !existingDecomm.has(w.unitId) && w.stations.length > 0)
  const techList = await mapLimit(visitWork, 8, (w) => technicianForUnit(sb, w.unitId, w.target.contractId))
  const techOf = new Map(visitWork.map((w, i) => [w, techList[i]]))
  const busyFrom = new Map<string, string>()
  const absWindow = new Map<string, { from: string; to: string }>()
  for (const w of visitWork) {
    const techId = techOf.get(w)?.id
    if (!techId) continue
    if (!busyFrom.has(techId)) busyFrom.set(techId, w.target.lastDay)
    const dates = [w.target.lastDay, ...(groupsByUnit.get(w.unitId)?.later ?? []).map((g) => g.paidThrough)]
    const lo = dates.reduce((a, b) => (b < a ? b : a))
    const hi = dates.reduce((a, b) => (b > a ? b : a))
    const cur = absWindow.get(techId)
    absWindow.set(techId, { from: cur && cur.from < lo ? cur.from : lo, to: cur && cur.to > hi ? cur.to : hi })
  }
  const absByTech = new Map<string, { from: string; to: string }[]>()
  await Promise.all([
    ...[...busyFrom].map(async ([techId, lastDay]) => {
      busyByTech.set(techId, await bookingsFor(sb, techId, endOfDayIso(addDaysIso(lastDay, -1)), endOfDayIso(addDaysIso(lastDay, 500)), removeIds))
    }),
    ...[...absWindow].map(async ([techId, win]) => {
      absByTech.set(techId, await absencesFor(sb, techId, endOfDayIso(win.from), endOfDayIso(addDaysIso(win.to, 75))))
    }),
  ])

  for (const w of work) {
    const contractStations = w.stations.filter((s) => !s.is_addon)
    const groups = groupsByUnit.get(w.unitId)!
    const name = w.target.units.find((u) => u.id === w.unitId)?.name ?? 'Enheten'
    if (existingDecomm.has(w.unitId)) {
      warnings.push(`${name} har redan en avetablering. Ingen ny skapas.`)
      continue
    }
    const visits: { afterDate: string; includesContract: boolean; addons: AddonStationInfo[]; paidThrough: string | null }[] = []
    if (contractStations.length > 0) {
      visits.push({ afterDate: w.target.lastDay, includesContract: true, addons: groups.withContract, paidThrough: null })
    } else if (groups.withContract.length > 0) {
      visits.push({ afterDate: w.target.lastDay, includesContract: false, addons: groups.withContract, paidThrough: w.target.lastDay })
    }
    for (const g of groups.later) visits.push({ afterDate: g.paidThrough, includesContract: false, addons: g.stations, paidThrough: g.paidThrough })
    if (visits.length === 0) continue

    const tech = techOf.get(w) ?? (await technicianForUnit(sb, w.unitId, w.target.contractId))
    if (!tech.id) warnings.push(`${name}: ingen tekniker äger schemat. Avetableringen bokas utan tekniker.`)
    for (const v of visits) {
      let busy: BusyInterval[] = []
      let absences: { from: string; to: string }[] = []
      if (tech.id) {
        busy = busyByTech.get(tech.id) ?? []
        busyByTech.set(tech.id, busy)
        absences = absByTech.get(tech.id) ?? []
      }
      const slot = findDecommissionSlot({
        afterDate: v.afterDate,
        durationMinutes: tech.durationMinutes,
        preferredTime: tech.preferredTime,
        workSchedule: tech.workSchedule,
        absences,
        bookings: busy,
        toInstant,
      })
      // Nästa avetablering för samma tekniker får inte krocka med den här
      busy.push({ start: slot.start, end: slot.end })
      if (!slot.conflictFree) warnings.push(`${name}: ingen ledig tid hittades. Avetableringen ${slot.date} krockar och behöver flyttas.`)
      decommissions.push({
        unitCustomerId: w.unitId,
        unitName: name,
        contractId: w.target.contractId,
        date: slot.date,
        startIso: isoSv(slot.start),
        endIso: isoSv(slot.end),
        technicianId: tech.id,
        technicianName: tech.name,
        conflictFree: slot.conflictFree,
        includesContractStations: v.includesContract,
        contractStationCount: v.includesContract ? contractStations.length : 0,
        addonStations: v.addons.map((a) => ({ id: a.id, indoor: a.indoor })),
        addonsPaidThrough: v.paidThrough,
        price: v.includesContract ? Number(w.contract?.decommission_fee ?? 0) || 0 : 0,
      })
    }
  }

  // Scheman som pausas
  const schedulesPaused: { id: string; customer_id: string }[] = []
  if (unitIds.length > 0) {
    const { data: sc } = await sb
      .from('recurring_schedules')
      .select('id, customer_id, contract_id')
      .in('customer_id', unitIds)
      .eq('status', 'active')
    for (const r of (sc ?? []) as { id: string; customer_id: string; contract_id: string | null }[]) {
      if (scope.kind !== 'organization' && r.contract_id && r.contract_id !== targets[0]?.contractId) continue
      schedulesPaused.push({ id: r.id, customer_id: r.customer_id })
    }
  }
  if (scope.kind === 'contract') {
    const { data: sc } = await sb.from('recurring_schedules').select('id, customer_id').eq('contract_id', scope.contractId).eq('status', 'active')
    for (const r of (sc ?? []) as { id: string; customer_id: string }[]) {
      if (!schedulesPaused.some((x) => x.id === r.id)) schedulesPaused.push(r)
    }
  }

  // Kontroller för tilläggen som är betalda längre än avtalet: schemat pausas,
  // men dess kontroller läggs ut fram till tilläggens avetablering
  const addonControls: PlannedAddonControl[] = []
  for (const w of work) {
    const groups = groupsByUnit.get(w.unitId)
    if (!groups || groups.later.length === 0) continue
    const name = w.target.units.find((u) => u.id === w.unitId)?.name ?? 'Enheten'
    const unitSchedules = schedulesPaused.filter((s) => s.customer_id === w.unitId)
    if (unitSchedules.length === 0) {
      warnings.push(`${name}: tilläggen löper längre än avtalet men enheten har inget aktivt schema. Inga kontroller läggs ut för dem.`)
      continue
    }
    const planned = await planAddonControlsForUnit(sb, {
      unitId: w.unitId,
      unitName: name,
      scheduleIds: unitSchedules.map((s) => s.id),
      later: groups.later,
      lastDay: w.target.lastDay,
      today,
      removeIds,
      busyByTech,
    })
    addonControls.push(...planned)
  }
  for (const c of addonControls) if (c.conflictWarning) warnings.push(`${c.unitName}: kontrollen för tilläggen ${c.date} krockar och behöver flyttas.`)

  const lastDay = targets.reduce((m, t) => (t.lastDay > m ? t.lastDay : m), targets[0]?.lastDay ?? today)
  return {
    scope,
    today,
    lastDay,
    targets,
    decommissions: decommissions.sort((a, b) => a.startIso.localeCompare(b.startIso)),
    casesRemoved: casesRemoved.sort((a, b) => (a.day ?? '').localeCompare(b.day ?? '')),
    casesKeptForAddons: casesKept,
    addonControls: addonControls.sort((a, b) => a.startIso.localeCompare(b.startIso)),
    schedulesPaused,
    site,
    warnings,
    blocked,
  }
}

// ─── Skarp körning ───

async function caseNumber(sb: SB): Promise<string> {
  for (let i = 0; i < 3; i++) {
    const { data, error } = await sb.rpc('generate_universal_case_number')
    if (error || !data) throw new Error(`Kunde inte skapa ärendenummer: ${error?.message ?? 'tomt svar'}`)
    const nr = String(data)
    const [a, b, c] = await Promise.all([
      sb.from('cases').select('id').eq('case_number', nr).maybeSingle(),
      sb.from('private_cases').select('id').eq('case_number', nr).maybeSingle(),
      sb.from('business_cases').select('id').eq('case_number', nr).maybeSingle(),
    ])
    if (!a.data && !b.data && !c.data) return nr
  }
  throw new Error('Inget unikt ärendenummer efter flera försök')
}

function decommissionDescription(d: PlannedDecommission, lastDay: string): string {
  if (d.includesContractStations) {
    const extra = d.addonStations.length > 0 ? ` ${d.addonStations.length} tilläggsstationer hämtas samtidigt.` : ''
    return `Avetablering. Avtalet gällde till och med ${lastDay}. Gör en sista kontroll med åtgång på varje station och hämta sedan upp den. Stationer som inte finns på plats markeras Saknas.${extra}`
  }
  return `Avetablering av tilläggsstationer, betalda till och med ${d.addonsPaidThrough ?? lastDay}. Kontrollera och hämta upp de ${d.addonStations.length} tilläggsstationerna.`
}

/** Skapar ett avetableringsärende med kontrollbesök och tjänst 133. Returnerar id:n. */
async function createDecommission(
  sb: SB,
  d: PlannedDecommission,
  ctx: { terminationId: string; lastDay: string; customer: CustomerRow | undefined; outdoor: number; indoor: number }
): Promise<{ caseId: string; sessionId: string | null; billingItemId: string | null }> {
  const nr = await caseNumber(sb)
  const cu = ctx.customer
  const { data: created, error } = await sb
    .from('cases')
    .insert([
      {
        customer_id: d.unitCustomerId,
        contract_id: d.contractId,
        title: 'Avetablering',
        description: decommissionDescription(d, ctx.lastDay),
        status: 'Bokad',
        priority: 'normal',
        service_type: DECOMMISSION_SERVICE_TYPE,
        scheduled_start: d.startIso,
        scheduled_end: d.endIso,
        primary_technician_id: d.technicianId,
        primary_technician_name: d.technicianName,
        contact_person: cu?.contact_person ?? null,
        contact_email: cu?.contact_email ?? null,
        contact_phone: cu?.contact_phone ?? null,
        address: cu?.contact_address ? { formatted_address: cu.contact_address } : null,
        case_number: nr,
        service_id: d.includesContractStations ? DECOMMISSION_SERVICE_ID : null,
        send_booking_confirmation: false,
        decommission_scope: {
          termination_id: ctx.terminationId,
          contract_id: d.contractId,
          last_day: ctx.lastDay,
          includes_contract_stations: d.includesContractStations,
          addon_station_ids: d.addonStations,
          addons_paid_through: d.addonsPaidThrough,
          conflict_free: d.conflictFree,
        },
      },
    ])
    .select('id')
    .single()
  if (error || !created) throw new Error(`Kunde inte skapa avetableringen för ${d.unitName}: ${error?.message ?? 'tomt svar'}`)
  const caseId = (created as { id: string }).id

  let sessionId: string | null = null
  const { data: sess, error: sessErr } = await sb
    .from('station_inspection_sessions')
    .insert([
      {
        case_id: caseId,
        customer_id: d.unitCustomerId,
        contract_id: d.contractId,
        technician_id: d.technicianId,
        scheduled_at: d.startIso,
        scheduled_end: d.endIso,
        status: 'scheduled',
        total_outdoor_stations: ctx.outdoor,
        total_indoor_stations: ctx.indoor,
        notes: 'Avetablering: sista kontroll före upphämtning',
      },
    ])
    .select('id')
    .single()
  if (sessErr) console.error('[avetablering] Kontrollbesöket kunde inte skapas:', sessErr.message)
  else sessionId = (sess as { id: string }).id

  let billingItemId: string | null = null
  if (d.includesContractStations) {
    const { data: line, error: lineErr } = await sb
      .from('case_billing_items')
      .insert([
        {
          case_id: caseId,
          case_type: 'contract',
          customer_id: d.unitCustomerId,
          item_type: 'service',
          service_id: DECOMMISSION_SERVICE_ID,
          service_code: '133',
          service_name: 'Avetablering avtal',
          article_name: 'Avetablering avtal',
          quantity: 1,
          unit_price: d.price,
          discounted_price: d.price,
          total_price: d.price,
          vat_rate: 25,
          status: 'pending',
          notes: d.price > 0 ? 'Avetableringsavgift enligt avtalet' : 'Ingen avetableringsavgift i avtalet',
        },
      ])
      .select('id')
      .single()
    if (lineErr) console.error('[avetablering] Tjänst 133 kunde inte läggas på ärendet:', lineErr.message)
    else billingItemId = (line as { id: string }).id
  }
  return { caseId, sessionId, billingItemId }
}

export interface ApplyResult {
  terminationId: string
  plan: TerminationPlan
  createdDecommissions: { caseId: string; date: string; unitName: string }[]
  removedCases: number
  pausedSchedules: number
  /** Kontroller som lades ut för tilläggen efter sista dagen */
  addonControlCaseIds: string[]
  warnings: string[]
}

/**
 * Säg upp på riktigt. Samma plan som torrkörningen räknas om här och följs.
 * Sista dagen räknas alltid fram (beslut 11): inget fritt datum tas emot.
 */
export async function applyTermination(sb: SB, scope: TerminationScope, opts: { reason?: string | null; actor: Actor; today?: string }): Promise<ApplyResult> {
  const plan = await planTermination(sb, scope, { today: opts.today, actor: opts.actor })
  if (plan.blocked) throw new Error(plan.blocked)
  const today = plan.today
  const reason = opts.reason?.trim() || null
  const j = emptyJournal()
  const nowIso = nowIsoSv()

  const primary = plan.targets[0]
  const { data: run, error: runErr } = await sb
    .from('contract_terminations')
    .insert([
      {
        scope_kind: scope.kind,
        contract_id: scope.kind === 'organization' ? null : scope.contractId,
        customer_id: scope.kind === 'organization' ? scope.customerIds[0] ?? null : primary?.ownerCustomerId ?? null,
        site_customer_id: scope.kind === 'site' ? scope.siteCustomerId : null,
        last_day: plan.lastDay,
        reason,
        plan: plan as unknown as Record<string, unknown>,
        journal: j as unknown as Record<string, unknown>,
        created_by: opts.actor.userId,
        created_by_name: opts.actor.name,
      },
    ])
    .select('id')
    .single()
  if (runErr || !run) throw new Error(`Kunde inte starta uppsägningen: ${runErr?.message ?? 'tomt svar'}`)
  const terminationId = (run as { id: string }).id
  const saveJournal = async () => {
    const { error } = await sb.from('contract_terminations').update({ journal: j }).eq('id', terminationId)
    if (error) console.error('[avetablering] Journalen kunde inte sparas:', error.message)
  }

  try {
    // 1. Avtalsraderna (avtal och organisation), eller enhetens rad (enhet)
    if (scope.kind !== 'site') {
      for (const t of plan.targets) {
        if (!t.contractId) continue
        const c = await loadContract(sb, t.contractId)
        if (!c) continue
        const alreadyPassed = t.lastDay < today
        const after: Record<string, unknown> = {
          terminated_at: nowIso,
          effective_end_date: t.lastDay,
          termination_reason: reason,
          ...(alreadyPassed ? { status: 'ended', billing_active: false } : {}),
        }
        const before: Record<string, unknown> = {
          terminated_at: c.terminated_at, effective_end_date: c.effective_end_date, termination_reason: c.termination_reason,
          ...(alreadyPassed ? { status: c.status, billing_active: c.billing_active } : {}),
        }
        const { error } = await sb.from('contracts').update({ ...after, updated_at: new Date().toISOString() }).eq('id', c.id)
        if (error) throw new Error(`Kunde inte säga upp avtalet: ${error.message}`)
        j.contracts.push({ id: c.id, before, after })

        // Omfattningen stängs på sista dagen (rader raderas aldrig)
        const { data: open } = await sb.from('contract_sites').select('id').eq('contract_id', c.id).is('active_to', null)
        const ids = ((open ?? []) as { id: string }[]).map((r) => r.id)
        if (ids.length > 0) {
          const { error: sErr } = await sb.from('contract_sites').update({ active_to: t.lastDay }).in('id', ids)
          if (sErr) j.warnings.push(`Omfattningen kunde inte stängas: ${sErr.message}`)
          else for (const id of ids) j.contract_sites.push({ id, before: { active_to: null }, after: { active_to: t.lastDay } })
        }
      }
    } else if (plan.site?.siteRowId) {
      const { error } = await sb.from('contract_sites').update({ active_to: plan.lastDay }).eq('id', plan.site.siteRowId).is('active_to', null)
      if (error) throw new Error(`Kunde inte säga upp enheten: ${error.message}`)
      j.contract_sites.push({ id: plan.site.siteRowId, before: { active_to: null }, after: { active_to: plan.lastDay } })
      if (plan.site.endsPart && plan.site.partId) {
        const { error: pErr } = await sb.from('contract_parts').update({ active_to: plan.lastDay }).eq('id', plan.site.partId).is('active_to', null)
        if (pErr) j.warnings.push(`Delen kunde inte avslutas: ${pErr.message}`)
        else j.contract_parts.push({ id: plan.site.partId, before: { active_to: null }, after: { active_to: plan.lastDay } })
      }
    }
    await saveJournal()

    // 2. Kundfälten: organisationen alltid, ett avtal bara när det var kundens sista levande
    const customerIds: string[] = []
    if (scope.kind === 'organization') customerIds.push(...scope.customerIds)
    else if (scope.kind === 'contract' && primary?.ownerCustomerId) {
      const { data: others } = await sb
        .from('contracts')
        .select('id, status, terminated_at, effective_end_date, contract_end_date')
        .eq('customer_id', primary.ownerCustomerId)
        .in('status', ['signed', 'active'])
        .neq('id', scope.contractId)
      const anyLive = ((others ?? []) as ContractRow[]).some((c) => isLive(c, today) && !c.terminated_at)
      if (!anyLive) customerIds.push(primary.ownerCustomerId)
    }
    if (customerIds.length > 0) {
      const customers = await loadCustomers(sb, customerIds)
      const alreadyPassed = plan.lastDay < today
      for (const id of customerIds) {
        const cu = customers.get(id)
        if (!cu) continue
        const after: Record<string, unknown> = {
          terminated_at: nowIso,
          effective_end_date: plan.lastDay,
          termination_reason: reason,
          contract_status: 'terminated',
          ...(alreadyPassed ? { billing_active: false } : {}),
        }
        const before: Record<string, unknown> = {
          terminated_at: cu.terminated_at, effective_end_date: cu.effective_end_date, termination_reason: cu.termination_reason,
          contract_status: cu.contract_status, ...(alreadyPassed ? { billing_active: cu.billing_active } : {}),
        }
        const { error } = await sb.from('customers').update(after).eq('id', id)
        if (error) j.warnings.push(`Kundfälten kunde inte synkas för ${unitName(cu)}: ${error.message}`)
        else j.customers.push({ id, before, after })
      }
    }
    await saveJournal()

    // 3. Ärenden efter sista dagen: status Borttaget. Kontrollbesöken avbokas av
    //    databasens trigger (stall_in_kontrollrunda_vid_borttagning); deras
    //    status före sparas här så att Ångra kan boka om dem.
    const removeIds = plan.casesRemoved.map((c) => c.id)
    for (let i = 0; i < removeIds.length; i += 100) {
      const chunk = removeIds.slice(i, i + 100)
      const { data: sess } = await sb.from('station_inspection_sessions').select('id, status').in('case_id', chunk).in('status', ['scheduled', 'in_progress'])
      for (const s of (sess ?? []) as { id: string; status: string }[]) j.sessions.push({ id: s.id, before: { status: s.status } })
    }
    for (const c of plan.casesRemoved) {
      const { data, error } = await sb.from('cases').update({ status: 'Borttaget' }).eq('id', c.id).not('status', 'in', '("Avslutat","Borttaget")').select('id')
      if (error) j.warnings.push(`${c.case_number ?? c.id} kunde inte tas bort: ${error.message}`)
      else if ((data ?? []).length > 0) j.cases.push({ id: c.id, before: { status: c.status } })
    }
    // Fristående kontrollbesök utan ärende efter sista dagen
    const units = [...new Set(plan.targets.flatMap((t) => t.units.map((u) => u.id)))].filter((u) => scope.kind !== 'site' || u === scope.siteCustomerId)
    if (units.length > 0) {
      const { data: orphans } = await sb
        .from('station_inspection_sessions')
        .select('id, status')
        .in('customer_id', units)
        .is('case_id', null)
        .gt('scheduled_at', endOfDayIso(plan.lastDay))
        .in('status', ['scheduled', 'in_progress'])
      const oids = ((orphans ?? []) as { id: string; status: string }[])
      if (oids.length > 0) {
        const { error } = await sb.from('station_inspection_sessions').update({ status: 'cancelled' }).in('id', oids.map((o) => o.id))
        if (!error) for (const o of oids) j.sessions.push({ id: o.id, before: { status: o.status } })
      }
    }
    await saveJournal()

    // 4. Scheman pausas (allt som behövs är redan utlagt)
    for (const s of plan.schedulesPaused) {
      const { data, error } = await sb.from('recurring_schedules').update({ status: 'paused', updated_at: new Date().toISOString() }).eq('id', s.id).eq('status', 'active').select('id')
      if (!error && (data ?? []).length > 0) j.schedules.push({ id: s.id, before: { status: 'active' } })
    }
    await saveJournal()

    // 4b. Kontroller för tilläggen som löper längre än avtalet, med schemats
    //     frekvens fram till tilläggens avetablering
    const addonControls = plan.addonControls ?? []
    if (addonControls.length > 0) {
      const { data: svc } = await sb.from('services').select('id').eq('name', SCHEDULED_CASE_SERVICE_NAME).eq('is_active', true).maybeSingle()
      const serviceId = (svc as { id: string } | null)?.id ?? null
      const contacts = await loadCustomers(sb, addonControls.map((c) => c.unitCustomerId))
      for (const c of addonControls) {
        const res = await createAddonControl(sb, c, { serviceId, customer: contacts.get(c.unitCustomerId) })
        j.addon_control_case_ids.push(res.caseId)
        if (res.sessionId) j.addon_control_session_ids.push(res.sessionId)
        else j.warnings.push(`Kontrollen för tilläggen ${c.date} fick inget kontrollbesök. Lägg till det från ärendet.`)
      }
      await saveJournal()
    }

    // 5. Avetableringarna
    const created: ApplyResult['createdDecommissions'] = []
    const customers = await loadCustomers(sb, plan.decommissions.map((d) => d.unitCustomerId))
    for (const d of plan.decommissions) {
      const stations = await stationsOnUnit(sb, d.unitCustomerId)
      const ids = new Set(d.addonStations.map((a) => a.id))
      const inScope = stations.filter((s) => (s.is_addon ? ids.has(s.id) : d.includesContractStations))
      const res = await createDecommission(sb, d, {
        terminationId,
        lastDay: plan.targets.find((t) => t.contractId === d.contractId)?.lastDay ?? plan.lastDay,
        customer: customers.get(d.unitCustomerId),
        outdoor: inScope.filter((s) => !s.indoor).length,
        indoor: inScope.filter((s) => s.indoor).length,
      })
      j.decommission_case_ids.push(res.caseId)
      if (res.sessionId) j.decommission_session_ids.push(res.sessionId)
      if (res.billingItemId) j.decommission_billing_item_ids.push(res.billingItemId)
      created.push({ caseId: res.caseId, date: d.date, unitName: d.unitName })
      await saveJournal()
    }

    // 6. Händelse på avtalet
    const contractIdForEvent = scope.kind === 'organization' ? null : scope.contractId
    const eventContracts = contractIdForEvent ? [contractIdForEvent] : plan.targets.map((t) => t.contractId).filter((x): x is string => !!x)
    for (const cid of eventContracts) {
      const title = scope.kind === 'site' ? `Enhet uppsagd: ${plan.targets[0]?.units[0]?.name ?? ''}`.trim() : 'Avtalet uppsagt'
      const detail = [
        reason,
        `Gäller t.o.m. ${plan.lastDay}`,
        j.schedules.length > 0 ? `${j.schedules.length} schema pausade` : null,
        j.cases.length > 0 ? `${j.cases.length} besök efter slutdatumet borttagna` : null,
        j.addon_control_case_ids.length > 0 ? `${j.addon_control_case_ids.length} kontroller utlagda för tilläggen` : null,
        created.length > 0 ? `Avetablering ${created.map((c) => c.date).join(', ')}` : 'Ingen avetablering (inga utplacerade avtalsstationer)',
      ].filter(Boolean).join(' · ')
      await sb.from('contract_events').insert({ contract_id: cid, event_type: 'other', title, detail, metadata: { termination_id: terminationId }, created_by_name: opts.actor.name })
    }

    j.warnings.push(...plan.warnings)
    await saveJournal()
    return { terminationId, plan, createdDecommissions: created, removedCases: j.cases.length, pausedSchedules: j.schedules.length, addonControlCaseIds: j.addon_control_case_ids, warnings: j.warnings }
  } catch (err) {
    // Det som hann göras finns i journalen: ångra det direkt så att inget halvt ligger kvar
    await saveJournal()
    try {
      await undoTermination(sb, { terminationId }, { ...opts.actor, name: `${opts.actor.name ?? 'System'} (avbruten uppsägning)` })
    } catch (undoErr) {
      console.error('[avetablering] Kunde inte backa den avbrutna uppsägningen:', undoErr)
    }
    throw err
  }
}

// ─── Ångra ───

export type UndoTarget =
  | { terminationId: string }
  | { contractId: string; siteCustomerId?: string | null }
  | { customerId: string }

export interface UndoResult {
  found: boolean
  terminationId: string | null
  restoredCases: number
  removedDecommissions: number
  /** Tilläggens kontroller som togs bort */
  removedAddonControls: number
  resumedSchedules: number
  warnings: string[]
  /** Enhetens premieändring vid uppsägningen, så att webben kan backa premiesteget */
  site: SitePlan | null
}

async function findOpenTermination(sb: SB, t: UndoTarget): Promise<{ id: string; journal: Journal; scope_kind: string; contract_id: string | null; last_day: string; plan: TerminationPlan | null } | null> {
  let q = sb.from('contract_terminations').select('id, journal, scope_kind, contract_id, last_day, plan').is('undone_at', null).order('created_at', { ascending: false }).limit(1)
  if ('terminationId' in t) q = q.eq('id', t.terminationId)
  else if ('contractId' in t) {
    q = q.eq('contract_id', t.contractId)
    q = t.siteCustomerId ? q.eq('scope_kind', 'site').eq('site_customer_id', t.siteCustomerId) : q.eq('scope_kind', 'contract')
  } else q = q.eq('customer_id', t.customerId).eq('scope_kind', 'organization')
  let { data, error } = await q.maybeSingle()
  // Ett avtal som sades upp med hela organisationen (kundlistan) har ingen egen
  // rad: ångra på avtalet ångrar då organisationens uppsägning.
  if (!error && !data && 'contractId' in t && !t.siteCustomerId) {
    ;({ data, error } = await sb
      .from('contract_terminations')
      .select('id, journal, scope_kind, contract_id, last_day, plan')
      .is('undone_at', null)
      .eq('scope_kind', 'organization')
      .contains('journal', { contracts: [{ id: t.contractId }] })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle())
  }
  if (error) throw new Error(`Kunde inte läsa uppsägningen: ${error.message}`)
  if (!data) return null
  const row = data as { id: string; journal: Partial<Journal>; scope_kind: string; contract_id: string | null; last_day: string; plan: TerminationPlan | null }
  return { ...row, journal: { ...emptyJournal(), ...row.journal } }
}

/**
 * Ångra en uppsägning ur journalen. Varje rad återställs bara om den
 * fortfarande har uppsägningens värde. Avetableringarna får status Borttaget
 * (raderas aldrig), deras tjänst 133-rad makuleras.
 */
export async function undoTermination(sb: SB, target: UndoTarget, actor: Actor): Promise<UndoResult> {
  const run = await findOpenTermination(sb, target)
  if (!run) return { found: false, terminationId: null, restoredCases: 0, removedDecommissions: 0, removedAddonControls: 0, resumedSchedules: 0, warnings: [], site: null }
  const j = run.journal
  const warnings: string[] = []

  // Avetableringarna bort. Har teknikern hunnit avsluta en rörs den inte.
  let removedDecommissions = 0
  for (const id of j.decommission_case_ids) {
    const { data, error } = await sb.from('cases').update({ status: 'Borttaget' }).eq('id', id).not('status', 'in', '("Avslutat","Borttaget")').select('id')
    if (error) warnings.push(`Avetableringen ${id} kunde inte tas bort: ${error.message}`)
    else if ((data ?? []).length > 0) removedDecommissions++
    else warnings.push('En avetablering var redan avslutad och ligger kvar.')
  }
  if (j.decommission_billing_item_ids.length > 0) {
    await sb.from('case_billing_items').update({ status: 'cancelled' }).in('id', j.decommission_billing_item_ids).eq('status', 'pending')
  }
  if (j.decommission_session_ids.length > 0) {
    await sb.from('station_inspection_sessions').update({ status: 'cancelled' }).in('id', j.decommission_session_ids).in('status', ['scheduled', 'in_progress'])
  }

  // Tilläggens kontroller bort (schemat återupptas nedan och lägger ut sina
  // egna). Utförda kontroller ligger kvar.
  let removedAddonControls = 0
  for (const id of j.addon_control_case_ids) {
    const { data, error } = await sb.from('cases').update({ status: 'Borttaget' }).eq('id', id).not('status', 'in', '("Avslutat","Borttaget")').select('id')
    if (error) warnings.push(`Kontrollen ${id} för tilläggen kunde inte tas bort: ${error.message}`)
    else if ((data ?? []).length > 0) removedAddonControls++
    else warnings.push('En kontroll för tilläggen var redan utförd och ligger kvar.')
  }
  if (j.addon_control_session_ids.length > 0) {
    await sb.from('station_inspection_sessions').update({ status: 'cancelled' }).in('id', j.addon_control_session_ids).in('status', ['scheduled', 'in_progress'])
  }

  // Borttagna ärenden tillbaka (bara de som fortfarande är borttagna)
  let restoredCases = 0
  for (const c of j.cases) {
    const { data, error } = await sb.from('cases').update({ status: c.before.status ?? 'Bokad' }).eq('id', c.id).eq('status', 'Borttaget').select('id')
    if (error) warnings.push(`Ärendet ${c.id} kunde inte återställas: ${error.message}`)
    else restoredCases += (data ?? []).length
  }
  // Kontrollbesöken bokas om
  for (const s of j.sessions) {
    await sb.from('station_inspection_sessions').update({ status: s.before.status }).eq('id', s.id).eq('status', 'cancelled')
  }
  // Scheman återupptas
  let resumedSchedules = 0
  for (const s of j.schedules) {
    const { data } = await sb.from('recurring_schedules').update({ status: s.before.status, updated_at: new Date().toISOString() }).eq('id', s.id).eq('status', 'paused').select('id')
    resumedSchedules += (data ?? []).length
  }
  // Omfattning och delar öppnas
  for (const s of j.contract_sites) {
    await sb.from('contract_sites').update({ active_to: s.before.active_to }).eq('id', s.id).eq('active_to', s.after.active_to)
  }
  for (const p of j.contract_parts) {
    await sb.from('contract_parts').update({ active_to: p.before.active_to }).eq('id', p.id).eq('active_to', p.after.active_to)
  }
  // Avtalen och kunderna tillbaka till värdena före
  for (const c of j.contracts) {
    const { data: cur } = await sb.from('contracts').select('effective_end_date, terminated_at').eq('id', c.id).maybeSingle()
    const row = cur as { effective_end_date: string | null; terminated_at: string | null } | null
    if (row && row.effective_end_date === c.after.effective_end_date) {
      const { error } = await sb.from('contracts').update({ ...c.before, updated_at: new Date().toISOString() }).eq('id', c.id)
      if (error) warnings.push(`Avtalet kunde inte återställas: ${error.message}`)
    } else warnings.push('Avtalets slutdatum har ändrats efter uppsägningen och rördes inte.')
  }
  for (const c of j.customers) {
    const { data: cur } = await sb.from('customers').select('effective_end_date').eq('id', c.id).maybeSingle()
    if ((cur as { effective_end_date: string | null } | null)?.effective_end_date === c.after.effective_end_date) {
      const { error } = await sb.from('customers').update(c.before).eq('id', c.id)
      if (error) warnings.push(`Kundfälten kunde inte återställas: ${error.message}`)
    }
  }

  await sb.from('contract_terminations').update({ undone_at: new Date().toISOString(), undone_by: actor.userId, undone_by_name: actor.name }).eq('id', run.id)
  const contractIds = [...new Set([run.contract_id, ...j.contracts.map((c) => c.id)].filter((x): x is string => !!x))]
  for (const cid of contractIds) {
    await sb.from('contract_events').insert({
      contract_id: cid,
      event_type: 'other',
      title: run.scope_kind === 'site' ? 'Uppsägning av enhet ångrad' : 'Uppsägning ångrad',
      detail: [
        resumedSchedules > 0 ? `${resumedSchedules} schema återupptagna` : null,
        restoredCases > 0 ? `${restoredCases} besök återställda` : null,
        removedDecommissions > 0 ? `${removedDecommissions} avetablering borttagen` : null,
        removedAddonControls > 0 ? `${removedAddonControls} kontroller för tilläggen borttagna` : null,
        'Kör om fakturagenereringen vid behov.',
      ].filter(Boolean).join(' · '),
      metadata: { termination_id: run.id },
      created_by_name: actor.name,
    })
  }
  return { found: true, terminationId: run.id, restoredCases, removedDecommissions, removedAddonControls, resumedSchedules, warnings, site: run.plan?.site ?? null }
}

// ─── Före ångra: har avetableringen börjat? ───

export interface UndoCheck {
  /** false: ingen uppsägning med journal (uppsagd före journalen) */
  found: boolean
  lastDay: string | null
  /** Avetableringar där arbetet börjat: kontrollbesöket pågår eller stationer är upphämtade eller saknade */
  started: { caseId: string; caseNumber: string | null; status: string; sessionInProgress: boolean; pickedUp: number }[]
  /** Avslutade avetableringar, de ligger kvar vid ångra */
  completed: number
}

/**
 * Läser vad ett ångra skulle möta, skriver ingenting. Webbens bekräftelseruta
 * varnar när avetableringen redan är påbörjad, eftersom upphämtade stationer
 * inte läggs tillbaka automatiskt.
 */
export async function checkUndo(sb: SB, target: UndoTarget): Promise<UndoCheck> {
  const run = await findOpenTermination(sb, target)
  if (!run) return { found: false, lastDay: null, started: [], completed: 0 }
  const ids = run.journal.decommission_case_ids
  const out: UndoCheck = { found: true, lastDay: run.last_day, started: [], completed: 0 }
  if (ids.length === 0) return out

  const { data: meta } = await sb.from('contract_terminations').select('created_at').eq('id', run.id).maybeSingle()
  const terminatedAt = (meta as { created_at: string } | null)?.created_at ?? '1970-01-01T00:00:00+00:00'
  const { data: cases, error } = await sb
    .from('cases')
    .select('id, case_number, status, customer_id, decommission_scope, work_started_at')
    .in('id', ids)
  if (error) throw new Error(`Kunde inte läsa avetableringarna: ${error.message}`)
  const { data: sessions } = await sb.from('station_inspection_sessions').select('case_id, status, started_at').in('case_id', ids)
  const sessionOf = new Map(((sessions ?? []) as { case_id: string; status: string; started_at: string | null }[]).map((s) => [s.case_id, s]))

  for (const c of (cases ?? []) as { id: string; case_number: string | null; status: string; customer_id: string | null; decommission_scope: { includes_contract_stations?: boolean; addon_station_ids?: { id: string }[] } | null; work_started_at: string | null }[]) {
    if (c.status === 'Borttaget') continue
    if (c.status === 'Avslutat') { out.completed++; continue }
    const s = sessionOf.get(c.id)
    const since = s?.started_at ?? terminatedAt
    let pickedUp = 0
    if (c.customer_id) {
      const addonIds = new Set((c.decommission_scope?.addon_station_ids ?? []).map((a) => a.id))
      const contractToo = !!c.decommission_scope?.includes_contract_stations
      const inScope = (r: { id: string; is_addon: boolean | null }) => (r.is_addon ? addonIds.has(r.id) : contractToo)
      const { data: eq } = await sb
        .from('equipment_placements')
        .select('id, is_addon')
        .eq('customer_id', c.customer_id)
        .in('status', ['removed', 'missing'])
        .gte('status_updated_at', since)
        .range(0, 4999)
      pickedUp += ((eq ?? []) as { id: string; is_addon: boolean | null }[]).filter(inScope).length
      const { data: plans } = await sb.from('floor_plans').select('id').eq('customer_id', c.customer_id)
      const planIds = ((plans ?? []) as { id: string }[]).map((p) => p.id)
      if (planIds.length > 0) {
        const { data: ins } = await sb
          .from('indoor_stations')
          .select('id, is_addon')
          .in('floor_plan_id', planIds)
          .in('status', ['removed', 'missing'])
          .gte('status_updated_at', since)
          .range(0, 4999)
        pickedUp += ((ins ?? []) as { id: string; is_addon: boolean | null }[]).filter(inScope).length
      }
    }
    const sessionInProgress = s?.status === 'in_progress'
    if (sessionInProgress || pickedUp > 0) {
      out.started.push({ caseId: c.id, caseNumber: c.case_number, status: c.status, sessionInProgress, pickedUp })
    }
  }
  return out
}

// ─── Nattjobbet ───

export interface SyncResult {
  checked: number
  created: { terminationId: string; caseId: string; unit: string; date: string }[]
  removed: { terminationId: string; caseId: string }[]
}

/**
 * Varje natt fram till sista dagen: placeras avtalsstationer ut efter
 * uppsägningen skapas avetableringen, hämtas alla upp före datumet tas den
 * bort. Gäller uppsägningar gjorda med journal (contract_terminations).
 */
export async function syncOpenTerminations(sb: SB, opts: { today?: string; dryRun?: boolean } = {}): Promise<SyncResult> {
  const today = opts.today ?? todaySv()
  const { data: runs, error } = await sb
    .from('contract_terminations')
    .select('id, scope_kind, contract_id, site_customer_id, last_day, plan, journal')
    .is('undone_at', null)
    .gte('last_day', today)
  if (error) throw new Error(`Kunde inte läsa uppsägningarna: ${error.message}`)
  const result: SyncResult = { checked: 0, created: [], removed: [] }
  for (const r of (runs ?? []) as { id: string; scope_kind: string; contract_id: string | null; site_customer_id: string | null; last_day: string; plan: TerminationPlan; journal: Partial<Journal> }[]) {
    result.checked++
    const j: Journal = { ...emptyJournal(), ...r.journal }
    const targets = r.plan?.targets ?? []
    for (const t of targets) {
      for (const u of t.units) {
        if (r.scope_kind === 'site' && u.id !== r.site_customer_id) continue
        const stations = await stationsOnUnit(sb, u.id)
        const contractCount = stations.filter((s) => !s.is_addon).length
        const { data: open } = await sb
          .from('cases')
          .select('id, status, decommission_scope, work_started_at')
          .eq('customer_id', u.id)
          .eq('service_type', DECOMMISSION_SERVICE_TYPE)
          .not('status', 'in', '("Avslutat","Borttaget")')
        const openRows = (open ?? []) as { id: string; status: string; decommission_scope: { includes_contract_stations?: boolean; addon_station_ids?: { id: string }[] } | null; work_started_at: string | null }[]
        const contractDecomm = openRows.find((x) => x.decommission_scope?.includes_contract_stations)
        if (contractCount > 0 && !contractDecomm) {
          if (opts.dryRun) {
            result.created.push({ terminationId: r.id, caseId: '(torrkörning)', unit: u.name, date: firstWorkdayAfter(t.lastDay) })
            continue
          }
          const tech = await technicianForUnit(sb, u.id, t.contractId)
          const busy = tech.id ? await bookingsFor(sb, tech.id, endOfDayIso(t.lastDay), endOfDayIso(addDaysIso(t.lastDay, 75)), new Set()) : []
          const absences = tech.id ? await absencesFor(sb, tech.id, endOfDayIso(t.lastDay), endOfDayIso(addDaysIso(t.lastDay, 75))) : []
          const slot = findDecommissionSlot({ afterDate: t.lastDay, durationMinutes: tech.durationMinutes, preferredTime: tech.preferredTime, workSchedule: tech.workSchedule, absences, bookings: busy, toInstant })
          const { data: c } = t.contractId ? await sb.from('contracts').select('decommission_fee').eq('id', t.contractId).maybeSingle() : { data: null }
          const customers = await loadCustomers(sb, [u.id])
          const d: PlannedDecommission = {
            unitCustomerId: u.id, unitName: u.name, contractId: t.contractId, date: slot.date, startIso: isoSv(slot.start), endIso: isoSv(slot.end),
            technicianId: tech.id, technicianName: tech.name, conflictFree: slot.conflictFree, includesContractStations: true,
            contractStationCount: contractCount, addonStations: [], addonsPaidThrough: null,
            price: Number((c as { decommission_fee: number | null } | null)?.decommission_fee ?? 0) || 0,
          }
          const res = await createDecommission(sb, d, { terminationId: r.id, lastDay: t.lastDay, customer: customers.get(u.id), outdoor: stations.filter((s) => !s.is_addon && !s.indoor).length, indoor: stations.filter((s) => !s.is_addon && s.indoor).length })
          j.decommission_case_ids.push(res.caseId)
          if (res.sessionId) j.decommission_session_ids.push(res.sessionId)
          if (res.billingItemId) j.decommission_billing_item_ids.push(res.billingItemId)
          result.created.push({ terminationId: r.id, caseId: res.caseId, unit: u.name, date: slot.date })
        }
        // Allt upphämtat före datumet: avetableringen behövs inte (bara om arbetet inte startat)
        for (const o of openRows) {
          const addonIds = new Set((o.decommission_scope?.addon_station_ids ?? []).map((a) => a.id))
          const remaining = stations.filter((s) => (s.is_addon ? addonIds.has(s.id) : !!o.decommission_scope?.includes_contract_stations)).length
          if (remaining === 0 && !o.work_started_at && o.status === 'Bokad') {
            if (!opts.dryRun) await sb.from('cases').update({ status: 'Borttaget' }).eq('id', o.id).eq('status', 'Bokad')
            result.removed.push({ terminationId: r.id, caseId: o.id })
          }
        }
      }
    }
    if (!opts.dryRun) await sb.from('contract_terminations').update({ journal: j }).eq('id', r.id)
  }
  return result
}
