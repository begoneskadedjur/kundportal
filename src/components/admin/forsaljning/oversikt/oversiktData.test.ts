import { describe, expect, it } from 'vitest'
import type { GruppBelopp } from '../../../../services/forsaljningOversiktService'
import {
  STANDARD_KRYSS,
  andelAv,
  andringarPerHink,
  ingarText,
  komprimeraNummer,
  kryssNyckel,
  nyForsaljning,
  offertTillagg,
  perAnnonskrona,
  serieIntervall,
  stapelDelar,
  tolkaKryss,
  type Kryss,
} from './oversiktData'

// Perioden 2026-10-05 till 2026-12-01 (forsaljning_oversikt och fm_offertintakter_aterkommande 2026-12-03)
const PERIOD: GruppBelopp = {
  engang_ny: 489898,
  engang_aterkommande: 193330,
  engang_ramkund: 32098,
  merforsaljning: 277339,
  avtal_nytt: 101464,
  avtal_lopande: 1312575,
  ovrigt: 20000,
}
const OFFERT_ATER = { engang_aterkommande: 32342 }
const ANNONS = 144830

const kryss = (andring: Partial<Kryss['grupper']>, offert = STANDARD_KRYSS.offertAterkommande): Kryss => ({
  grupper: { ...STANDARD_KRYSS.grupper, ...andring },
  offertAterkommande: offert,
})

describe('förvalet', () => {
  it('engång ny kund, nya avtal och offertintäkter från återkommande kunder', () => {
    expect(STANDARD_KRYSS.grupper).toEqual({
      engang_ny: true,
      engang_aterkommande: false,
      engang_ramkund: false,
      merforsaljning: false,
      avtal_nytt: true,
      avtal_lopande: false,
      ovrigt: false,
    })
    expect(STANDARD_KRYSS.offertAterkommande).toBe(true)
  })

  it('tolkar sparade kryss och faller tillbaka fält för fält', () => {
    expect(tolkaKryss(null)).toEqual(STANDARD_KRYSS)
    expect(tolkaKryss('inte json')).toEqual(STANDARD_KRYSS)
    expect(tolkaKryss('null')).toEqual(STANDARD_KRYSS)
    const t = tolkaKryss('{"grupper":{"engang_ny":false,"ovrigt":"ja","okand":true},"offertAterkommande":false}')
    expect(t.grupper).toEqual({ ...STANDARD_KRYSS.grupper, engang_ny: false })
    expect(t.offertAterkommande).toBe(false)
  })

  it('tolkningen ändrar aldrig förvalet', () => {
    const t = tolkaKryss('{"grupper":{"engang_ny":false}}')
    t.grupper.avtal_nytt = false
    expect(STANDARD_KRYSS.grupper.engang_ny).toBe(true)
    expect(STANDARD_KRYSS.grupper.avtal_nytt).toBe(true)
  })

  it('nyckeln innehåller användarens id', () => {
    expect(kryssNyckel('abc')).toBe('begone_fm_oversikt_kryss:abc')
    expect(kryssNyckel(null)).toBe('begone_fm_oversikt_kryss:okand')
  })
})

describe('ny försäljning enligt kryssen', () => {
  it('förvalet: engång ny + nya avtal + offertintäkterna från återkommande kunder', () => {
    expect(nyForsaljning(PERIOD, OFFERT_ATER, STANDARD_KRYSS)).toBe(489898 + 101464 + 32342)
  })

  it('utan offertkrysset bara grupperna', () => {
    expect(nyForsaljning(PERIOD, OFFERT_ATER, kryss({}, false))).toBe(489898 + 101464)
  })

  it('ingen dubbelräkning när engång återkommande också är ikryssad', () => {
    const k = kryss({ engang_aterkommande: true })
    expect(offertTillagg(OFFERT_ATER, k)).toBe(0)
    expect(nyForsaljning(PERIOD, OFFERT_ATER, k)).toBe(489898 + 193330 + 101464)
    // Samma summa med och utan offertkrysset
    expect(nyForsaljning(PERIOD, OFFERT_ATER, kryss({ engang_aterkommande: true }, false))).toBe(nyForsaljning(PERIOD, OFFERT_ATER, k))
  })

  it('offertintäkter i flera grupper: bara delen i grupper som inte är ikryssade läggs till', () => {
    const ater = { engang_aterkommande: 30000, merforsaljning: 5000 }
    expect(offertTillagg(ater, STANDARD_KRYSS)).toBe(35000)
    expect(offertTillagg(ater, kryss({ merforsaljning: true }))).toBe(30000)
    expect(nyForsaljning(PERIOD, ater, kryss({ merforsaljning: true }))).toBe(489898 + 277339 + 101464 + 30000)
  })

  it('allt ikryssat är allt fakturerat, oavsett offertkrysset', () => {
    const alla = kryss({ engang_aterkommande: true, engang_ramkund: true, merforsaljning: true, avtal_lopande: true, ovrigt: true })
    expect(nyForsaljning(PERIOD, OFFERT_ATER, alla)).toBe(2426704)
  })

  it('inget ikryssat ger noll', () => {
    const inget = kryss({ engang_ny: false, avtal_nytt: false }, false)
    expect(nyForsaljning(PERIOD, OFFERT_ATER, inget)).toBe(0)
    expect(ingarText(inget)).toBe('inget ikryssat')
  })

  it('saknade offertdata räknas som noll', () => {
    expect(nyForsaljning(PERIOD, null, STANDARD_KRYSS)).toBe(489898 + 101464)
  })

  it('staplarna har samma summa som ny försäljning och inga negativa delar', () => {
    const delar = stapelDelar(PERIOD, OFFERT_ATER, STANDARD_KRYSS)
    expect(delar.map((d) => d.id)).toEqual(['engang_ny', 'avtal_nytt', 'offert_ater'])
    expect(delar.reduce((s, d) => s + d.varde, 0)).toBe(nyForsaljning(PERIOD, OFFERT_ATER, STANDARD_KRYSS))
    const dec = stapelDelar({ ...PERIOD, engang_aterkommande: -4400 }, {}, kryss({ engang_aterkommande: true }))
    expect(dec.find((d) => d.id === 'engang_aterkommande')!.varde).toBe(0)
  })

  it('löptexten räknar upp det som ingår', () => {
    expect(ingarText(STANDARD_KRYSS)).toBe('engång ny kund, nya avtal och offertintäkter från återkommande kunder')
    expect(ingarText(kryss({ engang_aterkommande: true }))).toBe('engång ny kund, engång återkommande kund och nya avtal')
  })
})

describe('kronor per annonskrona', () => {
  it('förvalet för perioden ger 4,31', () => {
    expect(perAnnonskrona(nyForsaljning(PERIOD, OFFERT_ATER, STANDARD_KRYSS), ANNONS)!.toFixed(2)).toBe('4.31')
  })

  it('spårat per annonskrona ger 0,67', () => {
    expect(perAnnonskrona(97313, ANNONS)!.toFixed(2)).toBe('0.67')
  })

  it('ingen kvot utan annonskostnad eller när krediterna är större än försäljningen', () => {
    expect(perAnnonskrona(1000, 0)).toBeNull()
    expect(perAnnonskrona(1000, null)).toBeNull()
    expect(perAnnonskrona(-1608, 2021)).toBeNull()
  })
})

describe('månadsserien', () => {
  it('tolv månader bakåt, men aldrig före 2026-02', () => {
    expect(serieIntervall('2026-10-05', '2026-12-01')).toEqual({ fran: '2026-02-01', till: '2026-12-31' })
    expect(serieIntervall('2027-03-01', '2027-05-31')).toEqual({ fran: '2026-06-01', till: '2027-05-31' })
  })

  it('längre period än tolv månader börjar vid periodens första månad', () => {
    expect(serieIntervall('2026-03-15', '2027-06-30')).toEqual({ fran: '2026-03-01', till: '2027-06-30' })
  })

  it('månadsslut i februari', () => {
    expect(serieIntervall('2026-02-10', '2026-02-20').till).toBe('2026-02-28')
  })
})

describe('ändringar i Google Ads', () => {
  it('nummer som intervall', () => {
    expect(komprimeraNummer([3, 1, 2, 5, 7, 6])).toBe('1 till 3, 5 till 7')
    expect(komprimeraNummer([4])).toBe('4')
    expect(komprimeraNummer([])).toBe('')
  })

  it('per hink efter datum', () => {
    const hinkar = [
      { nyckel: '2026-09', fran: '2026-09-01', till: '2026-09-30' },
      { nyckel: '2026-10', fran: '2026-10-01', till: '2026-10-31' },
    ]
    const a = [
      { nummer: 1, datum: '2026-10-06' },
      { nummer: 2, datum: '2026-10-06' },
      { nummer: 53, datum: '2026-10-29' },
      { nummer: 60, datum: '2026-12-01' },
    ]
    expect(andringarPerHink(a, hinkar)).toEqual({ '2026-10': '1 till 2, 53' })
  })
})

describe('andel från portalen', () => {
  it('perioden', () => {
    expect(Math.round(andelAv(1253423, 1173281)! * 100)).toBe(52)
    expect(andelAv(0, 0)).toBeNull()
  })
})
