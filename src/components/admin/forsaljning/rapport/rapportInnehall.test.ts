import { describe, expect, it, vi } from 'vitest'

// Rapportens innehåll ritar ingenting och läser ingen databas: klienten och temat behövs inte
vi.mock('../../../../lib/supabase', () => ({ supabase: {} }))
vi.mock('../../../../contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

import { GRUPP_IDN, type ForsaljningManad, type ForsaljningOversikt, type GruppId } from '../../../../services/forsaljningOversiktService'
import type { DokSumma, DokumentStatistikAlla } from '../../../../services/dokumentStatistikService'
import type { AdsAtgarder } from '../../../../services/adsAtgarderService'
import type { StatRad, WebLeadStatistik } from '../../../../services/webLeadStatistikService'
import { STANDARD_KRYSS, type Kryss } from '../oversikt/oversiktData'
import type { OversiktData } from '../oversikt/useOversiktData'
import type { RapportData } from './rapportData'
import { byggRapport, korta, rapportFilnamn, type Block, type Rapport } from './rapportInnehall'
import { axelSteg, rensa } from './rapportPdf'

const NB = '\u00a0'
const FRAN = '2026-10-05'
const TILL = '2026-12-01'

function grupper(belopp: Partial<Record<GruppId, number>>) {
  return Object.fromEntries(
    GRUPP_IDN.map((id) => {
      const b = belopp[id] ?? 0
      return [
        id,
        {
          belopp: b,
          antal_fakturor: b ? 2 : 0,
          antal_krediter: 0,
          antal_kunder: b ? 2 : 0,
          portal: { belopp: Math.round(b / 2), antal_fakturor: b ? 1 : 0 },
          fortnox: { belopp: b - Math.round(b / 2), antal_fakturor: b ? 1 : 0 },
          sparat_webb: { belopp: 0, antal: 0 },
          sparat_google_ads: { belopp: 0, antal: 0 },
          fran_offert: { belopp: 0, antal_fakturor: 0 },
        },
      ]
    }),
  ) as ForsaljningOversikt['grupper']
}

const PERIOD_BELOPP = { engang_ny: 489898, engang_aterkommande: 193330, avtal_nytt: 101464, avtal_lopande: 1312575 }

const OVERSIKT = {
  fran: FRAN,
  till: TILL,
  belopp: 2097267,
  antal_fakturor: 237,
  antal_krediter: 3,
  unika_kunder: 144,
  grupper: grupper(PERIOD_BELOPP),
  kanal: {
    portal: { belopp: 1253423, antal_fakturor: 129, antal_kunder: 88, engang_belopp: 355346 },
    fortnox: { belopp: 843844, antal_fakturor: 108, antal_kunder: 62, engang_belopp: 327882 },
  },
  sparat: { webb: { belopp: 97313, antal: 23 }, google_ads: { belopp: 39745, antal: 8 } },
  offerter: { belopp: 0, ny_kund: { belopp: 0 }, aterkommande: { belopp: 0 } },
  annonskostnad: 144830,
  serie_vecka: [],
  datakallor: {
    spegel: { senaste_korning: null, senaste_lage: 'success', senaste_fel: null, senaste_fakturadatum: '2026-12-02' },
    google_ads: { senaste_hamtning: null, forsta_dag: '2026-07-09', sista_dag: TILL },
    fortnox_historik_fran: '2026-02-02',
  },
} as unknown as ForsaljningOversikt

function manad(m: string, fran: string, till: string, status: ForsaljningManad['status'], belopp: Partial<Record<GruppId, number>>, annons: number): ForsaljningManad {
  const g = grupper(belopp)
  const summa = Object.values(belopp).reduce((a, b) => a + (b ?? 0), 0)
  return {
    ...OVERSIKT,
    fran,
    till,
    manad: m,
    status,
    dagar_med_data: 30,
    niva: 'A',
    niva_text: 'Full klassning.',
    belopp: summa,
    grupper: g,
    kanal: {
      portal: { belopp: Math.round(summa / 2), antal_fakturor: 1, antal_kunder: 1, engang_belopp: 100 },
      fortnox: { belopp: summa - Math.round(summa / 2), antal_fakturor: 1, antal_kunder: 1, engang_belopp: 300 },
    },
    sparat: { webb: { belopp: 1000, antal: 1 }, google_ads: { belopp: 500, antal: 1 } },
    annonskostnad: annons,
  } as unknown as ForsaljningManad
}

const MANADER = [
  manad('2026-10', '2026-10-01', '2026-10-31', 'klar', { engang_ny: 291546, avtal_nytt: 58900, avtal_lopande: 729943 }, 82309),
  manad('2026-11', '2026-11-01', '2026-11-30', 'klar', { engang_ny: 180000, avtal_nytt: 40000, avtal_lopande: 500000 }, 60000),
  manad('2026-12', '2026-12-01', '2026-12-31', 'pagar', { engang_ny: 5000 }, 2021),
]

const DATA_OVERSIKT: OversiktData = {
  serie: { fran: '2026-02-01', till: '2026-12-31' },
  oversikt: OVERSIKT,
  offert: { perioden: { engang_aterkommande: 32342 }, manader: [], veckor: [] },
  manader: MANADER,
  offertSerie: { perioden: {}, manader: [{ manad: '2026-11', grupper: { engang_aterkommande: 32342 } }], veckor: [] },
  forfragningar: { n: 120, vunna: 21 },
  forfragningarPerManad: { '2026-10': 60, '2026-11': 55, '2026-12': 5 },
  dokument: { offerter: 29, avtal: 25, perManad: [] },
  dokumentSerie: { offerter: 0, avtal: 0, perManad: [{ manad: '2026-10', offerter: 10, avtal: 14 }, { manad: '2026-11', offerter: 19, avtal: 11 }] },
  ads: { totalt: { klick: 3668, konverteringar: 43, kostnad: 144830, visningar: 1 } } as unknown as OversiktData['ads'],
  utfall: {
    alla: { forfragningar: 120, bokat: 70, bokat_varde: 0, genomfort: 21, genomfort_varde: 100105 },
    google_ads: { forfragningar: 50, bokat: 30, bokat_varde: 0, genomfort: 6, genomfort_varde: 42537 },
    uppladdning: [],
    uppladdning_totalt: 0,
  },
  atgarder: null,
  fel: {},
}

const rad = (g: StatRad['g'], k: string, b: string | null, n: number, bokade: number, vunna: number, extra: Partial<StatRad> = {}): StatRad =>
  ({ g, k, b, n, akuta: 0, kontaktade: n - 2, samma_dag: 0, bokade, vunna, forl_efter: 3, forl_utan: 1, pagaende: 4, varde: vunna * 5000, med_varde: vunna, svarstid_median: 30, samtycke: 0, google_ads: 0, dok_sig1: 0, dok_sigh: 0, dok_van1: 0, dok_vanh: 0, dok_forf1: 0, dok_forfh: 0, ...extra }) as StatRad

const FORFRAGNINGAR: WebLeadStatistik = {
  fran: FRAN,
  till: TILL,
  gran: 'manad',
  skrap: 27,
  befintliga: 3,
  arkiverade: 7,
  rader: [
    rad('totalt', '', null, 120, 70, 21),
    rad('kanal', JSON.stringify([true, 'google', 'cpc', false, '']), null, 50, 30, 6),
    rad('kanal', JSON.stringify([false, '', '', false, '']), null, 70, 40, 15),
    rad('tid_alla', '', '2026-10-01', 60, 35, 12),
    rad('tid_alla', '', '2026-11-01', 55, 32, 9),
    rad('tid_alla', '', '2026-12-01', 5, 3, 0),
  ],
}

const summa = (antal: number, varde: number) => ({ antal, varde })
function dokSumma(skickade: number, signerade: number, forfallna: number, vantar: number, varde: number): DokSumma {
  return {
    skickade: summa(skickade, varde),
    signerade: summa(signerade, Math.round(varde / 2)),
    forfallna: summa(forfallna, Math.round(varde / 4)),
    avbojda: summa(0, 0),
    vantar: summa(vantar, Math.round(varde / 4)),
    vinstandel_av_avgjorda_pct: null,
    vinstandel_av_skickade_pct: null,
    median_dagar_till_signering: 1,
    vantande_alder_dagar: null,
    utan_belopp: 0,
    hela_avtalstiden: { skickat_varde: varde * 3, signerat_varde: varde, forfallet_varde: varde, vantande_varde: varde },
  }
}
const del = (skickade: number, signerade: number, varde: number) => ({
  skickade,
  signerade,
  forfallna: 0,
  avbojda: 0,
  vantar: skickade - signerade,
  vinstandel_av_avgjorda_pct: null,
  vinstandel_av_skickade_pct: null,
  signerat_varde: varde,
  forfallet_varde: 0,
  vantande_varde: 0,
  skapade_av_annan: 0,
  signerat_hela_varde: varde * 3,
})

// Atgärdslistan har kundnamn: de får aldrig hamna i rapporten
const KUNDNAMN = 'BRF Hemligheten'

const DOKUMENT = {
  fran: FRAN,
  till: TILL,
  serie_fran: '2026-05',
  kronor_synliga: true,
  summor: {
    offert: dokSumma(29, 17, 8, 4, 367395),
    offert_privat: dokSumma(20, 12, 5, 3, 200000),
    offert_foretag: dokSumma(9, 5, 3, 1, 167395),
    offert_okand: dokSumma(0, 0, 0, 0, 0),
    offert_rot_rut: dokSumma(4, 2, 1, 1, 40000),
    avtal: dokSumma(25, 9, 13, 3, 502943),
  },
  serie_per_manad: [],
  per_ansvarig: [
    { technician_id: 't1', namn: 'Kim Wahlberg', totalt: del(11, 7, 186338), offerter: del(4, 2, 43166), avtal: del(7, 5, 143172) },
    { technician_id: 't2', namn: 'Peter Bergqvist', totalt: del(3, 1, 9000), offerter: del(3, 1, 9000), avtal: null },
  ],
  avstamning_dokumentsignering: [],
  ursprung: {},
  efter_signering: null,
  atgardslistor: {
    vantar_svar_over_7_dagar: { antal: 1, varde: 24950, dokument: [{ id: 'x', kund: KUNDNAMN, ansvarig: 'Kim Wahlberg', varde: 24950 }] },
  },
  osakerheter: {},
} as unknown as DokumentStatistikAlla

const ATGARDER = {
  fran: FRAN,
  till: TILL,
  antal: { vantar: 1, vanta: 0, godkand: 0, avslagen: 0, genomford: 1, andringar_i_perioden: 1 },
  vantande: [
    { id: 'f1', nummer: 1, rubrik: 'Budtaket läcker i Råttor', kampanj: 'Christian | Sök | Råttor', status: 'vantar', skapad_av: 'manuell', rekommendation: null, aterkom_at: null },
  ],
  vanta: [],
  besvarade: [],
  genomforda: [
    {
      id: 'a53',
      nummer: 53,
      datum: '2026-10-29',
      tid: '2026-10-29T15:54:48Z',
      beskrivning: 'Omgång 5: 13 namn som uteslutande sökord',
      godkand_av: null,
      antal: 14,
      omfattning: 'konto',
      kampanj_ids: [],
      kampanjnamn: [],
      dag14: null,
      dag28: {
        utlatande: 'Ingen säker skillnad',
        fore: { forfragningar: 36, kostnad_per_forfragan: 2126 },
        efter: { forfragningar: 41, kostnad_per_forfragan: 1385 },
      },
      utfall: 'Ingen säker skillnad',
      uppfoljd_at: null,
      forslag: [],
    },
  ],
} as unknown as AdsAtgarder

const DATA: RapportData = {
  oversikt: DATA_OVERSIKT,
  forfragningar: FORFRAGNINGAR,
  dokument: DOKUMENT,
  perTjanst: [
    { tjanst: 'Råttor', kostnad: 67730, forfragningar: 24, skrap: 2, bokade: 15, vunna: 2, fakturerat: 11365, kampanjer: 1 },
    { tjanst: 'Möss', kostnad: 22256, forfragningar: 19, skrap: 0, bokade: 14, vunna: 3, fakturerat: 19592, kampanjer: 1 },
    { tjanst: 'Övrigt', kostnad: 0, forfragningar: 0, skrap: 0, bokade: 0, vunna: 0, fakturerat: 0, kampanjer: 0 },
  ],
  atgarder: ATGARDER,
  fel: {},
}

const VAL = { fran: FRAN, till: TILL, avtal: 'ar1' as const, kryss: STANDARD_KRYSS, idag: '2026-12-03' }

const allText = (r: Rapport) => JSON.stringify(r)
const tabeller = (r: Rapport, rubrik: string) =>
  r.avsnitt.find((a) => a.rubrik === rubrik)!.block.filter((b): b is Extract<Block, { typ: 'tabell' }> => b.typ === 'tabell')

describe('rapportens innehåll', () => {
  it('ger filnamnet efter perioden', () => {
    expect(rapportFilnamn(FRAN, TILL)).toBe('Forsaljning_och_marknad_2026-10-05_till_2026-12-01.pdf')
    expect(byggRapport(DATA, VAL).filnamn).toBe('Forsaljning_och_marknad_2026-10-05_till_2026-12-01.pdf')
  })

  it('har avsnitten i ordning, sist Så räknas talen', () => {
    expect(byggRapport(DATA, VAL).avsnitt.map((a) => a.rubrik)).toEqual([
      'Perioden i sammanfattning',
      'Intäkter och annonskostnad per månad',
      'Portalen och Fortnox',
      'Förfrågningar',
      'Offerter och avtalsförslag',
      'Google Ads per tjänst',
      'Åtgärder mot Google Ads',
      'Så räknas talen',
    ])
  })

  it('sammanfattar perioden med samma tal som Översikt och användarens kryss', () => {
    const r = byggRapport(DATA, VAL)
    const ruta = r.avsnitt[0]!.block.find((b) => b.typ === 'ruta') as Extract<Block, { typ: 'ruta' }>
    // Förvalet: engång ny + nya avtal + offertintäkter från återkommande kunder = 489 898 + 101 464 + 32 342
    expect(ruta.rader).toEqual([
      ['Annonskostnad', `144${NB}830${NB}kr`],
      ['Ny försäljning', `623${NB}704${NB}kr`],
      ['Kronor per annonskrona', '4,31'],
      ['Spårat', `97${NB}313${NB}kr, varav Google Ads 39${NB}745${NB}kr`],
    ])
    expect(allText(r)).toContain('engång ny kund, nya avtal och offertintäkter från återkommande kunder')
  })

  it('följer kryssen: utan offerttillägget och med löpande avtal', () => {
    const kryss: Kryss = { grupper: { ...STANDARD_KRYSS.grupper, avtal_lopande: true }, offertAterkommande: false }
    const ruta = byggRapport(DATA, { ...VAL, kryss }).avsnitt[0]!.block.find((b) => b.typ === 'ruta') as Extract<Block, { typ: 'ruta' }>
    expect(ruta.rader[1]).toEqual(['Ny försäljning', `1${NB}903${NB}937${NB}kr`])
  })

  it('månadstabellen har månaderna nyast först och summaraderna sist i fet stil', () => {
    const [tabell] = tabeller(byggRapport(DATA, VAL), 'Intäkter och annonskostnad per månad')
    expect(tabell!.rader.map((r) => r[0])).toEqual(['2026-12', '2026-11', '2026-10', '2026-10 till 2026-12', 'Perioden 2026-10-05 till 2026-12-01'])
    expect(tabell!.fet).toEqual([3, 4])
    // Pågående månad har ingen kvot
    expect(tabell!.rader[0]![3]).toBe('pågår')
  })

  it('diagrammet har en serie per ikryssad grupp och annonskostnaden som linje', () => {
    const avsnitt = byggRapport(DATA, VAL).avsnitt[1]!
    const diagram = avsnitt.block.find((b) => b.typ === 'staplar') as Extract<Block, { typ: 'staplar' }>
    expect(diagram.serier.map((s) => s.namn)).toEqual(['Engång ny kund', 'Nya avtal', 'Offertintäkter från återkommande kunder'])
    expect(diagram.linje?.varden).toEqual([82309, 60000, 2021])
    expect(diagram.markerade).toEqual([true, true, true])
  })

  it('portalen mot Fortnox per intäktsgrupp slutar med allt fakturerat', () => {
    const t = tabeller(byggRapport(DATA, VAL), 'Portalen och Fortnox')
    const grupp = t.find((x) => x.titel === 'Per intäktsgrupp i perioden')!
    expect(grupp.rader).toHaveLength(8)
    expect(grupp.rader[7]![0]).toBe('Allt fakturerat')
    expect(grupp.rader[7]![5]).toBe(`60${NB}%`)
  })

  it('förfrågningarna: tratt, per källa och vad de har blivit per månad', () => {
    const r = byggRapport(DATA, VAL)
    const avsnitt = r.avsnitt[3]!
    const tratt = avsnitt.block.find((b) => b.typ === 'liggande') as Extract<Block, { typ: 'liggande' }>
    expect(tratt.rader.map((x) => x.namn)).toEqual(['Förfrågan', 'Kontaktad', 'Bokad', 'Vunnen'])
    expect(tratt.rader[3]!.text).toBe(`21 (18${NB}%)`)
    const t = tabeller(r, 'Förfrågningar')
    expect(t.map((x) => x.titel)).toEqual(['Per källa', 'Vad förfrågningarna har blivit, efter den månad de kom in', 'Google Ads mot alla källor'])
    const utfall = t[1]!
    // Yngre än 45 dagar 2026-12-03: alla tre månaderna är unga
    expect(utfall.rader.map((x) => x[0])).toEqual(['2026-10 (ung)', '2026-11 (ung)', '2026-12 (ung)', 'Perioden'])
    // Aldrig bokade = n - vunna - pågår - förlorade efter bokning
    expect(utfall.rader[0]).toEqual(['2026-10 (ung)', '60', '12', '4', '3', '41'])
  })

  it('offerter och avtalsförslag hålls isär, per ansvarig med personalens namn', () => {
    const t = tabeller(byggRapport(DATA, VAL), 'Offerter och avtalsförslag')
    expect(t[0]!.rader.map((x) => x[0])).toEqual(['Offerter', '  Offert, privatperson', '  Offert, företag', 'Offerter totalt', 'Avtalsförslag', 'Avtalsförslag, första året', 'Offerter och avtal tillsammans'])
    const per = t[1]!
    expect(per.rader.map((x) => x[0])).toEqual(['Kim Wahlberg', 'Peter Bergqvist', 'Totalt'])
    expect(per.rader[1]![4]).toBe('–')
    expect(per.rader[2]).toEqual(['Totalt', '7', '3', `52${NB}166${NB}kr`, '7', '5', `143${NB}172${NB}kr`])
  })

  it('räknar avtal med hela avtalstiden när sidhuvudet säger det', () => {
    const t = tabeller(byggRapport(DATA, { ...VAL, avtal: 'hela' }), 'Offerter och avtalsförslag')
    const avtal = t[0]!.rader.find((x) => x[0] === 'Avtalsförslag, hela avtalstiden')!
    expect(avtal[7]).toBe(`1${NB}508${NB}829${NB}kr`)
  })

  it('Google Ads per tjänst utan tomma rader och med totalt', () => {
    const [t] = tabeller(byggRapport(DATA, VAL), 'Google Ads per tjänst')
    expect(t!.rader.map((x) => x[0])).toEqual(['Råttor', 'Möss', 'Totalt'])
    expect(t!.rader[2]).toEqual(['Totalt', `89${NB}986${NB}kr`, `30${NB}957${NB}kr`, '43', '29', '5', '0,34'])
  })

  it('åtgärderna: väntande förslag och genomförda ändringar med utlåtande', () => {
    const t = tabeller(byggRapport(DATA, VAL), 'Åtgärder mot Google Ads')
    expect(t[0]!.titel).toBe('Förslag som väntar på beslut (1)')
    expect(t[0]!.rader[0]).toEqual(['1', 'Budtaket läcker i Råttor', 'Råttor', 'Nytt'])
    const g = t.find((x) => x.titel?.startsWith('Genomförda'))!
    expect(g.rader[0]![3]).toBe('Ingen säker skillnad')
    expect(g.rader[0]![4]).toContain('förfrågningar 36 till 41')
  })

  it('tar aldrig med kundnamn', () => {
    expect(allText(byggRapport(DATA, VAL))).not.toContain(KUNDNAMN)
  })

  it('ett fallerat anrop blir en rad i avsnittet, resten byggs', () => {
    const r = byggRapport({ ...DATA, dokument: null, perTjanst: null, fel: { dokument: 'nätverksfel', perTjanst: 'saknas' } }, VAL)
    expect(r.avsnitt).toHaveLength(8)
    expect(allText(r)).toContain('Offerter och avtal kunde inte hämtas: nätverksfel.')
    expect(allText(r)).toContain('Google Ads per tjänst kunde inte hämtas: saknas.')
  })

  it('utan försäljningen går rapporten inte att bygga', () => {
    expect(() => byggRapport({ ...DATA, oversikt: { ...DATA_OVERSIKT, oversikt: null, fel: { oversikt: 'Kräver behörigheten Marknadsansvarig.' } } }, VAL)).toThrow(
      'Försäljningen kunde inte hämtas: Kräver behörigheten Marknadsansvarig.',
    )
  })

  it('innehåller inga tankstreck i texterna', () => {
    const r = byggRapport(DATA, VAL)
    const texter = r.avsnitt.flatMap((a) => a.block.filter((b): b is Extract<Block, { typ: 'text' }> => b.typ === 'text').map((b) => b.text))
    for (const t of texter) expect(t).not.toMatch(/ [–—] /)
  })
})

describe('formatering', () => {
  it('kortar vid ett ordslut', () => {
    expect(korta('Omgång 5: tretton namn som uteslutande sökord i kontot', 30)).toBe('Omgång 5: tretton namn som…')
    expect(korta('kort', 30)).toBe('kort')
  })

  it('gör texten ritbar med standardtypsnittet', () => {
    expect(rensa(`1\u202f234\u00a0kr`)).toBe(`1${NB}234${NB}kr`)
    expect(rensa('\u22125 kr')).toBe('-5 kr')
    expect(rensa('Råttor – åäö ✓')).toBe('Råttor – åäö ')
  })

  it('ger jämna steg på y-axeln som täcker största värdet', () => {
    expect(axelSteg(1309122)).toEqual([0, 500000, 1000000, 1500000])
    expect(axelSteg(0)).toEqual([0, 1])
    expect(axelSteg(87)).toEqual([0, 25, 50, 75, 100])
  })
})

// Provritning för ögat: RAPPORT_PDF=sökväg npx vitest run src/components/admin/forsaljning/rapport
describe.runIf(!!process.env.RAPPORT_PDF)('provritning', () => {
  it('ritar rapporten till en fil', async () => {
    const fs = await import('node:fs')
    const { jsPDF } = await import('jspdf')
    const { ritaRapport } = await import('./rapportPdf')
    const logga = `data:image/jpeg;base64,${fs.readFileSync('public/images/begone-logo-dokument.jpeg').toString('base64')}`
    const doc = ritaRapport(jsPDF, byggRapport(DATA, VAL), logga)
    fs.writeFileSync(process.env.RAPPORT_PDF!, Buffer.from(doc.output('arraybuffer')))
  })
})
