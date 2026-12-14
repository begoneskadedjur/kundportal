// src/services/arendeFakturaService.ts
// Rena funktioner för koordinatorns ärendelista: fakturerat belopp och
// betalstatus per ärende, "Senast ändrad" och sortering. Ingen databaskod här,
// så allt kan testas utan Supabase (se arendeFakturaService.test.ts).

import type { InvoiceStatus } from '../types/invoice'

export type ArendeTyp = 'private' | 'business' | 'contract'

/** Det urval av invoices-kolumner listan hämtar. */
export interface ArendeFakturaRad {
  case_id: string | null
  case_type: 'private' | 'business' | null
  status: InvoiceStatus | string
  subtotal: number | string | null
  total_amount: number | string | null
  due_date: string | null
}

export interface ArendeFakturaSumma {
  /** Summa exkl. moms över fakturor som inte är makulerade */
  subtotal: number
  /** Summa inkl. moms */
  total: number
  antal: number
  statusar: string[]
  /** Förfallodagar (YYYY-MM-DD) per faktura, samma ordning som statusar */
  forfallodagar: (string | null)[]
}

// Samma indelning som fakturamodalen (src/hooks/useInvoicePulse.ts). Kopieras
// hit i stället för att importeras: hooken drar in Supabase-klienten och då
// går funktionerna inte att testa rent.
const FORE_UTSKICK: ReadonlySet<string> = new Set(['draft', 'pending_approval', 'ready'])
const UTSKICKAD_OBETALD: ReadonlySet<string> = new Set(['sent', 'booked'])

/** Nyckel för ett ärende i listan: typ + id (samma uuid kan inte krocka mellan tabellerna, men var tydlig). */
export const arendeNyckel = (typ: ArendeTyp, id: string): string => `${typ}:${id}`

/**
 * Vilket ärende en faktura hör till. case_type 'private'/'business' pekar på
 * private_cases/business_cases; case_id utan case_type pekar alltid på cases
 * (adhoc- och avtalsfakturor).
 */
export function fakturaArendeNyckel(f: Pick<ArendeFakturaRad, 'case_id' | 'case_type'>): string | null {
  if (!f.case_id) return null
  const typ: ArendeTyp = f.case_type === 'private' ? 'private' : f.case_type === 'business' ? 'business' : 'contract'
  return arendeNyckel(typ, f.case_id)
}

const tal = (v: number | string | null | undefined): number => {
  const n = typeof v === 'number' ? v : v == null ? 0 : Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Summerar fakturorna per ärende. Makulerade fakturor räknas inte. */
export function aggregeraFakturor(fakturor: ArendeFakturaRad[]): Map<string, ArendeFakturaSumma> {
  const map = new Map<string, ArendeFakturaSumma>()
  for (const f of fakturor) {
    if (f.status === 'cancelled') continue
    const nyckel = fakturaArendeNyckel(f)
    if (!nyckel) continue
    let s = map.get(nyckel)
    if (!s) {
      s = { subtotal: 0, total: 0, antal: 0, statusar: [], forfallodagar: [] }
      map.set(nyckel, s)
    }
    s.subtotal += tal(f.subtotal)
    s.total += tal(f.total_amount)
    s.antal += 1
    s.statusar.push(f.status)
    s.forfallodagar.push(f.due_date ? f.due_date.slice(0, 10) : null)
  }
  return map
}

// ─── Betalstatus ─────────────────────────────────────────────────────────────

export type Betalstatus =
  | 'forfallen'
  | 'delvis_betald'
  | 'fakturerad'
  | 'ej_fakturerad'
  | 'betald'
  | 'faktureras_ej'
  | 'ingar_i_avtal'

export const BETALSTATUS_INFO: Record<Betalstatus, { text: string; farg: string; ordning: number }> = {
  // Ordningen vid sortering: det som kräver åtgärd först (förfallet, sedan
  // delbetalt och väntande betalning), därefter sådant som ska faktureras,
  // sist det som är klart eller aldrig faktureras.
  forfallen:      { text: 'Förfallen',      farg: '#ef4444', ordning: 0 },
  delvis_betald:  { text: 'Delvis betald',  farg: '#eab308', ordning: 1 },
  fakturerad:     { text: 'Fakturerad',     farg: '#3b82f6', ordning: 2 },
  ej_fakturerad:  { text: 'Ej fakturerad',  farg: '#94a3b8', ordning: 3 },
  betald:         { text: 'Betald',         farg: '#20c58f', ordning: 4 },
  faktureras_ej:  { text: 'Faktureras ej',  farg: '#64748b', ordning: 5 },
  ingar_i_avtal:  { text: 'Ingår i avtal',  farg: '#64748b', ordning: 6 },
}

/**
 * Betalstatus för ett ärende. Första regeln som matchar gäller:
 * 1. ärendets billing_status 'skip' → Faktureras ej
 * 2. inga fakturor: avtalsärende → Ingår i avtal, annars → Ej fakturerad
 * 3. bara draft/pending_approval/ready → Ej fakturerad
 * 4. alla betalda → Betald
 * 5. någon overdue, eller sent/booked med förfallodag före i dag → Förfallen
 * 6. någon betald och någon inte betald → Delvis betald
 * 7. annars → Fakturerad
 *
 * idag är svensk dagnyckel YYYY-MM-DD (se svenskDagnyckel).
 */
export function beraknaBetalstatus(
  arende: { typ: ArendeTyp; billing_status?: string | null },
  summa: ArendeFakturaSumma | undefined,
  idag: string,
): Betalstatus {
  if (arende.billing_status === 'skip') return 'faktureras_ej'
  if (!summa || summa.antal === 0) return arende.typ === 'contract' ? 'ingar_i_avtal' : 'ej_fakturerad'
  const { statusar, forfallodagar } = summa
  if (statusar.every(s => FORE_UTSKICK.has(s))) return 'ej_fakturerad'
  if (statusar.every(s => s === 'paid')) return 'betald'
  const forfallen = statusar.some((s, i) =>
    s === 'overdue' || (UTSKICKAD_OBETALD.has(s) && !!forfallodagar[i] && forfallodagar[i]! < idag))
  if (forfallen) return 'forfallen'
  if (statusar.some(s => s === 'paid')) return 'delvis_betald'
  return 'fakturerad'
}

// ─── Format ──────────────────────────────────────────────────────────────────

const KRONOR = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 })

/** "12 345 kr" (svensk tusentalsavgränsare, hårt mellanslag så beloppet inte bryts). */
export const formatKronor = (n: number): string => `${KRONOR.format(Math.round(n))}\u00a0kr`

/** Tooltip för Fakturerat-cellen. */
export function fakturaTooltip(summa: ArendeFakturaSumma): string {
  const utkast = summa.statusar.filter(s => FORE_UTSKICK.has(s)).length
  const antal = summa.antal === 1 ? '1 faktura' : `${summa.antal} fakturor`
  return `${formatKronor(summa.total)} inkl. moms, ${antal}${utkast ? `, varav ${utkast} ej skickade` : ''}`
}

// ─── Tid (Europe/Stockholm) ──────────────────────────────────────────────────

const TZ = 'Europe/Stockholm'
const DAGNYCKEL = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const KLOCKSLAG = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const DAG_MANAD = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, day: 'numeric', month: 'short' })
const FULLT = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Svensk kalenderdag som YYYY-MM-DD, oavsett webbläsarens tidszon. */
export const svenskDagnyckel = (d: Date | number = new Date()): string => DAGNYCKEL.format(d)

/**
 * Tolkar en tidsstämpel från databasen. timestamptz kommer med offset;
 * billing_updated_at är "timestamp without time zone" och sparas i UTC
 * (se web_inquiries-migreringarna), så en sträng utan offset läses som UTC.
 */
export function tolkaTid(v: string | null | undefined): number | null {
  if (!v) return null
  const harZon = /([zZ]|[+-]\d{2}(:?\d{2})?)$/.test(v)
  const iso = harZon || !/\d{2}:\d{2}/.test(v) ? v : `${v.replace(' ', 'T')}Z`
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}

/**
 * Senast ändrad. För privat/företag tas det senaste av updated_at, deleted_at,
 * billing_updated_at och completed_date: updated_at saknade trigger före
 * 2026-12-14 och står ofta kvar på skapandetiden.
 */
export function senastAndrad(r: {
  updated_at?: string | null
  deleted_at?: string | null
  billing_updated_at?: string | null
  completed_date?: string | null
}): number | null {
  const tider = [r.updated_at, r.deleted_at, r.billing_updated_at, r.completed_date]
    .map(tolkaTid)
    .filter((t): t is number => t != null)
  return tider.length ? Math.max(...tider) : null
}

/** "Nyss", "12 min sedan", "i dag 14:32", "i går 09:10", "3 dec 14:32", äldre år med fullt datum. */
export function formatSenastAndrad(ms: number | null, nu: number = Date.now()): string {
  if (ms == null) return '–'
  const diff = nu - ms
  if (diff >= 0 && diff < 60_000) return 'Nyss'
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} min sedan`
  const dag = svenskDagnyckel(ms)
  const klocka = KLOCKSLAG.format(ms)
  if (dag === svenskDagnyckel(nu)) return `i dag ${klocka}`
  if (dag === svenskDagnyckel(nu - 86_400_000)) return `i går ${klocka}`
  if (dag.slice(0, 4) === svenskDagnyckel(nu).slice(0, 4)) return `${DAG_MANAD.format(ms).replace('.', '')} ${klocka}`
  return FULLT.format(ms)
}

/** Fullständig tid för tooltip: "2026-12-14 14:32". */
export const formatTidFullt = (ms: number | null): string => (ms == null ? '' : FULLT.format(ms))

// ─── Sortering ───────────────────────────────────────────────────────────────

export type Sortvarde = string | number | null | undefined
const SV = new Intl.Collator('sv-SE', { sensitivity: 'base', numeric: true })

/**
 * Jämför två sorteringsvärden. Tomma värden (null, undefined, '', '—', '–')
 * hamnar alltid sist, oavsett riktning.
 */
export function jamforVarden(a: Sortvarde, b: Sortvarde, riktning: 'asc' | 'desc'): number {
  const tomA = a == null || a === '' || a === '—' || a === '–'
  const tomB = b == null || b === '' || b === '—' || b === '–'
  if (tomA && tomB) return 0
  if (tomA) return 1
  if (tomB) return -1
  const r = typeof a === 'number' && typeof b === 'number' ? a - b : SV.compare(String(a), String(b))
  return riktning === 'asc' ? r : -r
}
