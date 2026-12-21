// src/components/admin/customers/record/kundkort2/regionMap.ts
// Ren logik för kortet "Karta" när en region är vald i kundkortet: regionens
// gräns ur GeoJSON, filterraderna (Alla, Regionen, en rad per enhet) med
// antal stationer, vilka stationer ett filter visar och hovringstexten.
// Ingen databas, ingen React, ingen Google Maps.

import { numberStations } from '../../../../../shared/stationNumbering'
import { antal } from './agreement'
import { compareUnits } from './unitGroups'

export interface LatLng {
  lat: number
  lng: number
}

/** En utomhusstation med läge, ägd av regionraden eller en enhet i regionen */
export interface RegionMapStation {
  id: string
  customer_id: string
  latitude: number | null
  longitude: number | null
  placed_at: string | null
  status?: string | null
}

export interface RegionMapUnit {
  id: string
  name: string
}

export type RegionFilterKey = 'alla' | 'region' | `enhet:${string}`

export interface RegionFilterRow {
  key: RegionFilterKey
  label: string
  /** Utomhusstationer med läge (syns på kartan) */
  outdoor: number
  /** Inomhusstationer (planritningar, inget läge på kartan) */
  indoor: number
  /** "12 stationer", "3 stationer, 2 inomhus", "2 inomhus" eller "0 stationer" */
  meta: string
}

/**
 * Regionens gräns som öppen ring {lat,lng}. GeoJSON-koordinater är [lng,lat]
 * och ringen är stängd (första punkten upprepas sist). null utan giltig polygon.
 */
export function parseRegionPolygon(geojson: unknown): LatLng[] | null {
  const g = geojson as { type?: string; coordinates?: unknown } | null
  if (!g || typeof g !== 'object') return null
  let ring: unknown = null
  if (g.type === 'Polygon' && Array.isArray(g.coordinates)) ring = g.coordinates[0]
  else if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates) && Array.isArray(g.coordinates[0])) ring = (g.coordinates[0] as unknown[])[0]
  if (!Array.isArray(ring)) return null
  const pts: LatLng[] = []
  for (const c of ring) {
    if (!Array.isArray(c) || c.length < 2) continue
    const lng = Number(c[0])
    const lat = Number(c[1])
    if (Number.isFinite(lat) && Number.isFinite(lng)) pts.push({ lat, lng })
  }
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (pts.length > 3 && first && last && first.lat === last.lat && first.lng === last.lng) pts.pop()
  return pts.length >= 3 ? pts : null
}

/** Stationer som kan ritas: läge finns och stationen är inte borttagen */
export function mappableStations<S extends RegionMapStation>(stations: S[]): (S & { latitude: number; longitude: number })[] {
  return stations.filter(
    (s): s is S & { latitude: number; longitude: number } =>
      s.status !== 'removed' && s.latitude != null && s.longitude != null && Number.isFinite(s.latitude) && Number.isFinite(s.longitude)
  )
}

export function stationMetaText(outdoor: number, indoor: number): string {
  if (outdoor > 0 && indoor > 0) return `${antal(outdoor, 'station', 'stationer')}, ${indoor.toLocaleString('sv-SE')} inomhus`
  if (outdoor === 0 && indoor > 0) return `${indoor.toLocaleString('sv-SE')} inomhus`
  return antal(outdoor, 'station', 'stationer')
}

export const enhetKey = (unitId: string): RegionFilterKey => `enhet:${unitId}`

/**
 * Filterraderna: Alla, Regionen och en rad per enhet (flest stationer först,
 * sedan bokstavsordning). Enheter utan stationer är med och visar "0 stationer".
 */
export function buildFilterRows(
  regionId: string,
  units: RegionMapUnit[],
  stations: RegionMapStation[],
  indoorByOwner: Map<string, number>
): RegionFilterRow[] {
  const outdoorByOwner = new Map<string, number>()
  for (const s of mappableStations(stations)) outdoorByOwner.set(s.customer_id, (outdoorByOwner.get(s.customer_id) ?? 0) + 1)
  const row = (key: RegionFilterKey, label: string, outdoor: number, indoor: number): RegionFilterRow => ({
    key,
    label,
    outdoor,
    indoor,
    meta: stationMetaText(outdoor, indoor),
  })
  const ownIds = [regionId, ...units.map((u) => u.id)]
  const sum = (m: Map<string, number>) => ownIds.reduce((s, id) => s + (m.get(id) ?? 0), 0)
  const unitRows = units
    .map((u) => row(enhetKey(u.id), u.name, outdoorByOwner.get(u.id) ?? 0, indoorByOwner.get(u.id) ?? 0))
    .sort((a, b) => compareUnits({ name: a.label, stations: a.outdoor + a.indoor }, { name: b.label, stations: b.outdoor + b.indoor }))
  return [
    row('alla', 'Alla', sum(outdoorByOwner), sum(indoorByOwner)),
    row('region', 'Regionen', outdoorByOwner.get(regionId) ?? 0, indoorByOwner.get(regionId) ?? 0),
    ...unitRows,
  ]
}

/** Stationerna ett filter visar (bara de som kan ritas) */
export function filterStations<S extends RegionMapStation>(stations: S[], key: RegionFilterKey, regionId: string): (S & { latitude: number; longitude: number })[] {
  const drawable = mappableStations(stations)
  if (key === 'alla') return drawable
  if (key === 'region') return drawable.filter((s) => s.customer_id === regionId)
  const unitId = key.slice('enhet:'.length)
  return drawable.filter((s) => s.customer_id === unitId)
}

/**
 * Vad kartan ska zooma till: Alla och Regionen täcker gränsen och stationerna,
 * en enhet med stationer bara dess stationer, en enhet utan stationer gränsen.
 */
export function focusPoints(key: RegionFilterKey, polygon: LatLng[] | null, shown: { latitude: number; longitude: number }[]): LatLng[] {
  const pts = shown.map((s) => ({ lat: s.latitude, lng: s.longitude }))
  if (key !== 'alla' && key !== 'region' && pts.length > 0) return pts
  return [...(polygon ?? []), ...pts]
}

/** Stationsnummer per kundrad: samma regel som rapporterna, en serie per rad */
export function numberPerOwner(stations: RegionMapStation[]): Map<string, number> {
  const byOwner = new Map<string, RegionMapStation[]>()
  for (const s of stations) {
    const list = byOwner.get(s.customer_id) ?? []
    list.push(s)
    byOwner.set(s.customer_id, list)
  }
  const out = new Map<string, number>()
  for (const list of byOwner.values()) for (const [id, n] of numberStations(list)) out.set(id, n)
  return out
}

/** Hovringstexten: "Betesstation nr 4 · Borgeby skola" */
export function stationTitle(typeName: string | null | undefined, number: number | null | undefined, ownerName: string): string {
  const typ = (typeName ?? '').trim() || 'Station'
  return [number != null ? `${typ} nr ${number}` : typ, ownerName].filter(Boolean).join(' · ')
}
