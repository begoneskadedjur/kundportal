// src/hooks/useConsolidatedCustomers.ts - Hook för konsoliderad multisite-kundvy

import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import type { ContractWithBilling } from '../types/database'
import {
  calculateHealthScore,
  calculateChurnRisk,
  calculateRenewalProbability,
  getContractProgress
} from '../utils/customerMetrics'
import { parseContractLengthMonths } from '../utils/contractLength'
import { isImportedContractRow } from '../utils/contractLifecycle'

// Beräknar totalt avtalsvärde med rätt semantik:
// ≥12 mån → annual_value × (månader/12), <12 mån → annual_value (ingen halvering)
// Fallback till annual_value om contract_length saknas.
function computeContractTotal(annualValue: number | null | undefined, contractLength: string | null | undefined): number {
  if (!annualValue || annualValue <= 0) return 0
  const months = parseContractLengthMonths(contractLength)
  if (!months) return annualValue
  return months >= 12 ? Math.round(annualValue * (months / 12)) : annualValue
}

interface Customer {
  id: string
  company_name: string
  organization_number?: string | null
  contact_person: string | null
  contact_email: string
  contact_phone?: string | null
  contact_address?: string | null
  billing_email?: string | null
  billing_address?: string | null
  billing_frequency?: string | null
  price_list_id?: string | null
  billing_type?: 'consolidated' | 'per_site' | null
  billing_reference?: string | null
  cost_center?: string | null
  billing_recipient?: string | null
  price_adjustment_percent?: number | null
  billing_anchor_month?: number | null
  billing_active?: boolean
  billing_paused_until?: string | null
  adhoc_invoice_grouping?: 'per_case' | 'monthly_batch' | null
  is_active: boolean | null
  created_at: string | null
  updated_at: string | null
  business_type?: string | null
  contract_type?: string | null
  oneflow_contract_id?: string | null
  contract_template_id?: string | null
  contract_status?: string
  contract_start_date?: string | null
  contract_end_date?: string | null
  contract_length?: string | null
  terminated_at?: string | null
  termination_reason?: string | null
  effective_end_date?: string | null
  annual_value?: number | null
  monthly_value?: number | null
  total_contract_value?: number | null
  assigned_account_manager?: string | null
  account_manager_email?: string | null
  sales_person?: string | null
  sales_person_email?: string | null
  industry_category?: string | null
  customer_size?: 'small' | 'medium' | 'large' | null
  service_frequency?: string | null
  source_type?: 'oneflow' | 'manual' | 'import' | null
  products?: any
  product_summary?: string | null
  service_details?: string | null
  customer_number?: number | null
  customer_group_id?: string | null
  // Additivt (etapp 3): när kundnumret verifierats mot Fortnox
  fortnox_verified_at?: string | null
  // Additivt (uppläggningsstatusen 2026-10-22): fakturavägen och uppsägningstiden
  invoice_delivery_method?: string | null
  invoice_delivery_source?: string | null
  invoice_delivery_confirmed_by_name?: string | null
  notice_period_months?: number | null

  // Multisite fields
  organization_id?: string | null
  is_multisite: boolean
  site_name?: string | null
  site_code?: string | null
  parent_customer_id?: string | null
  region?: string | null
  site_type?: 'huvudkontor' | 'enhet' | null
}

export interface CustomerSite extends Customer {
  healthScore: ReturnType<typeof calculateHealthScore>
  churnRisk: ReturnType<typeof calculateChurnRisk>
  renewalProbability: ReturnType<typeof calculateRenewalProbability>
  contractProgress: ReturnType<typeof getContractProgress>
  hasPortalAccess?: boolean
  invitationStatus?: 'none' | 'pending' | 'active'

  // Cases data per site
  casesCount: number
  casesValue: number
  // Ackumulerat avtalsvärde från fakturerade contract-items inom avtalsperiod
  // (används som fallback för avropsavtal där annual_value saknas)
  contractBilledAccum: number
  casesBillingBreakdown: {
    pending: number
    sent: number
    paid: number
    skip: number
  }
  cases?: Array<{
    id: string
    title: string
    description?: string
    price: number
    billing_status: 'pending' | 'sent' | 'paid' | 'skip'
    created_at: string
    case_type: 'private_case' | 'business_case'
  }>

  // Multi-kontrakt-refaktor (Fas 5): aktiva kontrakt för denna site.
  // Tom array för kunder utan riktiga contracts-rader (synth-fallback hanteras
  // nu först när någon faktiskt klickar in på faktureringsdetaljer).
  contracts: ContractWithBilling[]
}

export type PortalAccessStatus = 'full' | 'partial' | 'none'

// Multisite-hantering: ett kontrakt med referens till enheten (customers-raden)
// det tillhör. Används av sidopanelen för att lista organisationens ALLA avtal
// och scopa modaler (fakturering/intäkter) till rätt enhet.
export interface OrgContractRef extends ContractWithBilling {
  siteId: string
  siteName: string | null
  siteCompanyName: string
}

export interface ConsolidatedCustomer {
  id: string // organization_id for multisite, customer.id for single
  organizationType: 'multisite' | 'single'
  organizationId?: string | null
  
  // Primary display info (from huvudkontor or single customer)
  company_name: string
  organization_number?: string | null
  contact_person: string | null
  contact_email: string
  contact_phone?: string | null
  contact_address?: string | null
  assigned_account_manager?: string | null
  account_manager_email?: string | null
  industry_category?: string | null
  customer_size?: 'small' | 'medium' | 'large' | null
  business_type?: string | null
  customer_number?: number | null
  customer_group_id?: string | null
  // Additivt (etapp 3): Fortnox-verifiering + säljare från primärraden
  fortnox_verified_at?: string | null
  sales_person?: string | null

  // Aggregated data
  sites: CustomerSite[]
  totalSites: number
  totalContractValue: number
  totalAnnualValue: number
  totalMonthlyValue: number
  portalAccessStatus: PortalAccessStatus
  activeUsersCount: number
  pendingInvitationsCount: number
  
  // Multisite users data
  multisiteUsers?: Array<{
    user_id: string
    role_type: string
    display_name: string | null
    email: string
    last_login: string | null
    last_sign_in_at: string | null
    email_verified: boolean | null
    is_active: boolean
    hasLoggedIn: boolean
    site_ids?: string[]
  }>
  
  // Cases aggregated data
  totalCasesValue: number
  totalCasesCount: number
  totalOrganizationValue: number // totalContractValue + totalCasesValue
  casesBillingStatus: {
    pending: { count: number; value: number }
    sent: { count: number; value: number }
    paid: { count: number; value: number }
    skip: { count: number; value: number }
  }
  
  // Aggregated metrics
  overallHealthScore: ReturnType<typeof calculateHealthScore>
  highestChurnRisk: ReturnType<typeof calculateChurnRisk>
  averageRenewalProbability: number
  nextRenewalDate?: string | null
  daysToNextRenewal?: number | null
  earliestContractStartDate?: string | null

  // Multi-kontrakt-refaktor (Fas 5): totalt antal aktiva kontrakt över alla sites.
  // > 1 indikerar att kunden har flera Oneflow-avtal som faktureras separat.
  contractCount: number

  // Alla riktiga (icke-synth) kontrakt i organisationen med enhetsreferens.
  // För multisite: HK + alla enheters kontrakt. För single: kundens kontrakt.
  allContracts: OrgContractRef[]
  
  // Status flags
  is_active: boolean
  isTerminated: boolean
  isPaused: boolean
  /** Löpande avtal som faktureras manuellt i Fortnox (billing_active=false utan pausdatum) */
  manualBilling: boolean
  pausedUntil: string | null
  effectiveEndDate?: string | null
  hasExpiringSites: boolean
  hasHighRiskSites: boolean
  
  // Metadata
  created_at: string | null
  updated_at: string | null

  // Rådata för huvudkontoret (multisite) — används för redigering
  headquarterCustomer?: Customer | null
}

export interface ConsolidatedAnalytics {
  totalOrganizations: number
  totalSites: number
  multisiteOrganizations: number
  singleCustomers: number
  portfolioValue: number
  renewalValue30Days: number
  renewalValue90Days: number
  averageContractValue: number
  averageHealthScore: number
  organizationsAtRisk: number
  monthlyGrowth: number
  
  // KPI Cards properties
  totalCustomers: number
  activeCustomers: number
  terminatedCount: number
  netRevenueRetention: number
  highRiskCount: number
  
  topOrganizationsByValue: ConsolidatedCustomer[]
  organizationsAtRiskList: ConsolidatedCustomer[]
  upcomingRenewals: ConsolidatedCustomer[]
  
  portalAccessStats: {
    fullAccess: number
    partialAccess: number
    noAccess: number
  }
}

export interface ContactSummary {
  name: string
  title: string | null
  responsibility_area: string | null
  phone: string | null
  email: string | null
}

export function useConsolidatedCustomers() {
  const [consolidatedCustomers, setConsolidatedCustomers] = useState<ConsolidatedCustomer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [contactsSearch, setContactsSearch] = useState<Map<string, string[]>>(new Map())
  const [contactsMap, setContactsMap] = useState<Map<string, ContactSummary[]>>(new Map())

  useEffect(() => {
    fetchConsolidatedCustomers()
  }, [refreshKey])

  const fetchConsolidatedCustomers = async () => {
    try {
      setLoading(true)
      setError(null)

      // Parallellisera oberoende queries för snabbare laddning
      const [
        customersResult,
        profilesResult,
        multisiteRolesResult,
        casesResult,
        invitationsResult,
        contactsResult,
        adHocResult,
        contractItemsResult,
        contractsResult
      ] = await Promise.all([
        // Filtrera bort engångskunder (source_type='manual' utan avtalsperiod).
        // Dessa skapas av caseCustomerService vid privat-/företagsfakturering och
        // ska inte visas i avtalskund-listan. De finns kvar i DB för fakturasystemet.
        supabase
          .from('customers')
          .select('*')
          .or('source_type.neq.manual,contract_start_date.not.is.null')
          .order('created_at', { ascending: false }),
        supabase.from('profiles').select('customer_id, role').eq('role', 'customer'),
        supabase.from('multisite_user_roles').select('organization_id, user_id, is_active, role_type, site_ids').eq('is_active', true),
        supabase.from('cases').select('id, customer_id, title, description, price, billing_status, created_at'),
        supabase.from('user_invitations').select('customer_id, accepted_at, expires_at'),
        supabase.from('customer_contacts').select('customer_id, name, title, responsibility_area, phone, email'),
        supabase.from('contract_billing_items').select('customer_id, total_price').eq('item_type', 'ad_hoc').neq('status', 'cancelled'),
        supabase.from('contract_billing_items').select('customer_id, total_price, billing_period_start').eq('item_type', 'contract').neq('status', 'cancelled'),
        // Multi-kontrakt-refaktor (Fas 5): aktiva contracts-rader för alla kunder.
        // Endast signed/active där billing_active != false. Synth-fallback aktiveras
        // inte här — endast riktiga rader visas. Sites utan riktiga rader får
        // contracts: [] och vi behåller customers-fältens värden för aggregat.
        supabase
          .from('contracts')
          .select(
            `id, oneflow_contract_id, source_type, type, status, template_id,
             contact_person, contact_email, contact_phone, contact_address,
             company_name, organization_number, agreement_text, total_value,
             selected_products, customer_id, customer_group_id, created_at, updated_at,
             annual_value, total_contract_value, billing_frequency, billing_anchor_month,
             billing_active, contract_start_date, contract_end_date, contract_length,
             terminated_at, termination_reason, notice_period_months, effective_end_date,
             contract_type, address_label, display_order`
          )
          .in('status', ['signed', 'active'])
          .neq('billing_active', false)
      ])

      const { data: customersData, error: customersError } = customersResult
      if (customersError) throw customersError

      const { data: profilesData } = profilesResult
      const { data: multisiteRoles, error: multisiteError } = multisiteRolesResult
      const { data: casesData, error: casesError } = casesResult
      const { data: invitationsData, error: invitationsError } = invitationsResult
      const { data: contactsData } = contactsResult
      const { data: adHocData } = adHocResult
      const { data: contractItemsData } = contractItemsResult
      const { data: contractsData } = contractsResult

      // Bygg contracts-map: customer_id -> ContractWithBilling[]
      //
      // IMPORTRESTER RÄKNAS INTE. En importrad (template_id='imported' eller
      // oneflow_contract_id 'imported-…') är ett tomt skal från importen, inte
      // ett avtal — den saknar belopp och datum och ska konverteras eller
      // städas. Kundsidan har alltid filtrerat bort dem; utan samma filter här
      // visade listan "2 avtal" för kunder som bevisligen har ett (12 kunder),
      // och portföljens totalsumma blev lika mycket för hög.
      const contractsByCustomer = new Map<string, ContractWithBilling[]>()
      ;(contractsData ?? []).forEach((c: any) => {
        if (!c.customer_id) return
        if (isImportedContractRow(c)) return
        const arr = contractsByCustomer.get(c.customer_id) ?? []
        arr.push(c as ContractWithBilling)
        contractsByCustomer.set(c.customer_id, arr)
      })
      // Stabil sortering inom varje grupp
      contractsByCustomer.forEach(arr => {
        arr.sort((a, b) => {
          const ord = (a.display_order ?? 0) - (b.display_order ?? 0)
          if (ord !== 0) return ord
          return (a.created_at ?? '').localeCompare(b.created_at ?? '')
        })
      })

      // Bygg ad_hoc-map: customer_id → summerad totalbelopp
      const adHocMap = new Map<string, number>()
      adHocData?.forEach((item: any) => {
        adHocMap.set(item.customer_id, (adHocMap.get(item.customer_id) ?? 0) + (item.total_price ?? 0))
      })

      // Bygg contract-items-per-kund (filter på period per kund sker nedan när customer-data finns)
      const contractItemsByCustomer = new Map<string, Array<{ total_price: number; billing_period_start: string | null }>>()
      contractItemsData?.forEach((item: any) => {
        const arr = contractItemsByCustomer.get(item.customer_id) || []
        arr.push({ total_price: item.total_price ?? 0, billing_period_start: item.billing_period_start })
        contractItemsByCustomer.set(item.customer_id, arr)
      })

      // Customer contacts map for search (customer_id -> searchable strings)
      const contactsSearchMap = new Map<string, string[]>()
      const contactsSummaryMap = new Map<string, ContactSummary[]>()
      contactsData?.forEach((c: any) => {
        const strs = contactsSearchMap.get(c.customer_id) || []
        if (c.name) strs.push(c.name.toLowerCase())
        if (c.responsibility_area) strs.push(c.responsibility_area.toLowerCase())
        if (c.email) strs.push(c.email.toLowerCase())
        contactsSearchMap.set(c.customer_id, strs)

        const summaries = contactsSummaryMap.get(c.customer_id) || []
        summaries.push({
          name: c.name,
          title: c.title || null,
          responsibility_area: c.responsibility_area || null,
          phone: c.phone || null,
          email: c.email || null
        })
        contactsSummaryMap.set(c.customer_id, summaries)
      })

      // Portal access map
      const portalAccessMap = new Map<string, boolean>()
      profilesData?.forEach(profile => {
        if (profile.customer_id) {
          portalAccessMap.set(profile.customer_id, true)
        }
      })

      // Hämta multisite profiles och auth users (beror på multisiteRoles)
      let multisiteProfilesData = null
      let authUsersData = null
      if (multisiteRoles && !multisiteError) {
        const userIds = multisiteRoles.map(r => r.user_id)

        // Parallellisera multisite-relaterade queries
        const multisiteProfilesPromise = supabase.from('profiles')
          .select('user_id, display_name, email, last_login, email_verified, is_active')
          .in('user_id', userIds)
          .eq('is_active', true)

        const authUsersPromise = supabase
          .rpc('get_user_login_status', { user_ids: userIds })
          .then(result => result)
          .catch(() => ({ data: null, error: { message: 'RPC not available' } }))

        const [multisiteProfilesResult, authUsersResult] = await Promise.all([
          multisiteProfilesPromise,
          authUsersPromise
        ])

        multisiteProfilesData = multisiteProfilesResult.data
        if (authUsersResult && !(authUsersResult as any).error && (authUsersResult as any).data) {
          authUsersData = (authUsersResult as any).data
        }
      }

      // Skapa multisite users map med fullständig info
      const multisiteUsersMap = new Map<string, Array<{
        user_id: string
        role_type: string
        display_name: string | null
        email: string
        last_login: string | null
        last_sign_in_at: string | null
        email_verified: boolean | null
        is_active: boolean
        hasLoggedIn: boolean
        site_ids?: string[]
      }>>()

      // Kombinera multisite_user_roles med profiles och auth users data
      if (multisiteRoles && multisiteProfilesData) {
        const profilesMap = new Map(multisiteProfilesData.map(p => [p.user_id, p]))
        const authUsersMap = new Map((authUsersData || []).map((u: any) => [u.id, u]))

        multisiteRoles.forEach(role => {
          const profile = profilesMap.get(role.user_id)
          const authUser = authUsersMap.get(role.user_id)

          if (role.organization_id && profile) {
            const current = multisiteUsersMap.get(role.organization_id) || []
            current.push({
              user_id: role.user_id,
              role_type: role.role_type,
              display_name: profile.display_name,
              email: profile.email,
              last_login: profile.last_login,
              last_sign_in_at: authUser?.last_sign_in_at || null,
              email_verified: profile.email_verified,
              is_active: profile.is_active,
              hasLoggedIn: authUser?.last_sign_in_at ? !!authUser.last_sign_in_at : !!profile.last_login,
              site_ids: role.site_ids
            })
            multisiteUsersMap.set(role.organization_id, current)
          }
        })
      }

      // Skapa bakåtkompatibel access map för befintlig kod
      const multisiteAccessMap = new Map<string, number>()
      multisiteUsersMap.forEach((users, orgId) => {
        multisiteAccessMap.set(orgId, users.length)
      })

      // Cases map
      if (casesError && !casesError.message.includes('permission denied')) {
        console.error('Error fetching cases:', casesError)
      }

      const casesMap = new Map<string, any[]>()
      casesData?.forEach(caseItem => {
        if (caseItem.customer_id) {
          const existing = casesMap.get(caseItem.customer_id) || []
          existing.push({
            id: caseItem.id,
            title: caseItem.title,
            description: caseItem.description,
            price: caseItem.price || 0,
            billing_status: caseItem.billing_status || 'pending',
            created_at: caseItem.created_at,
            case_type: 'private_case'
          })
          casesMap.set(caseItem.customer_id, existing)
        }
      })

      // Inbjudningar
      if (invitationsError && !invitationsError.message.includes('permission denied')) {
        console.error('Error fetching invitations:', invitationsError)
      }

      const invitationMap = new Map<string, 'pending' | 'active'>()
      invitationsData?.forEach(inv => {
        if (inv.customer_id) {
          if (inv.accepted_at) {
            invitationMap.set(inv.customer_id, 'active')
          } else if (new Date(inv.expires_at) > new Date()) {
            invitationMap.set(inv.customer_id, 'pending')
          }
        }
      })

      // Berika kunder med metrics
      const enrichedCustomers: CustomerSite[] = (customersData || []).map(customer => {
        const hasPortalAccess = portalAccessMap.has(customer.id)
        const invitationStatus = invitationMap.get(customer.id) || 'none'
        
        // Hämta cases för denna kund
        const customerCases = casesMap.get(customer.id) || []
        // casesValue = summan av ad_hoc contract_billing_items (ClickUp fasas ut)
        const casesValue = adHocMap.get(customer.id) ?? 0

        // Ackumulerat avtalsvärde: SUM(contract-items inom [contract_start_date, terminated_at || now()])
        // Används som fallback för avropsavtal (annual_value saknas men contract_start_date finns).
        const items = contractItemsByCustomer.get(customer.id) || []
        const startCutoff = customer.contract_start_date ? new Date(customer.contract_start_date) : null
        const endCutoff = customer.terminated_at ? new Date(customer.terminated_at) : new Date()
        const contractBilledAccum = items.reduce((sum, it) => {
          if (!it.billing_period_start) return sum + it.total_price
          const d = new Date(it.billing_period_start)
          if (startCutoff && d < startCutoff) return sum
          if (d > endCutoff) return sum
          return sum + it.total_price
        }, 0)
        const casesBillingBreakdown = {
          pending: customerCases.filter(c => c.billing_status === 'pending').length,
          sent: customerCases.filter(c => c.billing_status === 'sent').length,
          paid: customerCases.filter(c => c.billing_status === 'paid').length,
          skip: customerCases.filter(c => c.billing_status === 'skip').length
        }
        
        return {
          ...customer,
          healthScore: calculateHealthScore(customer),
          churnRisk: calculateChurnRisk(customer),
          renewalProbability: calculateRenewalProbability(customer),
          contractProgress: getContractProgress(
            customer.contract_start_date,
            customer.contract_end_date
          ),
          hasPortalAccess,
          invitationStatus: hasPortalAccess ? 'active' : invitationStatus,

          // Cases data
          casesCount: customerCases.length,
          casesValue,
          contractBilledAccum,
          casesBillingBreakdown,
          cases: customerCases,

          // Multi-kontrakt-refaktor (Fas 5): kopplade contracts-rader för denna kund.
          contracts: contractsByCustomer.get(customer.id) ?? [],
        }
      })

      // Konsolidera kunder
      const consolidated = consolidateCustomers(enrichedCustomers, multisiteAccessMap, multisiteUsersMap)
      setConsolidatedCustomers(consolidated)
      setContactsSearch(contactsSearchMap)
      setContactsMap(contactsSummaryMap)

    } catch (err) {
      console.error('Error fetching consolidated customers:', err)
      setError('Kunde inte hämta kunddata')
    } finally {
      setLoading(false)
    }
  }

  const consolidateCustomers = (
    customers: CustomerSite[], 
    multisiteAccessMap: Map<string, number>,
    multisiteUsersMap: Map<string, Array<{
      user_id: string
      role_type: string
      display_name: string | null
      email: string
      last_login: string | null
      last_sign_in_at: string | null
      email_verified: boolean | null
      is_active: boolean
      hasLoggedIn: boolean
      site_ids?: string[]
    }>>
  ): ConsolidatedCustomer[] => {
    const consolidatedMap = new Map<string, ConsolidatedCustomer>()
    
    customers.forEach(customer => {
      if (customer.is_multisite && customer.organization_id) {
        // Multisite customer - gruppera per organization_id
        const orgId = customer.organization_id
        
        if (!consolidatedMap.has(orgId)) {
          // Hitta huvudkontor för organisation
          const huvudkontor = customers.find(c => 
            c.organization_id === orgId && c.site_type === 'huvudkontor'
          ) || customer
          
          // Hämta användarinfo för denna organisation
          const orgUsers = multisiteUsersMap.get(orgId) || []
          const activeUsers = orgUsers.filter(u => u.hasLoggedIn)
          
          consolidatedMap.set(orgId, {
            id: orgId,
            organizationType: 'multisite',
            organizationId: orgId,
            
            // Använd huvudkontor info som primär info
            company_name: huvudkontor.company_name,
            organization_number: huvudkontor.organization_number,
            contact_person: huvudkontor.contact_person,
            contact_email: huvudkontor.contact_email,
            contact_phone: huvudkontor.contact_phone,
            contact_address: huvudkontor.contact_address,
            assigned_account_manager: huvudkontor.assigned_account_manager,
            account_manager_email: huvudkontor.account_manager_email,
            industry_category: huvudkontor.industry_category,
            customer_size: huvudkontor.customer_size,
            business_type: huvudkontor.business_type,
            customer_number: huvudkontor.customer_number,
            customer_group_id: huvudkontor.customer_group_id,
            fortnox_verified_at: huvudkontor.fortnox_verified_at ?? null,
            sales_person: huvudkontor.sales_person ?? null,

            sites: [],
            totalSites: 0,
            totalContractValue: 0,
            totalAnnualValue: 0,
            totalMonthlyValue: 0,
            portalAccessStatus: orgUsers.length > 0 ? 'partial' : 'none',
            activeUsersCount: activeUsers.length,
            pendingInvitationsCount: orgUsers.length - activeUsers.length,
            
            // Lägg till användarinfo
            multisiteUsers: orgUsers,
            
            // Cases initialization
            totalCasesValue: 0,
            totalCasesCount: 0,
            totalOrganizationValue: 0,
            casesBillingStatus: {
              pending: { count: 0, value: 0 },
              sent: { count: 0, value: 0 },
              paid: { count: 0, value: 0 },
              skip: { count: 0, value: 0 }
            },
            
            overallHealthScore: { 
              score: 0, 
              level: 'poor' as const, 
              color: '#ef4444',
              breakdown: {
                contractAge: { value: 0, weight: 0.25, score: 0 },
                communicationFrequency: { value: 0, weight: 0.25, score: 0 },
                supportTickets: { value: 0, weight: 0.25, score: 0 },
                paymentHistory: { value: 0, weight: 0.25, score: 0 }
              },
              tooltip: 'No data available'
            },
            highestChurnRisk: { score: 0, risk: 'low' as const, color: '#10b981', factors: [], tooltip: 'Low risk' },
            averageRenewalProbability: 0,
            contractCount: 0,
            allContracts: [],

            is_active: huvudkontor.is_active || false,
            isTerminated: false,
            isPaused: false,
            manualBilling: false,
            pausedUntil: null,
            effectiveEndDate: null,
            hasExpiringSites: false,
            hasHighRiskSites: false,
            
            created_at: huvudkontor.created_at,
            updated_at: huvudkontor.updated_at,
            headquarterCustomer: huvudkontor
          })
        }
        
        const org = consolidatedMap.get(orgId)!
        // Huvudkontoret hålls utanför sites — "enheter" är just enheterna.
        // HK:s egna värden räknas ändå in i aggregaten nedan (aggRows), så
        // äldre multisite-orgar där avtalet bor på HK (t.ex. Maserfrakt)
        // behåller samma siffror som tidigare.
        if (customer.site_type !== 'huvudkontor') {
          org.sites.push(customer)
        }

      } else {
        // Single-site customer
        consolidatedMap.set(customer.id, {
          id: customer.id,
          organizationType: 'single',
          organizationId: null,
          
          company_name: customer.company_name,
          organization_number: customer.organization_number,
          contact_person: customer.contact_person,
          contact_email: customer.contact_email,
          contact_phone: customer.contact_phone,
          contact_address: customer.contact_address,
          assigned_account_manager: customer.assigned_account_manager,
          account_manager_email: customer.account_manager_email,
          industry_category: customer.industry_category,
          customer_size: customer.customer_size,
          business_type: customer.business_type,
          customer_number: customer.customer_number,
          customer_group_id: customer.customer_group_id,
          fortnox_verified_at: customer.fortnox_verified_at ?? null,
          sales_person: customer.sales_person ?? null,

          sites: [customer],
          totalSites: 1,
          // Avropsavtal (ingen årspremie men start-datum finns) → ackumulerat debiterat som avtalsvärde
          // Normalavtal → annual_value × avtalstid (≥12 mån) eller annual_value (<12 mån)
          // Båda adderar adhoc (casesValue) så att AVTALSVÄRDE = avtalspremie × tid + utöver avtal
          totalContractValue: ((!customer.annual_value || customer.annual_value <= 0) && customer.contract_start_date)
            ? customer.contractBilledAccum + customer.casesValue
            : computeContractTotal(customer.annual_value, customer.contract_length) + customer.casesValue,
          totalAnnualValue: customer.annual_value || 0,
          totalMonthlyValue: customer.monthly_value || 0,
          portalAccessStatus: customer.hasPortalAccess ? 'full' : 'none',
          activeUsersCount: customer.hasPortalAccess ? 1 : 0,
          pendingInvitationsCount: customer.invitationStatus === 'pending' ? 1 : 0,
          
          // Cases data for single customer
          totalCasesValue: customer.casesValue,
          totalCasesCount: customer.casesCount,
          totalOrganizationValue:
            ((!customer.annual_value || customer.annual_value <= 0) && customer.contract_start_date)
              ? customer.contractBilledAccum + customer.casesValue
              : computeContractTotal(customer.annual_value, customer.contract_length) + customer.casesValue,
          casesBillingStatus: {
            pending: { 
              count: customer.casesBillingBreakdown.pending, 
              value: customer.cases?.filter(c => c.billing_status === 'pending').reduce((sum, c) => sum + c.price, 0) || 0 
            },
            sent: { 
              count: customer.casesBillingBreakdown.sent, 
              value: customer.cases?.filter(c => c.billing_status === 'sent').reduce((sum, c) => sum + c.price, 0) || 0 
            },
            paid: { 
              count: customer.casesBillingBreakdown.paid, 
              value: customer.cases?.filter(c => c.billing_status === 'paid').reduce((sum, c) => sum + c.price, 0) || 0 
            },
            skip: { 
              count: customer.casesBillingBreakdown.skip, 
              value: customer.cases?.filter(c => c.billing_status === 'skip').reduce((sum, c) => sum + c.price, 0) || 0 
            }
          },
          
          overallHealthScore: customer.healthScore,
          highestChurnRisk: customer.churnRisk,
          averageRenewalProbability: customer.renewalProbability.probability,
          nextRenewalDate: customer.effective_end_date || customer.contract_end_date,
          daysToNextRenewal: customer.effective_end_date
            ? Math.ceil((new Date(customer.effective_end_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : customer.contractProgress.daysRemaining,
          earliestContractStartDate: customer.contract_start_date,
          contractCount: customer.contracts.length ||
            ((Number(customer.annual_value) > 0 || customer.contract_start_date) ? 1 : 0),
          allContracts: (customer.contracts ?? [])
            .filter(c => !c.id.startsWith('synth-'))
            .map(c => ({
              ...c,
              siteId: customer.id,
              siteName: customer.site_name ?? null,
              siteCompanyName: customer.company_name,
            })),

          is_active: customer.is_active || false,
          isTerminated: !!customer.terminated_at,
          isPaused: !customer.terminated_at && !!customer.billing_paused_until && new Date(customer.billing_paused_until) > new Date(),
          manualBilling: !customer.terminated_at && customer.billing_active === false && !customer.billing_paused_until,
          pausedUntil: customer.billing_paused_until ?? null,
          effectiveEndDate: customer.effective_end_date || null,
          hasExpiringSites: customer.contractProgress.daysRemaining <= 90,
          hasHighRiskSites: customer.churnRisk.risk === 'high',
          
          created_at: customer.created_at,
          updated_at: customer.updated_at
        })
      }
    })
    
    // Beräkna aggregerade värden för multisite-organisationer
    consolidatedMap.forEach((org, orgId) => {
      if (org.organizationType === 'multisite') {
        // Stabil enhetsordning i alla listor/väljare
        org.sites.sort((a, b) =>
          (a.site_name ?? a.company_name ?? '').localeCompare(b.site_name ?? b.company_name ?? '', 'sv')
        )

        // HK ligger inte i org.sites men ska ingå i aggregaten (äldre orgar bär
        // avtalsdata på HK-raden). Guard mot dubbelräkning när headquarterCustomer
        // är fallback till en enhet (org utan riktig huvudkontor-rad).
        const hk = org.headquarterCustomer as CustomerSite | null
        const sites = hk && !org.sites.some(s => s.id === hk.id)
          ? [hk, ...org.sites]
          : org.sites

        // Alla riktiga kontrakt i organisationen, med enhetsreferens
        org.allContracts = sites.flatMap(site =>
          ((site.contracts ?? []) as ContractWithBilling[])
            .filter(c => !c.id.startsWith('synth-'))
            .map(c => ({
              ...c,
              siteId: site.id,
              siteName: site.site_name ?? null,
              siteCompanyName: site.company_name,
            }))
        ).sort((a, b) =>
          (a.siteName ?? a.siteCompanyName).localeCompare(b.siteName ?? b.siteCompanyName, 'sv')
          || ((a as any).display_order ?? 0) - ((b as any).display_order ?? 0)
        )

        // Aggregera värden — "enheter" räknar bara enheterna, inte HK
        org.totalSites = org.sites.length
        org.contractCount = sites.reduce((sum, site) => sum +
          ((site.contracts?.length ?? 0) ||
            ((Number(site.annual_value) > 0 || site.contract_start_date) ? 1 : 0)), 0)
        // Avropsavtal per site → ackumulerad debitering; normalavtal → annual_value × avtalstid
        // Adderar casesValue per site (adhoc) så att totalContractValue = premie × tid + utöver avtal
        org.totalContractValue = sites.reduce((sum, site) => {
          const isAvropsavtal = (!site.annual_value || site.annual_value <= 0) && !!site.contract_start_date
          const base = isAvropsavtal
            ? site.contractBilledAccum
            : computeContractTotal(site.annual_value, site.contract_length)
          return sum + base + site.casesValue
        }, 0)
        // Priset läses från huvudkontoret i första hand, annars summera sites som fallback
        const hq = org.headquarterCustomer
        org.totalAnnualValue = (hq?.annual_value ? Number(hq.annual_value) : 0)
          || sites.reduce((sum, site) => sum + (site.annual_value || 0), 0)
        org.totalMonthlyValue = (hq?.monthly_value ? Number(hq.monthly_value) : 0)
          || sites.reduce((sum, site) => sum + (site.monthly_value || 0), 0)
        
        // Aggregera cases-värden
        org.totalCasesValue = sites.reduce((sum, site) => sum + site.casesValue, 0)
        org.totalCasesCount = sites.reduce((sum, site) => sum + site.casesCount, 0)
        org.totalOrganizationValue = org.totalContractValue
        
        // Aggregera billing status
        org.casesBillingStatus = sites.reduce((acc, site) => {
          site.cases?.forEach(caseItem => {
            acc[caseItem.billing_status].count++
            acc[caseItem.billing_status].value += caseItem.price
          })
          return acc
        }, {
          pending: { count: 0, value: 0 },
          sent: { count: 0, value: 0 },
          paid: { count: 0, value: 0 },
          skip: { count: 0, value: 0 }
        })
        
        // Portal access status
        const sitesWithAccess = sites.filter(site => site.hasPortalAccess).length
        if (sitesWithAccess === sites.length) {
          org.portalAccessStatus = 'full'
        } else if (sitesWithAccess > 0 || org.activeUsersCount > 0) {
          org.portalAccessStatus = 'partial'
        } else {
          org.portalAccessStatus = 'none'
        }
        
        org.pendingInvitationsCount = sites.filter(site => site.invitationStatus === 'pending').length
        
        // Next renewal — prefer effective_end_date if terminated
        const nextRenewal = sites
          .filter(site => site.effective_end_date || site.contract_end_date)
          .sort((a, b) => {
            const dateA = new Date(a.effective_end_date || a.contract_end_date!).getTime()
            const dateB = new Date(b.effective_end_date || b.contract_end_date!).getTime()
            return dateA - dateB
          })[0]

        if (nextRenewal) {
          const renewalDate = nextRenewal.effective_end_date || nextRenewal.contract_end_date
          org.nextRenewalDate = renewalDate
          org.daysToNextRenewal = renewalDate
            ? Math.ceil((new Date(renewalDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : nextRenewal.contractProgress.daysRemaining
        }
        
        // Earliest contract start
        const earliestStart = sites
          .filter(site => site.contract_start_date)
          .sort((a, b) => new Date(a.contract_start_date!).getTime() - new Date(b.contract_start_date!).getTime())[0]
        
        if (earliestStart) {
          org.earliestContractStartDate = earliestStart.contract_start_date
        }

        // Health/churn/förnyelse på ORG-AGGREGAT i stället för per enhet.
        // Per-enhet-beräkning straffar multisite systematiskt: varje enhet får
        // "lågt kontraktsvärde" (<50k) + "första kontraktsperioden" fast
        // organisationen som helhet är stor och stabil. Aggregatet använder
        // summerad årspremie + tidigaste start/nästa förnyelse.
        const aggBase = hk ?? org.sites[0]
        if (aggBase) {
          const aggCustomer = {
            ...aggBase,
            annual_value: org.totalAnnualValue,
            total_contract_value: org.totalContractValue,
            contract_start_date: org.earliestContractStartDate ?? aggBase.contract_start_date,
            contract_end_date: org.nextRenewalDate ?? aggBase.contract_end_date,
          }
          org.overallHealthScore = calculateHealthScore(aggCustomer as any)
          org.highestChurnRisk = calculateChurnRisk(aggCustomer as any)
          org.averageRenewalProbability = calculateRenewalProbability(aggCustomer as any).probability
        }

        // Status flags
        // Bara rader med eget slutdatum: en enhet utan avtalsdatum (avtalet bor
        // i contracts, enheten ingår via omfattningen) gav daysRemaining 0 och
        // flaggade hela organisationen som "löper ut" och hög risk.
        const datedSites = sites.filter(site => !!site.contract_end_date)
        org.hasExpiringSites = datedSites.some(site => site.contractProgress.daysRemaining <= 90)
        org.hasHighRiskSites = datedSites.some(site => site.churnRisk.risk === 'high')

        // Termination — org is terminated if ALL sites are terminated
        org.isTerminated = sites.every(site => !!site.terminated_at)
        // Paus = uttrycklig fakturapaus (billing_paused_until). Avstängd fakturering
        // utan pausdatum betyder "faktureras manuellt i Fortnox", inte pausad.
        org.isPaused = !org.isTerminated && sites.some(site =>
          !!site.billing_paused_until && new Date(site.billing_paused_until) > new Date())
        org.manualBilling = !org.isTerminated && !org.isPaused && sites.every(site => site.billing_active === false)
        const pausedSites = sites.filter(s => s.billing_paused_until)
        org.pausedUntil = pausedSites.length > 0
          ? pausedSites.sort((a, b) => (a.billing_paused_until ?? '').localeCompare(b.billing_paused_until ?? ''))[0].billing_paused_until ?? null
          : null
        const terminatedSites = sites.filter(s => s.effective_end_date)
        if (terminatedSites.length > 0) {
          // Use the earliest effective_end_date across sites
          const earliest = terminatedSites.sort((a, b) =>
            new Date(a.effective_end_date!).getTime() - new Date(b.effective_end_date!).getTime()
          )[0]
          org.effectiveEndDate = earliest.effective_end_date
        }
      }
    })
    
    const result = Array.from(consolidatedMap.values())
    
    // DEBUG: Log consolidation result
    return result
  }

  // Beräkna analytics baserat på consolidated customers
  const analytics = useMemo<ConsolidatedAnalytics>(() => {
    if (!consolidatedCustomers.length) {
      return {
        totalOrganizations: 0,
        totalSites: 0,
        multisiteOrganizations: 0,
        singleCustomers: 0,
        portfolioValue: 0,
        renewalValue30Days: 0,
        renewalValue90Days: 0,
        averageContractValue: 0,
        averageHealthScore: 0,
        organizationsAtRisk: 0,
        monthlyGrowth: 0,
        totalCustomers: 0,
        activeCustomers: 0,
        terminatedCount: 0,
        netRevenueRetention: 100,
        highRiskCount: 0,
        topOrganizationsByValue: [],
        organizationsAtRiskList: [],
        upcomingRenewals: [],
        portalAccessStats: { fullAccess: 0, partialAccess: 0, noAccess: 0 }
      }
    }

    // Exkludera uppsagda kunder från alla finansiella/operativa KPI:er
    const active = consolidatedCustomers.filter(c => !c.isTerminated)
    const terminatedCount = consolidatedCustomers.length - active.length

    const multisiteOrgs = active.filter(c => c.organizationType === 'multisite')
    const singleCustomers = active.filter(c => c.organizationType === 'single')

    const portfolioValue = active.reduce((sum, c) => sum + c.totalContractValue, 0)
    const averageContractValue = portfolioValue / (active.length || 1)
    const averageHealthScore = active.reduce((sum, c) => sum + c.overallHealthScore.score, 0) / (active.length || 1)

    const organizationsAtRiskCount = active.filter(c =>
      c.highestChurnRisk.risk === 'high' || c.hasHighRiskSites
    ).length

    const totalSites = active.reduce((sum, c) => sum + c.totalSites, 0)

    // Portal access stats
    const portalAccessStats = active.reduce(
      (stats, c) => {
        stats[c.portalAccessStatus === 'full' ? 'fullAccess' :
               c.portalAccessStatus === 'partial' ? 'partialAccess' : 'noAccess']++
        return stats
      },
      { fullAccess: 0, partialAccess: 0, noAccess: 0 }
    )

    // Top organizations by value
    const topOrganizationsByValue = [...active]
      .sort((a, b) => b.totalContractValue - a.totalContractValue)
      .slice(0, 10)

    // Organizations at risk
    const organizationsAtRiskList = active
      .filter(c => c.highestChurnRisk.risk === 'high' || c.hasHighRiskSites)
      .sort((a, b) => b.highestChurnRisk.score - a.highestChurnRisk.score)
      .slice(0, 10)

    // Upcoming renewals
    const upcomingRenewals = active
      .filter(c => c.daysToNextRenewal && c.daysToNextRenewal > 0 && c.daysToNextRenewal <= 90)
      .sort((a, b) => (a.daysToNextRenewal || 0) - (b.daysToNextRenewal || 0))

    // Additional metrics for KPI cards
    const activeCustomersCount = active.filter(c => c.is_active).length

    return {
      totalOrganizations: active.length,
      totalSites,
      multisiteOrganizations: multisiteOrgs.length,
      singleCustomers: singleCustomers.length,
      portfolioValue,
      renewalValue30Days: active
        .filter(c => c.daysToNextRenewal != null && c.daysToNextRenewal > 0 && c.daysToNextRenewal <= 30)
        .reduce((sum, c) => sum + c.totalContractValue, 0),
      renewalValue90Days: active
        .filter(c => c.daysToNextRenewal != null && c.daysToNextRenewal > 0 && c.daysToNextRenewal <= 90)
        .reduce((sum, c) => sum + c.totalContractValue, 0),
      averageContractValue,
      averageHealthScore,
      organizationsAtRisk: organizationsAtRiskCount,
      monthlyGrowth: 0,

      // KPI Cards properties
      totalCustomers: active.length,
      activeCustomers: activeCustomersCount,
      terminatedCount,
      netRevenueRetention: 0,
      highRiskCount: organizationsAtRiskCount,

      topOrganizationsByValue,
      organizationsAtRiskList,
      upcomingRenewals,
      portalAccessStats
    }
  }, [consolidatedCustomers])

  // Filter function för consolidated customers
  const filterCustomers = (filters: {
    search?: string
    status?: 'all' | 'active' | 'inactive' | 'expiring' | 'terminated'
    manager?: string
    industry?: string
    healthScore?: 'all' | 'excellent' | 'good' | 'fair' | 'poor'
    portalAccess?: 'all' | 'full' | 'partial' | 'none'
    organizationType?: 'all' | 'multisite' | 'single'
    minValue?: number
    maxValue?: number
  }) => {
    return consolidatedCustomers.filter(customer => {
      // Sökfilter - sök i organisation och alla sites
      if (filters.search) {
        const searchLower = filters.search.toLowerCase()
        const matchesOrg =
          customer.company_name?.toLowerCase().includes(searchLower) ||
          customer.contact_person?.toLowerCase().includes(searchLower) ||
          customer.contact_email?.toLowerCase().includes(searchLower) ||
          customer.organization_number?.includes(filters.search) ||
          customer.customer_number?.toString().includes(filters.search)
        
        const matchesSites = customer.sites.some(site =>
          site.company_name?.toLowerCase().includes(searchLower) ||
          site.contact_person?.toLowerCase().includes(searchLower) ||
          site.contact_email?.toLowerCase().includes(searchLower) ||
          site.site_name?.toLowerCase().includes(searchLower) ||
          site.organization_number?.includes(filters.search)
        )

        // Search in customer contacts
        const matchesContacts = customer.sites.some(site => {
          const strs = contactsSearch.get(site.id)
          return strs?.some(s => s.includes(searchLower))
        })

        if (!matchesOrg && !matchesSites && !matchesContacts) return false
      }
      
      // Organization type filter
      if (filters.organizationType && filters.organizationType !== 'all') {
        if (customer.organizationType !== filters.organizationType) return false
      }
      
      // Status filter
      if (filters.status && filters.status !== 'all') {
        if (filters.status === 'active' && !customer.is_active) return false
        if (filters.status === 'inactive' && customer.is_active) return false
        if (filters.status === 'expiring' && !customer.hasExpiringSites) return false
        if (filters.status === 'terminated' && !customer.isTerminated) return false
      }
      
      // Manager filter
      if (filters.manager && filters.manager !== 'all') {
        if (customer.assigned_account_manager !== filters.manager) return false
      }
      
      // Industry filter
      if (filters.industry && filters.industry !== 'all') {
        if (customer.industry_category !== filters.industry) return false
      }
      
      // Health Score filter
      if (filters.healthScore && filters.healthScore !== 'all') {
        if (customer.overallHealthScore.level !== filters.healthScore) return false
      }
      
      // Portal Access filter
      if (filters.portalAccess && filters.portalAccess !== 'all') {
        if (customer.portalAccessStatus !== filters.portalAccess) return false
      }
      
      // Value filters
      if (filters.minValue && customer.totalContractValue < filters.minValue) return false
      if (filters.maxValue && customer.totalContractValue > filters.maxValue) return false
      
      return true
    })
  }

  // Förfiltrerad lista utan uppsagda kunder — för analytics/diagram
  const activeConsolidatedCustomers = useMemo(
    () => consolidatedCustomers.filter(c => !c.isTerminated),
    [consolidatedCustomers]
  )

  const refresh = () => {
    setRefreshKey(prev => prev + 1)
  }

  const getContactsForOrganization = (org: ConsolidatedCustomer): ContactSummary[] => {
    return org.sites.flatMap(site => contactsMap.get(site.id) || [])
  }

  return {
    consolidatedCustomers,
    activeConsolidatedCustomers,
    analytics,
    loading,
    error,
    filterCustomers,
    refresh,
    getContactsForOrganization
  }
}

// Re-export all types to ensure they're available 
export { useConsolidatedCustomers as default }
export type { CustomerSite, PortalAccessStatus, ConsolidatedCustomer, ConsolidatedAnalytics }