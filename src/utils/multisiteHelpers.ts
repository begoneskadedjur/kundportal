// src/utils/multisiteHelpers.ts - Hjälpfunktioner för multisite-hantering

import { supabase } from '../lib/supabase'

/**
 * Kontrollerar om en kund är en multisite-kund
 */
export function isMultisiteCustomer(customer: any): boolean {
  return customer?.is_multisite === true
}

/**
 * Returnerar kundens typ baserat på site_type
 */
export function getCustomerType(customer: any): 'huvudkontor' | 'enhet' | 'standard' {
  if (!customer) return 'standard'
  
  if (!isMultisiteCustomer(customer)) {
    return 'standard'
  }
  
  if (customer.site_type === 'huvudkontor') {
    return 'huvudkontor'
  }
  
  if (customer.site_type === 'enhet') {
    return 'enhet'
  }
  
  return 'standard'
}

/**
 * Returnerar visningsnamnet för en kund
 * För multisite-enheter: använder site_name eller company_name
 * För vanliga kunder: använder alltid company_name
 */
export function getCustomerDisplayName(customer: any): string {
  if (!customer) return 'Okänd kund'
  
  // För vanliga kunder, använd alltid company_name
  if (!isMultisiteCustomer(customer)) {
    return customer.company_name || 'Okänd kund'
  }
  
  // För multisite-enheter, prioritera site_name
  if (customer.site_type === 'enhet' && customer.site_name) {
    return customer.site_name
  }
  
  // Fallback till company_name
  return customer.company_name || 'Okänd kund'
}

/**
 * Returnerar fullständigt namn för en multisite-enhet
 * Format: "Organisationsnamn - Enhetsnamn"
 */
export function getFullSiteName(customer: any): string {
  if (!customer) return 'Okänd kund'
  
  // För vanliga kunder, returnera bara company_name
  if (!isMultisiteCustomer(customer)) {
    return customer.company_name || 'Okänd kund'
  }
  
  // För huvudkontor, returnera bara company_name
  if (customer.site_type === 'huvudkontor') {
    return customer.company_name || 'Okänd organisation'
  }
  
  // För enheter, returnera fullständigt namn om möjligt
  if (customer.site_type === 'enhet') {
    // Company name för enheter är redan formaterat som "Organisation - Enhet"
    return customer.company_name || customer.site_name || 'Okänd enhet'
  }
  
  return customer.company_name || 'Okänd kund'
}

/**
 * Hämtar hela organisationshierarkin för ett organization_id
 */
export async function getOrganizationHierarchy(organizationId: string) {
  try {
    // Hämta huvudkontor
    const { data: huvudkontor, error: hkError } = await supabase
      .from('customers')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('site_type', 'huvudkontor')
      .eq('is_multisite', true)
      .maybeSingle()
    
    if (hkError) {
      console.error('Error fetching huvudkontor:', hkError)
      return null
    }
    
    // Hämta alla enheter
    const { data: enheter, error: enheterError } = await supabase
      .from('customers')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('site_type', 'enhet')
      .eq('is_multisite', true)
      .order('site_name')
    
    if (enheterError) {
      console.error('Error fetching enheter:', enheterError)
      return null
    }
    
    return {
      huvudkontor,
      enheter: enheter || []
    }
  } catch (error) {
    console.error('Error in getOrganizationHierarchy:', error)
    return null
  }
}

/**
 * Validerar om en customer ID är ett huvudkontor
 */
export async function isHuvudkontor(customerId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from('customers')
      .select('site_type, is_multisite')
      .eq('id', customerId)
      .single()
    
    if (error || !data) return false
    
    return data.is_multisite === true && data.site_type === 'huvudkontor'
  } catch (error) {
    console.error('Error checking if huvudkontor:', error)
    return false
  }
}

/**
 * Löser upp organisationsnummer för en kund, med arv från huvudkontoret.
 *
 * Multisite-enheter saknar ofta eget organization_number och följer då
 * huvudkontorets. Returnerar kundens eget org.nr om det finns, annars
 * huvudkontorets (via parent_customer_id), annars null.
 *
 * Samma mönster som resolveContractEndDate i recurringScheduleService.
 */
export async function resolveOrganizationNumber(
  customerId: string,
  ownOrgNr?: string | null
): Promise<string | null> {
  if (ownOrgNr) return ownOrgNr

  const { data: customer, error } = await supabase
    .from('customers')
    .select('organization_number, parent_customer_id')
    .eq('id', customerId)
    .single()

  if (error || !customer) {
    console.error('resolveOrganizationNumber: kunde inte hämta kund', customerId, error)
    return ownOrgNr ?? null
  }

  if (customer.organization_number) return customer.organization_number
  if (!customer.parent_customer_id) return null

  const { data: parent, error: parentError } = await supabase
    .from('customers')
    .select('organization_number')
    .eq('id', customer.parent_customer_id)
    .single()

  if (parentError || !parent) {
    console.error('resolveOrganizationNumber: kunde inte hämta huvudkontor', customer.parent_customer_id, parentError)
    return null
  }

  return parent.organization_number ?? null
}

/**
 * Synkron variant av org.nr-arvet när både enheten och huvudkontoret
 * redan finns i minnet (undviker extra DB-anrop).
 */
export function inheritOrgNr(
  site: { organization_number?: string | null },
  parent?: { organization_number?: string | null } | null
): string | null {
  return site.organization_number || parent?.organization_number || null
}

/** Kontaktuppgifter som kan ärvas från huvudkontoret till en enhet. */
export interface SiteContactFields {
  contact_person?: string | null
  contact_phone?: string | null
  contact_email?: string | null
  contact_address?: string | null
  billing_email?: string | null
  billing_address?: string | null
  /** Fakturamärkning ("Er referens"). Ärvs så att enheter under samma avtal
   *  slipper upprepa huvudkontorets PO-nummer på varje enhet. */
  billing_reference?: string | null
}

/**
 * Avtalsdelens uppgifter som kan ärvas till enheterna i delen (Avtalskarta 2).
 * Delens invoice_reference motsvarar enhetens billing_reference.
 */
export interface PartContactFields {
  contact_person?: string | null
  contact_phone?: string | null
  contact_email?: string | null
  invoice_reference?: string | null
}

/** Varifrån ett kontaktfält kom: enhetens eget, avtalsdelen eller huvudkontoret. */
export type SiteContactSource = 'enhet' | 'del' | 'kund'

export interface ResolvedSiteContact extends SiteContactFields {
  /** Fälten som saknades på enheten och därför hämtades från delen eller huvudkontoret. */
  inheritedFields: (keyof SiteContactFields)[]
  /** Källa per fält som fick ett värde. Fält utan värde saknas. */
  sources: Partial<Record<keyof SiteContactFields, SiteContactSource>>
}

/**
 * Löser upp en enhets kontaktuppgifter med arv från huvudkontoret, fält för
 * fält. Enheten vinner alltid där den har ett eget värde; huvudkontoret
 * används bara för att fylla luckor.
 *
 * Arvet redovisas i inheritedFields så att gränssnittet kan säga varifrån en
 * uppgift kommer. 16 av 65 enheter saknar egen adress, och en koordinator som
 * ser huvudkontorets adress utan förklaring tror att den gäller besöket.
 *
 * Synkron eftersom både enheten och huvudkontoret redan finns i minnet när
 * ärendet skapas. Samma mönster som inheritOrgNr ovan.
 *
 * Avtalskarta 2: en valfri avtalsdel ligger mellan enheten och huvudkontoret
 * (enhet → del → kund). Utan del är resultatet detsamma som tidigare.
 */
export function resolveSiteContact(
  site: SiteContactFields,
  parent?: SiteContactFields | null,
  part?: PartContactFields | null
): ResolvedSiteContact {
  const keys: (keyof SiteContactFields)[] = [
    'contact_person',
    'contact_phone',
    'contact_email',
    'contact_address',
    'billing_email',
    'billing_address',
    'billing_reference',
  ]

  const partValue = (key: keyof SiteContactFields): string | null => {
    if (!part) return null
    switch (key) {
      case 'contact_person':
        return part.contact_person || null
      case 'contact_phone':
        return part.contact_phone || null
      case 'contact_email':
        return part.contact_email || null
      case 'billing_reference':
        return part.invoice_reference || null
      default:
        return null
    }
  }

  const out: ResolvedSiteContact = { inheritedFields: [], sources: {} }
  for (const key of keys) {
    const own = site[key]
    if (own) {
      out[key] = own
      out.sources[key] = 'enhet'
      continue
    }
    const fromPart = partValue(key)
    if (fromPart) {
      out[key] = fromPart
      out.sources[key] = 'del'
      out.inheritedFields.push(key)
      continue
    }
    const inherited = parent?.[key] ?? null
    out[key] = inherited
    if (inherited) {
      out.inheritedFields.push(key)
      out.sources[key] = 'kund'
    }
  }
  return out
}

/**
 * Hämtar regioner för en organisation
 */
export async function getOrganizationRegions(organizationId: string): Promise<string[]> {
  try {
    const { data, error } = await supabase
      .from('customers')
      .select('region')
      .eq('organization_id', organizationId)
      .eq('site_type', 'enhet')
      .eq('is_multisite', true)
      .not('region', 'is', null)
    
    if (error || !data) return []
    
    // Extrahera unika regioner
    const regions = [...new Set(data.map(d => d.region).filter(Boolean))]
    return regions.sort()
  } catch (error) {
    console.error('Error fetching organization regions:', error)
    return []
  }
}

/**
 * Kontrollerar om en användare har tillgång till en specifik enhet
 */
export function canUserAccessSite(userRole: any, siteId: string): boolean {
  if (!userRole) return false
  
  // Verksamhetschef har tillgång till alla enheter i organisationen
  if (userRole.role_type === 'verksamhetschef' || userRole.role_type === 'quality_manager') {
    return true
  }
  
  // Platsansvarig har bara tillgång till sina specifika enheter
  if (userRole.role_type === 'platsansvarig' || userRole.role_type === 'site_manager') {
    return userRole.site_ids?.includes(siteId) || false
  }
  
  // Regionchef - behöver kontrollera region (hanteras separat)
  if (userRole.role_type === 'regionchef' || userRole.role_type === 'regional_manager') {
    // Detta kräver att vi kontrollerar regionens enheter
    // Returnerar true här och låter anropande kod hantera regionfiltrering
    return true
  }
  
  return false
}

/**
 * Formaterar organisationsdata för visning
 */
export function formatOrganizationData(org: any) {
  if (!org) return null
  
  return {
    id: org.organization_id || org.id,
    name: org.company_name || org.organization_name,
    organizationNumber: org.organization_number,
    billingAddress: org.billing_address || org.contact_address,
    billingType: org.billing_type || 'consolidated',
    primaryContactEmail: org.contact_email,
    primaryContactPhone: org.contact_phone,
    isActive: org.is_active !== false
  }
}