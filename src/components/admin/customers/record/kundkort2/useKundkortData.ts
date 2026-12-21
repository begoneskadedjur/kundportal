// src/components/admin/customers/record/kundkort2/useKundkortData.ts
// Det kundkortets träd och avtalsöversikt behöver utöver useCustomerRecord:
// avtalens delar, antal stationer per enhet (och vilken enhet en station hör
// till, för fakturornas urval) och avtalens rader (§ 4 Ingår i premien och
// tilläggen). Allt hämtas en gång per kund och avtalsuppsättning. Stationerna
// läses i useStationer.ts och räknas här bara om (stationInfoFran där).

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../../../lib/supabase'
import { ContractPartsService } from '../../../../../services/contractPartsService'
import type { ContractPart } from '../../../../../types/contractParts'
import { moneyPerStation, type AddonStation, type StationMoney } from './tillagg'
import { tillaggsstationerFran, type StationRad } from './useStationer'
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

/**
 * Tillägg och utfall. Stationerna kommer från kundkortets enda
 * stationsläsning (useStationer); här läses bara täckningen, stationstyperna
 * och fakturaraderna som bär stationerna. null medan något saknas.
 */
export function useAddonData(
  familyIds: string[],
  contractIds: string[],
  enabled: boolean,
  reloadKey: number,
  stationRows: StationRad[] | null
): AddonData | null {
  const [extra, setExtra] = useState<Omit<AddonData, 'stations'> | null>(null)
  const famKey = [...familyIds].sort().join(',')
  const conKey = [...contractIds].sort().join(',')
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const ids = famKey ? famKey.split(',') : []
    const cids = conKey ? conKey.split(',') : []
    if (ids.length === 0) {
      setExtra({ coverage: new Map(), money: new Map(), typeNames: new Map() })
      return
    }
    ;(async () => {
      try {
        const [types, coverage, items] = await Promise.all([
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
        const cov = new Map<string, string[]>()
        for (const c of coverage) cov.set(c.station_id, [...(cov.get(c.station_id) ?? []), c.source])
        const money = moneyPerStation(items.map((it) => ({ station_ids: it.station_ids, total_price: it.total_price, status: it.invoice?.status ?? null })))
        if (!cancelled) setExtra({ coverage: cov, money, typeNames: new Map(types.map((t) => [t.id, t.name])) })
      } catch (err) {
        console.warn('[kundkort] kunde inte läsa tilläggen:', err)
        if (!cancelled) setExtra({ coverage: new Map(), money: new Map(), typeNames: new Map() })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [famKey, conKey, enabled, reloadKey])
  return useMemo(() => (extra && stationRows ? { ...extra, stations: tillaggsstationerFran(stationRows) } : null), [extra, stationRows])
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
