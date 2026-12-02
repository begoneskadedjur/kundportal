// Sidans urval i Försäljning och marknad: flik, period, jämförelse och avtalsläge. Allt står i adressen
// (flik, period, fran, till, jamfor, avtal) så att en länk visar samma sak. Rena funktioner utan React,
// testade i urval.test.ts.

import { dagarMellan, datumNyckel, foregaende, parseDatum, plusDagar } from '../marknad/marknadFormat'
import { granFor } from '../webLeads/statistik/statistikData'
import type { StatGran } from '../../../services/webLeadStatistikService'

export type FlikId = 'oversikt' | 'forfragningar' | 'dokument' | 'annonser' | 'atgarder'

export const FLIKAR: Array<{ id: FlikId; namn: string }> = [
  { id: 'oversikt', namn: 'Översikt' },
  { id: 'forfragningar', namn: 'Förfrågningar' },
  { id: 'dokument', namn: 'Offerter och avtal' },
  { id: 'annonser', namn: 'Annonser' },
  { id: 'atgarder', namn: 'Åtgärder' },
]

export type PeriodVal = '7' | '30' | '90' | 'manad' | '12m' | 'sedan' | 'egen'

/** Dagen då formulären på nya begone.se och den nya konverteringsmätningen startade (veckan börjar 10-05). */
export const SEDAN_DATUM = '2026-10-05'

export const PERIODER: Array<[PeriodVal, string]> = [
  ['7', '7 dagar'],
  ['30', '30 dagar'],
  ['90', '90 dagar'],
  ['manad', 'Denna månad'],
  ['12m', '12 månader'],
  ['sedan', `Sedan ${SEDAN_DATUM}`],
  ['egen', 'Egen period'],
]

/** Avtal räknas med första årets värde eller hela avtalstidens. Samma värden som dokumentData.AvtalsLage. */
export type AvtalsLage = 'ar1' | 'hela'

export interface Period {
  fran: string
  till: string
}

export interface Urval {
  flik: FlikId
  period: PeriodVal
  fran: string
  till: string
  /** Antal dagar i perioden, båda ändar inräknade. */
  dagar: number
  giltig: boolean
  jamfor: boolean
  /** Föregående period lika lång, direkt före. Null när jämförelsen är av eller perioden ogiltig. */
  fore: Period | null
  avtal: AvtalsLage
  /** Dag, vecka eller månad efter periodens längd (samma regel som statistiken alltid haft). */
  gran: StatGran
}

const DATUM = /^\d{4}-\d{2}-\d{2}$/
const GILTIGA_PERIODER = new Set<string>(PERIODER.map(([v]) => v))
const GILTIGA_FLIKAR = new Set<string>(FLIKAR.map((f) => f.id))

export const STANDARD_PERIOD: Exclude<PeriodVal, 'egen'> = '30'
export const STANDARD_FLIK: FlikId = 'oversikt'

/**
 * Perioden för ett snabbval. Alla slutar i går, den sista hela dagen: Google Ads hämtas på natten och
 * fakturorna för i dag är inte klara. Är i dag den första i månaden blir Denna månad bara i dag.
 */
export function periodFor(val: Exclude<PeriodVal, 'egen'>, idag = new Date()): Period {
  const iDag = datumNyckel(idag)
  const igar = plusDagar(iDag, -1)
  switch (val) {
    case 'manad': {
      const forsta = datumNyckel(new Date(idag.getFullYear(), idag.getMonth(), 1))
      return forsta === iDag ? { fran: iDag, till: iDag } : { fran: forsta, till: igar }
    }
    case '12m': {
      // Hela månader: från första dagen elva månader bakåt
      const d = parseDatum(igar)
      return { fran: datumNyckel(new Date(d.getFullYear(), d.getMonth() - 11, 1)), till: igar }
    }
    case 'sedan':
      return { fran: SEDAN_DATUM, till: igar < SEDAN_DATUM ? SEDAN_DATUM : igar }
    default:
      return { fran: plusDagar(igar, -(Number(val) - 1)), till: igar }
  }
}

/** Läser urvalet ur adressen. Okända eller saknade värden ger standard. */
export function lasUrval(p: URLSearchParams, idag = new Date()): Urval {
  const f = p.get('flik') ?? ''
  const flik: FlikId = GILTIGA_FLIKAR.has(f) ? (f as FlikId) : STANDARD_FLIK
  const pv = p.get('period') ?? ''
  const period: PeriodVal = GILTIGA_PERIODER.has(pv) ? (pv as PeriodVal) : STANDARD_PERIOD

  let fran: string
  let till: string
  if (period === 'egen') {
    const pf = p.get('fran') ?? ''
    const pt = p.get('till') ?? ''
    const reserv = periodFor(STANDARD_PERIOD, idag)
    fran = DATUM.test(pf) ? pf : reserv.fran
    till = DATUM.test(pt) ? pt : reserv.till
  } else {
    ;({ fran, till } = periodFor(period, idag))
  }
  const giltig = fran <= till
  const dagar = giltig ? dagarMellan(fran, till) : 0

  // Sedan 2026-10-05 har ingen föregångare med data: jämförelsen är av tills den slås på
  const j = p.get('jamfor')
  const jamfor = j === '1' ? true : j === '0' ? false : period !== 'sedan'
  const avtal: AvtalsLage = p.get('avtal') === 'hela' ? 'hela' : 'ar1'

  return {
    flik,
    period,
    fran,
    till,
    dagar,
    giltig,
    jamfor,
    fore: giltig && jamfor ? foregaende(fran, till) : null,
    avtal,
    gran: granFor(dagar),
  }
}

/** Ändringar i urvalet som nya adressparametrar. Standardvärden tas bort så att adressen blir kort. */
export function skrivUrval(
  p: URLSearchParams,
  andring: Partial<{ flik: FlikId; period: PeriodVal; fran: string; till: string; jamfor: boolean; avtal: AvtalsLage }>,
  nu: Urval,
): URLSearchParams {
  const ut = new URLSearchParams(p)
  if (andring.flik !== undefined) ut.set('flik', andring.flik)
  if (andring.period !== undefined) {
    if (andring.period === STANDARD_PERIOD) ut.delete('period')
    else ut.set('period', andring.period)
    if (andring.period === 'egen') {
      // Egen period börjar från perioden som visas nu
      ut.set('fran', andring.fran ?? nu.fran)
      ut.set('till', andring.till ?? nu.till)
    } else {
      ut.delete('fran')
      ut.delete('till')
    }
    // Jämförelsen följer periodens standard när perioden byts
    ut.delete('jamfor')
  } else {
    if (andring.fran !== undefined) ut.set('fran', andring.fran)
    if (andring.till !== undefined) ut.set('till', andring.till)
  }
  if (andring.jamfor !== undefined) {
    const period = (ut.get('period') as PeriodVal | null) ?? STANDARD_PERIOD
    const standard = period !== 'sedan'
    if (andring.jamfor === standard) ut.delete('jamfor')
    else ut.set('jamfor', andring.jamfor ? '1' : '0')
  }
  if (andring.avtal !== undefined) {
    if (andring.avtal === 'ar1') ut.delete('avtal')
    else ut.set('avtal', 'hela')
  }
  return ut
}

/** Adressen till sidan från de gamla adresserna: Statistik i Leads (Webb) och Marknad. */
export function adressFranGammal(bas: string, flik: FlikId, gammal?: URLSearchParams): string {
  const ut = new URLSearchParams({ flik })
  if (gammal) {
    // Statistik i Leads (Webb) hade period, pfran och ptill med samma periodnamn
    const period = gammal.get('period')
    if (period && GILTIGA_PERIODER.has(period) && period !== STANDARD_PERIOD) ut.set('period', period)
    if (period === 'egen') {
      const f = gammal.get('pfran')
      const t = gammal.get('ptill')
      if (f && DATUM.test(f)) ut.set('fran', f)
      if (t && DATUM.test(t)) ut.set('till', t)
    }
  }
  return `${bas}/forsaljning-marknad?${ut.toString()}`
}

/** Granularitetens ord i löptext. */
export const GRAN_ORD: Record<StatGran, string> = { dag: 'per dag', vecka: 'per vecka', manad: 'per månad' }
