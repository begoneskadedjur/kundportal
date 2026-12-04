import { describe, expect, it } from 'vitest'
import { buildContractInvoiceNotes, buildContractInvoiceRows, invoiceTotals, nextInvoiceNumber, premiumLabel } from './contractInvoiceRows'
import type { PlannedPeriod } from './contractPlanner'

const period: PlannedPeriod = {
  kind: 'premium',
  periodStart: '2026-10-01',
  periodEnd: '2027-09-30',
  amount: 6000,
  annualInForce: 6000,
  equipmentRows: [],
  subtotal: 6000,
  vatAmount: 1500,
  totalAmount: 7500,
  invoiceDate: '2026-10-15',
  dueDate: '2026-11-14',
  isHistorical: false,
  sequenceNumber: 1,
  totalSequenceCount: 2,
}

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  case_billing_item_id: id,
  article_id: null,
  display_code: '39',
  display_name: 'Avtal mekaniska fällor',
  quantity: 1,
  unit_price: 6000,
  total_price: 6000,
  vat_rate: 25,
  discount_percent: 0,
  rot_rut_type: null,
  fastighetsbeteckning: null,
  ...extra,
})

describe('fakturarader för en avtalsperiod', () => {
  it('bärande raden blir årspremien', () => {
    const rows = buildContractInvoiceRows(
      'c1',
      { premiumItems: [item('r1', { is_premium_carrier: true })], equipment: [], additionNotes: [], label: 'Mekaniska fällor', diaryNumber: null },
      period
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      contract_id: 'c1',
      line_kind: 'premium',
      case_billing_item_id: 'r1',
      article_name: 'Årspremie Mekaniska fällor, 2026-10-01 t.o.m. 2027-09-30',
      total_price: 6000,
      vat_rate: 25,
    })
    expect(invoiceTotals(rows)).toEqual({ subtotal: 6000, vat: 1500, total: 7500 })
  })

  it('rabatt på avtalsraden dras inte en gång till på årspremien', () => {
    // Premien 6 000 kr är redan priset efter rabatt (Oneflow-beloppet är netto)
    const rows = buildContractInvoiceRows(
      'c1',
      { premiumItems: [item('r1', { is_premium_carrier: true, unit_price: 6666.67, discount_percent: 10 })], equipment: [], additionNotes: [], label: 'Mekaniska fällor', diaryNumber: null },
      period
    )
    expect(rows[0]).toMatchObject({ unit_price: 6000, total_price: 6000, discount_percent: 0 })
  })

  it('andel 0 blir textrad som ingår', () => {
    const rows = buildContractInvoiceRows(
      'c1',
      {
        premiumItems: [item('r1', { is_premium_carrier: true }), item('r2', { display_name: 'Återbesök', is_premium_carrier: false, premium_share: 0 })],
        equipment: [],
        additionNotes: [],
        label: null,
        diaryNumber: 'GNU-1',
      },
      period
    )
    expect(rows.map((r) => r.line_kind)).toEqual(['premium', 'index_note'])
    expect(rows[1].article_name).toBe('Återbesök, ingår i avtalet')
    expect(rows[0].article_name).toContain('(GNU-1)')
  })

  it('anteckning och fakturanummer', () => {
    expect(buildContractInvoiceNotes(period, 'Mekaniska fällor', null)).toBe(
      'Årspremie Mekaniska fällor · Period 2026-10-01 t.o.m. 2027-09-30'
    )
    expect(nextInvoiceNumber('INV-202610', 'INV-202610-0041')).toBe('INV-202610-0042')
    expect(nextInvoiceNumber('INV-202610', null)).toBe('INV-202610-0001')
  })
})

describe('A5: nya tilläggsregler, enhetens namn på raden', () => {
  const eqPeriod: PlannedPeriod = {
    ...period,
    kind: 'equipment',
    amount: 0,
    equipmentRows: [
      { source_id: 'L1', contract_id: 'C1', name: 'Ljusfälla', code: '601', quantity: 2, unit_price: 1686, total_price: 3372, vat_rate: 25, unit_name: 'Återvinningscentralen', station_ids: ['s1', 's2'] },
    ],
  }
  const sources = { premiumItems: [], equipment: [], additionNotes: [], label: 'GNU 2026/60', diaryNumber: null }

  it('radtexten innehåller enhetens namn och stationerna följer raden', () => {
    const rows = buildContractInvoiceRows('C1', sources, eqPeriod)
    expect(rows[0].article_name).toBe('Ljusfälla, Återvinningscentralen, tillägg utöver avtal GNU 2026/60, 2026-10-01 t.o.m. 2027-09-30, 2 st')
    expect(rows[0].station_ids).toEqual(['s1', 's2'])
  })

  it('gamla regler: samma text som förut', () => {
    const legacy = { ...eqPeriod, equipmentRows: [{ ...eqPeriod.equipmentRows[0], unit_name: undefined, station_ids: undefined }] }
    expect(buildContractInvoiceRows('C1', sources, legacy)[0].article_name).toBe(
      'Ljusfälla, tillägg utöver avtal GNU 2026/60, 2026-10-01 t.o.m. 2027-09-30, 2 st'
    )
  })

  it('glappfaktura: rad per enhet och typ, anteckning om utsättningen', () => {
    const gap: PlannedPeriod = { ...eqPeriod, kind: 'equipment_gap', periodStart: '2026-11-10', periodEnd: '2027-06-30' }
    const rows = buildContractInvoiceRows('C1', sources, gap)
    expect(rows[0]).toMatchObject({
      line_kind: 'equipment_annual',
      case_billing_item_id: null,
      article_name: 'Ljusfälla, Återvinningscentralen, tillägg från utsättning, 2026-11-10 t.o.m. 2027-06-30, 2 st',
      station_ids: ['s1', 's2'],
    })
    expect(buildContractInvoiceNotes(gap, 'GNU 2026/60', null)).toBe(
      'Tilläggsstationer från utsättning till nästa periodstart · GNU 2026/60 · Period 2026-11-10 t.o.m. 2027-06-30'
    )
  })
})

describe('premiumLabel', () => {
  it('namnger premien efter periodens längd', () => {
    expect(premiumLabel({ periodStart: '2026-12-01', periodEnd: '2026-12-31' })).toBe('Månadspremie')
    expect(premiumLabel({ periodStart: '2027-01-15', periodEnd: '2027-02-14' })).toBe('Månadspremie')
    expect(premiumLabel({ periodStart: '2027-01-01', periodEnd: '2027-03-31' })).toBe('Kvartalspremie')
    expect(premiumLabel({ periodStart: '2027-03-01', periodEnd: '2027-08-31' })).toBe('Halvårspremie')
    expect(premiumLabel({ periodStart: '2026-12-15', periodEnd: '2027-12-14' })).toBe('Årspremie')
    expect(premiumLabel({ periodStart: '2027-03-01', periodEnd: '2028-02-29' })).toBe('Årspremie')
    expect(premiumLabel({ periodStart: '2027-01-31', periodEnd: '2027-02-27' })).toBe('Månadspremie')
    expect(premiumLabel({ periodStart: '2026-11-04', periodEnd: '2027-02-28' })).toBe('Premie')
  })
})

describe('Avtalskarta 2: en premierad per avtalsdel', () => {
  const premium = { ...period, amount: 10000, annualInForce: 10000 }
  const third = 1 / 3
  const premiumItems = [
    item('bar', { display_name: 'Skadedjursavtal generell', is_premium_carrier: true }),
    item('a', { display_name: 'Skadedjursavtal generell, Pos. 6', is_premium_carrier: false, premium_share: third }),
    item('b', { display_name: 'Skadedjursavtal generell, Pos. 7', is_premium_carrier: false, premium_share: third }),
  ]
  const base = { premiumItems, equipment: [], additionNotes: [], label: 'Reningsverk', diaryNumber: 'GNU 2026/60' }
  const parts = [
    { id: 'p9', position: '9', name: 'Reningsverk', carrier_item_id: 'bar', sort_order: 3 },
    { id: 'p7', position: '7', name: 'Kraftvärmeverket', carrier_item_id: 'b', sort_order: 2 },
    { id: 'p6', position: '6', name: 'Avfallsanläggning', carrier_item_id: 'a', sort_order: 1 },
  ]

  it('tre delar ger tre rader i delarnas ordning med rätt text', () => {
    const rows = buildContractInvoiceRows('c1', { ...base, parts }, premium)
    expect(rows.map((r) => r.article_name)).toEqual([
      'Årspremie Pos. 6 Avfallsanläggning, 2026-10-01 t.o.m. 2027-09-30 (GNU 2026/60)',
      'Årspremie Pos. 7 Kraftvärmeverket, 2026-10-01 t.o.m. 2027-09-30 (GNU 2026/60)',
      'Årspremie Pos. 9 Reningsverk, 2026-10-01 t.o.m. 2027-09-30 (GNU 2026/60)',
    ])
    expect(rows.map((r) => r.line_kind)).toEqual(['premium', 'premium', 'premium'])
    expect(rows.map((r) => r.case_billing_item_id)).toEqual(['a', 'b', 'bar'])
  })

  it('beloppen summerar till premien, öresavrundningen mot bärande raden', () => {
    const rows = buildContractInvoiceRows('c1', { ...base, parts }, premium)
    expect(rows.map((r) => r.total_price)).toEqual([3333.33, 3333.33, 3333.34])
    expect(invoiceTotals(rows).subtotal).toBe(10000)
  })

  it('del utan position: ingen "Pos." i texten', () => {
    const rows = buildContractInvoiceRows('c1', { ...base, parts: [{ ...parts[0], position: null }, parts[1], parts[2]] }, premium)
    expect(rows[2].article_name).toBe('Årspremie Reningsverk, 2026-10-01 t.o.m. 2027-09-30 (GNU 2026/60)')
  })

  it('avtal utan delar: samma rader som förut', () => {
    const rows = buildContractInvoiceRows('c1', base, premium)
    expect(buildContractInvoiceRows('c1', { ...base, parts: [] }, premium)).toEqual(rows)
    expect(rows.map((r) => [r.article_name, r.total_price])).toEqual([
      ['Årspremie Reningsverk, 2026-10-01 t.o.m. 2027-09-30 (GNU 2026/60)', 3333.33],
      ['Skadedjursavtal generell, Pos. 6, andel av årspremien 2026-10-01 t.o.m. 2027-09-30 (GNU 2026/60)', 3333.33],
      ['Skadedjursavtal generell, Pos. 7, andel av årspremien 2026-10-01 t.o.m. 2027-09-30 (GNU 2026/60)', 3333.34],
    ])
  })
})
