import { describe, expect, it } from 'vitest'
import { arOchDagar, arsNamn, avtalsTidslinje, helaManader, nastaSistaUppsagningsdag, position } from './avtalsTidslinje'
import { terminationLastDay } from './scheduleHorizon'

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
    expect(t.omMissasLoperTill).toBe('2029-12-31')
    expect(t.bindningSistaDag).toBe('2028-12-31')
    expect(t.sistaDagOmIdag).toBe('2028-12-31')
    expect(t.kvar).toEqual({ ar: 2, dagar: 22 })
    expect(t.dagarKvar).toBe(753)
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
    expect(t.omMissasLoperTill).toBe('2030-12-31')
    expect(t.sistaDagOmIdag).toBe('2029-12-31')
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
    expect(t.omMissasLoperTill).toBe('2027-12-31')
    expect(t.periodSistaDag).toBe('2026-12-31')
    expect(t.dagarKvar).toBe(152)
    expect(t.segment.map((s) => s.typ)).toEqual(['bindning', 'forlangt', 'aktuellt', 'framtid'])
  })

  it('förlängningsår efter passerad sista uppsägningsdag', () => {
    const c = { ...demo, contract_start_date: '2022-01-01', contract_end_date: '2025-01-01' }
    const t = avtalsTidslinje(c, '2026-12-09')
    expect(t.forlangningsAr).toBe(2)
    expect(t.sistaUppsagningsdag).toBe('2027-11-01')
    expect(t.omMissasLoperTill).toBe('2028-12-31')
    expect(t.sistaDagOmIdag).toBe('2027-12-31')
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

// Demo AB som det ligger i databasen (utan Oneflow-koppling, ändras inte):
// contract_end_date 2028-12-31 är periodskiftet, sista giltiga dag 2028-12-30.
// Tidslinjen, faktaraden, § 5 och uppsägningsrutan ska visa samma datum.
describe('avtalsTidslinje: samma datum som uppsägningen', () => {
  const demoAb = { contract_start_date: '2026-01-01', contract_end_date: '2028-12-31', notice_period_months: 2, renewal_mode: 'rolling' }
  const idag = '2026-12-09'

  it('bindningens sista dag och sista uppsägningsdag är uppsägningens', () => {
    const t = avtalsTidslinje(demoAb, idag)
    const u = terminationLastDay(demoAb, idag)
    expect(u.lastDay).toBe('2028-12-30')
    expect(t.bindningSistaDag).toBe(u.lastDay)
    expect(t.sistaDagOmIdag).toBe(u.lastDay)
    expect(t.sistaUppsagningsdag).toBe(u.lastNoticeDay)
    expect(nastaSistaUppsagningsdag(demoAb, idag)).toBe('2028-10-31')
    expect(t.kvar).toEqual({ ar: 2, dagar: 21 })
  })

  it('samma kvar före och efter uppsägningen', () => {
    const fore = avtalsTidslinje(demoAb, idag)
    const efter = avtalsTidslinje({ ...demoAb, terminated_at: '2026-12-09T14:15:00+01:00', effective_end_date: '2028-12-30' }, idag)
    expect(efter.sistaDag).toBe(fore.bindningSistaDag)
    expect(efter.kvar).toEqual(fore.kvar)
    expect(efter.dagarKvar).toBe(fore.dagarKvar)
  })

  it('förlängningsåret heter efter året det gäller', () => {
    const t = avtalsTidslinje(demoAb, idag)
    const framtid = t.segment.filter((s) => s.typ === 'framtid').map((s) => s.etikett)
    expect(framtid).toEqual(['Förlängning 2029', '2030'])
    expect(arsNamn('2028-12-31', '2029-12-31')).toBe('2029')
    expect(arsNamn('2029-01-01', '2030-01-01')).toBe('2029')
  })

  it('passerad sista uppsägningsdag: nästa års, och uppsägningen har förlängts ett år', () => {
    const u = terminationLastDay(demoAb, '2028-11-15')
    expect(u.renewalDue).toBe(true)
    const t = avtalsTidslinje(demoAb, '2028-11-15')
    expect(t.sistaDagOmIdag).toBe(u.lastDay)
    expect(t.sistaUppsagningsdag).toBe('2029-10-31')
  })

  it('uppsagt avtal och option har ingen nästa sista uppsägningsdag', () => {
    expect(nastaSistaUppsagningsdag({ ...demoAb, terminated_at: '2026-12-09' }, idag)).toBeNull()
    expect(nastaSistaUppsagningsdag({ ...demoAb, renewal_mode: 'option' }, idag)).toBeNull()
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
