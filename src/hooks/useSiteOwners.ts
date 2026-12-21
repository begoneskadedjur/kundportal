// src/hooks/useSiteOwners.ts
// Fakturalistorna i /admin/fakturering: fakturor för regioner och enheter hos
// regionskunder (faktureras på huvudkundens kort) visas under huvudkunden med
// siten som undertext, och sökning på huvudkunden tar med siterna. Övriga
// kundrader saknas i kartan och visas som förut.

import { useEffect, useState } from 'react'
import { SiteHierarchyService, type SiteOwner } from '../services/siteHierarchyService'

export type { SiteOwner }

export function useSiteOwners(customerIds: (string | null | undefined)[]): Map<string, SiteOwner> {
  const [owners, setOwners] = useState<Map<string, SiteOwner>>(new Map())
  const key = [...new Set(customerIds.filter((x): x is string => !!x))].sort().join(',')
  useEffect(() => {
    let cancelled = false
    const ids = key ? key.split(',') : []
    if (ids.length === 0) {
      setOwners(new Map())
      return
    }
    SiteHierarchyService.loadOwners(ids)
      .then((m) => {
        if (!cancelled) setOwners(m)
      })
      .catch((err) => console.warn('[Fakturering] Kunde inte läsa regionskundernas siter:', err))
    return () => {
      cancelled = true
    }
  }, [key])
  return owners
}

/** Namnet listan visar: huvudkunden för en regionskunds site, annars fakturans kundnamn. */
export function ownerDisplayName(customerName: string, customerId: string | null | undefined, owners: Map<string, SiteOwner>): string {
  const o = customerId ? owners.get(customerId) : undefined
  return o ? o.hqName : customerName
}

/** Undertexten "Region Bjärred" / "Enhet Lomma skola", null för andra kunder. */
export function ownerSiteText(customerId: string | null | undefined, owners: Map<string, SiteOwner>): string | null {
  const o = customerId ? owners.get(customerId) : undefined
  return o ? [o.kindLabel, o.siteName].filter(Boolean).join(' ') : null
}

/** Sökningen träffar fakturans kundnamn, huvudkunden och siten. */
export function ownerMatches(q: string, customerName: string, customerId: string | null | undefined, owners: Map<string, SiteOwner>): boolean {
  if (customerName.toLowerCase().includes(q)) return true
  const o = customerId ? owners.get(customerId) : undefined
  return !!o && (o.hqName.toLowerCase().includes(q) || o.siteName.toLowerCase().includes(q))
}
