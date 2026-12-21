import { describe, it, expect } from 'vitest'
import {
  buildRegionLookup,
  expandedRowCount,
  groupByRegion,
  groupKeysToReveal,
  layoutUnits,
  regionKey,
  sumStations,
  topUnits,
  utanRegionKey,
  type GroupUnit,
} from './unitGroups'

const u = (unitId: string, name: string, stations: number | null = 0): GroupUnit => ({ unitId, name, stations })
const ALL_OPEN = () => true
const ALL_CLOSED = () => false

describe('unitGroups: regionskund', () => {
  const rows = [
    { id: 'r1', site_name: 'Bjärred', is_regional: true },
    { id: 'r2', site_name: 'Lomma', is_regional: true },
    { id: 'e1', site_name: 'Alléskolan', is_regional: false, region_customer_id: 'r2' },
    { id: 'e2', site_name: 'Borgeby skola', is_regional: false, region_customer_id: 'r1' },
    { id: 'e3', site_name: 'Rådhuset', is_regional: false, region_customer_id: 'r2' },
    { id: 'e4', site_name: 'Badet', is_regional: false, region_customer_id: null },
  ]
  const stations = new Map([
    ['r1', 2],
    ['e2', 3],
    ['e3', 1],
  ])
  const lookup = buildRegionLookup({ is_regional: true }, rows, stations)!
  const units = [u('r1', 'Bjärred', 2), u('r2', 'Lomma', 0), u('e1', 'Alléskolan', 0), u('e2', 'Borgeby skola', 3), u('e3', 'Rådhuset', 1), u('e4', 'Badet', 0)]

  it('lookup saknas för vanliga kunder och kunder utan regioner', () => {
    expect(buildRegionLookup({ is_regional: false }, rows, stations)).toBeNull()
    expect(buildRegionLookup({ is_regional: true }, rows.filter((r) => !r.is_regional), stations)).toBeNull()
  })

  it('grupperar enheterna under sin region och summerar stationerna', () => {
    const g = groupByRegion(units, lookup)
    expect(g.regions.map((r) => r.regionId)).toEqual(['r1', 'r2'])
    expect(g.regions[0].stations).toBe(5)
    expect(g.regions[0].units.map((x) => x.unitId)).toEqual(['e2'])
    // Rådhuset har stationer och kommer före Alléskolan
    expect(g.regions[1].units.map((x) => x.unitId)).toEqual(['e3', 'e1'])
    expect(g.regions[1].stations).toBe(1)
    expect(g.ungrouped.map((x) => x.unitId)).toEqual(['e4'])
  })

  it('hopfällda regioner visar bara rubrikerna och Utan region sist', () => {
    const rowsOut = layoutUnits(units, { regions: lookup, isOpen: ALL_CLOSED, showAll: false })
    expect(rowsOut.map((r) => r.type)).toEqual(['region', 'region', 'utan-region'])
  })

  it('utfälld region visar enheterna indragna', () => {
    const rowsOut = layoutUnits(units, { regions: lookup, isOpen: (k) => k === regionKey('r2'), showAll: false })
    expect(rowsOut.map((r) => (r.type === 'unit' ? `${r.unit.unitId}${r.indent ? '>' : ''}` : r.type))).toEqual([
      'region',
      'region',
      'e3>',
      'e1>',
      'utan-region',
    ])
  })

  it('region som inte själv ingår får namnet ur familjen', () => {
    const g = groupByRegion([u('e1', 'Alléskolan'), u('e4', 'Badet')], lookup)
    expect(g.regions).toHaveLength(1)
    expect(g.regions[0].region).toBeNull()
    expect(g.regions[0].name).toBe('Lomma')
  })

  it('vald enhet fäller ut sin region, enhet utan region fäller ut Utan region', () => {
    expect(groupKeysToReveal(units, lookup, 'e1')).toEqual([regionKey('r2')])
    expect(groupKeysToReveal(units, lookup, 'e4')).toEqual([utanRegionKey()])
    expect(groupKeysToReveal(units, lookup, 'r1')).toEqual([])
    expect(groupKeysToReveal(units, lookup, 'e1', 'avtal1:')).toEqual([regionKey('r2', 'avtal1:')])
  })

  it('räknar raderna när allt är utfällt', () => {
    // 2 regioner + 3 enheter + Utan region + 1 enhet
    expect(expandedRowCount(units, lookup)).toBe(7)
  })
})

describe('unitGroups: kund utan regioner', () => {
  const many = [u('a', 'Ängen', 0), u('b', 'Björken', 4), u('c', 'Cedern', 0), u('d', 'Dalen', 9), u('e', 'Eken', 0), u('f', 'Aspen', 0), u('g', 'Granen', 1)]

  it('fler än fem: de tre med flest stationer och Visa alla', () => {
    const rowsOut = layoutUnits(many, { regions: null, isOpen: ALL_OPEN, showAll: false })
    expect(rowsOut.map((r) => (r.type === 'unit' ? r.unit.unitId : r.type))).toEqual(['d', 'b', 'g', 'visa-alla'])
    const more = rowsOut[3]
    expect(more.type === 'visa-alla' && more.total).toBe(7)
  })

  it('Visa alla: stationer först, sedan bokstavsordning', () => {
    const rowsOut = layoutUnits(many, { regions: null, isOpen: ALL_OPEN, showAll: true })
    expect(rowsOut.map((r) => (r.type === 'unit' ? r.unit.unitId : r.type))).toEqual(['d', 'b', 'g', 'f', 'c', 'e', 'a', 'visa-alla'])
  })

  it('vald enhet som annars göms syns ändå', () => {
    const { shown, hidden } = topUnits([...many].sort((x, y) => (y.stations ?? 0) - (x.stations ?? 0)), false, 'a')
    expect(shown.map((x) => x.unitId)).toContain('a')
    expect(hidden).toBe(3)
    const rowsOut = layoutUnits(many, { regions: null, isOpen: ALL_OPEN, showAll: false, selectedUnitId: 'a' })
    expect(rowsOut.filter((r) => r.type === 'unit').map((r) => (r.type === 'unit' ? r.unit.unitId : ''))).toEqual(['d', 'b', 'g', 'a'])
  })

  it('fem eller färre: alla visas utan Visa alla', () => {
    const five = many.slice(0, 5)
    const rowsOut = layoutUnits(five, { regions: null, isOpen: ALL_OPEN, showAll: false })
    expect(rowsOut).toHaveLength(5)
    expect(rowsOut.every((r) => r.type === 'unit' && !r.indent)).toBe(true)
  })

  it('en enda enhet: oförändrad', () => {
    expect(layoutUnits([u('x', 'X')], { regions: null, isOpen: ALL_CLOSED, showAll: false })).toEqual([
      { type: 'unit', key: 'enhet:x', unit: u('x', 'X'), indent: false },
    ])
  })

  it('inga grupper att fälla ut för vanliga kunder', () => {
    expect(groupKeysToReveal(many, null, 'a')).toEqual([])
  })
})

describe('unitGroups: stationer', () => {
  it('summan är null när inget antal är hämtat', () => {
    expect(sumStations([null, null])).toBeNull()
    expect(sumStations([null, 2, 3])).toBe(5)
  })
})
