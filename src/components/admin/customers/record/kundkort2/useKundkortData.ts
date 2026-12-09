// src/components/admin/customers/record/kundkort2/useKundkortData.ts
// Det kundkortets träd och avtalsöversikt behöver utöver useCustomerRecord:
// avtalens delar, antal stationer per enhet (och vilken enhet en station hör
// till, för fakturornas urval) och avtalens rader (§ 4 Ingår i premien och
// tilläggen). Allt hämtas en gång per kund och avtalsuppsättning.

import { useEffect, useState } from 'react'
import { supabase } from '../../../../../lib/supabase'
import { ContractPartsService } from '../../../../../services/contractPartsService'
import type { ContractPart } from '../../../../../types/contractParts'
import { moneyPerStation, type AddonStation, type StationMoney } from './tillagg'
import { CustomerNoteService } from '../../../../../services/customerNoteService'
import type { CustomerNote } from '../../../../../types/customerNotes'

export interface ContractLine {
  id: string
  case_id: string
  item_type: string | null
  service_name: string | null
  article_name: string | null
  billing_model: string | null
  quantity: number | null
  unit_price: number | null
  total_price: number | null
  site_customer_id: string | null
  station_type_id: string | null
  is_addon_station_line: boolean | null
  is_addon_labour_line: boolean | null
  is_premium_carrier: boolean | null
  premium_share: number | null
  service_id: string | null
  service_code: string | null
}

export interface StationInfo {
  /** Aktiva stationer per kundrad (avtal och tillägg) */
  total: Map<string, number>
  /** Aktiva tilläggsstationer per kundrad */
  addon: Map<string, number>
  /** Station → kundrad */
  unitOf: Map<string, string>
  /** Aktiva stationer per kundrad och stationstyp (station_types.id, "kod:<code>" för inomhus utan typ-id, tom sträng = utan typ) */
  byType: Map<string, Map<string, number>>
}

const PAGE = 1000

/** Hämtar alla rader sida för sida (PostgREST klipper vid 1 000). */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

/** Aktiva stationer per stationstyp: nyckeln är station_types.id eller "kod:<code>" (useStationInfo) */
export type OnSiteByType = Map<string, number>

/** Summerar enheternas stationer per typ */
export function sumOnSite(byType: Map<string, Map<string, number>> | null, unitIds: string[]): OnSiteByType | null {
  if (!byType) return null
  const out: OnSiteByType = new Map()
  for (const u of unitIds) for (const [k, n] of byType.get(u) ?? []) out.set(k, (out.get(k) ?? 0) + n)
  return out
}

export function useContractPartsFor(contractIds: string[], reloadKey: number) {
  const [parts, setParts] = useState<Map<string, ContractPart[]>>(new Map())
  const key = [...contractIds].sort().join(',')
  useEffect(() => {
    let cancelled = false
    const ids = key ? key.split(',') : []
    if (ids.length === 0) {
      setParts(new Map())
      return
    }
    Promise.all(ids.map(async (id) => [id, await ContractPartsService.list(id).catch(() => [] as ContractPart[])] as const)).then(
      (entries) => {
        if (!cancelled) setParts(new Map(entries))
      }
    )
    return () => {
      cancelled = true
    }
  }, [key, reloadKey])
  return parts
}

export function useStationInfo(familyIds: string[]): StationInfo | null {
  const [info, setInfo] = useState<StationInfo | null>(null)
  const key = [...familyIds].sort().join(',')
  useEffect(() => {
    let cancelled = false
    const ids = key ? key.split(',') : []
    if (ids.length === 0) return
    ;(async () => {
      try {
        const [outdoor, plans] = await Promise.all([
          fetchAll<{ id: string; customer_id: string; is_addon: boolean | null; status: string | null; station_type_id: string | null }>((from, to) =>
            supabase.from('equipment_placements').select('id, customer_id, is_addon, status, station_type_id').in('customer_id', ids).order('id').range(from, to)
          ),
          fetchAll<{ id: string; customer_id: string }>((from, to) =>
            supabase.from('floor_plans').select('id, customer_id').in('customer_id', ids).order('id').range(from, to)
          ),
        ])
        const planOwner = new Map(plans.map((p) => [p.id, p.customer_id]))
        const planIds = [...planOwner.keys()]
        const indoor = planIds.length
          ? await fetchAll<{ id: string; floor_plan_id: string; is_addon: boolean | null; status: string | null; station_type_id: string | null; station_type: string | null }>((from, to) =>
              supabase.from('indoor_stations').select('id, floor_plan_id, is_addon, status, station_type_id, station_type').in('floor_plan_id', planIds).order('id').range(from, to)
            )
          : []
        const total = new Map<string, number>()
        const addon = new Map<string, number>()
        const unitOf = new Map<string, string>()
        const byType = new Map<string, Map<string, number>>()
        const add = (unit: string, isAddon: boolean, typeId: string | null) => {
          total.set(unit, (total.get(unit) ?? 0) + 1)
          if (isAddon) addon.set(unit, (addon.get(unit) ?? 0) + 1)
          const m = byType.get(unit) ?? new Map<string, number>()
          m.set(typeId ?? '', (m.get(typeId ?? '') ?? 0) + 1)
          byType.set(unit, m)
        }
        for (const s of outdoor) {
          unitOf.set(s.id, s.customer_id)
          if (s.status !== 'removed') add(s.customer_id, !!s.is_addon, s.station_type_id)
        }
        for (const s of indoor) {
          const unit = planOwner.get(s.floor_plan_id)
          if (!unit) continue
          unitOf.set(s.id, unit)
          if (s.status !== 'removed') add(unit, !!s.is_addon, s.station_type_id ?? (s.station_type ? `kod:${s.station_type}` : null))
        }
        if (!cancelled) setInfo({ total, addon, unitOf, byType })
      } catch (err) {
        console.warn('[kundkort] kunde inte räkna stationer:', err)
        if (!cancelled) setInfo({ total: new Map(), addon: new Map(), unitOf: new Map(), byType: new Map() })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [key])
  return info
}

export function useContractLines(contractIds: string[], reloadKey: number) {
  const [lines, setLines] = useState<Map<string, ContractLine[]> | null>(null)
  const key = [...contractIds].sort().join(',')
  useEffect(() => {
    let cancelled = false
    const ids = key ? key.split(',') : []
    if (ids.length === 0) {
      setLines(new Map())
      return
    }
    fetchAll<ContractLine>((from, to) =>
      supabase
        .from('case_billing_items')
        .select(
          'id, case_id, item_type, service_name, article_name, billing_model, quantity, unit_price, total_price, site_customer_id, station_type_id, is_addon_station_line, is_addon_labour_line, is_premium_carrier, premium_share, service_id, service_code'
        )
        .eq('case_type', 'contract')
        .in('case_id', ids)
        .neq('status', 'cancelled')
        .order('created_at')
        .range(from, to)
    )
      .then((rows) => {
        if (cancelled) return
        const map = new Map<string, ContractLine[]>()
        for (const r of rows) {
          const list = map.get(r.case_id) ?? []
          list.push(r)
          map.set(r.case_id, list)
        }
        setLines(map)
      })
      .catch((err) => {
        console.warn('[kundkort] kunde inte läsa avtalsraderna:', err)
        if (!cancelled) setLines(new Map())
      })
    return () => {
      cancelled = true
    }
  }, [key, reloadKey])
  return lines
}

// ---------------------------------------------------------------------------
// Tillägg och utfall (etapp 3b): tilläggsstationerna med pris, inköp och
// beslut, täckningen per station och fakturaraderna som bär stationerna.

export interface AddonData {
  stations: AddonStation[]
  coverage: Map<string, string[]>
  money: Map<string, StationMoney>
  typeNames: Map<string, string>
}

type AddonRowDb = {
  id: string
  contract_id?: string | null
  addon_contract_id: string | null
  station_type_id: string | null
  addon_billing_model: string | null
  addon_contract_mode: string | null
  addon_unit_price_annual: number | null
  addon_unit_cost: number | null
}

const ADDON_COLS = 'id, addon_contract_id, station_type_id, addon_billing_model, addon_contract_mode, addon_unit_price_annual, addon_unit_cost'

export function useAddonData(familyIds: string[], contractIds: string[], enabled: boolean, reloadKey: number): AddonData | null {
  const [data, setData] = useState<AddonData | null>(null)
  const famKey = [...familyIds].sort().join(',')
  const conKey = [...contractIds].sort().join(',')
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const ids = famKey ? famKey.split(',') : []
    const cids = conKey ? conKey.split(',') : []
    if (ids.length === 0) {
      setData({ stations: [], coverage: new Map(), money: new Map(), typeNames: new Map() })
      return
    }
    ;(async () => {
      try {
        const [outdoor, plans, types, coverage, items] = await Promise.all([
          fetchAll<AddonRowDb & { customer_id: string }>((from, to) =>
            supabase
              .from('equipment_placements')
              .select(`${ADDON_COLS}, customer_id, contract_id`)
              .eq('is_addon', true)
              .neq('status', 'removed')
              .in('customer_id', ids)
              .order('id')
              .range(from, to)
          ),
          fetchAll<{ id: string; customer_id: string }>((from, to) =>
            supabase.from('floor_plans').select('id, customer_id').in('customer_id', ids).order('id').range(from, to)
          ),
          fetchAll<{ id: string; name: string }>((from, to) => supabase.from('station_types').select('id, name').order('id').range(from, to)),
          fetchAll<{ station_id: string; source: string }>((from, to) =>
            supabase.from('addon_station_coverage').select('station_id, source').in('unit_customer_id', ids).is('released_at', null).order('id').range(from, to)
          ),
          cids.length
            ? fetchAll<{ station_ids: string[] | null; total_price: number | null; invoice: { status: string | null } | null }>((from, to) =>
                supabase
                  .from('invoice_items')
                  .select('station_ids, total_price, invoice:invoices(status)')
                  .in('contract_id', cids)
                  .not('station_ids', 'is', null)
                  .order('id')
                  .range(from, to)
              )
            : Promise.resolve([]),
        ])
        const planOwner = new Map(plans.map((p) => [p.id, p.customer_id]))
        const planIds = [...planOwner.keys()]
        const indoor = planIds.length
          ? await fetchAll<AddonRowDb & { floor_plan_id: string }>((from, to) =>
              supabase
                .from('indoor_stations')
                .select(`${ADDON_COLS}, floor_plan_id`)
                .eq('is_addon', true)
                .neq('status', 'removed')
                .in('floor_plan_id', planIds)
                .order('id')
                .range(from, to)
            )
          : []
        const toStation = (r: AddonRowDb, unitId: string, kind: 'outdoor' | 'indoor'): AddonStation => ({
          id: r.id,
          kind,
          unitId,
          contractId: r.addon_contract_id ?? r.contract_id ?? null,
          typeId: r.station_type_id,
          billingModel: r.addon_billing_model,
          mode: r.addon_contract_mode,
          priceAnnual: r.addon_unit_price_annual == null ? null : Number(r.addon_unit_price_annual),
          cost: r.addon_unit_cost == null ? null : Number(r.addon_unit_cost),
        })
        const stations: AddonStation[] = [
          ...outdoor.map((r) => toStation(r, r.customer_id, 'outdoor')),
          ...indoor.flatMap((r) => {
            const unit = planOwner.get(r.floor_plan_id)
            return unit ? [toStation(r, unit, 'indoor')] : []
          }),
        ]
        const cov = new Map<string, string[]>()
        for (const c of coverage) cov.set(c.station_id, [...(cov.get(c.station_id) ?? []), c.source])
        const money = moneyPerStation(items.map((it) => ({ station_ids: it.station_ids, total_price: it.total_price, status: it.invoice?.status ?? null })))
        if (!cancelled) setData({ stations, coverage: cov, money, typeNames: new Map(types.map((t) => [t.id, t.name])) })
      } catch (err) {
        console.warn('[kundkort] kunde inte läsa tilläggen:', err)
        if (!cancelled) setData({ stations: [], coverage: new Map(), money: new Map(), typeNames: new Map() })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [famKey, conKey, enabled, reloadKey])
  return data
}

/**
 * Anteckningarna för kunden och enheterna (customer_notes). enabled = admin
 * eller koordinator; för andra blir listan tom (RLS släpper inte in dem).
 * null innan de är hämtade.
 */
export function useCustomerNotes(familyIds: string[], enabled: boolean, reloadKey: number): CustomerNote[] | null {
  const [notes, setNotes] = useState<CustomerNote[] | null>(null)
  const key = [...familyIds].sort().join(',')
  useEffect(() => {
    let cancelled = false
    const ids = key ? key.split(',') : []
    if (!enabled || ids.length === 0) {
      setNotes([])
      return
    }
    CustomerNoteService.listFor(ids)
      .then((rows) => {
        if (!cancelled) setNotes(rows)
      })
      .catch(() => {
        if (!cancelled) setNotes([])
      })
    return () => {
      cancelled = true
    }
  }, [key, enabled, reloadKey])
  return notes
}
