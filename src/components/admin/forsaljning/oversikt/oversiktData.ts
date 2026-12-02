// Fliken Översikt i Försäljning och marknad: kryssrutorna "Räknas mot annonskostnaden", summan Ny
// försäljning och kvoten per annonskrona, månadsseriens intervall och ändringarna i Google Ads per
// stapel. Rena funktioner utan React, testade i oversiktData.test.ts.

import { GRUPP_IDN, type GruppBelopp, type GruppId } from '../../../../services/forsaljningOversiktService'

// ---------- Grupperna ----------

export const GRUPPER: Array<{ id: GruppId; namn: string; kort: string }> = [
  { id: 'engang_ny', namn: 'Engång ny kund', kort: 'Engång ny' },
  { id: 'engang_aterkommande', namn: 'Engång återkommande kund', kort: 'Engång återk.' },
  { id: 'engang_ramkund', namn: 'Ramkund', kort: 'Ramkund' },
  { id: 'merforsaljning', namn: 'Merförsäljning till avtalskund', kort: 'Merförsäljning' },
  { id: 'avtal_nytt', namn: 'Nya avtal', kort: 'Nya avtal' },
  { id: 'avtal_lopande', namn: 'Löpande avtal', kort: 'Löpande avtal' },
  { id: 'ovrigt', namn: 'Övrigt', kort: 'Övrigt' },
]

export const GRUPP_NAMN = Object.fromEntries(GRUPPER.map((g) => [g.id, g.namn])) as Record<GruppId, string>

export const OFFERT_ATER_NAMN = 'Offertintäkter från återkommande kunder'

// ---------- Kryssrutorna ----------

export interface Kryss {
  grupper: Record<GruppId, boolean>
  /** Fakturerat efter signerad offert till kund som inte är ny, oavsett grupp. */
  offertAterkommande: boolean
}

/** Christians förval 2026-12-02: engång ny kund, nya avtal och offertintäkter från återkommande kunder. */
export const STANDARD_KRYSS: Kryss = {
  grupper: {
    engang_ny: true,
    engang_aterkommande: false,
    engang_ramkund: false,
    merforsaljning: false,
    avtal_nytt: true,
    avtal_lopande: false,
    ovrigt: false,
  },
  offertAterkommande: true,
}

const NYCKEL = 'begone_fm_oversikt_kryss'

export function kryssNyckel(anvandare: string | null | undefined): string {
  return `${NYCKEL}:${anvandare || 'okand'}`
}

/** Tolkar sparade kryss. Okända eller trasiga värden ger förvalet för det fältet. */
export function tolkaKryss(text: string | null | undefined): Kryss {
  const std = (): Kryss => ({ grupper: { ...STANDARD_KRYSS.grupper }, offertAterkommande: STANDARD_KRYSS.offertAterkommande })
  if (!text) return std()
  try {
    const v = JSON.parse(text) as { grupper?: Record<string, unknown>; offertAterkommande?: unknown } | null
    if (!v || typeof v !== 'object') return std()
    const ut = std()
    for (const id of GRUPP_IDN) {
      const x = v.grupper?.[id]
      if (typeof x === 'boolean') ut.grupper[id] = x
    }
    if (typeof v.offertAterkommande === 'boolean') ut.offertAterkommande = v.offertAterkommande
    return ut
  } catch {
    return std()
  }
}

/** Läser kryssen ur localStorage. Sidan fungerar utan (privat fönster, blockerad lagring). */
export function lasKryss(anvandare: string | null | undefined): Kryss {
  try {
    return tolkaKryss(window.localStorage.getItem(kryssNyckel(anvandare)))
  } catch {
    return tolkaKryss(null)
  }
}

export function sparaKryss(anvandare: string | null | undefined, kryss: Kryss): void {
  try {
    window.localStorage.setItem(kryssNyckel(anvandare), JSON.stringify(kryss))
  } catch {
    // Lagringen är inte nödvändig
  }
}

// ---------- Ny försäljning ----------

/**
 * Offertintäkterna från återkommande kunder som läggs till utöver de ikryssade grupperna. Bara den del
 * som ligger i en grupp som inte redan är ikryssad räknas, så att ingen faktura räknas två gånger.
 */
export function offertTillagg(offertAter: Partial<GruppBelopp> | null | undefined, k: Kryss): number {
  if (!k.offertAterkommande || !offertAter) return 0
  let s = 0
  for (const id of GRUPP_IDN) if (!k.grupper[id]) s += offertAter[id] ?? 0
  return s
}

/** Ny försäljning enligt kryssen: de ikryssade grupperna plus offerttillägget. */
export function nyForsaljning(belopp: GruppBelopp, offertAter: Partial<GruppBelopp> | null | undefined, k: Kryss): number {
  let s = 0
  for (const id of GRUPP_IDN) if (k.grupper[id]) s += belopp[id] ?? 0
  return s + offertTillagg(offertAter, k)
}

export type StapelDel = GruppId | 'offert_ater'

/** Delarna i en staplad kolumn enligt kryssen, i gruppernas ordning. Negativa belopp ritas som noll. */
export function stapelDelar(belopp: GruppBelopp, offertAter: Partial<GruppBelopp> | null | undefined, k: Kryss): Array<{ id: StapelDel; varde: number }> {
  const ut: Array<{ id: StapelDel; varde: number }> = []
  for (const id of GRUPP_IDN) if (k.grupper[id]) ut.push({ id, varde: Math.max(0, belopp[id] ?? 0) })
  const t = offertTillagg(offertAter, k)
  if (k.offertAterkommande) ut.push({ id: 'offert_ater', varde: Math.max(0, t) })
  return ut
}

/**
 * Kronor per annonskrona. Null när annonskostnaden saknas eller är noll, och när beloppet är under
 * noll (krediter större än försäljningen): då är kvoten inte meningsfull.
 */
export function perAnnonskrona(belopp: number, annonskostnad: number | null | undefined): number | null {
  if (annonskostnad == null || !(annonskostnad > 0) || belopp < 0) return null
  return belopp / annonskostnad
}

/** Vilka delar som ingår, i löptext: "engång ny kund, nya avtal och offertintäkter från återkommande kunder". */
export function ingarText(k: Kryss): string {
  const delar = GRUPPER.filter((g) => k.grupper[g.id]).map((g) => g.namn.toLowerCase())
  if (k.offertAterkommande && !k.grupper.engang_aterkommande) delar.push(OFFERT_ATER_NAMN.toLowerCase())
  if (!delar.length) return 'inget ikryssat'
  if (delar.length === 1) return delar[0]!
  return `${delar.slice(0, -1).join(', ')} och ${delar[delar.length - 1]}`
}

// ---------- Månadsserien ----------

/** Fortnox-historiken börjar 2026-02-02: första hela månaden att visa. */
export const HISTORIK_FRAN = '2026-02-01'

const manadStart = (d: string) => `${d.slice(0, 7)}-01`

function plusManader(manad01: string, antal: number): string {
  const [y, m] = manad01.split('-').map(Number)
  const t = (y! * 12 + (m! - 1)) + antal
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`
}

function manadSlut(d: string): string {
  const nasta = plusManader(manadStart(d), 1)
  const [y, m] = nasta.split('-').map(Number)
  const sista = new Date(y!, m! - 1, 0).getDate()
  return `${d.slice(0, 7)}-${String(sista).padStart(2, '0')}`
}

/**
 * Månadsseriens intervall: tolv månader bakåt från periodens sista månad (eller från periodens första
 * månad om perioden är längre), men aldrig före Fortnox-historiken. Hela månader.
 */
export function serieIntervall(fran: string, till: string, historikFran = HISTORIK_FRAN): { fran: string; till: string } {
  const slutManad = manadStart(till)
  let start = plusManader(slutManad, -11)
  if (manadStart(fran) < start) start = manadStart(fran)
  if (start < historikFran) start = historikFran
  if (start > slutManad) start = slutManad
  return { fran: start, till: manadSlut(till) }
}

/** Överlappar [a, b] perioden [fran, till]? Datum som ÅÅÅÅ-MM-DD. */
export const overlappar = (a: string, b: string, fran: string, till: string) => a <= till && b >= fran

// ---------- Ändringar i Google Ads ----------

/** Löpnummer som korta intervall: [1, 2, 3, 5] blir "1 till 3, 5". */
export function komprimeraNummer(nummer: number[]): string {
  const s = [...new Set(nummer)].sort((a, b) => a - b)
  const delar: string[] = []
  let i = 0
  while (i < s.length) {
    let j = i
    while (j + 1 < s.length && s[j + 1] === s[j]! + 1) j++
    delar.push(j > i ? `${s[i]} till ${s[j]}` : String(s[i]))
    i = j + 1
  }
  return delar.join(', ')
}

/** Ändringarnas nummer per hink (stapel), efter ändringens datum. Hinkar utan ändringar saknas. */
export function andringarPerHink(
  andringar: Array<{ nummer: number; datum: string }>,
  hinkar: Array<{ nyckel: string; fran: string; till: string }>,
): Record<string, string> {
  const ut: Record<string, number[]> = {}
  for (const a of andringar) {
    const h = hinkar.find((x) => a.datum >= x.fran && a.datum <= x.till)
    if (h) (ut[h.nyckel] ??= []).push(a.nummer)
  }
  return Object.fromEntries(Object.entries(ut).map(([k, v]) => [k, komprimeraNummer(v)]))
}

// ---------- Övrigt ----------

/** Andel a av (a + b), 0..1, eller null när summan inte är positiv. */
export function andelAv(a: number, b: number): number | null {
  const s = a + b
  return s > 0 ? a / s : null
}

const MANADSNAMN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

/** Kort månadsnamn för axeln: "okt", med år när serien spänner över flera år. */
export function manadEtikett(manad: string, medAr = false): string {
  const m = MANADSNAMN[Number(manad.slice(5, 7)) - 1] ?? manad
  return medAr ? `${m} ${manad.slice(2, 4)}` : m
}
