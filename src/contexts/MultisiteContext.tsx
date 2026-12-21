import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import { useImpersonation } from './ImpersonationContext'
import { 
  MultisiteOrganization, 
  OrganizationSite, 
  MultisiteUserRole, 
  MultisiteUserRoleType,
  MultisitePermissions,
  getPermissionsForRole 
} from '../types/multisite'
import { 
  isMultisiteCustomer, 
  getOrganizationHierarchy, 
  canUserAccessSite,
  formatOrganizationData 
} from '../utils/multisiteHelpers'
import toast from 'react-hot-toast'
import { expandSiteIdsWithRegionUnits } from '../shared/siteHierarchy'

/** PostgREST-filter: valda siter plus vanliga enheter vars region är en av dem (regionskund). */
const regionalSiteFilter = (ids: readonly string[]): string =>
  `id.in.(${ids.join(',')}),region_customer_id.in.(${ids.join(',')})`

/**
 * Site med regionsmärkning. is_regional=true betyder region (polygon i customer_regions),
 * false en vanlig enhet. region_customer_id = regionen en vanlig enhet ligger i.
 * Fälten läses bara när organization.is_regional är satt.
 */
export type MultisiteSite = OrganizationSite & {
  is_regional?: boolean
  region_customer_id?: string | null
}

interface MultisiteContextType {
  // Organization data
  organization: MultisiteOrganization | null
  sites: MultisiteSite[]
  userRole: MultisiteUserRole | null
  permissions: MultisitePermissions
  
  // Current selections
  currentSite: OrganizationSite | null
  setCurrentSite: (site: OrganizationSite | null) => void
  
  // Customer data for current site
  currentCustomer: any | null
  
  // Access control
  accessibleSites: MultisiteSite[]
  canAccessSite: (siteId: string) => boolean
  canManageUsers: () => boolean
  canInviteRole: (roleType: MultisiteUserRoleType) => boolean
  
  // Data management
  loading: boolean
  error: string | null
  refreshData: () => Promise<void>
}

const defaultPermissions: MultisitePermissions = {
  canViewAllSites: false,
  canCreateSites: false,
  canManageUsers: false,
  canInviteQualityManagers: false,
  canInviteRegionalManagers: false,
  canInviteSiteManagers: false,
  canEditSiteDetails: false,
  canViewTrafficLight: false,
  canRequestService: false,
}

const MultisiteContext = createContext<MultisiteContextType>({
  organization: null,
  sites: [],
  userRole: null,
  permissions: defaultPermissions,
  currentSite: null,
  setCurrentSite: () => {},
  currentCustomer: null,
  accessibleSites: [],
  canAccessSite: () => false,
  canManageUsers: () => false,
  canInviteRole: () => false,
  loading: false,
  error: null,
  refreshData: async () => {},
})

export function useMultisite() {
  const context = useContext(MultisiteContext)
  if (!context) {
    throw new Error('useMultisite must be used within MultisiteProvider')
  }
  return context
}

interface MultisiteProviderProps {
  children: React.ReactNode
}

export function MultisiteProvider({ children }: MultisiteProviderProps) {
  const { profile } = useAuth()
  const {
    isImpersonating,
    impersonatedOrganizationId,
    impersonatedRoleType,
    impersonatedSiteIds
  } = useImpersonation()
  const [organization, setOrganization] = useState<MultisiteOrganization | null>(null)
  const [sites, setSites] = useState<MultisiteSite[]>([])
  const [userRole, setUserRole] = useState<MultisiteUserRole | null>(null)
  const [currentSite, setCurrentSite] = useState<OrganizationSite | null>(null)
  const [currentCustomer, setCurrentCustomer] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Fetch multisite data for impersonation (loads org + sites for the impersonated role)
  const fetchImpersonatedData = useCallback(async () => {
    if (!impersonatedOrganizationId || !impersonatedRoleType) {
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    try {
      // Build a synthetic role object from impersonation state
      const syntheticRole: MultisiteUserRole = {
        id: 'impersonated',
        user_id: 'impersonated',
        organization_id: impersonatedOrganizationId,
        role_type: impersonatedRoleType,
        site_ids: impersonatedSiteIds,
        region: null,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
      setUserRole(syntheticRole)

      // Fetch organization (huvudkontor)
      const { data: orgData } = await supabase
        .from('customers')
        .select('*')
        .eq('organization_id', impersonatedOrganizationId)
        .eq('site_type', 'huvudkontor')
        .eq('is_active', true)
        .maybeSingle()

      if (orgData) {
        setOrganization({
          id: orgData.id,
          organization_id: orgData.organization_id,
          name: orgData.company_name,
          organization_name: orgData.company_name,
          organization_number: orgData.organization_number,
          billing_type: 'consolidated' as const,
          primary_contact_email: orgData.contact_email,
          primary_contact_phone: orgData.contact_phone,
          billing_address: orgData.billing_address,
          is_active: orgData.is_active,
          created_at: orgData.created_at,
          updated_at: orgData.updated_at,
          is_regional: orgData.is_regional ?? false,
        })
      }

      // Fetch sites with role-based filtering (same logic as normal flow)
      let sitesQuery = supabase
        .from('customers')
        .select('*')
        .eq('organization_id', impersonatedOrganizationId)
        .eq('site_type', 'enhet')
        .eq('is_active', true)

      if (impersonatedRoleType !== 'verksamhetschef' && impersonatedSiteIds && impersonatedSiteIds.length > 0) {
        // Regionskund: en vald region ger även de vanliga enheterna i regionen
        sitesQuery = orgData?.is_regional
          ? sitesQuery.or(regionalSiteFilter(impersonatedSiteIds))
          : sitesQuery.in('id', impersonatedSiteIds)
      }

      const { data: sitesData } = await sitesQuery
        .order('region', { ascending: true })
        .order('site_name', { ascending: true })

      const mappedSites = (sitesData || []).map(customer => ({
        id: customer.id,
        organization_id: customer.organization_id,
        site_name: customer.site_name || customer.company_name,
        site_code: customer.site_code,
        address: customer.contact_address,
        region: customer.region,
        contact_person: customer.contact_person,
        contact_email: customer.contact_email,
        contact_phone: customer.contact_phone,
        customer_id: customer.id,
        is_primary: false,
        is_active: customer.is_active,
        created_at: customer.created_at,
        updated_at: customer.updated_at,
        is_multisite: customer.is_multisite,
        site_type: customer.site_type,
        company_name: customer.company_name,
        // Regionskund: skiljer region (polygon) från vanlig enhet; ignoreras av icke-regionala vyer
        is_regional: (customer as { is_regional?: boolean | null }).is_regional ?? false,
        region_customer_id: customer.region_customer_id ?? null
      }))

      setSites(mappedSites)
      if (mappedSites.length === 1) setCurrentSite(mappedSites[0])
    } catch (err) {
      console.error('Error fetching impersonated multisite data:', err)
      setError('Kunde inte hämta organisationsdata')
    } finally {
      setLoading(false)
    }
  }, [impersonatedOrganizationId, impersonatedRoleType, impersonatedSiteIds])

  // Fetch multisite data
  const fetchMultisiteData = useCallback(async () => {
    if (!profile?.user_id) {
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    try {
      // Check if user has a multisite role
      const { data: roleData, error: roleError } = await supabase
        .from('multisite_user_roles')
        .select('*')
        .eq('user_id', profile.user_id)
        .eq('is_active', true)
        .maybeSingle()

      if (roleError) {
        console.error('Error fetching multisite role:', roleError)
        throw roleError
      }

      if (!roleData) {
        // User is not part of a multisite organization - this is normal for admin/koordinatorer
        setLoading(false)
        return
      }

      setUserRole(roleData)

      // Fetch organization (huvudkontor customer)
      const { data: orgData, error: orgError } = await supabase
        .from('customers')
        .select('*')
        .eq('organization_id', roleData.organization_id)
        .eq('site_type', 'huvudkontor')
        .eq('is_active', true)
        .maybeSingle()

      if (orgError) {
        console.error('Error fetching organization:', orgError)
        throw orgError
      }
      
      if (!orgData) {
        console.warn('No huvudkontor found for organization:', roleData.organization_id)
        // Graceful degradation - create basic organization from user role data
        const fallbackOrganization = {
          id: roleData.organization_id,
          organization_id: roleData.organization_id,
          name: 'Organisation (okänt namn)',
          organization_name: 'Organisation (okänt namn)',
          organization_number: null,
          billing_type: 'consolidated' as const,
          primary_contact_email: null,
          primary_contact_phone: null,
          billing_address: null,
          is_active: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }
        setOrganization(fallbackOrganization)
        // Continue to try to fetch sites even without huvudkontor
      } else {
        // Map customer fields to organization structure
        // VIKTIGT: id ska vara huvudkontorets customer.id, inte organization_id
        const organization = {
          id: orgData.id, // Använd huvudkontorets customer.id
          organization_id: orgData.organization_id, // Behåll organization_id separat
          name: orgData.company_name,
          organization_name: orgData.company_name, // For backwards compatibility
          organization_number: orgData.organization_number,
          billing_type: 'consolidated' as const,
          primary_contact_email: orgData.contact_email,
          primary_contact_phone: orgData.contact_phone,
          billing_address: orgData.billing_address,
          is_active: orgData.is_active,
          created_at: orgData.created_at,
          updated_at: orgData.updated_at,
          is_regional: orgData.is_regional ?? false,
        }
        setOrganization(organization)
      }

      // Fetch sites based on role (enheter customers)
      
      let sitesQuery = supabase
        .from('customers')
        .select('*')
        .eq('organization_id', roleData.organization_id)
        .eq('site_type', 'enhet')
        .eq('is_active', true)

      // Apply role-based filtering
      // Regionskund: en vald region ger även de vanliga enheterna i regionen
      // (customers.region_customer_id). Övriga organisationer som förut.
      const regionalOrg = orgData?.is_regional === true
      if (roleData.role_type === 'regionchef' && roleData.site_ids && roleData.site_ids.length > 0) {
        // FIX: Regionchef uses site_ids, not region filtering
        sitesQuery = regionalOrg ? sitesQuery.or(regionalSiteFilter(roleData.site_ids)) : sitesQuery.in('id', roleData.site_ids)
      } else if (roleData.role_type === 'platsansvarig' && roleData.site_ids) {
        sitesQuery = regionalOrg && roleData.site_ids.length > 0
          ? sitesQuery.or(regionalSiteFilter(roleData.site_ids))
          : sitesQuery.in('id', roleData.site_ids)
      }

      const { data: sitesData, error: sitesError } = await sitesQuery
        .order('region', { ascending: true })
        .order('site_name', { ascending: true })
      
      if (sitesError) {
        console.error('Error fetching sites:', sitesError)
        // Don't throw - graceful degradation
        setSites([])
        setLoading(false)
        return
      }
      
      // Map customer data to OrganizationSite structure
      const sites = (sitesData || []).map(customer => ({
        id: customer.id,
        organization_id: customer.organization_id,
        site_name: customer.site_name || customer.company_name,
        site_code: customer.site_code,
        address: customer.contact_address,
        region: customer.region,
        contact_person: customer.contact_person,
        contact_email: customer.contact_email,
        contact_phone: customer.contact_phone,
        customer_id: customer.id, // Site IS the customer now
        is_primary: false,
        is_active: customer.is_active,
        created_at: customer.created_at,
        updated_at: customer.updated_at,
        // Lägg till nödvändiga fält för getCustomerDisplayName
        is_multisite: customer.is_multisite,
        site_type: customer.site_type,
        company_name: customer.company_name,
        // Regionskund: skiljer region (polygon) från vanlig enhet; ignoreras av icke-regionala vyer
        is_regional: (customer as { is_regional?: boolean | null }).is_regional ?? false,
        region_customer_id: customer.region_customer_id ?? null
      }))

      setSites(sites)

      // Set default current site if only one available
      if (sites && sites.length === 1) {
        setCurrentSite(sites[0])
      }
    } catch (err) {
      console.error('Error fetching multisite data:', err)
      setError('Kunde inte hämta multisite-data')
      toast.error('Problem med att ladda organisationsdata')
    } finally {
      setLoading(false)
    }
  }, [profile?.user_id])

  useEffect(() => {
    if (isImpersonating && impersonatedOrganizationId) {
      // Reset state before loading impersonated data
      setOrganization(null)
      setSites([])
      setUserRole(null)
      setCurrentSite(null)
      fetchImpersonatedData()
    } else if (!isImpersonating) {
      fetchMultisiteData()
    }
  }, [isImpersonating, impersonatedOrganizationId, fetchImpersonatedData, fetchMultisiteData])

  // Fetch customer data when currentSite changes
  useEffect(() => {
    const fetchCustomerForSite = async () => {
      if (!currentSite) {
        setCurrentCustomer(null)
        return
      }

      try {
        // Site IS the customer now, so we just need to fetch the full customer data
        const { data: customer, error } = await supabase
          .from('customers')
          .select('*')
          .eq('id', currentSite.id)
          .single()

        if (error) throw error
        setCurrentCustomer(customer)
      } catch (error) {
        console.error('Error fetching customer for site:', error)
        setCurrentCustomer(null)
      }
    }

    fetchCustomerForSite()
  }, [currentSite])

  // Calculate permissions based on role
  const permissions = userRole 
    ? getPermissionsForRole(userRole.role_type)
    : defaultPermissions

  // Regionskund: valda regioner ger även regionens vanliga enheter. Andra
  // organisationer: exakt site_ids som förut.
  const isRegionalOrg = organization?.is_regional === true
  const allowedSiteIds = isRegionalOrg
    ? expandSiteIdsWithRegionUnits(userRole?.site_ids, sites)
    : null

  // Get accessible sites based on role
  const accessibleSites = sites.filter(site => {
    if (!userRole) return false
    
    if (userRole.role_type === 'verksamhetschef') {
      return true // Can access all sites
    }
    
    if (userRole.role_type === 'regionchef') {
      // FIX: Regionchef uses site_ids, not region
      return allowedSiteIds ? allowedSiteIds.has(site.id) : userRole.site_ids?.includes(site.id) || false
    }
    
    if (userRole.role_type === 'platsansvarig') {
      return allowedSiteIds ? allowedSiteIds.has(site.id) : userRole.site_ids?.includes(site.id) || false
    }
    
    return false
  })

  // Check if user can access a specific site
  const canAccessSite = (siteId: string): boolean => {
    if (!userRole) return false
    
    // Regionskund: regionchef och platsansvarig når det accessibleSites har,
    // dvs. valda siter plus vanliga enheter i valda regioner
    if (isRegionalOrg && (userRole.role_type === 'regionchef' || userRole.role_type === 'platsansvarig')) {
      return accessibleSites.some(site => site.id === siteId)
    }

    // Använd hjälpfunktionen för grundläggande access
    const hasBasicAccess = canUserAccessSite(userRole, siteId)
    
    // För regionchefer, kontrollera också att siten finns i deras tillgängliga sites
    if (userRole.role_type === 'regionchef' || userRole.role_type === 'regional_manager') {
      return hasBasicAccess && accessibleSites.some(site => site.id === siteId)
    }
    
    return hasBasicAccess
  }

  // Check if user can manage users
  const canManageUsers = (): boolean => {
    return permissions.canManageUsers
  }

  // Check if user can invite a specific role
  const canInviteRole = (roleType: MultisiteUserRoleType): boolean => {
    switch (roleType) {
      case 'verksamhetschef':
        return permissions.canInviteQualityManagers
      case 'regionchef':
        return permissions.canInviteRegionalManagers
      case 'platsansvarig':
        return permissions.canInviteSiteManagers
      default:
        return false
    }
  }

  const value: MultisiteContextType = {
    organization,
    sites,
    userRole,
    permissions,
    currentSite,
    setCurrentSite,
    currentCustomer,
    accessibleSites,
    canAccessSite,
    canManageUsers,
    canInviteRole,
    loading,
    error,
    refreshData: fetchMultisiteData,
  }

  return (
    <MultisiteContext.Provider value={value}>
      {children}
    </MultisiteContext.Provider>
  )
}

export default MultisiteContext