import { describe, it, expect } from 'vitest'
import { premiumFor, sumPremium } from './contractPartPremium'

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
