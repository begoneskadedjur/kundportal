// Räkningen bakom sektionerna i fliken Översikt, utan React: kvoten per hink, månadstabellens rader och
// summor, CSV-exporten, kedjan från klick till faktura, uppladdningens läge och uppföljningens text.
// Rapporten för perioden (PDF) kan använda samma funktioner så att talen blir desamma som på sidan.

import { GRUPP_IDN, type AdsAndring, type DokumentAntal, type ForsaljningOversikt, type GruppBelopp, type GruppId } from '../../../../services/forsaljningOversiktService'
import type { MarknadOversikt, MarknadUtfall } from '../../../../services/marknadService'
import { datumNyckel, kr, plusDagar, tal } from '../../marknad/marknadFormat'
import { laddaNerCsv } from '../../webLeads/statistik/statistikData'
import type { StatusTon } from '../Sektion'
import { nyForsaljning, perAnnonskrona, type Kryss } from './oversiktData'
import { SPARAT_FRAN, type Hink } from './serier'

export const NB = String.fromCharCode(160)

/** Andel i hela procent: "16 %", eller "–" när nämnaren inte är positiv. */
export const andelText = (del: number, hel: number) => (hel > 0 ? `${tal((del / hel) * 100)}${NB}%` : '–')

/** Andel 0..1 i hela procent. */
export const procentText = (a: number | null) => (a == null ? '–' : `${tal(a * 100)}${NB}%`)

/** Belopp på y-axeln: 250 tkr. */
export const tkr = (v: number) => (Math.abs(v) >= 1000 ? `${tal(v / 1000)}${NB}tkr` : tal(v))

// ---------- Kvoten per hink ----------

export interface KvotPunkt {
  ny: number | null
  spar: number | null
  /** Text när kvoten inte ritas: pågår, ej mätt, delvis, ej meningsfull. */
  nyText: string
  sparText: string
}

/** Kvoterna för en hink enligt kryssen. Delvis annonsdata och pågående månad ger ingen kvot. */
export function kvotFor(h: Hink, kryss: Kryss): KvotPunkt {
  if (h.pagar) return { ny: null, spar: null, nyText: 'pågår', sparText: '' }
  if (h.annonskostnad == null) return { ny: null, spar: null, nyText: 'ej mätt', sparText: '' }
  if (h.annonsDelvis) return { ny: null, spar: null, nyText: 'delvis', sparText: '' }
  const ny = perAnnonskrona(nyForsaljning(h.grupper, h.offertAter, kryss), h.annonskostnad)
  const spar = h.sparat == null ? null : perAnnonskrona(h.sparat, h.annonskostnad)
  return {
    ny,
    spar,
    nyText: ny == null ? (h.annonskostnad > 0 ? 'ej meningsfull' : 'ej mätt') : tal(ny, 2),
    sparText: spar == null ? '' : tal(spar, 2),
  }
}

// ---------- Månadstabellen ----------

/** Oneflow-dokumenten räknas från 2026-05-01. */
export const DOKUMENT_FRAN = '2026-05-01'

export const TABELL_GRUPPER: Array<{ id: GruppId; rubrik: string }> = [
  { id: 'engang_ny', rubrik: 'Engång ny' },
  { id: 'engang_aterkommande', rubrik: 'Engång återk.' },
  { id: 'engang_ramkund', rubrik: 'Ramkund' },
  { id: 'merforsaljning', rubrik: 'Merförsäljning' },
  { id: 'avtal_nytt', rubrik: 'Nya avtal' },
]

export interface Tabellrad {
  nyckel: string
  manad: string
  status: string
  statusTitel?: string
  ton: StatusTon
  annons: number | null
  annonsDelvis: boolean
  grupper: GruppBelopp
  ny: number
  kvot: number | null
  kvotText: string
  sparat: number | null
  forfragningar: number | null
  offerter: number | null
  avtal: number | null
  lopande: number
  totalt: number
  iPerioden: boolean
  summa?: boolean
}

export interface PeriodUnderlag {
  fran: string
  till: string
  annonskostnad: number
  grupper: GruppBelopp
  offertAter: Partial<GruppBelopp>
  sparat: number
  belopp: number
  forfragningar: number | null
  offerter: number | null
  avtal: number | null
}

/** Periodens summarad i månadstabellen, ur samma underlag som fliken Översikt visar. */
export function periodUnderlag(
  o: ForsaljningOversikt,
  offertAter: Partial<GruppBelopp> | null,
  forfragningar: number | null,
  dokument: Pick<DokumentAntal, 'offerter' | 'avtal'> | null,
  fran: string,
  till: string,
): PeriodUnderlag {
  const grupper = Object.fromEntries(GRUPP_IDN.map((id) => [id, o.grupper[id].belopp])) as GruppBelopp
  return {
    fran,
    till,
    annonskostnad: o.annonskostnad,
    grupper,
    offertAter: offertAter ?? {},
    sparat: o.sparat.webb.belopp,
    belopp: o.belopp,
    forfragningar,
    offerter: dokument?.offerter ?? null,
    avtal: dokument?.avtal ?? null,
  }
}

export function manadStatus(h: Pick<Hink, 'pagar' | 'niva'>): { text: string; ton: StatusTon } {
  if (h.pagar) return { text: 'Pågår', ton: 'varning' }
  if (h.niva === 'C') return { text: 'Klar, bara engång och avtal säkra', ton: 'varning' }
  if (h.niva === 'B') return { text: 'Klar, ny kund prövad mot historik från 2026-02-02', ton: 'neutral' }
  return { text: 'Klar', ton: 'ok' }
}

/** Raderna i tabellen, nyast först, och summaraderna för månaderna och för perioden. */
export function tabellrader(
  hinkar: Hink[],
  kryss: Kryss,
  forfragningar: Record<string, number> | null,
  dokument: Array<{ manad: string; offerter: number; avtal: number }> | null,
  period: PeriodUnderlag | null,
): { rader: Tabellrad[]; summor: Tabellrad[] } {
  const dok = new Map((dokument ?? []).map((d) => [d.manad, d]))
  const rader = hinkar
    .map((h): Tabellrad => {
      const s = manadStatus(h)
      const k = kvotFor(h, kryss)
      const dm = h.till < DOKUMENT_FRAN ? null : (dok.get(h.nyckel) ?? (dokument ? { offerter: 0, avtal: 0 } : null))
      return {
        nyckel: h.nyckel,
        manad: h.nyckel,
        status: s.text,
        statusTitel: h.nivaText ?? undefined,
        ton: s.ton,
        annons: h.annonskostnad,
        annonsDelvis: h.annonsDelvis,
        grupper: h.grupper,
        ny: nyForsaljning(h.grupper, h.offertAter, kryss),
        kvot: k.ny,
        kvotText: k.nyText,
        sparat: h.sparat,
        forfragningar: h.till < SPARAT_FRAN || !forfragningar ? null : (forfragningar[h.nyckel] ?? 0),
        offerter: dm ? dm.offerter : null,
        avtal: dm ? dm.avtal : null,
        lopande: h.grupper.avtal_lopande,
        totalt: h.belopp,
        iPerioden: h.iPerioden,
      }
    })
    .reverse()

  const summor: Tabellrad[] = []
  if (rader.length) {
    const sum = (f: (r: Tabellrad) => number | null) => {
      const v = rader.map(f).filter((x): x is number => x != null)
      return v.length ? v.reduce((a, b) => a + b, 0) : null
    }
    const grupper = Object.fromEntries(Object.keys(rader[0]!.grupper).map((id) => [id, sum((r) => r.grupper[id as GruppId]) ?? 0])) as GruppBelopp
    // Kvoten för månaderna räknar bara månader med hel annonskostnad (inte pågående eller delvis)
    const hela = rader.filter((r) => r.kvot != null || r.kvotText === 'ej meningsfull')
    const kvotM = perAnnonskrona(
      hela.reduce((a, r) => a + r.ny, 0),
      hela.reduce((a, r) => a + (r.annons ?? 0), 0),
    )
    summor.push({
      nyckel: 'manader',
      manad: `${rader[rader.length - 1]!.manad} till ${rader[0]!.manad}`,
      status: '',
      ton: 'neutral',
      annons: sum((r) => r.annons),
      annonsDelvis: false,
      grupper,
      ny: sum((r) => r.ny) ?? 0,
      kvot: kvotM,
      kvotText: kvotM == null ? '–' : tal(kvotM, 2),
      sparat: sum((r) => r.sparat),
      forfragningar: sum((r) => r.forfragningar),
      offerter: sum((r) => r.offerter),
      avtal: sum((r) => r.avtal),
      lopande: sum((r) => r.lopande) ?? 0,
      totalt: sum((r) => r.totalt) ?? 0,
      iPerioden: false,
      summa: true,
    })
  }
  if (period) {
    const ny = nyForsaljning(period.grupper, period.offertAter, kryss)
    const kvot = perAnnonskrona(ny, period.annonskostnad)
    summor.push({
      nyckel: 'perioden',
      manad: `Perioden ${period.fran} till ${period.till}`,
      status: '',
      ton: 'neutral',
      annons: period.annonskostnad,
      annonsDelvis: false,
      grupper: period.grupper,
      ny,
      kvot,
      kvotText: kvot == null ? (period.annonskostnad > 0 ? 'ej meningsfull' : '–') : tal(kvot, 2),
      sparat: period.sparat,
      forfragningar: period.forfragningar,
      offerter: period.offerter,
      avtal: period.avtal,
      lopande: period.grupper.avtal_lopande,
      totalt: period.belopp,
      iPerioden: true,
      summa: true,
    })
  }
  return { rader, summor }
}

export const EJ_MATT = 'ej mätt'

export function exporteraCsv(rader: Tabellrad[], summor: Tabellrad[], filnamn: string) {
  const rubriker = [
    'Månad',
    'Status',
    'Annonskostnad',
    ...TABELL_GRUPPER.map((c) => c.rubrik),
    'Ny försäljning',
    'Kronor per annonskrona',
    'Spårat webb',
    'Förfrågningar',
    'Offerter',
    'Avtalsförslag',
    'Löpande avtal',
    'Totalt fakturerat',
  ]
  const v = (n: number | null) => (n == null ? EJ_MATT : Math.round(n))
  const ut = [...rader, ...summor].map((r) => [
    r.manad,
    r.status,
    v(r.annons),
    ...TABELL_GRUPPER.map((c) => Math.round(r.grupper[c.id])),
    Math.round(r.ny),
    r.kvot == null ? r.kvotText : Number(r.kvot.toFixed(2)),
    v(r.sparat),
    v(r.forfragningar),
    v(r.offerter),
    v(r.avtal),
    Math.round(r.lopande),
    Math.round(r.totalt),
  ])
  laddaNerCsv(filnamn, rubriker, ut)
}

// ---------- Från annonsklick till faktura ----------

/** Uppladdningen till Google räknas som stillastående efter så här många dagar (samma som sidhuvudet). */
export const UPPLADDNING_STILLA_DAGAR = 7

/** Senaste uppladdning till Google (ÅÅÅÅ-MM-DD) om den står still, annars null. */
export function uppladdningStillaSedan(u: MarknadUtfall, idag = datumNyckel(new Date())): string | null {
  const senast = u.uppladdning
    .map((x) => x.senast)
    .filter((x): x is string => !!x)
    .sort()
    .pop()
  if (!senast) return null
  const dag = datumNyckel(new Date(senast))
  return dag < plusDagar(idag, -UPPLADDNING_STILLA_DAGAR) ? dag : null
}

export interface KedjeSteg {
  steg: string
  ads: string
  kostnad: string
  alla: string
  andel: number | null
}

export function kedjeSteg(annonskostnad: number, o: MarknadOversikt, u: MarknadUtfall): KedjeSteg[] {
  const per = (n: number, enhet: string, dec = 0) => (n > 0 ? `${kr(annonskostnad / n, dec)} per ${enhet}` : '–')
  const andel = (a: number, b: number) => (b > 0 ? a / b : null)
  const ga = u.google_ads
  const al = u.alla
  const konv = Number(o.totalt.konverteringar) || 0
  return [
    { steg: 'Klick', ads: tal(o.totalt.klick), kostnad: per(o.totalt.klick, 'klick', 2), alla: EJ_MATT, andel: null },
    { steg: 'Googles konverteringar', ads: tal(konv, konv % 1 ? 1 : 0), kostnad: per(konv, 'konvertering'), alla: EJ_MATT, andel: null },
    { steg: 'Förfrågningar', ads: tal(ga.forfragningar), kostnad: per(ga.forfragningar, 'förfrågan'), alla: tal(al.forfragningar), andel: andel(ga.forfragningar, al.forfragningar) },
    { steg: 'Bokade', ads: tal(ga.bokat), kostnad: per(ga.bokat, 'bokad'), alla: tal(al.bokat), andel: andel(ga.bokat, al.bokat) },
    { steg: 'Vunna och fakturerade', ads: tal(ga.genomfort), kostnad: per(ga.genomfort, 'vunnen'), alla: tal(al.genomfort), andel: andel(ga.genomfort, al.genomfort) },
    {
      steg: 'Fakturerat hittills',
      ads: kr(ga.genomfort_varde),
      kostnad: annonskostnad > 0 ? `${tal(ga.genomfort_varde / annonskostnad, 2)} kronor per annonskrona` : '–',
      alla: kr(al.genomfort_varde),
      andel: andel(ga.genomfort_varde, al.genomfort_varde),
    },
  ]
}

// ---------- Senaste mot Google Ads ----------

/** Uppföljningens läge i klartext: dag 28 om den finns, annars dag 14, annars när den blir klar. */
export function uppfoljningText(a: AdsAndring): { text: string; ton: StatusTon } {
  const tonFor = (u: string): StatusTon => (u === 'Bättre' ? 'ok' : u === 'Sämre' ? 'fel' : 'neutral')
  if (a.dag28 && a.dag28.utlatande !== 'För tidigt') return { text: `dag 28: ${a.dag28.utlatande.toLowerCase()}`, ton: tonFor(a.dag28.utlatande) }
  if (a.dag14 && a.dag14.utlatande !== 'För tidigt') {
    const klar = a.dag28?.klar_dag ? `, dag 28 klar ${a.dag28.klar_dag}` : ''
    return { text: `dag 14: ${a.dag14.utlatande.toLowerCase()}${klar}`, ton: tonFor(a.dag14.utlatande) }
  }
  const klar = a.dag14?.klar_dag ?? a.dag28?.klar_dag
  return { text: klar ? `uppföljning från ${klar}` : 'uppföljning väntar', ton: 'neutral' }
}
