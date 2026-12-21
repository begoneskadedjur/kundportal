// src/services/equipmentService.ts - Service för utrustningsplacering
import { supabase } from '../lib/supabase'
import { siteCaption } from '../shared/siteHierarchy'
import { fetchAllRows } from '../lib/fetchAllRows'
import { isImageFile, prepareImageUpload } from '../utils/imageUtils'
import { canonicalTypeCode } from '../utils/stationTaxonomy'
import {
  EquipmentPlacement,
  EquipmentPlacementInsert,
  EquipmentPlacementUpdate,
  EquipmentPlacementWithRelations,
  EquipmentStatus,
  EquipmentStats,
  EquipmentType
} from '../types/database'

export const EQUIPMENT_IMAGES_BUCKET = 'equipment-images'
export const MAX_EQUIPMENT_IMAGE_SIZE = 5 * 1024 * 1024 // 5MB
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic']

/**
 * Service för hantering av utrustningsplaceringar
 * Hanterar CRUD-operationer, bilduppladdning och statistik
 */
export class EquipmentService {
  /**
   * Hämta all utrustning för en kund
   */
  static async getEquipmentByCustomer(customerId: string): Promise<EquipmentPlacementWithRelations[]> {
    try {
      console.log('Hämtar utrustning för kund:', customerId)

      const { data, error } = await supabase
        .from('equipment_placements')
        .select(`
          *,
          technician:technicians!placed_by_technician_id(id, name),
          article:articles!article_id(icon),
          station_type_data:station_types!station_type_id(
            id, code, name, color, icon, prefix,
            measurement_unit, measurement_label,
            threshold_warning, threshold_critical, threshold_direction, threshold_source
          ),
          contract:contracts!equipment_placements_contract_id_fkey(
            id, address_label, contact_address, oneflow_contract_id
          )
        `)
        .eq('customer_id', customerId)
        .order('placed_at', { ascending: false })

      if (error) {
        console.error('Fel vid hämtning av utrustning:', error)
        throw new Error(`Databasfel: ${error.message}`)
      }

      // Hämta alla stationstyper för fallback-lookup (om station_type_id saknas)
      const { data: allStationTypes } = await supabase
        .from('station_types')
        .select('id, code, name, color, icon, prefix, measurement_unit, measurement_label, threshold_warning, threshold_critical, threshold_direction, threshold_source')
        .eq('is_active', true)

      // Nyckla på KANONISK kod. equipment_type är fritext med blandad
      // skiftlägesform ("Betongstation" vs "betongstation") medan
      // station_types.code alltid är gemener — rak matchning missade därför
      // 609 av 749 rader, som då renderades grå i stället för sin rätta färg.
      const typesByCode = new Map(
        allStationTypes?.map((t) => [canonicalTypeCode(t.code), t]) || []
      )

      // Fallback för station_type_data om station_type_id saknas (93 % av raderna)
      const equipmentWithFallback = (data || []).map((equipment) => {
        let stationTypeData = equipment.station_type_data
        if (!stationTypeData && equipment.equipment_type) {
          const matchedType = typesByCode.get(canonicalTypeCode(equipment.equipment_type))
          if (matchedType) stationTypeData = matchedType
        }
        return { ...equipment, station_type_data: stationTypeData }
      })

      console.log('Utrustning hämtad:', equipmentWithFallback.length)
      return equipmentWithFallback

    } catch (error) {
      console.error('EquipmentService.getEquipmentByCustomer fel:', error)
      throw error
    }
  }

  /**
   * Hämta utrustning för teknikerns utrustningssida.
   * scope 'all' (standard) = alla utplaceringar, 'own' = bara teknikerns egna.
   */
  static async getEquipmentByTechnician(
    technicianId: string,
    scope: StationScope = 'all'
  ): Promise<EquipmentPlacementWithRelations[]> {
    try {
      console.log('Hämtar utrustning för tekniker:', technicianId, 'scope:', scope)

      // 2026-09-18: scope 'all' är standard. Tekniker som varvar hos samma kund
      // (Hans/Liam-fallet) såg tidigare bara sina egna stationer på kartan och i
      // kundlistan, och placerade därför ovanpå varandra. 'own' finns kvar som filter.
      // Alla rader, i block om 1 000 (annars kapas kartan vid PostgREST:s max_rows)
      const build = (from: number, to: number) => {
        let query = supabase
          .from('equipment_placements')
          .select(`
            *,
            customer:customers!customer_id(id, company_name, contact_address),
            technician:technicians!placed_by_technician_id(id, name),
            article:articles!article_id(icon),
            station_type_data:station_types!station_type_id(
              id, code, name, color, icon, prefix,
              measurement_unit, measurement_label,
              threshold_warning, threshold_critical, threshold_direction
            )
          `)
          .order('placed_at', { ascending: false })
          .order('id', { ascending: true })

        if (scope === 'own') {
          query = query.eq('placed_by_technician_id', technicianId)
        }
        return query.range(from, to)
      }

      try {
        return await fetchAllRows<EquipmentPlacementWithRelations>(build)
      } catch (error) {
        console.error('Fel vid hämtning av teknikers utrustning:', error)
        throw new Error(`Databasfel: ${error instanceof Error ? error.message : (error as { message?: string })?.message}`)
      }

    } catch (error) {
      console.error('EquipmentService.getEquipmentByTechnician fel:', error)
      throw error
    }
  }

  /**
   * Hämta all utrustning (för admin/koordinator)
   */
  static async getAllEquipment(): Promise<EquipmentPlacementWithRelations[]> {
    try {
      try {
        return await fetchAllRows<EquipmentPlacementWithRelations>((from, to) =>
          supabase
            .from('equipment_placements')
            .select(`
              *,
              customer:customers!customer_id(id, company_name, contact_address),
              technician:technicians!placed_by_technician_id(id, name),
              article:articles!article_id(icon),
              station_type_data:station_types!station_type_id(
                id, code, name, color, icon, prefix,
                measurement_unit, measurement_label,
                threshold_warning, threshold_critical, threshold_direction
              )
            `)
            .order('placed_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)
        )
      } catch (error) {
        console.error('Fel vid hämtning av all utrustning:', error)
        throw new Error(`Databasfel: ${error instanceof Error ? error.message : (error as { message?: string })?.message}`)
      }

    } catch (error) {
      console.error('EquipmentService.getAllEquipment fel:', error)
      throw error
    }
  }

  /**
   * Hämta en specifik utrustning via ID
   */
  static async getEquipmentById(id: string): Promise<EquipmentPlacementWithRelations | null> {
    try {
      const { data, error } = await supabase
        .from('equipment_placements')
        .select(`
          *,
          customer:customers!customer_id(id, company_name, contact_address),
          technician:technicians!placed_by_technician_id(id, name),
          article:articles!article_id(icon),
          station_type_data:station_types!station_type_id(
            id, code, name, color, icon, prefix,
            measurement_unit, measurement_label,
            threshold_warning, threshold_critical, threshold_direction
          )
        `)
        .eq('id', id)
        .single()

      if (error) {
        if (error.code === 'PGRST116') return null // Not found
        console.error('Fel vid hämtning av utrustning:', error)
        return null
      }

      return {
        ...data,
        photo_url: data.photo_path
          ? await this.getEquipmentPhotoUrl(data.photo_path)
          : undefined
      }

    } catch (error) {
      console.error('EquipmentService.getEquipmentById fel:', error)
      return null
    }
  }

  /**
   * Skapa ny utrustningsplacering
   */
  static async createEquipment(data: EquipmentPlacementInsert): Promise<{
    success: boolean
    equipment?: EquipmentPlacement
    error?: string
  }> {
    try {
      console.log('Skapar ny utrustning:', data)

      // Sätt station_type_id via kod-/namnmatchning när den saknas, så nya
      // placeringar inte förlitar sig på legacy-fallbacken i läsvägarna.
      // Misslyckad matchning är inte fatal — raden skapas ändå.
      if (!data.station_type_id && data.equipment_type) {
        const typeId = await EquipmentService.resolveStationTypeId(data.equipment_type)
        if (typeId) {
          data = { ...data, station_type_id: typeId }
        }
      }

      const { data: equipment, error } = await supabase
        .from('equipment_placements')
        .insert([data])
        .select()
        .single()

      if (error) {
        console.error('Fel vid skapande av utrustning:', error)
        throw error
      }

      console.log('Utrustning skapad:', equipment.id)
      return { success: true, equipment }

    } catch (error) {
      console.error('EquipmentService.createEquipment fel:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Kunde inte skapa utrustning'
      }
    }
  }

  /**
   * Uppdatera utrustning
   */
  static async updateEquipment(
    id: string,
    data: EquipmentPlacementUpdate
  ): Promise<{ success: boolean; error?: string }> {
    try {
      console.log('Uppdaterar utrustning:', id, data)

      const { error } = await supabase
        .from('equipment_placements')
        .update(data)
        .eq('id', id)

      if (error) {
        console.error('Fel vid uppdatering av utrustning:', error)
        throw error
      }

      console.log('Utrustning uppdaterad:', id)
      return { success: true }

    } catch (error) {
      console.error('EquipmentService.updateEquipment fel:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Kunde inte uppdatera utrustning'
      }
    }
  }

  /**
   * Uppdatera utrustningsstatus med spårbarhet
   */
  static async updateEquipmentStatus(
    id: string,
    status: EquipmentStatus,
    technicianId: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      console.log('Uppdaterar status för utrustning:', id, status)

      const { error } = await supabase
        .from('equipment_placements')
        .update({
          status,
          status_updated_at: new Date().toISOString(),
          status_updated_by: technicianId
        })
        .eq('id', id)

      if (error) {
        console.error('Fel vid statusuppdatering:', error)
        throw error
      }

      console.log('Status uppdaterad:', id, status)
      return { success: true }

    } catch (error) {
      console.error('EquipmentService.updateEquipmentStatus fel:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Kunde inte uppdatera status'
      }
    }
  }

  /**
   * Ta bort utrustning (endast admin)
   */
  static async deleteEquipment(id: string): Promise<{ success: boolean; error?: string }> {
    try {
      console.log('Tar bort utrustning:', id)

      // Hämta foto-sökväg först för att ta bort från storage
      const { data: equipment } = await supabase
        .from('equipment_placements')
        .select('photo_path')
        .eq('id', id)
        .single()

      // Ta bort foto om det finns
      if (equipment?.photo_path) {
        await this.deleteEquipmentPhoto(equipment.photo_path)
      }

      // Ta bort utrustningspost och returnera borttagen rad för verifiering
      const { data: deletedRows, error } = await supabase
        .from('equipment_placements')
        .delete()
        .eq('id', id)
        .select('id')

      if (error) {
        console.error('Fel vid borttagning av utrustning:', error)
        throw error
      }

      // Verifiera att raden faktiskt togs bort (RLS kan blockera tyst)
      if (!deletedRows || deletedRows.length === 0) {
        console.error('Borttagning blockerad - inga rader påverkades (troligen RLS)')
        throw new Error('Du har inte behörighet att ta bort denna utrustning')
      }

      console.log('Utrustning borttagen:', id, 'Raderade:', deletedRows.length)
      return { success: true }

    } catch (error) {
      console.error('EquipmentService.deleteEquipment fel:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Kunde inte ta bort utrustning'
      }
    }
  }

  /**
   * Ladda upp utrustningsfoto
   */
  static async uploadEquipmentPhoto(
    equipmentId: string,
    file: File
  ): Promise<{ success: boolean; path?: string; error?: string }> {
    try {
      console.log('Laddar upp foto för utrustning:', equipmentId, file.name)

      // Validera filtyp (HEIC kan sakna file.type, därför även filändelsen)
      if (!isImageFile(file)) {
        return {
          success: false,
          error: 'Ogiltigt filformat. Tillåtna: JPEG, PNG, WebP, HEIC'
        }
      }

      // Komprimera först: en kamerabild på 4–8 MB blir några hundra kB.
      // Gränsen gäller det som laddas upp, inte originalet.
      const { blob: compressed, contentType, extension } = await prepareImageUpload(file)
      if (compressed.size > MAX_EQUIPMENT_IMAGE_SIZE) {
        return {
          success: false,
          error: `Bilden är för stor även efter komprimering. Max ${MAX_EQUIPMENT_IMAGE_SIZE / 1024 / 1024} MB.`
        }
      }

      // Generera unik sökväg
      const timestamp = Date.now()
      const filePath = `${equipmentId}/${timestamp}.${extension}`

      // Ladda upp till storage
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from(EQUIPMENT_IMAGES_BUCKET)
        .upload(filePath, compressed, {
          cacheControl: '3600',
          upsert: false,
          contentType
        })

      if (uploadError) {
        console.error('Fel vid uppladdning till storage:', uploadError)
        throw uploadError
      }

      // Uppdatera utrustningspost med foto-sökväg
      const { error: updateError } = await supabase
        .from('equipment_placements')
        .update({ photo_path: uploadData.path })
        .eq('id', equipmentId)

      if (updateError) {
        // Rensa uppladdad fil vid fel
        await supabase.storage.from(EQUIPMENT_IMAGES_BUCKET).remove([filePath])
        console.error('Fel vid uppdatering av fotosökväg:', updateError)
        throw updateError
      }

      console.log('Foto uppladdat:', uploadData.path)
      return { success: true, path: uploadData.path }

    } catch (error) {
      console.error('EquipmentService.uploadEquipmentPhoto fel:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Kunde inte ladda upp foto'
      }
    }
  }

  /**
   * Hämta signerad URL för utrustningsfoto
   */
  static async getEquipmentPhotoUrl(photoPath: string): Promise<string | null> {
    try {
      const { data, error } = await supabase.storage
        .from(EQUIPMENT_IMAGES_BUCKET)
        .createSignedUrl(photoPath, 3600) // 1 timme giltighetstid

      if (error) {
        console.error('Fel vid skapande av signerad URL:', error)
        return null
      }

      return data.signedUrl

    } catch (error) {
      console.error('EquipmentService.getEquipmentPhotoUrl fel:', error)
      return null
    }
  }

  /**
   * Ta bort utrustningsfoto
   */
  static async deleteEquipmentPhoto(photoPath: string): Promise<{ success: boolean; error?: string }> {
    try {
      console.log('Tar bort foto:', photoPath)

      const { error } = await supabase.storage
        .from(EQUIPMENT_IMAGES_BUCKET)
        .remove([photoPath])

      if (error) {
        console.error('Fel vid borttagning av foto:', error)
        throw error
      }

      return { success: true }

    } catch (error) {
      console.error('EquipmentService.deleteEquipmentPhoto fel:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Kunde inte ta bort foto'
      }
    }
  }

  /**
   * Hämta statistik för en kunds utrustning
   */
  static async getEquipmentStats(customerId: string): Promise<EquipmentStats> {
    try {
      const { data, error } = await supabase
        .from('equipment_placements')
        .select('equipment_type, status, placed_at')
        .eq('customer_id', customerId)

      if (error) {
        console.error('Fel vid hämtning av statistik:', error)
        throw error
      }

      const thirtyDaysAgo = new Date()
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

      const stats: EquipmentStats = {
        total: data?.length || 0,
        byType: {
          mechanical_trap: 0,
          concrete_station: 0,
          bait_station: 0
        },
        byStatus: {
          active: 0,
          removed: 0,
          missing: 0
        },
        recentPlacements: 0
      }

      data?.forEach((item) => {
        stats.byType[item.equipment_type as EquipmentType]++
        stats.byStatus[item.status as EquipmentStatus]++
        if (new Date(item.placed_at) >= thirtyDaysAgo) {
          stats.recentPlacements++
        }
      })

      return stats

    } catch (error) {
      console.error('EquipmentService.getEquipmentStats fel:', error)
      return {
        total: 0,
        byType: { mechanical_trap: 0, concrete_station: 0, bait_station: 0 },
        byStatus: { active: 0, removed: 0, missing: 0 },
        recentPlacements: 0
      }
    }
  }

  // Cache för station_types-uppslag: både code och name (gemener) → id.
  // equipment_type innehåller historiskt en blandning av koder ('betesstation',
  // 'mekanisk_falla') och visningsnamn ('Betongstation', 'Plåtstation').
  private static stationTypeIdLookup: Map<string, string> | null = null

  private static async resolveStationTypeId(equipmentType: string): Promise<string | null> {
    if (!EquipmentService.stationTypeIdLookup) {
      const { data, error } = await supabase
        .from('station_types')
        .select('id, code, name')
        .eq('is_active', true)

      if (error) {
        console.error('Kunde inte hämta station_types för id-uppslag:', error)
        return null
      }

      const lookup = new Map<string, string>()
      for (const t of data || []) {
        lookup.set(t.code.toLowerCase(), t.id)
        lookup.set(t.name.toLowerCase(), t.id)
      }
      EquipmentService.stationTypeIdLookup = lookup
    }
    return EquipmentService.stationTypeIdLookup.get(equipmentType.toLowerCase()) || null
  }

  /**
   * Hämta alla kunder (för dropdown-val)
   */
  static async getCustomersForDropdown(): Promise<{ id: string; company_name: string; contact_address: string | null; organization_number: string | null }[]> {
    try {
      const { data, error } = await supabase
        .from('customers')
        .select('id, company_name, contact_address, organization_number, site_name, site_type, is_regional, parent_customer_id')
        .eq('is_active', true)
        .order('company_name', { ascending: true })

      if (error) {
        console.error('Fel vid hämtning av kunder:', error)
        return []
      }

      // Regionskunder: regioner och enheter visas som "Huvudkund › Region X"
      // respektive "Huvudkund › Enhet Y" så att rätt rad väljs. Övriga kunder
      // visas som förut.
      type Row = { id: string; company_name: string; contact_address: string | null; organization_number: string | null; site_name: string | null; site_type: string | null; is_regional: boolean | null; parent_customer_id: string | null }
      const rows = (data || []) as unknown as Row[]
      const regionalHq = new Map(rows.filter(r => r.is_regional && !r.parent_customer_id).map(r => [r.id, r.company_name]))
      return rows.map(r => {
        const hqName = r.parent_customer_id ? regionalHq.get(r.parent_customer_id) : undefined
        return {
          id: r.id,
          company_name: hqName ? hqName + ' › ' + siteCaption(r) : r.company_name,
          contact_address: r.contact_address,
          organization_number: r.organization_number,
        }
      })

    } catch (error) {
      console.error('EquipmentService.getCustomersForDropdown fel:', error)
      return []
    }
  }

  /**
   * Hämta aggregerad stationssammanfattning per kund för en tekniker
   * Kombinerar utomhus- och inomhusstationer med hälsostatus
   */
  static async getCustomerStationSummaries(
    technicianId: string,
    scope: StationScope = 'all'
  ): Promise<CustomerStationSummary[]> {
    try {
      console.log('Hämtar kundsammanfattningar för tekniker:', technicianId, 'scope:', scope)

      // 2026-09-18: räknar KUNDENS alla stationer, inte bara teknikerns egna.
      // Antalet här ligger till grund för schemaläggningen; när två tekniker
      // varvar etableringar hos samma kund måste båda se hela bilden.
      // own_*_count + technician_names gör det synligt vem som placerat vad.

      // Hämta utomhusstationer grupperat per kund
      const buildOutdoor = (from: number, to: number) => {
      let outdoorQuery = supabase
        .from('equipment_placements')
        .select(`
          id,
          customer_id,
          status,
          placed_at,
          placed_by_technician_id,
          technician:technicians!placed_by_technician_id(name),
          customer:customers!customer_id(id, company_name, contact_address, organization_number, organization_id, parent_customer_id, is_multisite, site_type, site_name, contract_start_date, contract_end_date)
        `)
      if (scope === 'own') outdoorQuery = outdoorQuery.eq('placed_by_technician_id', technicianId)
      return outdoorQuery.order('id', { ascending: true }).range(from, to)
      }
      let outdoorData
      try {
        outdoorData = await fetchAllRows(buildOutdoor)
      } catch (outdoorError) {
        console.error('Fel vid hämtning av utomhusstationer:', outdoorError)
        throw outdoorError
      }

      // Hämta inomhusstationer via floor_plans
      const buildIndoor = (from: number, to: number) => {
      let indoorQuery = supabase
        .from('indoor_stations')
        .select(`
          id,
          status,
          placed_at,
          placed_by_technician_id,
          technician:technicians!placed_by_technician_id(name),
          floor_plan:floor_plans!floor_plan_id(
            customer_id,
            customer:customers!customer_id(id, company_name, contact_address, organization_number, organization_id, parent_customer_id, is_multisite, site_type, site_name, contract_start_date, contract_end_date)
          )
        `)
      if (scope === 'own') indoorQuery = indoorQuery.eq('placed_by_technician_id', technicianId)
      return indoorQuery.order('id', { ascending: true }).range(from, to)
      }
      let indoorData
      try {
        indoorData = await fetchAllRows(buildIndoor)
      } catch (indoorError) {
        console.error('Fel vid hämtning av inomhusstationer:', indoorError)
        throw indoorError
      }

      // Gruppera och aggregera data per kund
      const customerMap = new Map<string, {
        customer_id: string
        customer_name: string
        customer_address: string | null
        organization_number: string | null
        organization_id: string | null
        parent_customer_id: string | null
        is_multisite: boolean
        site_type: 'huvudkontor' | 'enhet' | null
        site_name: string | null
        contract_start_date: string | null
        contract_end_date: string | null
        outdoor_stations: Array<{ status: string; placed_at: string; placed_by: string | null; technician_name: string | null }>
        indoor_stations: Array<{ status: string; placed_at: string; placed_by: string | null; technician_name: string | null }>
      }>()

      // Lägg till utomhusstationer
      outdoorData?.forEach((item: any) => {
        if (!item.customer) return
        const customerId = item.customer_id

        if (!customerMap.has(customerId)) {
          customerMap.set(customerId, {
            customer_id: customerId,
            customer_name: item.customer.company_name,
            customer_address: item.customer.contact_address,
            organization_number: item.customer.organization_number || null,
            organization_id: item.customer.organization_id || null,
            parent_customer_id: item.customer.parent_customer_id || null,
            is_multisite: item.customer.is_multisite || false,
            site_type: item.customer.site_type || null,
            site_name: item.customer.site_name || null,
            contract_start_date: item.customer.contract_start_date || null,
            contract_end_date: item.customer.contract_end_date || null,
            outdoor_stations: [],
            indoor_stations: []
          })
        }

        customerMap.get(customerId)!.outdoor_stations.push({
          status: item.status,
          placed_at: item.placed_at,
          placed_by: item.placed_by_technician_id || null,
          technician_name: item.technician?.name || null
        })
      })

      // Lägg till inomhusstationer
      indoorData?.forEach((item: any) => {
        if (!item.floor_plan?.customer) return
        const customerId = item.floor_plan.customer_id
        const cust = item.floor_plan.customer

        if (!customerMap.has(customerId)) {
          customerMap.set(customerId, {
            customer_id: customerId,
            customer_name: cust.company_name,
            customer_address: cust.contact_address,
            organization_number: cust.organization_number || null,
            organization_id: cust.organization_id || null,
            parent_customer_id: cust.parent_customer_id || null,
            is_multisite: cust.is_multisite || false,
            site_type: cust.site_type || null,
            site_name: cust.site_name || null,
            contract_start_date: cust.contract_start_date || null,
            contract_end_date: cust.contract_end_date || null,
            outdoor_stations: [],
            indoor_stations: []
          })
        }

        customerMap.get(customerId)!.indoor_stations.push({
          status: item.status,
          placed_at: item.placed_at,
          placed_by: item.placed_by_technician_id || null,
          technician_name: item.technician?.name || null
        })
      })

      // Senaste avslutade kontroll och närmast kommande utlagda kontroll per kund,
      // oavsett tekniker. Felar anropet visas listan ändå, utan datumen.
      type KundoversiktRad = {
        customer_id: string
        senaste_kontroll: string | null
        nasta_kontroll: string | null
        nasta_tekniker_id: string | null
        nasta_tekniker_namn: string | null
        nasta_frekvens: string | null
      }
      const oversiktPerKund = new Map<string, KundoversiktRad>()
      const kundIds = Array.from(customerMap.keys())
      let oversiktHamtad = kundIds.length === 0
      if (kundIds.length > 0) {
        try {
          const { data: oversikt, error: oversiktError } = await supabase.rpc(
            'stationer_kundoversikt' as never,
            { p_customer_ids: kundIds } as never
          )
          if (oversiktError) {
            console.error('Fel vid hämtning av kontrolldatum per kund:', oversiktError)
          } else if (Array.isArray(oversikt)) {
            for (const rad of oversikt as KundoversiktRad[]) {
              oversiktPerKund.set(rad.customer_id, rad)
            }
            oversiktHamtad = true
          }
        } catch (oversiktFel) {
          console.error('Fel vid hämtning av kontrolldatum per kund:', oversiktFel)
        }
      }

      // Beräkna hälsostatus och senaste aktivitet för varje kund
      const summaries: CustomerStationSummary[] = Array.from(customerMap.values()).map(customer => {
        const allStations = [...customer.outdoor_stations, ...customer.indoor_stations]

        // Beräkna hälsostatus
        const problematic = allStations.filter(s =>
          s.status === 'damaged' ||
          s.status === 'missing' ||
          s.status === 'needs_service'
        ).length

        const ratio = allStations.length > 0 ? problematic / allStations.length : 0
        let health_status: 'excellent' | 'good' | 'fair' | 'poor'
        if (ratio === 0) health_status = 'excellent'
        else if (ratio < 0.1) health_status = 'good'
        else if (ratio < 0.3) health_status = 'fair'
        else health_status = 'poor'

        const oversikt = oversiktPerKund.get(customer.customer_id)

        const technicianNames = Array.from(new Set(
          allStations.map(s => s.technician_name).filter((n): n is string => !!n)
        )).sort((a, b) => a.localeCompare(b, 'sv'))

        return {
          customer_id: customer.customer_id,
          customer_name: customer.customer_name,
          customer_address: customer.customer_address,
          organization_number: customer.organization_number,
          outdoor_count: customer.outdoor_stations.length,
          indoor_count: customer.indoor_stations.length,
          own_outdoor_count: customer.outdoor_stations.filter(s => s.placed_by === technicianId).length,
          own_indoor_count: customer.indoor_stations.filter(s => s.placed_by === technicianId).length,
          technician_names: technicianNames,
          health_status,
          latest_inspection_date: oversikt?.senaste_kontroll ?? null,
          latest_inspector_name: null, // Kräver separat query om vi vill ha detta
          // Lämnas odefinierade om anropet felade, så att vyn inte påstår att
          // inga kontroller är utlagda när den bara saknar uppgiften.
          ...(oversiktHamtad ? {
            next_session_at: oversikt?.nasta_kontroll ?? null,
            next_session_technician_id: oversikt?.nasta_tekniker_id ?? null,
            next_session_technician_name: oversikt?.nasta_tekniker_namn ?? null,
            next_session_frequency: oversikt?.nasta_frekvens ?? null,
          } : {}),
          organization_id: customer.organization_id,
          parent_customer_id: customer.parent_customer_id,
          is_multisite: customer.is_multisite,
          site_type: customer.site_type,
          site_name: customer.site_name,
          contract_start_date: customer.contract_start_date,
          contract_end_date: customer.contract_end_date
        }
      })

      // Sortera alfabetiskt som standard
      summaries.sort((a, b) => a.customer_name.localeCompare(b.customer_name, 'sv'))

      console.log('Kundsammanfattningar hämtade:', summaries.length)
      return summaries

    } catch (error) {
      console.error('EquipmentService.getCustomerStationSummaries fel:', error)
      throw error
    }
  }

  /**
   * Hämta alla stationer för en specifik kund (både utomhus och inomhus)
   */
  static async getStationsByCustomer(customerId: string): Promise<{
    outdoor: EquipmentPlacementWithRelations[]
    indoor: any[]
  }> {
    try {
      console.log('Hämtar stationer för kund:', customerId)

      // Hämta utomhusstationer
      const { data: outdoorData, error: outdoorError } = await supabase
        .from('equipment_placements')
        .select(`
          *,
          technician:technicians!placed_by_technician_id(id, name),
          article:articles!article_id(icon),
          station_type_data:station_types!station_type_id(
            id, code, name, color, icon, prefix,
            measurement_unit, measurement_label,
            threshold_warning, threshold_critical, threshold_direction
          )
        `)
        .eq('customer_id', customerId)
        .order('placed_at', { ascending: false })

      if (outdoorError) {
        console.error('Fel vid hämtning av utomhusstationer:', outdoorError)
        throw outdoorError
      }

      // Hämta floor_plans för denna kund först
      const { data: floorPlans, error: fpError } = await supabase
        .from('floor_plans')
        .select('id')
        .eq('customer_id', customerId)

      if (fpError) {
        console.error('Fel vid hämtning av planritningar:', fpError)
      }

      let indoorData: any[] = []
      if (floorPlans && floorPlans.length > 0) {
        const floorPlanIds = floorPlans.map(fp => fp.id)
        const { data: indoor, error: indoorError } = await supabase
          .from('indoor_stations')
          .select(`
            *,
            technician:technicians!placed_by_technician_id(id, name),
            floor_plan:floor_plans!floor_plan_id(id, name, customer_id),
            article:articles!article_id(icon),
          station_type_data:station_types!station_type_id(
              id, code, name, color, icon, prefix,
              measurement_unit, measurement_label,
              threshold_warning, threshold_critical, threshold_direction
            )
          `)
          .in('floor_plan_id', floorPlanIds)
          .order('placed_at', { ascending: false })

        if (indoorError) {
          console.error('Fel vid hämtning av inomhusstationer:', indoorError)
        } else {
          indoorData = indoor || []
        }
      }

      console.log('Stationer hämtade - utomhus:', (outdoorData || []).length, 'inomhus:', indoorData.length)

      return {
        outdoor: outdoorData || [],
        indoor: indoorData
      }

    } catch (error) {
      console.error('EquipmentService.getStationsByCustomer fel:', error)
      throw error
    }
  }

  /**
   * Hämta aggregerad statistik för alla teknikerns stationer
   */
  static async getTechnicianStationStats(technicianId: string): Promise<{
    total: number
    outdoor: number
    indoor: number
    byStatus: Record<string, number>
    customerCount: number
  }> {
    try {
      // Hämta utomhusstationer
      const outdoorData = await fetchAllRows((from, to) =>
        supabase
          .from('equipment_placements')
          .select('id, status, customer_id')
          .eq('placed_by_technician_id', technicianId)
          .order('id', { ascending: true })
          .range(from, to)
      )

      // Hämta inomhusstationer
      const indoorData = await fetchAllRows((from, to) =>
        supabase
          .from('indoor_stations')
          .select('id, status, floor_plan:floor_plans!floor_plan_id(customer_id)')
          .eq('placed_by_technician_id', technicianId)
          .order('id', { ascending: true })
          .range(from, to)
      )

      // Räkna statusar
      const byStatus: Record<string, number> = {
        active: 0,
        damaged: 0,
        missing: 0,
        removed: 0,
        needs_service: 0
      }

      const customerIds = new Set<string>()

      outdoorData?.forEach((item: any) => {
        byStatus[item.status] = (byStatus[item.status] || 0) + 1
        customerIds.add(item.customer_id)
      })

      indoorData?.forEach((item: any) => {
        byStatus[item.status] = (byStatus[item.status] || 0) + 1
        if (item.floor_plan?.customer_id) {
          customerIds.add(item.floor_plan.customer_id)
        }
      })

      return {
        total: (outdoorData?.length || 0) + (indoorData?.length || 0),
        outdoor: outdoorData?.length || 0,
        indoor: indoorData?.length || 0,
        byStatus,
        customerCount: customerIds.size
      }

    } catch (error) {
      console.error('EquipmentService.getTechnicianStationStats fel:', error)
      return {
        total: 0,
        outdoor: 0,
        indoor: 0,
        byStatus: {},
        customerCount: 0
      }
    }
  }
}

// Typer för aggregerad data
/** Omfång på teknikerns utrustningssida: alla stationer hos kunden eller bara egna. */
export type StationScope = 'all' | 'own'

export interface CustomerStationSummary {
  customer_id: string
  customer_name: string
  customer_address: string | null
  organization_number?: string | null
  // Kundens ALLA stationer (oavsett vem som placerade dem)
  outdoor_count: number
  indoor_count: number
  // Den inloggade teknikerns egna
  own_outdoor_count: number
  own_indoor_count: number
  // Alla tekniker som placerat stationer hos kunden, sorterade
  technician_names: string[]
  health_status: 'excellent' | 'good' | 'fair' | 'poor'
  latest_inspection_date: string | null
  latest_inspector_name: string | null
  // Kundens närmast kommande utlagda kontroll, oavsett tekniker
  next_session_at?: string | null
  next_session_technician_id?: string | null
  next_session_technician_name?: string | null
  next_session_frequency?: string | null
  // Multisite-fält
  organization_id: string | null
  parent_customer_id: string | null
  is_multisite: boolean
  site_type: 'huvudkontor' | 'enhet' | null
  site_name: string | null
  // Kontraktsfält
  contract_start_date: string | null
  contract_end_date: string | null
}

export interface IndoorStationWithRelations {
  id: string
  floor_plan_id: string
  station_type: string
  station_number: string | null
  position_x_percent: number
  position_y_percent: number
  location_description: string | null
  comment: string | null
  photo_path: string | null
  status: string
  placed_at: string
  technician?: { id: string; name: string }
  floor_plan?: { id: string; name: string; customer_id: string }
}

// Hjälpfunktion för att formatera koordinater
export const formatCoordinates = (lat: number, lng: number): string => {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`
}

// Hjälpfunktion för att beräkna avstånd mellan två punkter (Haversine formula)
export const calculateDistance = (
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number => {
  const R = 6371 // Jordens radie i km
  const dLat = (lat2 - lat1) * (Math.PI / 180)
  const dLng = (lng2 - lng1) * (Math.PI / 180)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c // Avstånd i km
}
