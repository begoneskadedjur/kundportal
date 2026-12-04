import { describe, it, expect, vi } from 'vitest'

vi.mock('../lib/supabase', () => ({ supabase: {} }))

import { resolveSiteContact } from './multisiteHelpers'

const hk = {
  contact_person: 'HK Person',
  contact_email: 'hk@exempel.se',
  contact_phone: '010-111',
  contact_address: 'Huvudgatan 1',
  billing_email: 'faktura@exempel.se',
  billing_address: 'Box 1',
  billing_reference: 'HK-REF',
}

describe('resolveSiteContact utan del (oförändrat beteende)', () => {
  it('enheten vinner och huvudkontoret fyller luckor', () => {
    const r = resolveSiteContact({ contact_person: 'Enhet Person', contact_address: '' }, hk)
    expect(r.contact_person).toBe('Enhet Person')
    expect(r.contact_address).toBe('Huvudgatan 1')
    expect(r.billing_reference).toBe('HK-REF')
    expect(r.inheritedFields).toEqual([
      'contact_phone',
      'contact_email',
      'contact_address',
      'billing_email',
      'billing_address',
      'billing_reference',
    ])
    expect(r.sources.contact_person).toBe('enhet')
    expect(r.sources.contact_address).toBe('kund')
  })

  it('utan huvudkontor blir tomma fält null', () => {
    const r = resolveSiteContact({ contact_email: 'e@x.se' })
    expect(r.contact_email).toBe('e@x.se')
    expect(r.contact_person).toBeNull()
    expect(r.inheritedFields).toEqual([])
    expect(r.sources.contact_person).toBeUndefined()
  })

  it('null som del ger samma resultat som ingen del', () => {
    const site = { contact_person: 'A' }
    expect(resolveSiteContact(site, hk, null)).toEqual(resolveSiteContact(site, hk))
  })
})

describe('resolveSiteContact med del', () => {
  const part = {
    contact_person: 'Del Person',
    contact_email: '',
    contact_phone: '010-222',
    invoice_reference: 'POS9-REF',
  }

  it('delen ligger mellan enheten och huvudkontoret', () => {
    const r = resolveSiteContact({ contact_phone: '070-333' }, hk, part)
    expect(r.contact_phone).toBe('070-333')
    expect(r.sources.contact_phone).toBe('enhet')
    expect(r.contact_person).toBe('Del Person')
    expect(r.sources.contact_person).toBe('del')
    expect(r.billing_reference).toBe('POS9-REF')
    expect(r.sources.billing_reference).toBe('del')
    // Tomt värde i delen faller vidare till huvudkontoret
    expect(r.contact_email).toBe('hk@exempel.se')
    expect(r.sources.contact_email).toBe('kund')
    // Adress och fakturamejl finns inte på delen
    expect(r.contact_address).toBe('Huvudgatan 1')
    expect(r.sources.contact_address).toBe('kund')
    expect(r.inheritedFields).toContain('contact_person')
    expect(r.inheritedFields).not.toContain('contact_phone')
  })

  it('enhetens egen referens vinner över delens', () => {
    const r = resolveSiteContact({ billing_reference: 'ENHET-REF' }, hk, part)
    expect(r.billing_reference).toBe('ENHET-REF')
    expect(r.sources.billing_reference).toBe('enhet')
  })
})
