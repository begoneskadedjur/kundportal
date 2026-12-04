// src/services/contractPartsService.ts
// Avtalsdelar (Avtalskarta 2): läs, skapa, ändra, ta bort och placera enheter
// i delar. Varje enhet ligger i exakt en del eller på avrop inom ett avtal:
// part_id null + service_mode 'on_demand' = avrop.
//
// Effektiva värden (referens, kontakt, takt, prislista, avtalat antal) läses
// via RPC contract_unit_effective eftersom tekniker saknar läsrätt på contracts.

import { supabase } from '../lib/supabase'
import type {
  ContractPart,
  ContractPartInsert,
  ContractPartUpdate,
  EffectiveUnitValues,
} from '../types/contractParts'
import { premiumFor, sumPremium } from '../utils/contractPartPremium'

const PART_COLUMNS =
  'id, contract_id, position, name, pricing_model, unit_price, visit_frequency, visits_per_year, price_list_id, invoice_reference, contact_person, contact_email, contact_phone, agreed_station_counts, carrier_item_id, sort_order, active_from, active_to, created_at, updated_at'

export class ContractPartsService {
  /** Avtalets delar i visningsordning. */
  static async list(contractId: string): Promise<ContractPart[]> {
    const { data, error } = await supabase
      .from('contract_parts')
      .select(PART_COLUMNS)
      .eq('contract_id', contractId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
    if (error) throw new Error(`Kunde inte hämta avtalets delar: ${error.message}`)
    return (data ?? []) as unknown as ContractPart[]
  }

  static async get(partId: string): Promise<ContractPart | null> {
    const { data, error } = await supabase
      .from('contract_parts')
      .select(PART_COLUMNS)
      .eq('id', partId)
      .maybeSingle()
    if (error) throw new Error(`Kunde inte hämta delen: ${error.message}`)
    return (data as unknown as ContractPart | null) ?? null
  }

  static async create(input: ContractPartInsert): Promise<ContractPart> {
    const { data, error } = await supabase
      .from('contract_parts')
      .insert(input as never)
      .select(PART_COLUMNS)
      .single()
    if (error) throw new Error(`Kunde inte skapa delen: ${error.message}`)
    return data as unknown as ContractPart
  }

  static async update(partId: string, patch: ContractPartUpdate): Promise<ContractPart> {
    const { data, error } = await supabase
      .from('contract_parts')
      .update(patch as never)
      .eq('id', partId)
      .select(PART_COLUMNS)
      .single()
    if (error) throw new Error(`Kunde inte spara delen: ${error.message}`)
    return data as unknown as ContractPart
  }

  /**
   * Tar bort delen. Enheterna i delen får part_id null (on delete set null)
   * och ärendena tappar sin del. Bekräftelse sker i gränssnittet.
   */
  static async remove(partId: string): Promise<void> {
    const { error } = await supabase.from('contract_parts').delete().eq('id', partId)
    if (error) throw new Error(`Kunde inte ta bort delen: ${error.message}`)
  }

  /**
   * Placerar enheter (contract_sites-rader) i en del. partId null = avrop
   * (service_mode 'on_demand'), annars 'inspection'.
   */
  static async assignSites(partId: string | null, contractSiteIds: string[]): Promise<void> {
    if (contractSiteIds.length === 0) return
    const { error } = await supabase
      .from('contract_sites')
      .update({ part_id: partId, service_mode: partId ? 'inspection' : 'on_demand' } as never)
      .in('id', contractSiteIds)
    if (error) throw new Error(`Kunde inte flytta enheterna: ${error.message}`)
  }

  /** Delens årspremie (fixed, per_unit eller none). */
  static premiumFor(part: Pick<ContractPart, 'id' | 'pricing_model' | 'unit_price'>, activeSiteCount: number): number {
    return premiumFor(part, activeSiteCount)
  }

  /** Avtalets premie = summan av delarna. counts = aktiva enheter per del-id. */
  static sumPremium(
    parts: Pick<ContractPart, 'id' | 'pricing_model' | 'unit_price'>[],
    counts: Record<string, number> | Map<string, number>
  ): number {
    return sumPremium(parts, counts)
  }

  /** Delen enheten ligger i, null = avrop eller ingen del. */
  static async partIdForUnit(unitId: string, contractId?: string | null): Promise<string | null> {
    const { data, error } = await supabase.rpc('contract_part_for_unit', {
      p_unit_id: unitId,
      p_contract_id: contractId ?? null,
    })
    if (error) {
      console.warn('[ContractPartsService] contract_part_for_unit misslyckades:', error.message)
      return null
    }
    return (data as string | null) ?? null
  }

  /** Delen enheten ligger i, hel rad. Null = avrop eller ingen del. */
  static async partForUnit(unitId: string, contractId?: string | null): Promise<ContractPart | null> {
    const partId = await this.partIdForUnit(unitId, contractId)
    if (!partId) return null
    try {
      return await this.get(partId)
    } catch (err) {
      console.warn('[ContractPartsService] kunde inte läsa delen:', err)
      return null
    }
  }

  /** Effektiva värden och källa per fält för en enhet. */
  static async effectiveForUnit(unitId: string, contractId?: string | null): Promise<EffectiveUnitValues | null> {
    const { data, error } = await supabase.rpc('contract_unit_effective', {
      p_unit_id: unitId,
      p_contract_id: contractId ?? null,
    })
    if (error) throw new Error(`Kunde inte hämta enhetens värden: ${error.message}`)
    return (data as EffectiveUnitValues | null) ?? null
  }
}
