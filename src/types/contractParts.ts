// src/types/contractParts.ts
// Avtalsdelar (Avtalskarta 2). En del är en prispost i avtalet: position,
// namn, prismodell, pris, takt, valfri prislista, referens och kontakt.
// Enheter utan del (contract_sites.part_id null) ligger på avrop.

/** fixed = fast pris per år, per_unit = pris per enhet och år, none = ingen egen premie. */
export type PricingModel = 'fixed' | 'per_unit' | 'none'

/** Avtalat antal stationer per stationstyp, t.ex. { betongstation: 3 }. */
export type AgreedStationCounts = Record<string, number>

export interface ContractPart {
  id: string
  contract_id: string
  position: string | null
  name: string
  pricing_model: PricingModel
  unit_price: number | null
  visit_frequency: string | null
  visits_per_year: number | null
  price_list_id: string | null
  invoice_reference: string | null
  contact_person: string | null
  contact_email: string | null
  contact_phone: string | null
  agreed_station_counts: AgreedStationCounts | null
  /** § 4-raden som bär delens andel av premien. */
  carrier_item_id: string | null
  sort_order: number | null
  active_from: string | null
  active_to: string | null
  created_at: string | null
  updated_at: string | null
}

export type ContractPartInsert = Pick<ContractPart, 'contract_id' | 'name'> &
  Partial<Omit<ContractPart, 'id' | 'contract_id' | 'name' | 'created_at' | 'updated_at'>>

export type ContractPartUpdate = Partial<Omit<ContractPart, 'id' | 'contract_id' | 'created_at' | 'updated_at'>>

/** Var ett effektivt värde kommer ifrån. */
export type EffectiveSource = 'enhet' | 'del' | 'avtal' | 'kund'

export interface EffectiveField<T> {
  value: T | null
  source: EffectiveSource | null
}

/** Svaret från RPC contract_unit_effective. */
export interface EffectiveUnitValues {
  unit_id: string
  contract_id: string | null
  part_id: string | null
  part_name: string | null
  part_position: string | null
  contract_site_id: string | null
  billing_reference: EffectiveField<string>
  contact_person: EffectiveField<string>
  contact_email: EffectiveField<string>
  contact_phone: EffectiveField<string>
  visit_frequency: EffectiveField<string> & { visits_per_year: number | null }
  price_list_id: EffectiveField<string>
  agreed_station_counts: EffectiveField<AgreedStationCounts>
}
