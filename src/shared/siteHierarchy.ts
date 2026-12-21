// src/shared/siteHierarchy.ts
// Huvudkund, region och enhet hos regionskunder (Stockholms Kommun, Lomma
// kommun). Allt är rader i customers:
//   huvudkund: site_type='huvudkontor', is_regional=true
//   region:    site_type='enhet', is_regional=true (polygon i customer_regions)
//   enhet:     site_type='enhet', is_regional=false, region_customer_id = regionen
// Märkningen (Er referens) följer kedjan enhet -> region -> huvudkund: enhetens
// billing_reference, annars regionens (vanlig enhet: raden i
// region_customer_id, regionrad: sin egen), annars huvudkundens.
// SQL-sidan och addonV2Loader.ts har samma kedja för tilläggen.
// Ren modul utan databas (laddaren ligger i services/siteHierarchyService.ts).

export interface SiteHierarchyRow {
  id: string
  company_name?: string | null
  site_name?: string | null
  site_type?: string | null
  is_regional?: boolean | null
  parent_customer_id?: string | null
  region_customer_id?: string | null
  billing_reference?: string | null
  customer_number?: number | null
  billing_email?: string | null
  contact_email?: string | null
  billing_address?: string | null
  contact_address?: string | null
  adhoc_invoice_grouping?: string | null
}

export type SiteKind = 'huvudkund' | 'region' | 'enhet' | 'kund'

const clean = (v: string | null | undefined): string | null => {
  const t = (v ?? '').trim()
  return t ? t : null
}

/**
 * Vad raden är i organisationen. Region och enhet skiljs bara åt hos
 * regionskunder; en enhet hos en vanlig multisite-kund är 'enhet'.
 */
export function siteKind(row: Pick<SiteHierarchyRow, 'site_type' | 'is_regional' | 'parent_customer_id'>): SiteKind {
  if (row.parent_customer_id || row.site_type === 'enhet') return row.is_regional ? 'region' : 'enhet'
  return row.site_type === 'huvudkontor' ? 'huvudkund' : 'kund'
}

/** "Region" eller "Enhet" för siter, tomt för huvudkund och vanlig kund. */
export function siteKindLabel(kind: SiteKind): string {
  return kind === 'region' ? 'Region' : kind === 'enhet' ? 'Enhet' : ''
}

/** Regionen siten hör till: regionraden själv, eller vanlig enhets region_customer_id. */
export function regionIdOf(row: Pick<SiteHierarchyRow, 'id' | 'is_regional' | 'parent_customer_id' | 'region_customer_id' | 'site_type'>): string | null {
  const kind = siteKind(row)
  if (kind === 'region') return row.id
  if (kind === 'enhet') return row.region_customer_id ?? null
  return null
}

export type MarkingSource = 'enhet' | 'region' | 'huvudkund'

/**
 * Märkningen för en site: enhetens billing_reference, annars regionens,
 * annars huvudkundens. Utan region (vanliga multisite-kunder) blir det enhet
 * -> huvudkund, samma som tidigare.
 */
export function resolveSiteMarking(
  site: Pick<SiteHierarchyRow, 'billing_reference'> | null | undefined,
  region: Pick<SiteHierarchyRow, 'billing_reference'> | null | undefined,
  hq: Pick<SiteHierarchyRow, 'billing_reference'> | null | undefined
): { marking: string | null; source: MarkingSource | null } {
  const own = clean(site?.billing_reference)
  if (own) return { marking: own, source: 'enhet' }
  const fromRegion = clean(region?.billing_reference)
  if (fromRegion) return { marking: fromRegion, source: 'region' }
  const fromHq = clean(hq?.billing_reference)
  if (fromHq) return { marking: fromHq, source: 'huvudkund' }
  return { marking: null, source: null }
}

/** Regionsrader får syntetiska adresser (region-…@intern.begone.se) som aldrig ska få fakturor. */
export function isInternalEmail(email: string | null | undefined): boolean {
  return /@intern\.begone\.se\s*$/i.test(email ?? '')
}

/** Första adressen som finns och inte är intern. */
export function firstRealEmail(...emails: (string | null | undefined)[]): string | null {
  for (const e of emails) {
    const t = clean(e)
    if (t && !isInternalEmail(t)) return t
  }
  return null
}

/**
 * Siten är region eller enhet hos en regionskund och saknar eget kundnummer,
 * dvs. faktureras på huvudkundens Fortnox-kort. Siter med eget kundnummer
 * (Stockholms förvaltningar) och vanliga multisite-kunder ger false.
 */
export function billedOnRegionalHq(
  site: Pick<SiteHierarchyRow, 'parent_customer_id' | 'customer_number'>,
  hq: Pick<SiteHierarchyRow, 'is_regional'> | null | undefined
): boolean {
  return !!site.parent_customer_id && !!hq?.is_regional && site.customer_number == null
}

/** Sitens namn utan huvudkundens prefix: site_name, annars company_name. */
export function siteDisplayName(row: Pick<SiteHierarchyRow, 'site_name' | 'company_name'>): string {
  return clean(row.site_name) ?? clean(row.company_name) ?? ''
}

/** "Region Bjärred" / "Enhet Lomma skola" för fakturans anteckning och listor. */
export function siteCaption(row: Pick<SiteHierarchyRow, 'site_name' | 'company_name' | 'site_type' | 'is_regional' | 'parent_customer_id'>): string {
  const label = siteKindLabel(siteKind(row))
  const name = siteDisplayName(row)
  return label ? `${label} ${name}` : name
}

/**
 * Vem merförsäljningsfakturan ställs till. För en site som faktureras på
 * regionskundens kort: huvudkundens namn och gruppering, sitens
 * fakturaadress om den finns (annars huvudkundens) och aldrig en intern
 * adress. Annars siten själv som i dag, men utan intern adress.
 */
export function adhocInvoiceParty(
  site: SiteHierarchyRow,
  hq: SiteHierarchyRow | null | undefined
): {
  name: string
  email: string | null
  address: string | null
  grouping: 'per_case' | 'monthly_batch' | null
  /** Siten som ska synas på fakturan, null när fakturan är sitens egen */
  siteCaption: string | null
} {
  if (hq && billedOnRegionalHq(site, hq)) {
    return {
      name: hq.company_name ?? site.company_name ?? '',
      email: firstRealEmail(site.billing_email, hq.billing_email, hq.contact_email),
      address: clean(site.billing_address) ?? clean(hq.billing_address) ?? clean(hq.contact_address),
      grouping: hq.adhoc_invoice_grouping === 'monthly_batch' ? 'monthly_batch' : hq.adhoc_invoice_grouping === 'per_case' ? 'per_case' : null,
      siteCaption: siteCaption(site),
    }
  }
  const own = site.billing_email ?? site.contact_email ?? null
  return {
    name: site.company_name ?? '',
    email: isInternalEmail(own) ? firstRealEmail(hq?.billing_email, hq?.contact_email) : own,
    address: site.billing_address ?? site.contact_address ?? null,
    grouping: null,
    siteCaption: null,
  }
}

/**
 * "Region" eller "Enhet" för en site i en regionskunds organisation, null
 * annars. Kundkortet använder den så att vanliga kunder ser ut som förut.
 */
export function regionalKindLabel(
  row: Pick<SiteHierarchyRow, 'site_type' | 'is_regional' | 'parent_customer_id'>,
  root: Pick<SiteHierarchyRow, 'is_regional'> | null | undefined
): string | null {
  if (!root?.is_regional || !row.parent_customer_id) return null
  return siteKindLabel(siteKind(row)) || null
}

/**
 * Siter som en regionchef eller platsansvarig når hos en regionskund: de valda
 * site_ids plus de vanliga enheter (is_regional false) vars region_customer_id
 * är en av de valda. site_ids sparas oförändrade; utvidgningen görs vid läsning.
 * Används bara när organisationen är regional (MultisiteContext, UserModal).
 */
export function expandSiteIdsWithRegionUnits(
  siteIds: readonly string[] | null | undefined,
  sites: ReadonlyArray<Pick<SiteHierarchyRow, 'id' | 'is_regional' | 'region_customer_id'>>
): Set<string> {
  const selected = new Set(siteIds ?? [])
  const result = new Set(selected)
  for (const s of sites) {
    if (!s.is_regional && s.region_customer_id && selected.has(s.region_customer_id)) result.add(s.id)
  }
  return result
}

/** Vanliga enheter som en vald region ger tillgång till (för UserModal). */
export function unitsInRegion<T extends Pick<SiteHierarchyRow, 'id' | 'is_regional' | 'region_customer_id'>>(
  regionId: string,
  sites: readonly T[]
): T[] {
  return sites.filter(s => !s.is_regional && s.region_customer_id === regionId)
}
