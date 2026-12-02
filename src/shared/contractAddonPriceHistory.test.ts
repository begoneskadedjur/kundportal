import { describe, expect, it } from 'vitest'
import { contractSourcesFromRows, type ContractSourceItemRow } from './contractInvoiceRows'
import { computePlannedEquipmentPeriods, computePlannedMonthlyEquipmentPeriods, linePriceAt, type PlanningContract } from './contractPlanner'
import { virtualUpliftRows, type AddonUpliftRow } from './contractIndexation'

// Tilläggens pris före avtalsdagen: apply_auto_index_step räknar upp raden 40
// till 60 dagar före avtalsdagen, men perioder som börjar före avtalsdagen ska
// fortfarande kosta det gamla priset (price_history ur loggen).

const item = (over: Partial<ContractSourceItemRow>): ContractSourceItemRow => ({
  id: 'i1',
  article_code: 'TS',
  article_name: 'Ljusfälla',
  service_code: 'TS',
  service_name: 'Ljusfälla',
  quantity: 2,
  unit_price: 2072,
  total_price: 4144,
  vat_rate: 25,
  discount_percent: 0,
  billing_model: 'per_year',
  ...over,
})

const uplift = (old: number, eff = '2027-01-01'): AddonUpliftRow => ({ effective_from: eff, target_kind: 'line', target_id: 'i1', old_price: old, new_price: null })

const contract = (over: Partial<PlanningContract>): PlanningContract => ({
  annual_value: 10000,
  contract_start_date: '2026-01-01',
  contract_end_date: '2029-12-31',
  terminated_at: null,
  billing_frequency: 'annual',
  billing_anchor_month: 1,
  billing_active: true,
  notice_period_months: 3,
  ...over,
})

describe('tilläggens pris före avtalsdagen', () => {
  it('månadstillägg, steg 2027-01-01: november och december 2026 gamla priset, januari det nya', () => {
    const sources = contractSourcesFromRows('c1', null, [], [item({ billing_model: 'per_month', unit_price: 103.6, total_price: 207.2 })], [], {
      addonUplifts: [uplift(100)],
    })
    const periods = computePlannedMonthlyEquipmentPeriods(contract({ billing_frequency: 'monthly', billing_anchor_month: null }), {
      equipment: sources.equipment,
      today: '2026-11-05',
    })
    const unit = (start: string) => periods.find((p) => p.periodStart === start)!.equipmentRows[0].unit_price
    expect(unit('2026-11-01')).toBe(100)
    expect(unit('2026-12-01')).toBe(100)
    expect(unit('2027-01-01')).toBe(103.6)
    expect(unit('2027-02-01')).toBe(103.6)
  })

  it('årstillägg med samma avtalsdag: perioden som börjar på avtalsdagen får nya priset', () => {
    const sources = contractSourcesFromRows('c1', null, [], [item({})], [], { addonUplifts: [uplift(2000)] })
    const periods = computePlannedEquipmentPeriods(contract({}), { equipment: sources.equipment, today: '2026-11-25', horizonEnd: '2028-01-01' })
    const unit = (start: string) => periods.find((p) => p.periodStart === start)!.equipmentRows[0].unit_price
    expect(unit('2026-01-01')).toBe(2000)
    expect(unit('2027-01-01')).toBe(2072)
  })

  it('annan ankardag: perioden som börjar före avtalsdagen och slutar efter får gamla priset, nästa period det nya', () => {
    const sources = contractSourcesFromRows('c1', null, [], [item({})], [], { addonUplifts: [uplift(2000)] })
    const periods = computePlannedEquipmentPeriods(contract({ contract_start_date: '2025-10-01', billing_anchor_month: 10 }), {
      equipment: sources.equipment,
      today: '2026-11-25',
      horizonEnd: '2028-01-01',
    })
    const unit = (start: string) => periods.find((p) => p.periodStart === start)!.equipmentRows[0].unit_price
    expect(unit('2026-10-01')).toBe(2000)
    expect(unit('2027-10-01')).toBe(2072)
  })

  it('flera uppräkningar: priset som gällde vid periodstart', () => {
    const line = { unit_price_annual: 2146.59, unit_price_month: 2146.59 / 12, price_history: [
      { before: '2027-01-01', unit_price_annual: 2000, unit_price_month: 2000 / 12 },
      { before: '2028-01-01', unit_price_annual: 2072, unit_price_month: 2072 / 12 },
    ] }
    expect(linePriceAt(line, '2026-06-01').annual).toBe(2000)
    expect(linePriceAt(line, '2027-01-01').annual).toBe(2072)
    expect(linePriceAt(line, '2028-01-01').annual).toBe(2146.59)
  })

  it('utan rader i loggen: ingen historik, samma pris som i dag', () => {
    const sources = contractSourcesFromRows('c1', null, [], [item({})], [])
    expect(sources.equipment[0].price_history).toBeUndefined()
    const withEmpty = contractSourcesFromRows('c1', null, [], [item({})], [], { addonUplifts: [] })
    expect(withEmpty.equipment).toEqual(sources.equipment)
  })

  it('steget i minnet (förhandsvisning, torrkörning) ger samma historik som loggen', () => {
    const rows = virtualUpliftRows([item({ unit_price: 2000, total_price: 4000 })], 3.6, '2027-01-01')
    expect(rows).toEqual([{ effective_from: '2027-01-01', target_kind: 'line', target_id: 'i1', old_price: 2000, new_price: 2072 }])
  })
})
