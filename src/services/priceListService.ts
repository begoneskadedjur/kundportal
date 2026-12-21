// src/services/priceListService.ts
// Service för hantering av prislistor
//
// Prislistor prissätter TJÄNSTER som kunden köper utöver sitt avtal.
// Artikel-rader i price_list_items finns kvar som historik men skrivs inte längre.
// När kunden saknar fast pris för en tjänst används prisguiden (PriceCalculatorPanel)
// som fallback (markup på interna artiklar).

import { supabase } from '../lib/supabase'
import { isLiveContract, todayKey } from '../utils/contractLifecycle'
import { ContractPartsService } from './contractPartsService'
import {
  PriceList,
  CreatePriceListInput,
  UpdatePriceListInput,
  PriceListItem,
  PriceListItemWithService,
  PriceListItemWithArticle,
  UpsertPriceListServiceInput,
  UpsertPriceListItemInput,
  QuantityTier
} from '../types/articles'
import { createTtlCache } from '../utils/ttlCache'
import { effectiveServiceUnit, type ServiceUnit } from '../shared/serviceUnit'

/** Fast tjänstepris med effektiv enhet (prislistans 'timme', annars 'st'). */
export interface ServicePriceEntry {
  price: number
  unit: ServiceUnit
}

/** Bara priserna ur en map med pris + enhet (bakåtkompatibel form). */
export function pricesOnly(entries: Record<string, ServicePriceEntry>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, e] of Object.entries(entries)) out[id] = e.price
  return out
}

/** Delens prislista per kund och avtal, fem minuter. */
const partPriceListCache = createTtlCache<string | null>(5 * 60 * 1000)

export class PriceListService {
  static async getAllPriceLists(): Promise<PriceList[]> {
    const { data, error } = await supabase
      .from('price_lists')
      .select('*')
      .order('is_default', { ascending: false })
      .order('name', { ascending: true })

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data || []
  }

  static async getActivePriceLists(): Promise<PriceList[]> {
    const { data, error } = await supabase
      .from('price_lists')
      .select('*')
      .eq('is_active', true)
      .order('is_default', { ascending: false })
      .order('name', { ascending: true })

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data || []
  }

  static async getDefaultPriceList(): Promise<PriceList | null> {
    const { data, error } = await supabase
      .from('price_lists')
      .select('*')
      .eq('is_default', true)
      .maybeSingle()

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data
  }

  static async getPriceListById(id: string): Promise<PriceList | null> {
    const { data, error } = await supabase
      .from('price_lists')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data
  }

  static async createPriceList(input: CreatePriceListInput): Promise<PriceList> {
    if (!input.name?.trim()) throw new Error('Namn är obligatoriskt')

    if (input.is_default) {
      await supabase
        .from('price_lists')
        .update({ is_default: false })
        .eq('is_default', true)
    }

    const { data, error } = await supabase
      .from('price_lists')
      .insert({
        name: input.name.trim(),
        description: input.description || null,
        is_default: input.is_default ?? false,
        is_active: input.is_active ?? true,
        valid_from: input.valid_from || null,
        valid_to: input.valid_to || null
      })
      .select()
      .single()

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data
  }

  static async updatePriceList(id: string, input: UpdatePriceListInput): Promise<PriceList> {
    if (input.is_default === true) {
      await supabase
        .from('price_lists')
        .update({ is_default: false })
        .neq('id', id)
        .eq('is_default', true)
    }

    const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (input.name !== undefined) updateData.name = input.name.trim()
    if (input.description !== undefined) updateData.description = input.description
    if (input.is_default !== undefined) updateData.is_default = input.is_default
    if (input.is_active !== undefined) updateData.is_active = input.is_active
    if (input.valid_from !== undefined) updateData.valid_from = input.valid_from
    if (input.valid_to !== undefined) updateData.valid_to = input.valid_to

    const { data, error } = await supabase
      .from('price_lists')
      .update(updateData)
      .eq('id', id)
      .select()
      .single()

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data
  }

  static async deletePriceList(id: string): Promise<void> {
    const priceList = await this.getPriceListById(id)
    if (priceList?.is_default) throw new Error('Kan inte ta bort standardprislistan')

    // Räkna kopplade kunder + avtal för tydligt felmeddelande
    const [{ count: customerCount }, { count: contractCount }] = await Promise.all([
      supabase
        .from('customers')
        .select('id', { count: 'exact', head: true })
        .eq('price_list_id', id),
      supabase
        .from('contracts')
        .select('id', { count: 'exact', head: true })
        .eq('price_list_id', id)
    ])

    if ((customerCount ?? 0) > 0 || (contractCount ?? 0) > 0) {
      const parts = []
      if ((customerCount ?? 0) > 0) parts.push(`${customerCount} kund(er)`)
      if ((contractCount ?? 0) > 0) parts.push(`${contractCount} avtal`)
      throw new Error(`Prislistan används av ${parts.join(' och ')}. Koppla bort dessa först.`)
    }

    const { error } = await supabase.from('price_list_items').delete().eq('price_list_id', id)
    if (error) throw new Error(`Databasfel vid rensning av poster: ${error.message}`)

    const { error: deleteError } = await supabase.from('price_lists').delete().eq('id', id)
    if (deleteError) throw new Error(`Databasfel: ${deleteError.message}`)
  }

  // ============================================================
  // TJÄNSTE-rader (nytt flöde)
  // ============================================================

  /** Hämta tjänstepriser i en prislista */
  static async getPriceListServiceItems(priceListId: string): Promise<PriceListItemWithService[]> {
    const { data, error } = await supabase
      .from('price_list_items')
      .select(`
        *,
        service:services(id, code, name, base_price, group_id, is_active)
      `)
      .eq('price_list_id', priceListId)
      .not('service_id', 'is', null)

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return (data || []) as PriceListItemWithService[]
  }

  /** Skapa/uppdatera en tjänsterad i prislistan */
  static async upsertPriceListServiceItem(input: UpsertPriceListServiceInput): Promise<PriceListItem> {
    const { data: existing } = await supabase
      .from('price_list_items')
      .select('id')
      .eq('price_list_id', input.price_list_id)
      .eq('service_id', input.service_id)
      .maybeSingle()

    if (existing?.id) {
      const { data, error } = await supabase
        .from('price_list_items')
        .update({
          custom_price: input.custom_price,
          ...(input.unit !== undefined ? { unit: input.unit === 'timme' ? 'timme' : null } : {}),
          updated_at: new Date().toISOString()
        })
        .eq('id', existing.id)
        .select()
        .single()

      if (error) throw new Error(`Databasfel: ${error.message}`)
      return data
    }

    const { data, error } = await supabase
      .from('price_list_items')
      .insert({
        price_list_id: input.price_list_id,
        service_id: input.service_id,
        article_id: null,
        custom_price: input.custom_price,
        unit: input.unit === 'timme' ? 'timme' : null
      })
      .select()
      .single()

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data
  }

  /** Bulk-upsert tjänsterader (ett DB-anrop) */
  static async bulkUpsertServiceItems(items: UpsertPriceListServiceInput[]): Promise<void> {
    if (items.length === 0) return

    // Hämta befintliga för att skilja insert från update
    const priceListIds = [...new Set(items.map(i => i.price_list_id))]
    const { data: existing } = await supabase
      .from('price_list_items')
      .select('id, price_list_id, service_id')
      .in('price_list_id', priceListIds)
      .not('service_id', 'is', null)

    const existingMap = new Map<string, string>()
    for (const row of existing || []) {
      if (row.service_id) existingMap.set(`${row.price_list_id}:${row.service_id}`, row.id)
    }

    const now = new Date().toISOString()
    const updates: { id: string; custom_price: number; unit?: 'timme' | null }[] = []
    const inserts: {
      price_list_id: string
      service_id: string
      article_id: null
      custom_price: number
      unit: 'timme' | null
    }[] = []

    for (const item of items) {
      const key = `${item.price_list_id}:${item.service_id}`
      const existingId = existingMap.get(key)
      if (existingId) {
        updates.push({
          id: existingId,
          custom_price: item.custom_price,
          ...(item.unit !== undefined ? { unit: item.unit === 'timme' ? ('timme' as const) : null } : {}),
        })
      } else {
        inserts.push({
          price_list_id: item.price_list_id,
          service_id: item.service_id,
          article_id: null,
          custom_price: item.custom_price,
          unit: item.unit === 'timme' ? 'timme' : null
        })
      }
    }

    if (inserts.length > 0) {
      const { error } = await supabase.from('price_list_items').insert(inserts)
      if (error) throw new Error(`Databasfel (insert): ${error.message}`)
    }

    for (const upd of updates) {
      const { error } = await supabase
        .from('price_list_items')
        .update({
          custom_price: upd.custom_price,
          ...(upd.unit !== undefined ? { unit: upd.unit } : {}),
          updated_at: now
        })
        .eq('id', upd.id)
      if (error) throw new Error(`Databasfel (update): ${error.message}`)
    }
  }

  /** Ta bort en tjänsterad från prislistan */
  static async removePriceListServiceItem(priceListId: string, serviceId: string): Promise<void> {
    const { error } = await supabase
      .from('price_list_items')
      .delete()
      .eq('price_list_id', priceListId)
      .eq('service_id', serviceId)

    if (error) throw new Error(`Databasfel: ${error.message}`)
  }

  /**
   * Hämta effektivt pris för en TJÄNST för en given kund.
   * Returnerar null om inget fast pris finns → anropare använder prisguide som fallback.
   */
  static async getEffectiveServicePrice(
    serviceId: string,
    customerId?: string | null
  ): Promise<{ price: number; unit: ServiceUnit; source: 'contract_list' | 'part_list' | 'customer_list' | 'default' } | null> {
    // Enheten följer raden som ger priset: 'timme' när den satts där, annars 'st'.
    // 0. Avtalets prislista (avtal som bor på/täcker kundraden)
    if (customerId) {
      const contractListId = await this.resolveContractPriceListId(customerId)
      if (contractListId) {
        const { data: priceItem } = await supabase
          .from('price_list_items')
          .select('custom_price, unit')
          .eq('price_list_id', contractListId)
          .eq('service_id', serviceId)
          .maybeSingle()

        if (priceItem) return { price: priceItem.custom_price, unit: effectiveServiceUnit(priceItem.unit), source: 'contract_list' }
      }
    }

    // 0b. Avtalsdelens prislista (Avtalskarta 2), samma plats som i SQL-uppslaget
    // addon_service_price: efter avtalets lista, före kundens. Bara när enheten
    // ligger i en del som har en egen prislista.
    if (customerId) {
      const partListId = await this.resolvePartPriceListId(customerId)
      if (partListId) {
        const { data: priceItem } = await supabase
          .from('price_list_items')
          .select('custom_price, unit')
          .eq('price_list_id', partListId)
          .eq('service_id', serviceId)
          .maybeSingle()

        if (priceItem) return { price: priceItem.custom_price, unit: effectiveServiceUnit(priceItem.unit), source: 'part_list' }
      }
    }

    // 1. Kundens prislista
    if (customerId) {
      const { data: customer } = await supabase
        .from('customers')
        .select('price_list_id')
        .eq('id', customerId)
        .maybeSingle()

      if (customer?.price_list_id) {
        const { data: priceItem } = await supabase
          .from('price_list_items')
          .select('custom_price, unit')
          .eq('price_list_id', customer.price_list_id)
          .eq('service_id', serviceId)
          .maybeSingle()

        if (priceItem) return { price: priceItem.custom_price, unit: effectiveServiceUnit(priceItem.unit), source: 'customer_list' }
      }
    }

    // 2. Automatiska prislistan (förvalslistan)
    const defaultList = await this.getDefaultPriceList()
    if (defaultList) {
      const { data: priceItem } = await supabase
        .from('price_list_items')
        .select('custom_price, unit')
        .eq('price_list_id', defaultList.id)
        .eq('service_id', serviceId)
        .maybeSingle()

      if (priceItem) return { price: priceItem.custom_price, unit: effectiveServiceUnit(priceItem.unit), source: 'default' }
    }

    return null
  }

  /**
   * Prislistan på avtalsdelen som enheten ligger i. Null när enheten inte
   * ligger i någon del (avrop, inget avtal) eller delen saknar prislista.
   */
  static async resolvePartPriceListId(customerId: string, contractId?: string | null): Promise<string | null> {
    // Cache per kund och avtal för sessionen (några minuter): utan den gjorde
    // varje prisrad i en lista ett eget RPC-anrop för att hitta enhetens del.
    return partPriceListCache.get(`${customerId}|${contractId ?? ''}`, async () => {
      try {
        const partId = await ContractPartsService.partIdForUnit(customerId, contractId)
        if (!partId) return null
        const { data } = await supabase
          .from('contract_parts')
          .select('price_list_id')
          .eq('id', partId)
          .maybeSingle()
        return (data as { price_list_id?: string | null } | null)?.price_list_id ?? null
      } catch (err) {
        console.warn('[PriceListService] kunde inte läsa delens prislista:', err)
        return null
      }
    })
  }

  /** Töm cachen för delarnas prislistor (efter att en del eller enhet ändrats). */
  static clearPartPriceListCache(): void {
    partPriceListCache.clear()
  }

  /**
   * Avtalets prislista för en kundrad. Prioritet:
   *   1. Avtal som BOR på raden
   *   2. Avtal som TÄCKER raden via contract_sites (aktiv täckning idag)
   *   3. Avtal på huvudkontoret med covers_all_sites (täcker alla enheter)
   * Nyaste avtalet med prislista vinner inom varje steg. Null = inget avtal styr.
   */
  static async resolveContractPriceListId(
    customerId: string,
    contractId?: string | null
  ): Promise<string | null> {
    // Primär väg: SECURITY DEFINER-RPC som levererar avtalskandidaterna förbi
    // RLS — tekniker/kund saknar läsrätt på contracts och fick annars tyst 0
    // kandidater (avtalsprislistan hoppades → fel pris i tekniker-flöden).
    // Urvalslogiken (isLiveContract, nyast-vinner, täckningsdatum) bor HÄR,
    // RPC:n är bara en dataleverantör. Fallback till direktläsning om RPC:n
    // saknas (äldre miljö).
    const viaRpc = await this.resolveContractPriceListIdViaRpc(customerId, contractId)
    if (viaRpc !== undefined) return viaRpc
    return this.resolveContractPriceListIdLegacy(customerId, contractId)
  }

  /** undefined = RPC otillgänglig (fall tillbaka), null/string = avgjort svar */
  private static async resolveContractPriceListIdViaRpc(
    customerId: string,
    contractId?: string | null
  ): Promise<string | null | undefined> {
    const today = todayKey()

    const { data, error } = await supabase.rpc('get_price_list_contract_candidates', {
      p_customer_id: customerId,
      p_contract_id: contractId ?? null
    })
    if (error) {
      console.warn('[PriceListService] RPC get_price_list_contract_candidates otillgänglig, faller tillbaka:', error.message)
      return undefined
    }

    type RpcRow = {
      source: 'chosen' | 'owned' | 'covering' | 'parent'
      contract_id: string
      price_list_id: string | null
      created_at: string
      status: string | null
      terminated_at: string | null
      effective_end_date: string | null
      contract_end_date: string | null
      active_from: string | null
      active_to: string | null
    }
    const rows = (data ?? []) as RpcRow[]

    const newestLive = (candidates: RpcRow[]): string | null =>
      candidates
        .filter((c) => !!c.price_list_id && isLiveContract(c, today))
        .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]?.price_list_id ??
      null

    if (contractId) {
      const chosen = rows.find((r) => r.source === 'chosen')
      if (chosen?.price_list_id && isLiveContract(chosen, today)) return chosen.price_list_id
      return null
    }

    const ownedListId = newestLive(rows.filter((r) => r.source === 'owned'))
    if (ownedListId) return ownedListId

    const coveringCandidates = rows.filter(
      (r) =>
        r.source === 'covering' &&
        (!r.active_to || r.active_to >= today) &&
        (!r.active_from || r.active_from <= today)
    )
    const coveredListId = newestLive(coveringCandidates)
    if (coveredListId) return coveredListId

    return newestLive(rows.filter((r) => r.source === 'parent'))
  }

  private static async resolveContractPriceListIdLegacy(
    customerId: string,
    contractId?: string | null
  ): Promise<string | null> {
    const today = todayKey()

    // Vet ärendet redan vilket avtal det hör till är prislistan en följd av
    // det avtalet — inte en egen gissning. Utan detta kunde ett ärende bokas
    // mot ett avtal men prissättas från ett annat när kunden har flera.
    if (contractId) {
      const { data: chosen } = await supabase
        .from('contracts')
        .select(
          'price_list_id, created_at, status, terminated_at, effective_end_date, contract_end_date'
        )
        .eq('id', contractId)
        .maybeSingle()
      const row = chosen as {
        price_list_id: string | null
        status?: string | null
        terminated_at?: string | null
        effective_end_date?: string | null
        contract_end_date?: string | null
      } | null
      if (row?.price_list_id && isLiveContract(row, today)) return row.price_list_id
      return null
    }

    // Avslutade avtal får aldrig styra priset på ett nytt ärende. Statusfiltret
    // ensamt räcker inte — ett uppsagt avtal ligger kvar på 'signed' fram till
    // slutdatumet — så varje kandidat körs genom isLiveContract().
    // OBS: ingen .limit(1) i SQL här; hade den legat kvar kunde den enda
    // hämtade raden vara ett avslutat avtal och steget falla ut som "ingen
    // prislista" trots att ett levande avtal fanns.
    type PriceCandidate = {
      price_list_id: string | null
      created_at: string
      status?: string | null
      terminated_at?: string | null
      effective_end_date?: string | null
      contract_end_date?: string | null
    }
    const newestLive = (rows: PriceCandidate[]): string | null =>
      rows
        .filter((c) => !!c.price_list_id && isLiveContract(c, today))
        .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]?.price_list_id ??
      null

    // 1. Avtal som bor på kundraden
    const { data: owned } = await supabase
      .from('contracts')
      .select(
        'id, price_list_id, created_at, status, terminated_at, effective_end_date, contract_end_date'
      )
      .eq('customer_id', customerId)
      .in('status', ['signed', 'active'])
      .not('price_list_id', 'is', null)
      .order('created_at', { ascending: false })
    const ownedListId = newestLive((owned ?? []) as unknown as PriceCandidate[])
    if (ownedListId) return ownedListId

    // 2. Avtal som täcker kundraden via contract_sites
    const { data: covering } = await supabase
      .from('contract_sites')
      .select(
        'active_from, active_to, contract:contracts!inner(id, price_list_id, status, created_at, terminated_at, effective_end_date, contract_end_date)'
      )
      .eq('customer_id', customerId)
    type CoveringRow = {
      active_from: string | null
      active_to: string | null
      contract: (PriceCandidate & { id: string }) | null
    }
    const candidates = ((covering ?? []) as unknown as CoveringRow[])
      .filter((r) => (!r.active_to || r.active_to >= today) && (!r.active_from || r.active_from <= today))
      .map((r) => r.contract)
      .filter(
        (c): c is PriceCandidate & { id: string } =>
          !!c && ['signed', 'active'].includes((c.status ?? '') as string)
      )
    const coveredListId = newestLive(candidates)
    if (coveredListId) return coveredListId

    // 3. Avtal på huvudkontoret som täcker hela verksamheten (covers_all_sites).
    //    Gäller bara när kundraden är en enhet under ett HK.
    const { data: customer } = await supabase
      .from('customers')
      .select('parent_customer_id')
      .eq('id', customerId)
      .maybeSingle()
    const parentId = (customer as { parent_customer_id?: string | null } | null)?.parent_customer_id
    if (!parentId) return null

    const { data: parentContracts } = await supabase
      .from('contracts')
      .select(
        'price_list_id, created_at, status, terminated_at, effective_end_date, contract_end_date'
      )
      .eq('customer_id', parentId)
      .eq('covers_all_sites', true)
      .in('status', ['signed', 'active'])
      .not('price_list_id', 'is', null)
      .order('created_at', { ascending: false })
    return newestLive((parentContracts ?? []) as unknown as PriceCandidate[])
  }

  /**
   * Fasta tjänstepriser för ett ÄRENDE på en kundrad, med avtalssteget:
   * avtalets prislista → kundens prislista. Avtalets rader vinner per tjänst;
   * kundens rader fyller ut för tjänster avtalslistan saknar.
   * Tom map → anroparen faller vidare till prisguiden.
   */
  static async getServicePricesForCase(
    customerId: string,
    /**
     * Ärendets avtal (cases.contract_id) när det är känt. Utan det väljs
     * avtalet via omfattningen, vilket är entydigt så länge enheten bara
     * står i ett avtal — men fel när kunden har flera avtal med olika
     * prislistor på samma enhet.
     */
    contractId?: string | null
  ): Promise<Record<string, number>> {
    return pricesOnly(await this.getServicePriceEntriesForCase(customerId, contractId))
  }

  /**
   * Som getServicePricesForCase men med effektiv enhet per tjänst:
   * {service_id: {price, unit}}. Enheten följer raden som ger priset
   * (avtalets lista vinner per tjänst), 'st' när raden inte satts till timme.
   */
  static async getServicePriceEntriesForCase(
    customerId: string,
    contractId?: string | null
  ): Promise<Record<string, ServicePriceEntry>> {
    const [contractListId, customerPrices] = await Promise.all([
      this.resolveContractPriceListId(customerId, contractId ?? null),
      this.getCustomerServicePriceEntries(customerId),
    ])
    if (!contractListId) return customerPrices

    const { data: items } = await supabase
      .from('price_list_items')
      .select('service_id, custom_price, unit')
      .eq('price_list_id', contractListId)
      .not('service_id', 'is', null)

    const contractPrices: Record<string, ServicePriceEntry> = {}
    for (const item of items || []) {
      if (item.service_id) {
        contractPrices[item.service_id] = { price: item.custom_price, unit: effectiveServiceUnit(item.unit) }
      }
    }
    return { ...customerPrices, ...contractPrices }
  }

  /**
   * Hämta alla fasta tjänstepriser för en kund som map {service_id: price}.
   * Används av konsumenter som laddar flera tjänster samtidigt.
   */
  static async getCustomerServicePrices(customerId: string): Promise<Record<string, number>> {
    return pricesOnly(await this.getCustomerServicePriceEntries(customerId))
  }

  /** Kundens fasta tjänstepriser med effektiv enhet: {service_id: {price, unit}}. */
  static async getCustomerServicePriceEntries(customerId: string): Promise<Record<string, ServicePriceEntry>> {
    const { data: customer } = await supabase
      .from('customers')
      .select('price_list_id')
      .eq('id', customerId)
      .maybeSingle()

    if (!customer?.price_list_id) return {}

    const { data: items } = await supabase
      .from('price_list_items')
      .select('service_id, custom_price, unit')
      .eq('price_list_id', customer.price_list_id)
      .not('service_id', 'is', null)

    const map: Record<string, ServicePriceEntry> = {}
    for (const item of items || []) {
      if (item.service_id) map[item.service_id] = { price: item.custom_price, unit: effectiveServiceUnit(item.unit) }
    }
    return map
  }

  // ============================================================
  // ARTIKEL-rader (historik — visas i UI men skrivs inte av nya flöden)
  // ============================================================

  /** Hämta artikelpriser i en prislista (historik/legacy) */
  static async getPriceListItems(priceListId: string): Promise<PriceListItemWithArticle[]> {
    const { data, error } = await supabase
      .from('price_list_items')
      .select(`
        *,
        article:articles(*)
      `)
      .eq('price_list_id', priceListId)
      .not('article_id', 'is', null)

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return (data || []) as PriceListItemWithArticle[]
  }

  /**
   * Skapa/uppdatera en artikelrad i prislistan.
   *
   * Obs: DB:ns unique-index för (price_list_id, article_id) är partiell
   * (WHERE article_id IS NOT NULL), vilket PostgREST/supabase-js inte kan
   * hantera via onConflict. Därför gör vi en check-then-insert-or-update
   * manuellt (samma mönster som upsertPriceListServiceItem).
   */
  static async upsertPriceListItem(input: UpsertPriceListItemInput): Promise<PriceListItem> {
    const { data: existing } = await supabase
      .from('price_list_items')
      .select('id')
      .eq('price_list_id', input.price_list_id)
      .eq('article_id', input.article_id)
      .maybeSingle()

    if (existing?.id) {
      const { data, error } = await supabase
        .from('price_list_items')
        .update({
          custom_price: input.custom_price,
          discount_percent: input.discount_percent ?? 0,
          quantity_tiers: input.quantity_tiers ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select()
        .single()

      if (error) throw new Error(`Databasfel: ${error.message}`)
      return data
    }

    const { data, error } = await supabase
      .from('price_list_items')
      .insert({
        price_list_id: input.price_list_id,
        article_id: input.article_id,
        service_id: null,
        custom_price: input.custom_price,
        discount_percent: input.discount_percent ?? 0,
        quantity_tiers: input.quantity_tiers ?? null,
      })
      .select()
      .single()

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return data
  }

  /** Bulk-upsert artikelrader (check-then-insert-or-update, partiellt unique-index) */
  static async bulkUpsertPriceListItems(items: UpsertPriceListItemInput[]): Promise<void> {
    if (items.length === 0) return

    const priceListIds = [...new Set(items.map(i => i.price_list_id))]
    const { data: existing } = await supabase
      .from('price_list_items')
      .select('id, price_list_id, article_id')
      .in('price_list_id', priceListIds)
      .not('article_id', 'is', null)

    const existingMap = new Map<string, string>()
    for (const row of existing || []) {
      if (row.article_id) existingMap.set(`${row.price_list_id}:${row.article_id}`, row.id)
    }

    const toUpdate: Array<{ id: string; input: UpsertPriceListItemInput }> = []
    const toInsert: UpsertPriceListItemInput[] = []
    for (const item of items) {
      const existingId = existingMap.get(`${item.price_list_id}:${item.article_id}`)
      if (existingId) toUpdate.push({ id: existingId, input: item })
      else toInsert.push(item)
    }

    if (toInsert.length > 0) {
      const rows = toInsert.map(i => ({
        price_list_id: i.price_list_id,
        article_id: i.article_id,
        service_id: null,
        custom_price: i.custom_price,
        discount_percent: i.discount_percent ?? 0,
        quantity_tiers: i.quantity_tiers ?? null,
      }))
      const { error } = await supabase.from('price_list_items').insert(rows)
      if (error) throw new Error(`Databasfel: ${error.message}`)
    }

    for (const { id, input } of toUpdate) {
      const { error } = await supabase
        .from('price_list_items')
        .update({
          custom_price: input.custom_price,
          discount_percent: input.discount_percent ?? 0,
          quantity_tiers: input.quantity_tiers ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
      if (error) throw new Error(`Databasfel: ${error.message}`)
    }
  }

  /**
   * Hämta alla kundens artikelpriser (för prisguiden).
   * Returnerar en map {article_id: {custom_price, quantity_tiers}}.
   * Tom map om kunden saknar prislista.
   */
  static async getCustomerArticlePrices(
    customerId: string,
    contractId?: string | null
  ): Promise<Record<string, { custom_price: number; quantity_tiers: QuantityTier[] | null }>> {
    // Avtalskartan styr: avtalets prislista (ärendets avtal, annars kundens
    // avtal via täckningen) vinner över kundradens spegling.
    let listId: string | null = null
    try {
      listId = await this.resolveContractPriceListId(customerId, contractId ?? null)
    } catch {
      listId = null
    }
    if (!listId) {
      const { data: customer } = await supabase
        .from('customers')
        .select('price_list_id')
        .eq('id', customerId)
        .single()
      listId = customer?.price_list_id ?? null
    }
    if (!listId) return {}

    const { data: items, error } = await supabase
      .from('price_list_items')
      .select('article_id, custom_price, quantity_tiers')
      .eq('price_list_id', listId)
      .not('article_id', 'is', null)

    if (error) throw new Error(`Databasfel: ${error.message}`)

    const map: Record<string, { custom_price: number; quantity_tiers: QuantityTier[] | null }> = {}
    for (const item of items || []) {
      if (item.article_id) {
        map[item.article_id] = {
          custom_price: item.custom_price,
          quantity_tiers: (item.quantity_tiers as QuantityTier[] | null) ?? null,
        }
      }
    }
    return map
  }

  static async removePriceListItem(priceListId: string, articleId: string): Promise<void> {
    const { error } = await supabase
      .from('price_list_items')
      .delete()
      .eq('price_list_id', priceListId)
      .eq('article_id', articleId)

    if (error) throw new Error(`Databasfel: ${error.message}`)
  }

  /**
   * Kopiera prislista inkl. alla poster (bulk — inget n+1).
   */
  static async copyPriceList(sourceId: string, newName: string): Promise<PriceList> {
    const source = await this.getPriceListById(sourceId)
    if (!source) throw new Error('Källprislistan hittades inte')

    const newPriceList = await this.createPriceList({
      name: newName,
      description: source.description ? `Kopia av ${source.name}: ${source.description}` : `Kopia av ${source.name}`,
      is_default: false,
      is_active: true
    })

    const { data: sourceItems, error: fetchError } = await supabase
      .from('price_list_items')
      .select('article_id, service_id, custom_price, discount_percent, quantity_tiers, unit')
      .eq('price_list_id', sourceId)

    if (fetchError) throw new Error(`Databasfel vid kopiering: ${fetchError.message}`)

    if (sourceItems && sourceItems.length > 0) {
      const rows = sourceItems.map(item => ({
        price_list_id: newPriceList.id,
        article_id: item.article_id,
        service_id: item.service_id,
        custom_price: item.custom_price,
        discount_percent: item.discount_percent ?? 0,
        quantity_tiers: item.quantity_tiers ?? null,
        unit: item.unit === 'timme' ? 'timme' : null
      }))

      const { error: insertError } = await supabase.from('price_list_items').insert(rows)
      if (insertError) throw new Error(`Databasfel vid kopiering: ${insertError.message}`)
    }

    return newPriceList
  }

  /** Totalantal poster (alla typer) i prislistan */
  static async getItemCount(priceListId: string): Promise<number> {
    const { count, error } = await supabase
      .from('price_list_items')
      .select('*', { count: 'exact', head: true })
      .eq('price_list_id', priceListId)

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return count || 0
  }

  /** Antal tjänstepriser i prislistan */
  static async getServiceItemCount(priceListId: string): Promise<number> {
    const { count, error } = await supabase
      .from('price_list_items')
      .select('*', { count: 'exact', head: true })
      .eq('price_list_id', priceListId)
      .not('service_id', 'is', null)

    if (error) throw new Error(`Databasfel: ${error.message}`)
    return count || 0
  }

  /** Antal poster per prislista (alla typer) — för N+1-fix vid listvy */
  static async getItemCountsForLists(priceListIds: string[]): Promise<Record<string, number>> {
    if (priceListIds.length === 0) return {}

    const { data, error } = await supabase
      .from('price_list_items')
      .select('price_list_id')
      .in('price_list_id', priceListIds)

    if (error) throw new Error(`Databasfel: ${error.message}`)

    const counts: Record<string, number> = {}
    for (const id of priceListIds) counts[id] = 0
    for (const row of data || []) {
      counts[row.price_list_id] = (counts[row.price_list_id] || 0) + 1
    }
    return counts
  }

  /** Antal tjänstepriser per prislista */
  static async getServiceItemCountsForLists(priceListIds: string[]): Promise<Record<string, number>> {
    if (priceListIds.length === 0) return {}

    const { data, error } = await supabase
      .from('price_list_items')
      .select('price_list_id')
      .in('price_list_id', priceListIds)
      .not('service_id', 'is', null)

    if (error) throw new Error(`Databasfel: ${error.message}`)

    const counts: Record<string, number> = {}
    for (const id of priceListIds) counts[id] = 0
    for (const row of data || []) {
      counts[row.price_list_id] = (counts[row.price_list_id] || 0) + 1
    }
    return counts
  }

  // ============================================================
  // LEGACY — används fortfarande av customerContractArticleService m.fl.
  // Kvarhålls tills Fas 2-konsumenter är uppdaterade.
  // ============================================================

  /**
   * @deprecated Använd getEffectiveServicePrice istället för tjänster.
   * Artiklar prissätts ej längre via prislistor.
   */
  static async getEffectivePrice(
    articleId: string,
    customerId?: string | null
  ): Promise<{ price: number; source: 'customer_list' | 'standard' }> {
    if (customerId) {
      const { data: customer } = await supabase
        .from('customers')
        .select('price_list_id')
        .eq('id', customerId)
        .maybeSingle()

      if (customer?.price_list_id) {
        const { data: priceItem } = await supabase
          .from('price_list_items')
          .select('custom_price')
          .eq('price_list_id', customer.price_list_id)
          .eq('article_id', articleId)
          .maybeSingle()

        if (priceItem) return { price: priceItem.custom_price, source: 'customer_list' }
      }
    }

    const defaultPriceList = await this.getDefaultPriceList()
    if (defaultPriceList) {
      const { data: priceItem } = await supabase
        .from('price_list_items')
        .select('custom_price')
        .eq('price_list_id', defaultPriceList.id)
        .eq('article_id', articleId)
        .maybeSingle()

      if (priceItem) return { price: priceItem.custom_price, source: 'standard' }
    }

    const { data: article } = await supabase
      .from('articles')
      .select('default_price')
      .eq('id', articleId)
      .maybeSingle()

    return { price: article?.default_price || 0, source: 'standard' }
  }

  /**
   * @deprecated Används av PriceListArticleSelector i Oneflow-wizard (historik).
   */
  static async getPriceListsByArticles(): Promise<Record<string, Array<{ priceList: PriceList; customPrice: number | null }>>> {
    const priceLists = await this.getAllPriceLists()
    const priceListMap = new Map(priceLists.map(pl => [pl.id, pl]))

    const { data: items, error } = await supabase
      .from('price_list_items')
      .select('article_id, price_list_id, custom_price')
      .not('article_id', 'is', null)

    if (error) throw new Error(`Databasfel: ${error.message}`)

    const result: Record<string, Array<{ priceList: PriceList; customPrice: number | null }>> = {}

    for (const item of items || []) {
      if (!item.article_id) continue
      const priceList = priceListMap.get(item.price_list_id)
      if (!priceList) continue

      if (!result[item.article_id]) result[item.article_id] = []
      result[item.article_id].push({ priceList, customPrice: item.custom_price })
    }

    for (const articleId in result) {
      result[articleId].sort((a, b) => {
        if (a.priceList.is_default && !b.priceList.is_default) return -1
        if (!a.priceList.is_default && b.priceList.is_default) return 1
        return a.priceList.name.localeCompare(b.priceList.name)
      })
    }

    return result
  }
}
