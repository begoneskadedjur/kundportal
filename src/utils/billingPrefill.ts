// src/utils/billingPrefill.ts
// Delade mappare som omvandlar case_billing_items till wizardens prefill-format.

import type { CaseBillingItemWithRelations } from '../types/caseBilling'
import type { SelectedArticleItem } from '../types/products'

export interface PrefillService {
  id: string
  /** Tjänsten i katalogen: följer med till avtalets rader så avtalstypen kan härledas */
  service_id?: string | null
  service_name: string | null
  service_code: string | null
  unit_price: number
  quantity: number
  /** Enhet ur kundens prislista: timme eller null (= styck) */
  unit?: 'st' | 'timme' | null
  total_price: number
  vat_rate?: number
  rot_rut_type?: 'ROT' | 'RUT' | null
  fastighetsbeteckning?: string | null
  /** Rabatt i procent på listpriset (unit_price); total_price är priset efter rabatt */
  discount_percent?: number | null
  discount_motivation?: string | null
  /** ROT/RUT-arbetsrad: tjänsteraden den hör till. Följer med till offertens rader (3.106.0) */
  labor_for_item_id?: string | null
  /** När raden skapades: avgör i ROT/RUT-mallen om den är rubriken Avser (avserIds, 3.131.0) */
  created_at?: string | null
  service?: {
    rot_rate_percent?: number | null
    rut_rate_percent?: number | null
    rot_eligible?: boolean
    rut_eligible?: boolean
  } | null
}

export function mapBillingItemsToPrefillServices(
  items: CaseBillingItemWithRelations[]
): PrefillService[] {
  return items
    .filter(item => item.item_type === 'service')
    .map(item => ({
      id: item.id,
      service_id: item.service_id ?? null,
      service_name: item.service_name,
      service_code: item.service_code,
      unit_price: item.unit_price,
      quantity: item.quantity,
      unit: item.unit === 'timme' ? ('timme' as const) : null,
      total_price: item.total_price,
      vat_rate: item.vat_rate,
      rot_rut_type: item.rot_rut_type,
      fastighetsbeteckning: item.fastighetsbeteckning ?? null,
      discount_percent: Number(item.discount_percent || 0),
      discount_motivation: item.discount_motivation ?? null,
      labor_for_item_id: item.labor_for_item_id ?? null,
      created_at: item.created_at ?? null,
      service: item.service
        ? {
            rot_rate_percent: item.service.rot_rate_percent ?? null,
            rut_rate_percent: item.service.rut_rate_percent ?? null,
            rot_eligible: item.service.rot_eligible ?? false,
            rut_eligible: item.service.rut_eligible ?? false,
          }
        : null,
    }))
}

export function mapBillingItemsToSelectedArticles(
  items: CaseBillingItemWithRelations[]
): SelectedArticleItem[] {
  return items
    .filter(item => item.article)
    .map(item => ({
      article: item.article!,
      priceListItem: null,
      effectivePrice: item.unit_price,
      quantity: item.quantity,
      notes: item.notes || undefined,
      caseBillingItemId: item.id,
      mapped_service_id: item.mapped_service_id ?? null,
    }))
}
