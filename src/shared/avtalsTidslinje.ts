// src/shared/avtalsTidslinje.ts
// Avtalets tidslinje i nya kundkortets Översikt (Löptid). Ren logik utan
// DB-anrop: vilket läge avtalet är i och var datumen ligger på linjen.
// Godkänd skiss 2026-12-09 (Main.dc.html och Lagen.dc.html), fyra lägen:
//   bindning     i bindningstiden (år X av Y, kvar till bindningens slut)
//   forlangning  i ett förlängningsår (vilket år, hur långt in, nästa sista
//                uppsägningsdag och vad som händer om den missas)
//   uppsagt      sista dag, avetablering, tilläggens senare avetablering
//   tillsvidare  utan bindningstid (sista dagen om avtalet sägs upp i dag)
//
// Datumen följer samma regler som schemat och fakturorna:
//   contract_end_date är periodskiftet (bindningen löper ut den dagen),
//   förlängning ett år i taget, sista uppsägningsdag = periodskiftet minus
//   uppsägningstiden (lastNoticeDay), sista dagen vid uppsägning i dag =
//   terminationLastDay (scheduleHorizon.ts).

import { addDaysIso, addMonthsIso, lastNoticeDay, parseLocalDate } from './contractPlanner'
import { terminationLastDay } from './scheduleHorizon'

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
  /** Periodskiftet då bindningstiden löper ut (contract_end_date) */
  bindningSlut: string | null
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
  /** Andel av aktuell period som gått, 0 till 1 */
  andel: number | null
  /** Hela månader in i aktuell period */
  manaderIn: number | null
  /** Nästa sista uppsägningsdag som inte passerat */
  sistaUppsagningsdag: string | null
  /** Periodskiftet avtalet löper till om sista uppsägningsdagen ovan missas */
  omMissasLoperTill: string | null
  /** Dagar kvar till aktuellt periodskifte */
  dagarKvar: number | null
  /** År och dagar kvar till aktuellt periodskifte, t.ex. { ar: 2, dagar: 22 } */
  kvar: { ar: number; dagar: number } | null
  /** Nästa avtalsår (årsdagen av starten efter i dag) */
  nastaAvtalsar: string | null
  /** Uppsagt: datum för uppsägningen och sista giltiga dag */
  uppsagd: string | null
  sistaDag: string | null
  avetablering: string | null
  tillaggAvetablering: string | null
  /** Tills vidare: sista dagen om avtalet sägs upp i dag */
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

const datumDel = (iso: string | null | undefined): string | null => (iso ? iso.slice(0, 10) : null)

/** Avtalets bindningsslut: contract_end_date, annars start plus avtalstiden i fritext */
function bindningsSlut(c: TidslinjeAvtal): string | null {
  if (c.contract_end_date) return c.contract_end_date
  if (!c.contract_start_date || !c.contract_length) return null
  const t = c.contract_length.trim().toLowerCase()
  const ar = t.match(/(\d+)\s*år/)
  const man = t.match(/(\d+)\s*månad/)
  const ensam = t.match(/^(\d+)$/)
  const manader = ar ? Number(ar[1]) * 12 : man ? Number(man[1]) : ensam ? Number(ensam[1]) * 12 : 0
  return manader > 0 ? addMonthsIso(c.contract_start_date, manader) : null
}

/**
 * Räknar fram tidslinjen. today = ÅÅÅÅ-MM-DD i svensk tid.
 * avetableringar: bokade avetableringar för avtalet (bara i läget uppsagt).
 */
export function avtalsTidslinje(c: TidslinjeAvtal, today: string, avetableringar: TidslinjeAvetablering[] = []): Tidslinje {
  const notice = c.notice_period_months ?? 2
  const signerat = datumDel(c.signed_at)
  const start = c.contract_start_date
  const slut = bindningsSlut(c)
  const bindningManader = start && slut ? helaManader(start, slut) : null
  const bindningAr = bindningManader != null && bindningManader > 0 ? Math.max(1, Math.round(bindningManader / 12)) : null
  const forsta = [signerat, start].filter((x): x is string => !!x).sort()[0] ?? today

  const tom: Tidslinje = {
    lage: 'bindning', idag: today, signerat, start, bindningSlut: slut, bindningAr, bindningManader,
    avtalsAr: null, forlangningsAr: null, periodStart: null, periodSlut: null, andel: null, manaderIn: null,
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
    const sistaDag = c.effective_end_date ?? (slut ? addDaysIso(slut, -1) : null)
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
      kvar: sistaDag ? arOchDagar(today, addDaysIso(sistaDag, 1)) : null,
      axelSlut,
      segment,
    }
  }

  // ── Tills vidare utan bindningstid ──
  if (!slut || !start) {
    const sistaDagOmIdag = terminationLastDay(
      { contract_start_date: start, contract_end_date: null, notice_period_months: notice, renewal_mode: c.renewal_mode ?? null, contract_length: null },
      today
    ).lastDay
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

  // ── I bindningstiden ──
  const option = (c.renewal_mode ?? 'rolling') === 'option'
  const fast = c.renewal_mode === 'fixed'
  if (today < slut || option || fast) {
    const deadline = option || fast ? null : lastNoticeDay(slut, notice)
    const forlangning1 = addMonthsIso(slut, 12)
    const forlangning2 = addMonthsIso(slut, 24)
    const segment: Segment[] = []
    const delning = today < start ? start : today > slut ? slut : today
    if (delning > start) segment.push({ fran: start, till: delning, typ: 'passerat' })
    if (slut > delning) segment.push({ fran: delning, till: slut, typ: 'bindning' })
    if (!option && !fast) {
      segment.push({ fran: slut, till: forlangning1, typ: 'framtid', etikett: `Förlängning ${slut.slice(0, 4)}` })
      segment.push({ fran: forlangning1, till: forlangning2, typ: 'framtid', etikett: forlangning1.slice(0, 4) })
    }
    const avtalsAr = Math.min(bindningAr ?? 1, Math.floor(helaManader(start, today < start ? start : today) / 12) + 1)
    return {
      ...tom,
      lage: 'bindning',
      avtalsAr,
      periodStart: start,
      periodSlut: slut,
      andel: Math.min(1, Math.max(0, dagarMellan(start, today) / Math.max(1, dagarMellan(start, slut)))),
      manaderIn: helaManader(start, today),
      // Har årets sista uppsägningsdag passerat är förlängningen säker: nästa gäller året efter
      sistaUppsagningsdag: deadline ? (deadline >= today ? deadline : lastNoticeDay(forlangning1, notice)) : null,
      omMissasLoperTill: deadline ? (deadline >= today ? forlangning1 : forlangning2) : null,
      dagarKvar: Math.max(0, dagarMellan(today, slut)),
      kvar: arOchDagar(today, slut),
      nastaAvtalsar: nastaArsdag(),
      axelSlut: option || fast ? addDaysIso(slut, Math.max(30, Math.round(dagarMellan(forsta, slut) * 0.06))) : forlangning2,
      segment,
    }
  }

  // ── I ett förlängningsår ──
  let k = 1
  while (addMonthsIso(slut, 12 * k) <= today && k < 200) k++
  const periodSlut = addMonthsIso(slut, 12 * k)
  const periodStart = addMonthsIso(periodSlut, -12)
  const deadline = lastNoticeDay(periodSlut, notice)
  const nastaDeadline = deadline >= today ? deadline : lastNoticeDay(addMonthsIso(periodSlut, 12), notice)
  const omMissas = deadline >= today ? addMonthsIso(periodSlut, 12) : addMonthsIso(periodSlut, 24)
  const segment: Segment[] = [
    { fran: start, till: slut, typ: 'bindning', etikett: `Bindningstid ${start.slice(0, 4)} till ${addDaysIso(slut, -1).slice(0, 4)}` },
  ]
  for (let i = 1; i < k; i++) {
    const f = addMonthsIso(slut, 12 * (i - 1))
    segment.push({ fran: f, till: addMonthsIso(slut, 12 * i), typ: 'forlangt', etikett: `Förlängning ${f.slice(0, 4)}` })
  }
  segment.push({ fran: periodStart, till: periodSlut, typ: 'aktuellt', etikett: `${periodStart.slice(0, 4)}, nu` })
  segment.push({ fran: periodSlut, till: addMonthsIso(periodSlut, 12), typ: 'framtid', etikett: `${periodSlut.slice(0, 4)} om ingen säger upp` })
  return {
    ...tom,
    lage: 'forlangning',
    forlangningsAr: k,
    periodStart,
    periodSlut,
    andel: Math.min(1, Math.max(0, dagarMellan(periodStart, today) / Math.max(1, dagarMellan(periodStart, periodSlut)))),
    manaderIn: helaManader(periodStart, today),
    sistaUppsagningsdag: nastaDeadline,
    omMissasLoperTill: omMissas,
    dagarKvar: Math.max(0, dagarMellan(today, periodSlut)),
    kvar: arOchDagar(today, periodSlut),
    nastaAvtalsar: nastaArsdag(),
    axelStart: start,
    axelSlut: addMonthsIso(periodSlut, 12),
    segment,
  }
}
