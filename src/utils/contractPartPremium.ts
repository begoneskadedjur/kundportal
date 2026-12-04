// src/utils/contractPartPremium.ts
// Premie per avtalsdel (Avtalskarta 2). Rena funktioner utan databas så att
// de går att testa och återanvända i både tjänster och vyer.

import type { ContractPart } from '../types/contractParts'

type PremiumPart = Pick<ContractPart, 'id' | 'pricing_model' | 'unit_price'>

/**
 * Delens årspremie. fixed = unit_price, per_unit = unit_price × antal aktiva
 * enheter i delen, none = 0. Saknat pris räknas som 0.
 */
export function premiumFor(part: PremiumPart, activeSiteCount: number): number {
  const price = Number(part.unit_price ?? 0)
  if (!Number.isFinite(price)) return 0
  switch (part.pricing_model) {
    case 'fixed':
      return price
    case 'per_unit':
      return price * Math.max(0, activeSiteCount || 0)
    default:
      return 0
  }
}

/**
 * Avtalets premie = summan av delarna. counts är antal aktiva enheter per
 * del-id; en del som saknas i counts räknas med 0 enheter.
 */
export function sumPremium(parts: PremiumPart[], counts: Record<string, number> | Map<string, number>): number {
  const get = (id: string) => (counts instanceof Map ? counts.get(id) : counts[id]) ?? 0
  return parts.reduce((sum, p) => sum + premiumFor(p, get(p.id)), 0)
}
