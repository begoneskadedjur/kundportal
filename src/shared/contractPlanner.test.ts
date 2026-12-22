import { describe, expect, it } from 'vitest'
import {
  annualValueForExactPeriod,
  annualValueInForce,
  bindingWindow,
  computePlannedMonthlyEquipmentPeriods,
  computePlannedPeriods,
  isDueForCreation,
  MONTHLY_DRAFT_LEAD_DAYS,
  lastNoticeDay,
  nextRenewal,
  snapsToPeriodStart,
  type PlanningContract,
} from './contractPlanner'

const base = (over: Partial<PlanningContract> = {}): PlanningContract => ({
  annual_value: 12000,
  contract_start_date: '2026-10-14',
  contract_end_date: '2027-10-14',
  terminated_at: null,
  billing_frequency: 'annual',
  billing_anchor_month: null,
  billing_active: true,
  notice_period_months: 3,
  ...over,
})

const plan = (c: PlanningContract, today: string) =>
  computePlannedPeriods(c, { window: 'binding', today, leadDays: 40 })
const starts = (c: PlanningContract, today: string) => plan(c, today).map((p) => p.periodStart)

describe('lastNoticeDay', () => {
  it('slutdatum minus uppsägningstiden', () => {
    expect(lastNoticeDay('2027-10-14', 3)).toBe('2027-07-14')
    expect(lastNoticeDay('2028-01-31', 1)).toBe('2027-12-31')
  })
})

describe('planeringen: bara nuvarande bindningstid', () => {
  it('ettårsavtal planerar bara första året, inte förlängningen (exemplet 2027-10-01)', () => {
    expect(starts(base(), '2026-10-15')).toEqual(['2026-10-01'])
  })

  it('på sista uppsägningsdagen är förlängningen fortfarande inte planerad', () => {
    expect(starts(base(), '2027-07-14')).toEqual(['2026-10-01'])
  })

  it('dagen efter sista uppsägningsdag kommer nästa bindningsperiod med som förlängning', () => {
    const periods = plan(base(), '2027-07-15')
    expect(periods.map((p) => p.periodStart)).toEqual(['2026-10-01', '2027-10-01'])
    expect(periods[0].renewal).toBe(false)
    expect(periods[1].renewal).toBe(true)
    // Fakturadatum periodstart minus ledtid när den ligger framför oss
    expect(periods[1].invoiceDate).toBe('2027-08-22')
  })

  it('kort uppsägningstid: fakturadatum som redan passerat blir idag', () => {
    const periods = plan(base({ notice_period_months: 1 }), '2027-09-15')
    const renewal = periods.find((p) => p.renewal)!
    expect(renewal.periodStart).toBe('2027-10-01')
    expect(renewal.invoiceDate).toBe('2027-09-15')
  })

  it('rullande avtal som redan förlängts: den löpande perioden, inte nästa', () => {
    const c = base({ contract_start_date: '2024-10-14', contract_end_date: '2025-10-14' })
    expect(starts(c, '2026-10-15')).toEqual(['2024-10-01', '2025-10-01', '2026-10-01'])
    const later = plan(c, '2027-07-15')
    expect(later.map((p) => p.periodStart)).toEqual(['2024-10-01', '2025-10-01', '2026-10-01', '2027-10-01'])
    expect(later.filter((p) => p.renewal).map((p) => p.periodStart)).toEqual(['2027-10-01'])
  })

  it('flerårsavtal med fakturamånad som inte är startmånaden: sista årets period hör till bindningstiden', () => {
    const c = base({ contract_start_date: '2026-03-01', contract_end_date: '2029-02-28', billing_anchor_month: 5, notice_period_months: 2 })
    expect(starts(c, '2026-10-15')).toEqual(['2026-05-01', '2027-05-01', '2028-05-01'])
  })

  it('månadsfakturering slutar med bindningstidens sista hela månad', () => {
    const c = base({ billing_frequency: 'monthly', contract_end_date: '2027-10-14' })
    const s = starts(c, '2026-10-15')
    expect(s[0]).toBe('2026-10-01')
    expect(s[s.length - 1]).toBe('2027-09-01')
    // Efter sista uppsägningsdag: tolv nya månader, alla förlängning
    const after = plan(c, '2027-07-15').filter((p) => p.renewal)
    expect(after).toHaveLength(12)
    expect(after[0].periodStart).toBe('2027-10-01')
  })

  it('option förlängs aldrig automatiskt', () => {
    const c = base({ renewal_mode: 'option' })
    expect(starts(c, '2027-09-01')).toEqual(['2026-10-01'])
  })

  it('uppsagt månadsavtal faktureras till och med slutdatumet, inte längre', () => {
    const c = base({
      billing_frequency: 'monthly',
      contract_start_date: '2024-11-01',
      contract_end_date: '2025-11-01',
      terminated_at: '2026-10-21T10:00:00+02:00',
      effective_end_date: '2026-12-31',
    })
    const s = starts(c, '2026-10-21')
    expect(s).toContain('2026-11-01')
    expect(s).toContain('2026-12-01')
    expect(s).not.toContain('2027-01-01')
  })

  it('uppsagt rullande årsavtal: året som redan förlängts faktureras', () => {
    const c = base({
      contract_start_date: '2024-11-04',
      contract_end_date: '2025-11-04',
      billing_anchor_month: 11,
      terminated_at: '2026-10-21T10:00:00+02:00',
      effective_end_date: '2027-11-03',
    })
    const s = starts(c, '2026-10-21')
    expect(s).toContain('2026-11-01')
    expect(s).not.toContain('2027-11-01')
  })

  it('uppsagt avtal planeras som utan horisont (slutdatum och kapning)', () => {
    const c = base({ terminated_at: '2027-01-10' })
    expect(bindingWindow(c, '2027-07-15')).toBeNull()
    expect(starts(c, '2027-07-15')).toEqual(computePlannedPeriods(c, { today: '2027-07-15' }).map((p) => p.periodStart))
  })
})

describe('avtal utan slutdatum (tills vidare)', () => {
  const open = (over: Partial<PlanningContract> = {}) =>
    base({ contract_start_date: '2026-01-01', contract_end_date: null, ...over })

  it('nästa årsperiod kommer med när uppsägning inte längre hinner före periodstart', () => {
    // Uppsägningstid 3 mån: perioden 2027-01-01 kan undvikas med uppsägning senast 2026-10-01
    expect(starts(open(), '2026-10-01')).toEqual(['2026-01-01'])
    const p = plan(open(), '2026-10-02')
    expect(p.map((x) => x.periodStart)).toEqual(['2026-01-01', '2027-01-01'])
    expect(p[1].renewal).toBe(true)
  })

  it('månadsavtal: bara månaderna inom uppsägningstiden', () => {
    const c = open({ billing_frequency: 'monthly', notice_period_months: 2 })
    const s = starts(c, '2026-10-15')
    expect(s[s.length - 1]).toBe('2026-12-01')
  })

  it('utan uppsägningstid används två månader', () => {
    const w = bindingWindow(open({ notice_period_months: null }), '2026-10-15')!
    expect(w.openEnded).toBe(true)
    expect(w.planEnd).toBe('2026-12-15')
  })
})

describe('cronens förnyelseregel', () => {
  it('förlängning skapas direkt, övriga när fakturadatumet är inne', () => {
    expect(isDueForCreation({ renewal: true, invoiceDate: '2027-08-22' }, '2027-07-15')).toBe(true)
    expect(isDueForCreation({ renewal: false, invoiceDate: '2027-08-22' }, '2027-07-15')).toBe(false)
    expect(isDueForCreation({ renewal: false, invoiceDate: '2027-07-15' }, '2027-07-15')).toBe(true)
  })

  it('före sista uppsägningsdag finns ingen förlängning att skapa, efter finns den', () => {
    const before = plan(base(), '2027-07-14').filter((p) => p.renewal && isDueForCreation(p, '2027-07-14'))
    const after = plan(base(), '2027-07-15').filter((p) => p.renewal && isDueForCreation(p, '2027-07-15'))
    expect(before).toHaveLength(0)
    expect(after.map((p) => p.periodStart)).toEqual(['2027-10-01'])
  })

  it('idempotent: samma dag ger samma perioder', () => {
    expect(starts(base(), '2027-07-20')).toEqual(starts(base(), '2027-07-20'))
  })
})

describe('nextRenewal (kundkortets "Därefter")', () => {
  it('sista uppsägningsdag, planeringsdag och första perioden', () => {
    const r = nextRenewal(base(), { today: '2026-10-15', leadDays: 40 })!
    expect(r.noticeDeadline).toBe('2027-07-14')
    expect(r.planDate).toBe('2027-07-15')
    expect(r.period.periodStart).toBe('2027-10-01')
    expect(r.period.invoiceDate).toBe('2027-08-22')
  })

  it('när förlängningen redan är planerad visas nästa', () => {
    const r = nextRenewal(base(), { today: '2027-07-20', leadDays: 40 })!
    expect(r.noticeDeadline).toBe('2028-07-14')
    expect(r.period.periodStart).toBe('2028-10-01')
  })

  it('tills vidare: nästa period och dess sista uppsägningsdag', () => {
    const r = nextRenewal(base({ contract_start_date: '2026-01-01', contract_end_date: null }), { today: '2026-06-01' })!
    expect(r.period.periodStart).toBe('2027-01-01')
    expect(r.noticeDeadline).toBe('2026-10-01')
    expect(r.planDate).toBe('2026-10-02')
  })

  it('option och uppsagt: ingen förlängning', () => {
    expect(nextRenewal(base({ renewal_mode: 'option' }), { today: '2026-10-15' })).toBeNull()
    expect(nextRenewal(base({ terminated_at: '2026-12-01' }), { today: '2026-10-15' })).toBeNull()
  })
})

describe('tillägg per månad följer bindningsfönstret', () => {
  const equipment = [
    { id: 'e1', name: 'Fälla', code: null, quantity: 2, unit_price_annual: 1200, unit_price_month: 100, vat_rate: 25, billing_model: 'per_month' as const },
  ]
  it('stannar vid bindningstidens slut och fortsätter efter sista uppsägningsdag', () => {
    const before = computePlannedMonthlyEquipmentPeriods(base(), { window: 'binding', today: '2026-10-15', equipment })
    expect(before[0].periodStart).toBe('2026-10-01')
    expect(before[before.length - 1].periodStart).toBe('2027-09-01')
    expect(before.some((p) => p.renewal)).toBe(false)
    const after = computePlannedMonthlyEquipmentPeriods(base(), { window: 'binding', today: '2027-07-15', equipment })
    const renewal = after.filter((p) => p.renewal)
    expect(renewal[0].periodStart).toBe('2027-10-01')
    expect(renewal).toHaveLength(12)
  })
})

describe('exakt avtalsdag: § 6-rad som började den 1:a (FEV, steg 11)', () => {
  const eq = [{ id: 'L1', name: 'Aurocon', code: null, quantity: 2, unit_price_annual: 2348, vat_rate: 25, billing_start_date: '2027-07-01' }]
  const fev = base({ contract_start_date: '2026-06-30', contract_end_date: '2028-06-29', billing_anchor_month: 7, notice_period_months: 6 })
  it('exakt läge: raden tas med från avtalsdagen 2027-06-30', () => {
    const p = computePlannedPeriods({ ...fev, billing_anchor_mode: 'start_day' }, { window: 'binding', today: '2026-10-30', equipment: eq })
    const second = p.find((x) => x.periodStart === '2027-06-30')!
    expect(second.equipmentRows).toHaveLength(1)
    expect(second.equipmentRows[0].billing_start_snapped).toBe('2027-07-01')
    expect(p.find((x) => x.periodStart === '2026-06-30')!.equipmentRows).toHaveLength(0)
  })
  it('gamla läget: oförändrat, raden från 2027-07-01 utan markering', () => {
    const p = computePlannedPeriods(fev, { window: 'binding', today: '2026-10-30', equipment: eq })
    const row = p.find((x) => x.periodStart === '2027-07-01')!.equipmentRows[0]
    expect(row).toBeDefined()
    expect(row).not.toHaveProperty('billing_start_snapped')
  })
  it('mer än 31 dagar efter periodstart: nästa period som förut', () => {
    expect(snapsToPeriodStart('2027-08-01', '2027-06-30', '2028-06-29')).toBe(false)
    expect(snapsToPeriodStart('2027-07-31', '2027-06-30', '2028-06-29')).toBe(true)
    expect(snapsToPeriodStart('2027-07-05', '2027-06-30', '2027-07-29')).toBe(false)
  })
})

describe('månadsfakturor: fakturadatum periodstart (3.120.0)', () => {
  const monthly = (over: Partial<PlanningContract> = {}) =>
    base({
      billing_frequency: 'monthly',
      contract_start_date: '2026-09-01',
      contract_end_date: '2029-02-28',
      notice_period_months: 3,
      ...over,
    })

  it('fakturadatum = periodstart, förfallodag = periodstart plus 30', () => {
    const periods = plan(monthly(), '2026-11-05')
    const jan = periods.find((p) => p.periodStart === '2027-01-01')!
    expect(jan.invoiceDate).toBe('2027-01-01')
    expect(jan.dueDate).toBe('2027-01-31')
    const feb = periods.find((p) => p.periodStart === '2027-02-01')!
    expect(feb.invoiceDate).toBe('2027-02-01')
    expect(feb.dueDate).toBe('2027-03-03')
  })

  it('perioden som redan börjat får idag, som förut', () => {
    const nov = plan(monthly(), '2026-11-05').find((p) => p.periodStart === '2026-11-01')!
    expect(nov.invoiceDate).toBe('2026-11-05')
  })

  it('nattjobbet skapar utkastet en vecka före fakturadatumet', () => {
    expect(MONTHLY_DRAFT_LEAD_DAYS).toBe(7)
    const dec = plan(monthly(), '2026-11-05').find((p) => p.periodStart === '2026-12-01')!
    expect(dec.creationDate).toBe('2026-11-24')
    expect(isDueForCreation(dec, '2026-11-23')).toBe(false)
    expect(isDueForCreation(dec, '2026-11-24')).toBe(true)
    // Skapandedagen aldrig före idag
    const dec2 = plan(monthly(), '2026-11-28').find((p) => p.periodStart === '2026-12-01')!
    expect(dec2.creationDate).toBe('2026-11-28')
  })

  it('exakt avtalsdag: fakturadatum är avtalsdagen', () => {
    const c = monthly({ billing_anchor_mode: 'start_day', contract_start_date: '2026-09-04', contract_end_date: '2027-09-03' })
    const p = plan(c, '2026-11-05').find((x) => x.periodStart === '2027-01-04')!
    expect(p.invoiceDate).toBe('2027-01-04')
    expect(p.creationDate).toBe('2026-12-28')
  })

  it('årsavtal oförändrat: ledtid 40 dagar, ingen egen skapandedag', () => {
    const periods = plan(base(), '2027-07-15')
    expect(periods[1].invoiceDate).toBe('2027-08-22')
    expect(periods[1].creationDate).toBeUndefined()
  })

  it('kvartalsavtal oförändrat: 40 dagar före periodstart', () => {
    const q = plan(base({ billing_frequency: 'quarterly', contract_start_date: '2026-10-01', contract_end_date: '2027-09-30' }), '2026-10-05')
    const jan = q.find((p) => p.periodStart === '2027-01-01')!
    expect(jan.invoiceDate).toBe('2026-11-22')
    expect(jan.creationDate).toBeUndefined()
  })
})

describe('två premiesteg från samma dag', () => {
  // BRO Sabbatsberg 2026-12-22: indexeringen kopplades med avtalets startdatum
  const start = { effective_from: '2026-11-01', annual_value: 8900, event_type: 'start', created_at: '2026-10-02T06:52:02Z' }
  const index = { effective_from: '2026-11-01', annual_value: 17924, event_type: 'indexation', created_at: '2026-12-18T15:23:02Z' }
  const c = { annual_value: 17924 }

  it('indexeringen gäller oavsett läsordning, i båda lägena', () => {
    for (const steps of [[start, index], [index, start]]) {
      expect(annualValueInForce(c, steps, '2027-11-01')).toBe(17924)
      expect(annualValueForExactPeriod(c, steps, '2027-11-01', '2028-10-31')).toBe(17924)
      expect(annualValueForExactPeriod(c, steps, '2026-11-01', '2027-10-31')).toBe(17924)
    }
  })

  it('startsteget går först även om det skapats sist', () => {
    const sentStart = { ...start, created_at: '2026-12-20T10:00:00Z' }
    expect(annualValueInForce(c, [index, sentStart], '2027-11-01')).toBe(17924)
  })

  it('av två indexsteg gäller det senast inlagda', () => {
    const senare = { ...index, annual_value: 18000, created_at: '2026-12-20T10:00:00Z' }
    expect(annualValueInForce(c, [senare, start, index], '2027-11-01')).toBe(18000)
  })

  it('ett indexsteg strax efter periodstart gäller från periodens start', () => {
    const steps = [{ ...index, effective_from: '2026-11-20' }, start]
    expect(annualValueForExactPeriod(c, steps, '2026-11-01', '2027-10-31')).toBe(17924)
    expect(annualValueInForce(c, steps, '2026-11-01')).toBe(8900)
  })
})
