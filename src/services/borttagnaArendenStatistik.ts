// src/services/borttagnaArendenStatistik.ts
// Rena beräkningar för Avslutade ärenden (/admin/avslutade-arenden, /saljare/avslutade-arenden).
//
// Statistiken räknar bara ärenden som en person tagit bort (deleted_at satt).
// Schemats egna borttagningar av avtalsbesök (utan deleted_at) är inte med.
// Alla dygn och månader räknas i svensk tid (Europe/Stockholm).

import { ORSAKER_TA_BORT } from './caseDeleteService'

export type ArendeTyp = 'private' | 'business' | 'contract'
export type Period = '1m' | '3m' | '6m' | '12m' | 'ytd'

export const ARENDETYP_ETIKETT: Record<ArendeTyp, string> = {
  private: 'Privat',
  business: 'Företag',
  contract: 'Avtal',
}

export interface BorttagetArende {
  id: string
  typ: ArendeTyp
  arendenummer: string | null
  titel: string
  kund: string
  deletedAt: string
  /** private/business: start_date, avtal: scheduled_start */
  planeradStart: string | null
  closeReason: string | null
  anteckning: string | null
  borttagenAv: string
  /** Summa av ärendets fakturarader (ej strukna). null = inga rader, alltså utan pris. */
  varde: number | null
}

// ─── Svensk tid ──────────────────────────────────────────

const TZ = 'Europe/Stockholm'
const delFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function delar(d: Date): Record<string, number> {
  const ut: Record<string, number> = {}
  for (const p of delFormat.formatToParts(d)) {
    if (p.type !== 'literal') ut[p.type] = Number(p.value)
  }
  return ut
}

/** ÅÅÅÅ-MM-DD för tidpunkten i svensk tid */
export function svenskDatum(iso: string | Date): string {
  const p = delar(typeof iso === 'string' ? new Date(iso) : iso)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/** ÅÅÅÅ-MM för tidpunkten i svensk tid */
export function svenskManad(iso: string | Date): string {
  return svenskDatum(iso).slice(0, 7)
}

/** Svensk offset i minuter (60 vinter, 120 sommar) vid tidpunkten */
function svenskOffsetMinuter(d: Date): number {
  const p = delar(d)
  const somUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((somUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000)
}

/** Midnatt svensk tid för ett ÅÅÅÅ-MM-DD, som ISO-sträng med offset (för gte-filter) */
export function svenskMidnatt(datum: string): string {
  const [y, m, d] = datum.split('-').map(Number)
  // Gissa med vinteroffset, rätta med offseten som faktiskt gäller vid den tidpunkten
  const gissning = new Date(Date.UTC(y, m - 1, d) - 60 * 60000)
  const offset = svenskOffsetMinuter(gissning)
  const tecken = offset >= 0 ? '+' : '-'
  const hh = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')
  const mm = String(Math.abs(offset) % 60).padStart(2, '0')
  return `${datum}T00:00:00${tecken}${hh}:${mm}`
}

/** Antal kalenderdygn från a till b (ÅÅÅÅ-MM-DD) */
function dygnMellan(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000)
}

function laggTillManader(datum: string, manader: number): string {
  const [y, m, d] = datum.split('-').map(Number)
  const total = y * 12 + (m - 1) + manader
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const sista = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, sista)).padStart(2, '0')}`
}

/** Periodens första dag (svensk tid) */
export function periodStart(period: Period, nu: Date = new Date()): string {
  const idag = svenskDatum(nu)
  if (period === 'ytd') return `${idag.slice(0, 4)}-01-01`
  const manader = { '1m': 1, '3m': 3, '6m': 6, '12m': 12 }[period]
  return laggTillManader(idag, -manader)
}

export const MINSTA_TRENDMANADER = 6

/**
 * Trenden följer periodfiltret men visar minst sex månader (innevarande + fem bakåt),
 * så att en kort period ändå får en jämförelse bakåt. Returnerar första dagen.
 */
export function trendStart(periodStartDatum: string, nu: Date = new Date()): string {
  const minsta = `${laggTillManader(svenskDatum(nu), -(MINSTA_TRENDMANADER - 1)).slice(0, 7)}-01`
  const periodManad = `${periodStartDatum.slice(0, 7)}-01`
  return periodManad < minsta ? periodManad : minsta
}

/** Alla månader ÅÅÅÅ-MM från startdatumets månad till och med nu */
export function manaderFran(startDatum: string, nu: Date = new Date()): string[] {
  const slut = svenskManad(nu)
  const ut: string[] = []
  let m = `${startDatum.slice(0, 7)}-01`
  while (m.slice(0, 7) <= slut && ut.length < 120) {
    ut.push(m.slice(0, 7))
    m = laggTillManader(m, 1)
  }
  return ut
}

const MANADSNAMN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
export function manadEtikett(manad: string): string {
  const [y, m] = manad.split('-').map(Number)
  return `${MANADSNAMN[m - 1]} ${String(y).slice(2)}`
}

// ─── Orsaker ─────────────────────────────────────────────

export type OrsakNyckel = (typeof ORSAKER_TA_BORT)[number]['value'] | 'ingen' | 'okand'

export const ORSAK_ORDNING: OrsakNyckel[] = [...ORSAKER_TA_BORT.map(o => o.value), 'okand', 'ingen']

const ORSAK_ETIKETT: Record<string, string> = {
  ...Object.fromEntries(ORSAKER_TA_BORT.map(o => [o.value, o.label])),
  okand: 'Annan kod',
  ingen: 'Ingen orsak angiven',
}

/** Fast färg per orsak (följer orsaken, aldrig rangordningen). Validerad mot mörk yta. */
export const ORSAK_FARG: Record<OrsakNyckel, string> = {
  kund_accepterade_inte_pris: '#3987e5',
  kund_aterkopplade_aldrig: '#d95926',
  lost_vid_inspektion: '#199e70',
  kund_avbokade: '#c98500',
  kund_ej_narbar: '#d55181',
  dublett: '#0ca30c',
  ovrigt: '#9085e9',
  okand: '#64748b',
  ingen: '#475569',
}

const KANDA = new Set<string>(ORSAKER_TA_BORT.map(o => o.value))

export function orsakNyckel(closeReason: string | null | undefined): OrsakNyckel {
  if (!closeReason || !closeReason.trim()) return 'ingen'
  return KANDA.has(closeReason) ? (closeReason as OrsakNyckel) : 'okand'
}

export function orsakEtikett(nyckel: OrsakNyckel): string {
  return ORSAK_ETIKETT[nyckel] ?? nyckel
}

/** "Borttaget av": nya kolumnen, annars teknikerns namn, annars Okänd */
export function borttagenAvVisning(deletedByName: string | null | undefined, technicianName: string | null | undefined): string {
  return deletedByName?.trim() || technicianName?.trim() || 'Okänd'
}

// ─── Framförhållning ─────────────────────────────────────

export type FramforhallningGrupp = 'efter' | 'samma_dag' | 'd1_2' | 'd3_7' | 'over_vecka' | 'ingen_tid'

export const FRAMFORHALLNING_ORDNING: FramforhallningGrupp[] = ['efter', 'samma_dag', 'd1_2', 'd3_7', 'over_vecka', 'ingen_tid']

export const FRAMFORHALLNING_ETIKETT: Record<FramforhallningGrupp, string> = {
  efter: 'Efter planerad tid',
  samma_dag: 'Samma dag',
  d1_2: '1–2 dagar före',
  d3_7: '3–7 dagar före',
  over_vecka: 'Mer än en vecka före',
  ingen_tid: 'Ingen tid bokad',
}

/**
 * Hur långt före den planerade tiden ärendet togs bort, i svenska kalenderdygn.
 * Borttaget vid eller efter planerad tidpunkt = Efter planerad tid.
 */
export function framforhallningGrupp(planeradStart: string | null | undefined, deletedAt: string): FramforhallningGrupp {
  if (!planeradStart) return 'ingen_tid'
  const planerad = new Date(planeradStart)
  const borttagen = new Date(deletedAt)
  if (isNaN(planerad.getTime())) return 'ingen_tid'
  if (borttagen.getTime() >= planerad.getTime()) return 'efter'
  const dygn = dygnMellan(svenskDatum(borttagen), svenskDatum(planerad))
  if (dygn <= 0) return 'samma_dag'
  if (dygn <= 2) return 'd1_2'
  if (dygn <= 7) return 'd3_7'
  return 'over_vecka'
}

// ─── Sammanställningar ───────────────────────────────────

export interface Nyckeltal {
  antal: number
  tappatVarde: number
  utanPris: number
  vanligasteOrsak: { nyckel: OrsakNyckel; antal: number; andel: number; inklOvrigt: boolean } | null
  andelMedOrsak: number
}

export function nyckeltal(arenden: BorttagetArende[]): Nyckeltal {
  const antal = arenden.length
  const tappatVarde = arenden.reduce((s, a) => s + (a.varde ?? 0), 0)
  const utanPris = arenden.filter(a => a.varde == null || a.varde === 0).length
  const per = new Map<OrsakNyckel, number>()
  for (const a of arenden) {
    const k = orsakNyckel(a.closeReason)
    per.set(k, (per.get(k) ?? 0) + 1)
  }
  const valj = (tillat: (k: OrsakNyckel) => boolean) => {
    let bast: OrsakNyckel | null = null
    for (const k of ORSAK_ORDNING) {
      const n = per.get(k) ?? 0
      if (!tillat(k) || n === 0) continue
      if (bast == null || n > (per.get(bast) ?? 0)) bast = k
    }
    return bast
  }
  const utanOvrigt = valj(k => k !== 'ovrigt' && k !== 'ingen' && k !== 'okand')
  const medOvrigt = utanOvrigt ?? valj(k => k !== 'ingen')
  const vanligasteOrsak = medOvrigt
    ? { nyckel: medOvrigt, antal: per.get(medOvrigt) ?? 0, andel: antal ? (per.get(medOvrigt) ?? 0) / antal : 0, inklOvrigt: !utanOvrigt }
    : null
  const medOrsak = arenden.filter(a => orsakNyckel(a.closeReason) !== 'ingen').length
  return { antal, tappatVarde, utanPris, vanligasteOrsak, andelMedOrsak: antal ? medOrsak / antal : 0 }
}

export type TrendRad = { manad: string; etikett: string; totalt: number } & Partial<Record<OrsakNyckel, number>>

export function trendPerManad(arenden: BorttagetArende[], manader: string[]): TrendRad[] {
  const rader = new Map<string, TrendRad>(manader.map(m => [m, { manad: m, etikett: manadEtikett(m), totalt: 0 }]))
  for (const a of arenden) {
    const rad = rader.get(svenskManad(a.deletedAt))
    if (!rad) continue
    const k = orsakNyckel(a.closeReason)
    rad[k] = (rad[k] ?? 0) + 1
    rad.totalt += 1
  }
  return manader.map(m => rader.get(m)!)
}

/** Orsaker som förekommer i listan, i fast ordning */
export function forekommandeOrsaker(arenden: BorttagetArende[]): OrsakNyckel[] {
  const finns = new Set(arenden.map(a => orsakNyckel(a.closeReason)))
  return ORSAK_ORDNING.filter(k => finns.has(k))
}

export interface FramforhallningRad { grupp: FramforhallningGrupp; etikett: string; antal: number; varde: number }

export function framforhallning(arenden: BorttagetArende[]): FramforhallningRad[] {
  const rader = new Map<FramforhallningGrupp, FramforhallningRad>(
    FRAMFORHALLNING_ORDNING.map(g => [g, { grupp: g, etikett: FRAMFORHALLNING_ETIKETT[g], antal: 0, varde: 0 }])
  )
  for (const a of arenden) {
    const r = rader.get(framforhallningGrupp(a.planeradStart, a.deletedAt))!
    r.antal += 1
    r.varde += a.varde ?? 0
  }
  return FRAMFORHALLNING_ORDNING.map(g => rader.get(g)!)
}

export interface Korstabell<R extends string> {
  rader: { nyckel: R; etikett: string; celler: Record<string, number>; totalt: number }[]
  kolumner: { nyckel: string; etikett: string; totalt: number }[]
  totalt: number
}

/** Orsak (rader) × ärendetyp (kolumner) */
export function orsakPerTyp(arenden: BorttagetArende[]): Korstabell<OrsakNyckel> {
  const typer: ArendeTyp[] = ['private', 'business', 'contract']
  const orsaker = forekommandeOrsaker(arenden)
  const rader = orsaker.map(k => {
    const celler: Record<string, number> = {}
    for (const t of typer) celler[t] = arenden.filter(a => a.typ === t && orsakNyckel(a.closeReason) === k).length
    return { nyckel: k, etikett: orsakEtikett(k), celler, totalt: typer.reduce((s, t) => s + celler[t], 0) }
  })
  const kolumner = typer.map(t => ({ nyckel: t, etikett: ARENDETYP_ETIKETT[t], totalt: arenden.filter(a => a.typ === t).length }))
  return { rader, kolumner, totalt: arenden.length }
}

/** Borttaget av (rader, flest först) × orsak (kolumner) */
export function personPerOrsak(arenden: BorttagetArende[]): Korstabell<string> {
  const orsaker = forekommandeOrsaker(arenden)
  const personer = [...new Set(arenden.map(a => a.borttagenAv))]
  const rader = personer.map(p => {
    const egna = arenden.filter(a => a.borttagenAv === p)
    const celler: Record<string, number> = {}
    for (const k of orsaker) celler[k] = egna.filter(a => orsakNyckel(a.closeReason) === k).length
    return { nyckel: p, etikett: p, celler, totalt: egna.length }
  }).sort((a, b) => b.totalt - a.totalt || a.etikett.localeCompare(b.etikett, 'sv'))
  const kolumner = orsaker.map(k => ({ nyckel: k, etikett: orsakEtikett(k), totalt: arenden.filter(a => orsakNyckel(a.closeReason) === k).length }))
  return { rader, kolumner, totalt: arenden.length }
}

/** Övrigt och anteckningar: orsak Övrigt eller med anteckning, senast borttagna först */
export function ovrigtOchAnteckningar(arenden: BorttagetArende[]): BorttagetArende[] {
  return arenden
    .filter(a => orsakNyckel(a.closeReason) === 'ovrigt' || !!a.anteckning?.trim())
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}

/** Summera fakturarader per ärende. Strukna rader och rader som ingår i avtalet räknas inte. */
export function vardePerArende(rader: { case_id: string; case_type: string; total_price: number | null; status: string | null; covered_by_contract?: boolean | null; is_premium_carrier?: boolean | null }[]): Map<string, number> {
  const ut = new Map<string, number>()
  for (const r of rader) {
    if (r.status === 'cancelled' || r.covered_by_contract || r.is_premium_carrier) continue
    const k = `${r.case_type}:${r.case_id}`
    ut.set(k, (ut.get(k) ?? 0) + Number(r.total_price ?? 0))
  }
  return ut
}

// ─── Förlorade affärer ───────────────────────────────────

export type ForlustKalla = 'offert' | 'avtal' | 'arende'

export interface ForlustRad {
  id: string
  kalla: ForlustKalla
  /** Offert/avtal: overdue/declined/trashed. Ärende: skip/makulerad */
  orsak: string
  datum: string
  namn: string
  varde: number | null
  arendeTyp?: ArendeTyp
  arendenummer?: string | null
  oneflowId?: string | null
}

export const FORLUST_ORSAK_ETIKETT: Record<string, string> = {
  overdue: 'Utgången',
  declined: 'Avböjd',
  trashed: 'Papperskorgen',
  skip: 'Ska inte faktureras',
  makulerad: 'Fakturan makulerad',
}

export interface ForlustGrupp { kalla: ForlustKalla; orsak: string; etikett: string; antal: number; varde: number; utanVarde: number }

export function forlustGrupper(rader: ForlustRad[]): ForlustGrupp[] {
  const ordning: [ForlustKalla, string][] = [
    ['offert', 'overdue'], ['offert', 'declined'], ['offert', 'trashed'],
    ['avtal', 'declined'], ['avtal', 'trashed'],
    ['arende', 'skip'], ['arende', 'makulerad'],
  ]
  const kallEtikett: Record<ForlustKalla, string> = { offert: 'Offert', avtal: 'Avtal', arende: 'Avslutat ärende' }
  return ordning.map(([kalla, orsak]) => {
    const egna = rader.filter(r => r.kalla === kalla && r.orsak === orsak)
    return {
      kalla, orsak,
      etikett: `${kallEtikett[kalla]}: ${(FORLUST_ORSAK_ETIKETT[orsak] ?? orsak).toLowerCase()}`,
      antal: egna.length,
      varde: egna.reduce((s, r) => s + (r.varde ?? 0), 0),
      utanVarde: egna.filter(r => !r.varde).length,
    }
  })
}

/**
 * Avslutat ärende utan aktiv faktura: billing_status 'skip', eller fakturor finns men alla är makulerade.
 * Ärenden utan fakturor alls räknas inte (äldre ärenden fakturerades utanför portalen).
 */
export function arendeUtanAktivFaktura(billingStatus: string | null, fakturastatusar: string[]): 'skip' | 'makulerad' | null {
  if (billingStatus === 'skip') return 'skip'
  if (fakturastatusar.length > 0 && fakturastatusar.every(s => s === 'cancelled')) return 'makulerad'
  return null
}
