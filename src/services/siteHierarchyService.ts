// src/services/siteHierarchyService.ts
// Läser siten, dess region och huvudkunden för märkningskedjan och
// fakturamottagaren hos regionskunder. Reglerna ligger i
// src/shared/siteHierarchy.ts (ren modul, enhetstestad).

import { supabase } from '../lib/supabase'
import {
  billedOnRegionalHq,
  regionIdOf,
  resolveSiteMarking,
  siteDisplayName,
  siteKind,
  siteKindLabel,
  type SiteHierarchyRow,
} from '../shared/siteHierarchy'

const COLUMNS =
  'id, company_name, site_name, site_type, is_regional, parent_customer_id, region_customer_id, billing_reference, customer_number, billing_email, contact_email, billing_address, contact_address, adhoc_invoice_grouping'

export interface SiteChain {
  site: SiteHierarchyRow
  region: SiteHierarchyRow | null
  hq: SiteHierarchyRow | null
}

/** Siten visad under huvudkunden i fakturalistorna */
export interface SiteOwner {
  hqId: string
  hqName: string
  /** T.ex. "Bjärred" */
  siteName: string
  /** "Region" eller "Enhet" */
  kindLabel: string
}

export class SiteHierarchyService {
  /** Siten, regionen (om någon) och huvudkunden. Null när siten inte finns. */
  static async loadChain(siteId: string): Promise<SiteChain | null> {
    const { data: site } = await supabase.from('customers').select(COLUMNS).eq('id', siteId).maybeSingle()
    if (!site) return null
    const row = site as unknown as SiteHierarchyRow
    const regionId = regionIdOf(row)
    const ids = [row.parent_customer_id, regionId && regionId !== row.id ? regionId : null].filter((x): x is string => !!x)
    let hq: SiteHierarchyRow | null = null
    let region: SiteHierarchyRow | null = regionId === row.id ? row : null
    if (ids.length > 0) {
      const { data } = await supabase.from('customers').select(COLUMNS).in('id', ids)
      for (const r of (data ?? []) as unknown as SiteHierarchyRow[]) {
        if (r.id === row.parent_customer_id) hq = r
        if (r.id === regionId) region = r
      }
    }
    return { site: row, region, hq }
  }

  /** Märkningen enligt kedjan enhet -> region -> huvudkund för en kundrad. */
  static async resolveMarking(customerId: string): Promise<string | null> {
    const chain = await this.loadChain(customerId)
    if (!chain) return null
    return resolveSiteMarking(chain.site, chain.region, chain.hq).marking
  }

  /**
   * Siter hos regionskunder som faktureras på huvudkundens kort, för att
   * visa fakturorna under huvudkunden. Kundrader som inte är sådana siter
   * saknas i svaret (visas som i dag).
   */
  static async loadOwners(customerIds: string[]): Promise<Map<string, SiteOwner>> {
    const out = new Map<string, SiteOwner>()
    const ids = [...new Set(customerIds.filter(Boolean))]
    if (ids.length === 0) return out
    const sites: SiteHierarchyRow[] = []
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabase
        .from('customers')
        .select(COLUMNS)
        .in('id', ids.slice(i, i + 100))
        .not('parent_customer_id', 'is', null)
      sites.push(...((data ?? []) as unknown as SiteHierarchyRow[]))
    }
    const hqIds = [...new Set(sites.map((s) => s.parent_customer_id).filter((x): x is string => !!x))]
    if (hqIds.length === 0) return out
    const { data: hqRows } = await supabase.from('customers').select(COLUMNS).in('id', hqIds).eq('is_regional', true)
    const hqById = new Map(((hqRows ?? []) as unknown as SiteHierarchyRow[]).map((h) => [h.id, h]))
    for (const s of sites) {
      const hq = s.parent_customer_id ? hqById.get(s.parent_customer_id) : undefined
      if (!hq || !billedOnRegionalHq(s, hq)) continue
      out.set(s.id, {
        hqId: hq.id,
        hqName: hq.company_name ?? '',
        siteName: siteDisplayName(s),
        kindLabel: siteKindLabel(siteKind(s)),
      })
    }
    return out
  }
}
