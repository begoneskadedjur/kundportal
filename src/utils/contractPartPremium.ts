// src/utils/contractPartPremium.ts
// Premie per avtalsdel (Avtalskarta 2). Rena funktioner utan databas så att
// de går att testa och återanvända i både tjänster och vyer.

import type { ContractPart } from '../types/contractParts'
import { allocateByShares, resolvePremiumShares } from '../shared/premiumShares'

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

// ---------------------------------------------------------------------------
// Ny del och uppdelning (Avtalskarta 2, etapp 3b)
//
// Premien bestäms av premietrappan (§ 7). § 4-raderna bär ANDELAR
// (src/shared/premiumShares.ts): bärande raden är restposten, varje del med
// egen premie bär sin andel på en egen § 4-rad (contract_parts.carrier_item_id).
// En ändring av delarna ger därför två saker: ett nytt trappsteg (gammal premie
// plus förändringen) från nästa period, och nya andelar på delarnas rader.


/** En del i planeringen. carrier_item_id 'ny' = raden skapas vid sparandet. */
export interface PlanPart extends PremiumPart {
  label: string
  carrier_item_id: string | null
  /** Aktiva enheter i delen */
  units: number
}

/** En § 4-rad i planeringen */
export interface PlanPremiumRow {
  id: string
  name: string
  is_premium_carrier: boolean | null
  premium_share: number | null
}

export interface PlannedRow {
  id: string
  label: string
  amount: number
}

export interface PartChangePlan {
  premiumBefore: number
  premiumAfter: number
  delta: number
  /** Ny andel per § 4-rad som inte är bärande raden (bara rader som ska ha andel) */
  shares: Map<string, number>
  /** Rader vars andel ändras: id, före, efter */
  changedShares: Array<{ id: string; from: number; to: number }>
  /** Delarnas premie före och efter */
  partPremiums: Array<{ id: string; label: string; before: number; after: number }>
  /** Raderna på nästa årsfaktura, i delarnas ordning */
  rows: PlannedRow[]
  /** Andelarna räcker inte (delarna är dyrare än premien) */
  overAllocated: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Räknar fram premie, andelar och nästa årsfakturas rader när delarna ändras.
 *
 * premiumBefore = trappans premie den dag ändringen gäller från. Förändringen
 * är summan av delarnas premie efter minus före. Delar som bär bärande raden
 * (del 1 efter uppdelning) är restposten och får ingen egen andel. Övriga
 * § 4-rader med uttalad andel behåller sitt belopp (andelen skalas om).
 */
export function planPartChange(args: {
  premiumBefore: number
  rows: PlanPremiumRow[]
  partsBefore: PlanPart[]
  partsAfter: PlanPart[]
}): PartChangePlan {
  const premiumBefore = Math.max(0, Number(args.premiumBefore) || 0)
  const before = new Map(args.partsBefore.map((p) => [p.id, premiumFor(p, p.units)]))
  const after = new Map(args.partsAfter.map((p) => [p.id, premiumFor(p, p.units)]))
  const sumBefore = [...before.values()].reduce((s, n) => s + n, 0)
  const sumAfter = [...after.values()].reduce((s, n) => s + n, 0)
  const delta = round2(sumAfter - sumBefore)
  const premiumAfter = Math.max(0, round2(premiumBefore + delta))

  const carrier = args.rows.find((r) => r.is_premium_carrier) ?? null
  const partByRow = new Map<string, PlanPart>()
  for (const p of args.partsAfter) if (p.carrier_item_id) partByRow.set(p.carrier_item_id, p)

  const shares = new Map<string, number>()
  const changedShares: PartChangePlan['changedShares'] = []
  const scale = premiumAfter > 0 ? premiumBefore / premiumAfter : 0
  const allRows: PlanPremiumRow[] = [...args.rows]
  for (const p of args.partsAfter) {
    if (p.carrier_item_id && !allRows.some((r) => r.id === p.carrier_item_id)) {
      allRows.push({ id: p.carrier_item_id, name: p.label, is_premium_carrier: false, premium_share: null })
    }
  }
  for (const r of allRows) {
    if (carrier && r.id === carrier.id) continue
    const part = partByRow.get(r.id)
    const from = Math.max(0, Number(r.premium_share ?? 0))
    let to: number
    if (part) to = premiumAfter > 0 ? (after.get(part.id) ?? 0) / premiumAfter : 0
    else to = from * scale
    to = Math.round(to * 1e12) / 1e12
    shares.set(r.id, to)
    if (Math.abs(to - from) > 1e-9) changedShares.push({ id: r.id, from, to })
  }

  const resolved = resolvePremiumShares(
    allRows.map((r) => ({
      id: r.id,
      is_premium_carrier: carrier ? r.id === carrier.id : false,
      premium_share: carrier && r.id === carrier.id ? null : shares.get(r.id) ?? 0,
    }))
  )
  // Samma ordning som radbyggaren: delarnas rader i delarnas ordning, övriga efter
  const partOrder = args.partsAfter.filter((p) => p.carrier_item_id).map((p) => p.carrier_item_id as string)
  const order = [...partOrder, ...allRows.map((r) => r.id).filter((id) => !partOrder.includes(id))]
  const allocOrder = [...order.filter((id) => id !== resolved.carrierId), ...order.filter((id) => id === resolved.carrierId)]
  const amounts = allocateByShares(premiumAfter, allocOrder, resolved.shares)
  const rows: PlannedRow[] = order
    .map((id) => {
      const part = partByRow.get(id)
      const row = allRows.find((r) => r.id === id)!
      return { id, label: part ? `Årspremie ${part.label}` : row.is_premium_carrier ? 'Årspremie' : row.name, amount: amounts.get(id) ?? 0 }
    })
    .filter((r) => r.amount > 0)

  return {
    premiumBefore,
    premiumAfter,
    delta,
    shares,
    changedShares,
    partPremiums: args.partsAfter.map((p) => ({ id: p.id, label: p.label, before: before.get(p.id) ?? 0, after: after.get(p.id) ?? 0 })),
    rows,
    overAllocated: resolved.overAllocated,
  }
}
