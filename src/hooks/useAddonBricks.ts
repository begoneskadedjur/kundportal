// src/hooks/useAddonBricks.ts
// Aktiva stationer per kundrad och "brickorna" att besluta: tilläggsstationer
// per år eller månad utan beslutat läge, grupperade per enhet, stationstyp och
// modell. Delas av gamla avtalskartan (§ 5 och brickflödet) och nya
// kundkortets "Besluta tillägg". Samma regel som arbetslistans addon_decide.

import { useMemo } from 'react'
import { tillaggsbrickorFran, useStationer, type StationerResultat } from '../components/admin/customers/record/kundkort2/useStationer'
import type { AddonBrick } from '../types/addonStations'

export interface StationCount {
  outdoor: number
  indoor: number
  addon: number
}

export interface AddonBricksResult {
  /** Aktiva stationer per kundrad (ute, inne, varav tillägg) */
  stationsByCustomer: Map<string, StationCount>
  /** Obeslutade brickor per kundrad */
  addonBricksByCustomer: Map<string, AddonBrick[]>
  /** Första läsningen är klar */
  loaded: boolean
  /** Antal avslutade läsningar (även misslyckade), för att vänta in en omläsning */
  loadCount: number
}

export interface AddonStationRow {
  id: string
  customer_id: string
  is_addon: boolean | null
  station_type_id: string | null
  addon_billing_model: string | null
  addon_contract_mode: string | null
  addon_contract_id: string | null
  station_type: { name: string } | { name: string }[] | null
}

/**
 * Räknar stationer och bygger brickorna ur raderna. Ren funktion.
 * Bricka: per år/månad utan beslut. Ett läge utan avtal (satt via SQL eller
 * äldre flöde) är också obeslutat: synken till § 6 räknar bara stationer med
 * avtal, så de fakturerades aldrig.
 */
export function buildAddonBricks(
  outdoor: AddonStationRow[],
  indoor: AddonStationRow[]
): { stationsByCustomer: Map<string, StationCount>; addonBricksByCustomer: Map<string, AddonBrick[]> } {
  const map = new Map<string, StationCount>()
  const bricks = new Map<string, AddonBrick>()
  const typeName = (st: AddonStationRow['station_type']): string => {
    const s = Array.isArray(st) ? st[0] : st
    return s?.name ?? 'Station'
  }
  const bump = (r: AddonStationRow, kind: 'outdoor' | 'indoor') => {
    const cur = map.get(r.customer_id) ?? { outdoor: 0, indoor: 0, addon: 0 }
    cur[kind] += 1
    if (r.is_addon) cur.addon += 1
    map.set(r.customer_id, cur)
    if (
      r.is_addon &&
      (r.addon_billing_model === 'per_year' || r.addon_billing_model === 'per_month') &&
      (!r.addon_contract_mode || !r.addon_contract_id)
    ) {
      const key = `${r.customer_id}|${r.station_type_id ?? ''}|${r.addon_billing_model}`
      const b = bricks.get(key) ?? {
        unitId: r.customer_id,
        stationTypeId: r.station_type_id,
        stationTypeName: typeName(r.station_type),
        model: r.addon_billing_model,
        count: 0,
        outdoorIds: [],
        indoorIds: [],
      }
      b.count += 1
      if (kind === 'outdoor') b.outdoorIds.push(r.id)
      else b.indoorIds.push(r.id)
      bricks.set(key, b)
    }
  }
  for (const r of outdoor) bump(r, 'outdoor')
  for (const r of indoor) bump(r, 'indoor')
  const byCustomer = new Map<string, AddonBrick[]>()
  for (const b of bricks.values()) byCustomer.set(b.unitId, [...(byCustomer.get(b.unitId) ?? []), b])
  return { stationsByCustomer: map, addonBricksByCustomer: byCustomer }
}

/**
 * Kundraderna ett avtal omfattar, för brickorna och stationsräkningen (samma
 * regel som tilläggsmotorn i SQL): avtalets ägare plus den aktiva
 * omfattningen (contract_sites utan active_to eller med active_to i dag eller
 * senare). Täcker alla på huvudkundens avtal = huvudkunden själv plus alla
 * enheter, så huvudkontorets egna stationer räknas med.
 */
export function addonUnitIdsForContract(
  contract: { id: string; customer_id: string | null; covers_all_sites?: boolean | null },
  rootId: string,
  unitIds: string[],
  contractSites: { contract_id: string; customer_id: string; active_to: string | null }[],
  today: string
): string[] {
  if (contract.covers_all_sites && (contract.customer_id ?? rootId) === rootId) return [...new Set([rootId, ...unitIds])]
  const ids = [
    contract.customer_id ?? '',
    ...contractSites
      .filter((cs) => cs.contract_id === contract.id && !(cs.active_to && cs.active_to < today))
      .map((cs) => cs.customer_id),
  ]
  return [...new Set(ids)].filter(Boolean)
}

/** Brickorna för ett avtal, i kundradernas ordning */
export function bricksForUnits(addonBricksByCustomer: Map<string, AddonBrick[]>, ids: string[]): AddonBrick[] {
  const out: AddonBrick[] = []
  for (const id of new Set(ids)) out.push(...(addonBricksByCustomer.get(id) ?? []))
  return out
}

/**
 * Brickorna och stationsantalen ur kundkortets stationsrader (useStationer).
 * Kundkortet läser stationerna en gång och räknar brickorna här ur samma rader.
 */
export function addonBricksFromStationer(stationer: StationerResultat): AddonBricksResult {
  const built = stationer.rader
    ? (() => {
        const { outdoor, indoor } = tillaggsbrickorFran(stationer.rader)
        return buildAddonBricks(outdoor, indoor)
      })()
    : { stationsByCustomer: new Map<string, StationCount>(), addonBricksByCustomer: new Map<string, AddonBrick[]>() }
  return { ...built, loaded: !!stationer.rader, loadCount: stationer.laddningar }
}

/**
 * Läser stationerna för familjen (huvudkontoret plus enheterna). reloadKey
 * byts efter ett beslut (ett tal eller ett memoiserat värde: allt som byter
 * identitet läser om). familyIds jämförs som text, så en ny array med samma
 * id:n läser inte om. Läsningen är kundkortets (useStationer, med
 * sidindelning), så över 1 000 stationer klipps inte längre.
 */
export function useAddonBricks(familyIds: string[], reloadKey: unknown, enabled = true): AddonBricksResult {
  const stationer = useStationer(familyIds, reloadKey, enabled)
  return useMemo(() => addonBricksFromStationer(stationer), [stationer.rader, stationer.laddningar]) // eslint-disable-line react-hooks/exhaustive-deps
}
