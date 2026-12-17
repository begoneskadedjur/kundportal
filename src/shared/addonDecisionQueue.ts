// src/shared/addonDecisionQueue.ts
// Tillägg att besluta (3.161.0): raderna ur addon_decision_queue (en per enhet
// och avtal) och det som räknas ur dem. Ren modul utan DB, delas av
// Faktureringen, klockan, koordinatorns startsida och cronen
// addon-decision-reminder så att de aldrig säger olika.
//
// - Åldern räknas i svenska arbetsdagar från utsättningen (första
//   markeringen): gul från 1, röd från 5. Dag 2 går påminnelsemejlet, dag 5
//   syns rutan på koordinatorns startsida.
// - Beloppet är det beslutsrutan visar under "Så faktureras det" med vanliga
//   regler: per station från utsättningsdagen till dagen före avtalets nästa
//   periodstart (addonEconomics.timelineForProposal), stationer per månad för
//   sig. Ingen egen periodmatte här.

import { addDaysIso, timelineForProposal } from './addonEconomics'
import { isSwedishWorkday } from '../utils/swedishHolidays'
import { buildWorkItemLink } from './contractWorkItems'

/** Påminnelsemejlet går när så många arbetsdagar har gått */
export const ADDON_REMINDER_WORKDAYS = 2
/** Koordinatorns startsida visar rutan från så många arbetsdagar */
export const ADDON_ESCALATE_WORKDAYS = 5

export interface AddonQueueType {
  station_type_id: string | null
  name: string
  model: 'per_year' | 'per_month'
  count: number
  /** Årspris per station ur kundens prislista (samma uppslag som beslutsrutan), null = saknas */
  annual_each: number | null
  /** Första dagen perioden räknas från (addon_effective_from, annars utsättningsdagen) */
  start_day: string | null
  outdoor_ids: string[]
  indoor_ids: string[]
}

export interface AddonQueueCase {
  case_id: string
  case_number: string | null
  open: boolean
}

export interface AddonQueueRow {
  root_customer_id: string
  root_name: string
  organization_id: string | null
  unit_id: string
  unit_name: string
  contract_id: string
  contract_name: string
  contract_annual_value: number | null
  station_count: number
  annual_kr: number
  marked_at: string | null
  /** Utsättningen (första markeringen), svensk kalenderdag */
  marked_day: string | null
  next_period_start: string | null
  types: AddonQueueType[]
  cases: AddonQueueCase[]
  technicians: { id: string; name: string }[]
  /** Faktureringsansvariga, kommaseparerat */
  approvers: string | null
}

const num = (v: unknown): number => (v == null || v === '' ? 0 : Number(v))
const numOrNull = (v: unknown): number | null => (v == null || v === '' ? null : Number(v))
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/** Raden som den kommer från RPC:n (numeric som text, jsonb som objekt) */
export function normalizeQueueRow(raw: Record<string, unknown>): AddonQueueRow {
  return {
    root_customer_id: String(raw.root_customer_id),
    root_name: String(raw.root_name ?? 'Kund'),
    organization_id: (raw.organization_id as string | null) ?? null,
    unit_id: String(raw.unit_id),
    unit_name: String(raw.unit_name ?? 'Enhet'),
    contract_id: String(raw.contract_id),
    contract_name: String(raw.contract_name ?? 'Avtal'),
    contract_annual_value: numOrNull(raw.contract_annual_value),
    station_count: num(raw.station_count),
    annual_kr: num(raw.annual_kr),
    marked_at: (raw.marked_at as string | null) ?? null,
    marked_day: raw.marked_day ? String(raw.marked_day).slice(0, 10) : null,
    next_period_start: raw.next_period_start ? String(raw.next_period_start).slice(0, 10) : null,
    types: arr<Record<string, unknown>>(raw.types).map((t) => ({
      station_type_id: (t.station_type_id as string | null) ?? null,
      name: String(t.name ?? 'Station'),
      model: t.model === 'per_month' ? 'per_month' : 'per_year',
      count: num(t.count),
      annual_each: numOrNull(t.annual_each),
      start_day: t.start_day ? String(t.start_day).slice(0, 10) : null,
      outdoor_ids: arr<string>(t.outdoor_ids),
      indoor_ids: arr<string>(t.indoor_ids),
    })),
    cases: arr<Record<string, unknown>>(raw.cases).map((c) => ({
      case_id: String(c.case_id),
      case_number: (c.case_number as string | null) ?? null,
      open: !!c.open,
    })),
    technicians: arr<Record<string, unknown>>(raw.technicians).map((t) => ({ id: String(t.id), name: String(t.name ?? '') })),
    approvers: (raw.approvers as string | null) ?? null,
  }
}

// ─── Ålder i arbetsdagar ─────────────────────────────────────────────────

function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

/**
 * Svenska arbetsdagar efter fromDay till och med today (helger och röda
 * dagar räknas inte). Utsatt måndag: tisdag = 1, onsdag = 2. Utsatt en
 * lördag: måndag = 1. Samma dag eller tidigare = 0.
 */
export function workdaysSince(fromDay: string | null, today: string): number {
  if (!fromDay || fromDay >= today) return 0
  let n = 0
  let cur = addDaysIso(fromDay, 1)
  // Säkerhetsgräns: ett år räcker gott för en lista som ska vara tom
  for (let i = 0; i < 400 && cur <= today; i++) {
    if (isSwedishWorkday(parseDay(cur))) n++
    cur = addDaysIso(cur, 1)
  }
  return n
}

export type AddonAgeTone = 'grey' | 'yellow' | 'red'

/** Gul från 1 arbetsdag, röd från 5 */
export function addonAgeTone(workdays: number): AddonAgeTone {
  if (workdays >= ADDON_ESCALATE_WORKDAYS) return 'red'
  if (workdays >= 1) return 'yellow'
  return 'grey'
}

export function workdaysText(n: number): string {
  if (n <= 0) return 'Utsatt i dag'
  return `${n} ${n === 1 ? 'arbetsdag' : 'arbetsdagar'}`
}

// ─── Beloppet ────────────────────────────────────────────────────────────

export interface AddonDecisionInvoice {
  /** Det som faktureras vid beslutet, exkl. moms (per år-stationerna, pro rata) */
  total: number
  /** Perioden: från första utsättningsdagen till dagen före nästa periodstart */
  from: string | null
  to: string | null
  /** Stationerna per år enligt prislistan */
  perYear: number
  /** Stationer per månad (för sig, som i beslutsrutan) */
  monthly: { name: string; count: number; perMonth: number }[]
  /** Pris saknas på någon typ: beloppet är inte komplett */
  missingPrice: boolean
  /** Ärenden som fortfarande är öppna: beloppet läggs på ärendet i stället */
  openCases: string[]
}

/**
 * Beloppet som fakturan blir vid beslut med förvalet (tillägg utöver avtalet,
 * vanliga regler). Samma uträkning som "Så faktureras det" i beslutsrutan.
 */
export function addonDecisionInvoice(row: AddonQueueRow, today: string): AddonDecisionInvoice {
  let total = 0
  let perYear = 0
  let from: string | null = null
  let missingPrice = false
  const monthly: AddonDecisionInvoice['monthly'] = []
  const nextStart = row.next_period_start
  for (const t of row.types) {
    const p = t.annual_each ?? 0
    if (!(p > 0)) {
      missingPrice = true
      continue
    }
    perYear += p * t.count
    const start = t.start_day ?? today
    if (!from || start < from) from = start
    if (t.model === 'per_month') {
      monthly.push({ name: t.name, count: t.count, perMonth: Math.round((p / 12) * 100) / 100 })
      continue
    }
    if (!nextStart) continue
    total += timelineForProposal({ fromDate: start, startDate: nextStart, perUnitAnnual: p, quantityNow: t.count, unit: 'station', model: 'per_year' }).totalNow
  }
  return {
    total: Math.round(total * 100) / 100,
    from,
    to: nextStart ? addDaysIso(nextStart, -1) : null,
    perYear: Math.round(perYear * 100) / 100,
    monthly,
    missingPrice,
    openCases: row.cases.filter((c) => c.open && c.case_number).map((c) => c.case_number as string),
  }
}

// ─── Texter ──────────────────────────────────────────────────────────────

/** "Mekanisk fälla" i plural: "mekaniska fällor". Okända ord lämnas. */
export function stationTypePlural(name: string): string {
  return name
    .split(' ')
    .map((w) => {
      const lower = w.slice(1) === w.slice(1).toLowerCase() ? w.toLowerCase() : w
      if (/fälla$/i.test(lower)) return lower.replace(/fälla$/i, 'fällor')
      if (/station$/i.test(lower)) return lower.replace(/station$/i, 'stationer')
      if (/isk$/i.test(lower)) return `${lower}a`
      return lower
    })
    .join(' ')
}

/** "5 mekaniska fällor, 2 plåtstationer" */
export function stationsText(types: Pick<AddonQueueType, 'name' | 'count'>[]): string {
  return types
    .map((t) => {
      const word = t.count === 1 ? stationTypeSingular(t.name) : stationTypePlural(t.name)
      return `${t.count} ${word}`
    })
    .join(', ')
}

function stationTypeSingular(name: string): string {
  return name
    .split(' ')
    .map((w) => (w.slice(1) === w.slice(1).toLowerCase() ? w.toLowerCase() : w))
    .join(' ')
}

/** "N tilläggsstationer" / "1 tilläggsstation" */
export function addonStationsCount(n: number): string {
  return `${n} ${n === 1 ? 'tilläggsstation' : 'tilläggsstationer'}`
}

/** Initialerna för teknikerns cirkel: "Liam Norman" → "LN" */
export function nameInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0][0] ?? ''
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : ''
  return `${first}${last}`.toUpperCase()
}

/** Kund · enhet (enheten utelämnas när den är kunden själv) */
export function customerUnitText(row: Pick<AddonQueueRow, 'root_name' | 'unit_name' | 'root_customer_id' | 'unit_id'>): string {
  return row.unit_id === row.root_customer_id || row.unit_name === row.root_name ? row.root_name : `${row.root_name} · ${row.unit_name}`
}

/** "12 345 kr" (svenska tusentalsavgränsare, hela kronor) */
export function krText(n: number): string {
  return `${Math.round(n).toLocaleString('sv-SE')} kr`
}

// ─── Kunder för startsidan och mejlet ────────────────────────────────────

export interface AddonQueueCustomer {
  rootId: string
  name: string
  rows: AddonQueueRow[]
  stations: number
  /** Äldsta radens arbetsdagar */
  workdays: number
  amount: number
}

/** Raderna per kund (huvudkontor), äldst först */
export function groupQueueByCustomer(rows: AddonQueueRow[], today: string): AddonQueueCustomer[] {
  const map = new Map<string, AddonQueueCustomer>()
  for (const r of rows) {
    const c = map.get(r.root_customer_id) ?? { rootId: r.root_customer_id, name: r.root_name, rows: [], stations: 0, workdays: 0, amount: 0 }
    c.rows.push(r)
    c.stations += r.station_count
    c.workdays = Math.max(c.workdays, workdaysSince(r.marked_day, today))
    c.amount += addonDecisionInvoice(r, today).total
    map.set(r.root_customer_id, c)
  }
  return [...map.values()].sort((a, b) => b.workdays - a.workdays || a.name.localeCompare(b.name, 'sv'))
}

/** Länken som öppnar beslutsrutan i kundkortet (samma som arbetslistans addon_decide) */
export function addonDecideLink(base: string, row: Pick<AddonQueueRow, 'root_customer_id' | 'contract_id' | 'unit_id'>): string {
  return buildWorkItemLink(base, 'addon_decide', { rootId: row.root_customer_id, contractId: row.contract_id, unitId: row.unit_id })
}

/** Portalens bas för kundkortet: koordinatorn har det under sin egen portal */
export function addonDecisionBase(pathname: string): string {
  return pathname.includes('/koordinator') ? '/koordinator' : '/admin'
}

/** Notisen om tillägg att besluta (titeln från addon_pending_refresh_notifications) */
export function isAddonDecisionNotification(n: { case_type?: string | null; title?: string | null; is_read?: boolean | null }): boolean {
  return n.case_type === 'customer' && !!n.title && / att besluta · /.test(n.title)
}

// ─── Påminnelsemejlet (cronen addon-decision-reminder) ──────────────────

export interface AddonReminderEmail {
  subject: string
  /** Innehållet (läggs i baseTemplate) */
  html: string
  text: string
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Mejlet dag 2 till faktureringsansvariga: ämne "N tilläggsstationer väntar
 * på beslut · Kund", en rad per enhet med tekniker, utsättningsdag och
 * beloppet exkl. moms, och en knapp per enhet som öppnar beslutsrutan.
 * appUrl + base ger länken (base = '/admin' eller '/koordinator').
 */
export function buildAddonReminderEmail(input: {
  customerName: string
  rows: AddonQueueRow[]
  today: string
  appUrl: string
  base: string
  recipientName: string | null
}): AddonReminderEmail {
  const stations = input.rows.reduce((s, r) => s + r.station_count, 0)
  const subjectText = `${stations} ${stations === 1 ? 'tilläggsstation väntar' : 'tilläggsstationer väntar'} på beslut · ${input.customerName}`
  const blocks = input.rows.map((r) => {
    const inv = addonDecisionInvoice(r, input.today)
    const tech = r.technicians.map((t) => t.name).join(' och ') || 'okänd tekniker'
    const cases = r.cases.map((c) => c.case_number).filter(Boolean).join(', ')
    const link = `${input.appUrl}${addonDecideLink(input.base, r)}`
    return { r, inv, tech, cases, link }
  })
  const total = blocks.reduce((s, b) => s + b.inv.total, 0)
  const hej = input.recipientName ? `Hej ${esc(input.recipientName)}!` : 'Hej!'
  const html = `
    <h2 style="margin: 0 0 8px; font-size: 18px; color: #1e293b;">${hej}</h2>
    <p style="margin: 0 0 16px; font-size: 15px; color: #1e293b;">
      ${esc(subjectText)}. Fakturan skapas först när någon av er beslutar, så kunden faktureras inte förrän dess.
    </p>
    ${blocks
      .map(
        (b) => `
    <div style="margin: 0 0 16px; padding: 12px 14px; border: 1px solid #e2e8f0; border-radius: 8px;">
      <p style="margin: 0 0 4px; font-size: 15px; font-weight: 600; color: #1e293b;">${esc(b.r.unit_name)}</p>
      <p style="margin: 0 0 4px; font-size: 14px; color: #475569;">${esc(stationsText(b.r.types))}${b.cases ? ` · ${esc(b.cases)}` : ''}</p>
      <p style="margin: 0 0 4px; font-size: 14px; color: #475569;">Satta ut ${esc(b.r.marked_day ?? '')} av ${esc(b.tech)}</p>
      <p style="margin: 0 0 12px; font-size: 14px; color: #1e293b;">Faktura vid beslut: <strong>${esc(krText(b.inv.total))}</strong> exkl. moms${b.inv.perYear > 0 ? `, därefter ${esc(krText(b.inv.perYear))} per år` : ''}</p>
      <a href="${esc(b.link)}" class="button-primary" style="display: inline-block; padding: 10px 20px; background-color: #20c58f; color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 600;">Besluta</a>
    </div>`
      )
      .join('')}
    <p style="margin: 16px 0 0; font-size: 13px; color: #64748b;">
      Sammanlagt ${esc(krText(total))} exkl. moms. Tilläggen ligger också överst i Fakturering och i klockan i portalen tills de är beslutade.
    </p>`
  const text = [
    input.recipientName ? `Hej ${input.recipientName}!` : 'Hej!',
    '',
    `${subjectText}. Fakturan skapas först när någon av er beslutar.`,
    '',
    ...blocks.flatMap((b) => [
      b.r.unit_name,
      `${stationsText(b.r.types)}${b.cases ? ` · ${b.cases}` : ''}`,
      `Satta ut ${b.r.marked_day ?? ''} av ${b.tech}`,
      `Faktura vid beslut: ${krText(b.inv.total)} exkl. moms${b.inv.perYear > 0 ? `, därefter ${krText(b.inv.perYear)} per år` : ''}`,
      `Besluta: ${b.link}`,
      '',
    ]),
    `Sammanlagt ${krText(total)} exkl. moms.`,
  ].join('\n')
  return { subject: subjectText, html, text }
}
