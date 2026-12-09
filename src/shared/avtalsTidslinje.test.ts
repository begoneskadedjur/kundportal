import { describe, expect, it } from 'vitest'
import { arOchDagar, avtalsTidslinje, helaManader, position } from './avtalsTidslinje'

// Demo AB som i skissen: signerat 2025-12-12, start 2026-01-01, bindning tre år
const demo = {
  contract_start_date: '2026-01-01',
  contract_end_date: '2029-01-01',
  notice_period_months: 2,
  renewal_mode: 'rolling',
  signed_at: '2025-12-12T10:00:00+01:00',
}

describe('avtalsTidslinje: läge', () => {
  it('i bindningstiden: år 1 av 3, kvar och sista uppsägningsdag', () => {
    const t = avtalsTidslinje(demo, '2026-12-09')
    expect(t.lage).toBe('bindning')
    expect(t.bindningAr).toBe(3)
    expect(t.avtalsAr).toBe(1)
    expect(t.signerat).toBe('2025-12-12')
    expect(t.sistaUppsagningsdag).toBe('2028-11-01')
    expect(t.omMissasLoperTill).toBe('2030-01-01')
    expect(t.kvar).toEqual({ ar: 2, dagar: 23 })
    expect(t.dagarKvar).toBe(754)
    expect(t.nastaAvtalsar).toBe('2027-01-01')
    expect(t.segment.map((s) => s.typ)).toEqual(['passerat', 'bindning', 'framtid', 'framtid'])
  })

  it('år 2 av 3 efter första årsdagen', () => {
    expect(avtalsTidslinje(demo, '2027-01-01').avtalsAr).toBe(2)
    expect(avtalsTidslinje(demo, '2028-12-31').avtalsAr).toBe(3)
  })

  it('sista uppsägningsdagen har passerat i bindningen: nästa gäller året efter', () => {
    const t = avtalsTidslinje(demo, '2028-11-15')
    expect(t.lage).toBe('bindning')
    expect(t.sistaUppsagningsdag).toBe('2029-11-01')
    expect(t.omMissasLoperTill).toBe('2031-01-01')
  })

  it('i ett förlängningsår: vilket år, andel och nästa sista uppsägningsdag', () => {
    const c = { ...demo, contract_start_date: '2022-01-01', contract_end_date: '2025-01-01' }
    const t = avtalsTidslinje(c, '2026-08-01')
    expect(t.lage).toBe('forlangning')
    expect(t.forlangningsAr).toBe(2)
    expect(t.periodStart).toBe('2026-01-01')
    expect(t.periodSlut).toBe('2027-01-01')
    expect(t.manaderIn).toBe(7)
    expect(t.andel).toBeCloseTo(212 / 365, 5)
    expect(t.sistaUppsagningsdag).toBe('2026-11-01')
    expect(t.omMissasLoperTill).toBe('2028-01-01')
    expect(t.dagarKvar).toBe(153)
    expect(t.segment.map((s) => s.typ)).toEqual(['bindning', 'forlangt', 'aktuellt', 'framtid'])
  })

  it('förlängningsår efter passerad sista uppsägningsdag', () => {
    const c = { ...demo, contract_start_date: '2022-01-01', contract_end_date: '2025-01-01' }
    const t = avtalsTidslinje(c, '2026-12-09')
    expect(t.forlangningsAr).toBe(2)
    expect(t.sistaUppsagningsdag).toBe('2027-11-01')
    expect(t.omMissasLoperTill).toBe('2029-01-01')
  })

  it('periodskiftet själv börjar nästa förlängningsår', () => {
    const c = { ...demo, contract_start_date: '2022-01-01', contract_end_date: '2025-01-01' }
    const t = avtalsTidslinje(c, '2025-01-01')
    expect(t.lage).toBe('forlangning')
    expect(t.forlangningsAr).toBe(1)
    expect(t.andel).toBe(0)
  })

  it('uppsagt: sista dag, avetablering och tilläggens senare avetablering', () => {
    const c = { ...demo, terminated_at: '2026-12-09T14:15:00+01:00', effective_end_date: '2028-12-31' }
    const t = avtalsTidslinje(c, '2026-12-09', [
      { datum: '2029-01-02', avtalet: true },
      { datum: '2029-03-02', avtalet: false },
    ])
    expect(t.lage).toBe('uppsagt')
    expect(t.uppsagd).toBe('2026-12-09')
    expect(t.sistaDag).toBe('2028-12-31')
    expect(t.avetablering).toBe('2029-01-02')
    expect(t.tillaggAvetablering).toBe('2029-03-02')
    expect(t.axelSlut > '2029-03-02').toBe(true)
  })

  it('uppsagt utan tillägg som löper längre', () => {
    const c = { ...demo, terminated_at: '2026-12-09T14:15:00+01:00', effective_end_date: '2028-12-30' }
    const t = avtalsTidslinje(c, '2026-12-09', [{ datum: '2029-01-02', avtalet: true }])
    expect(t.tillaggAvetablering).toBeNull()
  })

  it('tills vidare utan bindningstid: sista dagen om det sägs upp i dag', () => {
    const c = { contract_start_date: '2024-03-15', contract_end_date: null, notice_period_months: 2, renewal_mode: 'rolling' }
    const t = avtalsTidslinje(c, '2026-12-09')
    expect(t.lage).toBe('tillsvidare')
    expect(t.sistaDagOmIdag).toBe('2027-03-14')
    expect(t.nastaAvtalsar).toBe('2027-03-15')
  })

  it('avtalstid i fritext utan slutdatum räknas som bindning', () => {
    const c = { contract_start_date: '2026-01-01', contract_end_date: null, contract_length: '3 år', notice_period_months: 2 }
    const t = avtalsTidslinje(c, '2026-06-01')
    expect(t.lage).toBe('bindning')
    expect(t.bindningSlut).toBe('2029-01-01')
  })

  it('option förlängs inte av sig själv', () => {
    const t = avtalsTidslinje({ ...demo, renewal_mode: 'option' }, '2026-12-09')
    expect(t.lage).toBe('bindning')
    expect(t.sistaUppsagningsdag).toBeNull()
    expect(t.segment.some((s) => s.typ === 'framtid')).toBe(false)
  })
})

describe('avtalsTidslinje: hjälpare', () => {
  it('hela månader och år med dagar', () => {
    expect(helaManader('2026-01-01', '2026-08-01')).toBe(7)
    expect(helaManader('2026-01-15', '2026-08-14')).toBe(6)
    expect(arOchDagar('2026-12-09', '2029-01-01')).toEqual({ ar: 2, dagar: 23 })
    expect(arOchDagar('2026-12-09', '2026-12-09')).toEqual({ ar: 0, dagar: 0 })
  })

  it('position på linjen', () => {
    const t = { axelStart: '2026-01-01', axelSlut: '2027-01-01' }
    expect(position('2026-01-01', t)).toBe(0)
    expect(position('2027-01-01', t)).toBe(1)
    expect(position('2030-01-01', t)).toBe(1)
    expect(position('2026-07-02', t)).toBeCloseTo(182 / 365, 5)
  })
})
