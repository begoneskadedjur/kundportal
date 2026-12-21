// src/components/admin/customers/record/kundkort2/useRegionMap.ts
// Läsningar för regionerna i kundkortet: regionernas färg och gräns
// (customer_regions) och stationerna i en vald region (regionraden och de
// vanliga enheterna i regionen) till kortet "Karta". Bara läsning.

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../../../lib/supabase'
import { fetchAllRows } from '../../../../../lib/fetchAllRows'
import type { EquipmentPlacementWithRelations } from '../../../../../types/database'
import { parseRegionPolygon, type LatLng } from './regionMap'

export interface RegionShape {
  color: string | null
  polygon: LatLng[] | null
}

/** Färg och gräns per region. null medan de hämtas, tom utan regioner. */
export function useRegionShapes(regionIds: string[]): Map<string, RegionShape> | null {
  const [shapes, setShapes] = useState<Map<string, RegionShape> | null>(null)
  const key = [...regionIds].sort().join(',')
  useEffect(() => {
    let cancelled = false
    const ids = key ? key.split(',') : []
    if (ids.length === 0) {
      setShapes(new Map())
      return
    }
    setShapes(null)
    ;(async () => {
      const out = new Map<string, RegionShape>()
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await supabase
          .from('customer_regions')
          .select('customer_id, color, geojson_polygon')
          .in('customer_id', ids.slice(i, i + 100))
        if (error) {
          console.error('Kunde inte hämta regionernas gränser:', error)
          continue
        }
        for (const r of (data ?? []) as { customer_id: string; color: string | null; geojson_polygon: unknown }[]) {
          out.set(r.customer_id, { color: r.color, polygon: parseRegionPolygon(r.geojson_polygon) })
        }
      }
      if (!cancelled) setShapes(out)
    })()
    return () => {
      cancelled = true
    }
  }, [key])
  return shapes
}

export interface RegionMapData {
  /** Aktiva utomhusstationer (även utan läge; filtreras i regionMap) */
  stations: EquipmentPlacementWithRelations[]
  /** Aktiva inomhusstationer per kundrad */
  indoorByOwner: Map<string, number>
}

/**
 * Stationerna hos regionraden och enheterna i regionen. null medan de hämtas.
 * Utomhusstationerna läses här med alla fält kartan behöver. Inomhusantalen
 * tas från kundkortets stationsläsning när den skickas in (indoorByOwner:
 * en Map, eller null medan den läses). Utan den läses de här som förut.
 */
export function useRegionStations(
  ownerIds: string[],
  indoorByOwner?: Map<string, number> | null
): { data: RegionMapData | null; error: string | null } {
  const [outdoor, setOutdoor] = useState<EquipmentPlacementWithRelations[] | null>(null)
  const [ownIndoor, setOwnIndoor] = useState<Map<string, number> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = [...ownerIds].sort().join(',')
  const supplied = indoorByOwner !== undefined

  useEffect(() => {
    let cancelled = false
    const ids = key ? key.split(',') : []
    setOutdoor(null)
    setError(null)
    if (ids.length === 0) return
    fetchAllRows<EquipmentPlacementWithRelations>((from, to) =>
      supabase
        .from('equipment_placements')
        .select(
          `*,
          technician:technicians!placed_by_technician_id(id, name),
          article:articles!article_id(icon),
          station_type_data:station_types!station_type_id(
            id, code, name, color, icon, prefix,
            measurement_unit, measurement_label,
            threshold_warning, threshold_critical, threshold_direction, threshold_source
          )`
        )
        .in('customer_id', ids)
        .neq('status', 'removed')
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: EquipmentPlacementWithRelations[] | null; error: unknown }>
    )
      .then((rows) => {
        if (!cancelled) setOutdoor(rows)
      })
      .catch((err) => {
        console.error('Kunde inte hämta regionens stationer:', err)
        if (!cancelled) setError('Kunde inte hämta stationerna.')
      })
    return () => {
      cancelled = true
    }
  }, [key])

  useEffect(() => {
    if (supplied) return
    let cancelled = false
    const ids = key ? key.split(',') : []
    setOwnIndoor(null)
    if (ids.length === 0) return
    ;(async () => {
      try {
        const plans = await fetchAllRows<{ id: string; customer_id: string }>((from, to) =>
          supabase.from('floor_plans').select('id, customer_id').in('customer_id', ids).order('id').range(from, to)
        )
        const planOwner = new Map(plans.map((p) => [p.id, p.customer_id]))
        const planIds = [...planOwner.keys()]
        const indoor = planIds.length
          ? await fetchAllRows<{ id: string; floor_plan_id: string; status: string | null }>((from, to) =>
              supabase.from('indoor_stations').select('id, floor_plan_id, status').in('floor_plan_id', planIds).order('id').range(from, to)
            )
          : []
        const m = new Map<string, number>()
        for (const s of indoor) {
          const owner = planOwner.get(s.floor_plan_id)
          if (!owner || s.status === 'removed') continue
          m.set(owner, (m.get(owner) ?? 0) + 1)
        }
        if (!cancelled) setOwnIndoor(m)
      } catch (err) {
        console.error('Kunde inte hämta regionens stationer:', err)
        if (!cancelled) setError('Kunde inte hämta stationerna.')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [key, supplied])

  const indoor = supplied ? indoorByOwner : ownIndoor
  const data = useMemo(() => {
    if (!outdoor || !indoor) return null
    const ids = new Set(key ? key.split(',') : [])
    const scoped = new Map<string, number>()
    for (const [owner, n] of indoor) if (ids.has(owner)) scoped.set(owner, n)
    return { stations: outdoor, indoorByOwner: scoped }
  }, [outdoor, indoor, key])
  return { data, error }
}
