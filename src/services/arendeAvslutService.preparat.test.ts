// Preparatkravet vid avslut (2026-12-14): kraverPreparat och kontrolleraPreparat
import { describe, it, expect, vi, beforeEach } from 'vitest'

const db: {
  arende: Record<string, unknown> | null
  antal: number
  tabeller: string[]
} = { arende: null, antal: 0, tabeller: [] }

vi.mock('../lib/supabase', () => {
  const kedja = (tabell: string) => {
    db.tabeller.push(tabell)
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => ({ data: db.arende, error: null }),
      then: (ok: (v: { count: number; error: null }) => unknown) => ok({ count: db.antal, error: null }),
    }
    return q
  }
  return { supabase: { from: kedja } }
})
vi.mock('./caseBillingService', () => ({ CaseBillingService: {} }))
vi.mock('./inspectionSessionService', () => ({
  getOutdoorStationsForCustomer: vi.fn(),
  getIndoorStationsForCustomer: vi.fn(),
}))

import { kraverPreparat, kontrolleraPreparat, PREPARAT_SAKNAS_FEL } from './arendeAvslutService'

describe('kraverPreparat', () => {
  it('gäller alla privat- och företagsärenden', () => {
    expect(kraverPreparat('private_cases', null)).toBe(true)
    expect(kraverPreparat('business_cases', 'inspection')).toBe(true)
  })
  it('gäller extrabesök och övriga avtalsärenden', () => {
    expect(kraverPreparat('cases', 'routine')).toBe(true)
    expect(kraverPreparat('cases', 'contract_extra')).toBe(true)
    expect(kraverPreparat('cases', null)).toBe(true)
  })
  it('gäller inte stationsbaserade avtalsärenden', () => {
    for (const t of ['inspection', 'establishment', 'decommission', 'rondering_trafikkontoret', 'egenkontroll_trafikkontoret']) {
      expect(kraverPreparat('cases', t)).toBe(false)
    }
  })
})

describe('kontrolleraPreparat', () => {
  beforeEach(() => { db.arende = null; db.antal = 0; db.tabeller = [] })

  it('hinder utan preparat och utan kryss, pekar på Foton och preparat', async () => {
    db.arende = { inget_preparat: false }
    const h = await kontrolleraPreparat({ caseId: 'x', kalla: 'private_cases' })
    expect(h).toEqual([{ id: 'preparat-saknas', text: PREPARAT_SAKNAS_FEL, steg: 'foton' }])
  })
  it('inget hinder med krysset', async () => {
    db.arende = { inget_preparat: true }
    expect(await kontrolleraPreparat({ caseId: 'x', kalla: 'business_cases' })).toEqual([])
  })
  it('inget hinder med en preparatrad', async () => {
    db.arende = { inget_preparat: false }
    db.antal = 1
    expect(await kontrolleraPreparat({ caseId: 'x', kalla: 'private_cases' })).toEqual([])
    expect(db.tabeller).toEqual(['private_cases', 'case_preparations'])
  })
  it('ärendets egen tjänstetyp går före den inskickade', async () => {
    db.arende = { inget_preparat: false, service_type: 'inspection' }
    expect(await kontrolleraPreparat({ caseId: 'x', kalla: 'cases', serviceType: 'routine' })).toEqual([])
    db.arende = { inget_preparat: false, service_type: 'contract_extra' }
    expect(await kontrolleraPreparat({ caseId: 'x', kalla: 'cases', serviceType: 'inspection' })).toHaveLength(1)
  })
})
