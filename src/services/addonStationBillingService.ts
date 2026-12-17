// src/services/addonStationBillingService.ts
// Tilläggsstationer (Tillägg utöver avtal): räkning, förifylld tjänsterad per
// kontrollrunda och delad avslutskedja för fakturering av kontroll- och
// etableringsärenden. Se docs/tillaggsstationer-plan.md.
//
// Viktiga regler (beslutade 2026-08-31):
// - Antal på rundraden = tilläggsstationer som KONTROLLERADES i sessionen
//   (inspektionsrader), inte aktiva-vid-avslut. Robust mot upphämtning mitt i rundan.
// - Idempotensvakt läser ALLA statusar ('all') — default pending-filter missar
//   billade rader och skulle dubbelfakturera vid återöppnad session.
// - Vid 0-pris skapas raden som synligt underlag men INGEN faktura genereras
//   (fakturering hoppar över när fakturerbar total är 0).
// - Fakturering får ALDRIG blockera statusövergången — anroparen kör kedjan i
//   try/catch efter att status satts.
// - Provision skapas ALDRIG automatiskt här.

import { supabase } from '../lib/supabase'
import { CaseBillingService } from './caseBillingService'
import { ContractBillingService } from './contractBillingService'
import { PriceListService } from './priceListService'
import { VisitService } from './visitService'
import { AddonAutoDecisionService } from './addonAutoDecisionService'
import { toLocalISOStringWithOffset } from '../utils/dateHelpers'

/** Ett teknikernamn att skriva till besök och ärenden: aldrig en e-postadress. */
export function cleanTechnicianName(name: string | null | undefined): string | null {
  const t = typeof name === 'string' ? name.trim() : ''
  if (!t || t.includes('@')) return null
  return t
}
import type { Service, ServiceDefaultArticle } from '../types/services'
import type { CaseBillingItemWithRelations } from '../types/caseBilling'
import type {
  AddonBillingModel,
  AddonCompletionSummary,
  AddonPaidThrough,
  AddonPriceMissing,
  AddonPrices,
  AddonUnitDecisionInfo,
  StationTypeArticle,
} from '../types/addonStations'

export interface PrefillResult {
  outcome: 'created' | 'updated' | 'already_billed' | 'no_stations' | 'no_service'
  quantity: number
  unitPrice: number
  priceMissing: boolean
  /** Satt när raden redan är fakturerad men antalet har ändrats */
  billedQuantityMismatch?: { billed: number; current: number }
}

export interface CompleteBillingResult {
  itemsCreated: number
  totalAmount: number
  invoiceError?: string | null
  skippedZeroTotal: boolean
}

export class AddonStationBillingService {
  /**
   * Tjänsten som bär ÅRSPRISET för tilläggsstationer (per år, per månad = /12).
   * Tjänst 43 (used_for_addon_stations) fortsätter betyda pris per kontroll.
   */
  static async getAddonAnnualService(): Promise<Service | null> {
    const { data, error } = await supabase
      .from('services')
      .select('*')
      .eq('used_for_addon_stations_annual', true)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle()
    if (error) {
      console.error('[AddonStationBilling] Kunde inte läsa årstjänsten:', error)
      return null
    }
    return (data as Service | null) ?? null
  }

  /**
   * Priser för tilläggsstationer hos en kund: per år (årstjänsten), per månad
   * (årspris/12) och per kontroll (tjänst 43), ur avtalets/kundens prislista.
   * hasContract via RPC (tekniker kan inte läsa contracts direkt).
   */
  static async getAddonPrices(customerId: string, stationTypeId?: string | null): Promise<AddonPrices> {
    const [roundService, candidates] = await Promise.all([
      this.getAddonStationService(),
      supabase.rpc('get_contract_candidates', { p_customer_id: customerId }),
    ])

    // Årspriset per stationstyp: ljusfällan har egen tjänst (79), övriga
    // delar 144. Samma trappa som prislistan, men uppslaget görs i SQL så
    // att cronen och RPC:erna räknar likadant.
    let perYear: number | null = null
    if (stationTypeId) {
      const { data, error } = await supabase.rpc('addon_annual_price_for_type', {
        p_station_type_id: stationTypeId,
        p_customer_id: customerId,
        p_contract_id: null,
      })
      if (!error && data != null) perYear = Number(data)
    } else {
      const annualService = await this.getAddonAnnualService()
      const raw = annualService ? await this.servicePriceViaSql(annualService.id, customerId) : null
      perYear = raw ?? (annualService?.base_price != null ? Number(annualService.base_price) : null)
    }

    // Samma uppslag som faktureringen (addon_service_price): en enhet utan egen
    // prislista ärver huvudkontorets, före den automatiska prislistan.
    const roundRaw = roundService ? await this.servicePriceViaSql(roundService.id, customerId) : null
    const perRound = roundRaw ?? roundService?.base_price ?? null
    const hasContract = !candidates.error && Array.isArray(candidates.data) && candidates.data.length > 0
    return {
      perYear: perYear != null && perYear > 0 ? perYear : null,
      perMonth: perYear != null && perYear > 0 ? Math.round((perYear / 12) * 100) / 100 : null,
      perRound: perRound != null && perRound > 0 ? Number(perRound) : null,
      hasContract,
      stationTypeId: stationTypeId ?? null,
    }
  }

  /** Tjänstens pris för kunden enligt SQL-funktionen addon_service_price, eller null. */
  private static async servicePriceViaSql(serviceId: string, customerId: string): Promise<number | null> {
    const { data, error } = await supabase.rpc('addon_service_price', {
      p_service_id: serviceId,
      p_customer_id: customerId,
      p_contract_id: null,
    })
    if (error) {
      console.error('[AddonStationBilling] Kunde inte läsa tjänstepriset:', error)
      const fallback = await PriceListService.getEffectiveServicePrice(serviceId, customerId)
      return fallback?.price != null ? Number(fallback.price) : null
    }
    return data != null ? Number(data) : null
  }

  /** Produkterna teknikern kan välja mellan för en stationstyp. */
  static async getStationTypeArticles(stationTypeId: string): Promise<StationTypeArticle[]> {
    const { data, error } = await supabase
      .from('station_type_articles')
      .select('article_id, is_default, sort_order, article:articles(id, code, name, default_price, icon)')
      .eq('station_type_id', stationTypeId)
      .order('sort_order')
    if (error) {
      console.error('[AddonStationBilling] Kunde inte hämta stationstypens artiklar:', error)
      return []
    }
    type Row = {
      article_id: string
      is_default: boolean
      article: { code: string | null; name: string; default_price: number | null; icon: string | null } | null
    }
    return ((data ?? []) as unknown as Row[])
      .filter((r) => r.article)
      .map((r) => ({
        articleId: r.article_id,
        code: r.article?.code ?? null,
        name: r.article?.name ?? 'Produkt',
        cost: r.article?.default_price != null ? Number(r.article.default_price) : null,
        isDefault: r.is_default === true,
        icon: r.article?.icon ?? null,
      }))
  }

  /** Produktens egen ikon (articles.icon). null = stationstypens ikon. */
  static async setArticleIcon(articleId: string, icon: string | null): Promise<void> {
    const { error } = await supabase.from('articles').update({ icon }).eq('id', articleId)
    if (error) throw new Error(`Kunde inte spara produktens ikon: ${error.message}`)
  }

  /**
   * Byter stationstypens produktlista atomärt (RPC set_station_type_articles,
   * kräver admin). Ordningen i listan blir sort_order.
   */
  static async setStationTypeArticles(
    stationTypeId: string,
    articles: Array<{ articleId: string; isDefault: boolean }>
  ): Promise<void> {
    const payload = articles.map((a, i) => ({
      article_id: a.articleId,
      is_default: a.isDefault,
      sort_order: i,
    }))
    const { error } = await supabase.rpc('set_station_type_articles', {
      p_station_type_id: stationTypeId,
      p_articles: payload,
    })
    if (error) throw new Error(`Kunde inte spara produkterna: ${error.message}`)
  }

  /**
   * § 5-rader för per år/per månad-stationer: antal synkas från enhetens
   * aktiva stationer (SECURITY DEFINER-RPC, vikarie-säker). Sväljer fel.
   */
  static async syncAddonPeriodLines(
    customerId: string
  ): Promise<{ ok: boolean; contractId?: string | null; reason?: string; priceMissing: AddonPriceMissing[] } | null> {
    try {
      // p_annual_price lämnas null: RPC:n slår upp priset per stationstyp,
      // så ljusfällan får sin egen tjänst i stället för den generella.
      const { data, error } = await supabase.rpc('sync_addon_period_lines', {
        p_customer_id: customerId,
        p_contract_id: null,
        p_annual_price: null,
      })
      if (error) {
        console.warn('[AddonStationBilling] sync_addon_period_lines fel:', error)
        return null
      }
      const d = data as {
        ok?: boolean
        contract_id?: string | null
        reason?: string
        price_missing?: AddonPriceMissing[]
      } | null
      const priceMissing = Array.isArray(d?.price_missing) ? d!.price_missing! : []
      if (d?.contract_id) await this.syncAddonArticleLines(d.contract_id)
      return { ok: !!d?.ok, contractId: d?.contract_id ?? null, reason: d?.reason, priceMissing }
    } catch (err) {
      console.warn('[AddonStationBilling] Periodsynk misslyckades:', err)
      return null
    }
  }

  /**
   * Speglar utplacerade produkter som interna kostnadsrader bredvid
   * kundpriset. Raderna når aldrig fakturan (item_type article filtreras
   * bort i både generatorn och cronen).
   */
  static async syncAddonArticleLines(contractId: string): Promise<void> {
    try {
      const { error } = await supabase.rpc('sync_addon_article_lines', { p_contract_id: contractId })
      if (error) console.warn('[AddonStationBilling] sync_addon_article_lines fel:', error)
    } catch (err) {
      console.warn('[AddonStationBilling] Artikelsynk misslyckades:', err)
    }
  }

  /**
   * Pro rata-rad på öppet etableringsärende för per år/per månad-stationer:
   * årspris × dagar till nästa periodstart / 365 per station. Sväljer fel.
   * Avtal med addon_rules = 'v2' räknas per station och ärende där stationen
   * sattes ut (placed_case_id), bara över dagar utan täckning, kapat vid
   * avtalets slut (src/shared/addonProrata.ts speglar regeln). Övriga avtal
   * som förut.
   */
  static async syncAddonProrataLine(
    customerId: string,
    technicianId?: string | null,
    technicianName?: string | null,
    caseId?: string | null
  ): Promise<{ found: boolean; count?: number; total?: number; row_id?: string | null; covered_by_open_invoice?: string | null; no_contract?: boolean } | null> {
    try {
      // p_annual_price lämnas null: RPC:n slår upp priset per stationstyp
      // (ljusfällan har egen tjänst). Ett pris härifrån skrev tidigare över
      // typpriset så att alla stationer fick tjänst 144:s pris.
      const { data, error } = await supabase.rpc('sync_addon_prorata_line', {
        p_customer_id: customerId,
        p_annual_price: null,
        p_technician_id: technicianId ?? null,
        p_technician_name: technicianName ?? null,
        // Kontrollrundan när stationerna sätts ut där; annars öppet etableringsärende
        p_case_id: caseId ?? null,
      })
      if (error) {
        console.warn('[AddonStationBilling] sync_addon_prorata_line fel:', error)
        return null
      }
      return data as { found: boolean; count?: number; total?: number; row_id?: string | null; covered_by_open_invoice?: string | null; no_contract?: boolean }
    } catch (err) {
      console.warn('[AddonStationBilling] Pro rata-synk misslyckades:', err)
      return null
    }
  }

  /**
   * Underlag för avslutssteget "Arbetstid för att hantera tilläggen" och
   * Ekonomi-flikens kalkyl: stationer innan/nya per typ, timmar i dag,
   * teknikerns förslag, kundens timpris och nästa periodstart.
   * SECURITY DEFINER-RPC: fungerar för tekniker. Null vid fel.
   */
  static async getCompletionSummary(caseId: string): Promise<AddonCompletionSummary | null> {
    const { data, error } = await supabase.rpc('addon_completion_summary', { p_case_id: caseId })
    if (error) {
      console.warn('[AddonStationBilling] addon_completion_summary fel:', error)
      return null
    }
    const d = data as AddonCompletionSummary | null
    if (!d || !d.ok) return d ?? null
    return {
      ...d,
      hourly_price: d.hourly_price != null ? Number(d.hourly_price) : null,
      hourly_cost: d.hourly_cost != null ? Number(d.hourly_cost) : null,
      labour_hours_before: Number(d.labour_hours_before ?? 0),
      proposal_hours: d.proposal_hours != null ? Number(d.proposal_hours) : null,
      proposal_hours_before: d.proposal_hours_before != null ? Number(d.proposal_hours_before) : null,
      proposal_total: d.proposal_total != null ? Number(d.proposal_total) : null,
      new_equipment_cost: Number(d.new_equipment_cost ?? 0),
      new_articles: (d.new_articles ?? []).map((a) => ({ ...a, quantity: Number(a.quantity), cost: Number(a.cost) })),
      types: (d.types ?? []).map((t) => ({
        ...t,
        before: Number(t.before),
        before_pending: Number(t.before_pending),
        new: Number(t.new),
        included: Number(t.included),
        new_cost: Number(t.new_cost ?? 0),
        annual_price: t.annual_price != null ? Number(t.annual_price) : null,
      })),
    }
  }

  /**
   * Teknikerns förslag: timmar per år (nytt totalt) för att hantera
   * tilläggen på enheten. Sparas på ärendets arbetstidsrad tills kontoret
   * beslutar; bara ökningen mot i dag faktureras fram till nästa periodstart.
   * Kastar vid fel (anroparen visar toast).
   */
  static async setLabourProposal(
    caseId: string,
    hours: number
  ): Promise<{ ok: boolean; reason?: string; total?: number; priceMissing?: boolean }> {
    const { data, error } = await supabase.rpc('set_addon_labour_proposal', { p_case_id: caseId, p_hours: hours })
    if (error) throw new Error(`Kunde inte spara arbetstiden: ${error.message}`)
    const d = data as { ok: boolean; reason?: string; total?: number; price_missing?: boolean } | null
    return { ok: !!d?.ok, reason: d?.reason, total: d?.total != null ? Number(d.total) : undefined, priceMissing: !!d?.price_missing }
  }

  /** Underlag för kontorets beslut per enhet på ett avtal. Null vid fel. */
  static async getUnitDecisionInfo(unitId: string, contractId: string): Promise<AddonUnitDecisionInfo | null> {
    const { data, error } = await supabase.rpc('addon_unit_decision_info', { p_unit_id: unitId, p_contract_id: contractId })
    if (error) {
      console.warn('[AddonStationBilling] addon_unit_decision_info fel:', error)
      return null
    }
    const d = data as AddonUnitDecisionInfo | null
    if (!d) return null
    return {
      ...d,
      hourly_price: d.hourly_price != null ? Number(d.hourly_price) : null,
      hourly_cost: d.hourly_cost != null ? Number(d.hourly_cost) : null,
      labour_hours_now: Number(d.labour_hours_now ?? 0),
      proposal_hours: d.proposal_hours != null ? Number(d.proposal_hours) : null,
      proposal_hours_before: d.proposal_hours_before != null ? Number(d.proposal_hours_before) : null,
      pending_equipment_cost: Number(d.pending_equipment_cost ?? 0),
      pending_articles: (d.pending_articles ?? []).map((a) => ({ ...a, quantity: Number(a.quantity), cost: Number(a.cost) })),
    }
  }

  /**
   * Hur långt fram en tilläggsstation redan är fakturerad. Används av
   * varningen vid borttag. SECURITY DEFINER-RPC: fungerar för tekniker.
   * Null vid fel (varningen visas då inte, borttaget blockeras aldrig).
   * Har stationen täckningsrader läses de först (from_coverage, källa,
   * cancelled_unresolved); annars samma svar som före täckningsmotorn.
   */
  static async getPaidThrough(stationId: string, indoor: boolean): Promise<AddonPaidThrough | null> {
    const { data, error } = await supabase.rpc('addon_station_paid_through', {
      p_station_id: stationId,
      p_indoor: indoor,
    })
    if (error) {
      console.warn('[AddonStationBilling] addon_station_paid_through fel:', error)
      return null
    }
    return (data as AddonPaidThrough | null) ?? null
  }

  /**
   * Öppet etableringsärende som en ny station kopplas till (placed_case_id,
   * steg 9 avtalsåret på avtalsdag). Samma urval som utsättningsflödena redan
   * använder för preparaten: kundens senast skapade öppna etableringsärende.
   * Räknar också hur många som är öppna, så att flödet kan tala om vilket
   * ärende stationen kopplas till. Kastar aldrig: fel returneras i `error`
   * och utsättningen ska alltid kunna fortsätta utan ärende.
   */
  static async findOpenEstablishmentCase(customerId: string): Promise<{
    case: { id: string; created_at: string; case_number: string | null; contract_id: string | null } | null
    openCount: number
    error: unknown | null
  }> {
    try {
      const { data, error, count } = await supabase
        .from('cases')
        .select('id, created_at, case_number, contract_id', { count: 'exact' })
        .eq('customer_id', customerId)
        .eq('service_type', 'establishment')
        .not('status', 'ilike', '%avslutat%')
        .order('created_at', { ascending: false })
        .limit(1)
      if (error) return { case: null, openCount: 0, error }
      const row = (data?.[0] ?? null) as { id: string; created_at: string; case_number: string | null; contract_id: string | null } | null
      return { case: row, openCount: count ?? (row ? 1 : 0), error: null }
    } catch (err) {
      return { case: null, openCount: 0, error: err }
    }
  }

  /**
   * Avtalet som kundens öppna etableringsärende är bokat för (cases.contract_id),
   * med namn. Stationerna i en sådan etablering ingår i avtalet: formuläret
   * förväljer aldrig "Tillägg utöver avtal" då. null utan sådant ärende.
   *
   * Avropsavtal omfattar inga stationer, där är allt som sätts ut tillägg.
   * avrop = etableringen gäller ett avropsavtal. endaAvtal = kunden har inget
   * annat aktivt avtal; bara då förväljs tillägg per år (Lugnet i Falun,
   * 2026-11-13). Uppslaget går via get_contract_candidates (security definer)
   * eftersom tekniker inte får läsa contracts direkt.
   */
  static async findEstablishmentContract(
    customerId: string
  ): Promise<{ id: string; label: string; avrop: boolean; endaAvtal: boolean } | null> {
    const { case: openCase } = await this.findOpenEstablishmentCase(customerId)
    if (!openCase?.contract_id) return null
    const { data, error } = await supabase.rpc('get_contract_candidates', { p_customer_id: customerId })
    if (error || !Array.isArray(data)) return null
    const rows = data as Array<{ id: string; label: string | null; contract_type: string | null }>
    const c = rows.find(r => r.id === openCase.contract_id)
    if (!c) return null
    return {
      id: c.id,
      label: c.label?.trim() || c.contract_type || 'avtalet',
      avrop: /^avrop/i.test(c.contract_type?.trim() ?? ''),
      endaAvtal: rows.every(r => r.id === c.id),
    }
  }

  /** Som findEstablishmentContract, för inomhusstationer (planritningens kund). */
  static async findEstablishmentContractForFloorPlan(
    floorPlanId: string
  ): Promise<{ id: string; label: string; avrop: boolean; endaAvtal: boolean } | null> {
    const { data } = await supabase.from('floor_plans').select('customer_id').eq('id', floorPlanId).maybeSingle()
    const customerId = (data as { customer_id: string | null } | null)?.customer_id
    return customerId ? this.findEstablishmentContract(customerId) : null
  }

  /**
   * Text när kunden har flera öppna etableringsärenden: stationen kopplas
   * till det senast skapade, och teknikern ska se vilket. Tom sträng annars.
   */
  static placementCaseMessage(openCount: number, caseNumber: string | null | undefined): string {
    if (openCount <= 1) return ''
    const which = caseNumber ? `ärende ${caseNumber}` : 'det senast skapade ärendet'
    return `Kunden har ${openCount} öppna etableringsärenden. Stationen kopplas till ${which}, det senast skapade.`
  }

  /** Synk efter utsättning/borttag beroende på stationens modell. */
  static async syncAfterStationChange(
    customerId: string,
    model: AddonBillingModel | null | undefined,
    technicianId?: string | null,
    technicianName?: string | null
  ): Promise<AddonPriceMissing[]> {
    if (!model || model === 'per_round') {
      await this.syncAddonEstablishmentLine(customerId, technicianId ?? null, technicianName ?? null)
      return []
    }
    const period = await this.syncAddonPeriodLines(customerId)
    await this.syncAddonProrataLine(customerId, technicianId ?? null, technicianName ?? null)
    return period?.priceMissing ?? []
  }

  /**
   * Text för de stationstyper som saknar pris, att visa som varning efter
   * utsättning. Tom sträng när allt fick pris.
   */
  static priceMissingMessage(missing: AddonPriceMissing[]): string {
    if (!missing.length) return ''
    const names = Array.from(new Set(missing.map((m) => m.station_type))).join(', ')
    return `Pris saknas för ${names}. Stationen är utsatt men kommer inte att faktureras förrän priset lagts in i kundens prislista.`
  }

  /**
   * Tjänsten som används för rundfakturering av tilläggsstationer.
   * Slås upp dynamiskt via services.used_for_addon_stations (max en åt gången).
   */
  static async getAddonStationService(): Promise<Service | null> {
    const { data, error } = await supabase
      .from('services')
      .select('*')
      .eq('used_for_addon_stations', true)
      .eq('is_active', true)
      .maybeSingle()

    if (error) {
      console.error('[AddonStationBilling] Kunde inte hämta tilläggsstations-tjänst:', error)
      return null
    }
    return data
  }

  /**
   * Automatiska interna kostnader (artikelrader) per enhet av en tjänst.
   */
  static async getDefaultArticles(serviceId: string): Promise<ServiceDefaultArticle[]> {
    const { data, error } = await supabase
      .from('service_default_articles')
      .select('*, article:articles(id, name, default_price, unit)')
      .eq('service_id', serviceId)

    if (error) {
      console.error('[AddonStationBilling] Kunde inte hämta tjänsteartiklar:', error)
      return []
    }
    return (data || []) as ServiceDefaultArticle[]
  }

  /**
   * Ersätt tjänstens automatiska interna kostnader (admin-UI).
   */
  static async setDefaultArticles(
    serviceId: string,
    rows: { article_id: string; quantity_per_unit: number }[]
  ): Promise<void> {
    const { error: delError } = await supabase
      .from('service_default_articles')
      .delete()
      .eq('service_id', serviceId)
    if (delError) throw new Error(`Databasfel: ${delError.message}`)

    if (rows.length > 0) {
      const { error: insError } = await supabase
        .from('service_default_articles')
        .insert(rows.map(r => ({
          service_id: serviceId,
          article_id: r.article_id,
          quantity_per_unit: r.quantity_per_unit
        })))
      if (insError) throw new Error(`Databasfel: ${insError.message}`)
    }
  }

  /**
   * Räkna tilläggsstationer som KONTROLLERADES i en session
   * (inspektionsrader i sessionen, joinade mot is_addon).
   * Fallback: aktiva tilläggsstationer per kund om sessionen saknar rader helt.
   */
  static async countInspectedAddonStations(
    sessionId: string,
    customerId: string
  ): Promise<number> {
    const [outdoorRes, indoorRes] = await Promise.all([
      supabase
        .from('outdoor_station_inspections')
        .select('station_id, station:equipment_placements!station_id(is_addon, addon_billing_model)')
        .eq('session_id', sessionId),
      supabase
        .from('indoor_station_inspections')
        .select('station_id, station:indoor_stations!station_id(is_addon, addon_billing_model)')
        .eq('session_id', sessionId)
    ])

    if (outdoorRes.error) console.error('[AddonStationBilling] Utomhusräkning fel:', outdoorRes.error)
    if (indoorRes.error) console.error('[AddonStationBilling] Inomhusräkning fel:', indoorRes.error)
    const queriesFailed = !!outdoorRes.error || !!indoorRes.error

    const outdoorRows = outdoorRes.data || []
    const indoorRows = indoorRes.data || []

    // PostgREST kan returnera joinen som objekt eller en-elements-array.
    // Bara per kontroll-stationer debiteras i rundan; per år/månad har egna flöden.
    const rowIsAddon = (station: unknown): boolean => {
      const s = Array.isArray(station) ? station[0] : station
      const st = s as { is_addon?: boolean; addon_billing_model?: string | null } | null
      return st?.is_addon === true && (st.addon_billing_model ?? 'per_round') === 'per_round'
    }

    // Dubbletter kan förekomma (känd brist: ingen DB-unik på station+session) —
    // räkna unika station_id så en dubbelsparad kontroll inte dubbelfakturerar
    const addonIds = new Set<string>()
    for (const row of outdoorRows) {
      if (rowIsAddon(row.station)) addonIds.add(row.station_id)
    }
    for (const row of indoorRows) {
      if (rowIsAddon(row.station)) addonIds.add(row.station_id)
    }

    if (outdoorRows.length === 0 && indoorRows.length === 0 && !queriesFailed) {
      // Sessionen saknar inspektionsrader helt — fall tillbaka på aktiva
      // tilläggsstationer. GÄLLER BARA när frågorna lyckades: vid fel (RLS/nät)
      // ska vi hellre räkna 0 än fakturera stationer som aldrig kontrollerades.
      return this.countActiveAddonStations(customerId)
    }

    return addonIds.size
  }

  /**
   * Aktiva tilläggsstationer PER KONTROLL hos en kund (utomhus + inomhus via
   * planritningar). Per år/månad räknas aldrig här.
   */
  static async countActiveAddonStations(customerId: string): Promise<number> {
    const [outdoorRes, indoorRes] = await Promise.all([
      supabase
        .from('equipment_placements')
        .select('id', { count: 'exact', head: true })
        .eq('customer_id', customerId)
        .eq('status', 'active')
        .eq('is_addon', true)
        .eq('addon_billing_model', 'per_round'),
      supabase
        .from('indoor_stations')
        .select('id, floor_plan:floor_plans!inner(customer_id)', { count: 'exact', head: true })
        .eq('floor_plan.customer_id', customerId)
        .eq('status', 'active')
        .eq('is_addon', true)
        .eq('addon_billing_model', 'per_round')
    ])

    return (outdoorRes.count || 0) + (indoorRes.count || 0)
  }

  /**
   * Stationer placerade hos en kund sedan ett givet datum.
   * onlyAddon=true → bara tilläggsstationer (förifyllnad av etableringsraden);
   * onlyAddon=false → alla stationer (avslutsspärr: har etableringen ens börjat?).
   */
  static async countStationsPlacedSince(
    customerId: string,
    sinceIso: string,
    onlyAddon: boolean
  ): Promise<number> {
    // Endast aktiva stationer räknas — placerad-och-borttagen ska inte
    // blåsa upp antal (specialistkrav: faktureringsrisk annars)
    let outdoorQuery = supabase
      .from('equipment_placements')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('status', 'active')
      .gte('placed_at', sinceIso)
    let indoorQuery = supabase
      .from('indoor_stations')
      .select('id, floor_plan:floor_plans!inner(customer_id)', { count: 'exact', head: true })
      .eq('floor_plan.customer_id', customerId)
      .eq('status', 'active')
      .gte('placed_at', sinceIso)

    if (onlyAddon) {
      outdoorQuery = outdoorQuery.eq('is_addon', true)
      indoorQuery = indoorQuery.eq('is_addon', true)
    }

    const [outdoorRes, indoorRes] = await Promise.all([outdoorQuery, indoorQuery])
    return (outdoorRes.count || 0) + (indoorRes.count || 0)
  }

  /**
   * Tilläggsstationer placerade hos en kund sedan ett givet datum
   * (används för att förifylla antal på etableringsraden).
   */
  static async countAddonStationsPlacedSince(
    customerId: string,
    sinceIso: string
  ): Promise<number> {
    return this.countStationsPlacedSince(customerId, sinceIso, true)
  }

  /**
   * Förifyll tjänsterad för tilläggsstationer på ett kontrollärende.
   * Idempotent: uppdaterar pending-rad, hoppar över billed-rad (med varning
   * om antalet ändrats). Skapar även tjänstens automatiska interna
   * kostnader (artikelrader) vid nyskapande.
   */
  static async prefillAddonStationLine(params: {
    caseId: string
    customerId: string
    sessionId: string
    technicianId?: string | null
    technicianName?: string | null
  }): Promise<PrefillResult> {
    const { caseId, customerId, sessionId, technicianId, technicianName } = params

    const quantity = await this.countInspectedAddonStations(sessionId, customerId)
    if (quantity === 0) {
      return { outcome: 'no_stations', quantity: 0, unitPrice: 0, priceMissing: false }
    }

    const service = await this.getAddonStationService()
    if (!service) {
      console.warn('[AddonStationBilling] Ingen tjänst har flaggan "Används för tilläggsstationer" — ingen rad skapas')
      return { outcome: 'no_service', quantity, unitPrice: 0, priceMissing: false }
    }

    // Pris: avtalets/kundens/standardprislistan → base_price → 0
    const effectivePrice = await PriceListService.getEffectiveServicePrice(service.id, customerId)
    const unitPrice = effectivePrice?.price ?? service.base_price ?? 0

    // Idempotensvakt — läs ALLA statusar (default pending-filter missar billade
    // rader → dubbelfaktura vid återöppnad session)
    const existingItems: CaseBillingItemWithRelations[] =
      await CaseBillingService.getCaseBillingItems(caseId, 'contract', 'all')
    // Markören är primär identifiering; service_id som fallback för rader
    // skapade innan markörkolumnen fanns
    const existing = existingItems.find(
      i => i.is_addon_station_line === true ||
        (i.item_type === 'service' && i.service_id === service.id)
    )

    if (existing && existing.status !== 'pending') {
      // Redan fakturerad — skapa inget, men flagga om antalet ändrats
      return {
        outcome: 'already_billed',
        quantity,
        unitPrice,
        priceMissing: unitPrice === 0,
        billedQuantityMismatch: existing.quantity !== quantity
          ? { billed: existing.quantity, current: quantity }
          : undefined
      }
    }

    if (existing) {
      // Pending-rad finns (t.ex. återöppnad session) — uppdatera antal + pris
      const { error } = await supabase
        .from('case_billing_items')
        .update({
          quantity,
          unit_price: unitPrice,
          discounted_price: unitPrice,
          total_price: unitPrice * quantity
        })
        .eq('id', existing.id)
      if (error) throw new Error(`Databasfel: ${error.message}`)
      return { outcome: 'updated', quantity, unitPrice, priceMissing: unitPrice === 0 }
    }

    // Radtext särskiljer rundan från etableringen på kundens faktura
    // (specialistkrav: annars läser det som dubbeldebitering). Idempotens-
    // vakterna matchar på service_id/markör, aldrig namn — suffixet är säkert.
    const rundDatum = new Date().toLocaleDateString('sv-SE')
    const created = await CaseBillingService.addServiceToCase({
      case_id: caseId,
      case_type: 'contract',
      customer_id: customerId,
      service_id: service.id,
      service_code: service.code,
      service_name: `${service.name} – Kontrollrunda ${rundDatum}`,
      quantity,
      unit_price: unitPrice,
      added_by_technician_id: technicianId || undefined,
      added_by_technician_name: technicianName || undefined,
      notes: 'Tilläggsstationer kontrollerade i rundan'
    })
    // Markera raden som ärendets tilläggsstationsrad (partiellt unikt index
    // i DB stoppar dubbletter om två avslut skulle racea)
    const { error: markError } = await supabase
      .from('case_billing_items')
      .update({ is_addon_station_line: true })
      .eq('id', created.id)
    if (markError) console.warn('[AddonStationBilling] Kunde inte sätta tilläggsradsmarkör:', markError)

    // Automatiska interna kostnader (artikelrader) — bara vid nyskapande
    const defaultArticles = await this.getDefaultArticles(service.id)
    for (const da of defaultArticles) {
      try {
        await CaseBillingService.addArticleToCase({
          case_id: caseId,
          case_type: 'contract',
          customer_id: customerId,
          article_id: da.article_id,
          article_name: da.article?.name || 'Artikel',
          quantity: quantity * da.quantity_per_unit,
          unit_price: da.article?.default_price ?? 0,
          added_by_technician_id: technicianId || undefined,
          added_by_technician_name: technicianName || undefined,
          notes: 'Automatisk intern kostnad (tilläggsstationer)'
        })
      } catch (err) {
        console.error('[AddonStationBilling] Kunde inte skapa intern kostnadsrad:', err)
      }
    }

    return { outcome: 'created', quantity, unitPrice, priceMissing: unitPrice === 0 }
  }

  /**
   * Bakgrundssynk av tilläggsstationsraden på öppet etableringsärende.
   * Hela synken (ärendeuppslag + räkning + upsert) körs i SECURITY DEFINER-
   * RPC:n sync_addon_station_line:
   * - fungerar även för vikarier som inte kan läsa ärendet (cases-RLS)
   * - kan inte skapa dubbelrader (partiellt unikt index + ON CONFLICT)
   * - synkar antal även NER (0-total ⇒ ingen faktura)
   * - rör ALDRIG Etableringskostnad-raden (egen rad med markörkolumn)
   * Klienten bidrar bara med prisuppslaget (fungerar för alla roller via
   * prislist-RPC:n). Får aldrig störa placeringsflödet — sväljer fel.
   */
  static async syncAddonEstablishmentLine(
    customerId: string,
    technicianId?: string | null,
    technicianName?: string | null
  ): Promise<{ found: boolean; count?: number; row_id?: string | null; open_count?: number; already_billed?: boolean } | null> {
    try {
      const service = await this.getAddonStationService()
      let unitPrice: number | null = null
      if (service) {
        const effective = await PriceListService.getEffectiveServicePrice(service.id, customerId)
        unitPrice = effective?.price ?? service.base_price ?? null
      }

      const { data, error } = await supabase.rpc('sync_addon_station_line', {
        p_customer_id: customerId,
        p_unit_price: unitPrice,
        p_technician_id: technicianId ?? null,
        p_technician_name: technicianName ?? null
      })
      if (error) {
        console.warn('[AddonStationBilling] sync_addon_station_line fel:', error)
        return null
      }
      return data as { found: boolean; count?: number; row_id?: string | null; open_count?: number; already_billed?: boolean }
    } catch (err) {
      console.warn('[AddonStationBilling] Bakgrundssynk av tilläggsrad misslyckades:', err)
      return null
    }
  }

  /**
   * Vikarie-skydd: tekniker-RLS kräver att teknikern är tilldelad ärendet för
   * att kunna LÄSA tillbaka contract_billing_items (technician_owns_case).
   * Sätter teknikern som sekundär/tertiär om hen inte redan är tilldelad.
   */
  /** Teknikerns namn i technicians-tabellen, null om det saknas. */
  static async technicianNameById(technicianId: string | null | undefined): Promise<string | null> {
    if (!technicianId) return null
    const { data } = await supabase.from('technicians').select('name').eq('id', technicianId).maybeSingle()
    return cleanTechnicianName((data as { name?: string | null } | null)?.name)
  }

  /**
   * Besökets tekniker i rollordning: ärendets primär-, sekundär- och
   * tertiärtekniker med namn ur technicians-tabellen (ärendets namnfält som
   * reserv). Den som stänger ärendet läggs till om hen inte står på ärendet
   * (vikarie som RLS hindrade från att tilldelas). E-postadresser blir
   * aldrig namn.
   */
  static async resolveVisitTechnicians(
    caseId: string,
    performerId: string | null,
    performerName: string | null
  ): Promise<Array<{ id: string | null; name: string; role: 'primary' | 'secondary' | 'tertiary' }>> {
    const { data: c } = await supabase
      .from('cases')
      .select('primary_technician_id, primary_technician_name, secondary_technician_id, secondary_technician_name, tertiary_technician_id, tertiary_technician_name')
      .eq('id', caseId)
      .maybeSingle()
    const row = (c ?? {}) as Record<string, string | null>
    const slots: Array<{ id: string | null; name: string | null }> = [
      { id: row.primary_technician_id ?? null, name: row.primary_technician_name ?? null },
      { id: row.secondary_technician_id ?? null, name: row.secondary_technician_name ?? null },
      { id: row.tertiary_technician_id ?? null, name: row.tertiary_technician_name ?? null },
    ].filter((s) => s.id || cleanTechnicianName(s.name))
    if (performerId && !slots.some((s) => s.id === performerId)) {
      slots.push({ id: performerId, name: performerName })
    }
    const ids = [...new Set(slots.map((s) => s.id).filter((x): x is string => !!x))]
    const names = new Map<string, string>()
    if (ids.length > 0) {
      const { data: techs } = await supabase.from('technicians').select('id, name').in('id', ids)
      for (const t of (techs ?? []) as Array<{ id: string; name: string | null }>) {
        const n = cleanTechnicianName(t.name)
        if (n) names.set(t.id, n)
      }
    }
    const roles = ['primary', 'secondary', 'tertiary'] as const
    const team: Array<{ id: string | null; name: string; role: 'primary' | 'secondary' | 'tertiary' }> = []
    for (const s of slots) {
      const name = (s.id ? names.get(s.id) : null) ?? cleanTechnicianName(s.name)
      if (!name || team.some((t) => (s.id && t.id === s.id) || t.name === name)) continue
      team.push({ id: s.id, name, role: roles[Math.min(team.length, 2)] })
    }
    return team
  }

  static async ensureTechnicianOnCase(
    caseId: string,
    technicianId: string,
    technicianName?: string | null
  ): Promise<void> {
    const { data: caseRow, error } = await supabase
      .from('cases')
      .select('id, primary_technician_id, secondary_technician_id, tertiary_technician_id')
      .eq('id', caseId)
      .maybeSingle()

    if (error || !caseRow) return

    const assigned = [
      caseRow.primary_technician_id,
      caseRow.secondary_technician_id,
      caseRow.tertiary_technician_id
    ].filter(Boolean)

    if (assigned.includes(technicianId)) return

    // Namnet ur technicians-tabellen, aldrig ett e-postnamn från profilen
    technicianName = (await this.technicianNameById(technicianId)) ?? cleanTechnicianName(technicianName)

    const update: Record<string, unknown> = {}
    if (!caseRow.secondary_technician_id) {
      update.secondary_technician_id = technicianId
      if (technicianName) update.secondary_technician_name = technicianName
    } else if (!caseRow.tertiary_technician_id) {
      update.tertiary_technician_id = technicianId
      if (technicianName) update.tertiary_technician_name = technicianName
    } else {
      return // Alla platser upptagna — läs-tillbakafallet fångas av felhanteringen
    }

    // OBS: cases-RLS (cases_update_scoped) kräver att teknikern redan är
    // tilldelad för att få uppdatera — en otilldelad vikarie får tyst
    // 0-radersvar här. Då felar fakturagenereringen senare med tydlig toast
    // (raderna ligger kvar ofakturerade, inget tyst intäktstapp). Riktig
    // lösning kräver SECURITY DEFINER-RPC — se docs/tillaggsstationer-plan.md.
    const { data: updatedRows, error: updError } = await supabase
      .from('cases')
      .update(update)
      .eq('id', caseId)
      .select('id')
    if (updError || !updatedRows || updatedRows.length === 0) {
      console.warn('[AddonStationBilling] Kunde inte tilldela tekniker på ärendet (RLS eller fel):', updError)
    }
  }

  /**
   * Delad avslutskedja för avtalsärendens fakturering utanför EditContractCaseModal:
   * besökssnapshot → ad-hoc-fakturarader → faktura. Används av kontrollrundeavslut
   * (StationInspectionModule) och etableringsavslut (TechnicianEquipment).
   *
   * - Skapar INGEN provision (beslut: provision kryssas alltid i manuellt).
   * - Hoppar över fakturagenerering när fakturerbar total är 0 (beslut:
   *   0-rader är synligt underlag, inte faktura).
   * - Anroparen ansvarar för att status/completed_date redan är satta och för
   *   att köra denna i try/catch — fel här får aldrig blockera avslutet.
   */
  static async completeContractCaseBilling(params: {
    caseId: string
    customerId: string
    technicianId?: string | null
    technicianName?: string | null
    workPerformed?: string | null
  }): Promise<CompleteBillingResult> {
    const { caseId, customerId, technicianId, technicianName, workPerformed } = params

    // Vikarie-skydd före allt annat (påverkar RLS-läsbarhet i kedjan)
    if (technicianId) {
      await this.ensureTechnicianOnCase(caseId, technicianId, technicianName)
    }

    // Tilläggsstationer på avtal som beslutas direkt: servern beslutar och
    // skapar glappfakturan (alternativ B, teknikern saknar skrivrätt för det)
    void AddonAutoDecisionService.requestForCase(caseId)

    // Finns något att fakturera? Rader med total 0 räknas som underlag, inte faktura.
    const pendingItems = await CaseBillingService.getCaseBillingItems(caseId, 'contract')
    const serviceItems = pendingItems.filter(i => i.item_type === 'service')
    const billableTotal = serviceItems.reduce((sum, i) => sum + (i.total_price || 0), 0)

    if (serviceItems.length === 0 || billableTotal <= 0) {
      return { itemsCreated: 0, totalAmount: 0, skippedZeroTotal: billableTotal <= 0 && serviceItems.length > 0 }
    }

    // Besökets tekniker: namnen ur technicians-tabellen (eller ärendets
    // namnfält), aldrig anroparens profilnamn som kan vara en e-postadress.
    // Andra- och tredjeteknikern på ärendet följer med i snapshoten.
    const team = await this.resolveVisitTechnicians(caseId, technicianId ?? null, technicianName ?? null)

    // Besökssnapshot måste finnas INNAN fakturering (stämplar visit_id på raderna).
    // RPC:n är idempotent (ett slutbesök per ärende).
    const visit = await VisitService.createVisitSnapshot({
      caseId,
      caseType: 'contract',
      source: 'completion',
      isFinal: true,
      customerId,
      visitDate: toLocalISOStringWithOffset(new Date()),
      technicianId: team[0]?.id ?? technicianId ?? null,
      technicianName: team[0]?.name ?? undefined,
      technicians: team.length > 0 ? team : undefined,
      workPerformed: workPerformed ?? undefined
    })
    if (!visit) {
      console.warn('[AddonStationBilling] Besökssnapshot kunde inte skapas — fakturering fortsätter utan besökskoppling')
    }

    const result = await ContractBillingService.createAdHocItemsFromCase(
      caseId,
      customerId,
      new Date()
    )

    return {
      itemsCreated: result.created,
      totalAmount: result.totalAmount,
      invoiceError: result.invoiceError ?? null,
      skippedZeroTotal: false
    }
  }
}
