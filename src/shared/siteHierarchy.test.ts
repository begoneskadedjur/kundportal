import { describe, expect, it } from 'vitest'
import {
  adhocInvoiceParty,
  expandSiteIdsWithRegionUnits,
  unitsInRegion,
  billedOnRegionalHq,
  isInternalEmail,
  regionalKindLabel,
  regionIdOf,
  resolveSiteMarking,
  siteCaption,
  siteKind,
} from './siteHierarchy'

const hq = {
  id: 'hq',
  company_name: 'Lomma kommun',
  site_type: 'huvudkontor',
  is_regional: true,
  parent_customer_id: null,
  billing_reference: 'HK-REF',
  billing_email: null,
  contact_email: 'kommun@lomma.se',
  billing_address: 'Hamngatan 3, Lomma',
  adhoc_invoice_grouping: 'monthly_batch',
  customer_number: 5008,
}
const region = {
  id: 'r1',
  company_name: 'Lomma kommun — Bjärred',
  site_name: 'Bjärred',
  site_type: 'enhet',
  is_regional: true,
  parent_customer_id: 'hq',
  billing_reference: 'R-BJ',
  contact_email: 'region-bjärred@intern.begone.se',
  customer_number: null,
}
const skola = {
  id: 'e1',
  company_name: 'Lomma kommun - Skolan',
  site_name: 'Skolan',
  site_type: 'enhet',
  is_regional: false,
  parent_customer_id: 'hq',
  region_customer_id: 'r1',
  billing_reference: null,
  contact_email: 'rektor@lomma.se',
  customer_number: null,
}

describe('siteHierarchy', () => {
  it('skiljer huvudkund, region, enhet och vanlig kund', () => {
    expect(siteKind(hq)).toBe('huvudkund')
    expect(siteKind(region)).toBe('region')
    expect(siteKind(skola)).toBe('enhet')
    expect(siteKind({ site_type: null, is_regional: false, parent_customer_id: null })).toBe('kund')
  })

  it('regionen: regionraden själv, enhetens region_customer_id', () => {
    expect(regionIdOf(region)).toBe('r1')
    expect(regionIdOf(skola)).toBe('r1')
    expect(regionIdOf(hq)).toBeNull()
  })

  it('märkningen följer enhet -> region -> huvudkund', () => {
    expect(resolveSiteMarking({ billing_reference: 'E-1' }, region, hq)).toEqual({ marking: 'E-1', source: 'enhet' })
    expect(resolveSiteMarking(skola, region, hq)).toEqual({ marking: 'R-BJ', source: 'region' })
    expect(resolveSiteMarking(skola, { billing_reference: ' ' }, hq)).toEqual({ marking: 'HK-REF', source: 'huvudkund' })
    expect(resolveSiteMarking(skola, null, null)).toEqual({ marking: null, source: null })
  })

  it('bara siter utan eget kundnummer hos regionskund faktureras på huvudkundens kort', () => {
    expect(billedOnRegionalHq(region, hq)).toBe(true)
    expect(billedOnRegionalHq({ ...skola, customer_number: 6002 }, hq)).toBe(false)
    expect(billedOnRegionalHq(skola, { is_regional: false })).toBe(false)
  })

  it('merförsäljning på region: huvudkundens namn och gruppering, aldrig intern adress', () => {
    const p = adhocInvoiceParty(region, hq)
    expect(p.name).toBe('Lomma kommun')
    expect(p.email).toBe('kommun@lomma.se')
    expect(isInternalEmail(region.contact_email)).toBe(true)
    expect(p.grouping).toBe('monthly_batch')
    expect(p.address).toBe('Hamngatan 3, Lomma')
    expect(p.siteCaption).toBe('Region Bjärred')
  })

  it('sitens fakturaadress går före huvudkundens', () => {
    const p = adhocInvoiceParty({ ...skola, billing_email: 'faktura@skolan.se' }, hq)
    expect(p.email).toBe('faktura@skolan.se')
    expect(p.siteCaption).toBe('Enhet Skolan')
  })

  it('vanlig multisite-enhet och site med eget nummer som förut', () => {
    const own = { ...skola, customer_number: 6002, billing_email: null, contact_email: 'x@y.se' }
    const p = adhocInvoiceParty(own, hq)
    expect(p.name).toBe('Lomma kommun - Skolan')
    expect(p.email).toBe('x@y.se')
    expect(p.grouping).toBeNull()
    expect(p.siteCaption).toBeNull()
  })

  it('etiketten syns bara hos regionskunder', () => {
    expect(regionalKindLabel(region, hq)).toBe('Region')
    expect(regionalKindLabel(skola, hq)).toBe('Enhet')
    expect(regionalKindLabel(skola, { is_regional: false })).toBeNull()
    expect(siteCaption(skola)).toBe('Enhet Skolan')
  })
})

describe('expandSiteIdsWithRegionUnits', () => {
  const sites = [
    { id: 'r1', is_regional: true, region_customer_id: null },
    { id: 'r2', is_regional: true, region_customer_id: null },
    { id: 'u1', is_regional: false, region_customer_id: 'r1' },
    { id: 'u2', is_regional: false, region_customer_id: 'r1' },
    { id: 'u3', is_regional: false, region_customer_id: 'r2' },
    { id: 'u4', is_regional: false, region_customer_id: null },
  ]

  it('vald region ger även enheterna i regionen', () => {
    expect([...expandSiteIdsWithRegionUnits(['r1'], sites)].sort()).toEqual(['r1', 'u1', 'u2'])
  })

  it('vald enhet ger bara enheten', () => {
    expect([...expandSiteIdsWithRegionUnits(['u3'], sites)]).toEqual(['u3'])
  })

  it('tomt val ger inget', () => {
    expect(expandSiteIdsWithRegionUnits(null, sites).size).toBe(0)
  })

  it('unitsInRegion listar regionens vanliga enheter', () => {
    expect(unitsInRegion('r1', sites).map(s => s.id)).toEqual(['u1', 'u2'])
  })
})
