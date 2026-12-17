import { describe, expect, it } from 'vitest'
import type { RecordContract, RecordContractSite, RecordCustomer } from '../../../../hooks/useCustomerRecord'
import { activeScopeByContractOf, buildContractFollowup, contractLocations, coveredLocationsOf } from './contractFollowup'

const cust = (id: string): RecordCustomer => ({ id, company_name: id }) as unknown as RecordCustomer
const site = (id: string, contractId: string, customerId: string, over: Partial<RecordContractSite> = {}): RecordContractSite =>
  ({ id, contract_id: contractId, customer_id: customerId, active_from: '2026-01-01', active_to: null, ...over }) as unknown as RecordContractSite
const contract = (over: Partial<RecordContract> = {}): RecordContract =>
  ({ id: 'c1', customer_id: 'hk', covers_all_sites: false, contract_start_date: '2026-03-01', visit_frequency: 'quarterly', visits_per_year: null, ...over }) as unknown as RecordContract

describe('omfattningen', () => {
  it('avslutade rader räknas inte, framtida gör det', () => {
    const m = activeScopeByContractOf([site('s1', 'c1', 'e1', { active_to: '2026-06-30' }), site('s2', 'c1', 'e2', { active_from: '2027-01-01' })], '2026-12-17')
    expect(m.get('c1')!.map((s) => s.id)).toEqual(['s2'])
  })
  it('kunden utan enheter är själv platsen', () => {
    expect(contractLocations(cust('hk'), []).map((c) => c.id)).toEqual(['hk'])
    expect(contractLocations(cust('hk'), [cust('e1')]).map((c) => c.id)).toEqual(['e1'])
  })
  it('täckta platser i § 1:s ordning', () => {
    const locs = [cust('e1'), cust('e2')]
    const byId = new Map(locs.map((c) => [c.id, c]))
    const scope = activeScopeByContractOf([site('s1', 'c1', 'e2')], '2026-12-17')
    expect(coveredLocationsOf(contract(), locs, byId, scope).map((c) => c.id)).toEqual(['e2'])
    expect(coveredLocationsOf(contract({ covers_all_sites: true }), locs, byId, scope).map((c) => c.id)).toEqual(['e1', 'e2'])
  })
})

describe('buildContractFollowup', () => {
  it('takt per enhet ärvs från avtalet och avtalsåret räknas från årsdagen', () => {
    const scope = activeScopeByContractOf([site('s1', 'c1', 'e1')], '2026-12-17')
    const f = buildContractFollowup(contract(), {
      activeScopeByContract: scope,
      cases: [],
      inspections: [],
      locations: [cust('e1')],
      locationIds: new Set(['e1']),
      schedules: [],
      today: '2026-12-17',
    })
    expect(f.contractYear).toBe('2026/27')
    expect(f.covered).toEqual(['hk', 'e1'])
    expect(f.units).toHaveLength(1)
    expect(f.units[0]).toMatchObject({ unitId: 'e1', scopeRowId: 's1', frequency: 'quarterly', visitsPerYear: 4, inherited: true, hasSchedule: false })
  })
})
