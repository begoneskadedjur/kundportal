import { describe, expect, it } from 'vitest'
import {
  addonCadence,
  addonCadenceFor,
  buildGapDiff,
  computeAddonPlanV2,
  decorateV2Period,
  existingByMarkingGroup,
  homeMarkingKey,
  planGapGroups,
  stationFullyCovered,
  v2AddonRowName,
  type GapCandidate,
} from './addonPlanV2'
import { computePlannedPeriods, type EquipmentLine, type PlanningContract } from './contractPlanner'

const contract = (over: Partial<PlanningContract> = {}): PlanningContract => ({
  annual_value: 12000,
  contract_start_date: '2026-07-01',
  contract_end_date: '2028-06-30',
  terminated_at: null,
  billing_frequency: 'annual',
  billing_anchor_month: 7,
  billing_active: true,
  notice_period_months: 6,
  ...over,
})

const line = (over: Partial<EquipmentLine> = {}): EquipmentLine => ({
  id: 'L1',
  contract_id: 'C1',
  name: 'Ljusfälla',
  code: '601',
  quantity: 1,
  unit_price_annual: 1686,
  unit_price_month: 140.5,
  vat_rate: 25,
  billing_model: 'per_year',
  billing_start_date: null,
  station_ids: ['s1'],
  site_customer_id: 'U1',
  unit_name: 'Återvinningscentralen',
  marking: 'YX201',
  ...over,
})

const opts = { window: 'binding' as const, leadDays: 40, today: '2026-11-15', split: true, fallbackMarking: 'AVTAL' }

describe('tilläggens takt', () => {
  it('månadspremie, kvartal/halvår/år och ingen premie', () => {
    expect(addonCadence({ annual_value: 1200, billing_frequency: 'monthly' }, [])).toBe('with_premium')
    expect(addonCadence({ annual_value: 1200, billing_frequency: 'annual' }, [])).toBe('premium_periods')
    expect(addonCadence({ annual_value: 0, billing_frequency: 'monthly' }, [])).toBe('anniversary')
    expect(addonCadence({ annual_value: 1200, billing_frequency: null }, [])).toBe('anniversary')
    expect(addonCadence({ annual_value: 0, billing_frequency: 'annual' }, [{ effective_from: '2026-01-01', annual_value: 5 }])).toBe('premium_periods')
  })
})

describe('A1: månadspremie, tilläggen på månadsfakturan', () => {
  it('1 200 kr/år och två stationer à 1 686 kr/år: 100 + 2 x 140,50', () => {
    const c = contract({ annual_value: 1200, billing_frequency: 'monthly', contract_start_date: '2026-11-01', contract_end_date: '2027-10-31' })
    const lines = [line({ quantity: 2, station_ids: ['s1', 's2'], billing_model: 'per_month', unit_price_month: 140.5, unit_price_annual: 1686 })]
    const plan = computeAddonPlanV2(c, lines, opts)
    expect(plan.cadence).toBe('with_premium')
    expect(plan.groups).toEqual([])
    const months = computePlannedPeriods(c, { ...opts, equipment: plan.premiumEquipment, equipmentMode: 'with_premium' }).map((p) =>
      decorateV2Period(p, plan.premiumEquipment, [], 'AVTAL')
    )
    expect(months[0].amount).toBe(100)
    expect(months[0].equipmentRows).toHaveLength(1)
    expect(months[0].equipmentRows[0]).toMatchObject({ quantity: 2, unit_price: 140.5, total_price: 281, unit_name: 'Återvinningscentralen' })
    expect(months[0].subtotal).toBe(381)
  })
})

describe('A2: årspremie i juli, station beslutad i november', () => {
  it('inga månadsfakturor, en tilläggsfaktura 2027-07-01 med årspris', () => {
    const plan = computeAddonPlanV2(contract(), [line({ billing_start_date: '2027-07-01' })], opts)
    expect(plan.cadence).toBe('premium_periods')
    expect(plan.groups).toHaveLength(1)
    const periods = plan.groups[0].periods
    expect(periods.map((p) => [p.kind, p.periodStart, p.periodEnd])).toEqual([['equipment', '2027-07-01', '2028-06-30']])
    expect(periods[0].equipmentRows[0]).toMatchObject({ unit_price: 1686, quantity: 1, total_price: 1686 })
    expect(plan.groups[0]).toMatchObject({ marking: 'YX201', markingKey: 'YX201' })
  })
})

describe('A3: ingen premie, årsvis på avtalets årsdag (Falu)', () => {
  it('start 2026-09-23 ger 2026-09-23 t.o.m. 2027-09-22 och 2027-09-23 t.o.m. 2028-09-22', () => {
    const c = contract({
      annual_value: 0,
      billing_frequency: 'monthly',
      billing_anchor_month: null,
      contract_start_date: '2026-09-23',
      contract_end_date: '2028-09-22',
    })
    const plan = computeAddonPlanV2(c, [line()], { ...opts, today: '2026-10-30' })
    expect(plan.cadence).toBe('anniversary')
    expect(plan.groups[0].periods.map((p) => [p.periodStart, p.periodEnd])).toEqual([
      ['2026-09-23', '2027-09-22'],
      ['2027-09-23', '2028-09-22'],
    ])
  })
})

describe('A4: en tilläggsfaktura per avtal och referenskod', () => {
  const lines = [
    line({ id: 'A', site_customer_id: 'U1', unit_name: 'Björnhyttan', marking: 'YX201', station_ids: ['a'] }),
    line({ id: 'B', site_customer_id: 'U2', unit_name: 'Gonäs', marking: 'GNU 2026/60', station_ids: ['b'] }),
  ]
  it('två fakturor per period, märkta YX201 respektive GNU 2026/60', () => {
    const plan = computeAddonPlanV2(contract(), lines, opts)
    expect(plan.groups.map((g) => [g.markingKey, g.marking, g.periods.length])).toEqual([
      ['GNU 2026/60', 'GNU 2026/60', 2],
      ['YX201', 'YX201', 2],
    ])
    expect(plan.groups[1].periods[0].equipmentRows.map((r) => r.unit_name)).toEqual(['Björnhyttan'])
  })
  it('utan databasändringen (split falsk): en faktura per period, märkningen per rad', () => {
    const plan = computeAddonPlanV2(contract(), lines, { ...opts, split: false })
    expect(plan.groups).toHaveLength(1)
    expect(plan.groups[0]).toMatchObject({ markingKey: '', marking: 'AVTAL' })
    const rows = plan.groups[0].periods[0].equipmentRows
    expect(rows.map((r) => r.unit_marking)).toEqual(['YX201', 'GNU 2026/60'])
  })
})

describe('antal minus stationer med täckning för hela perioden', () => {
  it('täckt station räknas inte, delvis täckt faktureras för de otäckta dagarna', () => {
    const cov = [
      { station_id: 's1', from: '2027-07-01', to: '2028-03-31' },
      { station_id: 's1', from: '2028-04-01', to: '2028-06-30' },
      { station_id: 's2', from: '2027-07-01', to: '2027-12-31' },
    ]
    expect(stationFullyCovered('s1', '2027-07-01', '2028-06-30', cov)).toBe(true)
    expect(stationFullyCovered('s2', '2027-07-01', '2028-06-30', cov)).toBe(false)
    const plan = computeAddonPlanV2(contract(), [line({ quantity: 3, station_ids: ['s1', 's2', 's3'] })], { ...opts, coverage: cov })
    const p = plan.groups[0].periods.find((x) => x.periodStart === '2027-07-01')!
    // s3 hela året, s2 2028-01-01 t.o.m. 2028-06-30 = 182 av 366 dagar
    expect(p.equipmentRows).toHaveLength(2)
    expect(p.equipmentRows[0]).toMatchObject({ quantity: 1, station_ids: ['s3'], total_price: 1686 })
    expect(p.equipmentRows[0].billed_period).toBeUndefined()
    expect(p.equipmentRows[1]).toMatchObject({
      quantity: 1,
      station_ids: ['s2'],
      unit_price: 838.39,
      billed_period: { from: '2028-01-01', to: '2028-06-30' },
    })
    expect(p.subtotal).toBe(2524.39)
  })
})

describe('steg 0: Maserfrakt, tillägg per månad och delvis täckta ljusfällor', () => {
  // Förebyggande 4c40f714: årsvis 72 240 från 2026-03-01, exakt avtalsdag
  const c = contract({
    annual_value: 72240,
    billing_frequency: 'annual',
    billing_anchor_month: 3,
    billing_anchor_mode: 'start_day',
    contract_start_date: '2026-03-01',
    contract_end_date: '2029-02-28',
    notice_period_months: 2,
  })
  const mek = line({ id: 'MEK', name: 'Mekanisk fälla', quantity: 2, billing_model: 'per_month', unit_price_month: 325, unit_price_annual: 3900, billing_start_date: '2026-12-01', station_ids: ['m1', 'm2'], unit_name: 'Gjutargatan', marking: null })
  const bete = line({ id: 'BETE', name: 'Betesstation', quantity: 2, billing_model: 'per_month', unit_price_month: 165, unit_price_annual: 1980, billing_start_date: '2026-12-01', station_ids: ['b1', 'b2'], unit_name: 'Gjutargatan', marking: null })
  const ljusB = line({ id: 'LB', name: 'Ljusfälla', quantity: 1, unit_price_annual: 2850, unit_price_month: 237.5, billing_start_date: '2027-03-01', station_ids: ['lb'], unit_name: 'Gjutargatan', marking: null })
  const ljusG = line({ id: 'LG', name: 'Ljusfälla', quantity: 1, unit_price_annual: 2850, unit_price_month: 237.5, billing_start_date: '2027-03-01', station_ids: ['lg'], unit_name: 'Katrineborgsgatan', marking: null })
  const cov = [
    ...['m1', 'm2', 'b1', 'b2'].map((s) => ({ station_id: s, from: '2026-09-23', to: '2026-11-30' })),
    { station_id: 'lb', from: '2026-08-10', to: '2027-08-09' },
    { station_id: 'lg', from: '2026-08-10', to: '2027-08-09' },
  ]
  const plan = computeAddonPlanV2(c, [mek, bete, ljusB, ljusG], { ...opts, today: '2026-11-03', split: false, fallbackMarking: null, coverage: cov })

  it('takten per rad: per månad egen månadstakt, per år följer premien', () => {
    expect(addonCadenceFor(mek, c, [])).toBe('monthly')
    expect(addonCadenceFor(ljusB, c, [])).toBe('premium_periods')
    // Månadspremie: per månad ligger kvar på premiefakturan
    expect(addonCadenceFor(mek, { annual_value: 11388, billing_frequency: 'monthly' }, [])).toBe('with_premium')
    // Ingen premie: per månad ändå månadsvis
    expect(addonCadenceFor(mek, { annual_value: 0, billing_frequency: null }, [])).toBe('monthly')
  })

  it('månadsfakturor 980 kr från 2026-12-01, november täckt', () => {
    expect(plan.monthlyLines.map((l) => l.id)).toEqual(['MEK', 'BETE'])
    expect(plan.monthly[0]).toMatchObject({ kind: 'equipment_monthly', periodStart: '2026-12-01', periodEnd: '2026-12-31', subtotal: 980 })
    expect(plan.monthly.every((p) => p.subtotal === 980)).toBe(true)
    expect(plan.monthly[plan.monthly.length - 1].periodEnd).toBe('2029-02-28')
    expect(plan.monthly).toHaveLength(27)
  })

  it('ljusfällorna 2027-03-01: bara 2027-08-10 t.o.m. 2028-02-29, 2 850 × 204 / 366 = 1 588,52 per fälla', () => {
    const periods = plan.groups[0].periods
    expect(periods.map((p) => [p.kind, p.periodStart, p.periodEnd, p.subtotal])).toEqual([
      ['equipment', '2027-03-01', '2028-02-29', 3177.04],
      ['equipment', '2028-03-01', '2029-02-28', 5700],
    ])
    const rows = periods[0].equipmentRows
    expect(rows.map((r) => [r.unit_price, r.quantity, r.billed_period])).toEqual([
      [1588.52, 1, { from: '2027-08-10', to: '2028-02-29' }],
      [1588.52, 1, { from: '2027-08-10', to: '2028-02-29' }],
    ])
    expect(v2AddonRowName(rows[0], 'Förebyggande', '2027-03-01 t.o.m. 2028-02-29')).toBe(
      'Ljusfälla, Gjutargatan, tillägg utöver avtal Förebyggande, 2027-08-10 t.o.m. 2028-02-29, 1 st'
    )
  })

  it('månadstakt med delvis täckt månad: täckt t.o.m. 2026-12-15 ger 16 av 31 dagar i december', () => {
    const p = computeAddonPlanV2(c, [mek], {
      ...opts,
      today: '2026-11-03',
      split: false,
      fallbackMarking: null,
      coverage: [{ station_id: 'm1', from: '2026-09-23', to: '2026-12-15' }, { station_id: 'm2', from: '2026-09-23', to: '2026-11-30' }],
    })
    const dec = p.monthly[0]
    expect(dec.periodStart).toBe('2026-12-01')
    expect(dec.equipmentRows.map((r) => [r.quantity, r.unit_price, r.billed_period ?? null])).toEqual([
      [1, 325, null],
      [1, 167.74, { from: '2026-12-16', to: '2026-12-31' }],
    ])
  })
})

describe('FEV: § 6-raden börjar dagen efter avtalsdagen i exakt läge', () => {
  it('raden tas med från periodstart 2027-06-30 i stället för att falla ur', () => {
    const c = contract({ billing_anchor_mode: 'start_day', contract_start_date: '2026-06-30', contract_end_date: '2028-06-29' })
    const plan = computeAddonPlanV2(c, [line({ billing_start_date: '2027-07-01' })], opts)
    const p = plan.groups[0].periods
    expect(p.map((x) => [x.periodStart, x.periodEnd])).toEqual([['2027-06-30', '2028-06-29']])
    expect(p[0].equipmentRows[0].billing_start_snapped).toBe('2027-07-01')
  })
})

describe('befintliga fakturor per märkning', () => {
  const inv = (id: string, status: string, marking_key: string | null = null, invoice_number = `INV-${id}`) => ({
    id,
    status,
    marking_key,
    invoice_number,
    billing_period_start: '2027-07-01',
    billing_period_end: '2028-06-30',
    total_amount: 1,
    subtotal: 1,
    is_historical: false,
    invoice_type: 'contract',
  })
  it('utkast utan nyckel till en grupp, låst utan nyckel till alla, med nyckel till sin grupp', () => {
    const m = existingByMarkingGroup(['YX201', 'YX206'], [inv('d', 'pending_approval'), inv('l', 'sent'), inv('k', 'draft', 'YX301')])
    expect(m.get('YX201')!.map((e) => e.id)).toEqual(['d', 'l'])
    expect(m.get('YX206')!.map((e) => e.id)).toEqual(['l'])
    expect(m.get('YX301')!.map((e) => e.id)).toEqual(['k'])
  })
  it('gruppen utan märkning tar utkastet när den finns', () => {
    const m = existingByMarkingGroup(['', 'YX201'], [inv('d', 'ready')])
    expect(m.get('')!.map((e) => e.id)).toEqual(['d'])
    expect(m.get('YX201')).toEqual([])
  })
  it('hemgruppen kan väljas (homeFor), annars som förut', () => {
    const m = existingByMarkingGroup(['YX201', 'YX206'], [inv('d', 'pending_approval'), inv('l', 'sent')], () => 'YX206')
    expect(m.get('YX206')!.map((e) => e.id)).toEqual(['d', 'l'])
    expect(m.get('YX201')!.map((e) => e.id)).toEqual(['l'])
    // En nyckel som inte är planerad ignoreras
    const n = existingByMarkingGroup(['YX201', 'YX206'], [inv('d', 'pending_approval')], () => 'YX999')
    expect(n.get('YX201')!.map((e) => e.id)).toEqual(['d'])
  })
  it('homeMarkingKey: utkastets märkning, annars flest stationer, annars ingen ledtråd', () => {
    const groups = [
      { key: '', stationIds: ['x'] },
      { key: 'YX201', stationIds: ['a'] },
      { key: 'YX206', stationIds: ['b', 'c'] },
    ]
    expect(homeMarkingKey(groups, { invoice_marking: ' yx201 ', stationIds: ['b', 'c'] })).toBe('YX201')
    expect(homeMarkingKey(groups.slice(1), { invoice_marking: null, stationIds: ['a', 'b', 'c'] })).toBe('YX206')
    // Ingen märkning: stationerna avgör, gruppen utan märkning bara när inga stationer träffar
    expect(homeMarkingKey(groups, { invoice_marking: null, stationIds: ['b', 'c'] })).toBe('YX206')
    expect(homeMarkingKey(groups, { invoice_marking: null, stationIds: ['z'] })).toBe('')
    expect(homeMarkingKey(groups.slice(1), { invoice_marking: 'ANNAN', stationIds: ['z'] })).toBeNull()
    // Lika många: första nyckeln
    expect(homeMarkingKey(groups.slice(1), { invoice_marking: null, stationIds: ['a', 'b'] })).toBe('YX201')
  })
})

describe('A6: glappfaktura', () => {
  const cand = (over: Partial<GapCandidate> = {}): GapCandidate => ({
    station_kind: 'outdoor',
    station_id: 's9',
    unit_id: 'U1',
    unit_name: 'Återvinningscentralen',
    station_type_id: 'T1',
    type_name: 'Ljusfälla',
    model: 'per_year',
    annual: 1686,
    start_day: '2026-11-10',
    gap_from: '2026-11-10',
    gap_to: '2027-06-30',
    days: 233,
    end_day: '2027-07-01',
    marking_key: 'YX201',
    on_open_gap_invoice: null,
    ...over,
  })
  it('låst faktura 2026-07-01 t.o.m. 2027-06-30 utan stationen: en glappfaktura 2026-11-10 t.o.m. 2027-06-30', () => {
    const groups = planGapGroups([cand()], { today: '2026-11-15', markingFor: (k) => k })
    expect(groups).toHaveLength(1)
    const p = groups[0].period
    expect([p.kind, p.periodStart, p.periodEnd, p.invoiceDate]).toEqual(['equipment_gap', '2026-11-10', '2027-06-30', '2026-11-15'])
    expect(p.equipmentRows[0]).toMatchObject({ quantity: 1, unit_price: 1076.27, station_ids: ['s9'] })
    expect(p.subtotal).toBe(1076.27)
  })
  it('nästa planering skapar ingen till: samma glapp behålls', () => {
    const groups = planGapGroups([cand()], { today: '2026-11-15', markingFor: (k) => k })
    const existing = [
      {
        id: 'g1',
        status: 'pending_approval',
        marking_key: 'YX201',
        billing_period_start: '2026-11-10',
        billing_period_end: '2027-06-30',
        total_amount: 1345.34,
        subtotal: 1076.27,
        is_historical: false,
        invoice_type: 'contract',
      },
    ]
    expect(buildGapDiff(groups, existing).map((e) => e.action)).toEqual(['keep'])
    expect(buildGapDiff([], existing).map((e) => e.action)).toEqual(['delete'])
  })
  it('stationer med olika glapp får egna fakturor, samma glapp delar faktura och rad', () => {
    const groups = planGapGroups(
      [cand(), cand({ station_id: 's8' }), cand({ station_id: 's7', gap_from: '2026-12-01', days: 212 })],
      { today: '2026-12-02', markingFor: (k) => k }
    )
    expect(groups.map((g) => [g.period.periodStart, g.period.equipmentRows[0].quantity])).toEqual([
      ['2026-11-10', 2],
      ['2026-12-01', 1],
    ])
  })
  it('per år och per månad från samma dag: en faktura, raden per månad bär sin egen period (Stensnäset 2026-12-04)', () => {
    const groups = planGapGroups(
      [
        cand({ station_id: 'm1', type_name: 'Mekanisk fälla', station_type_id: 'MEK', annual: 2348, gap_from: '2026-11-25', gap_to: '2027-06-29', days: 217 }),
        cand({ station_id: 'p1', type_name: 'Plåtstation', station_type_id: 'PLAT', model: 'per_month', annual: 2100, gap_from: '2026-11-25', gap_to: '2027-01-29', days: 66 }),
      ],
      { today: '2026-12-04', markingFor: (k) => k }
    )
    expect(groups).toHaveLength(1)
    const p = groups[0].period
    expect([p.periodStart, p.periodEnd]).toEqual(['2026-11-25', '2027-06-29'])
    const mek = p.equipmentRows.find((r) => r.station_ids?.includes('m1'))!
    const plat = p.equipmentRows.find((r) => r.station_ids?.includes('p1'))!
    expect(mek.billed_period).toBeUndefined()
    expect(mek.unit_price).toBe(1395.93)
    expect(plat.billed_period).toEqual({ from: '2026-11-25', to: '2027-01-29' })
    expect(plat.unit_price).toBe(379.73)
    expect(p.subtotal).toBe(1775.66)
  })
})

describe('Glappfakturor per ärende (Falu kommun 2026-10-27)', () => {
  const cand = (over: Partial<GapCandidate> = {}): GapCandidate => ({
    station_kind: 'outdoor',
    station_id: 's1',
    unit_id: 'U1',
    unit_name: 'Falu kommun',
    station_type_id: 'T1',
    type_name: 'Mekanisk fälla',
    model: 'per_year',
    annual: 2348,
    start_day: '2026-10-27',
    gap_from: '2026-10-27',
    gap_to: '2027-06-29',
    days: 246,
    end_day: '2027-06-30',
    marking_key: '',
    on_open_gap_invoice: null,
    ...over,
  })
  const falu = [
    cand({ placed_case_id: 'case45', case_marking: '91FTO01' }),
    cand({ station_id: 's2', station_type_id: 'T2', type_name: 'Ljusfälla', annual: 1686, placed_case_id: 'case44', case_marking: ' 91MPE46 ' }),
  ]
  const opts = { today: '2026-11-04', markingFor: () => null }

  it('två ärenden samma dag ger två fakturor med ärende, märkning och belopp', () => {
    const groups = planGapGroups(falu, opts)
    expect(groups.map((g) => [g.caseId, g.marking, g.markingKey, g.period.subtotal])).toEqual([
      ['case45', '91FTO01', '91FTO01', 1582.49],
      ['case44', '91MPE46', '91MPE46', 1136.32],
    ])
  })
  it('det ihopklumpade utkastet utan ärende raderas, två nya skapas; nästa planering behåller dem', () => {
    const groups = planGapGroups(falu, opts)
    const old = {
      id: 'g0053',
      status: 'pending_approval',
      marking_key: null,
      case_id: null,
      billing_period_start: '2026-10-27',
      billing_period_end: '2027-06-29',
      total_amount: 3398.51,
      subtotal: 2718.81,
      is_historical: false,
      invoice_type: 'contract',
    }
    expect(buildGapDiff(groups, [old]).map((e) => [e.action, e.existingId ?? e.gap?.caseId])).toEqual([
      ['create', 'case45'],
      ['create', 'case44'],
      ['delete', 'g0053'],
    ])
    const created = groups.map((g, i) => ({
      ...old,
      id: `n${i}`,
      marking_key: g.markingKey,
      case_id: g.caseId,
      subtotal: g.period.subtotal,
    }))
    expect(buildGapDiff(groups, created).map((e) => e.action)).toEqual(['keep', 'keep'])
  })
  it('ett låst ihopklumpat glapp lämnas', () => {
    const groups = planGapGroups(falu, opts)
    const locked = { id: 'L', status: 'sent', marking_key: null, case_id: null, billing_period_start: '2026-10-27', billing_period_end: '2027-06-29', total_amount: 1, subtotal: 1, is_historical: false, invoice_type: 'contract' }
    expect(buildGapDiff(groups, [locked]).map((e) => e.action)).toEqual(['create', 'create'])
  })
  it('ärende utan egen märkning: dagens märkningsregel, ärendet ändå på fakturan', () => {
    const groups = planGapGroups([cand({ marking_key: 'YX201', placed_case_id: 'c1' })], { today: '2026-11-04', markingFor: (k) => `ref ${k}` })
    expect(groups.map((g) => [g.caseId, g.marking, g.markingKey])).toEqual([['c1', 'ref YX201', 'YX201']])
  })
  it('två ärenden på samma plats i unika indexet faktureras ihop utan ärende som förut', () => {
    const groups = planGapGroups(
      [cand({ placed_case_id: 'c1' }), cand({ station_id: 's2', placed_case_id: 'c2' }), cand({ station_id: 's3', placed_case_id: 'c3', case_marking: 'EGEN' })],
      opts
    )
    expect(groups.map((g) => [g.caseId ?? null, g.markingKey, g.period.equipmentRows[0].quantity])).toEqual([
      [null, '', 2],
      ['c3', 'EGEN', 1],
    ])
  })
  it('stationer utan ärende grupperas som förut', () => {
    const groups = planGapGroups([cand(), cand({ station_id: 's2' })], opts)
    expect(groups.map((g) => [g.caseId ?? null, g.period.equipmentRows[0].quantity])).toEqual([[null, 2]])
  })
})
