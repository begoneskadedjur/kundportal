// src/components/admin/customers/record/kundkort2/agreement.ts
// Rena hjälpare för kundkortets avtalsöversikt: format (ÅÅÅÅ-MM-DD, "12 345 kr",
// takt) och sammanställningar ur avtalets rader (§ 4 Ingår i premien och
// tilläggen utöver avtalet).

import type { ContractLine } from './useKundkortData'

/** "12 345 kr" */
export function kr(n: number | null | undefined): string {
  return `${Math.round(Number(n ?? 0)).toLocaleString('sv-SE')} kr`
}

/** ÅÅÅÅ-MM-DD i svensk lokal tid. Datumsträngar utan klockslag lämnas orörda. */
export function isoDate(value: string | null | undefined): string {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value.slice(0, 10)
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

const PER_YEAR: Record<string, number> = { monthly: 12, quarterly: 4, semi_annual: 2, annual: 1 }

/** Takt som "4/år". Saknas allt blir det "ej satt". */
export function taktText(frequency: string | null | undefined, visitsPerYear: number | null | undefined, onDemand = false): string {
  if (onDemand) return 'vid behov'
  const n = visitsPerYear ?? (frequency ? PER_YEAR[frequency] : undefined)
  if (n) return `${n}/år`
  return 'ej satt'
}

/** "Pos. 9 Reningsverk", eller bara namnet utan position */
export function partLabel(p: { position: string | null; name: string }): string {
  return p.position ? `Pos. ${p.position} ${p.name}` : p.name
}

export function antal(n: number, en: string, flera: string): string {
  return `${n.toLocaleString('sv-SE')} ${n === 1 ? en : flera}`
}

const ADDON_MODELS = new Set(['per_year', 'per_month', 'per_round'])

function isAddonLine(l: ContractLine): boolean {
  return !!l.is_addon_station_line || (!!l.station_type_id && ADDON_MODELS.has(l.billing_model ?? ''))
}

/** § 4 Ingår i premien: tjänsterna med billing_model premium, utan tilläggsrader och delarnas premierader. */
export function includedServices(lines: ContractLine[], partCarrierIds: Set<string> | null = null): string[] {
  const names = new Set<string>()
  for (const l of lines) {
    if (partCarrierIds?.has(l.id) && !l.is_premium_carrier) continue
    if (l.item_type !== 'service') continue
    if ((l.billing_model ?? 'premium') !== 'premium') continue
    if (l.is_addon_station_line || l.is_addon_labour_line || l.station_type_id) continue
    const name = (l.service_name ?? l.article_name ?? '').trim()
    if (name) names.add(name)
  }
  return [...names]
}

export interface AddonSummary {
  stations: number
  /** Kronor per år för per år- och per månad-rader. Per kontrollrunda räknas inte in. */
  perYear: number
  perRoundStations: number
}

/**
 * Tillägg utöver avtalet ur avtalets rader: antal tilläggsstationer och vad de
 * ger per år. unitIds begränsar till enheter i urvalet (null = alla).
 */
export function addonSummary(lines: ContractLine[], unitIds: Set<string> | null = null): AddonSummary {
  const out: AddonSummary = { stations: 0, perYear: 0, perRoundStations: 0 }
  for (const l of lines) {
    if (l.item_type !== 'service' || !isAddonLine(l)) continue
    if (l.is_addon_labour_line) continue
    if (unitIds && (!l.site_customer_id || !unitIds.has(l.site_customer_id))) continue
    const qty = Number(l.quantity ?? 0)
    const total = Number(l.total_price ?? 0)
    switch (l.billing_model) {
      case 'per_year':
        out.stations += qty
        out.perYear += total
        break
      case 'per_month':
        out.stations += qty
        out.perYear += total * 12
        break
      case 'per_round':
        out.perRoundStations += qty
        break
      default:
        break
    }
  }
  return out
}
