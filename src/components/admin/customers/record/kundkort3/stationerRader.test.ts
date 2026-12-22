import { describe, expect, it } from 'vitest'
import type { AddonBrick } from '../../../../../types/addonStations'
import type { ContractWorkItem } from '../../../../../shared/contractWorkItems'
import { ALL_SCOPE, type Scope, type TreeModel } from '../kundkort2/selection'
import type { StationInfo } from '../kundkort2/useKundkortData'
import { attBeslutaRader, bestandsRader, typerText } from './stationerRader'

const bricka = (unitId: string, namn: string, count: number, typ = namn): AddonBrick => ({
  unitId,
  stationTypeId: typ,
  stationTypeName: namn,
  model: 'per_year',
  count,
  outdoorIds: [],
  indoorIds: [],
})

const arbete = (p: Partial<ContractWorkItem>): ContractWorkItem =>
  ({
    kind: 'addon_decide',
    root_customer_id: 'r',
    root_name: 'Kund',
    unit_id: null,
    unit_name: null,
    contract_id: 'a1',
    station_kind: null,
    station_ids: null,
    station_count: 1,
    case_id: null,
    case_number: null,
    invoice_id: null,
    invoice_number: null,
    coverage_ids: null,
    conflict_ids: null,
    period_from: null,
    period_to: null,
    annual_kr: null,
    v2: true,
    instruction: '',
    sort_order: 0,
    sort_at: null,
    ...p,
  }) as ContractWorkItem

const namn = (id: string) => ({ e1: 'Burmans', e2: 'Hammarbacken', r: 'Huvudkontoret' })[id] ?? id

describe('typerText', () => {
  it('nämner stationstypen', () => {
    expect(typerText([{ namn: 'Betongstation', antal: 3 }])).toBe('3 st Betongstation')
    expect(typerText([{ namn: 'Betongstation', antal: 3 }, { namn: 'Slagfälla', antal: 1 }])).toBe('3 st Betongstation och 1 st Slagfälla')
  })
})

describe('attBeslutaRader', () => {
  const avtal = [{ contractId: 'a1', bricks: [bricka('e1', 'Betongstation', 3), bricka('e1', 'Slagfälla', 1), bricka('e2', 'Slagfälla', 1)] }]

  it('en rad per avtal och enhet med typerna, äldst överst', () => {
    const rader = attBeslutaRader({
      avtal,
      workItems: [
        arbete({ unit_id: 'e1', sort_at: '2026-12-08T10:00:00+01:00', case_number: 'BE-0010190' }),
        arbete({ unit_id: 'e2', sort_at: '2026-11-27T10:00:00+01:00', case_number: 'BE-0010102' }),
      ],
      scope: ALL_SCOPE,
      unitName: namn,
    })
    expect(rader.map((r) => r.unitId)).toEqual(['e2', 'e1'])
    expect(rader[1]).toMatchObject({ antal: 4, sedan: '2026-12-08', arenden: ['BE-0010190'], enhet: 'Burmans' })
    expect(typerText(rader[1].typer)).toBe('3 st Betongstation och 1 st Slagfälla')
  })

  it('följer urvalet', () => {
    const scope: Scope = { ...ALL_SCOPE, kind: 'enhet', unitIds: new Set(['e2']) }
    expect(attBeslutaRader({ avtal, workItems: [], scope, unitName: namn }).map((r) => r.unitId)).toEqual(['e2'])
    const annatAvtal: Scope = { ...ALL_SCOPE, kind: 'avtal', contractIds: new Set(['a2']) }
    expect(attBeslutaRader({ avtal, workItems: [], scope: annatAvtal, unitName: namn })).toEqual([])
  })

  it('en bricka räknas en gång även när två avtal omfattar enheten', () => {
    const rader = attBeslutaRader({
      avtal: [
        { contractId: 'a1', bricks: [bricka('e1', 'Betongstation', 3)] },
        { contractId: 'a2', bricks: [bricka('e1', 'Betongstation', 3)] },
      ],
      workItems: [],
      scope: ALL_SCOPE,
      unitName: namn,
    })
    expect(rader).toHaveLength(1)
    expect(rader[0]).toMatchObject({ contractId: 'a1', antal: 3, sedan: null, arenden: [] })
  })
})

describe('bestandsRader', () => {
  const model = {
    contracts: [
      {
        contract: { id: 'a1' },
        parts: [{ part: { id: 'd1', agreed_station_counts: { BET: 4 } }, units: [] }],
        units: [
          { unitId: 'e1', contractSiteId: 'cs1', partId: 'd1', activeTo: null },
          { unitId: 'e2', contractSiteId: 'cs2', partId: null, activeTo: null },
          { unitId: 'e3', contractSiteId: 'cs3', partId: null, activeTo: '2027-01-31' },
          { unitId: 'e4', contractSiteId: 'cs4', partId: null, activeTo: null },
        ],
      },
    ],
    unitIds: new Set(['e1', 'e2', 'e3', 'e4']),
    todo: false,
  } as unknown as TreeModel
  const info = (total: Record<string, number>, addon: Record<string, number>): StationInfo => ({
    total: new Map(Object.entries(total)),
    addon: new Map(Object.entries(addon)),
    unitOf: new Map(),
    byType: new Map(),
  })
  const contractSites = [
    { id: 'cs1', agreed_station_counts: null },
    { id: 'cs2', agreed_station_counts: { BET: 2, SLAG: 1 } },
    { id: 'cs3', agreed_station_counts: null },
    { id: 'cs4', agreed_station_counts: null },
  ]

  it('avtalat mot på plats och läge, det som behöver åtgärdas överst', () => {
    const rader = bestandsRader({
      unitIds: ['r', 'e1', 'e2', 'e3', 'e4'],
      rootId: 'r',
      model,
      contractSites,
      stationer: info({ e1: 6, e2: 3, e3: 5 }, { e1: 2 }),
      vantar: new Map([['e1', 2]]),
      namn,
    })
    // Huvudkontoret utan stationer och utan avtalsrad visas inte
    expect(rader.map((r) => r.unitId)).toEqual(['e1', 'e3', 'e2', 'e4'])
    const e1 = rader[0]
    expect(e1).toMatchObject({ avtalat: 4, motPaPlats: { ton: 'gul', text: '+2 utöver avtalet' }, lage: { ton: 'gul', text: '2 tillägg att besluta' } })
    expect(rader[1].lage).toEqual({ ton: 'rod', text: 'uppsagd, sista dag 2027-01-31' })
    expect(rader[2]).toMatchObject({ avtalat: 3, motPaPlats: { ton: 'gron', text: 'stämmer' }, lage: { ton: 'gron', text: 'inget att åtgärda' } })
    expect(rader[3]).toMatchObject({ stationer: 0, motPaPlats: { ton: 'gra', text: 'inget avtalat antal' }, lage: { ton: 'gra', text: 'inga stationer' } })
  })

  it('färre än avtalat och tillägg utan avtalat antal', () => {
    const rader = bestandsRader({
      unitIds: ['e2', 'e4'],
      rootId: 'r',
      model,
      contractSites,
      stationer: info({ e2: 1, e4: 3 }, { e4: 3 }),
      vantar: new Map(),
      namn,
    })
    const by = new Map(rader.map((r) => [r.unitId, r]))
    expect(by.get('e2')?.motPaPlats).toEqual({ ton: 'gul', text: '2 färre än avtalat' })
    expect(by.get('e4')?.motPaPlats).toEqual({ ton: 'gul', text: '3 tillägg utöver avtalet' })
  })

  it('innan stationerna är lästa', () => {
    const [r] = bestandsRader({ unitIds: ['e2'], rootId: 'r', model, contractSites, stationer: null, vantar: new Map(), namn })
    expect(r).toMatchObject({ stationer: null, tillagg: null, motPaPlats: { ton: 'gra', text: 'räknas' } })
  })
})
