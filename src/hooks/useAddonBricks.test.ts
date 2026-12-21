import { describe, expect, it, vi } from 'vitest'

vi.mock('../lib/supabase', () => ({ supabase: {} }))

import { addonUnitIdsForContract, bricksForUnits, buildAddonBricks, type AddonStationRow } from './useAddonBricks'
import { coveredByContracts, type RecordContract } from './useCustomerRecord'

const row = (over: Partial<AddonStationRow>): AddonStationRow => ({
  id: 'x',
  customer_id: 'e1',
  is_addon: false,
  station_type_id: 't1',
  addon_billing_model: null,
  addon_contract_mode: null,
  addon_contract_id: null,
  station_type: { name: 'Råttbox' },
  ...over,
})

describe('buildAddonBricks', () => {
  it('räknar stationer och grupperar obeslutade tillägg per enhet, typ och modell', () => {
    const { stationsByCustomer, addonBricksByCustomer } = buildAddonBricks(
      [
        row({ id: 'o1' }),
        row({ id: 'o2', is_addon: true, addon_billing_model: 'per_year' }),
        row({ id: 'o3', is_addon: true, addon_billing_model: 'per_year' }),
        // Beslutad: läge och avtal satta
        row({ id: 'o4', is_addon: true, addon_billing_model: 'per_year', addon_contract_mode: 'separate', addon_contract_id: 'c1' }),
        // Läge utan avtal räknas som obeslutad
        row({ id: 'o5', is_addon: true, addon_billing_model: 'per_month', addon_contract_mode: 'separate' }),
        // Per besök blir ingen bricka
        row({ id: 'o6', is_addon: true, addon_billing_model: 'per_visit' }),
      ],
      [row({ id: 'i1', is_addon: true, addon_billing_model: 'per_year', station_type: [{ name: 'Råttbox' }] })]
    )
    expect(stationsByCustomer.get('e1')).toEqual({ outdoor: 6, indoor: 1, addon: 6 })
    const bricks = addonBricksByCustomer.get('e1') ?? []
    expect(bricks).toHaveLength(2)
    const year = bricks.find((b) => b.model === 'per_year')!
    expect(year.count).toBe(3)
    expect(year.outdoorIds).toEqual(['o2', 'o3'])
    expect(year.indoorIds).toEqual(['i1'])
    expect(bricks.find((b) => b.model === 'per_month')?.outdoorIds).toEqual(['o5'])
  })
})

describe('addonUnitIdsForContract', () => {
  const sites = [
    { contract_id: 'c1', customer_id: 'e1', active_to: null },
    { contract_id: 'c1', customer_id: 'e2', active_to: '2026-01-31' },
    { contract_id: 'c1', customer_id: 'e3', active_to: '2027-03-31' },
    { contract_id: 'c2', customer_id: 'e4', active_to: null },
  ]
  it('ägaren plus aktiv och framtida omfattning', () => {
    expect(addonUnitIdsForContract({ id: 'c1', customer_id: 'hk' }, 'hk', ['e1', 'e2', 'e3', 'e4'], sites, '2026-12-17')).toEqual(['hk', 'e1', 'e3'])
  })
  it('täcker alla ger huvudkunden plus alla enheter, kunden själv utan enheter', () => {
    expect(addonUnitIdsForContract({ id: 'c1', customer_id: 'hk', covers_all_sites: true }, 'hk', ['e1', 'e2'], sites, '2026-12-17')).toEqual(['hk', 'e1', 'e2'])
    expect(addonUnitIdsForContract({ id: 'c9', customer_id: 'hk', covers_all_sites: true }, 'hk', [], [], '2026-12-17')).toEqual(['hk'])
  })
  it('täcker alla på en enhets avtal omfattar bara enheten och dess omfattning (som SQL)', () => {
    expect(addonUnitIdsForContract({ id: 'c2', customer_id: 'e4', covers_all_sites: true }, 'hk', ['e1', 'e4'], sites, '2026-12-17')).toEqual(['e4'])
  })
  it('bricksForUnits tar brickorna för kundraderna', () => {
    const b = { unitId: 'e1', stationTypeId: null, stationTypeName: 'A', model: 'per_year' as const, count: 1, outdoorIds: [], indoorIds: [] }
    expect(bricksForUnits(new Map([['e1', [b]]]), ['e1', 'e1', 'e2'])).toEqual([b])
  })
})

describe('coveredByContracts', () => {
  const c = (over: Partial<RecordContract>): RecordContract => ({ id: 'c1', customer_id: 'hk', status: 'signed', ...over }) as RecordContract
  it('enhet i ett levande avtals omfattning räknas som täckt (inget låtsasavtal)', () => {
    const covered = coveredByContracts([c({})], [{ contract_id: 'c1', customer_id: 'sporthallen', active_to: null }], ['hk', 'sporthallen', 'ovrig'], '2026-12-17')
    expect(covered.has('hk')).toBe(true)
    expect(covered.has('sporthallen')).toBe(true)
    expect(covered.has('ovrig')).toBe(false)
  })
  it('uppsagd omfattning och avslutat avtal täcker inte', () => {
    const covered = coveredByContracts(
      [c({}), c({ id: 'c2', customer_id: 'hk', status: 'ended' as RecordContract['status'] })],
      [
        { contract_id: 'c1', customer_id: 'e1', active_to: '2026-11-30' },
        { contract_id: 'c2', customer_id: 'e2', active_to: null },
      ],
      ['hk', 'e1', 'e2'],
      '2026-12-17'
    )
    expect(covered.has('e1')).toBe(false)
    expect(covered.has('e2')).toBe(false)
  })
  it('täcker alla enheter täcker hela familjen', () => {
    const covered = coveredByContracts([c({ covers_all_sites: true })], [], ['hk', 'e1', 'e2'], '2026-12-17')
    expect([...covered].sort()).toEqual(['e1', 'e2', 'hk'])
  })
})
