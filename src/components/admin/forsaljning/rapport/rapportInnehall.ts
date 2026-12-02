// Innehållet i rapporten för perioden (PDF), utan att rita. Bygger en lista med avsnitt (text, rutor,
// tabeller och diagramdata) ur samma rena funktioner som flikarna använder, så att rapporten visar
// samma tal som sidan: oversiktData.ts och berakning.ts (Översikt), statistikData.ts och
// forfragningarData.ts (Förfrågningar), dokumentVisning.ts (Offerter och avtal), perTjanstRad.ts
// (Annonser) och atgarderVisning.ts (Åtgärder). Ny försäljning följer användarens egna kryss (lasKryss).
// Ritningen med jsPDF står i rapportPdf.ts. Testad i rapportInnehall.test.ts.
//
// Inga kundnamn och inga personuppgifter utöver personalens namn (ansvarig för offerter och avtal).

import { GRUPP_IDN, type AdsAndring as OversiktAndring, type GruppBelopp } from '../../../../services/forsaljningOversiktService'
import type { AdsAndring } from '../../../../services/adsAtgarderService'
import { kr, tal } from '../../marknad/marknadFormat'
import { grupp, hinkar as statHinkar, totalt } from '../../webLeads/statistik/statistikData'
import { GRUPPER, OFFERT_ATER_NAMN, andelAv, ingarText, nyForsaljning, perAnnonskrona, stapelDelar, type Kryss, type StapelDel } from '../oversikt/oversiktData'
import { manadsHinkar, type Hink } from '../oversikt/serier'
import { EJ_MATT, andelText, kedjeSteg, periodUnderlag, procentText, tabellrader } from '../oversikt/berakning'
import { utfallsrader } from '../forfragningar/forfragningarData'
import { perAnsvarigVisning, utfallRaderAlla, type Utfallsrad as DokUtfallsrad } from '../dokument/dokumentVisning'
import { perTjanstRad } from '../annonser/perTjanstRad'
import { forslagLage, kortKampanj, svarText, uppfoljningText, utlatandeFor } from '../atgarder/atgarderVisning'
import { serieFarger } from '../farger'
import type { AvtalsLage } from '../urval'
import type { RapportData } from './rapportData'

// ---------- Modellen ----------

export interface Kolumn {
  rubrik: string
  hoger?: boolean
  /** Relativ bredd, standard 1. */
  bredd?: number
}

export interface Serie {
  namn: string
  farg: string
  varden: number[]
}

export type Block =
  | { typ: 'text'; text: string; dampad?: boolean }
  | { typ: 'ruta'; titel: string; rader: Array<[string, string]> }
  | { typ: 'tabell'; titel?: string; kolumner: Kolumn[]; rader: string[][]; fet?: number[] }
  | {
      typ: 'staplar'
      titel: string
      etiketter: string[]
      serier: Serie[]
      /** Staplade (delar av samma stapel) eller sida vid sida. */
      staplat: boolean
      linje?: { namn: string; farg: string; varden: Array<number | null> }
      /** Staplar i perioden ritas med fet etikett. */
      markerade?: boolean[]
    }
  | { typ: 'liggande'; titel: string; farg: string; rader: Array<{ namn: string; varde: number; text: string }> }

export interface Avsnitt {
  rubrik: string
  block: Block[]
}

export interface Rapport {
  titel: string
  undertitel: string
  fran: string
  till: string
  filnamn: string
  metadata: Array<[string, string]>
  avsnitt: Avsnitt[]
}

export interface RapportVal {
  fran: string
  till: string
  avtal: AvtalsLage
  kryss: Kryss
  /** ÅÅÅÅ-MM-DD, dagen rapporten tas ut. */
  idag: string
}

// ---------- Format ----------

/** Filnamnet: Forsaljning_och_marknad_2026-10-05_till_2026-12-01.pdf */
export function rapportFilnamn(fran: string, till: string): string {
  return `Forsaljning_och_marknad_${fran}_till_${till}.pdf`
}

const ellerEjMatt = (n: number | null, f: (n: number) => string = kr) => (n == null ? EJ_MATT : f(n))
const antal = (n: number | null | undefined) => (n == null ? '–' : tal(n))
const belopp = (n: number | null | undefined) => (n == null ? '–' : kr(n))
const vinst = (p: number | null) => (p == null ? '–' : `${tal(p)}\u00a0%`)

/** Kortar en text till högst n tecken vid ett ordslut. */
export function korta(text: string, n: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= n) return t
  const cut = t.slice(0, n - 1)
  const sista = cut.lastIndexOf(' ')
  return `${(sista > n * 0.6 ? cut.slice(0, sista) : cut).replace(/[,.:;]$/, '')}…`
}

const GRUPP_NAMN_RAPPORT: Record<StapelDel, string> = {
  ...(Object.fromEntries(GRUPPER.map((g) => [g.id, g.namn])) as Record<(typeof GRUPP_IDN)[number], string>),
  offert_ater: OFFERT_ATER_NAMN,
}

// ---------- Avsnitten ----------

function avsnittPerioden(d: RapportData, v: RapportVal): Avsnitt {
  const o = d.oversikt.oversikt!
  const periodGrupper = Object.fromEntries(GRUPP_IDN.map((id) => [id, o.grupper[id].belopp])) as GruppBelopp
  const offertPeriod = d.oversikt.offert?.perioden ?? null
  const ny = nyForsaljning(periodGrupper, offertPeriod, v.kryss)
  const kvot = perAnnonskrona(ny, o.annonskostnad)
  const kvotText = kvot == null ? (o.annonskostnad > 0 ? 'ej meningsfull' : '–') : tal(kvot, 2)
  const block: Block[] = [
    {
      typ: 'ruta',
      titel: `${v.fran} till ${v.till}`,
      rader: [
        ['Annonskostnad', kr(o.annonskostnad)],
        ['Ny försäljning', kr(ny)],
        ['Kronor per annonskrona', kvotText],
        ['Spårat', `${kr(o.sparat.webb.belopp)}, varav Google Ads ${kr(o.sparat.google_ads.belopp)}`],
      ],
    },
    { typ: 'text', text: `Ny försäljning räknar ${ingarText(v.kryss)}. Kronor per annonskrona är ny försäljning delat med annonskostnaden.` },
    {
      typ: 'tabell',
      titel: 'Intäktsgrupperna i perioden',
      kolumner: [{ rubrik: 'Intäktsgrupp', bredd: 2.4 }, { rubrik: 'Fakturerat', hoger: true }, { rubrik: 'Fakturor', hoger: true }, { rubrik: 'Ny försäljning', hoger: true }],
      rader: [
        ...GRUPPER.map((g) => [g.namn, kr(o.grupper[g.id].belopp), tal(o.grupper[g.id].antal_fakturor), v.kryss.grupper[g.id] ? 'räknas' : '']),
        ...(v.kryss.offertAterkommande && !v.kryss.grupper.engang_aterkommande
          ? [[OFFERT_ATER_NAMN, kr(Object.values(offertPeriod ?? {}).reduce((a, b) => a + (b ?? 0), 0)), '', 'räknas']]
          : []),
        ['Allt fakturerat', kr(o.belopp), tal(o.antal_fakturor), kr(ny)],
      ],
      fet: [GRUPPER.length + (v.kryss.offertAterkommande && !v.kryss.grupper.engang_aterkommande ? 1 : 0)],
    },
  ]
  if (o.antal_krediter > 0) block.push({ typ: 'text', text: `${tal(o.antal_krediter)} kreditfakturor är dragna på sitt eget fakturadatum.`, dampad: true })
  return { rubrik: 'Perioden i sammanfattning', block }
}

/** Månadshinkarna som fliken Översikt ritar (samma anrop som i FlikOversikt). */
export function rapportHinkar(d: RapportData, v: Pick<RapportVal, 'fran' | 'till'>): Hink[] {
  const o = d.oversikt
  if (!o.manader) return []
  const andringar: OversiktAndring[] = o.atgarder?.genomforda ?? []
  return manadsHinkar(o.manader, o.offertSerie, andringar, { fran: v.fran, till: v.till }, o.oversikt?.datakallor.google_ads.forsta_dag ?? null)
}

function avsnittManader(d: RapportData, v: RapportVal, hinkar: Hink[]): Avsnitt {
  const o = d.oversikt.oversikt!
  if (!hinkar.length) return { rubrik: 'Intäkter och annonskostnad per månad', block: [{ typ: 'text', text: `Månaderna kunde inte hämtas: ${d.oversikt.fel.manader ?? 'okänt fel'}.` }] }
  const f = serieFarger(true)
  const ordning: StapelDel[] = [...GRUPP_IDN, 'offert_ater']
  const delar = hinkar.map((h) => stapelDelar(h.grupper, h.offertAter, v.kryss))
  const ids = ordning.filter((id) => delar.some((x) => x.some((p) => p.id === id)))
  const serier: Serie[] = ids.map((id) => ({
    namn: GRUPP_NAMN_RAPPORT[id],
    farg: f.grupp[id],
    varden: delar.map((x) => x.find((p) => p.id === id)?.varde ?? 0),
  }))
  const { rader, summor } = tabellrader(
    hinkar,
    v.kryss,
    d.oversikt.forfragningarPerManad,
    d.oversikt.dokumentSerie?.perManad ?? null,
    periodUnderlag(o, d.oversikt.offert?.perioden ?? null, d.oversikt.forfragningar?.n ?? null, d.oversikt.dokument, v.fran, v.till),
  )
  const radTill = (r: (typeof rader)[number]) => [
    r.manad,
    ellerEjMatt(r.annons),
    kr(r.ny),
    r.kvotText,
    ellerEjMatt(r.sparat),
    ellerEjMatt(r.forfragningar, tal),
    ellerEjMatt(r.offerter, tal),
    ellerEjMatt(r.avtal, tal),
    kr(r.lopande),
    kr(r.totalt),
  ]
  const pagar = hinkar.find((h) => h.pagar)
  return {
    rubrik: 'Intäkter och annonskostnad per månad',
    block: [
      {
        typ: 'staplar',
        titel: 'Ny försäljning per intäktsgrupp (staplar) och annonskostnad (linje), kronor',
        etiketter: hinkar.map((h) => h.etikett),
        serier,
        staplat: true,
        linje: { namn: 'Annonskostnad', farg: f.annonskostnad, varden: hinkar.map((h) => h.annonskostnad) },
        markerade: hinkar.map((h) => h.iPerioden),
      },
      {
        typ: 'tabell',
        titel: 'Månadssammanställning',
        kolumner: [
          { rubrik: 'Månad', bredd: 1.5 },
          { rubrik: 'Annons\u00adkostnad', hoger: true },
          { rubrik: 'Ny försäljning', hoger: true },
          { rubrik: 'Kronor per annons\u00adkrona', hoger: true },
          { rubrik: 'Spårat', hoger: true },
          { rubrik: 'Förfråg\u00adningar', hoger: true, bredd: 0.9 },
          { rubrik: 'Offerter', hoger: true, bredd: 0.8 },
          { rubrik: 'Avtals\u00adförslag', hoger: true, bredd: 0.9 },
          { rubrik: 'Löpande avtal', hoger: true },
          { rubrik: 'Totalt fakturerat', hoger: true },
        ],
        rader: [...rader, ...summor].map(radTill),
        fet: summor.map((_, i) => rader.length + i),
      },
      {
        typ: 'text',
        dampad: true,
        text: `Hela kalendermånader, nyast först; sista raden är perioden. ${pagar ? `${pagar.nyckel} pågår. ` : ''}Ej mätt: ingen Google Ads-data, förfrågningar och spårat före 2026-10-05, offerter och avtalsförslag före 2026-05-01.`,
      },
    ],
  }
}

function avsnittPortalFortnox(d: RapportData, hinkar: Hink[]): Avsnitt {
  const o = d.oversikt.oversikt!
  const f = serieFarger(true)
  const block: Block[] = []
  if (hinkar.length) {
    block.push({
      typ: 'staplar',
      titel: 'Allt fakturerat per månad: från portalen och för hand i Fortnox, kronor',
      etiketter: hinkar.map((h) => h.etikett),
      serier: [
        { namn: 'Från portalen', farg: f.kanal.portal, varden: hinkar.map((h) => Math.max(0, h.kanal.portal)) },
        { namn: 'För hand i Fortnox', farg: f.kanal.fortnox, varden: hinkar.map((h) => Math.max(0, h.kanal.fortnox)) },
      ],
      staplat: true,
      markerade: hinkar.map((h) => h.iPerioden),
    })
    block.push({
      typ: 'tabell',
      titel: 'Per månad',
      kolumner: [
        { rubrik: 'Månad' },
        { rubrik: 'Från portalen', hoger: true },
        { rubrik: 'För hand i Fortnox', hoger: true },
        { rubrik: 'Andel från portalen', hoger: true },
        { rubrik: 'Engångsförsäljning från portalen', hoger: true, bredd: 1.3 },
      ],
      rader: [...hinkar].reverse().map((h) => [
        h.nyckel,
        kr(h.kanal.portal),
        kr(h.kanal.fortnox),
        procentText(andelAv(Math.max(0, h.kanal.portal), Math.max(0, h.kanal.fortnox))),
        h.kanal.portalEngang == null || h.kanal.fortnoxEngang == null
          ? '–'
          : procentText(andelAv(Math.max(0, h.kanal.portalEngang), Math.max(0, h.kanal.fortnoxEngang))),
      ]),
    })
  } else {
    block.push({ typ: 'text', text: `Månaderna kunde inte hämtas: ${d.oversikt.fel.manader ?? 'okänt fel'}.` })
  }
  const grupprader = GRUPPER.map((g) => {
    const p = o.grupper[g.id].portal
    const fo = o.grupper[g.id].fortnox
    return [g.namn, kr(p.belopp), tal(p.antal_fakturor), kr(fo.belopp), tal(fo.antal_fakturor), procentText(andelAv(Math.max(0, p.belopp), Math.max(0, fo.belopp)))]
  })
  block.push({
    typ: 'tabell',
    titel: 'Per intäktsgrupp i perioden',
    kolumner: [
      { rubrik: 'Intäktsgrupp', bredd: 2.2 },
      { rubrik: 'Från portalen', hoger: true },
      { rubrik: 'Fakturor', hoger: true, bredd: 0.7 },
      { rubrik: 'För hand i Fortnox', hoger: true },
      { rubrik: 'Fakturor', hoger: true, bredd: 0.7 },
      { rubrik: 'Andel från portalen', hoger: true },
    ],
    rader: [
      ...grupprader,
      [
        'Allt fakturerat',
        kr(o.kanal.portal.belopp),
        tal(o.kanal.portal.antal_fakturor),
        kr(o.kanal.fortnox.belopp),
        tal(o.kanal.fortnox.antal_fakturor),
        procentText(andelAv(Math.max(0, o.kanal.portal.belopp), Math.max(0, o.kanal.fortnox.belopp))),
      ],
    ],
    fet: [grupprader.length],
  })
  return { rubrik: 'Portalen och Fortnox', block }
}

function avsnittForfragningar(d: RapportData, v: RapportVal): Avsnitt {
  const s = d.forfragningar
  if (!s) return { rubrik: 'Förfrågningar', block: [{ typ: 'text', text: `Förfrågningarna kunde inte hämtas: ${d.fel.forfragningar ?? 'okänt fel'}.` }] }
  const m = totalt(s.rader)
  const f = serieFarger(true)
  const block: Block[] = [
    {
      typ: 'liggande',
      titel: 'Från förfrågan till vunnen',
      farg: f.brand,
      rader: [
        { namn: 'Förfrågan', varde: m.n, text: tal(m.n) },
        { namn: 'Kontaktad', varde: m.kontaktade, text: `${tal(m.kontaktade)} (${andelText(m.kontaktade, m.n)})` },
        { namn: 'Bokad', varde: m.bokade, text: `${tal(m.bokade)} (${andelText(m.bokade, m.n)})` },
        { namn: 'Vunnen', varde: m.vunna, text: `${tal(m.vunna)} (${andelText(m.vunna, m.n)})` },
      ],
    },
    {
      typ: 'text',
      dampad: true,
      text: `Utan skräp (${tal(s.skrap)}), befintliga avtalskunder (${tal(s.befintliga)}) och arkiverade${s.arkiverade != null ? ` (${tal(s.arkiverade)})` : ''}. Värde, vunna: ${kr(m.varde)} på ${tal(m.med_varde)} affärer.`,
    },
  ]
  const kallor = grupp(s.rader, 'kanal')
  if (kallor.length) {
    block.push({
      typ: 'tabell',
      titel: 'Per källa',
      kolumner: [{ rubrik: 'Källa', bredd: 1.8 }, { rubrik: 'Förfrågningar', hoger: true }, { rubrik: 'Bokade', hoger: true }, { rubrik: 'Vunna', hoger: true }, { rubrik: 'Värde, vunna', hoger: true }],
      rader: [...kallor.map((k) => [k.namn, tal(k.n), tal(k.bokade), tal(k.vunna), kr(k.varde)]), ['Totalt', tal(m.n), tal(m.bokade), tal(m.vunna), kr(m.varde)]],
      fet: [kallor.length],
    })
  }
  const utfall = utfallsrader(s.rader, statHinkar(v.fran, v.till, 'manad'), 'manad', v.idag)
  if (utfall.length) {
    const sum = utfall.reduce((a, r) => ({ n: a.n + r.n, vunna: a.vunna + r.vunna, pagar: a.pagar + r.pagar, forlorade: a.forlorade + r.forlorade, aldrig: a.aldrig + r.aldrigBokade }), {
      n: 0,
      vunna: 0,
      pagar: 0,
      forlorade: 0,
      aldrig: 0,
    })
    block.push({
      typ: 'tabell',
      titel: 'Vad förfrågningarna har blivit, efter den månad de kom in',
      kolumner: [
        { rubrik: 'Månad', bredd: 1.3 },
        { rubrik: 'Förfrågningar', hoger: true },
        { rubrik: 'Vunna', hoger: true },
        { rubrik: 'Pågår', hoger: true },
        { rubrik: 'Förlorade efter bokning', hoger: true, bredd: 1.3 },
        { rubrik: 'Aldrig bokade', hoger: true },
      ],
      rader: [
        ...utfall.map((r) => [`${r.b.slice(0, 7)}${r.omogen ? ' (ung)' : ''}`, tal(r.n), tal(r.vunna), tal(r.pagar), tal(r.forlorade), tal(r.aldrigBokade)]),
        ['Perioden', tal(sum.n), tal(sum.vunna), tal(sum.pagar), tal(sum.forlorade), tal(sum.aldrig)],
      ],
      fet: [utfall.length],
    })
    if (utfall.some((r) => r.omogen)) block.push({ typ: 'text', dampad: true, text: 'Ung: yngre än 45 dagar, så talen kan fortfarande ändras.' })
  }
  const ads = d.oversikt.ads
  const utf = d.oversikt.utfall
  const o = d.oversikt.oversikt
  if (ads && utf && o) {
    const steg = kedjeSteg(o.annonskostnad, ads, utf)
    block.push({
      typ: 'tabell',
      titel: 'Google Ads mot alla källor',
      kolumner: [{ rubrik: 'Steg', bredd: 1.5 }, { rubrik: 'Google Ads', hoger: true }, { rubrik: 'Annonskostnad per steg', hoger: true, bredd: 1.5 }, { rubrik: 'Alla källor', hoger: true }, { rubrik: 'Andel Google Ads', hoger: true }],
      rader: steg.map((x) => [x.steg, x.ads, x.kostnad, x.alla, procentText(x.andel)]),
    })
  }
  return { rubrik: 'Förfrågningar', block }
}

function dokRad(r: DokUtfallsrad): string[] {
  if (r.typ === 'grupp') return [r.namn, '', '', '', '', '', '', '', '']
  return [
    r.typ === 'del' ? `  ${r.namn}` : r.namn,
    tal(r.skickade),
    tal(r.signerade),
    r.avbojda == null ? '–' : tal(r.avbojda),
    tal(r.forfallna),
    tal(r.vantar),
    vinst(r.vinstandel),
    belopp(r.skickatVarde),
    belopp(r.signeratVarde),
  ]
}

function avsnittDokument(d: RapportData, v: RapportVal): Avsnitt {
  const dok = d.dokument
  if (!dok) return { rubrik: 'Offerter och avtalsförslag', block: [{ typ: 'text', text: `Offerter och avtal kunde inte hämtas: ${d.fel.dokument ?? 'okänt fel'}.` }] }
  const rader = utfallRaderAlla(dok.summor, v.avtal, true)
  const per = perAnsvarigVisning(dok.per_ansvarig, dok.avstamning_dokumentsignering, v.avtal, true)
  const ansvariga = per.rader.filter((r) => r.offerter || r.avtal)
  const delRad = (namn: string, o: (typeof per.totalt)['offerter'], a: (typeof per.totalt)['avtal']) => [
    namn,
    antal(o?.skickade),
    antal(o?.signerade),
    belopp(o?.signeratVarde),
    antal(a?.skickade),
    antal(a?.signerade),
    belopp(a?.signeratVarde),
  ]
  const fetGrupp = rader.map((r, i) => (r.typ === 'grupp' || r.typ === 'alla' ? i : -1)).filter((i) => i >= 0)
  const avtalOrd = v.avtal === 'hela' ? 'hela avtalstidens värde' : 'första årets värde'
  return {
    rubrik: 'Offerter och avtalsförslag',
    block: [
      {
        typ: 'tabell',
        titel: 'Skickade i perioden och vad de har blivit',
        kolumner: [
          { rubrik: '', bredd: 2.2 },
          { rubrik: 'Skickade', hoger: true, bredd: 0.8 },
          { rubrik: 'Signe\u00adrade', hoger: true, bredd: 0.8 },
          { rubrik: 'Avböjda', hoger: true, bredd: 0.8 },
          { rubrik: 'För\u00adfallna', hoger: true, bredd: 0.8 },
          { rubrik: 'Väntar', hoger: true, bredd: 0.8 },
          { rubrik: 'Vinst\u00adandel', hoger: true, bredd: 0.8 },
          { rubrik: 'Skickat värde', hoger: true, bredd: 1.1 },
          { rubrik: 'Signerat värde', hoger: true, bredd: 1.1 },
        ],
        rader: rader.map(dokRad),
        fet: fetGrupp,
      },
      {
        typ: 'text',
        dampad: true,
        text: `Avtalsförslag räknas med ${avtalOrd}. Vinstandel är signerade delat med signerade, förfallna och avböjda. Värden exkl. moms.`,
      },
      ansvariga.length
        ? {
            typ: 'tabell',
            titel: 'Per ansvarig',
            kolumner: [
              { rubrik: 'Ansvarig', bredd: 1.8 },
              { rubrik: 'Offerter skickade', hoger: true },
              { rubrik: 'Offerter signerade', hoger: true },
              { rubrik: 'Signerat värde, offerter', hoger: true, bredd: 1.2 },
              { rubrik: 'Avtalsförslag skickade', hoger: true },
              { rubrik: 'Avtalsförslag signerade', hoger: true },
              { rubrik: 'Signerat värde, avtal', hoger: true, bredd: 1.2 },
            ],
            rader: [...ansvariga.map((r) => delRad(r.namn, r.offerter, r.avtal)), delRad('Totalt', per.totalt.offerter, per.totalt.avtal)],
            fet: [ansvariga.length],
          }
        : { typ: 'text', text: 'Inga skickade offerter eller avtalsförslag i perioden.' },
    ],
  }
}

function avsnittAnnonser(d: RapportData): Avsnitt {
  const rader = d.perTjanst
  if (!rader) return { rubrik: 'Google Ads per tjänst', block: [{ typ: 'text', text: `Google Ads per tjänst kunde inte hämtas: ${d.fel.perTjanst ?? 'okänt fel'}.` }] }
  const synliga = rader.filter((r) => r.kostnad > 0 || r.forfragningar > 0)
  if (!synliga.length) return { rubrik: 'Google Ads per tjänst', block: [{ typ: 'text', text: 'Ingen annonskostnad och inga förfrågningar från Google Ads under perioden.' }] }
  const f = serieFarger(true)
  const sum = synliga.reduce(
    (s, r) => ({ kostnad: s.kostnad + r.kostnad, fakturerat: s.fakturerat + r.fakturerat, forfragningar: s.forfragningar + r.forfragningar, bokade: s.bokade + r.bokade, vunna: s.vunna + r.vunna }),
    { kostnad: 0, fakturerat: 0, forfragningar: 0, bokade: 0, vunna: 0 },
  )
  const perKrona = (fakt: number, kost: number) => (kost ? tal(fakt / kost, 2) : '–')
  const block: Block[] = []
  const rad = perTjanstRad(rader)
  if (rad) block.push({ typ: 'text', text: rad })
  block.push({
    typ: 'staplar',
    titel: 'Annonskostnad mot spårat fakturerat per tjänst, kronor',
    etiketter: synliga.map((r) => r.tjanst),
    serier: [
      { namn: 'Annonskostnad', farg: f.annonskostnad, varden: synliga.map((r) => r.kostnad) },
      { namn: 'Spårat fakturerat, Google Ads', farg: f.googleAds, varden: synliga.map((r) => Math.max(0, r.fakturerat)) },
    ],
    staplat: false,
  })
  block.push({
    typ: 'tabell',
    kolumner: [
      { rubrik: 'Tjänst', bredd: 1.4 },
      { rubrik: 'Annonskostnad', hoger: true },
      { rubrik: 'Fakturerat', hoger: true },
      { rubrik: 'Förfrågningar', hoger: true },
      { rubrik: 'Bokade', hoger: true },
      { rubrik: 'Vunna', hoger: true },
      { rubrik: 'Kronor per annonskrona', hoger: true },
    ],
    rader: [
      ...synliga.map((r) => [r.tjanst, kr(r.kostnad), kr(r.fakturerat), tal(r.forfragningar), tal(r.bokade), tal(r.vunna), perKrona(r.fakturerat, r.kostnad)]),
      ['Totalt', kr(sum.kostnad), kr(sum.fakturerat), tal(sum.forfragningar), tal(sum.bokade), tal(sum.vunna), perKrona(sum.fakturerat, sum.kostnad)],
    ],
    fet: [synliga.length],
  })
  block.push({
    typ: 'text',
    dampad: true,
    text: 'Förfrågningarna räknas till kampanjen via kampanj-id i adressen (utm_campaign) och på den dag de kom in. Fakturerat är spårat: alla fakturor på förfrågningarna från annonserna, ett golv.',
  })
  return { rubrik: 'Google Ads per tjänst', block }
}

function andringRad(a: AdsAndring): string[] {
  const u = a.dag28 && a.dag28.utlatande !== 'För tidigt' ? a.dag28 : a.dag14
  return [String(a.nummer), a.datum, korta(a.beskrivning, 160), utlatandeFor(a), uppfoljningText(u)]
}

function avsnittAtgarder(d: RapportData): Avsnitt {
  const a = d.atgarder
  if (!a) return { rubrik: 'Åtgärder mot Google Ads', block: [{ typ: 'text', text: `Åtgärderna kunde inte hämtas: ${d.fel.atgarder ?? 'okänt fel'}.` }] }
  const block: Block[] = []
  const vantar = [...a.vantande, ...a.vanta]
  block.push(
    vantar.length
      ? {
          typ: 'tabell',
          titel: `Förslag som väntar på beslut (${tal(vantar.length)})`,
          kolumner: [{ rubrik: 'Nr', bredd: 0.4 }, { rubrik: 'Förslag', bredd: 4 }, { rubrik: 'Kampanj', bredd: 1.2 }, { rubrik: 'Läge', bredd: 1.8 }],
          rader: vantar.map((f) => [String(f.nummer), korta(f.rubrik, 140), kortKampanj(f.kampanj), f.status === 'vanta' ? (svarText(f)?.text ?? 'Vänta') : forslagLage(f).text]),
        }
      : { typ: 'text', text: 'Inga förslag väntar på beslut.' },
  )
  if (a.besvarade.length) {
    block.push({
      typ: 'tabell',
      titel: 'Besvarade i perioden',
      kolumner: [{ rubrik: 'Nr', bredd: 0.4 }, { rubrik: 'Förslag', bredd: 3.4 }, { rubrik: 'Svar', bredd: 3.2 }],
      rader: a.besvarade.map((f) => [String(f.nummer), korta(f.rubrik, 120), korta(svarText(f)?.text ?? '', 160)]),
    })
  }
  block.push(
    a.genomforda.length
      ? {
          typ: 'tabell',
          titel: `Genomförda ändringar i perioden (${tal(a.genomforda.length)})`,
          kolumner: [{ rubrik: 'Nr', bredd: 0.4 }, { rubrik: 'Datum', bredd: 0.9 }, { rubrik: 'Ändring', bredd: 3.4 }, { rubrik: 'Utlåtande', bredd: 1.1 }, { rubrik: 'Uppföljning', bredd: 2.2 }],
          rader: a.genomforda.map(andringRad),
        }
      : { typ: 'text', text: 'Inga ändringar i Google Ads i perioden.' },
  )
  block.push({
    typ: 'text',
    dampad: true,
    text: 'Utlåtandet jämför förfrågningar per annonskrona 28 dagar före och efter ändringen (14 dagar tills 28 finns). För lite data: under 30 klick eller under 3 förfrågningar på någon sida.',
  })
  return { rubrik: 'Åtgärder mot Google Ads', block }
}

function avsnittDefinitioner(v: RapportVal): Avsnitt {
  const t = (text: string): Block => ({ typ: 'text', text })
  return {
    rubrik: 'Så räknas talen',
    block: [
      t('Alla belopp är kronor exkl. moms, före ROT- och RUT-avdrag. Intäkter räknas på fakturadatum ur Fortnox; krediter dras på kreditens eget datum. Fortnox-historiken börjar 2026-02-02.'),
      t('Annonskostnad: kostnaden i Google Ads för hela kontot enligt Google, hämtad varje natt. Dagarna 2026-09-25 till 2026-10-04 saknas.'),
      t(`Ny försäljning: de intäktsgrupper som är ikryssade i fliken Översikt, för den här rapporten ${ingarText(v.kryss)}. Engång ny kund betyder ingen faktura eller portalpost mer än 45 dagar före affären. Nya avtal är första fakturan på ett avtal signerat högst 92 dagar före.`),
      t('Kronor per annonskrona: ny försäljning delat med annonskostnaden. Ej meningsfull när krediterna är större än försäljningen.'),
      t('Spårat: fakturerat på kunder som kom via en webbförfrågan från begone.se. Google Ads-delen är förfrågningar med klick-id (gclid, gbraid eller wbraid). Spårat är ett golv: den som ser en annons och sedan ringer syns inte.'),
      t('Från portalen: fakturan finns i portalen med samma fakturanummer som i Fortnox. För hand i Fortnox: fakturan finns bara i Fortnox.'),
      t('Förfrågningar: formulären på begone.se, utan skräp, befintliga avtalskunder, arkiverade och dubbletter i konverteringen. Bokad: ett ärende har skapats eller kopplats. Vunnen: minst en faktura på kundens ärenden eller avtal inom 90 dagar. En bokad förfrågan utan faktura blir förlorad efter 30 dagar, 90 med offert, och bokad igen om kunden signerar eller bokas om.'),
      t(`Offert och avtalsförslag: skickade dokument från Oneflow med riktig mall, utan import och utkast. Ansvarig: personalen med samma e-post som ansvarig från BeGone. Avtalsförslag räknas med ${v.avtal === 'hela' ? 'hela avtalstidens värde' : 'första årets värde'}.`),
      t('Åtgärder: förslag mot Google Ads besvaras i portalen; ingenting ändras i Google Ads förrän Ads-specialisten genomför en godkänd ändring.'),
    ],
  }
}

// ---------- Rapporten ----------

export function byggRapport(d: RapportData, v: RapportVal): Rapport {
  if (!d.oversikt.oversikt) throw new Error(`Försäljningen kunde inte hämtas: ${d.oversikt.fel.oversikt ?? 'okänt fel'}`)
  const hinkar = rapportHinkar(d, v)
  return {
    titel: 'Försäljning och marknad',
    undertitel: `Perioden ${v.fran} till ${v.till}`,
    fran: v.fran,
    till: v.till,
    filnamn: rapportFilnamn(v.fran, v.till),
    metadata: [
      ['Organisation', 'Begone Skadedjur'],
      ['Dokumenttyp', 'Underlag för uppföljning'],
      ['Period', `${v.fran} till ${v.till}`],
      ['Uttagen', v.idag],
      ['Källor', 'Fortnox, Google Ads, kundportalen och Oneflow'],
      ['Framtagen av', 'Kundportalen, Försäljning och marknad'],
    ],
    avsnitt: [
      avsnittPerioden(d, v),
      avsnittManader(d, v, hinkar),
      avsnittPortalFortnox(d, hinkar),
      avsnittForfragningar(d, v),
      avsnittDokument(d, v),
      avsnittAnnonser(d),
      avsnittAtgarder(d),
      avsnittDefinitioner(v),
    ],
  }
}
