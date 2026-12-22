// src/components/admin/customers/record/kundkort3/loptid/loptid.ts
// Räknar fram det avsnittet Löptid och uppsägning visar (kundkort 3, etapp 7):
// löptidsstapeln, faktaraderna, Det här händer för hela avtalet och för en
// enhet, och arvsstegen för en enhets uppsägning. Rena funktioner med tester.
//
// Datumen kommer från samma ställen som resten av kortet: sista
// uppsägningsdag ur kundkortTal.sistaUppsagningsdag (samma som huvudet),
// besked om option ur beslutOmOptionSenast och sista dagen vid uppsägning i
// dag ur avtalsTidslinje (terminationLastDay, samma som uppsägningsrutan).
// Uppsägningens regler (contractLifecycle, api/avetablering.ts) ändras inte.

import type { RecordContract } from '../../../../../../hooks/useCustomerRecord'
import { avtalsTidslinje, dagarMellan, type TidslinjeAvtal } from '../../../../../../shared/avtalsTidslinje'
import { siteTerminability, type SiteTerminability } from '../../../../../../shared/avetablering'
import { avtaletsSistaDag, beslutOmOptionSenast, datum, sistaUppsagningsdag } from '../../../../../../shared/kundkortTal'
import type { TreeContract, TreeUnit } from '../../kundkort2/selection'
import type { ArvsSteg } from '../enhetslista'

/** Uppsägningstid när avtalet saknar egen (samma som servern) */
export const STANDARD_UPPSAGNINGSTID = 2

export type Ton = 'gul' | 'rod' | null

export interface Stapel {
  start: string
  /** Stapelns slut (null = tills vidare utan slutdag) */
  slut: string | null
  slutEtikett: string
  /** Datumet mitt på stapeln: sista uppsägningsdag, besked om option eller uppsägningen */
  mitt: string | null
  mittEtikett: string
  /** Var i dag och mittdatumet ligger, 0 till 100 */
  idagPos: number
  mittPos: number | null
}

export interface FaktaRad {
  etikett: string
  varde: string
  not?: string | null
  ton?: Ton
}

export interface LoptidsVy {
  lage: 'bindning' | 'forlangning' | 'uppsagt' | 'tillsvidare'
  stapel: Stapel | null
  vanster: FaktaRad[]
  hoger: FaktaRad[]
  /** Samma dag som huvudet visar */
  sistaUppsagningsdag: string | null
  beskedSenast: string | null
  /** Sista dagen om avtalet sägs upp i dag (null när det redan är uppsagt) */
  sistaDagOmIdag: string | null
  /** Uppsagt: sista dagen */
  sistaDag: string | null
  /** Texten efter "Sägs avtalet upp i dag blir sista dagen <datum>." */
  efterMening: string
}

const manader = (n: number) => `${n} ${n === 1 ? 'månad' : 'månader'}`

/** Avtalet i den form tidslinjen räknar på (samma mappning som AvtalsTidslinje) */
export function tidslinjeAvtal(c: RecordContract): TidslinjeAvtal {
  return {
    contract_start_date: c.contract_start_date ?? (c as { start_date?: string | null }).start_date ?? null,
    contract_end_date: c.contract_end_date ?? null,
    notice_period_months: c.notice_period_months ?? null,
    renewal_mode: c.renewal_mode ?? null,
    terminated_at: c.terminated_at ?? null,
    effective_end_date: c.effective_end_date ?? null,
    signed_at: (c as { signed_at?: string | null }).signed_at ?? null,
    contract_length: (c as { contract_length?: string | null }).contract_length ?? null,
  }
}

function pos(start: string, slut: string, d: string): number {
  const total = Math.max(1, dagarMellan(start, slut))
  return Math.max(0, Math.min(100, (dagarMellan(start, d) / total) * 100))
}

/** Löptiden: stapeln, faktaraderna och meningen under */
export function loptidsVy(c: RecordContract, today: string): LoptidsVy {
  const ta = tidslinjeAvtal(c)
  const t = avtalsTidslinje(ta, today)
  const start = ta.contract_start_date ? datum(ta.contract_start_date) : null
  const mode = c.renewal_mode ?? 'rolling'
  const option = mode === 'option'
  const fast = mode === 'fixed'
  const notice = c.notice_period_months ?? null
  const noticeText = notice != null ? manader(notice) : `${manader(STANDARD_UPPSAGNINGSTID)} (standard)`
  const sistaUpps = sistaUppsagningsdag(c, today)
  const besked = beslutOmOptionSenast(c)
  const uppsagt = t.lage === 'uppsagt'

  // Stapelns slut och etikett per läge
  let slut: string | null
  let slutEtikett: string
  if (uppsagt) {
    slut = t.sistaDag
    slutEtikett = 'sista dag'
  } else if (t.lage === 'tillsvidare') {
    slut = t.sistaDagOmIdag
    slutEtikett = 'sista dag vid uppsägning i dag'
  } else if (t.lage === 'forlangning') {
    slut = t.periodSistaDag
    slutEtikett = 'förlängningsåret slutar'
  } else {
    slut = avtaletsSistaDag(c) ?? t.bindningSistaDag
    slutEtikett = option || fast ? 'avtalet slutar' : 'bindningens sista dag'
  }
  const mitt = uppsagt ? t.uppsagd : sistaUpps ?? besked
  const mittEtikett = uppsagt ? 'uppsagt' : !sistaUpps && besked ? 'besked om option senast' : 'sista uppsägningsdag'

  const stapel: Stapel | null =
    start && slut
      ? {
          start,
          slut,
          slutEtikett,
          mitt,
          mittEtikett,
          idagPos: pos(start, slut, today),
          mittPos: mitt ? pos(start, slut, mitt) : null,
        }
      : start
        ? { start, slut: null, slutEtikett: 'tills vidare', mitt, mittEtikett, idagPos: 100, mittPos: null }
        : null

  const avtalstid = uppsagt
    ? `${start ?? 'okänt'} till ${t.sistaDag ?? 'okänt'}`
    : mode === 'rolling'
      ? `${start ?? 'okänt'}, tills vidare`
      : `${start ?? 'okänt'} till ${slut ?? 'okänt'}`

  const vanster: FaktaRad[] = [
    { etikett: 'Avtalstid', varde: avtalstid },
    { etikett: 'Bindningens sista dag', varde: t.bindningSistaDag ?? 'ingen bindningstid' },
    { etikett: 'Uppsägningstid', varde: noticeText },
  ]

  const hoger: FaktaRad[] = []
  if (uppsagt) {
    hoger.push({ etikett: 'Uppsagt', varde: t.uppsagd ?? 'okänt datum' })
    hoger.push({ etikett: 'Sista dag', varde: t.sistaDag ?? 'okänd', ton: 'rod' })
  } else {
    hoger.push({
      etikett: 'Förlängning',
      varde: option ? 'Option på förlängning' : fast ? 'Fast slutdatum, förlängs inte' : t.lage === 'tillsvidare' ? 'Löper tills vidare' : 'Rullar vidare ett år i taget',
    })
    hoger.push(
      sistaUpps
        ? { etikett: 'Sista uppsägningsdag', varde: sistaUpps, ton: 'gul' }
        : {
            etikett: 'Sista uppsägningsdag',
            varde:
              option || fast
                ? 'Ingen, avtalet förlängs inte av sig självt'
                : `Ingen, ${noticeText.replace(' (standard)', '')} uppsägning när som helst`,
          }
    )
    if (option) {
      hoger.push({
        etikett: 'Option',
        varde: c.option_until ? `till ${datum(c.option_until)}` : 'slutdatum för optionen saknas',
        not: besked ? `besked senast ${besked}` : 'besked senast saknas',
        ton: besked ? null : 'gul',
      })
    }
  }

  const efter = [
    sistaUpps ? 'Missas sista uppsägningsdagen löper avtalet ett år till.' : null,
    t.lage === 'tillsvidare' ? 'Inget avtal stoppas automatiskt.' : 'Inget avtal stoppas automatiskt, kundansvarig får en påminnelse.',
  ]
    .filter(Boolean)
    .join(' ')

  return {
    lage: t.lage,
    stapel,
    vanster,
    hoger,
    sistaUppsagningsdag: sistaUpps,
    beskedSenast: besked,
    sistaDagOmIdag: uppsagt ? null : t.sistaDagOmIdag,
    sistaDag: uppsagt ? t.sistaDag : null,
    efterMening: efter,
  }
}

// ---------------------------------------------------------------------------
// Det här händer

export interface HanderRad {
  etikett: string
  varde: string
  not?: string | null
}

export function kr(n: number): string {
  return `${Math.round(n).toLocaleString('sv-SE')} kr`
}

const stationer = (n: number) => `${n} ${n === 1 ? 'station' : 'stationer'}`

/** Det här händer när hela avtalet sägs upp i dag */
export function avtaletHander(a: {
  sistaDag: string | null
  /** Avtalets stationer på plats (ute och inne) */
  stationer: number
  /** Varav tilläggsstationer */
  tillagg: number
  avgift: number
  harPremie: boolean
}): HanderRad[] {
  const avtalets = Math.max(0, a.stationer - a.tillagg)
  return [
    { etikett: 'Sista dag', varde: a.sistaDag ?? 'räknas fram i rutan', not: 'räknas fram ur bindnings- och uppsägningstid, kan inte ändras här' },
    { etikett: 'Besök efter sista dag', varde: 'tas bort ur schemat' },
    {
      etikett: 'Avetablering',
      varde: avtalets > 0 ? `bokas för ${stationer(avtalets)}` : 'ingen, inga avtalsstationer att hämta',
      not: [`avgift ${kr(a.avgift)}`, a.tillagg > 0 ? `${stationer(a.tillagg).replace('station', 'tilläggsstation')} hämtas när deras betalda period är slut` : null]
        .filter(Boolean)
        .join(', '),
    },
    {
      etikett: 'Fakturor',
      varde: a.harPremie ? 'premien faktureras till och med sista dag, utkast därefter tas bort' : 'inga utkast påverkas, ärenden faktureras som vanligt',
    },
  ]
}

/** Regeln för att säga upp en enhet (samma som enhetens inställningar använde) */
export function enhetensRegel(tc: TreeContract, unit: TreeUnit): SiteTerminability {
  const del = unit.partId ? tc.parts.find((p) => p.part.id === unit.partId) ?? null : null
  const iSammaDel = (del ? del.units : tc.units.filter((u) => !u.partId)).filter((u) => !u.activeTo && u.serviceMode !== 'on_demand').length
  return siteTerminability({
    part: del ? { id: del.part.id, pricing_model: del.part.pricing_model, unit_price: del.part.unit_price } : null,
    serviceMode: unit.serviceMode,
    sitesInPart: Math.max(1, iSammaDel),
  })
}

/** Det här händer när en enhet sägs upp i dag */
export function enhetenHander(a: {
  sistaDag: string | null
  stationer: number
  tillagg: number
  regel: SiteTerminability
  delNamn: string | null
  vidBehov: boolean
}): HanderRad[] {
  const avtalets = Math.max(0, a.stationer - a.tillagg)
  const { regel } = a
  const premie: HanderRad = !regel.allowed
    ? { etikett: 'Premien', varde: 'enheten kan inte sägas upp ensam', not: regel.reason }
    : regel.premiumChangePerYear < 0
      ? { etikett: 'Premien', varde: `minskar med ${kr(-regel.premiumChangePerYear)} per år efter sista dag`, not: 'delen har pris per enhet' }
      : regel.endsPart
        ? { etikett: 'Premien', varde: `${a.delNamn ?? 'delen'} avslutas och delens premie försvinner`, not: 'enheten är ensam i en del med fast pris' }
        : { etikett: 'Premien', varde: a.vidBehov ? 'enheten är på avrop, ingen premie ändras' : 'ingen premie för enheten, inget pris ändras' }
  return [
    { etikett: 'Sista dag', varde: a.sistaDag ?? 'räknas fram i rutan', not: 'samma regel som för avtalet' },
    { etikett: 'Besök efter sista dag', varde: 'tas bort för enheten' },
    {
      etikett: 'Avetablering',
      varde: avtalets > 0 ? `bokas för ${stationer(avtalets)}` : 'ingen, inga avtalsstationer att hämta',
      not: a.tillagg > 0 ? 'tilläggsstationerna löper tills deras betalda period är slut' : null,
    },
    premie,
  ]
}

// ---------------------------------------------------------------------------
// Arvsstegen för en enhets uppsägning: enhet, region eller del, avtal, kund

export function uppsagningsStege(a: {
  enhet: { namn: string; activeTo: string | null } | null
  region: { namn: string } | null
  del: { namn: string } | null
  avtal: { namn: string; uppsagtSistaDag: string | null; uppsagt: boolean; notice: number | null }
  kund: { namn: string; notice: number | null }
}): ArvsSteg[] {
  const steg: Omit<ArvsSteg, 'galler'>[] = []
  if (a.enhet) steg.push({ niva: 'enhet', namn: a.enhet.namn, varde: a.enhet.activeTo ? `uppsagd, sista dag ${datum(a.enhet.activeTo)}` : null })
  if (a.region) steg.push({ niva: 'region', namn: a.region.namn, varde: null })
  if (a.del) steg.push({ niva: 'del', namn: a.del.namn, varde: null })
  steg.push({
    niva: 'avtal',
    namn: a.avtal.namn,
    varde: a.avtal.uppsagt
      ? `uppsagt, sista dag ${a.avtal.uppsagtSistaDag ?? 'okänd'}`
      : a.avtal.notice != null
        ? `${manader(a.avtal.notice)} uppsägningstid`
        : `${manader(STANDARD_UPPSAGNINGSTID)} uppsägningstid (standard)`,
  })
  steg.push({ niva: 'kund', namn: a.kund.namn, varde: a.kund.notice != null ? `${manader(a.kund.notice)} på kundkortet` : null })
  const vinnare = steg.find((s) => s.varde)?.niva ?? null
  return steg.map((s) => ({ ...s, galler: s.niva === vinnare }))
}

// ---------------------------------------------------------------------------
// Enheterna i rutan Säg upp en enhet

/** Enheter som kan väljas: egen omfattningsrad och inte redan uppsagda */
export function enheterAttSagaUpp(units: TreeUnit[]): TreeUnit[] {
  return units.filter((u) => !!u.contractSiteId && !u.activeTo)
}

/** Redan uppsagda enheter i avtalet, den som slutar först överst */
export function uppsagdaEnheter(units: TreeUnit[]): TreeUnit[] {
  return units.filter((u) => !!u.activeTo).sort((a, b) => (a.activeTo ?? '').localeCompare(b.activeTo ?? ''))
}

/** Förvald enhet: den valda i urvalet om den går att säga upp, annars den första */
export function forvaldEnhet(lista: TreeUnit[], valdUnitId: string | null): { unit: TreeUnit | null; kalla: 'vald i urvalet' | 'exempel' | null } {
  const vald = valdUnitId ? lista.find((u) => u.unitId === valdUnitId) ?? null : null
  if (vald) return { unit: vald, kalla: 'vald i urvalet' }
  return lista[0] ? { unit: lista[0], kalla: 'exempel' } : { unit: null, kalla: null }
}
