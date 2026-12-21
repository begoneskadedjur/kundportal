import { describe, it, expect } from 'vitest'
import {
  buildFilterRows,
  enhetKey,
  filterStations,
  focusPoints,
  numberPerOwner,
  parseRegionPolygon,
  stationMetaText,
  stationTitle,
  type RegionMapStation,
} from './regionMap'

const st = (id: string, customer_id: string, lat: number | null = 55.7, lng: number | null = 13.0, placed_at = '2026-01-01', status = 'active'): RegionMapStation => ({
  id,
  customer_id,
  latitude: lat,
  longitude: lng,
  placed_at,
  status,
})

describe('regionMap: polygon', () => {
  it('vänder [lng,lat] och öppnar den stängda ringen', () => {
    const p = parseRegionPolygon({
      type: 'Polygon',
      coordinates: [[[13, 55], [14, 55], [14, 56], [13, 56], [13, 55]]],
    })
    expect(p).toEqual([
      { lat: 55, lng: 13 },
      { lat: 55, lng: 14 },
      { lat: 56, lng: 14 },
      { lat: 56, lng: 13 },
    ])
  })
  it('null utan giltig polygon', () => {
    expect(parseRegionPolygon(null)).toBeNull()
    expect(parseRegionPolygon({ type: 'Polygon', coordinates: [] })).toBeNull()
    expect(parseRegionPolygon({ type: 'Polygon', coordinates: [[[13, 55], [14, 55]]] })).toBeNull()
    expect(parseRegionPolygon({ type: 'Point', coordinates: [13, 55] })).toBeNull()
  })
  it('MultiPolygon: första ringen', () => {
    const p = parseRegionPolygon({ type: 'MultiPolygon', coordinates: [[[[1, 2], [3, 4], [5, 6], [1, 2]]]] })
    expect(p).toHaveLength(3)
  })
})

describe('regionMap: filterrader', () => {
  const units = [
    { id: 'e1', name: 'Alléskolan' },
    { id: 'e2', name: 'Borgeby skola' },
    { id: 'e3', name: 'Rådhuset' },
  ]
  const stations = [
    st('s1', 'r1'),
    st('s2', 'r1'),
    st('s3', 'e2'),
    st('s4', 'e2', null, null), // utan läge: räknas inte på kartan
    st('s5', 'e2', 55, 13, '2026-01-01', 'removed'),
  ]
  const indoor = new Map([
    ['e3', 4],
    ['e2', 1],
  ])
  const rows = buildFilterRows('r1', units, stations, indoor)

  it('Alla och Regionen först, sedan enheterna med flest stationer först', () => {
    expect(rows.map((r) => r.key)).toEqual(['alla', 'region', 'enhet:e3', 'enhet:e2', 'enhet:e1'])
  })
  it('räknar utomhus med läge och inomhus per rad', () => {
    const byKey = new Map(rows.map((r) => [r.key, r]))
    expect(byKey.get('alla')).toMatchObject({ outdoor: 3, indoor: 5, meta: '3 stationer, 5 inomhus' })
    expect(byKey.get('region')).toMatchObject({ outdoor: 2, indoor: 0, meta: '2 stationer' })
    expect(byKey.get('enhet:e2')).toMatchObject({ outdoor: 1, indoor: 1, meta: '1 station, 1 inomhus' })
    expect(byKey.get('enhet:e3')).toMatchObject({ outdoor: 0, indoor: 4, meta: '4 inomhus' })
    expect(byKey.get('enhet:e1')).toMatchObject({ outdoor: 0, indoor: 0, meta: '0 stationer' })
  })
  it('stationer från rader utanför regionen räknas inte i Alla', () => {
    const r = buildFilterRows('r1', units, [...stations, st('x', 'annan')], new Map([['annan', 9]]))
    expect(r[0]).toMatchObject({ outdoor: 3, indoor: 0 })
  })
  it('stationMetaText', () => {
    expect(stationMetaText(0, 0)).toBe('0 stationer')
    expect(stationMetaText(1, 0)).toBe('1 station')
    expect(stationMetaText(0, 2)).toBe('2 inomhus')
  })
})

describe('regionMap: urval och zoom', () => {
  const stations = [st('s1', 'r1'), st('s2', 'e1', 55.8, 13.1), st('s3', 'e1', null, null), st('s4', 'e2', 55, 13, '2026-01-01', 'removed')]
  const polygon = [
    { lat: 55, lng: 13 },
    { lat: 55, lng: 14 },
    { lat: 56, lng: 14 },
  ]

  it('Alla visar alla ritbara, Regionen bara regionradens, en enhet bara sina', () => {
    expect(filterStations(stations, 'alla', 'r1').map((s) => s.id)).toEqual(['s1', 's2'])
    expect(filterStations(stations, 'region', 'r1').map((s) => s.id)).toEqual(['s1'])
    expect(filterStations(stations, enhetKey('e1'), 'r1').map((s) => s.id)).toEqual(['s2'])
    expect(filterStations(stations, enhetKey('e2'), 'r1')).toEqual([])
  })
  it('enhet med stationer zoomar till dem, annars till gränsen', () => {
    const shown = filterStations(stations, enhetKey('e1'), 'r1')
    expect(focusPoints(enhetKey('e1'), polygon, shown)).toEqual([{ lat: 55.8, lng: 13.1 }])
    expect(focusPoints(enhetKey('e2'), polygon, [])).toEqual(polygon)
    expect(focusPoints('alla', polygon, shown)).toHaveLength(4)
    expect(focusPoints('alla', null, [])).toEqual([])
  })
})

describe('regionMap: nummer och hovring', () => {
  it('numrerar per kundrad, äldst först, borttagna utan nummer', () => {
    const n = numberPerOwner([
      st('a', 'r1', 1, 1, '2026-03-01'),
      st('b', 'r1', 1, 1, '2026-01-01'),
      st('c', 'e1', 1, 1, '2026-02-01'),
      st('d', 'e1', 1, 1, '2026-01-01', 'removed'),
    ])
    expect(n.get('b')).toBe(1)
    expect(n.get('a')).toBe(2)
    expect(n.get('c')).toBe(1)
    expect(n.has('d')).toBe(false)
  })
  it('stationTitle', () => {
    expect(stationTitle('Betesstation', 4, 'Borgeby skola')).toBe('Betesstation nr 4 · Borgeby skola')
    expect(stationTitle(null, null, 'Bjärred')).toBe('Station · Bjärred')
  })
})
