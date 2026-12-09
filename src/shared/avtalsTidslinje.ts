// src/shared/avtalsTidslinje.ts
// Avtalets tidslinje i nya kundkortets Översikt (Löptid). Ren logik utan
// DB-anrop: vilket läge avtalet är i och var datumen ligger på linjen.
// Godkänd skiss 2026-12-09 (Main.dc.html och Lagen.dc.html), fyra lägen:
//   bindning     i bindningstiden (år X av Y, kvar till bindningens sista dag)
//   forlangning  i ett förlängningsår (vilket år, hur långt in, nästa sista
//                uppsägningsdag och vad som händer om den missas)
//   uppsagt      sista dag, avetablering, tilläggens senare avetablering
//   tillsvidare  utan bindningstid (sista dagen om avtalet sägs upp i dag)
//
// Datumen följer samma regler som uppsägningen, schemat och fakturorna
// (terminationLastDay och scheduleHorizon i scheduleHorizon.ts):
//   contract_end_date är periodskiftet och sista giltiga dag är dagen före,
//   förlängning ett år i taget, sista uppsägningsdag = periodskiftet minus
//   uppsägningstiden. Alla slutdatum som visas är sista giltiga dag, samma dag
//   som uppsägningsrutan visar, och "kvar" räknas till den dagen.
// Rättat 2026-12-09 efter klicktest två: tidslinjen sa "Bindningen löper ut
// 2028-12-31" medan uppsägningen gav sista dag 2028-12-30 för samma avtal.

import { addDaysIso, addMonthsIso, lastNoticeDay, parseLocalDate } from './contractPlanner'
import { contractLengthMonths, terminationLastDay } from './scheduleHorizon'

export type TidslinjeLage = 'bindning' | 'forlangning' | 'uppsagt' | 'tillsvidare'

export interface TidslinjeAvtal {
  contract_start_date: string | null
  contract_end_date: string | null
  notice_period_months: number | null
  renewal_mode?: string | null
  terminated_at?: string | null
  effective_end_date?: string | null
  signed_at?: string | null
  contract_length?: string | null
}

export interface TidslinjeAvetablering {
  datum: string
  /** true = avtalets avetablering, false = tilläggens senare avetablering */
  avtalet: boolean
}

export type SegmentTyp = 'passerat' | 'bindning' | 'forlangt' | 'aktuellt' | 'framtid' | 'lopande'

export interface Segment {
  fran: string
  till: string
  typ: SegmentTyp
  etikett?: string
}

export interface Tidslinje {
  lage: TidslinjeLage
  idag: string
  signerat: string | null
  start: string | null
  /** Periodskiftet då bindningstiden löper ut (contract_end_date). Bara för linjen, visas inte */
  bindningSlut: string | null
  /** Bindningstidens sista giltiga dag (dagen före periodskiftet) */
  bindningSistaDag: string | null
  /** Bindningstiden i hela år (avrundat), null om okänd */
  bindningAr: number | null
  /** Bindningstiden i månader */
  bindningManader: number | null
  /** Bindning: vilket avtalsår vi är i (1-baserat) */
  avtalsAr: number | null
  /** Förlängning: vilket förlängningsår (1 = första året efter bindningen) */
  forlangningsAr: number | null
  /** Aktuell period (bindningen eller förlängningsåret): start och periodskifte */
  periodStart: string | null
  periodSlut: string | null
  /** Aktuell periods sista giltiga dag (dagen före periodskiftet) */
  periodSistaDag: string | null
  /** Andel av aktuell period som gått, 0 till 1 */
  andel: number | null
  /** Hela månader in i aktuell period */
  manaderIn: number | null
  /** Nästa sista uppsägningsdag som inte passerat (nastaSistaUppsagningsdag) */
  sistaUppsagningsdag: string | null
  /** Sista giltiga dag om sista uppsägningsdagen ovan missas */
  omMissasLoperTill: string | null
  /** Dagar kvar till sista giltiga dag (bindningens, förlängningsårets eller uppsägningens) */
  dagarKvar: number | null
  /** År och dagar kvar till samma dag, t.ex. { ar: 2, dagar: 21 } */
  kvar: { ar: number; dagar: number } | null
  /** Nästa avtalsår (årsdagen av starten efter i dag) */
  nastaAvtalsar: string | null
  /** Uppsagt: datum för uppsägningen och sista giltiga dag */
  uppsagd: string | null
  sistaDag: string | null
  avetablering: string | null
  tillaggAvetablering: string | null
  /** Sista giltiga dag om avtalet sägs upp i dag (terminationLastDay, samma som uppsägningsrutan). Alla lägen utom uppsagt */
  sistaDagOmIdag: string | null
  /** Linjen: början, slut och segment */
  axelStart: string
  axelSlut: string
  segment: Segment[]
}

/** Dagar mellan två ÅÅÅÅ-MM-DD (b minus a), lokal tid */
export function dagarMellan(a: string, b: string): number {
  return Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86_400_000)
}

/** Hela månader från a till b (aldrig negativt) */
export function helaManader(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  let m = (by - ay) * 12 + (bm - am)
  if (bd < ad) m--
  return Math.max(0, m)
}

/** År och dagar från a till b: hela år först, sedan resterande dagar */
export function arOchDagar(a: string, b: string): { ar: number; dagar: number } {
  if (b <= a) return { ar: 0, dagar: 0 }
  let ar = 0
  while (addMonthsIso(a, 12 * (ar + 1)) <= b) ar++
  return { ar, dagar: dagarMellan(addMonthsIso(a, 12 * ar), b) }
}

/** Var ett datum ligger på linjen, 0 till 1 */
export function position(datum: string, t: Pick<Tidslinje, 'axelStart' | 'axelSlut'>): number {
  const total = dagarMellan(t.axelStart, t.axelSlut)
  if (total <= 0) return 0
  return Math.min(1, Math.max(0, dagarMellan(t.axelStart, datum) / total))
}

/**
 * Ett års namn efter året det mest gäller (mittpunkten). Förlängningsåret
 * 2028-12-31 till 2029-12-31 heter 2029, inte 2028.
 */
export function arsNamn(fran: string, till: string): string {
  return addDaysIso(fran, Math.floor(dagarMellan(fran, till) / 2)).slice(0, 4)
}

const datumDel = (iso: string | null | undefined): string | null => (iso ? iso.slice(0, 10) : null)

/** Avtalets bindningsslut (periodskiftet): contract_end_date, annars start plus avtalstiden i fritext (samma tolkning som scheduleHorizon) */
function bindningsSlut(c: TidslinjeAvtal): string | null {
  if (c.contract_end_date) return c.contract_end_date
  if (!c.contract_start_date) return null
  const manader = contractLengthMonths(c.contract_length)
  return manader ? addMonthsIso(c.contract_start_date, manader) : null
}

/** Uppsägning i dag: sista giltiga dag och sista uppsägningsdag, exakt som uppsägningsrutan (terminationLastDay) */
function uppsagningIdag(c: TidslinjeAvtal, today: string) {
  return terminationLastDay(
    {
      contract_start_date: c.contract_start_date,
      contract_end_date: c.contract_end_date,
      notice_period_months: c.notice_period_months ?? 2,
      renewal_mode: c.renewal_mode ?? null,
      contract_length: c.contract_length ?? null,
    },
    today
  )
}

/**
 * Nästa sista uppsägningsdag som inte passerat, med samma regel som
 * uppsägningen (terminationLastDay): har årets sista uppsägningsdag passerat
 * har avtalet förlängts och nästa års gäller. null för uppsagda avtal, option,
 * fast avtalstid och avtal utan bindningstid. Tidslinjen och § 5 "senast"
 * använder båda den här.
 */
export function nastaSistaUppsagningsdag(c: TidslinjeAvtal, today: string): string | null {
  if (c.terminated_at) return null
  if (c.renewal_mode === 'option' || c.renewal_mode === 'fixed') return null
  if (!c.contract_start_date || !bindningsSlut(c)) return null
  const u = uppsagningIdag(c, today)
  if (!u.lastNoticeDay) return null
  return u.renewalDue ? lastNoticeDay(addDaysIso(u.lastDay, 1), c.notice_period_months ?? 2) : u.lastNoticeDay
}

/** Sista giltiga dag om nästa sista uppsägningsdag missas: ett år efter dagen då uppsägning i dag slutar */
function omMissas(sistaDagOmIdag: string): string {
  return addDaysIso(addMonthsIso(addDaysIso(sistaDagOmIdag, 1), 12), -1)
}

/**
 * Räknar fram tidslinjen. today = ÅÅÅÅ-MM-DD i svensk tid.
 * avetableringar: bokade avetableringar för avtalet (bara i läget uppsagt).
 */
export function avtalsTidslinje(c: TidslinjeAvtal, today: string, avetableringar: TidslinjeAvetablering[] = []): Tidslinje {
  const signerat = datumDel(c.signed_at)
  const start = c.contract_start_date
  const slut = bindningsSlut(c)
  const bindningSistaDag = slut ? addDaysIso(slut, -1) : null
  const bindningManader = start && slut ? helaManader(start, slut) : null
  const bindningAr = bindningManader != null && bindningManader > 0 ? Math.max(1, Math.round(bindningManader / 12)) : null
  const forsta = [signerat, start].filter((x): x is string => !!x).sort()[0] ?? today

  const tom: Tidslinje = {
    lage: 'bindning', idag: today, signerat, start, bindningSlut: slut, bindningSistaDag, bindningAr, bindningManader,
    avtalsAr: null, forlangningsAr: null, periodStart: null, periodSlut: null, periodSistaDag: null, andel: null, manaderIn: null,
    sistaUppsagningsdag: null, omMissasLoperTill: null, dagarKvar: null, kvar: null, nastaAvtalsar: null,
    uppsagd: null, sistaDag: null, avetablering: null, tillaggAvetablering: null, sistaDagOmIdag: null,
    axelStart: forsta, axelSlut: addMonthsIso(today, 12), segment: [],
  }

  const nastaArsdag = (): string | null => {
    if (!start) return null
    let i = 1
    while (addMonthsIso(start, 12 * i) <= today && i < 200) i++
    return addMonthsIso(start, 12 * i)
  }

  // ── Uppsagt ──
  if (c.terminated_at) {
    const sistaDag = c.effective_end_date ?? bindningSistaDag
    const avtalets = avetableringar.filter((a) => a.avtalet).map((a) => a.datum).sort()[0] ?? null
    const tillagg = avetableringar.filter((a) => !a.avtalet).map((a) => a.datum).sort().reverse()[0] ?? null
    const sist = [sistaDag, avtalets, tillagg].filter((x): x is string => !!x).sort().reverse()[0] ?? today
    const axelSlut = addDaysIso(sist, Math.max(14, Math.round(dagarMellan(forsta, sist) * 0.06)))
    const segment: Segment[] = []
    if (start && sistaDag) {
      const delning = today < start ? start : today > sistaDag ? sistaDag : today
      if (delning > start) segment.push({ fran: start, till: delning, typ: 'passerat' })
      if (sistaDag > delning) segment.push({ fran: delning, till: sistaDag, typ: 'bindning' })
    }
    return {
      ...tom,
      lage: 'uppsagt',
      uppsagd: datumDel(c.terminated_at),
      sistaDag,
      avetablering: avtalets,
      tillaggAvetablering: tillagg && tillagg !== avtalets ? tillagg : null,
      dagarKvar: sistaDag ? Math.max(0, dagarMellan(today, sistaDag)) : null,
      kvar: sistaDag ? arOchDagar(today, sistaDag) : null,
      axelSlut,
      segment,
    }
  }

  const u = uppsagningIdag(c, today)

  // ── Tills vidare utan bindningstid ──
  if (!slut || !start) {
    const sistaDagOmIdag = u.lastDay
    const fran = start ?? forsta
    const axelSlut = addDaysIso(sistaDagOmIdag, Math.max(30, Math.round(dagarMellan(fran, sistaDagOmIdag) * 0.08)))
    return {
      ...tom,
      lage: 'tillsvidare',
      sistaDagOmIdag,
      nastaAvtalsar: nastaArsdag(),
      axelSlut,
      segment: [{ fran, till: axelSlut, typ: 'lopande' }],
    }
  }

  const sistaUppsagningsdag = nastaSistaUppsagningsdag(c, today)

  // ── I bindningstiden ──
  const option = (c.renewal_mode ?? 'rolling') === 'option'
  const fast = c.renewal_mode === 'fixed'
  if (today < slut || option || fast) {
    const forlangning1 = addMonthsIso(slut, 12)
    const forlangning2 = addMonthsIso(slut, 24)
    const segment: Segment[] = []
    const delning = today < start ? start : today > slut ? slut : today
    if (delning > start) segment.push({ fran: start, till: delning, typ: 'passerat' })
    if (slut > delning) segment.push({ fran: delning, till: slut, typ: 'bindning' })
    if (!option && !fast) {
      segment.push({ fran: slut, till: forlangning1, typ: 'framtid', etikett: `Förlängning ${arsNamn(slut, forlangning1)}` })
      segment.push({ fran: forlangning1, till: forlangning2, typ: 'framtid', etikett: arsNamn(forlangning1, forlangning2) })
    }
    const avtalsAr = Math.min(bindningAr ?? 1, Math.floor(helaManader(start, today < start ? start : today) / 12) + 1)
    const kvarTill = bindningSistaDag ?? slut
    return {
      ...tom,
      lage: 'bindning',
      avtalsAr,
      periodStart: start,
      periodSlut: slut,
      periodSistaDag: bindningSistaDag,
      andel: Math.min(1, Math.max(0, dagarMellan(start, today) / Math.max(1, dagarMellan(start, slut)))),
      manaderIn: helaManader(start, today),
      sistaUppsagningsdag,
      omMissasLoperTill: sistaUppsagningsdag ? omMissas(u.lastDay) : null,
      dagarKvar: Math.max(0, dagarMellan(today, kvarTill)),
      kvar: arOchDagar(today, kvarTill),
      nastaAvtalsar: nastaArsdag(),
      sistaDagOmIdag: u.lastDay,
      axelSlut: option || fast ? addDaysIso(slut, Math.max(30, Math.round(dagarMellan(forsta, slut) * 0.06))) : forlangning2,
      segment,
    }
  }

  // ── I ett förlängningsår ──
  let k = 1
  while (addMonthsIso(slut, 12 * k) <= today && k < 200) k++
  const periodSlut = addMonthsIso(slut, 12 * k)
  const periodStart = addMonthsIso(periodSlut, -12)
  const periodSistaDag = addDaysIso(periodSlut, -1)
  const segment: Segment[] = [
    { fran: start, till: slut, typ: 'bindning', etikett: `Bindningstid ${start.slice(0, 4)} till ${addDaysIso(slut, -1).slice(0, 4)}` },
  ]
  for (let i = 1; i < k; i++) {
    const f = addMonthsIso(slut, 12 * (i - 1))
    const t = addMonthsIso(slut, 12 * i)
    segment.push({ fran: f, till: t, typ: 'forlangt', etikett: `Förlängning ${arsNamn(f, t)}` })
  }
  const nasta = addMonthsIso(periodSlut, 12)
  segment.push({ fran: periodStart, till: periodSlut, typ: 'aktuellt', etikett: `${arsNamn(periodStart, periodSlut)}, nu` })
  segment.push({ fran: periodSlut, till: nasta, typ: 'framtid', etikett: `${arsNamn(periodSlut, nasta)} om ingen säger upp` })
  return {
    ...tom,
    lage: 'forlangning',
    forlangningsAr: k,
    periodStart,
    periodSlut,
    periodSistaDag,
    andel: Math.min(1, Math.max(0, dagarMellan(periodStart, today) / Math.max(1, dagarMellan(periodStart, periodSlut)))),
    manaderIn: helaManader(periodStart, today),
    sistaUppsagningsdag,
    omMissasLoperTill: sistaUppsagningsdag ? omMissas(u.lastDay) : null,
    dagarKvar: Math.max(0, dagarMellan(today, periodSistaDag)),
    kvar: arOchDagar(today, periodSistaDag),
    nastaAvtalsar: nastaArsdag(),
    sistaDagOmIdag: u.lastDay,
    axelStart: start,
    axelSlut: nasta,
    segment,
  }
}
