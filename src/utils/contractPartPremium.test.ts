import { describe, it, expect } from 'vitest'
import { planPartChange, premiumFor, sumPremium } from './contractPartPremium'

describe('premiumFor', () => {
  it('fast pris ger priset oavsett antal enheter', () => {
    expect(premiumFor({ id: 'a', pricing_model: 'fixed', unit_price: 12000 }, 0)).toBe(12000)
    expect(premiumFor({ id: 'a', pricing_model: 'fixed', unit_price: 12000 }, 7)).toBe(12000)
  })

  it('pris per enhet multipliceras med antalet aktiva enheter', () => {
    expect(premiumFor({ id: 'b', pricing_model: 'per_unit', unit_price: 1500 }, 4)).toBe(6000)
    expect(premiumFor({ id: 'b', pricing_model: 'per_unit', unit_price: 1500 }, 0)).toBe(0)
    expect(premiumFor({ id: 'b', pricing_model: 'per_unit', unit_price: 1500 }, -2)).toBe(0)
  })

  it('ingen egen premie ger noll', () => {
    expect(premiumFor({ id: 'c', pricing_model: 'none', unit_price: 9999 }, 3)).toBe(0)
  })

  it('saknat pris räknas som noll', () => {
    expect(premiumFor({ id: 'd', pricing_model: 'fixed', unit_price: null }, 1)).toBe(0)
    expect(premiumFor({ id: 'd', pricing_model: 'per_unit', unit_price: null }, 5)).toBe(0)
  })
})

describe('sumPremium', () => {
  const parts = [
    { id: 'p1', pricing_model: 'fixed' as const, unit_price: 10000 },
    { id: 'p2', pricing_model: 'per_unit' as const, unit_price: 2000 },
    { id: 'p3', pricing_model: 'none' as const, unit_price: null },
  ]

  it('summerar delarna med antal per del', () => {
    expect(sumPremium(parts, { p1: 2, p2: 3, p3: 5 })).toBe(16000)
  })

  it('tar Map och saknade delar räknas med noll enheter', () => {
    expect(sumPremium(parts, new Map([['p2', 1]]))).toBe(12000)
    expect(sumPremium(parts, {})).toBe(10000)
  })

  it('tom lista ger noll', () => {
    expect(sumPremium([], {})).toBe(0)
  })
})

describe('planPartChange', () => {
  const rows = [
    { id: 'bar', name: 'Skadedjursavtal', is_premium_carrier: true, premium_share: null },
    { id: 'kontroll', name: 'Kontroller', is_premium_carrier: false, premium_share: 0 },
  ]
  const del1 = { id: 'd1', label: 'Pos. 1 Avfall', pricing_model: 'fixed' as const, unit_price: 20000, carrier_item_id: 'bar', units: 3 }

  it('uppdelning ändrar inte premien', () => {
    const plan = planPartChange({ premiumBefore: 20000, rows, partsBefore: [del1], partsAfter: [del1] })
    expect(plan.delta).toBe(0)
    expect(plan.premiumAfter).toBe(20000)
    expect(plan.changedShares).toEqual([])
    expect(plan.rows).toEqual([{ id: 'bar', label: 'Årspremie Pos. 1 Avfall', amount: 20000 }])
  })

  it('ny del per enhet höjer premien och får sin andel', () => {
    const ny = { id: 'ny', label: 'Pos. 2 Tryckstegringar', pricing_model: 'per_unit' as const, unit_price: 1446, carrier_item_id: 'ny-rad', units: 20 }
    const plan = planPartChange({ premiumBefore: 20000, rows, partsBefore: [del1], partsAfter: [del1, ny] })
    expect(plan.delta).toBe(28920)
    expect(plan.premiumAfter).toBe(48920)
    expect(plan.shares.get('ny-rad')).toBeCloseTo(28920 / 48920, 6)
    expect(plan.rows.map((r) => r.amount)).toEqual([20000, 28920])
    expect(plan.rows.reduce((s, r) => s + r.amount, 0)).toBe(48920)
  })

  it('flytt från en del per enhet sänker den delen', () => {
    const a = { id: 'a', label: 'A', pricing_model: 'per_unit' as const, unit_price: 1000, carrier_item_id: 'ra', units: 5 }
    const b = { id: 'b', label: 'B', pricing_model: 'fixed' as const, unit_price: 3000, carrier_item_id: 'ny', units: 2 }
    const plan = planPartChange({
      premiumBefore: 25000,
      rows: [...rows, { id: 'ra', name: 'A', is_premium_carrier: false, premium_share: 0.2 }],
      partsBefore: [del1, a],
      partsAfter: [del1, { ...a, units: 3 }, b],
    })
    expect(plan.delta).toBe(1000)
    expect(plan.premiumAfter).toBe(26000)
    expect(plan.partPremiums.find((p) => p.id === 'a')).toMatchObject({ before: 5000, after: 3000 })
  })

  it('övriga § 4-rader med andel behåller sitt belopp', () => {
    const r = [rows[0], { id: 'x', name: 'Utbildning', is_premium_carrier: false, premium_share: 0.1 }]
    const ny = { id: 'ny', label: 'Ny', pricing_model: 'fixed' as const, unit_price: 10000, carrier_item_id: 'nr', units: 0 }
    const plan = planPartChange({ premiumBefore: 20000, rows: r, partsBefore: [del1], partsAfter: [del1, ny] })
    expect(plan.rows.find((x) => x.id === 'x')?.amount).toBe(2000)
    expect(plan.rows.find((x) => x.id === 'nr')?.amount).toBe(10000)
    expect(plan.rows.find((x) => x.id === 'bar')?.amount).toBe(18000)
  })
})
