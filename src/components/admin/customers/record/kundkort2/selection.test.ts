import { describe, it, expect } from 'vitest'
import type {
  RecordContract,
  RecordContractSite,
  RecordCustomer,
  RecordInvoice,
  RecordAccessData,
} from '../../../../../hooks/useCustomerRecord'
import type { ContractPart } from '../../../../../types/contractParts'
import {
  buildTree,
  filterAccess,
  filterCases,
  filterInvoices,
  parseSelection,
  readInitialView,
  resolveScope,
  scopedFamily,
  serializeSelection,
  type BuildTreeInput,
} from './selection'
import { addonSummary, includedServices, isoDate, kr, taktText } from './agreement'
import { buildTodos } from './todos'
import type { ContractLine } from './useKundkortData'
import type { ContractWorkItem } from '../../../../../shared/contractWorkItems'

const cust = (id: string, extra: Partial<RecordCustomer> = {}) =>
  ({ id, company_name: `Bolag ${id}`, site_name: null, parent_customer_id: null, billing_reference: null, ...extra }) as unknown as RecordCustomer

const contract = (id: string, extra: Partial<RecordContract> = {}) =>
  ({ id, customer_id: 'hk', contract_type: 'Skadedjursavtal', label: null, covers_all_sites: false, ...extra }) as unknown as RecordContract

const site = (id: string, contractId: string, customerId: string, extra: Partial<RecordContractSite> = {}): RecordContractSite => ({
  id,
  contract_id: contractId,
  customer_id: customerId,
  active_from: '2026-01-01',
  active_to: null,
  note: null,
  service_mode: 'inspection',
  part_id: null,
  ...extra,
})

const part = (id: string, contractId: string, extra: Partial<ContractPart> = {}) =>
  ({
    id,
    contract_id: contractId,
    position: null,
    name: id,
    pricing_model: 'fixed',
    unit_price: 1000,
    visit_frequency: null,
    visits_per_year: null,
    sort_order: 0,
    created_at: '2026-12-01',
    ...extra,
  }) as unknown as ContractPart

const hk = cust('hk', { company_name: 'FEV' })
const e1 = cust('e1', { parent_customer_id: 'hk', site_name: 'Återvinningscentralen' })
const e2 = cust('e2', { parent_customer_id: 'hk', site_name: 'Boda' })
const e3 = cust('e3', { parent_customer_id: 'hk', site_name: 'Vika' })
const e4 = cust('e4', { parent_customer_id: 'hk', site_name: 'Brandstation' })

function feInput(overrides: Partial<BuildTreeInput> = {}): BuildTreeInput {
  return {
    root: hk,
    units: [e1, e2, e3, e4],
    contracts: [contract('c1')],
    contractSites: [
      site('s1', 'c1', 'e1', { part_id: 'p6' }),
      site('s2', 'c1', 'e2', { part_id: 'p9' }),
      site('s3', 'c1', 'e3', { part_id: 'p9' }),
      site('s4', 'c1', 'e4', { service_mode: 'on_demand' }),
    ],
    partsByContract: new Map([
      ['c1', [part('p9', 'c1', { position: '9', name: 'Reningsverk', unit_price: 16896 }), part('p6', 'c1', { position: '6', name: 'Avfall', unit_price: 6842 })]],
    ]),
    stationsByUnit: new Map([
      ['e1', 14],
      ['e2', 4],
      ['e3', 0],
    ]),
    schedules: [
      { id: 'r1', customer_id: 'e1', contract_id: 'c1', frequency: 'quarterly', status: 'active', schedule_start_date: null, generated_until: null },
      { id: 'r2', customer_id: 'e3', contract_id: 'c1', frequency: 'quarterly', status: 'active', schedule_start_date: null, generated_until: null },
    ],
    pendingAddonUnits: new Set(),
    today: '2026-12-05',
    ...overrides,
  }
}

describe('buildTree', () => {
  it('delar sorteras på position och enheter hamnar i sin del eller på avrop', () => {
    const model = buildTree(feInput())
    const tc = model.contracts[0]
    expect(tc.parts.map((p) => p.part.position)).toEqual(['6', '9'])
    expect(tc.parts[1].units.map((u) => u.name)).toEqual(['Boda', 'Vika'])
    expect(tc.avrop.map((u) => u.unitId)).toEqual(['e4'])
    expect(tc.direct).toEqual([])
    expect(tc.partsPremium).toBe(6842 + 16896)
  })

  it('avtal utan delar visar alla enheter direkt', () => {
    const model = buildTree(feInput({ partsByContract: new Map() }))
    const tc = model.contracts[0]
    expect(tc.parts).toEqual([])
    expect(tc.avrop).toEqual([])
    expect(tc.direct.map((u) => u.unitId).sort()).toEqual(['e1', 'e2', 'e3', 'e4'])
    expect(tc.partsPremium).toBeNull()
  })

  it('orange punkt: saknar schema, ej etablerad, tillägg att besluta; avrop saknar inte schema', () => {
    const model = buildTree(feInput({ pendingAddonUnits: new Set(['e1']) }))
    const byId = new Map(model.contracts[0].units.map((u) => [u.unitId, u]))
    expect(byId.get('e1')!.todos).toEqual(['tillagg'])
    expect(byId.get('e2')!.todos).toEqual(['schema'])
    expect(byId.get('e3')!.todos).toEqual(['etablering'])
    expect(byId.get('e4')!.todos).toEqual([])
    expect(model.contracts[0].parts[1].todo).toBe(true)
    expect(model.todo).toBe(true)
  })

  it('pausat schema (uppsagt avtal) saknas inte, inaktivt saknas', () => {
    const base = feInput().schedules
    const pausat = buildTree(feInput({ schedules: [...base, { id: 'r3', customer_id: 'e2', contract_id: 'c1', frequency: 'quarterly', status: 'paused', schedule_start_date: null, generated_until: null }] }))
    expect(pausat.contracts[0].units.find((u) => u.unitId === 'e2')!.todos).toEqual([])
    const inaktivt = buildTree(feInput({ schedules: [...base, { id: 'r3', customer_id: 'e2', contract_id: 'c1', frequency: 'quarterly', status: 'inactive', schedule_start_date: null, generated_until: null }] }))
    expect(inaktivt.contracts[0].units.find((u) => u.unitId === 'e2')!.todos).toEqual(['schema'])
  })

  it('avslutade omfattningsrader räknas inte', () => {
    const model = buildTree(
      feInput({ contractSites: [site('s1', 'c1', 'e1', { active_to: '2026-06-30' }), site('s2', 'c1', 'e2')], partsByContract: new Map() })
    )
    expect(model.contracts[0].units.map((u) => u.unitId)).toEqual(['e2'])
  })

  it('täcker-alla utan omfattningsrader ger hela familjens enheter', () => {
    const model = buildTree(feInput({ contracts: [contract('c1', { covers_all_sites: true })], contractSites: [], partsByContract: new Map() }))
    expect(model.contracts[0].units).toHaveLength(4)
  })
})

describe('urvalet i URL:en', () => {
  const model = buildTree(feInput())
  it('serialiserar och läser tillbaka', () => {
    for (const sel of [
      { kind: 'del', contractId: 'c1', partId: 'p9' },
      { kind: 'avrop', contractId: 'c1' },
      { kind: 'enhet', contractId: 'c1', unitId: 'e2' },
    ] as const) {
      expect(parseSelection(serializeSelection(sel), model)).toEqual(sel)
    }
  })

  it('ensamt avtal blir kunden, okänt urval blir kunden', () => {
    expect(parseSelection('avtal:c1', model)).toEqual({ kind: 'kund' })
    expect(parseSelection('del:finns-inte', model)).toEqual({ kind: 'kund' })
    expect(parseSelection(null, model)).toEqual({ kind: 'kund' })
  })

  it('enhet utan avtal i texten hittar sitt avtal', () => {
    expect(parseSelection('enhet:e3', model)).toEqual({ kind: 'enhet', contractId: 'c1', unitId: 'e3' })
  })

  const none = { addonDecide: null, workItem: null, settings: null }

  it('Tillägg att besluta öppnar beslutsrutan, även med gamla länkar', () => {
    expect(readInitialView('?tab=avtalskarta&panel=innehall&todo=addon_decide&contract=c1&unit=e1')).toEqual({
      ...none,
      tab: 'oversikt',
      urval: 'avtal:c1',
      addonDecide: { contractId: 'c1', unitId: 'e1' },
    })
    expect(readInitialView('?tab=oversikt&todo=addon_decide&contract=c1')).toEqual({
      ...none,
      tab: 'oversikt',
      urval: 'avtal:c1',
      addonDecide: { contractId: 'c1', unitId: null },
    })
    // Kundlistans gamla länk utan avtal: första avtalet med tillägg
    expect(readInitialView('?tab=avtalskarta&panel=innehall')).toEqual({
      ...none,
      tab: 'oversikt',
      urval: null,
      addonDecide: { contractId: null, unitId: null },
    })
  })

  it('övriga uppgifter öppnas i kundkortet, gamla och nya länkar', () => {
    expect(readInitialView('?tab=avtalskarta&panel=innehall&todo=coverage_conflict&contract=c1&unit=e1')).toEqual({
      ...none,
      tab: 'oversikt',
      urval: 'avtal:c1',
      workItem: { kind: 'coverage_conflict', contractId: 'c1', unitId: 'e1' },
    })
    expect(readInitialView('?tab=oversikt&todo=gap_invoice&contract=c1')).toEqual({
      ...none,
      tab: 'oversikt',
      urval: 'avtal:c1',
      workItem: { kind: 'gap_invoice', contractId: 'c1', unitId: null },
    })
    // Uppgift utan avtal: urvalet lämnas tomt (kunden)
    expect(readInitialView('?tab=oversikt&todo=addon_no_case&unit=e1').urval).toBeNull()
  })

  it('Avtalsdag att kontrollera öppnar Fakturering i avtalets inställningar', () => {
    const want = { ...none, tab: 'installningar', urval: 'avtal:c1', settings: { contractId: 'c1', group: 'fakturering', focusAnchor: true } }
    expect(readInitialView('?tab=avtalskarta&panel=fakturering&todo=anchor_verify&contract=c1')).toEqual(want)
    expect(readInitialView('?tab=installningar&panel=fakturering&todo=anchor_verify&contract=c1')).toEqual(want)
  })

  it('panelens grupp öppnas under Inställningar, aldrig gamla kartan', () => {
    expect(readInitialView('?tab=avtalskarta&panel=fakturering&contract=c1')).toEqual({
      ...none,
      tab: 'installningar',
      urval: 'avtal:c1',
      settings: { contractId: 'c1', group: 'fakturering', focusAnchor: false },
    })
    expect(readInitialView('?tab=installningar&urval=avtal:c2&panel=loptid')).toEqual({
      ...none,
      tab: 'installningar',
      urval: 'avtal:c2',
      settings: { contractId: null, group: 'loptid', focusAnchor: false },
    })
    // Okänd grupp: bara fliken
    expect(readInitialView('?tab=avtalskarta&panel=nagot&contract=c1')).toEqual({ ...none, tab: 'oversikt', urval: 'avtal:c1' })
    expect(readInitialView('?tab=avtalskarta')).toEqual({ ...none, tab: 'oversikt', urval: null })
    expect(readInitialView('?tab=avtalskarta&contract=c1')).toEqual({ ...none, tab: 'oversikt', urval: 'avtal:c1' })
  })

  it('övriga flikar', () => {
    expect(readInitialView('?tab=enheter')).toEqual({ ...none, tab: 'installningar', urval: null })
    expect(readInitialView('?tab=fakturering&urval=del:p9')).toEqual({ ...none, tab: 'fakturering', urval: 'del:p9' })
    expect(readInitialView('?tab=nagot')).toEqual({ ...none, tab: 'oversikt', urval: null })
    expect(readInitialView('?tab=anteckningar&urval=kund')).toEqual({ ...none, tab: 'anteckningar', urval: 'kund' })
    expect(readInitialView('?tab=installningar')).toEqual({ ...none, tab: 'installningar', urval: null })
  })
})

describe('filtren', () => {
  const model = buildTree(feInput({ contracts: [contract('c1'), contract('c2', { customer_id: 'e4' })] }))

  const caseRow = (id: string, customerId: string, contractId: string | null) => ({ id, customer_id: customerId, contract_id: contractId })

  it('ärenden: del ger delens enheter, enhet ger bara enheten, fel avtal faller bort', () => {
    const cases = [caseRow('a', 'e2', 'c1'), caseRow('b', 'e3', null), caseRow('c', 'e1', 'c1'), caseRow('d', 'e2', 'c2'), caseRow('e', 'hk', 'c1')]
    const del = resolveScope({ kind: 'del', contractId: 'c1', partId: 'p9' }, model)
    expect(filterCases(cases as never, del).map((c) => c.id)).toEqual(['a', 'b', 'e'])
    const enhet = resolveScope({ kind: 'enhet', contractId: 'c1', unitId: 'e2' }, model)
    expect(filterCases(cases as never, enhet).map((c) => c.id)).toEqual(['a'])
    expect(filterCases(cases as never, resolveScope({ kind: 'kund' }, model))).toHaveLength(5)
  })

  it('fakturor: avtalets premie på delen, tilläggsrader via stationer på enheten', () => {
    const inv = (id: string, customerId: string, contractId: string | null, items: RecordInvoice['items'] = []) =>
      ({ id, customer_id: customerId, contract_id: contractId, items }) as unknown as RecordInvoice
    const invoices = [
      inv('premie', 'hk', 'c1'),
      inv('tillagg', 'hk', null, [{ contract_id: 'c1', article_name: 'x', line_kind: 'addon', quantity: 1, total_price: 1, station_ids: ['st-e2'] }]),
      inv('arende', 'e3', null),
      inv('annat', 'e4', 'c2'),
    ]
    const stationUnit = new Map([['st-e2', 'e2']])
    const del = resolveScope({ kind: 'del', contractId: 'c1', partId: 'p9' }, model)
    expect(filterInvoices(invoices, del, stationUnit).map((i) => i.id)).toEqual(['premie', 'tillagg', 'arende'])
    const enhet = resolveScope({ kind: 'enhet', contractId: 'c1', unitId: 'e2' }, model)
    expect(filterInvoices(invoices, enhet, stationUnit).map((i) => i.id)).toEqual(['tillagg'])
    const avtal2 = resolveScope({ kind: 'avtal', contractId: 'c2' }, model)
    expect(filterInvoices(invoices, avtal2, stationUnit).map((i) => i.id)).toEqual(['annat'])
  })

  it('utrustning: huvudkontoret tas bort när det inte ingår', () => {
    const del = resolveScope({ kind: 'del', contractId: 'c1', partId: 'p9' }, model)
    const fam = scopedFamily(hk, [e1, e2, e3, e4], del)!
    expect([fam.root.id, ...fam.units.map((u) => u.id)]).toEqual(['e2', 'e3'])
    const avtal = resolveScope({ kind: 'avtal', contractId: 'c1' }, model)
    expect(scopedFamily(hk, [e1, e2, e3, e4], avtal)!.root.id).toBe('hk')
  })

  it('åtkomst: roller utan platser syns överallt', () => {
    const access = {
      profiles: [{ user_id: 'u1', customer_id: 'e2' }, { user_id: 'u2', customer_id: 'e1' }],
      invitations: [],
      multisiteUsers: [
        { id: 'm1', site_ids: null },
        { id: 'm2', site_ids: ['e1'] },
        { id: 'm3', site_ids: ['e2', 'e1'] },
      ],
      loginStats: new Map(),
      accountEvents: [],
    } as unknown as RecordAccessData
    const out = filterAccess(access, resolveScope({ kind: 'enhet', contractId: 'c1', unitId: 'e2' }, model))
    expect(out.profiles.map((p) => p.user_id)).toEqual(['u1'])
    expect(out.multisiteUsers.map((m) => m.id)).toEqual(['m1', 'm3'])
  })
})

describe('avtalets rader', () => {
  const line = (extra: Partial<ContractLine>): ContractLine => ({
    id: Math.random().toString(),
    case_id: 'c1',
    item_type: 'service',
    service_name: null,
    article_name: null,
    billing_model: 'premium',
    quantity: 1,
    unit_price: 0,
    total_price: 0,
    site_customer_id: null,
    station_type_id: null,
    is_addon_station_line: false,
    is_addon_labour_line: false,
    is_premium_carrier: false,
    premium_share: null,
    service_id: null,
    service_code: null,
    ...extra,
  })

  it('ingår i premien: bara premietjänster utan tilläggsrader, utan dubbletter', () => {
    const lines = [
      line({ service_name: 'Kontroll' }),
      line({ service_name: 'Kontroll' }),
      line({ service_name: 'Sanering' }),
      line({ service_name: 'Tilläggsstation', is_addon_station_line: true, billing_model: 'per_year' }),
      line({ item_type: 'article', article_name: 'Bete' }),
    ]
    expect(includedServices(lines)).toEqual(['Kontroll', 'Sanering'])
  })

  it('tillägg: per år och per månad räknas till kr per år, per runda för sig', () => {
    const lines = [
      line({ is_addon_station_line: true, billing_model: 'per_year', quantity: 3, total_price: 6300, site_customer_id: 'e1' }),
      line({ is_addon_station_line: true, billing_model: 'per_month', quantity: 1, total_price: 100, site_customer_id: 'e2' }),
      line({ is_addon_station_line: true, billing_model: 'per_round', quantity: 2, total_price: 0, site_customer_id: 'e2' }),
      line({ is_addon_labour_line: true, billing_model: 'per_year', total_price: 999, site_customer_id: 'e1' }),
    ]
    expect(addonSummary(lines)).toEqual({ stations: 4, perYear: 7500, perRoundStations: 2 })
    expect(addonSummary(lines, new Set(['e2']))).toEqual({ stations: 1, perYear: 1200, perRoundStations: 2 })
  })

  it('format', () => {
    expect(kr(12345.4).replace(/\s/g, ' ')).toBe('12 345 kr')
    expect(isoDate('2026-06-30')).toBe('2026-06-30')
    expect(isoDate('2026-06-29T23:30:00Z')).toBe('2026-06-30')
    expect(taktText('quarterly', null)).toBe('4/år')
    expect(taktText(null, null, true)).toBe('vid behov')
  })
})

describe('att göra', () => {
  it('arbetslistan och trädet, begränsat till urvalet', () => {
    const model = buildTree(feInput())
    const w = {
      kind: 'addon_decide',
      root_customer_id: 'hk',
      unit_id: 'e1',
      unit_name: 'Återvinningscentralen',
      contract_id: 'c1',
      station_count: 2,
      instruction: '2 tilläggsstationer väntar',
      sort_order: 1,
      sort_at: null,
    } as unknown as ContractWorkItem
    const all = buildTodos(model.contracts[0], [w], null)
    expect(all.map((t) => t.rubrik)).toEqual(['Tillägg att besluta, Återvinningscentralen', 'Boda saknar schema', 'Vika är inte etablerad'])
    const bara = buildTodos(model.contracts[0], [w], new Set(['e2']))
    expect(bara.map((t) => t.unitId)).toEqual(['e2'])
  })
})
