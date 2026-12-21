// src/components/admin/customers/record/kundkort2/RegionMapCard.tsx
// Kortet "Karta" under regionens kort i Översikt (regionskunder): regionens
// gräns i regionens färg, utomhusstationerna på regionraden och hos de
// vanliga enheterna i regionen med de riktiga stationsikonerna, och ett
// filter (Alla, Regionen, en rad per enhet). Klick på en station öppnar
// samma stationsdetalj som Utrustning-fliken. Inga redigeringar.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useGoogleMaps } from '../../../../../hooks/useGoogleMaps'
import { StationTypeService } from '../../../../../services/stationTypeService'
import type { StationType } from '../../../../../types/stationTypes'
import type { EquipmentPlacementWithRelations } from '../../../../../types/database'
import { buildStationMarkerIcon } from '../../../../shared/equipment/stationMarkerIcon'
import { stationIconPaths } from '../../../../shared/stationIcons'
import { EquipmentDetailSheet } from '../../../../shared/equipment/EquipmentDetailSheet'
import { Icon } from '../../../../icons/Icon'
import { KORT } from './styles'
import {
  buildFilterRows,
  filterStations,
  focusPoints,
  numberPerOwner,
  stationTitle,
  type RegionFilterKey,
  type RegionMapUnit,
} from './regionMap'
import { useRegionStations, type RegionShape } from './useRegionMap'

const FALLBACK_COLOR = '#20c58f'
const MAP_HEIGHT = 420

export function RegionMapCard({
  regionId,
  regionName,
  shape,
  units,
}: {
  regionId: string
  regionName: string
  /** Regionens färg och gräns; undefined medan den hämtas, null när raden saknas */
  shape: RegionShape | null | undefined
  /** De vanliga enheterna i regionen */
  units: RegionMapUnit[]
}) {
  const ownerIds = useMemo(() => [regionId, ...units.map((u) => u.id)], [regionId, units])
  const { data, error } = useRegionStations(ownerIds)
  const [filter, setFilter] = useState<RegionFilterKey>('alla')
  const [selected, setSelected] = useState<EquipmentPlacementWithRelations | null>(null)
  const [types, setTypes] = useState<StationType[]>([])

  // Byter regionen: börja om på Alla
  useEffect(() => setFilter('alla'), [regionId])

  useEffect(() => {
    StationTypeService.getActiveStationTypes()
      .then(setTypes)
      .catch((err) => console.error('Kunde inte hämta stationstyper:', err))
  }, [])

  const typeByCode = useMemo(() => {
    const m = new Map<string, StationType>()
    for (const t of types) m.set(t.code, t)
    return m
  }, [types])

  const ownerName = useMemo(() => {
    const m = new Map(units.map((u) => [u.id, u.name]))
    m.set(regionId, regionName)
    return m
  }, [units, regionId, regionName])

  const rows = useMemo(() => (data ? buildFilterRows(regionId, units, data.stations, data.indoorByOwner) : null), [data, regionId, units])
  const shown = useMemo(() => (data ? filterStations(data.stations, filter, regionId) : []), [data, filter, regionId])
  const numbers = useMemo(() => (data ? numberPerOwner(data.stations) : new Map<string, number>()), [data])
  const polygon = shape?.polygon ?? null
  const color = shape?.color || FALLBACK_COLOR

  // ---- Kartan ----
  const { isLoaded, error: mapError } = useGoogleMaps({ libraries: ['marker', 'drawing', 'places'] })
  const mapDivRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<google.maps.Map | null>(null)
  const polygonRef = useRef<google.maps.Polygon | null>(null)
  const markersRef = useRef<google.maps.Marker[]>([])

  useEffect(() => {
    if (!isLoaded || !mapDivRef.current || mapRef.current) return
    mapRef.current = new google.maps.Map(mapDivRef.current, {
      center: { lat: 59.33, lng: 18.07 },
      zoom: 5,
      mapTypeId: google.maps.MapTypeId.ROADMAP,
      mapTypeControl: true,
      mapTypeControlOptions: {
        position: google.maps.ControlPosition.TOP_RIGHT,
        style: google.maps.MapTypeControlStyle.DROPDOWN_MENU,
        mapTypeIds: [google.maps.MapTypeId.ROADMAP, google.maps.MapTypeId.SATELLITE, google.maps.MapTypeId.HYBRID],
      },
      zoomControl: true,
      streetViewControl: false,
      fullscreenControl: false,
      gestureHandling: 'cooperative',
      clickableIcons: false,
    })
  }, [isLoaded])

  // Gränsen, utan redigering
  useEffect(() => {
    const map = mapRef.current
    if (!isLoaded || !map) return
    polygonRef.current?.setMap(null)
    polygonRef.current = null
    if (!polygon) return
    polygonRef.current = new google.maps.Polygon({
      paths: polygon,
      strokeColor: color,
      strokeWeight: 2,
      strokeOpacity: 0.9,
      fillColor: color,
      fillOpacity: 0.14,
      clickable: false,
      editable: false,
      draggable: false,
      zIndex: 1,
      map,
    })
  }, [isLoaded, polygon, color])

  // Stationerna i valt filter
  useEffect(() => {
    const map = mapRef.current
    if (!isLoaded || !map) return
    markersRef.current.forEach((m) => m.setMap(null))
    markersRef.current = shown.map((item) => {
      const legacy = typeByCode.get(item.equipment_type) ?? typeByCode.get((item.equipment_type || '').toLowerCase())
      const fill = item.station_type_data?.color || legacy?.color || '#6b7280'
      const typeIcon = item.station_type_data?.icon || legacy?.icon
      const iconPaths = stationIconPaths(item.article?.icon) || stationIconPaths(item.product_icon) || stationIconPaths(typeIcon)
      const typeName = item.station_type_data?.name || legacy?.name || item.equipment_type
      const marker = new google.maps.Marker({
        position: { lat: item.latitude, lng: item.longitude },
        map,
        title: stationTitle(typeName, numbers.get(item.id), ownerName.get(item.customer_id) ?? ''),
        icon: buildStationMarkerIcon({
          radius: 14,
          fill,
          fillOpacity: 1,
          stroke: '#ffffff',
          strokeWeight: 2,
          addon: item.is_addon === true,
          iconPaths,
        }),
        zIndex: 100,
        clickable: true,
        cursor: 'pointer',
      })
      marker.addListener('click', () => setSelected(item))
      return marker
    })
  }, [isLoaded, shown, typeByCode, numbers, ownerName])

  // Zooma till filtret: gränsen och stationerna, eller enhetens stationer
  useEffect(() => {
    const map = mapRef.current
    if (!isLoaded || !map || !data) return
    const pts = focusPoints(filter, polygon, shown)
    if (pts.length === 1) {
      map.setCenter(pts[0])
      map.setZoom(18)
    } else if (pts.length > 1) {
      const bounds = new google.maps.LatLngBounds()
      pts.forEach((p) => bounds.extend(p))
      map.fitBounds(bounds, 40)
    }
  }, [isLoaded, data, filter, polygon, shown])

  useEffect(
    () => () => {
      markersRef.current.forEach((m) => m.setMap(null))
      polygonRef.current?.setMap(null)
    },
    []
  )

  return (
    <section aria-label="Karta" className={`${KORT} px-5 py-5 sm:px-7 sm:py-6 flex flex-col gap-4`}>
      <div className="flex flex-col gap-1">
        <span className="text-xs uppercase tracking-wider font-semibold text-[#20c58f]">Karta</span>
        <h2 className="text-lg font-semibold text-slate-50">Stationer i {regionName}</h2>
        {shape === null || (shape && !polygon) ? (
          <p className="text-sm text-amber-300">Regionen har ingen ritad gräns, rita den under Hantera regioner.</p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-4 items-start">
        {/* Filter: ovanför kartan på mobil, bredvid från lg */}
        <nav aria-label="Visa stationer för" className="flex flex-col gap-0.5 max-h-[220px] lg:max-h-[420px] overflow-y-auto -mx-1 px-1">
          {error && <p className="text-sm text-red-300 py-2">{error}</p>}
          {!rows && !error && (
            <p role="status" className="flex items-center gap-2 text-sm text-slate-400 py-2">
              <Icon name="allman.laddar" size={16} className="animate-spin text-[#20c58f]" />
              Hämtar stationerna
            </p>
          )}
          {rows?.map((r) => {
            const current = r.key === filter
            const dot = r.key === 'alla' || r.key === 'region' ? color : null
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => setFilter(r.key)}
                aria-pressed={current}
                className={`flex items-center gap-2.5 min-h-[44px] px-2.5 py-1.5 rounded-xl text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                  current ? 'bg-slate-800 text-slate-50' : 'text-slate-300 hover:bg-slate-800/50'
                } ${r.key.startsWith('enhet:') ? 'pl-5' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${dot ? '' : current ? 'bg-[#20c58f]' : 'bg-slate-600'}`}
                  style={dot ? { backgroundColor: dot } : undefined}
                />
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className={`text-sm break-words ${current ? 'font-semibold' : ''}`}>{r.label}</span>
                  <span className="text-xs text-slate-400">{r.meta}</span>
                </span>
              </button>
            )
          })}
        </nav>

        <div className="relative rounded-xl overflow-hidden border border-slate-700" style={{ height: MAP_HEIGHT }}>
          {mapError ? (
            <div className="h-full grid place-items-center text-sm text-slate-400 px-4 text-center">Kartan kunde inte laddas.</div>
          ) : (
            <div ref={mapDivRef} className="w-full h-full" />
          )}
          {data && shown.length === 0 && (
            <p className="absolute left-3 bottom-3 px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-700 text-xs text-slate-300">
              Inga utomhusstationer med läge här.
            </p>
          )}
        </div>
      </div>

      <EquipmentDetailSheet equipment={selected} isOpen={!!selected} onClose={() => setSelected(null)} readOnly />
    </section>
  )
}
