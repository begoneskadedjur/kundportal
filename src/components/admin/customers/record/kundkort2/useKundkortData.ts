// src/components/admin/customers/record/kundkort2/useKundkortData.ts
// Det kundkortets träd och avtalsöversikt behöver utöver useCustomerRecord:
// avtalens delar, antal stationer per enhet (och vilken enhet en station hör
// till, för fakturornas urval) och avtalens rader (§ 4 Ingår i premien och
// tilläggen). Allt hämtas en gång per kund och avtalsuppsättning.

import { useEffect, useState } from 'react'
import { supabase } from '../../../../../lib/supabase'
import { ContractPartsService } from '../../../../../services/contractPartsService'
import type { ContractPart } from '../../../../../types/contractParts'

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
}

export interface StationInfo {
  /** Aktiva stationer per kundrad (avtal och tillägg) */
  total: Map<string, number>
  /** Aktiva tilläggsstationer per kundrad */
  addon: Map<string, number>
  /** Station → kundrad */
  unitOf: Map<string, string>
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
          fetchAll<{ id: string; customer_id: string; is_addon: boolean | null; status: string | null }>((from, to) =>
            supabase.from('equipment_placements').select('id, customer_id, is_addon, status').in('customer_id', ids).order('id').range(from, to)
          ),
          fetchAll<{ id: string; customer_id: string }>((from, to) =>
            supabase.from('floor_plans').select('id, customer_id').in('customer_id', ids).order('id').range(from, to)
          ),
        ])
        const planOwner = new Map(plans.map((p) => [p.id, p.customer_id]))
        const planIds = [...planOwner.keys()]
        const indoor = planIds.length
          ? await fetchAll<{ id: string; floor_plan_id: string; is_addon: boolean | null; status: string | null }>((from, to) =>
              supabase.from('indoor_stations').select('id, floor_plan_id, is_addon, status').in('floor_plan_id', planIds).order('id').range(from, to)
            )
          : []
        const total = new Map<string, number>()
        const addon = new Map<string, number>()
        const unitOf = new Map<string, string>()
        const add = (unit: string, isAddon: boolean) => {
          total.set(unit, (total.get(unit) ?? 0) + 1)
          if (isAddon) addon.set(unit, (addon.get(unit) ?? 0) + 1)
        }
        for (const s of outdoor) {
          unitOf.set(s.id, s.customer_id)
          if (s.status !== 'removed') add(s.customer_id, !!s.is_addon)
        }
        for (const s of indoor) {
          const unit = planOwner.get(s.floor_plan_id)
          if (!unit) continue
          unitOf.set(s.id, unit)
          if (s.status !== 'removed') add(unit, !!s.is_addon)
        }
        if (!cancelled) setInfo({ total, addon, unitOf })
      } catch (err) {
        console.warn('[kundkort] kunde inte räkna stationer:', err)
        if (!cancelled) setInfo({ total: new Map(), addon: new Map(), unitOf: new Map() })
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
          'id, case_id, item_type, service_name, article_name, billing_model, quantity, unit_price, total_price, site_customer_id, station_type_id, is_addon_station_line, is_addon_labour_line, is_premium_carrier'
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
