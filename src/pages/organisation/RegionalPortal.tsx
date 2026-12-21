// src/pages/organisation/RegionalPortal.tsx - Portal för regionalkunder med kartvy
import React, { useState, useEffect, useMemo } from 'react'
import { useMultisite } from '../../contexts/MultisiteContext'
import { supabase } from '../../lib/supabase'
import { useImpersonation } from '../../contexts/ImpersonationContext'
import LoadingSpinner from '../../components/shared/LoadingSpinner'

// Layout
import MultisitePortalLayout, { MultisitePortalView } from '../../components/organisation/MultisitePortalLayout'

// Views
import MultisiteDashboardView from '../../components/organisation/MultisiteDashboardView'
import RegionalMapView from '../../components/organisation/RegionalMapView'
import MultisiteStationsView from '../../components/organisation/MultisiteStationsView'
import MultisiteInspectionsView from '../../components/organisation/MultisiteInspectionsView'
import MultisiteEgenkontrollView from '../../components/organisation/MultisiteEgenkontrollView'
import MultisiteCasesView from '../../components/organisation/MultisiteCasesView'
import MultisiteReportsView from '../../components/organisation/MultisiteReportsView'
import MultisiteQuotesView from '../../components/organisation/MultisiteQuotesView'

const ROLE_LABELS: Record<string, string> = {
  verksamhetschef: 'Verksamhetschef',
  regionchef: 'Regionchef',
  platsansvarig: 'Platsansvarig'
}

const RegionalPortal: React.FC = () => {
  const {
    organization,
    userRole,
    sites,
    accessibleSites,
    loading,
    error
  } = useMultisite()
  const { isImpersonating, impersonatedDisplayName, impersonatedRoleType, stopImpersonation } = useImpersonation()

  const [currentView, setCurrentView] = useState<MultisitePortalView>('dashboard')
  const [selectedSiteId, setSelectedSiteId] = useState<string | 'all'>('all')

  // Navigering från inspektioner → stationer (utomhus i regioner, även inomhus i vanliga enheter)
  const [highlightedStationId, setHighlightedStationId] = useState<string | null>(null)
  const [highlightedStationType, setHighlightedStationType] = useState<'outdoor' | 'indoor' | null>(null)
  const [highlightedFloorPlanId, setHighlightedFloorPlanId] = useState<string | null>(null)

  // Namn på regioner som vanliga enheter ligger i men som användaren inte har i sin sitelista
  const [extraRegionNames, setExtraRegionNames] = useState<Record<string, string>>({})

  const availableSites = userRole?.role_type === 'verksamhetschef'
    ? sites
    : accessibleSites

  useEffect(() => {
    if (!userRole || availableSites.length === 0) return
    if (userRole.role_type === 'platsansvarig' && availableSites.length === 1) {
      setSelectedSiteId(availableSites[0].id)
    }
  }, [userRole, availableSites])

  const getRoleLabel = () => {
    switch (userRole?.role_type) {
      case 'verksamhetschef': return 'Verksamhetschef'
      case 'regionchef': return 'Regionchef'
      case 'platsansvarig': return 'Platsansvarig'
      default: return 'Organisation'
    }
  }

  const showSiteSelector = !(userRole?.role_type === 'platsansvarig' && availableSites.length <= 1)

  const handleNavigateToStation = (stationId: string, type: 'outdoor' | 'indoor', floorPlanId?: string, siteId?: string) => {
    if (siteId) setSelectedSiteId(siteId)
    setHighlightedStationId(stationId)
    setHighlightedStationType(type)
    setHighlightedFloorPlanId(floorPlanId || null)
    setCurrentView('stations')
    setTimeout(() => {
      setHighlightedStationId(null)
      setHighlightedStationType(null)
      setHighlightedFloorPlanId(null)
    }, 5000)
  }

  const isRegionalOrg = organization?.is_regional ?? false

  // accessibleSites är en ny array vid varje rendering; nyckla på innehållet så vyerna inte laddar om i onödan
  const availableSitesKey = availableSites
    .map(s => `${s.id}:${s.site_name}:${s.is_regional ? 1 : 0}:${s.region_customer_id ?? ''}`)
    .join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableSites = useMemo(() => availableSites, [availableSitesKey])

  // Regionnamn för enheter vars region inte finns bland användarens siter (t.ex. platsansvarig för en skola)
  const missingRegionKey = useMemo(() => {
    if (!isRegionalOrg) return ''
    const known = new Set(stableSites.map(s => s.id))
    return Array.from(new Set(
      stableSites
        .map(s => s.region_customer_id)
        .filter((id): id is string => !!id && !known.has(id))
    )).sort().join(',')
  }, [isRegionalOrg, stableSites])

  useEffect(() => {
    if (!missingRegionKey) return
    let cancelled = false
    supabase
      .from('customers')
      .select('id, site_name, company_name')
      .in('id', missingRegionKey.split(','))
      .then(({ data }) => {
        if (cancelled || !data) return
        const names: Record<string, string> = {}
        for (const r of data) names[r.id] = r.site_name || r.company_name
        setExtraRegionNames(names)
      })
    return () => { cancelled = true }
  }, [missingRegionKey])

  const siteOptions = useMemo(() => {
    const nameById = new Map(stableSites.map(s => [s.id, s.site_name || s.company_name || '']))
    return stableSites.map(s => {
      const base: {
        id: string
        site_name: string
        region: string | null
        kind?: 'region' | 'enhet'
        region_customer_id?: string | null
        region_name?: string | null
      } = {
        id: s.id,
        site_name: s.site_name || s.company_name || 'Okänd region',
        region: s.region
      }
      if (!isRegionalOrg) return base
      // Regionskund: märk region/enhet och koppla enheten till sin region
      const regionId = s.is_regional ? null : (s.region_customer_id ?? null)
      base.kind = s.is_regional ? 'region' : 'enhet'
      base.region_customer_id = regionId
      base.region_name = regionId ? (nameById.get(regionId) || extraRegionNames[regionId] || null) : null
      return base
    })
  }, [stableSites, isRegionalOrg, extraRegionNames])

  // Vald site är en vanlig enhet (inte region) hos en regionskund
  const selectedSiteOption = selectedSiteId === 'all' ? null : siteOptions.find(s => s.id === selectedSiteId) || null
  const selectedIsEnhet = isRegionalOrg && selectedSiteOption?.kind === 'enhet'

  // Kartan respekterar vald site; i helhetsläget visas alla siter
  const mapSites = useMemo(
    () => (selectedSiteId === 'all' ? siteOptions : siteOptions.filter(s => s.id === selectedSiteId)),
    [siteOptions, selectedSiteId]
  )

  // Egenkontroll görs per region; vanliga enheter har ingen egenkontroll
  const egenkontrollSites = useMemo(() => {
    if (!isRegionalOrg) return siteOptions
    const regions = siteOptions.filter(s => s.kind === 'region')
    return regions.length > 0 ? regions : siteOptions
  }, [siteOptions, isRegionalOrg])

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 flex items-center justify-center">
        <div className="text-center">
          <LoadingSpinner />
          <p className="text-white mt-4">Laddar regionalportal...</p>
        </div>
      </div>
    )
  }

  if (error || !organization || !userRole) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 flex items-center justify-center">
        <div className="bg-slate-800 rounded-lg p-8 max-w-md">
          <h2 className="text-xl font-semibold text-white mb-4">Ingen organisationsåtkomst</h2>
          <p className="text-slate-400">
            Du har inte tillgång till någon organisation. Kontakta din administratör.
          </p>
        </div>
      </div>
    )
  }

  return (
    <>
      {isImpersonating && impersonatedDisplayName && (
        <div className="fixed top-0 left-0 right-0 z-[60] flex items-center justify-between px-4 py-2 bg-amber-500/15 border-b border-amber-500/40 backdrop-blur-sm">
          <p className="text-sm text-amber-300 font-medium">
            Admin-vy: Du ser portalen som{' '}
            <span className="font-semibold text-amber-200">{impersonatedDisplayName}</span>
            {impersonatedRoleType && (
              <span className="text-amber-400 font-normal"> ({ROLE_LABELS[impersonatedRoleType] || impersonatedRoleType})</span>
            )}
          </p>
          <button
            onClick={stopImpersonation}
            className="text-xs text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-3 py-1 rounded-lg transition-colors"
          >
            Avsluta
          </button>
        </div>
      )}
      <MultisitePortalLayout
        currentView={currentView}
        onViewChange={setCurrentView}
        organizationName={organization.organization_name || organization.company_name || 'Organisation'}
        sites={siteOptions}
        selectedSiteId={selectedSiteId}
        onSiteChange={setSelectedSiteId}
        showSiteSelector={showSiteSelector}
        userRoleLabel={getRoleLabel()}
        isImpersonating={isImpersonating}
      >
        {currentView === 'dashboard' && (
          <MultisiteDashboardView
            selectedSiteId={selectedSiteId}
            sites={siteOptions}
            userRoleType={userRole.role_type}
            isRegional={organization?.is_regional ?? false}
          />
        )}

        {currentView === 'stations' && (
          selectedIsEnhet ? (
            // Vanlig enhet (t.ex. en skola): samma stationsvy som /organisation, med inomhusstationer och planritningar
            <MultisiteStationsView
              selectedSiteId={selectedSiteId}
              sites={siteOptions}
              organizationName={organization.organization_name}
              userRoleType={userRole.role_type}
              highlightedStationId={highlightedStationId}
              highlightedStationType={highlightedStationType}
              highlightedFloorPlanId={highlightedFloorPlanId}
            />
          ) : (
            <RegionalMapView
              sites={mapSites}
              organizationName={organization.organization_name}
              highlightedStationId={highlightedStationId}
              headquartersId={
                // Stationer på huvudkontoret (utanför alla regioner): bara verksamhetschef, bara helhetsläget
                isRegionalOrg && selectedSiteId === 'all' && userRole.role_type === 'verksamhetschef'
                  ? organization.id
                  : null
              }
            />
          )
        )}

        {currentView === 'inspections' && (
          <MultisiteInspectionsView
            selectedSiteId={selectedSiteId}
            sites={siteOptions}
            organizationName={organization.organization_name}
            userRoleType={userRole.role_type}
            onNavigateToStation={handleNavigateToStation}
          />
        )}

        {currentView === 'egenkontroll' && (
          selectedIsEnhet ? (
            <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl text-sm text-slate-300">
              <span className="text-white font-medium">{selectedSiteOption?.site_name}</span> är en enhet.
              {' '}Egenkontroll görs per region
              {selectedSiteOption?.region_name
                ? <> och redovisas under <span className="text-white">{selectedSiteOption.region_name}</span>.</>
                : '.'}
              {' '}Enhetens stationer och kontroller finns under Fällor & stationer och Genomförda kontroller.
            </div>
          ) : (
            <MultisiteEgenkontrollView
              selectedSiteId={selectedSiteId}
              sites={egenkontrollSites}
              organizationName={organization.organization_name}
            />
          )
        )}

        {currentView === 'cases' && (
          <MultisiteCasesView
            selectedSiteId={selectedSiteId}
            sites={siteOptions}
            organizationName={organization.organization_name}
            userRoleType={userRole.role_type}
          />
        )}

        {currentView === 'reports' && (
          <MultisiteReportsView
            selectedSiteId={selectedSiteId}
            sites={siteOptions}
            userRoleType={userRole.role_type}
            organizationName={organization.organization_name}
          />
        )}

        {currentView === 'quotes' && (
          <MultisiteQuotesView
            selectedSiteId={selectedSiteId}
            userRoleType={userRole.role_type}
          />
        )}
      </MultisitePortalLayout>
    </>
  )
}

export default RegionalPortal
