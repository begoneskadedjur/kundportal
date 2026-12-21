// src/components/admin/customers/record/kundkort2/useStationer.ts
// Kundkortets stationer, lästa EN gång per kund (BYGGPLAN 3.4 punkt 4).
// Tidigare läste fyra krokar samma tabeller var för sig: useStationInfo,
// useAddonData, useAddonBricks och regionkartan. Nu läser kortet
// equipment_placements, floor_plans och indoor_stations här, med
// sidindelning (PostgREST klipper vid 1 000), och de andra krokarna räknar
// sitt ur raderna med de rena funktionerna nedan. Samma regler som förut:
//   stationInfoFran    status skild från removed räknas, unitOf har alla
//   tillaggsbrickorFran status active (samma som useAddonBricks)
//   tillaggsstationerFran tillägg med status skild från removed (useAddonData)

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../../../lib/supabase'
import { fetchAllRows } from '../../../../../lib/fetchAllRows'
import type { AddonStationRow } from '../../../../../hooks/useAddonBricks'
import type { AddonStation } from './tillagg'
import type { StationInfo } from './useKundkortData'

/** En station i kundkortet, ute eller inne, med kundraden den står hos */
export interface StationRad {
  id: string
  kind: 'outdoor' | 'indoor'
  unitId: string
  status: string | null
  is_addon: boolean | null
  station_type_id: string | null
  /** Inomhusstationens typkod när typ-id saknas (indoor_stations.station_type) */
  station_type_code: string | null
  station_type_name: string | null
  addon_billing_model: string | null
  addon_contract_mode: string | null
  addon_contract_id: string | null
  contract_id: string | null
  addon_unit_price_annual: number | null
  addon_unit_cost: number | null
}

const GEMENSAMMA =
  'id, status, is_addon, station_type_id, addon_billing_model, addon_contract_mode, addon_contract_id, addon_unit_price_annual, addon_unit_cost, station_type_data:station_types!station_type_id(name)'

type TypNamn = { name: string | null } | { name: string | null }[] | null
type UteDb = Omit<StationRad, 'kind' | 'unitId' | 'station_type_code' | 'station_type_name'> & { customer_id: string; station_type_data: TypNamn }
type InneDb = Omit<StationRad, 'kind' | 'unitId' | 'station_type_code' | 'station_type_name' | 'contract_id'> & {
  floor_plan_id: string
  station_type: string | null
  station_type_data: TypNamn
}

const typNamn = (t: TypNamn): string | null => (Array.isArray(t) ? t[0]?.name ?? null : t?.name ?? null)

/** Läser alla stationer för kundraderna: tre tabeller, var och en en gång (med sidindelning). */
export async function lasStationer(familyIds: string[]): Promise<StationRad[]> {
  if (familyIds.length === 0) return []
  const [ute, planer] = await Promise.all([
    fetchAllRows<UteDb>((from, to) =>
      supabase
        .from('equipment_placements')
        .select(`${GEMENSAMMA}, customer_id, contract_id`)
        .in('customer_id', familyIds)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: UteDb[] | null; error: unknown }>
    ),
    fetchAllRows<{ id: string; customer_id: string }>((from, to) =>
      supabase.from('floor_plans').select('id, customer_id').in('customer_id', familyIds).order('id').range(from, to)
    ),
  ])
  const planAgare = new Map(planer.map((p) => [p.id, p.customer_id]))
  const planIds = [...planAgare.keys()]
  const inne = planIds.length
    ? await fetchAllRows<InneDb>((from, to) =>
        supabase
          .from('indoor_stations')
          .select(`${GEMENSAMMA}, floor_plan_id, station_type`)
          .in('floor_plan_id', planIds)
          .order('id')
          .range(from, to) as unknown as PromiseLike<{ data: InneDb[] | null; error: unknown }>
      )
    : []
  const ut: StationRad[] = []
  for (const r of ute) {
    const { customer_id, station_type_data, ...rest } = r
    ut.push({ ...rest, kind: 'outdoor', unitId: customer_id, station_type_code: null, station_type_name: typNamn(station_type_data) })
  }
  for (const r of inne) {
    const agare = planAgare.get(r.floor_plan_id)
    if (!agare) continue
    const { floor_plan_id: _plan, station_type, station_type_data, ...rest } = r
    void _plan
    ut.push({
      ...rest,
      kind: 'indoor',
      unitId: agare,
      contract_id: null,
      station_type_code: station_type,
      station_type_name: typNamn(station_type_data),
    })
  }
  return ut
}

/** Antal stationer per kundrad, tillägg, station till kundrad och per typ (useStationInfo). */
export function stationInfoFran(rader: StationRad[]): StationInfo {
  const total = new Map<string, number>()
  const addon = new Map<string, number>()
  const unitOf = new Map<string, string>()
  const byType = new Map<string, Map<string, number>>()
  for (const s of rader) {
    unitOf.set(s.id, s.unitId)
    if (s.status === 'removed') continue
    total.set(s.unitId, (total.get(s.unitId) ?? 0) + 1)
    if (s.is_addon) addon.set(s.unitId, (addon.get(s.unitId) ?? 0) + 1)
    const typ = s.kind === 'outdoor' ? s.station_type_id ?? '' : s.station_type_id ?? (s.station_type_code ? `kod:${s.station_type_code}` : '')
    const m = byType.get(s.unitId) ?? new Map<string, number>()
    m.set(typ, (m.get(typ) ?? 0) + 1)
    byType.set(s.unitId, m)
  }
  return { total, addon, unitOf, byType }
}

/** Raderna som buildAddonBricks tar: bara aktiva stationer, ute och inne var för sig. */
export function tillaggsbrickorFran(rader: StationRad[]): { outdoor: AddonStationRow[]; indoor: AddonStationRow[] } {
  const outdoor: AddonStationRow[] = []
  const indoor: AddonStationRow[] = []
  for (const s of rader) {
    if (s.status !== 'active') continue
    const row: AddonStationRow = {
      id: s.id,
      customer_id: s.unitId,
      is_addon: s.is_addon,
      station_type_id: s.station_type_id,
      addon_billing_model: s.addon_billing_model,
      addon_contract_mode: s.addon_contract_mode,
      addon_contract_id: s.addon_contract_id,
      station_type: s.station_type_name != null ? { name: s.station_type_name } : null,
    }
    ;(s.kind === 'outdoor' ? outdoor : indoor).push(row)
  }
  return { outdoor, indoor }
}

/** Tilläggsstationerna som inte är borttagna, för Tillägg och utfall (useAddonData). */
export function tillaggsstationerFran(rader: StationRad[]): AddonStation[] {
  return rader
    .filter((s) => s.is_addon === true && s.status !== 'removed')
    .map((s) => ({
      id: s.id,
      kind: s.kind,
      unitId: s.unitId,
      contractId: s.addon_contract_id ?? s.contract_id ?? null,
      typeId: s.station_type_id,
      billingModel: s.addon_billing_model,
      mode: s.addon_contract_mode,
      priceAnnual: s.addon_unit_price_annual == null ? null : Number(s.addon_unit_price_annual),
      cost: s.addon_unit_cost == null ? null : Number(s.addon_unit_cost),
    }))
}

/** Aktiva (ej borttagna) inomhusstationer per kundrad, för regionkartan. */
export function inomhusPerAgare(rader: StationRad[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const s of rader) {
    if (s.kind !== 'indoor' || s.status === 'removed') continue
    m.set(s.unitId, (m.get(s.unitId) ?? 0) + 1)
  }
  return m
}

export interface StationerResultat {
  /** null medan första läsningen pågår */
  rader: StationRad[] | null
  /** Felet från senaste läsningen, annars null */
  fel: string | null
  /** Antal avslutade läsningar (även misslyckade), för att vänta in en omläsning */
  laddningar: number
  /** Läs om (Försök igen) */
  lasOm: () => void
}

/**
 * Stationerna för kundraderna, en läsning. reloadKey byter identitet när
 * något skrivits (beslut om tillägg, ändringar i kortet). familyIds jämförs
 * som text, så en ny array med samma id:n läser inte om.
 */
export function useStationer(familyIds: string[], reloadKey: unknown, enabled = true): StationerResultat {
  const [rader, setRader] = useState<StationRad[] | null>(null)
  const [fel, setFel] = useState<string | null>(null)
  const [laddningar, setLaddningar] = useState(0)
  const [forsok, setForsok] = useState(0)
  const idsKey = familyIds.join(',')
  useEffect(() => {
    const ids = idsKey ? idsKey.split(',') : []
    if (!enabled) return
    if (ids.length === 0) {
      setRader([])
      return
    }
    let cancelled = false
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0
    lasStationer(ids)
      .then((r) => {
        if (cancelled) return
        setRader(r)
        setFel(null)
        if (import.meta.env?.DEV) console.debug(`[kundkort] stationer ${r.length} st på ${Math.round(performance.now() - t0)} ms`)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.error('[kundkort] kunde inte läsa stationerna:', err)
        setFel(err instanceof Error ? err.message : (err as { message?: string })?.message ?? 'Okänt fel')
      })
      .finally(() => {
        if (!cancelled) setLaddningar((n) => n + 1)
      })
    return () => {
      cancelled = true
    }
  }, [idsKey, reloadKey, enabled, forsok])
  const lasOm = useCallback(() => setForsok((n) => n + 1), [])
  return { rader, fel, laddningar, lasOm }
}
