// src/shared/avetablering.ts
// Avetablering: ärendet som hämtar tillbaka stationerna när en kund eller en
// enhet sägs upp. Ren logik utan databasanrop, delas av webben, serverfunktionen
// (api/_lib/avetablering.ts) och nattjobbet. Beslut i docs/avetablering/PLAN.md.

import { isSwedishWorkday } from '../utils/swedishHolidays'
import { generateInspectionDates } from '../utils/inspectionDateGenerator'
import type { WorkSchedule } from '../types/database'
import type { CustomFrequencyConfig, RecurringDayPattern, RecurringFrequency } from '../types/recurringSchedule'
import { addDaysIso, parseLocalDate, toLocalIsoDate } from './contractPlanner'

/** cases.service_type för avetablering. Typen saknar CHECK i databasen. */
export const DECOMMISSION_SERVICE_TYPE = 'decommission' as const

/** Tjänst 133 "Avetablering avtal". Matcha alltid på id, aldrig på namnet. */
export const DECOMMISSION_SERVICE_ID = '1cff4587-fac6-4d65-923a-3d310e0b924a'

export const DECOMMISSION_LABEL = 'Avetablering'

/** Ärendet är en avetablering (flaggan som styr allt avetableringsspecifikt). */
export function isDecommission(serviceType: string | null | undefined): boolean {
  return serviceType === DECOMMISSION_SERVICE_TYPE
}

/**
 * Ärendet är en avtalad kontroll i kontrollstatistiken. Avetableringens sista
 * kontroll räknas som en kontroll (Christian 2026-12-09): i kundportalen,
 * multisite, kundkortet och Månadens kontroller.
 */
export function countsAsControl(serviceType: string | null | undefined, status?: string | null): boolean {
  if (serviceType === 'inspection') return true
  // En avetablering som tagits bort (ångrad uppsägning) var aldrig en kontroll
  return serviceType === DECOMMISSION_SERVICE_TYPE && status !== 'Borttaget'
}

// ─── Datum ───

/** Vardag som inte är helgdag (svenska röda dagar). */
export function isWorkdayIso(iso: string): boolean {
  return isSwedishWorkday(parseLocalDate(iso))
}

/** Första vardagen EFTER datumet (aldrig samma dag). */
export function firstWorkdayAfter(iso: string): string {
  let d = addDaysIso(iso, 1)
  for (let i = 0; i < 40 && !isWorkdayIso(d); i++) d = addDaysIso(d, 1)
  return d
}

// ─── Tid i teknikerns schema ───

export interface WorkDay {
  start: string
  end: string
  active: boolean
}

export interface BusyInterval {
  /** Epoch-millisekunder */
  start: number
  end: number
}

export interface SlotInput {
  /** Sista giltiga dag. Besöket läggs tidigast första vardagen efter. */
  afterDate: string
  durationMinutes: number
  /** Schemats önskade klockslag (HH:mm). Standard 08:00. */
  preferredTime?: string | null
  /** technicians.work_schedule, nycklar monday..sunday. Null = 08:00 till 17:00 vardagar. */
  workSchedule?: Partial<Record<string, WorkDay>> | null
  /** Frånvaro som hela dagar, YYYY-MM-DD till och med. */
  absences?: { from: string; to: string }[]
  /** Teknikerns bokningar (ärenden och kontroller). */
  bookings: BusyInterval[]
  /** Svensk väggtid till ögonblick. Injiceras så att logiken är oberoende av serverns tidszon. */
  toInstant: (dateIso: string, hhmm: string) => number
  /** Hur många kalenderdagar framåt som prövas. */
  maxDays?: number
}

export interface DecommissionSlot {
  date: string
  start: number
  end: number
  /** false när ingen ledig tid hittades och första vardagen valdes ändå */
  conflictFree: boolean
}

const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const STEP_MIN = 30

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function fromMinutes(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

function workDayFor(iso: string, ws: SlotInput['workSchedule']): WorkDay | null {
  const key = DAY_KEYS[parseLocalDate(iso).getDay()]
  if (!ws) return key === 'saturday' || key === 'sunday' ? null : { start: '08:00', end: '17:00', active: true }
  const day = ws[key]
  return day && day.active ? day : null
}

/**
 * Första lediga tid för avetableringen: första vardagen efter sista giltiga
 * dag (inte helgdag), en dag teknikern arbetar och inte är frånvarande, och
 * en tid utan krock med något i teknikerns schema. Tider prövas från schemats
 * klockslag (eller arbetsdagens början) i steg om 30 minuter. Hittas ingen
 * ledig tid inom maxDays läggs besöket första vardagen på schemats klockslag
 * och conflictFree blir false, så att koordinatorn ser att det behöver flyttas.
 */
export function findDecommissionSlot(input: SlotInput): DecommissionSlot {
  const duration = Math.max(15, input.durationMinutes || 60)
  const preferred = input.preferredTime ? toMinutes(input.preferredTime.slice(0, 5)) : 8 * 60
  const maxDays = input.maxDays ?? 60
  const absences = input.absences ?? []
  let day = input.afterDate
  for (let i = 0; i < maxDays; i++) {
    day = addDaysIso(day, 1)
    if (!isWorkdayIso(day)) continue
    const wd = workDayFor(day, input.workSchedule)
    if (!wd) continue
    if (absences.some((a) => a.from <= day && day <= a.to)) continue
    const dayStart = toMinutes(wd.start)
    const dayEnd = toMinutes(wd.end)
    const t = preferred >= dayStart && preferred < dayEnd ? preferred : dayStart
    // Pröva från önskad tid till dagens slut, sedan från dagens början till önskad tid
    const candidates: number[] = []
    for (let m = t; m + duration <= dayEnd; m += STEP_MIN) candidates.push(m)
    for (let m = dayStart; m < t && m + duration <= dayEnd; m += STEP_MIN) candidates.push(m)
    for (const m of candidates) {
      const start = input.toInstant(day, fromMinutes(m))
      const end = start + duration * 60_000
      if (!input.bookings.some((b) => b.start < end && b.end > start)) {
        return { date: day, start, end, conflictFree: true }
      }
    }
  }
  const fallbackDay = firstWorkdayAfter(input.afterDate)
  const start = input.toInstant(fallbackDay, fromMinutes(preferred))
  return { date: fallbackDay, start, end: start + duration * 60_000, conflictFree: false }
}

// ─── Tilläggsstationer ───

export interface AddonStationInfo {
  id: string
  indoor: boolean
  /** Betald till och med (addon_station_paid_through), null = inget betalt framåt */
  paidThrough: string | null
}

export interface AddonGrouping {
  /** Hämtas vid avtalets avetablering (betalt till och med sista dagen eller kortare) */
  withContract: AddonStationInfo[]
  /** Hämtas senare, ett besök per betalt datum, sorterat på datum */
  later: { paidThrough: string; stations: AddonStationInfo[] }[]
}

/**
 * Tilläggen löper utanför avtalet (beslut 12): de hämtas först när deras
 * betalda period har löpt ut, första vardagen efter. Faller den dagen samman
 * med avtalets avetablering blir det ett besök, annars ett eget senare besök
 * per datum.
 */
export function groupAddonsByPaidThrough(addons: AddonStationInfo[], lastDay: string): AddonGrouping {
  const contractDay = firstWorkdayAfter(lastDay)
  const withContract: AddonStationInfo[] = []
  const later = new Map<string, AddonStationInfo[]>()
  for (const a of addons) {
    const pt = a.paidThrough && a.paidThrough > lastDay ? a.paidThrough : null
    if (!pt || firstWorkdayAfter(pt) === contractDay) {
      withContract.push(a)
      continue
    }
    const list = later.get(pt) ?? []
    list.push(a)
    later.set(pt, list)
  }
  return {
    withContract,
    later: [...later.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([paidThrough, stations]) => ({ paidThrough, stations })),
  }
}

// ─── Kontroller för tilläggen efter avtalets slut ───

/** Tilläggen som fortfarande är betalda en viss dag (kontrolleras den dagen). */
export function addonsControlledOn(day: string, later: AddonGrouping['later']): AddonStationInfo[] {
  return later.filter((g) => day <= g.paidThrough).flatMap((g) => g.stations)
}

/**
 * Fönstret där schemat lägger ut kontroller för tilläggen (Christian
 * 2026-12-09): tillägg som är betalda längre än avtalet kontrolleras med
 * schemats frekvens fram till sin egen avetablering. Fönstret börjar där
 * schemats utlagda kontroller slutar (generated_until, men aldrig före i dag)
 * och slutar efter den sista gruppens betalda dag (hardEnd är exklusivt, som
 * för ett uppsagt avtal). null när inga tillägg löper längre eller när
 * schemat redan har lagt ut allt.
 */
export function addonControlWindow(args: {
  later: AddonGrouping['later']
  lastDay: string
  generatedUntil: string | null
  today: string
}): { start: string; hardEnd: string } | null {
  if (args.later.length === 0) return null
  const lastPaid = args.later.reduce((m, g) => (g.paidThrough > m ? g.paidThrough : m), args.later[0].paidThrough)
  if (lastPaid <= args.lastDay) return null
  const hardEnd = addDaysIso(lastPaid, 1)
  const from = args.generatedUntil ? args.generatedUntil.slice(0, 10) : addDaysIso(args.lastDay, 1)
  const start = from > args.today ? from : args.today
  if (start >= hardEnd) return null
  return { start, hardEnd }
}

export interface AddonControlSchedule {
  frequency: RecurringFrequency
  dayPattern: RecurringDayPattern
  preferredDayOfMonth?: number | null
  preferredTime: string
  durationMinutes: number
  /** schedule_start_date, perioderna räknas härifrån */
  scheduleStart: string
  generatedUntil: string | null
  customFrequencyConfig?: CustomFrequencyConfig | null
}

export interface AddonControlDate {
  /** Svensk kalenderdag */
  day: string
  start: Date
  end: Date
  /** Tilläggen som kontrolleras (betalda den dagen) */
  stations: AddonStationInfo[]
  conflictWarning: boolean
}

const svDag = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })

/**
 * Kontrollerna schemat ska lägga ut för tilläggen efter avtalets sista dag,
 * med samma datumgenerator som nattjobbet (frekvens, dagmönster, röda dagar,
 * teknikerns arbetstid och krockar). Inga kontroller efter tilläggens sista
 * betalda dag. Perioder där en kontroll redan ligger (existingDays) hoppas
 * över, så att inget dubbleras. Varje kontroll tar de tillägg som är betalda
 * den dagen, så att varje grupp kontrolleras fram till sin avetablering.
 */
export function addonControlDates(args: {
  schedule: AddonControlSchedule
  later: AddonGrouping['later']
  lastDay: string
  today: string
  /** Dagar (svensk tid) där schemat redan har en kontroll som ligger kvar */
  existingDays: string[]
  workSchedule?: WorkSchedule | null
  absences?: { start_date: string; end_date: string }[]
  bookings?: { start: Date; end: Date }[]
  /** 'Europe/Stockholm' på servern (Vercel kör UTC). Utelämnad i webbläsaren. */
  timeZone?: string
}): AddonControlDate[] {
  const w = addonControlWindow({ later: args.later, lastDay: args.lastDay, generatedUntil: args.schedule.generatedUntil, today: args.today })
  if (!w) return []
  const s = args.schedule
  const dates = generateInspectionDates({
    frequency: s.frequency,
    dayPattern: s.dayPattern,
    preferredDayOfMonth: s.preferredDayOfMonth ?? undefined,
    preferredTime: String(s.preferredTime || '09:00').slice(0, 5),
    estimatedDurationMinutes: s.durationMinutes || 60,
    startDate: parseLocalDate(w.start),
    endDate: parseLocalDate(w.hardEnd),
    periodAnchor: parseLocalDate(s.scheduleStart.slice(0, 10)),
    hardEndDate: parseLocalDate(w.hardEnd),
    technicianWorkSchedule: args.workSchedule ?? null,
    technicianAbsences: args.absences ?? [],
    existingBookings: args.bookings ?? [],
    customFrequencyConfig: s.customFrequencyConfig ?? undefined,
    timeZone: args.timeZone,
  })
  const out: AddonControlDate[] = []
  for (const d of dates) {
    const day = svDag(d.date)
    if (day <= args.lastDay) continue
    const pStart = toLocalIsoDate(d.periodStart)
    const pEnd = toLocalIsoDate(d.periodEnd)
    if (args.existingDays.some((x) => x === day || (x >= pStart && x <= pEnd))) continue
    const stations = addonsControlledOn(day, args.later)
    if (stations.length === 0) continue
    out.push({ day, start: d.date, end: d.endDate, stations, conflictWarning: d.hasConflictWarning === true })
  }
  return out
}

// ─── Ärenden vid uppsägning ───

export interface FutureCase {
  id: string
  status: string | null
  service_type: string | null
  /** Svensk kalenderdag för besöket */
  day: string | null
}

export type CaseFate = 'untouched' | 'keep' | 'keep_for_addons' | 'remove' | 'protected'

/** Ärendetyper som är schemalagda kontroller och kan gälla tilläggsstationerna. */
const CONTROL_TYPES = new Set(['inspection', 'rondering_trafikkontoret', 'egenkontroll_trafikkontoret'])

/**
 * Vad som händer med ett ärende vid uppsägning (tabellen i planen):
 * utförda och borttagna rörs inte, bokade till och med sista dagen ligger
 * kvar, avetableringen skyddas. Efter sista dagen tas allt bort, utom
 * kontroller före tilläggens sista avetablering, som ligger kvar för
 * tilläggsstationerna.
 */
export function caseFate(c: FutureCase, lastDay: string, addonsUntil: string | null): CaseFate {
  if (isDecommission(c.service_type)) return 'protected'
  const st = (c.status ?? '').toLowerCase()
  if (st === 'avslutat' || st === 'borttaget' || st.startsWith('stängt')) return 'untouched'
  if (!c.day || c.day <= lastDay) return 'keep'
  if (addonsUntil && c.day < addonsUntil && CONTROL_TYPES.has(c.service_type ?? '')) return 'keep_for_addons'
  return 'remove'
}

// ─── Uppsägning av en enskild enhet ───

export interface SitePart {
  id: string
  pricing_model: string | null
  unit_price: number | null
  name?: string | null
}

export interface SiteTerminability {
  allowed: boolean
  /** Förklaring när knappen är gråad */
  reason: string | null
  /** Hur premien ändras per år (negativt = minskar), 0 = påverkas inte */
  premiumChangePerYear: number
  /** Delen avslutas helt (fast premie, enheten ensam i delen) */
  endsPart: boolean
}

export const SITE_IN_FIXED_PREMIUM =
  'Enheten ingår i avtalets premie. Säg upp hela avtalet, eller ändra avtalet.'

/**
 * Regeln för uppsägning av en enhet (planen, tabellen under "Uppsägning av en
 * enskild enhet"). sitesInPart = antal enheter som just nu ingår i delen
 * (eller i avtalet, när enheten saknar del), inklusive enheten själv.
 */
export function siteTerminability(args: {
  part: SitePart | null
  serviceMode: string | null
  sitesInPart: number
}): SiteTerminability {
  const { part, serviceMode, sitesInPart } = args
  if (serviceMode === 'on_demand' || part?.pricing_model === 'none') {
    return { allowed: true, reason: null, premiumChangePerYear: 0, endsPart: false }
  }
  if (part?.pricing_model === 'per_unit') {
    return { allowed: true, reason: null, premiumChangePerYear: -(Number(part.unit_price) || 0), endsPart: false }
  }
  if (part && part.pricing_model === 'fixed' && sitesInPart <= 1) {
    return { allowed: true, reason: null, premiumChangePerYear: 0, endsPart: true }
  }
  if (!part && sitesInPart <= 1) {
    return { allowed: false, reason: 'Enheten är avtalets enda. Säg upp hela avtalet.', premiumChangePerYear: 0, endsPart: false }
  }
  return { allowed: false, reason: SITE_IN_FIXED_PREMIUM, premiumChangePerYear: 0, endsPart: false }
}

// ─── Teknikerns avetablering ───

export interface DecommissionStation {
  id: string
  indoor: boolean
  status: string
  is_addon: boolean | null
}

/**
 * Station som ingår i avetableringsärendet: avtalsstationer i avtalets
 * avetablering, och tilläggsstationer som ärendet uttryckligen tar
 * (addonIds, samma dag eller tilläggens eget besök).
 */
export function stationInDecommission(
  s: Pick<DecommissionStation, 'id' | 'is_addon'>,
  scope: { includesContractStations: boolean; addonIds: string[] }
): boolean {
  if (s.is_addon === true) return scope.addonIds.includes(s.id)
  return scope.includesContractStations
}

/** "Färdig med avetablering" går bara när alla stationer i ärendet är upphämtade eller saknade. */
export function decommissionComplete(stations: Pick<DecommissionStation, 'status'>[]): boolean {
  return stations.every((s) => s.status === 'removed' || s.status === 'missing')
}

// ─── Kundportalen ───

/**
 * Rubrikens antal i Fällor och stationer. Med aktiva stationer: "(24 stationer)".
 * Utan aktiva men med upphämtade: "Inga aktiva stationer, 24 upphämtade 2027-06-07"
 * (senaste upphämtningsdagen i svensk tid). Utan några: "(0 stationer)".
 */
export function stationCountHeading(active: number, removed: { status_updated_at?: string | null }[]): string {
  if (active > 0 || removed.length === 0) return `(${active} ${active === 1 ? 'station' : 'stationer'})`
  const days = removed
    .map((r) => (r.status_updated_at ? new Date(r.status_updated_at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }) : null))
    .filter((d): d is string => !!d)
    .sort()
  const last = days[days.length - 1]
  return `Inga aktiva stationer, ${removed.length} upphämtade${last ? ` ${last}` : ''}`
}
