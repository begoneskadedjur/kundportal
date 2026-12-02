import { describe, expect, it } from 'vitest'
import { TOM_MATT, type DokumentAnsvarig, type DokumentTyp, type StatRad } from '../../../../services/webLeadStatistikService'
import {
  STANDARD_URVAL,
  ansvarigRader,
  kolumnVarde,
  medDokument,
  perKategori,
  summaUrval,
  synligaKolumner,
  tolkaUrval,
  type DokUrval,
} from './dokumentData'

// Talen från perioden 2026-10-05 till 2026-12-02 (exkl. moms, ROT-offerterna omräknade)
const totalt = {
  ...TOM_MATT,
  varde: 100105,
  dok_sig1: 28366,
  dok_sigh: 48366,
  dok_van1: 45849.8,
  dok_vanh: 95749.8,
  dok_forf1: 101324,
  dok_forfh: 188814,
}

describe('urvalet', () => {
  it('förval: huvudbrytaren, signerat och väntar på, förfallet av, första året', () => {
    expect(STANDARD_URVAL).toEqual({ visa: true, signerat: true, vantar: true, forfallet: false, avtal: 'ar1' })
  })

  it('tolkar sparat urval och faller tillbaka fält för fält', () => {
    expect(tolkaUrval(null)).toEqual(STANDARD_URVAL)
    expect(tolkaUrval('inte json')).toEqual(STANDARD_URVAL)
    expect(tolkaUrval('{"visa":false,"avtal":"hela","forfallet":"ja"}')).toEqual({ ...STANDARD_URVAL, visa: false, avtal: 'hela' })
  })
})

describe('summa enligt urvalet', () => {
  it('huvudbrytaren av ger bara fakturerat', () => {
    expect(summaUrval(totalt, { ...STANDARD_URVAL, visa: false })).toBe(100105)
  })

  it('förvalet: fakturerat + signerat + väntar, första året', () => {
    expect(summaUrval(totalt, STANDARD_URVAL)).toBeCloseTo(100105 + 28366 + 45849.8, 2)
  })

  it('allt ikryssat, hela avtalstiden', () => {
    const u: DokUrval = { visa: true, signerat: true, vantar: true, forfallet: true, avtal: 'hela' }
    expect(summaUrval(totalt, u)).toBeCloseTo(100105 + 48366 + 95749.8 + 188814, 2)
  })

  it('kolumnvärden följer avtalsläget', () => {
    expect(kolumnVarde(totalt, 'dok_sig', STANDARD_URVAL)).toBe(28366)
    expect(kolumnVarde(totalt, 'dok_sig', { ...STANDARD_URVAL, avtal: 'hela' })).toBe(48366)
    expect(kolumnVarde(totalt, 'dok_forf', STANDARD_URVAL)).toBe(101324)
  })
})

describe('kolumnval', () => {
  it('inga nya kolumner när huvudbrytaren är av', () => {
    expect(synligaKolumner({ ...STANDARD_URVAL, visa: false })).toEqual([])
    expect(synligaKolumner(null)).toEqual([])
  })

  it('kolumnerna följer kryssrutorna, summan när minst en är ikryssad', () => {
    expect(synligaKolumner(STANDARD_URVAL)).toEqual(['dok_sig', 'dok_van', 'dok_summa'])
    expect(synligaKolumner({ ...STANDARD_URVAL, signerat: false, vantar: false })).toEqual([])
    expect(synligaKolumner({ ...STANDARD_URVAL, signerat: false, vantar: false, forfallet: true })).toEqual(['dok_forf', 'dok_summa'])
  })
})

describe('sammanslagning med statistiken', () => {
  it('lägger värdena på raden med samma grupp och nyckel', () => {
    const rader: StatRad[] = [
      { ...TOM_MATT, g: 'totalt', k: '', b: null, n: 154 },
      { ...TOM_MATT, g: 'tjanst', k: 'moss', b: null, n: 30 },
      { ...TOM_MATT, g: 'tjanst', k: 'rattor', b: null, n: 49 },
    ]
    const ut = medDokument(rader, [{ g: 'tjanst', k: 'moss', sig1: 1, sigh: 2, van1: 3, vanh: 4, forf1: 5, forfh: 6 }])
    expect(ut[1]).toMatchObject({ n: 30, dok_sig1: 1, dok_sigh: 2, dok_van1: 3, dok_vanh: 4, dok_forf1: 5, dok_forfh: 6 })
    expect(ut[2]!.dok_sig1).toBe(0)
    expect(medDokument(rader, null)).toBe(rader)
  })
})

describe('offerter och avtal per kategori', () => {
  const dokument: DokumentTyp[] = [
    { kategori: 'offert_engang', grupp: 'signerad', n: 7, ar1: 42800, hela: 42800 },
    { kategori: 'offert_engang', grupp: 'vantar', n: 3, ar1: 20899.8, hela: 20899.8 },
    { kategori: 'offert_engang', grupp: 'forfallen', n: 4, ar1: 57579, hela: 57579 },
    { kategori: 'avtal', grupp: 'signerad', n: 2, ar1: 16800, hela: 36800 },
    { kategori: 'avtal', grupp: 'vantar', n: 1, ar1: 24950, hela: 74850 },
    { kategori: 'avtal', grupp: 'forfallen', n: 3, ar1: 43745, hela: 131235 },
  ]

  it('räknar antal och värde, avtal enligt avtalsläget', () => {
    const ar1 = perKategori(dokument, 'ar1')
    expect(ar1.alla).toMatchObject({ skickade: 20, signerade: 9, vantar: 4, forfallna: 7 })
    expect(ar1.offert_engang).toMatchObject({ skickade: 14, sigVarde: 42800 })
    expect(ar1.avtal).toMatchObject({ skickade: 6, sigVarde: 16800, vanVarde: 24950, forfVarde: 43745 })
    expect(ar1.offert_avtalskund.skickade).toBe(0)
    const hela = perKategori(dokument, 'hela')
    expect(hela.avtal).toMatchObject({ sigVarde: 36800, vanVarde: 74850, forfVarde: 131235 })
  })
})

describe('per ansvarig', () => {
  const lista: DokumentAnsvarig[] = [
    { underlag: 'webb', person: null, skickade: 9, signerade: 0, vantar: 0, forfallna: 9, sig_ar1: 0, sig_hela: 0, forf_ar1: 1, forf_hela: 1 },
    { underlag: 'webb', person: 'Hans Norman', skickade: 2, signerade: 2, vantar: 0, forfallna: 0, sig_ar1: 18000, sig_hela: 38000, forf_ar1: 0, forf_hela: 0 },
    { underlag: 'webb', person: 'Kristian Agnevik', skickade: 7, signerade: 4, vantar: 3, forfallna: 0, sig_ar1: 24000, sig_hela: 24000, forf_ar1: 0, forf_hela: 0 },
    { underlag: 'alla', person: 'Kim Wahlberg', skickade: 13, signerade: 9, vantar: 1, forfallna: 3, sig_ar1: 1, sig_hela: 2, forf_ar1: 3, forf_hela: 4 },
  ]

  it('filtrerar på underlaget, flest skickade först och Övriga sist', () => {
    const r = ansvarigRader(lista, 'webb', 'ar1')
    expect(r.map((x) => x.namn)).toEqual(['Kristian Agnevik', 'Hans Norman', 'Övriga'])
    expect(ansvarigRader(lista, 'webb', 'hela')[1]!.sigVarde).toBe(38000)
    expect(ansvarigRader(lista, 'alla', 'ar1')).toHaveLength(1)
  })
})
