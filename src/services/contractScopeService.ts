// src/services/contractScopeService.ts
// Skrivväg för avtalens omfattning (contract_sites) och avtalets prislista.
// Används av Avtalskartan på kundsidan. Historik bevaras alltid: en täckning
// avslutas genom att active_to sätts — rader raderas aldrig.

import { supabase } from '../lib/supabase'
import { toLocalISOStringWithOffset } from '../utils/dateHelpers'
import { isLiveContract, isImportedContractRow, type ContractLifecycleFields } from '../utils/contractLifecycle'
import { customersCoveredByContract, resolveContractCandidates } from './contractResolver'
import { ContractInvoiceGenerator } from './contractInvoiceGenerator'
import { cancelVisitsAfterEnd, restoreVisitsAfterEnd } from './terminationVisits'
import { ContractService } from './contractService'
import { describePlanChange, type PlanChangePreview, type PreviewExistingInvoice } from '../shared/contractAnchorPreview'
import { materializedBillingFrequency } from '../shared/billingFrequencyDefault'
import { buildCustomerMirrorPatch } from '../shared/customerMirrorPatch'
import type { ContractWithBilling } from '../types/database'
import { loadPremiumSteps } from '../shared/contractIndexLoader'
import { addMonthsClampedIso } from '../shared/contractPeriods'
import type { IndexStepLike } from '../shared/contractIndexation'
import type { DraftSyncResult } from './contractDraftSync'

export interface ScopeRow {
  id: string
  contract_id: string
  customer_id: string
  active_from: string | null
  active_to: string | null
  note: string | null
}

/** Avtalsrad med de fält speglingen till kundraden behöver. */
type LiveContractRow = ContractLifecycleFields & {
  id: string
  annual_value: number | string | null
  billing_frequency: string | null
  billing_anchor_month: number | null
  contract_start_date: string | null
  contract_end_date: string | null
  notice_period_months: number | null
  template_id: string | null
  oneflow_contract_id: string | null
  display_order: number | null
  price_list_id?: string | null
}

export type ContractEventType =
  | 'price_list'
  | 'scope_mode'
  | 'note'
  | 'billing'
  | 'indexation'
  | 'renewal'
  | 'other'

export interface ContractEventRow {
  id: string
  contract_id: string
  event_type: ContractEventType
  title: string
  detail: string | null
  occurred_at: string
  created_by_name: string | null
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Namnet på inloggad admin — används som signatur på loggade händelser */
async function currentUserName(): Promise<string | null> {
  try {
    const { data: auth } = await supabase.auth.getUser()
    if (!auth?.user) return null
    const { data: profile } = await supabase
      .from('profiles')
      .select('display_name, email')
      .eq('user_id', auth.user.id)
      .maybeSingle()
    return profile?.display_name || profile?.email || auth.user.email || null
  } catch {
    return null
  }
}

/**
 * Inloggad användares behörighet mot premietrappan, samma regel som
 * databasens premium_events_is_office/premium_events_is_admin
 * (20261202_premietrappa_behorighet.sql): kontor = is_admin, is_koordinator
 * eller roll admin/koordinator/säljare; admin = is_admin eller roll admin.
 */
export async function currentPremiumRole(): Promise<{ office: boolean; admin: boolean }> {
  try {
    const { data: auth } = await supabase.auth.getUser()
    if (!auth?.user) return { office: false, admin: false }
    const { data } = await supabase
      .from('profiles')
      .select('role, is_admin, is_koordinator')
      .eq('user_id', auth.user.id)
      .maybeSingle()
    const p = data as { role?: string | null; is_admin?: boolean | null; is_koordinator?: boolean | null } | null
    const admin = p?.is_admin === true || p?.role === 'admin'
    const office = admin || p?.is_koordinator === true || p?.role === 'koordinator' || p?.role === 'säljare'
    return { office, admin }
  } catch {
    return { office: false, admin: false }
  }
}

/**
 * Utkasten i fas (3.134): premietrappan som den ligger före en ändring, per
 * avtal. Underlaget för "planen före ändringen" när utkasten räknas om.
 * Fel ger en tom karta (utkast utan signatur lämnas då hellre än skrivs över).
 */
async function premiumStepsBefore(contractIds: ReadonlyArray<string>): Promise<Map<string, IndexStepLike[]>> {
  const out = new Map<string, IndexStepLike[]>()
  for (const id of [...new Set(contractIds.filter(Boolean))]) {
    try {
      out.set(id, await loadPremiumSteps(supabase, id))
    } catch (err) {
      console.warn('[ContractScopeService] Premietrappan kunde inte läsas före ändringen:', err)
    }
  }
  return out
}

/**
 * Räknar om avtalens orörda utkast efter en sparad prisändring
 * (ContractDraftSync.syncSafely). Kastar aldrig: fel följer med i resultatet.
 * Dynamisk import: contractDraftSync importerar contractIndexService och
 * contractInvoiceGenerator, som i sin tur importerar den här filen.
 */
async function syncDraftsAfterPremiumChange(
  contractIds: ReadonlyArray<string>,
  reason: string,
  before: ReadonlyMap<string, IndexStepLike[]>
): Promise<DraftSyncResult> {
  const { ContractDraftSync } = await import('./contractDraftSync')
  return ContractDraftSync.syncSafely(contractIds, { reason, baselineStepsByContract: before })
}

/** Felet när någon annan än admin indexerar för hand eller lägger steg i trappan. */
export const PREMIUM_STEP_ADMIN_ONLY = 'Bara administratörer kan indexera eller lägga steg i premietrappan'

/** Kastar PREMIUM_STEP_ADMIN_ONLY om inloggad användare inte är admin. */
async function requirePremiumAdmin(): Promise<void> {
  if (!(await currentPremiumRole()).admin) throw new Error(PREMIUM_STEP_ADMIN_ONLY)
}

/** Ett steg i premietrappan som en människa väljer (addPremiumEvent). */
export interface ManualPremiumStepInput {
  eventType: 'step_up' | 'indexation' | 'adjustment' | 'addition'
  effectiveFrom: string
  annualValue: number
  note?: string | null
  /** Indexjusteringens procent (textraden "Prisjustering p % från datum" på fakturan) */
  percent?: number | null
}

export class ContractScopeService {
  /** Aktiva/framtida täckningsrader för ett avtal (active_to saknas eller framtida) */
  static async getActiveScope(contractId: string): Promise<ScopeRow[]> {
    const { data, error } = await supabase
      .from('contract_sites')
      .select('id, contract_id, customer_id, active_from, active_to, note')
      .eq('contract_id', contractId)
      .order('active_from', { ascending: true })
    if (error) throw new Error(`Kunde inte hämta omfattning: ${error.message}`)
    const key = todayKey()
    return ((data ?? []) as ScopeRow[]).filter((r) => !r.active_to || r.active_to >= key)
  }

  /**
   * Skriv in en enhet i avtalets omfattning.
   * Skyddar mot dubbletter: finns redan en rad utan active_to (eller med
   * framtida active_to) för samma avtal+enhet görs ingenting.
   *
   * VIKTIGT: unique-constraintet contract_sites_contract_id_customer_id_key
   * har INGEN datumdimension — ett avtal+enhet kan bara ha EN rad totalt.
   * En AVSLUTAD täckning (active_to i det förflutna) blockerar därför en ny
   * insert med "duplicate key". Den raden återupplivas i stället: samma rad
   * får nytt active_from och active_to nollställs.
   */
  static async addSite(
    contractId: string,
    customerId: string,
    activeFrom: string,
    note?: string
  ): Promise<ScopeRow> {
    const { data: existing, error: readError } = await supabase
      .from('contract_sites')
      .select('id, active_to')
      .eq('contract_id', contractId)
      .eq('customer_id', customerId)
    if (readError) throw new Error(`Kunde inte kontrollera omfattningen: ${readError.message}`)
    const key = todayKey()
    const active = (existing ?? []).find((r) => !r.active_to || r.active_to >= key)
    if (active) throw new Error('Enheten står redan i avtalets omfattning')

    // Avslutad täckning finns kvar → öppna den igen i stället för att insert:a
    const closed = (existing ?? [])[0]
    if (closed) {
      const { data, error } = await supabase
        .from('contract_sites')
        .update({ active_from: activeFrom, active_to: null, note: note ?? null })
        .eq('id', closed.id)
        .select('id, contract_id, customer_id, active_from, active_to, note')
        .single()
      if (error || !data)
        throw new Error(`Kunde inte öppna täckningen igen: ${error?.message ?? 'okänt fel'}`)
      return data as ScopeRow
    }

    const { data, error } = await supabase
      .from('contract_sites')
      .insert({
        contract_id: contractId,
        customer_id: customerId,
        active_from: activeFrom,
        note: note ?? null,
      })
      .select('id, contract_id, customer_id, active_from, active_to, note')
      .single()
    if (error || !data) throw new Error(`Kunde inte skriva in enheten: ${error?.message ?? 'okänt fel'}`)
    return data as ScopeRow
  }

  /** Avsluta en täckningsrad (active_to sätts — historiken behålls) */
  static async endSite(scopeRowId: string, activeTo: string, note?: string): Promise<void> {
    const update: { active_to: string; note?: string } = { active_to: activeTo }
    if (note) update.note = note
    const { data, error } = await supabase
      .from('contract_sites')
      .update(update)
      .eq('id', scopeRowId)
      .select('id')
    if (error) throw new Error(`Kunde inte avsluta täckningen: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Täckningsraden kunde inte uppdateras (0 rader)')
  }

  /**
   * Flytta en enhet mellan två avtal: gamla raden får active_to = flyttdatumet,
   * nya avtalet får en ny rad med active_from = samma datum.
   */
  static async moveSite(
    fromScopeRowId: string,
    toContractId: string,
    customerId: string,
    effectiveDate: string
  ): Promise<void> {
    // Skriv nya raden först — misslyckas den lämnas gamla täckningen orörd
    await this.addSite(toContractId, customerId, effectiveDate, 'Flyttad från annat avtal')
    await this.endSite(fromScopeRowId, effectiveDate, 'Flyttad till annat avtal')
  }

  /**
   * "Hela verksamheten": skriv in alla angivna enheter som saknar aktiv
   * täckning i avtalet. Returnerar antal tillagda.
   */
  static async coverAll(contractId: string, customerIds: string[], activeFrom: string): Promise<number> {
    if (customerIds.length === 0) return 0
    const scope = await this.getActiveScope(contractId)
    const covered = new Set(scope.map((r) => r.customer_id))
    const missing = customerIds.filter((id) => !covered.has(id))
    if (missing.length === 0) return 0

    // Samma constraint-fälla som i addSite: enheter med en AVSLUTAD täckning
    // har redan en rad och måste uppdateras, inte insert:as.
    const { data: closedRows } = await supabase
      .from('contract_sites')
      .select('id, customer_id')
      .eq('contract_id', contractId)
      .in('customer_id', missing)
    const closedByCustomer = new Map((closedRows ?? []).map((r) => [r.customer_id as string, r.id as string]))

    const toInsert = missing.filter((id) => !closedByCustomer.has(id))
    if (toInsert.length > 0) {
      const { error } = await supabase.from('contract_sites').insert(
        toInsert.map((customerId) => ({
          contract_id: contractId,
          customer_id: customerId,
          active_from: activeFrom,
          note: 'Hela verksamheten',
        }))
      )
      if (error) throw new Error(`Kunde inte skriva in enheterna: ${error.message}`)
    }
    for (const rowId of closedByCustomer.values()) {
      const { error } = await supabase
        .from('contract_sites')
        .update({ active_from: activeFrom, active_to: null, note: 'Hela verksamheten' })
        .eq('id', rowId)
      if (error) throw new Error(`Kunde inte öppna täckningen igen: ${error.message}`)
    }
    return missing.length
  }

  /**
   * Spegla avtalsfält till kundraden avtalet bor på, så att avtalskartan och
   * kundens inställningar (t.ex. BillingSettingsModal) visar samma sak.
   * Bara levande avtal speglar — historiska avtal får inte skriva över
   * kundens inställningar. Fel sväljs: speglingen får aldrig fälla
   * avtalsändringen den hänger på.
   */
  private static async mirrorToCustomerRow(
    contract: { customer_id: string | null; status: string | null },
    patch: Record<string, string | null>
  ): Promise<void> {
    try {
      if (!contract.customer_id) return
      if (contract.status !== 'active' && contract.status !== 'signed') return
      const { error } = await supabase
        .from('customers')
        .update(patch)
        .eq('id', contract.customer_id)
      if (error) console.error('Kunde inte spegla avtalsfält till kundraden:', error.message)
    } catch (err) {
      console.error('Kunde inte spegla avtalsfält till kundraden:', err)
    }
  }

  /**
   * Sätt (eller rensa) avtalets prislista — styr avrops-/tilläggspriser per
   * ärende. Loggas i contract_events så bytet syns i avtalets tidslinje.
   * Kundradens price_list_id speglas från avtalen (mirrorSharedFields), även
   * vid borttagning: avtalskartan är enda vägen att sätta kundens prislista.
   */
  static async setPriceList(
    contractId: string,
    priceListId: string | null,
    names?: { from: string | null; to: string | null }
  ): Promise<void> {
    const { data, error } = await supabase
      .from('contracts')
      .update({ price_list_id: priceListId })
      .eq('id', contractId)
      .select('id, customer_id, status')
    if (error) throw new Error(`Kunde inte byta prislista: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    if (data[0].customer_id) {
      await this.mirrorSharedFields(data[0].customer_id, { allowClearPriceList: priceListId == null })
    }

    const to = names?.to
    const from = names?.from
    await this.logEvent(contractId, {
      event_type: 'price_list',
      title: priceListId ? 'Prislista ändrad' : 'Prislista borttagen',
      detail: priceListId
        ? from
          ? `${from} → ${to ?? 'ny prislista'}`
          : `${to ?? 'Ny prislista'} vald`
        : `${from ?? 'Prislistan'} togs bort — kundens prislista gäller`,
      metadata: { from_price_list_id: null, to_price_list_id: priceListId },
    })
  }

  /**
   * Omfattningsläge: true = avtalet täcker alla enheter under huvudkontoret,
   * även enheter som skapas senare. Loggas i tidslinjen.
   */
  static async setCoversAllSites(contractId: string, coversAll: boolean): Promise<void> {
    const { data, error } = await supabase
      .from('contracts')
      .update({ covers_all_sites: coversAll })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte ändra omfattningsläget: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    await this.logEvent(contractId, {
      event_type: 'scope_mode',
      title: coversAll ? 'Omfattar hela verksamheten' : 'Omfattning styrs per enhet',
      detail: coversAll
        ? 'Avtalet täcker alla nuvarande enheter och enheter som tillkommer senare'
        : 'Avtalet täcker bara de enheter som står i § 1 Omfattning',
    })
  }

  /**
   * Materialisera kundradens avtalsdata till en riktig contracts-rad.
   *
   * ~95 importerade kunder har premie, datum och uppsägningstid direkt på
   * customers-raden men ingen contracts-rad alls. Kundsidan visar dem via en
   * syntetisk "kundrads"-fallback, men den kan inte bära omfattning, prislista
   * eller avtalsinnehåll. Detta skapar det riktiga avtalet med kundradens data
   * som utgångspunkt.
   *
   * Till skillnad från ImportedCustomerContractService.getOrCreateContract
   * sätts INTE template_id='imported' — raden ska räknas som ett fullvärdigt
   * avtal i Avtalskartan, inte som importrest.
   */
  static async createFromCustomerRow(
    customerId: string,
    label?: string,
    /**
     * Importrest/kundkortsavtal som det nya avtalet ersätter. Historiken
     * (fakturarader, ärenden, avtalsinnehåll, besök) flyttas över och den
     * gamla raden markeras som ersatt — annars ligger två avtal kvar och
     * dubbelräknas, och historiken blir kvar på en rad ingen ser.
     */
    replacesContractId?: string | null
  ): Promise<string> {
    // Explicit typ: den konkatenerade select-strängen bryter Supabase-klientens
    // typinferens, så raden kommer tillbaka otypad.
    type CustomerRow = {
      company_name: string | null
      organization_number: string | null
      contact_email: string | null
      contact_person: string | null
      contact_address: string | null
      annual_value: number | null
      contract_type: string | null
      contract_start_date: string | null
      contract_end_date: string | null
      contract_length: string | null
      billing_frequency: string | null
      billing_anchor_month: number | null
      notice_period_months: number | null
      agreement_text: string | null
      price_list_id: string | null
      billing_email: string | null
      billing_address: string | null
    }

    const { data, error: readError } = await supabase
      .from('customers')
      .select(
        'company_name, organization_number, contact_email, contact_person, contact_address, ' +
          'annual_value, contract_type, contract_start_date, contract_end_date, contract_length, ' +
          'billing_frequency, billing_anchor_month, notice_period_months, agreement_text, price_list_id, billing_email, billing_address'
      )
      .eq('id', customerId)
      .single()
    if (readError || !data) {
      throw new Error(`Kunde inte läsa kunden: ${readError?.message ?? 'okänt fel'}`)
    }
    const customer = data as unknown as CustomerRow

    // Kundradens avtalsfält beskriver kundens FÖRSTA avtal. Har kunden redan
    // levande avtal är raden en spegling av dem (annual_value = summan), och
    // ett andra avtal ska då börja tomt i stället för att ärva fel belopp,
    // fel slutdatum och fel uppsägningstid.
    const hasOtherLive = (await this.liveContractsOnCustomer(customerId)).length > 0
    const annual = hasOtherLive ? 0 : Number(customer.annual_value ?? 0)
    // Intervallet ärvs inte blint (steg 13): kundradens gamla standard var ett
    // tyst månadsvis, och så fick Falu månadsfakturering. Regeln ligger i
    // materializedBillingFrequency; ärvt värde ber om kontroll på avtalet.
    const frequency = hasOtherLive
      ? { value: null, needsCheck: false }
      : materializedBillingFrequency({
          customerFrequency: customer.billing_frequency,
          annualValue: annual,
          contractType: label || customer.contract_type,
        })
    const nextOrder = await this.nextDisplayOrder(customerId)
    const { data: created, error } = await supabase
      .from('contracts')
      .insert({
        customer_id: customerId,
        // oneflow_contract_id är NOT NULL + unikt. Avtalet kommer inte från
        // Oneflow, så vi sätter ett spårbart eget id. Prefixet får INTE vara
        // 'imported-' — då skulle Avtalskartan filtrera bort raden som importrest.
        oneflow_contract_id: `local-${crypto.randomUUID()}`,
        // NOT NULL. Annars Oneflow-mallens id — 'local' markerar avtal skapade
        // i portalen. INTE 'imported' (filtreras bort som importrest).
        template_id: 'local',
        source_type: 'manual',
        type: 'contract',
        status: 'active',
        label: label || customer.contract_type || 'Avtal',
        contract_type: customer.contract_type ?? null,
        company_name: customer.company_name ?? null,
        organization_number: customer.organization_number ?? null,
        contact_email: customer.contact_email ?? null,
        contact_person: customer.contact_person ?? null,
        contact_address: customer.contact_address ?? null,
        billing_email: customer.billing_email ?? null,
        billing_address: customer.billing_address ?? null,
        annual_value: annual > 0 ? annual : null,
        total_value: annual > 0 ? annual : null,
        billing_frequency: frequency.value,
        billing_frequency_needs_check: frequency.needsCheck,
        billing_anchor_month: hasOtherLive ? null : (customer.billing_anchor_month ?? null),
        contract_start_date: hasOtherLive ? null : (customer.contract_start_date ?? null),
        contract_end_date: hasOtherLive ? null : (customer.contract_end_date ?? null),
        start_date: hasOtherLive ? null : (customer.contract_start_date ?? null),
        contract_length: hasOtherLive ? null : (customer.contract_length ?? null),
        notice_period_months: hasOtherLive ? null : (customer.notice_period_months ?? null),
        agreement_text: hasOtherLive ? null : (customer.agreement_text ?? null),
        price_list_id: customer.price_list_id ?? null,
        display_order: nextOrder,
      })
      .select('id')
      .single()
    if (error || !created) throw new Error(`Kunde inte skapa avtalet: ${error?.message ?? 'okänt fel'}`)

    // Ärv historiken FÖRST från avtalet som ersätts (importrest med riktig
    // data). Skapas premiestartpunkten före arvet kan avtalet få två identiska
    // startpunkter — den vi skriver och den som följer med raden vi ersätter.
    let inherited = 0
    if (replacesContractId && !replacesContractId.startsWith('kundrad-')) {
      inherited = await this.inheritHistory(replacesContractId, created.id)
    }

    // Premietrappans startpunkt så tidslinjen och årsvärdet stämmer direkt —
    // bara om arvet inte redan gav avtalet en.
    if (annual > 0 && customer.contract_start_date) {
      const { data: existingStart } = await supabase
        .from('contract_premium_events')
        .select('id')
        .eq('contract_id', created.id)
        .eq('event_type', 'start')
        .limit(1)
      if (!existingStart || existingStart.length === 0) {
        await supabase.from('contract_premium_events').insert({
          contract_id: created.id,
          effective_from: customer.contract_start_date,
          annual_value: annual,
          event_type: 'start',
          source: 'karta',
          note: 'Skapat från kundkortets avtalsdata',
        })
      }
    }

    await this.logEvent(created.id, {
      event_type: 'other',
      title: 'Avtalet skapat',
      detail:
        inherited > 0
          ? `Materialiserat från kundkortet · ${inherited} historikrader överförda från tidigare avtalsrad`
          : 'Materialiserat från kundkortets avtalsdata',
    })

    return created.id
  }

  /**
   * Skapa ett riktigt avtal från en IMPORTREST, med importrestens egen data
   * (belopp, datum, avtalstext) i stället för kundkortets.
   *
   * Kunder med flera avtal över tid har en importrest per avtal — kundkortet
   * bär bara ett av dem. Utan detta går det inte att bygga upp historiken rätt.
   */
  static async createFromImportedContract(importedContractId: string, label?: string): Promise<string> {
    type ImportedRow = {
      customer_id: string
      label: string | null
      contract_type: string | null
      company_name: string | null
      organization_number: string | null
      contact_person: string | null
      contact_email: string | null
      contact_phone: string | null
      contact_address: string | null
      billing_email: string | null
      billing_address: string | null
      annual_value: number | null
      total_value: number | null
      billing_frequency: string | null
      contract_start_date: string | null
      contract_end_date: string | null
      start_date: string | null
      contract_length: string | null
      notice_period_months: number | null
      agreement_text: string | null
      price_list_id: string | null
      begone_employee_name: string | null
      begone_employee_email: string | null
      signed_at: string | null
      visit_frequency: string | null
      visits_per_year: number | null
    }

    const { data: src, error: readError } = await supabase
      .from('contracts')
      .select(
        'customer_id, label, contract_type, company_name, organization_number, contact_person, ' +
          'contact_email, contact_phone, contact_address, billing_email, billing_address, ' +
          'annual_value, total_value, billing_frequency, contract_start_date, contract_end_date, ' +
          'start_date, contract_length, notice_period_months, agreement_text, price_list_id, ' +
          'begone_employee_name, begone_employee_email, signed_at, visit_frequency, visits_per_year'
      )
      .eq('id', importedContractId)
      .single()
    if (readError || !src) {
      throw new Error(`Kunde inte läsa avtalsraden: ${readError?.message ?? 'okänt fel'}`)
    }
    const row = src as unknown as ImportedRow

    const { data: created, error } = await supabase
      .from('contracts')
      .insert({
        customer_id: row.customer_id,
        oneflow_contract_id: `local-${crypto.randomUUID()}`,
        template_id: 'local',
        source_type: 'manual',
        type: 'contract',
        status: 'active',
        label: label || row.label || row.contract_type || 'Avtal',
        contract_type: row.contract_type,
        company_name: row.company_name,
        organization_number: row.organization_number,
        contact_person: row.contact_person,
        contact_email: row.contact_email,
        contact_phone: row.contact_phone,
        contact_address: row.contact_address,
        billing_email: row.billing_email,
        billing_address: row.billing_address,
        annual_value: row.annual_value,
        total_value: row.total_value ?? row.annual_value,
        billing_frequency: row.billing_frequency,
        contract_start_date: row.contract_start_date ?? row.start_date,
        contract_end_date: row.contract_end_date,
        start_date: row.start_date ?? row.contract_start_date,
        contract_length: row.contract_length,
        notice_period_months: row.notice_period_months,
        agreement_text: row.agreement_text,
        price_list_id: row.price_list_id,
        begone_employee_name: row.begone_employee_name,
        begone_employee_email: row.begone_employee_email,
        signed_at: row.signed_at,
        visit_frequency: row.visit_frequency,
        visits_per_year: row.visits_per_year,
      })
      .select('id')
      .single()
    if (error || !created) throw new Error(`Kunde inte skapa avtalet: ${error?.message ?? 'okänt fel'}`)

    // Arvet FÖRST: importresten kan redan bära en premiestartpunkt (t.ex. från
    // backfyllningen av signerade Oneflow-avtal). Skapades vår egen dessförinnan
    // fick avtalet två identiska startpunkter och premietrappan visade varje
    // steg dubbelt.
    const inherited = await this.inheritHistory(importedContractId, created.id)

    const annual = Number(row.annual_value ?? 0)
    const startDate = row.contract_start_date ?? row.start_date
    if (annual > 0 && startDate) {
      const { data: existing } = await supabase
        .from('contract_premium_events')
        .select('id')
        .eq('contract_id', created.id)
        .eq('event_type', 'start')
        .limit(1)
      if (!existing || existing.length === 0) {
        await supabase.from('contract_premium_events').insert({
          contract_id: created.id,
          effective_from: startDate,
          annual_value: annual,
          event_type: 'start',
          source: 'karta',
          note: 'Skapat från importerat avtal',
        })
      }
    }
    await this.logEvent(created.id, {
      event_type: 'other',
      title: 'Avtalet skapat',
      detail: `Från importerad avtalsrad${inherited > 0 ? ` · ${inherited} historikrader överförda` : ''}`,
    })

    return created.id
  }

  /**
   * Flytta historik från en gammal avtalsrad (importrest) till det nya avtalet
   * och markera den gamla som ersatt.
   *
   * Fakturarader, ärenden, avtalsinnehåll och kontrollbesök pekas om så att
   * allt hänger på det avtal som faktiskt visas. Den gamla raden raderas inte
   * — den behålls som spår med status 'ended' och en notering.
   *
   * Returnerar antalet överförda rader.
   */
  static async inheritHistory(fromContractId: string, toContractId: string): Promise<number> {
    let moved = 0
    const move = async (table: string, column: string) => {
      const { data, error } = await supabase
        .from(table)
        .update({ [column]: toContractId })
        .eq(column, fromContractId)
        .select('id')
      if (error) {
        console.error(`Kunde inte flytta ${table}:`, error.message)
        return
      }
      moved += data?.length ?? 0
    }

    await move('contract_billing_items', 'contract_id')
    await move('cases', 'contract_id')
    // Premietrappan flyttas i databasen (bara admin får ändra steg direkt)
    const { data: movedSteps, error: moveErr } = await supabase.rpc('premium_events_move', {
      p_from: fromContractId,
      p_to: toContractId,
    })
    if (moveErr) console.error('Kunde inte flytta contract_premium_events:', moveErr.message)
    else moved += Number(movedSteps ?? 0)
    await move('contract_sites', 'contract_id')
    await move('station_inspection_sessions', 'contract_id')
    await move('recurring_schedules', 'contract_id')
    // Avtalsinnehåll: case_billing_items använder avtalets id som case_id
    const { data: items } = await supabase
      .from('case_billing_items')
      .update({ case_id: toContractId })
      .eq('case_id', fromContractId)
      .eq('case_type', 'contract')
      .select('id')
    moved += items?.length ?? 0

    // Markera den gamla raden som ersatt så den försvinner ur aktiva vyer.
    // RPC:n sätter källan 'replaced' (spärren contracts_status_guard släpper
    // då igenom ett signerat/aktivt avtal), updated_at och en rad i
    // avtalsloggen. Migration 20261103_avtalsstatus_vakt.sql.
    const { error: replaceErr } = await supabase.rpc('contract_mark_replaced', {
      p_from: fromContractId,
      p_to: toContractId,
    })
    if (replaceErr) {
      console.error('Kunde inte markera den gamla avtalsraden som ersatt:', replaceErr.message)
    }

    return moved
  }

  /**
   * Radera ett avtal som skapats i portalen.
   *
   * Skyddar historiken: avtal med fakturerade rader, ärenden eller
   * kontrollbesök raderas ALDRIG — de måste sägas upp i stället. Endast
   * avtalets eget innehåll (tjänster/artiklar), omfattning, premietrappa och
   * händelselogg städas bort tillsammans med raden.
   */
  static async deleteContract(contractId: string): Promise<void> {
    // Blockera om avtalet bär historik som skulle gå förlorad
    const [billing, cases, sessions] = await Promise.all([
      supabase.from('contract_billing_items').select('id').eq('contract_id', contractId).limit(1),
      supabase.from('cases').select('id').eq('contract_id', contractId).limit(1),
      supabase.from('station_inspection_sessions').select('id').eq('contract_id', contractId).limit(1),
    ])
    if ((billing.data?.length ?? 0) > 0) {
      throw new Error('Avtalet har fakturarader och kan inte raderas — säg upp det i stället.')
    }
    if ((cases.data?.length ?? 0) > 0) {
      throw new Error('Avtalet har kopplade ärenden och kan inte raderas — säg upp det i stället.')
    }
    if ((sessions.data?.length ?? 0) > 0) {
      throw new Error('Avtalet har kontrollbesök och kan inte raderas — säg upp det i stället.')
    }

    // Städa beroenden i ordning (inga kaskader på dessa; premietrappan har kaskad)
    await supabase.from('case_billing_items').delete().eq('case_id', contractId).eq('case_type', 'contract')
    await supabase.from('contract_sites').delete().eq('contract_id', contractId)
    // Premietrappan följer med raden (ON DELETE CASCADE på contract_id)
    await supabase.from('recurring_schedules').update({ contract_id: null }).eq('contract_id', contractId)

    const { data, error } = await supabase.from('contracts').delete().eq('id', contractId).select('id, customer_id')
    if (error) throw new Error(`Kunde inte radera avtalet: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte raderas (0 rader)')

    // Kundradens årsvärde = summan av levande avtal; räkna om utan det raderade
    const customerId = (data[0] as { customer_id?: string | null }).customer_id
    if (customerId) await this.mirrorSharedFields(customerId)
  }

  /**
   * Besöksfrekvens enligt avtalet. Styr vad schemaläggaren föreslår och är
   * facit i uppföljningen. Avropsavtal har ingen frekvens → skicka null.
   */
  static async setVisitFrequency(
    contractId: string,
    frequency: string | null,
    visitsPerYear: number | null
  ): Promise<void> {
    const { data, error } = await supabase
      .from('contracts')
      .update({ visit_frequency: frequency, visits_per_year: visitsPerYear })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara besöksfrekvensen: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    await this.logEvent(contractId, {
      event_type: 'other',
      title: frequency ? 'Besöksfrekvens satt' : 'Besöksfrekvens borttagen',
      detail: frequency
        ? `${visitsPerYear ? `${visitsPerYear} besök/år` : frequency}`
        : 'Avtalet har ingen fast besöksfrekvens',
    })
  }

  /**
   * Avtalsobjektet: fritext som beskriver vad som ingår — antal stationer per
   * anläggning, besöksintervall, vad som täcks. Kommer från Oneflow-mallen vid
   * signering, men måste kunna fyllas i för hand på äldre och manuella avtal.
   */
  static async setAgreementText(contractId: string, text: string | null): Promise<void> {
    const value = text?.trim() ? text.trim() : null
    const { data, error } = await supabase
      .from('contracts')
      .update({ agreement_text: value })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara avtalsobjektet: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    await this.logEvent(contractId, {
      event_type: 'note',
      title: value ? 'Avtalsobjekt uppdaterat' : 'Avtalsobjekt borttaget',
    })
  }

  /**
   * Datum då kunden faktiskt signerade. Sätts av Oneflow vid signering, men
   * måste kunna fyllas i för avtal som lagts upp i efterhand — annars visar
   * tidslinjen dagen raden skapades i portalen som signeringsdatum.
   */
  /**
   * Sätt avtalets säljare — den som skrivit under för BeGone.
   *
   * Wizarden fyller alltid i fältet, men manuellt upplagda och importerade
   * avtal saknar det (0 av 5 portalskapade, 1 av 17 importerade). Signaturen
   * på avtalskortet faller då tillbaka på kundkortets säljare, vilket kan vara
   * fel person för just det avtalet.
   */
  static async setSalesPerson(contractId: string, name: string | null): Promise<void> {
    const clean = name?.trim() || null
    const { data, error } = await supabase
      .from('contracts')
      .update({ begone_employee_name: clean })
      .eq('id', contractId)
      .select('id, customer_id, status')
    if (error) throw new Error(`Kunde inte spara säljare: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    if (clean) await this.mirrorToCustomerRow(data[0], { sales_person: clean })

    await this.logEvent(contractId, {
      event_type: 'other',
      title: clean ? 'Säljare satt' : 'Säljare borttagen',
      detail: clean ?? undefined,
    })
  }

  /**
   * Kundansvarig för AVTALET. Speglas till kundraderna avtalet OMFATTAR
   * (raden det bor på + § 1-enheterna) — aldrig hela familjen: kunden kan ha
   * två avtal med olika kundansvariga för olika enheter. Omfattningen
   * beräknas av avtalskartan (covers_all_sites/contract_sites/enkelkundens
   * egen rad) och skickas in som coveredCustomerIds. Borttagning speglas
   * inte — ett annat avtal kan äga kundradens värde.
   */
  static async setAccountManager(
    contractId: string,
    name: string | null,
    email: string | null,
    coveredCustomerIds: string[]
  ): Promise<void> {
    const clean = name?.trim() || null
    const cleanEmail = clean ? email?.trim() || null : null
    const { data, error } = await supabase
      .from('contracts')
      .update({ account_manager_name: clean, account_manager_email: cleanEmail })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara kundansvarig: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    if (clean && coveredCustomerIds.length > 0) {
      const { error: mirrorError } = await supabase
        .from('customers')
        .update({ assigned_account_manager: clean, account_manager_email: cleanEmail })
        .in('id', coveredCustomerIds)
      if (mirrorError) {
        console.error('Kunde inte spegla kundansvarig till kundraderna:', mirrorError.message)
      }
    }

    await this.logEvent(contractId, {
      event_type: 'other',
      title: clean ? 'Kundansvarig satt' : 'Kundansvarig borttagen',
      detail: clean ?? undefined,
    })
  }

  static async setSignedAt(contractId: string, signedAt: string | null): Promise<void> {
    const { data, error } = await supabase
      .from('contracts')
      .update({ signed_at: signedAt })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara signeringsdatum: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    await this.logEvent(contractId, {
      event_type: 'other',
      title: signedAt ? 'Signeringsdatum satt' : 'Signeringsdatum borttaget',
      detail: signedAt ?? undefined,
    })
  }

  /**
   * Finns det något ANNAT avtal kvar som lever på kunden?
   *
   * Styr om kundraden ska nollas vid uppsägning. Säkerhetsdefault vid fel är
   * true = "rör inte kundfälten": att felaktigt tro att avtalet var det sista
   * skulle nolla kundens annual_value och slå ut faktureringen för avtal som
   * fortfarande gäller.
   */
  static async hasRemainingActiveContract(
    customerId: string,
    excludeContractId: string
  ): Promise<boolean> {
    try {
      const { data, error } = await supabase
        .from('contracts')
        .select('id, status, terminated_at, effective_end_date, contract_end_date')
        .eq('customer_id', customerId)
        .in('status', ['signed', 'active'])
        .neq('id', excludeContractId)
      if (error) {
        console.error('Kunde inte kontrollera kvarvarande avtal:', error.message)
        return true
      }
      return (data ?? []).some((c) => isLiveContract(c as ContractLifecycleFields))
    } catch (err) {
      console.error('Kunde inte kontrollera kvarvarande avtal:', err)
      return true
    }
  }

  /**
   * Pausa löpande scheman som hör till avtalet.
   *
   * TVÅSTEGSREGEL, därför att långt ifrån alla avtal finns som rader: hälften
   * av beståndet är PDF-avtal som aldrig funnits i något system, och de kunder
   * som saknar avtalsrad har scheman utan contract_id.
   *   1. Scheman med contract_id = avtalet → pausas direkt.
   *   2. Scheman UTAN contract_id på kundens rader → resolvern får avgöra om
   *      avtalet ändå gäller dem (via omfattning eller HK:s heltäckande avtal).
   * Träffar ingetdera lämnas schemat i fred — det tillhör en kund utan
   * registrerat avtal och ska fortsätta löpa.
   *
   * ALDRIG 'cancelled': den vägen är irreversibel och sätter kopplade ärenden
   * till 'Borttaget' (se recurringScheduleService.cancelRecurringSchedule).
   * 'paused' stoppar extend-recurring-schedules-cronen, som bara plockar
   * status='active', och går att ångra.
   */
  private static async pauseSchedulesForContract(
    contractId: string,
    customerId: string | null
  ): Promise<number> {
    let paused = 0
    try {
      // Steg 1: direkt kopplade scheman
      const { data: direct, error } = await supabase
        .from('recurring_schedules')
        .update({ status: 'paused', updated_at: new Date().toISOString() })
        .eq('contract_id', contractId)
        .eq('status', 'active')
        .select('id')
      if (error) console.error('Kunde inte pausa avtalets scheman:', error.message)
      paused += (direct ?? []).length

      if (!customerId) return paused

      // Steg 2: okopplade scheman på kundens familj — fråga resolvern
      const { data: family } = await supabase
        .from('customers')
        .select('id')
        .or(`id.eq.${customerId},parent_customer_id.eq.${customerId}`)
      const familyIds = ((family ?? []) as { id: string }[]).map((r) => r.id)
      if (familyIds.length === 0) return paused

      const { data: orphans } = await supabase
        .from('recurring_schedules')
        .select('id, customer_id')
        .in('customer_id', familyIds)
        .is('contract_id', null)
        .eq('status', 'active')
      const orphanRows = (orphans ?? []) as { id: string; customer_id: string }[]
      if (orphanRows.length === 0) return paused

      // Frågan är "omfattas schemat av DET HÄR avtalet?", inte "vilket avtal
      // hör kunden till?". En kund med flera avtal har inget entydigt svar på
      // den andra frågan, och då pausades bara det nyaste avtalets scheman.
      const covered = await customersCoveredByContract(
        contractId,
        orphanRows.map((r) => r.customer_id)
      )
      const toPause = orphanRows.filter((r) => covered.has(r.customer_id))
      if (toPause.length === 0) return paused

      // Binder bara raden till avtalet när det är kundens enda. Täcks kunden av
      // flera avtal vore kopplingen en gissning som överlever uppsägningen.
      const candidateCounts = await Promise.all(
        [...new Set(toPause.map((r) => r.customer_id))].map(async (id) => ({
          id,
          antal: (await resolveContractCandidates(id)).length,
        }))
      )
      const unambiguous = new Set(candidateCounts.filter((c) => c.antal === 1).map((c) => c.id))

      const bindIds = toPause.filter((r) => unambiguous.has(r.customer_id)).map((r) => r.id)
      const pauseOnlyIds = toPause.filter((r) => !unambiguous.has(r.customer_id)).map((r) => r.id)

      for (const [ids, extra] of [
        [bindIds, { contract_id: contractId }],
        [pauseOnlyIds, {}],
      ] as const) {
        if (ids.length === 0) continue
        const { data: pausedOrphans, error: orphanErr } = await supabase
          .from('recurring_schedules')
          .update({ status: 'paused', ...extra, updated_at: new Date().toISOString() })
          .in('id', ids)
          .select('id')
        if (orphanErr) console.error('Kunde inte pausa okopplade scheman:', orphanErr.message)
        paused += (pausedOrphans ?? []).length
      }
    } catch (err) {
      console.error('Kunde inte pausa scheman:', err)
    }
    return paused
  }

  /**
   * Säg upp ETT avtal. Till skillnad från TerminateContractModal, som säger upp
   * alla kundens avtal samtidigt, träffar detta bara den valda raden — kunder
   * med flera avtal ska kunna avsluta ett och behålla resten.
   *
   * effectiveEndDate = sista dag avtalet gäller. Har den redan passerat blir
   * avtalet direkt avslutat (status 'ended'); annars löper det vidare som
   * uppsagt fram till dess, och expire-contracts-cronen stänger det på natten.
   *
   * Avtalet ligger kvar VISUELLT för spårbarhet men blir funktionellt dött:
   * scheman pausas, framtida besök avbokas och planerade fakturor tas bort.
   */
  static async terminateContract(
    contractId: string,
    effectiveEndDate: string,
    reason?: string | null
  ): Promise<void> {
    const alreadyPassed = effectiveEndDate < todayKey()

    // 1. Avtalsraden — sanningskällan
    const { data, error } = await supabase
      .from('contracts')
      .update({
        terminated_at: toLocalISOStringWithOffset(new Date()),
        effective_end_date: effectiveEndDate,
        termination_reason: reason ?? null,
        // Kunden betalar till och med slutdatumet: faktureringen stängs av
        // först när avtalet tar slut (expire-contracts), och planeraren kapar
        // vid effective_end_date. Passerat slutdatum → slut nu.
        ...(alreadyPassed ? { status: 'ended', billing_active: false } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', contractId)
      .select('id, customer_id')
    if (error) throw new Error(`Kunde inte säga upp avtalet: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')
    const customerId = (data[0] as { customer_id: string | null }).customer_id

    // 2. Stäng avtalets omfattning på sista giltiga dagen. Utan detta står
    //    lokalen kvar som "täckt" av ett avtal som tagit slut, och en enhet
    //    kan se ut att omfattas av två avtal samtidigt. Rader raderas aldrig —
    //    active_to bevarar historiken.
    const { error: scopeErr } = await supabase
      .from('contract_sites')
      .update({ active_to: effectiveEndDate })
      .eq('contract_id', contractId)
      .is('active_to', null)
    if (scopeErr) console.error('Kunde inte stänga avtalets omfattning:', scopeErr.message)

    // 3. Pausa löpande scheman (tvåstegsregeln ovan)
    const pausedSchedules = await this.pauseSchedulesForContract(contractId, customerId)

    // 4. Avboka inbokade besök EFTER sista giltiga dagen och ta bort deras
    //    ärenden ur schemat. Besök PÅ sista dagen genomförs.
    let removedVisits = 0
    try {
      removedVisits = (await cancelVisitsAfterEnd({ contractId }, effectiveEndDate)).cases
    } catch (err) {
      console.error('Kunde inte avboka framtida kontrollbesök:', err)
    }

    // 5. Ta bort framtida icke-låsta avtalsfakturor för DETTA avtal
    let deletedInvoices = 0
    try {
      deletedInvoices = await ContractInvoiceGenerator.cancelFutureForContract(
        contractId,
        effectiveEndDate
      )
    } catch (err) {
      console.error('Kunde inte ta bort framtida fakturor:', err)
    }

    // 6. Kundfälten synkas BARA när detta var kundens sista levande avtal.
    //    Kontrollen måste ske EFTER steg 1, annars räknas avtalet vi just sagt
    //    upp som kvarvarande. Utan synken återuppstår faktureringen via
    //    buildSyntheticContract, som läser customers.annual_value när inga
    //    aktiva avtalsrader finns.
    if (customerId) {
      const stillActive = await this.hasRemainingActiveContract(customerId, contractId)
      if (!stillActive) {
        const { error: custErr } = await supabase
          .from('customers')
          .update({
            terminated_at: toLocalISOStringWithOffset(new Date()),
            effective_end_date: effectiveEndDate,
            termination_reason: reason ?? null,
            ...(alreadyPassed ? { billing_active: false } : {}),
            contract_status: 'terminated',
          })
          .eq('id', customerId)
        if (custErr) console.error('Kunde inte synka kundfälten:', custErr.message)
      }
    }

    await this.logEvent(contractId, {
      event_type: 'other',
      title: alreadyPassed ? 'Avtalet avslutat' : 'Avtalet uppsagt',
      detail: [
        reason,
        `Gäller t.o.m. ${effectiveEndDate}`,
        pausedSchedules > 0 ? `${pausedSchedules} schema pausade` : null,
        removedVisits > 0 ? `${removedVisits} besök efter slutdatumet borttagna` : null,
        deletedInvoices > 0 ? `${deletedInvoices} planerade fakturor borttagna` : null,
      ]
        .filter(Boolean)
        .join(' · '),
    })

    // Kundradens årsvärde är summan av levande avtal — räkna om när ett
    // avtal lämnar (annars ligger beloppet kvar tills nästa spegling).
    if (customerId && alreadyPassed) await this.mirrorSharedFields(customerId)
  }

  /**
   * Ångra uppsägning — avtalet blir aktivt igen och allt uppsägningen stängde
   * av öppnas: scheman återupptas och avbokade framtida besök bokas om.
   *
   * Fakturaplanen återskapas INTE automatiskt. Kör om fakturagenereringen från
   * faktureringsvyn i stället, så inga oväntade fakturor dyker upp i tysthet.
   */
  static async reactivateContract(contractId: string): Promise<void> {
    // Läs sista giltiga dagen INNAN den nollas — den behövs för att veta vilka
    // besök uppsägningen avbokade.
    const { data: before } = await supabase
      .from('contracts')
      .select('customer_id, effective_end_date')
      .eq('id', contractId)
      .maybeSingle()
    const prevEnd = (before as { effective_end_date: string | null } | null)?.effective_end_date ?? null
    const customerId = (before as { customer_id: string | null } | null)?.customer_id ?? null

    const { data, error } = await supabase
      .from('contracts')
      .update({
        terminated_at: null,
        effective_end_date: null,
        termination_reason: null,
        billing_active: true,
        status: 'active',
        updated_at: new Date().toISOString(),
      })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte återaktivera avtalet: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    // Öppna omfattningen igen — uppsägningen stängde den på slutdatumet
    if (prevEnd) {
      const { error: scopeErr } = await supabase
        .from('contract_sites')
        .update({ active_to: null })
        .eq('contract_id', contractId)
        .eq('active_to', prevEnd)
      if (scopeErr) console.error('Kunde inte öppna avtalets omfattning:', scopeErr.message)
    }

    // Återuppta scheman som uppsägningen pausade
    const { error: schedErr } = await supabase
      .from('recurring_schedules')
      .update({ status: 'active', updated_at: new Date().toISOString() })
      .eq('contract_id', contractId)
      .eq('status', 'paused')
    if (schedErr) console.error('Kunde inte återuppta avtalets scheman:', schedErr.message)

    // Boka om besök som avbokades efter det gamla slutdatumet. Samma
    // T23:59:59-gräns som vid uppsägningen, annars träffas fel rader.
    // Ärendena läggs tillbaka i schemat.
    if (prevEnd) {
      try {
        await restoreVisitsAfterEnd({ contractId }, prevEnd)
      } catch (err) {
        console.error('Kunde inte återställa avbokade besök:', err)
      }
    }

    // Kundfälten återställs bara om uppsägningen faktiskt nollade dem
    if (customerId) {
      const { data: cust } = await supabase
        .from('customers')
        .select('terminated_at')
        .eq('id', customerId)
        .maybeSingle()
      if ((cust as { terminated_at: string | null } | null)?.terminated_at) {
        const { error: custErr } = await supabase
          .from('customers')
          .update({
            terminated_at: null,
            effective_end_date: null,
            termination_reason: null,
            billing_active: true,
            contract_status: 'active',
          })
          .eq('id', customerId)
        if (custErr) console.error('Kunde inte återställa kundfälten:', custErr.message)
      }
    }

    await this.logEvent(contractId, {
      event_type: 'other',
      title: 'Uppsägning ångrad',
      detail: 'Scheman återupptagna och avbokade besök återställda. Kör om fakturagenereringen vid behov.',
    })

    // Avtalet räknas som levande igen — kundradens summa ska ha med det
    if (customerId) await this.mirrorSharedFields(customerId)
  }

  /** Avtalets eget namn (fakturarad, listor, rubrik). Tomt = avtalstypen. */
  static async setDisplayName(contractId: string, name: string | null): Promise<void> {
    const clean = name?.trim() || null
    const { error } = await supabase.from('contracts').update({ display_name: clean }).eq('id', contractId)
    if (error) throw new Error(`Kunde inte spara avtalets namn: ${error.message}`)
    await this.logEvent(contractId, { event_type: 'other', title: 'Avtalets namn', detail: clean ?? 'tomt (avtalstypen)' })
  }

  /** Andel av premien på en icke-bärande § 4-rad (0..1). Null = ingår utan debitering. */
  static async setLineShare(itemId: string, share: number | null): Promise<void> {
    const v = share == null ? null : Math.max(0, Math.min(1, share))
    const { error } = await supabase.from('case_billing_items').update({ premium_share: v }).eq('id', itemId).eq('is_premium_carrier', false)
    if (error) throw new Error(`Kunde inte spara andelen: ${error.message}`)
  }

  /** Sätt avtalstyp: namnet blir både label (visningsnamn) och contract_type */
  static async setContractType(contractId: string, typeName: string): Promise<void> {
    const { data, error } = await supabase
      .from('contracts')
      .update({ label: typeName, contract_type: typeName })
      .eq('id', contractId)
      .select('id, customer_id, status')
    if (error) throw new Error(`Kunde inte ändra avtalstyp: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    await this.mirrorToCustomerRow(data[0], { contract_type: typeName })

    await this.logEvent(contractId, {
      event_type: 'other',
      title: 'Avtalstyp ändrad',
      detail: typeName,
    })
  }

  // ---------------------------------------------------------------------------
  // Avtalskartan som motor (fas 1): tomt avtalsblad, § 6 Premie, § 7 Referenser,
  // § 8 Löptid. Se docs/avtalskarta-motor-plan.md.
  // ---------------------------------------------------------------------------

  /** Levande, riktiga avtal (ej importrester) på en kundrad. */
  private static async liveContractsOnCustomer(customerId: string): Promise<LiveContractRow[]> {
    const { data } = await supabase
      .from('contracts')
      .select(
        'id, annual_value, billing_frequency, billing_anchor_month, contract_start_date, contract_end_date, ' +
          'notice_period_months, status, terminated_at, effective_end_date, template_id, oneflow_contract_id, display_order, price_list_id'
      )
      .eq('customer_id', customerId)
      .in('status', ['signed', 'active'])
    const today = todayKey()
    return ((data ?? []) as unknown as LiveContractRow[]).filter(
      (c) => isLiveContract(c, today) && !isImportedContractRow(c)
    )
  }

  /** Nästa visningsordning på kundraden (papprens ordning i avtalskartan). */
  private static async nextDisplayOrder(customerId: string): Promise<number> {
    const { data } = await supabase
      .from('contracts')
      .select('display_order')
      .eq('customer_id', customerId)
    const max = ((data ?? []) as { display_order: number | null }[]).reduce(
      (m, r) => Math.max(m, Number(r.display_order ?? 0)),
      0
    )
    return max + 1
  }

  /**
   * Spegla avtalens fält till kundraden när avtalen är källan.
   *
   * annual_value på kundraden sätts av databasens trigger (summan av levande avtal), så att
   * synth-fallbacken, dashboards och gamla listor visar rätt tal även för
   * kunder med flera avtal (FEV: fyra prisposter). Frekvens, ankarmånad,
   * datum och uppsägningstid speglas bara när ALLA levande avtal delar
   * värdet — annars finns inget entydigt kundvärde och raden lämnas orörd.
   * Fel sväljs: speglingen får aldrig fälla avtalsändringen.
   */
  private static async mirrorSharedFields(
    customerId: string,
    opts: { allowClearPriceList?: boolean } = {}
  ): Promise<void> {
    try {
      const live = await this.liveContractsOnCustomer(customerId)
      if (live.length === 0) return
      // annual_value på kundraden sätts av databasens trigger (summan av levande avtal).
      // Speglingen skriver aldrig NULL över kundradens värden; prislistan töms
      // bara när den uttryckligen tas bort (setPriceList), se customerMirrorPatch.
      const patch = buildCustomerMirrorPatch(live, opts)
      if (Object.keys(patch).length === 0) return
      const { error } = await supabase.from('customers').update(patch).eq('id', customerId)
      if (error) console.error('Kunde inte spegla avtalsfält till kundraden:', error.message)
    } catch (err) {
      console.error('Kunde inte spegla avtalsfält till kundraden:', err)
    }
  }

  /**
   * Tomt avtal på en kundrad (tomt avtalsblad i avtalskartan). Bär bara
   * parter och typ; premie, löptid och omfattning fylls i på pappret.
   * Till skillnad från createFromCustomerRow ärvs INGET från kundradens
   * avtalsfält — det här är ett nytt avtal, inte en materialisering.
   */
  static async createBlankContract(
    customerId: string,
    input: { label?: string | null; contractType?: string | null }
  ): Promise<string> {
    const { data: customer, error: readError } = await supabase
      .from('customers')
      .select('company_name, organization_number, contact_email, contact_person, contact_address, billing_email, billing_address, price_list_id')
      .eq('id', customerId)
      .single()
    if (readError || !customer) throw new Error(`Kunde inte läsa kunden: ${readError?.message ?? 'okänt fel'}`)

    const nextOrder = await this.nextDisplayOrder(customerId)
    const typeName = input.contractType ?? input.label ?? null
    // Steg 15: ett nytt avtal följer avtalsdagen från början, och tilläggen
    // följer premien när kunden inte har andra levande avtal med de gamla
    // reglerna (contract_default_addon_rules). Valet syns och ändras under
    // Fakturering i kartan. Kontrollmarkeringen sätts inte här: startdatumet
    // fylls i på pappret och markeras av den som har befogenheten.
    const addonRules = await this.defaultAddonRulesFor(customerId)
    const { data: created, error } = await supabase
      .from('contracts')
      .insert({
        customer_id: customerId,
        oneflow_contract_id: `local-${crypto.randomUUID()}`,
        template_id: 'local',
        source_type: 'manual',
        type: 'contract',
        status: 'active',
        label: input.label ?? typeName ?? 'Avtal',
        contract_type: typeName,
        company_name: customer.company_name ?? null,
        organization_number: customer.organization_number ?? null,
        contact_email: customer.contact_email ?? null,
        contact_person: customer.contact_person ?? null,
        contact_address: customer.contact_address ?? null,
        billing_email: customer.billing_email ?? null,
        billing_address: customer.billing_address ?? null,
        price_list_id: customer.price_list_id ?? null,
        billing_active: true,
        display_order: nextOrder,
        billing_anchor_mode: 'start_day',
        addon_rules: addonRules,
      })
      .select('id')
      .single()
    if (error || !created) throw new Error(`Kunde inte skapa avtalet: ${error?.message ?? 'okänt fel'}`)

    await this.logEvent(created.id, {
      event_type: 'other',
      title: 'Avtalet skapat',
      detail:
        'Skapat i avtalskartan (tomt avtalsblad). Avtalsåret följer avtalsdagen' +
        (addonRules === 'v2' ? ' och tilläggen följer premien.' : '; tilläggen faktureras som tidigare eftersom kunden har ett annat avtal med de gamla reglerna.'),
    })
    return created.id
  }

  /**
   * Tilläggsregler för ett nytt avtal på kunden (steg 15): 'v2' eller null.
   * Fel ger null, alltså de gamla reglerna (säkert läge).
   */
  static async defaultAddonRulesFor(customerId: string): Promise<'v2' | null> {
    const { data, error } = await supabase.rpc('contract_default_addon_rules', { p_customer_id: customerId })
    if (error) return null
    return data === 'v2' ? 'v2' : null
  }

  /**
   * § 6 Premie och fakturering: årspremie, frekvens och ankarmånad.
   * Premietrappan får en startpunkt om den saknas. Finns steg uppdateras
   * steget som gäller i dag, men bara av admin och bara när årspremien
   * ändras; för övriga lämnas trappan orörd.
   */
  static async setPremium(
    contractId: string,
    input: { annualValue: number | null; billingFrequency: string | null; billingAnchorMonth: number | null }
  ): Promise<{ draftSync: DraftSyncResult | null }> {
    const { data: current, error: readError } = await supabase
      .from('contracts')
      .select('customer_id, annual_value, billing_frequency, billing_anchor_month, contract_start_date')
      .eq('id', contractId)
      .single()
    if (readError || !current) throw new Error(`Kunde inte läsa avtalet: ${readError?.message ?? 'okänt fel'}`)

    const annual = input.annualValue && input.annualValue > 0 ? Math.round(input.annualValue) : null
    // Premien har EN källa: trappan. contracts.annual_value och kundens
    // summa sätts av databasens trigger (20260910_premie_en_kalla.sql),
    // klienten skriver aldrig kolumnen.
    const { error } = await supabase
      .from('contracts')
      .update({
        billing_frequency: input.billingFrequency ?? null,
        billing_anchor_month: input.billingAnchorMonth ?? null,
        billing_active: true,
        // Sparat i § 6 = aktivt val, kontrollraden från materialiseringen släcks
        billing_frequency_needs_check: false,
      })
      .eq('id', contractId)
    if (error) throw new Error(`Kunde inte spara premien: ${error.message}`)

    const { data: events } = await supabase
      .from('contract_premium_events')
      .select('id, event_type, effective_from, annual_value')
      .eq('contract_id', contractId)
      .order('effective_from', { ascending: true })
    const list = (events ?? []) as { id: string; event_type: string; effective_from: string; annual_value: number | string }[]
    const prevAnnual = current.annual_value == null ? null : Number(current.annual_value)
    // Tom trappa: som tidigare (startsteg, även koordinator). Finns steg rörs
    // trappan bara när årspremien faktiskt ändras, och då bara av admin: det
    // är en prisändring i efterhand (databasen spärrar övriga från
    // 20261202_premietrappa_behorighet_steg2.sql). För övriga lämnas trappan
    // orörd och resten (frekvens, ankarmånad) sparas som vanligt.
    const premiumChanged = annual !== (prevAnnual == null ? null : Math.round(prevAnnual))
    const touchSteps = list.length === 0 || (premiumChanged && (await currentPremiumRole()).admin)
    // Det som faktiskt gäller efter sparningen, för loggen
    const loggedAnnual = touchSteps ? annual : prevAnnual
    // Utkasten i fas: trappan före ändringen, bara när den faktiskt ändras
    const stepsChange = touchSteps && loggedAnnual !== prevAnnual
    const before = stepsChange ? await premiumStepsBefore([contractId]) : new Map<string, IndexStepLike[]>()
    if (!touchSteps) {
      // Trappan lämnas orörd
    } else if (!annual) {
      // Premien tas bort: trappan töms, triggern nollar kolumnen
      if (list.length > 0) {
        const { error: delErr } = await supabase.from('contract_premium_events').delete().eq('contract_id', contractId)
        if (delErr) throw new Error(`Kunde inte ta bort premien: ${delErr.message}`)
      }
      await supabase.from('contracts').update({ annual_value: null }).eq('id', contractId)
    } else if (list.length === 0) {
      const { error: insErr } = await supabase.from('contract_premium_events').insert({
        contract_id: contractId,
        effective_from: current.contract_start_date ?? todayKey(),
        annual_value: annual,
        event_type: 'start',
        source: 'karta',
        note: 'Satt i avtalskartan',
      })
      if (insErr) throw new Error(`Kunde inte spara premien: ${insErr.message}`)
    } else {
      // Steget som gäller i dag får det nya värdet (annars glider trappan från pappret)
      const today = todayKey()
      const inForce = [...list].filter((s) => s.effective_from <= today).pop() ?? list[0]
      const { error: updErr } = await supabase.from('contract_premium_events').update({ annual_value: annual }).eq('id', inForce.id)
      if (updErr) throw new Error(`Kunde inte spara premien: ${updErr.message}`)
    }

    await this.logEvent(contractId, {
      event_type: 'billing',
      title: 'Premie och fakturering ändrad',
      detail: [
        loggedAnnual !== prevAnnual
          ? `Årspremie ${prevAnnual != null ? `${prevAnnual.toLocaleString('sv-SE')} → ` : ''}${loggedAnnual != null ? `${loggedAnnual.toLocaleString('sv-SE')} kr` : 'borttagen'}`
          : null,
        input.billingFrequency && input.billingFrequency !== current.billing_frequency
          ? `Frekvens ${input.billingFrequency}`
          : null,
        input.billingAnchorMonth && input.billingAnchorMonth !== current.billing_anchor_month
          ? `Ankarmånad ${input.billingAnchorMonth}`
          : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'Inga ändrade värden',
      // Strukturerad historik: {field, from, to} per ändrat fält, läsbart för ekonomisidan
      metadata: {
        changes: [
          loggedAnnual !== prevAnnual ? { field: 'annual_value', from: prevAnnual, to: loggedAnnual } : null,
          input.billingFrequency !== (current.billing_frequency ?? null) ? { field: 'billing_frequency', from: current.billing_frequency ?? null, to: input.billingFrequency ?? null } : null,
          input.billingAnchorMonth !== (current.billing_anchor_month ?? null) ? { field: 'billing_anchor_month', from: current.billing_anchor_month ?? null, to: input.billingAnchorMonth ?? null } : null,
        ].filter(Boolean),
      },
    })
    if (current.customer_id) await this.mirrorSharedFields(current.customer_id)
    // Orörda utkast får det nya priset; handändrade lämnas och står i draftSync.handEdited
    const draftSync = stepsChange ? await syncDraftsAfterPremiumChange([contractId], 'Årspremien ändrad', before) : null
    return { draftSync }
  }

  /**
   * Nytt steg i premietrappan valt av en människa: "+ lägg till steg"
   * (step_up), "+ indexjustering" (indexation) och justering. Bara admin
   * (beslut 2026-12-02; databasen spärrar också, 20261202_manuell_indexering_admin.sql).
   * Träder steget i kraft idag eller tidigare uppdateras avtalets årsvärde
   * direkt; framtida steg ligger kvar i trappan tills datumet passerar.
   *
   * Systemets egna steg går andra vägar och kräver bara kontorsroll:
   * startsteget vid uppläggning (createFromCustomer, createFromImportedContract,
   * setPremium på tom trappa), Fortnox-kopplingens indexsteg
   * (addFortnoxIndexStep), automatiska indexsteg (apply_auto_index_step) och
   * tillägg (premium_add_addition_step).
   */
  static async addPremiumEvent(
    contractId: string,
    input: ManualPremiumStepInput,
    /** skipDraftSync: anroparen räknar om utkasten själv */
    opts: { skipDraftSync?: boolean } = {}
  ): Promise<{ draftSync: DraftSyncResult | null }> {
    await requirePremiumAdmin()
    const r = await this.writePremiumStep(contractId, input, opts, (annual) => this.insertStepRow(contractId, input, annual))
    return { draftSync: r.draftSync }
  }

  /**
   * Indexsteg ur en indexerad Fortnox-faktura som kopplas i kontrollera
   * (ContractInvoiceGenerator). Kontorsroll räcker: steget går via
   * premium_add_fortnox_index_step, som kräver att fakturan med Fortnox-numret
   * och periodstarten är kopplad till avtalet. Finns redan en indexering från
   * datumet görs ingenting (inserted false). Saknas funktionen (migrationen
   * inte körd) läggs steget direkt som tidigare.
   */
  static async addFortnoxIndexStep(
    contractId: string,
    input: { effectiveFrom: string; annualValue: number; fortnoxNumber: string; note: string },
    opts: { skipDraftSync?: boolean } = {}
  ): Promise<{ inserted: boolean; draftSync: DraftSyncResult | null }> {
    const step: ManualPremiumStepInput = { eventType: 'indexation', effectiveFrom: input.effectiveFrom, annualValue: input.annualValue, note: input.note }
    return this.writePremiumStep(contractId, step, opts, async (annual) => {
      const { data, error } = await supabase.rpc('premium_add_fortnox_index_step', {
        p_contract_id: contractId,
        p_effective_from: input.effectiveFrom,
        p_annual_value: annual,
        p_fortnox_number: input.fortnoxNumber,
        p_note: input.note,
        p_created_by: null,
      })
      if (error && (error.code === 'PGRST202' || error.code === '42883')) {
        return this.insertStepRow(contractId, step, annual)
      }
      if (error) throw new Error(`Kunde inte spara indexsteget: ${error.message}`)
      return (data as { inserted?: boolean } | null)?.inserted === true
    })
  }

  /** Direkt insert av ett steg (RLS avgör behörigheten). */
  private static async insertStepRow(contractId: string, input: ManualPremiumStepInput, annual: number): Promise<boolean> {
    const { error } = await supabase.from('contract_premium_events').insert({
      contract_id: contractId,
      effective_from: input.effectiveFrom,
      annual_value: annual,
      event_type: input.eventType,
      source: input.eventType === 'indexation' ? 'index' : 'karta',
      note: input.note ?? null,
      ...(input.percent != null && Number.isFinite(input.percent) ? { percent: input.percent } : {}),
    })
    if (error) throw new Error(`Kunde inte spara steget: ${error.message}`)
    return true
  }

  /**
   * Gemensamt för stegen: läser avtalet, skriver steget med write, loggar,
   * speglar kundraden och räknar om utkasten. Ingen behörighetskontroll här.
   */
  private static async writePremiumStep(
    contractId: string,
    input: ManualPremiumStepInput,
    opts: { skipDraftSync?: boolean },
    write: (annual: number) => Promise<boolean>
  ): Promise<{ inserted: boolean; draftSync: DraftSyncResult | null }> {
    const annual = Math.round(input.annualValue)
    if (!(annual > 0)) throw new Error('Årspremien måste vara större än noll')
    const { data: current, error: readError } = await supabase
      .from('contracts')
      .select('customer_id, annual_value')
      .eq('id', contractId)
      .single()
    if (readError || !current) throw new Error(`Kunde inte läsa avtalet: ${readError?.message ?? 'okänt fel'}`)
    // Utkasten i fas: trappan före steget
    const before = opts.skipDraftSync ? new Map<string, IndexStepLike[]>() : await premiumStepsBefore([contractId])

    const inserted = await write(annual)
    if (!inserted) return { inserted: false, draftSync: null }

    // contracts.annual_value sätts av triggern på trappan
    const inForce = input.effectiveFrom <= todayKey()
    const labels: Record<typeof input.eventType, string> = {
      step_up: 'Upptrappning',
      indexation: 'Indexjustering',
      adjustment: 'Justering',
      addition: 'Tillägg',
    }
    const prev = current.annual_value == null ? null : Number(current.annual_value)
    await this.logEvent(contractId, {
      event_type: input.eventType === 'indexation' ? 'indexation' : 'billing',
      title: `${labels[input.eventType]} ${inForce ? 'gäller' : 'planerad'} från ${input.effectiveFrom}`,
      detail: `${prev != null ? `${prev.toLocaleString('sv-SE')} → ` : ''}${annual.toLocaleString('sv-SE')} kr/år${input.note ? ` · ${input.note}` : ''}`,
    })
    if (inForce && current.customer_id) await this.mirrorSharedFields(current.customer_id)
    if (opts.skipDraftSync) return { inserted: true, draftSync: null }
    return { inserted: true, draftSync: await syncDraftsAfterPremiumChange([contractId], `${labels[input.eventType]} från ${input.effectiveFrom}`, before) }
  }

  /**
   * Ett steg 'addition' i premietrappan från ett datum: samma dag och typ
   * summeras och texten byggs på, senare steg bär vidare höjningen.
   * contracts.annual_value sätts av triggern på trappan.
   */
  private static async addAdditionStep(
    contractId: string,
    add: number,
    note: string,
    effectiveFrom: string
  ): Promise<{ newAnnual: number; customerId: string | null }> {
    // Hela steget i databasen (SECURITY DEFINER, kontrollerar kontorsroll):
    // samma dags tilläggssteg summeras, annars nytt steg, och senare steg bär
    // vidare höjningen. Migration 20261202_premietrappa_behorighet.sql.
    const { data, error } = await supabase.rpc('premium_add_addition_step', {
      p_contract_id: contractId,
      p_add: add,
      p_note: note,
      p_effective_from: effectiveFrom,
    })
    if (error) throw new Error(`Kunde inte spara steget: ${error.message}`)
    const result = data as { new_annual: number | string; customer_id: string | null } | null
    if (!result) throw new Error('Kunde inte spara steget: inget svar från databasen')
    return { newAnnual: Number(result.new_annual), customerId: result.customer_id ?? null }
  }

  /**
   * Tilläggsstationer inbakade i årspremien (släpp av brickan på § 6):
   * ett steg i premietrappan från valt datum med text om antal och datum,
   * stationerna märks included, eventuell § 5-rad för dem avslutas.
   * Samma dag och typ: steget summeras och texten byggs på (unik nyckel).
   */
  static async addAddonStationsToPremium(
    contractId: string,
    input: {
      unitId: string
      unitName: string
      stationTypeId: string | null
      stationTypeName: string
      model: 'per_year' | 'per_month'
      count: number
      outdoorIds: string[]
      indoorIds: string[]
      unitPriceAnnual: number
      effectiveFrom: string
    }
  ): Promise<{ newAnnual: number; note: string; draftSync: DraftSyncResult }> {
    const add = Math.round(input.unitPriceAnnual * input.count * 100) / 100
    if (!(add > 0)) throw new Error('Årspriset måste vara större än noll')
    const note = `Tilläggsstationer adderade till avtalet, ${input.count} st ${input.stationTypeName} på ${input.unitName}, ${input.effectiveFrom}`
    // Utkasten i fas: trappan före tillägget (bara priset ändras, inga nya perioder)
    const before = await premiumStepsBefore([contractId])
    const { newAnnual, customerId } = await this.addAdditionStep(contractId, add, note, input.effectiveFrom)
    // contracts.annual_value sätts av triggern på trappan

    // Stationerna: inbakade, kopplade till avtalet
    if (input.outdoorIds.length > 0) {
      await supabase.from('equipment_placements').update({ addon_contract_mode: 'included', addon_contract_id: contractId, addon_unit_price_annual: input.unitPriceAnnual }).in('id', input.outdoorIds)
    }
    if (input.indoorIds.length > 0) {
      await supabase.from('indoor_stations').update({ addon_contract_mode: 'included', addon_contract_id: contractId, addon_unit_price_annual: input.unitPriceAnnual }).in('id', input.indoorIds)
    }
    // Eventuell § 5-rad för samma enhet/typ/modell avslutas (historiken kvar)
    let q = supabase
      .from('case_billing_items')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('case_id', contractId)
      .eq('site_customer_id', input.unitId)
      .eq('billing_model', input.model)
      .eq('status', 'pending')
      // Arbetstidsraden (station_type_id null) följer beslutet om arbetstiden, inte stationerna
      .eq('is_addon_labour_line', false)
    q = input.stationTypeId ? q.eq('station_type_id', input.stationTypeId) : q.is('station_type_id', null)
    await q

    await this.logEvent(contractId, {
      event_type: 'billing',
      title: `Tilläggsstationer inbakade i premien från ${input.effectiveFrom}`,
      detail: `${note} · +${add.toLocaleString('sv-SE')} kr/år → ${newAnnual.toLocaleString('sv-SE')} kr/år`,
    })
    if (customerId) await this.mirrorSharedFields(customerId)
    const draftSync = await syncDraftsAfterPremiumChange([contractId], 'Tilläggsstationer i premien', before)
    return { newAnnual, note, draftSync }
  }

  /**
   * Tilläggsstationer som tillägg utöver avtalet (släpp av brickan på § 5):
   * stationerna märks separate och kopplas till avtalet, § 5-raden synkas
   * via RPC (antal, pris, startdatum = nästa periodstart).
   */
  static async addAddonStationsSeparate(
    contractId: string,
    input: {
      unitId: string
      unitName: string
      stationTypeName: string
      model: 'per_year' | 'per_month'
      count: number
      outdoorIds: string[]
      indoorIds: string[]
      unitPriceAnnual: number
      /** Faktureringsgrupp (nya tilläggsregler). Sätts före pro rata så att den räknas med gruppens takt. */
      billingGroupId?: string | null
    }
  ): Promise<void> {
    if (input.outdoorIds.length > 0) {
      await supabase.from('equipment_placements').update({ addon_contract_mode: 'separate', addon_contract_id: contractId, addon_unit_price_annual: input.unitPriceAnnual }).in('id', input.outdoorIds)
    }
    if (input.indoorIds.length > 0) {
      await supabase.from('indoor_stations').update({ addon_contract_mode: 'separate', addon_contract_id: contractId, addon_unit_price_annual: input.unitPriceAnnual }).in('id', input.indoorIds)
    }
    // Gruppen före § 6-synken och pro rata: raden och pro rata följer
    // gruppens takt, samma som förhandsvisningen i Besluta tillägg
    if (input.billingGroupId) {
      const { error: groupError } = await supabase.rpc('set_addon_station_billing_group', {
        p_outdoor_ids: input.outdoorIds,
        p_indoor_ids: input.indoorIds,
        p_group_id: input.billingGroupId,
      })
      if (groupError) throw new Error(`Kunde inte sätta faktureringsgruppen: ${groupError.message}`)
    }
    const { error } = await supabase.rpc('sync_addon_period_lines', {
      p_customer_id: input.unitId,
      p_contract_id: contractId,
      p_annual_price: input.unitPriceAnnual,
    })
    if (error) throw new Error(`Kunde inte synka § 5-raden: ${error.message}`)
    // Beslutet utlöser pro rata (steg 10), bara för avtal med nya
    // tilläggsregler. Gamla avtal går dagens väg: pro rata skapas vid
    // utsättningen och beslutet rör den inte.
    const { data: rules } = await supabase.from('contracts').select('addon_rules').eq('id', contractId).maybeSingle()
    if ((rules as { addon_rules?: string | null } | null)?.addon_rules === 'v2') {
      await this.syncProrataAfterDecision(input.unitId, input.outdoorIds, input.indoorIds)
    }
    await this.logEvent(contractId, {
      event_type: 'billing',
      title: `Tilläggsstationer utöver avtalet: ${input.count} st ${input.stationTypeName} på ${input.unitName}`,
      detail: `${input.model === 'per_month' ? 'Per månad' : 'Per år'} · ${input.unitPriceAnnual.toLocaleString('sv-SE')} kr/år per station · egna fakturor, antal vid varje debitering`,
    })
  }

  /**
   * Pro rata efter beslutet, ett anrop per ärende där stationerna sattes ut
   * (placed_case_id). Stängt ärende ger ingen rad; glappet tas av nästa
   * planering och syns i arbetslistan. Stationer utan ärende syns där som
   * "Station utan ärende". Kastar med beslutet sparat om pro rata fallerar.
   */
  static async syncProrataAfterDecision(unitId: string, outdoorIds: string[], indoorIds: string[]): Promise<number> {
    const caseIds = new Set<string>()
    if (outdoorIds.length > 0) {
      const { data } = await supabase.from('equipment_placements').select('placed_case_id').in('id', outdoorIds)
      for (const r of (data ?? []) as { placed_case_id: string | null }[]) if (r.placed_case_id) caseIds.add(r.placed_case_id)
    }
    if (indoorIds.length > 0) {
      const { data } = await supabase.from('indoor_stations').select('placed_case_id').in('id', indoorIds)
      for (const r of (data ?? []) as { placed_case_id: string | null }[]) if (r.placed_case_id) caseIds.add(r.placed_case_id)
    }
    for (const caseId of caseIds) {
      const { error } = await supabase.rpc('sync_addon_prorata_line', {
        p_customer_id: unitId,
        p_annual_price: null,
        p_technician_id: null,
        p_technician_name: null,
        p_case_id: caseId,
      })
      if (error) throw new Error(`Beslutet är sparat men pro rata kunde inte skapas: ${error.message}`)
    }
    return caseIds.size
  }

  /**
   * Kontorets beslut om "Arbetstid för att hantera tilläggen" för en enhet.
   * Körs EFTER stationsbesluten (addAddonStationsSeparate/-ToPremium).
   *
   * - separate (Tillägg utöver avtalet): § 6-raden = timmar × kundens timpris
   *   (tjänst 135, låst vid första beslutet), intern kostnad timmar × Arbetstid
   *   Företag i tilläggets kalkyl. 0 timmar nollar raden.
   * - included (Lägg till i avtalet): ökningen mot dagens § 6-timmar läggs som
   *   intern kostnad i § 4 och premien höjs med ökningen × timpriset i
   *   premietrappan från effectiveFrom, samma väg som stationerna.
   * Öppna ärendens förslag följer beslutet (RPC:n räknar om deras pro rata).
   */
  static async decideAddonLabour(
    contractId: string,
    input: { unitId: string; unitName: string; hours: number; mode: 'separate' | 'included'; effectiveFrom?: string | null }
  ): Promise<{ annualTotal: number; annualAdd: number; newAnnual?: number; draftSync?: DraftSyncResult }> {
    // Utkasten i fas: trappan före beslutet (premien höjs bara i läget included)
    const before = input.mode === 'included' ? await premiumStepsBefore([contractId]) : new Map<string, IndexStepLike[]>()
    const { data, error } = await supabase.rpc('decide_addon_labour', {
      p_contract_id: contractId,
      p_unit_id: input.unitId,
      p_hours: input.hours,
      p_mode: input.mode,
    })
    if (error) throw new Error(`Kunde inte spara arbetstiden: ${error.message}`)
    const d = data as { ok: boolean; reason?: string; annual_add?: number; annual_total?: number; added_hours?: number } | null
    if (!d?.ok) {
      throw new Error(
        d?.reason === 'price_missing'
          ? 'Timpris saknas i kundens prislista (tjänst 135). Lägg in det innan arbetstiden beslutas.'
          : 'Kunde inte spara arbetstiden'
      )
    }
    const annualAdd = Number(d.annual_add ?? 0)
    const annualTotal = Number(d.annual_total ?? 0)
    let newAnnual: number | undefined
    let draftSync: DraftSyncResult | undefined
    if (input.mode === 'included' && annualAdd > 0) {
      const from = input.effectiveFrom ?? todayKey()
      const addedHours = Number(d.added_hours ?? 0).toLocaleString('sv-SE')
      const note = `Arbetstid för att hantera tilläggen adderad till avtalet, ${addedHours} h per år på ${input.unitName}, ${from}`
      const step = await this.addAdditionStep(contractId, annualAdd, note, from)
      newAnnual = step.newAnnual
      await this.logEvent(contractId, {
        event_type: 'billing',
        title: `Arbetstid för tilläggen inbakad i premien från ${from}`,
        detail: `${note} · +${annualAdd.toLocaleString('sv-SE')} kr/år → ${newAnnual.toLocaleString('sv-SE')} kr/år`,
      })
      if (step.customerId) await this.mirrorSharedFields(step.customerId)
      draftSync = await syncDraftsAfterPremiumChange([contractId], 'Arbetstid för tilläggen i premien', before)
    } else if (input.mode === 'separate') {
      await this.logEvent(contractId, {
        event_type: 'billing',
        title: `Arbetstid för att hantera tilläggen: ${input.hours.toLocaleString('sv-SE')} h per år på ${input.unitName}`,
        detail: `${annualTotal.toLocaleString('sv-SE')} kr/år · kundens timpris · egen faktura i samband med årsfakturan`,
      })
    }
    return { annualTotal, annualAdd, newAnnual, ...(draftSync ? { draftSync } : {}) }
  }

  /**
   * § 5: var per år-rader faktureras, på premiefakturan eller på egna fakturor.
   *
   * Läget bor på KUNDEN sedan 2026-09-04: en kund med flera avtal ska inte
   * kunna hamna i ett läge där hälften av tilläggen ligger på premien och
   * hälften på egna fakturor. `contracts.equipment_invoice_mode` är
   * deprecated och skrivs inte längre.
   */
  /** @deprecated Sedan 2026-09-30 faktureras tillägg alltid på egna fakturor; läget läses inte längre. */
  static async setEquipmentInvoiceMode(contractId: string, mode: 'with_premium' | 'separate'): Promise<void> {
    const { data: contract, error: readError } = await supabase
      .from('contracts')
      .select('customer_id')
      .eq('id', contractId)
      .maybeSingle()
    if (readError || !contract?.customer_id) {
      throw new Error(`Kunde inte hitta avtalets kund: ${readError?.message ?? 'okänt fel'}`)
    }
    const { error } = await supabase
      .from('customers')
      .update({ addon_invoice_mode: mode === 'separate' ? 'separate_per_contract' : 'with_contract' })
      .eq('id', contract.customer_id)
    if (error) throw new Error(`Kunde inte ändra faktureringsläge: ${error.message}`)
    await this.logEvent(contractId, {
      event_type: 'billing',
      title: mode === 'separate' ? 'Utrustning faktureras på egna fakturor' : 'Utrustning faktureras på premiefakturan',
      detail: mode === 'separate' ? 'Per år-rader i § 5 får egna fakturor parallellt med årspremien' : 'Per år-rader i § 5 ligger som rader på årspremiefakturan',
    })
  }

  /** § 8 Löptid: start, slut och uppsägningstid. */
  static async setTerm(
    contractId: string,
    input: { startDate: string | null; endDate: string | null; noticePeriodMonths: number | null }
  ): Promise<void> {
    const { data, error } = await supabase
      .from('contracts')
      .update({
        contract_start_date: input.startDate,
        start_date: input.startDate,
        contract_end_date: input.endDate,
        notice_period_months: input.noticePeriodMonths,
      })
      .eq('id', contractId)
      .select('id, customer_id')
    if (error) throw new Error(`Kunde inte spara löptiden: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')

    await this.logEvent(contractId, {
      event_type: 'other',
      title: 'Löptid ändrad',
      detail: `${input.startDate ?? '?'} till ${input.endDate ?? 'tills vidare'}${
        input.noticePeriodMonths ? ` · uppsägningstid ${input.noticePeriodMonths} mån` : ''
      }`,
    })
    if (data[0].customer_id) await this.mirrorSharedFields(data[0].customer_id)
  }

  /** § 7 Referenser: avtalets Er referens och diarienummer (skrivs på årspremiefakturan). */
  static async setInvoiceReference(
    contractId: string,
    input: { invoiceReference: string | null; diaryNumber: string | null }
  ): Promise<void> {
    const ref = input.invoiceReference?.trim() || null
    const diary = input.diaryNumber?.trim() || null
    const { data, error } = await supabase
      .from('contracts')
      .update({ invoice_reference: ref, diary_number: diary })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara referensen: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')
    await this.logEvent(contractId, {
      event_type: 'billing',
      title: 'Avtalets referens ändrad',
      detail: [ref ? `Er referens ${ref}` : 'Ingen Er referens', diary ? `diarienummer ${diary}` : null]
        .filter(Boolean)
        .join(' · '),
    })
  }

  /**
   * § 7 Referenser per enhet: skriver enhetens fält "Märkning faktura"
   * (customers.billing_reference), samma fält som Redigera enhet. Koden
   * förifylls sedan som Er referens på alla ärenden och fakturor för enheten,
   * oavsett avtal. Loggas på avtalet den sattes ifrån.
   */
  static async setUnitBillingReference(
    customerId: string,
    code: string | null,
    context?: { contractId: string; unitName: string }
  ): Promise<void> {
    const value = code?.trim() || null
    const { data, error } = await supabase
      .from('customers')
      .update({ billing_reference: value })
      .eq('id', customerId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara referenskoden: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Enheten kunde inte uppdateras (0 rader)')
    if (context) {
      await this.logEvent(context.contractId, {
        event_type: 'billing',
        title: value ? `Er referens satt för ${context.unitName}` : `Er referens borttagen för ${context.unitName}`,
        detail: value ? `${value} · skrivs på enhetens ärenden och fakturor` : 'Beställaren anger kod på ärendet',
      })
    }
  }

  /**
   * § 5 Utrustning: faktureringsläge på en tjänsterad i avtalsinnehållet.
   *   premium   = ingår i årspremien (§ 4)
   *   per_year  = debiteras utöver premien, antal x pris per år, rad på årsfakturan
   *   per_round = tilläggsstation per kontrollrunda (tjänst 43), aldrig från avtalet
   */
  static async setLineBillingModel(
    contractId: string,
    itemId: string,
    model: 'premium' | 'per_year' | 'per_month' | 'per_round',
    label?: string | null
  ): Promise<void> {
    const { data, error } = await supabase
      .from('case_billing_items')
      .update({ billing_model: model })
      .eq('id', itemId)
      .eq('case_id', contractId)
      .eq('case_type', 'contract')
      .eq('item_type', 'service')
      .select('id')
    if (error) throw new Error(`Kunde inte ändra faktureringsläge: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Raden kunde inte uppdateras (0 rader)')
    const labels = { premium: 'ingår i premien', per_year: 'per styck och år', per_month: 'per styck och månad', per_round: 'per kontrollrunda' }
    await this.logEvent(contractId, {
      event_type: 'billing',
      title: `${label ?? 'Rad'}: ${labels[model]}`,
      detail:
        model === 'per_year'
          ? 'Egen rad på årspremiefakturan'
          : model === 'per_month'
            ? 'Egen månadsfaktura'
          : model === 'per_round'
            ? 'Debiteras när kontrollrundan avslutas'
            : 'Ingår i årspremien',
    })
  }

  /**
   * § 3 per enhet: driftläge och besökstakt för en enhet i avtalets omfattning.
   * inspection = schema förväntas, on_demand = avrop (schemalöshet är rätt).
   * Frekvens null = avtalets förval gäller.
   */
  static async setSiteVisitPlan(
    contractId: string,
    contractSiteId: string,
    input: { serviceMode: 'inspection' | 'on_demand'; frequency: string | null; visitsPerYear: number | null },
    unitName?: string | null
  ): Promise<void> {
    const { data, error } = await supabase
      .from('contract_sites')
      .update({
        service_mode: input.serviceMode,
        visit_frequency: input.serviceMode === 'on_demand' ? null : input.frequency,
        visits_per_year: input.serviceMode === 'on_demand' ? null : input.visitsPerYear,
      })
      .eq('id', contractSiteId)
      .eq('contract_id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara enhetens besöksplan: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Omfattningsraden kunde inte uppdateras (0 rader)')
    await this.logEvent(contractId, {
      event_type: 'scope_mode',
      title: `${unitName ?? 'Enhet'}: ${input.serviceMode === 'on_demand' ? 'avrop' : 'stationskontroll'}`,
      detail:
        input.serviceMode === 'on_demand'
          ? 'Ärendestyrd, inget schema förväntas'
          : input.visitsPerYear
            ? `${input.visitsPerYear} besök per år${input.frequency ? ` (${input.frequency})` : ''}`
            : 'Avtalets förval gäller',
    })
  }

  /**
   * § 8 Förlängning: läge och optionsfält. Styr bara bevakningen: inget
   * avtal stoppas automatiskt (beslut 2026-09-02).
   */
  static async setRenewal(
    contractId: string,
    input: {
      renewalMode: 'rolling' | 'fixed' | 'option'
      optionUntil: string | null
      optionDecisionDeadline: string | null
      reminderDays: number | null
    }
  ): Promise<void> {
    const { data, error } = await supabase
      .from('contracts')
      .update({
        renewal_mode: input.renewalMode,
        option_until: input.renewalMode === 'option' ? input.optionUntil : null,
        option_decision_deadline: input.renewalMode === 'option' ? input.optionDecisionDeadline : null,
        renewal_reminder_days: input.reminderDays ?? 90,
      })
      .eq('id', contractId)
      .select('id')
    if (error) throw new Error(`Kunde inte spara förlängningsläget: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Avtalet kunde inte uppdateras (0 rader)')
    const labels = { rolling: 'Löper vidare tills uppsägning', fixed: 'Fast slutdatum', option: 'Option på förlängning' }
    await this.logEvent(contractId, {
      event_type: 'renewal',
      title: labels[input.renewalMode],
      detail:
        input.renewalMode === 'option'
          ? `Längst till ${input.optionUntil ?? '?'} · beslut senast ${input.optionDecisionDeadline ?? '?'} · påminnelse ${input.reminderDays ?? 90} dagar före`
          : input.renewalMode === 'fixed'
            ? `Påminnelse ${input.reminderDays ?? 90} dagar före slutdatumet`
            : 'Ingen bevakning utöver uppsägningstiden',
    })
  }

  /**
   * Nyttja option: flytta slutdatumet framåt (12 månader, aldrig förbi
   * option_until) på SAMMA papper och logga händelsen. Nästa beslutsdatum
   * sätts med samma uppsägningstid som avtalet har.
   */
  static async exerciseOption(contractId: string, input?: { newEndDate?: string | null; note?: string | null }): Promise<string> {
    const { data: c, error: readError } = await supabase
      .from('contracts')
      .select('contract_end_date, option_until, option_decision_deadline, notice_period_months, customer_id')
      .eq('id', contractId)
      .single()
    if (readError || !c) throw new Error(`Kunde inte läsa avtalet: ${readError?.message ?? 'okänt fel'}`)
    if (!c.contract_end_date) throw new Error('Avtalet saknar slutdatum')

    let newEnd: string
    if (input?.newEndDate) {
      newEnd = input.newEndDate
    } else {
      const d = new Date(`${c.contract_end_date}T12:00:00`)
      d.setFullYear(d.getFullYear() + 1)
      newEnd = d.toISOString().slice(0, 10)
    }
    if (c.option_until && newEnd > c.option_until) newEnd = c.option_until
    if (newEnd <= c.contract_end_date) throw new Error('Optionen är redan fullt nyttjad')

    // Nästa beslutsdatum: nya slutdatumet minus uppsägningstiden, om fler optioner finns
    let nextDeadline: string | null = null
    if (c.option_until && newEnd < c.option_until) {
      const d = new Date(`${newEnd}T12:00:00`)
      d.setMonth(d.getMonth() - (c.notice_period_months ?? 6))
      nextDeadline = d.toISOString().slice(0, 10)
    }

    const { error } = await supabase
      .from('contracts')
      .update({ contract_end_date: newEnd, option_decision_deadline: nextDeadline })
      .eq('id', contractId)
    if (error) throw new Error(`Kunde inte nyttja optionen: ${error.message}`)

    await this.logEvent(contractId, {
      event_type: 'renewal',
      title: `Option nyttjad, avtalet gäller till ${newEnd}`,
      detail: [
        `Tidigare slutdatum ${c.contract_end_date}`,
        nextDeadline ? `Nästa beslut senast ${nextDeadline}` : 'Sista optionen nyttjad',
        input?.note?.trim() || null,
      ]
        .filter(Boolean)
        .join(' · '),
    })
    if (c.customer_id) await this.mirrorSharedFields(c.customer_id)
    return newEnd
  }

  /**
   * Ångra "dra in i § 1": raden raderas bara om den är färsk (under tio
   * minuter) och inget pekar på avtalet för enheten; annars avslutas
   * täckningen med samma datum som den började (historiken bevaras).
   */
  static async removeSiteIfFresh(scopeRowId: string): Promise<'deleted' | 'ended'> {
    const { data: row, error } = await supabase
      .from('contract_sites')
      .select('id, contract_id, customer_id, active_from, created_at')
      .eq('id', scopeRowId)
      .single()
    if (error || !row) throw new Error('Omfattningsraden hittades inte')
    const ageMs = Date.now() - new Date(row.created_at).getTime()
    const [{ data: sessions }, { data: cases }] = await Promise.all([
      supabase.from('station_inspection_sessions').select('id').eq('contract_id', row.contract_id).eq('customer_id', row.customer_id).limit(1),
      supabase.from('cases').select('id').eq('contract_id', row.contract_id).eq('customer_id', row.customer_id).limit(1),
    ])
    const hasDeps = (sessions?.length ?? 0) > 0 || (cases?.length ?? 0) > 0
    if (ageMs < 10 * 60 * 1000 && !hasDeps) {
      const { error: delErr } = await supabase.from('contract_sites').delete().eq('id', scopeRowId)
      if (delErr) throw new Error(`Kunde inte ångra: ${delErr.message}`)
      await this.logEvent(row.contract_id, { event_type: 'note', title: 'Omfattning ångrad', detail: 'Enheten togs bort ur § 1 direkt efter att den dragits in' })
      return 'deleted'
    }
    await this.endSite(scopeRowId, row.active_from ?? todayKey())
    return 'ended'
  }

  /** Ångra "avsluta täckning": öppna raden igen. */
  static async reopenSite(scopeRowId: string): Promise<void> {
    const { data, error } = await supabase
      .from('contract_sites')
      .update({ active_to: null })
      .eq('id', scopeRowId)
      .select('contract_id')
    if (error) throw new Error(`Kunde inte återöppna täckningen: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Omfattningsraden hittades inte')
    await this.logEvent(data[0].contract_id, { event_type: 'note', title: 'Avslutad täckning ångrad', detail: 'Enheten står åter i § 1 Omfattning' })
  }

  /** Byt visningsordning mellan två papper (drag papper över papper). */
  static async swapDisplayOrder(a: { id: string; order: number }, b: { id: string; order: number }): Promise<void> {
    const orderA = a.order === b.order ? b.order + 1 : b.order
    const orderB = a.order === b.order ? a.order : a.order
    const [r1, r2] = await Promise.all([
      supabase.from('contracts').update({ display_order: orderA }).eq('id', a.id),
      supabase.from('contracts').update({ display_order: orderB }).eq('id', b.id),
    ])
    if (r1.error || r2.error) throw new Error(`Kunde inte byta ordning: ${r1.error?.message ?? r2.error?.message}`)
  }

  /**
   * Katalogen: lägg en tjänst eller utrustning på avtalet som rad i
   * avtalsinnehållet. premium = ingår i premien (§ 4), per_year = utöver
   * premien (§ 5), per_round = tilläggsstation per kontrollrunda (§ 5).
   */
  static async addContentServiceRow(
    contractId: string,
    customerId: string,
    input: {
      serviceId: string
      serviceCode: string | null
      serviceName: string
      unitPrice: number
      quantity?: number
      vatRate?: number
      billingModel: 'premium' | 'per_year' | 'per_month' | 'per_round'
      stationTypeId?: string | null
      note?: string | null
    }
  ): Promise<string> {
    const qty = input.quantity ?? 1
    const total = Math.round(input.unitPrice * qty * 100) / 100
    const { data, error } = await supabase
      .from('case_billing_items')
      .insert({
        case_id: contractId,
        case_type: 'contract',
        customer_id: customerId,
        item_type: 'service',
        service_id: input.serviceId,
        service_code: input.serviceCode,
        service_name: input.serviceName,
        article_name: input.serviceName,
        quantity: qty,
        unit_price: input.unitPrice,
        discount_percent: 0,
        discounted_price: input.unitPrice,
        total_price: total,
        vat_rate: input.vatRate ?? 25,
        price_source: 'standard',
        status: 'pending',
        requires_approval: false,
        billing_model: input.billingModel,
        station_type_id: input.stationTypeId ?? null,
        notes: input.note ?? null,
      })
      .select('id')
      .single()
    if (error || !data) throw new Error(`Kunde inte lägga till raden: ${error?.message ?? 'okänt fel'}`)
    await this.logEvent(contractId, {
      event_type: input.billingModel === 'premium' ? 'other' : 'billing',
      title: `${input.serviceName} tillagd i ${input.billingModel === 'premium' ? '§ 4' : '§ 5'}`,
      detail:
        input.billingModel === 'premium'
          ? `Ingår i premien${input.unitPrice ? ` · ${input.unitPrice.toLocaleString('sv-SE')} kr/år` : ''}`
          : input.billingModel === 'per_year'
            ? `${qty} st à ${input.unitPrice.toLocaleString('sv-SE')} kr per år, utöver premien`
            : 'Per kontrollrunda (tilläggsstation)',
    })
    return data.id
  }

  /** Ångra en katalograd: raderas bara om den inte hunnit faktureras. */
  static async removeContentRow(contractId: string, itemId: string): Promise<void> {
    const { error } = await supabase
      .from('case_billing_items')
      .delete()
      .eq('id', itemId)
      .eq('case_id', contractId)
      .eq('case_type', 'contract')
      .eq('status', 'pending')
    if (error) throw new Error(`Kunde inte ångra: ${error.message}`)
  }

  /** Räkna om kundradens speglade avtalsfält (summa av levande avtal). */
  static async resyncCustomerRow(customerId: string): Promise<void> {
    await this.mirrorSharedFields(customerId)
  }

  /**
   * Gemet: hur kundens årspremier faktureras. 'consolidated' = en faktura
   * per period med en rad per avtal, 'per_contract' = en faktura per avtal.
   * Läses på huvudkontorsraden. Loggas på varje levande avtal.
   */
  static async setContractInvoiceMode(customerId: string, mode: 'per_contract' | 'consolidated'): Promise<void> {
    const { data, error } = await supabase
      .from('customers')
      .update({ contract_invoice_mode: mode })
      .eq('id', customerId)
      .select('id')
    if (error) throw new Error(`Kunde inte ändra faktureringsläge: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Kundraden kunde inte uppdateras (0 rader)')
    const live = await this.liveContractsOnCustomer(customerId)
    for (const c of live) {
      await this.logEvent(c.id, {
        event_type: 'billing',
        title: mode === 'consolidated' ? 'Faktureras på kundens samlingsfaktura' : 'Faktureras på egen faktura',
        detail: mode === 'consolidated' ? 'En faktura per period, en rad per avtal' : 'Varje avtal faktureras för sig',
      })
    }
  }

  /**
   * Indexera alla levande avtal på en kund i ett steg (gemet). Samma
   * procent och datum på alla; utrustningsrader "per styck och år" räknas
   * upp med samma procent när includeEquipment är satt.
   */
  /**
   * Indexera flera avtal i ett svep. Anroparen anger avtalen och datumet per
   * avtal (samma datum för alla, eller varje avtals nästa periodstart), så
   * att enhetsavtal under ett huvudkontor följer med och avtal med olika
   * ankarmånad får rätt datum. Basen är premien som gäller vid datumet, inte
   * dagens: ett steg som redan ligger inlagt före datumet räknas med. Avtal
   * som redan har en indexering på eller efter datumet hoppas över i stället
   * för att krascha på unika indexet (contract_id, effective_from, event_type).
   */
  static async indexContracts(
    targets: Array<{ contractId: string; effectiveFrom: string }>,
    input: { percent: number; note?: string | null; includeEquipment?: boolean }
  ): Promise<{ indexed: number; skipped: Array<{ contractId: string; reason: string }>; draftSync: DraftSyncResult | null }> {
    // Indexering för hand: bara admin (beslut 2026-12-02)
    await requirePremiumAdmin()
    if (!Number.isFinite(input.percent) || input.percent === 0) throw new Error('Ange en procentsats')
    let indexed = 0
    const skipped: Array<{ contractId: string; reason: string }> = []
    // Utkasten i fas: trapporna före indexeringen, en omräkning för alla avtal efteråt
    const before = await premiumStepsBefore(targets.map((t) => t.contractId))
    const indexedIds: string[] = []
    for (const t of targets) {
      const c = { id: t.contractId }
      const [{ data: row }, { data: events }] = await Promise.all([
        supabase.from('contracts').select('annual_value').eq('id', c.id).maybeSingle(),
        supabase
          .from('contract_premium_events')
          .select('effective_from, annual_value, event_type, source, created_at')
          .eq('contract_id', c.id)
          .order('effective_from', { ascending: false })
          .order('created_at', { ascending: false }),
      ])
      const evs = (events ?? []) as Array<{ effective_from: string; annual_value: number; event_type: string; source?: string | null; created_at: string }>
      if (evs.some((e) => e.event_type === 'indexation' && e.effective_from >= t.effectiveFrom)) {
        skipped.push({ contractId: c.id, reason: 'redan indexerat' })
        continue
      }
      // Ett automatiskt indexsteg under avtalsåret (avtalsdagen minus ett år,
      // avtalsdagen], samma regel som blockingIndexStep: premien och
      // tilläggsraderna är redan uppräknade och räknas inte upp en gång till
      const yearBefore = addMonthsClampedIso(t.effectiveFrom, -12)
      if (evs.some((e) => e.event_type === 'indexation' && e.source === 'auto_index' && e.effective_from > yearBefore && e.effective_from <= t.effectiveFrom)) {
        skipped.push({ contractId: c.id, reason: 'redan indexerat automatiskt' })
        continue
      }
      const base = evs.find((e) => e.effective_from <= t.effectiveFrom)
      const current = Number(base?.annual_value ?? (row as { annual_value?: number | null } | null)?.annual_value ?? 0)
      if (!(current > 0)) {
        skipped.push({ contractId: c.id, reason: 'utan premie' })
        continue
      }
      const next = Math.round(current * (1 + input.percent / 100))
      // Behörigheten är kontrollerad en gång ovan
      const step: ManualPremiumStepInput = {
        eventType: 'indexation',
        effectiveFrom: t.effectiveFrom,
        annualValue: next,
        note: `${input.note?.trim() ? `${input.note.trim()} ` : ''}${input.percent.toLocaleString('sv-SE')} %`.trim(),
        percent: input.percent,
      }
      await this.writePremiumStep(c.id, step, { skipDraftSync: true }, (annual) => this.insertStepRow(c.id, step, annual))
      if (input.includeEquipment) {
        const { data: rows } = await supabase
          .from('case_billing_items')
          .select('id, unit_price, quantity')
          .eq('case_id', c.id)
          .eq('case_type', 'contract')
          .eq('item_type', 'service')
          .eq('billing_model', 'per_year')
          .neq('status', 'cancelled')
        for (const r of (rows ?? []) as { id: string; unit_price: number; quantity: number }[]) {
          const unit = Math.round(Number(r.unit_price) * (1 + input.percent / 100) * 100) / 100
          await supabase
            .from('case_billing_items')
            .update({ unit_price: unit, total_price: Math.round(unit * Number(r.quantity) * 100) / 100 })
            .eq('id', r.id)
        }
      }
      indexed += 1
      indexedIds.push(c.id)
    }
    const draftSync = indexedIds.length > 0 ? await syncDraftsAfterPremiumChange(indexedIds, 'Indexering', before) : null
    return { indexed, skipped, draftSync }
  }

  /** Bakåtkompatibelt: alla levande avtal på kundraden, samma datum. Bara admin (via indexContracts). */
  static async indexAllContracts(
    customerId: string,
    input: { effectiveFrom: string; percent: number; note?: string | null; includeEquipment?: boolean }
  ): Promise<{ indexed: number; skipped: number; draftSync: DraftSyncResult | null }> {
    const live = await this.liveContractsOnCustomer(customerId)
    const r = await this.indexContracts(
      live.map((c) => ({ contractId: c.id, effectiveFrom: input.effectiveFrom })),
      input
    )
    return { indexed: r.indexed, skipped: r.skipped.length, draftSync: r.draftSync }
  }

  /**
   * Nolla kundradens egna avtalsfält när raden täcks av ett riktigt avtal.
   * Avtalsdatum på en kundrad utan egen contracts-rad ger ett "kundkortsavtal"
   * i avtalskartan; när enheten i stället står i ett avtals § 1 är datumen
   * bara rester som ska bort. contract_status lämnas (kundportalen läser den).
   */
  static async clearCustomerRowContractFields(customerId: string): Promise<void> {
    const { data, error } = await supabase
      .from('customers')
      .update({ contract_start_date: null, contract_end_date: null })
      .eq('id', customerId)
      .select('id')
    if (error) throw new Error(`Kunde inte nolla kundradens avtalsfält: ${error.message}`)
    if (!data || data.length === 0) throw new Error('Kundraden kunde inte uppdateras (0 rader)')
  }

  /** Skriv en händelse i avtalets logg (tidslinjen). Fel sväljs — loggen får aldrig fälla mutationen. */
  /**
   * Avtalsåret (steg 12, avtalsåret på avtalsdag): 'start_day' = följer
   * avtalsdagen, null = börjar den 1:a som tidigare. Byte till avtalsdagen
   * kräver en anteckning om hur startdatumet kontrollerades mot Oneflow och
   * fyller kontrollmarkeringen (verified_by = profiles.id). Databasen kräver
   * befogenheten att godkänna fakturor, loggar ändringen och lägger
   * startdatumet i framework_overrides när avtalet har ramavtal.
   * Fakturorna ändras inte här: kör Planera fakturor efteråt.
   */
  static async setBillingAnchorMode(contractId: string, mode: 'start_day' | null, note: string | null): Promise<void> {
    const { error } = await supabase.rpc('contract_set_billing_anchor_mode', {
      p_contract_id: contractId,
      p_mode: mode,
      p_note: note,
    })
    if (error) throw new Error(error.message || 'Kunde inte spara avtalsåret')
  }

  /** Tilläggsreglerna: 'v2' = följer premien, null = som tidigare. Samma behörighet och logg som avtalsåret. */
  static async setAddonRules(contractId: string, rules: 'v2' | null): Promise<void> {
    const { error } = await supabase.rpc('contract_set_addon_rules', { p_contract_id: contractId, p_rules: rules })
    if (error) throw new Error(error.message || 'Kunde inte spara tilläggsreglerna')
  }

  /**
   * Förhandsvisning av ett byte av avtalsår eller tilläggsregler: planerar
   * avtalets fakturor två gånger i provläge (som det är och med bytet, bara i
   * minnet) och beskriver skillnaden. Skriver ingenting.
   */
  static async previewBillingModeChange(
    contractId: string,
    change: { billing_anchor_mode?: 'start_day' | null; addon_rules?: 'v2' | null }
  ): Promise<PlanChangePreview> {
    const contract = await ContractService.getContractWithBillingById(contractId)
    if (!contract) throw new Error('Avtalet hittades inte')
    const customerId = contract.customer_id ?? undefined
    const before = await ContractInvoiceGenerator.planForContract(contract, { customerId })
    const changed = { ...contract, ...change } as ContractWithBilling
    const after = await ContractInvoiceGenerator.planForContract(changed, { customerId })
    const ids = Array.from(
      new Set([...before.entries, ...after.entries].map((e) => e.existingId).filter((id): id is string => !!id))
    )
    let existing: PreviewExistingInvoice[] = []
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from('invoices')
        .select('id, invoice_number, billing_period_start, billing_period_end, status')
        .in('id', ids)
      if (error) throw new Error(`Kunde inte läsa fakturorna: ${error.message}`)
      existing = (data ?? []) as PreviewExistingInvoice[]
    }
    return describePlanChange(before.entries, after.entries, existing)
  }

  static async logEvent(
    contractId: string,
    event: { event_type: ContractEventType; title: string; detail?: string | null; metadata?: Record<string, unknown> }
  ): Promise<void> {
    try {
      const createdByName = await currentUserName()
      await supabase.from('contract_events').insert({
        contract_id: contractId,
        event_type: event.event_type,
        title: event.title,
        detail: event.detail ?? null,
        metadata: event.metadata ?? null,
        created_by_name: createdByName,
      })
    } catch (err) {
      console.error('Kunde inte logga avtalshändelse:', err)
    }
  }
}

// ---------------------------------------------------------------------------
// Ramavtal (framework_agreements): § 2, § 7-referens och § 8 skrivs en gång,
// avtalen ärver. Databasen kopierar ur ramavtalet till varje fält avtalet
// inte äger (contracts.framework_overrides). Migration 20260910_ramavtal.sql.
// ---------------------------------------------------------------------------
export interface FrameworkAgreement {
  id: string
  name: string
  diary_number: string | null
  customer_id: string | null
  organization_id: string | null
  price_list_id: string | null
  contract_start_date: string | null
  contract_end_date: string | null
  notice_period_months: number | null
  renewal_mode: string | null
  option_until: string | null
  invoice_reference: string | null
  visit_frequency: string | null
  visits_per_year: number | null
  billing_frequency: string | null
  billing_anchor_month: number | null
}

export class FrameworkAgreementService {
  /** Ramavtal som är relevanta för kunden: egna, organisationens och de som kundens avtal pekar på */
  static async listForCustomer(customerId: string, contractFrameworkIds: string[]): Promise<FrameworkAgreement[]> {
    const { data: cust } = await supabase.from('customers').select('organization_id, parent_customer_id').eq('id', customerId).maybeSingle()
    const ids = contractFrameworkIds.filter(Boolean)
    const ors = [`customer_id.eq.${customerId}`]
    if (cust?.parent_customer_id) ors.push(`customer_id.eq.${cust.parent_customer_id}`)
    if (cust?.organization_id) ors.push(`organization_id.eq.${cust.organization_id}`)
    if (ids.length > 0) ors.push(`id.in.(${ids.join(',')})`)
    const { data, error } = await supabase.from('framework_agreements').select('*').or(ors.join(',')).order('name')
    if (error) {
      console.warn('[FrameworkAgreementService]', error.message)
      return []
    }
    return (data ?? []) as FrameworkAgreement[]
  }

  static async setFramework(contractId: string, frameworkId: string | null): Promise<void> {
    const { error } = await supabase.from('contracts').update({ framework_id: frameworkId }).eq('id', contractId)
    if (error) throw new Error(`Kunde inte koppla ramavtalet: ${error.message}`)
    await ContractScopeService.logEvent(contractId, {
      event_type: 'billing',
      title: frameworkId ? 'Kopplat till ramavtal' : 'Ramavtal bortkopplat',
      detail: frameworkId ? 'Prislista, löptid, option, referens och rytm ärvs från ramavtalet' : 'Avtalets egna värden gäller',
      metadata: { changes: [{ field: 'framework_id', to: frameworkId }] },
    })
  }

  static async createFromContract(contractId: string, name: string): Promise<string> {
    const { data, error } = await supabase.rpc('create_framework_from_contract', { p_contract_id: contractId, p_name: name })
    if (error) throw new Error(`Kunde inte skapa ramavtalet: ${error.message}`)
    await ContractScopeService.logEvent(contractId, { event_type: 'billing', title: `Ramavtal ${name} skapat ur avtalet` })
    return data as string
  }

  static async syncFromContract(contractId: string): Promise<void> {
    const { error } = await supabase.rpc('sync_framework_from_contract', { p_contract_id: contractId })
    if (error) throw new Error(`Kunde inte uppdatera ramavtalet: ${error.message}`)
    await ContractScopeService.logEvent(contractId, { event_type: 'billing', title: 'Ramavtalet uppdaterat ur avtalet', detail: 'Alla avtal som ärver fick de nya värdena' })
  }
}
