// src/components/admin/customers/record/kundkort2/tillagg.ts
// Tillägg och utfall (Avtalskarta 2, etapp 3b). Rena funktioner utan databas:
// tilläggsstationerna per del, enhet och typ med antal, pris per år, intäkt
// per år, fakturerat, inköp och återbetalning, och flödet utsättning →
// beslut → glappfaktura → årsfaktura.

export interface AddonStation {
  id: string
  kind: 'outdoor' | 'indoor'
  unitId: string
  /** addon_contract_id, annars stationens contract_id */
  contractId: string | null
  typeId: string | null
  /** per_year, per_month eller per_round */
  billingModel: string | null
  /** included = inbakad i premien, separate = tillägg utöver avtalet, null = att besluta */
  mode: string | null
  /** Årspris per station (addon_unit_price_annual) */
  priceAnnual: number | null
  /** Inköp per station (addon_unit_cost) */
  cost: number | null
}

export interface StationMoney {
  /** Fakturerat på skickade och betalda fakturor (radens belopp delat på stationerna) */
  billed: number
  /** På fakturor som väntar på godkännande eller är utkast */
  pending: number
}

export interface AddonGroupKey {
  key: string
  label: string
  order: number
}

export interface AddonRow {
  unitId: string
  unitName: string
  typeName: string
  count: number
  /** Pris per år per station. Olika priser ger medelpriset och flagga. */
  price: number
  mixedPrice: boolean
  revenue: number
  billed: number
  cost: number
  /** Varav obeslutade */
  toDecide: number
}

export interface AddonGroup {
  key: string
  label: string
  rows: AddonRow[]
  count: number
  revenue: number
}

export interface AddonFlow {
  /** Utsatta tilläggsstationer per år eller per månad */
  placed: number
  toDecide: number
  /** Beslutade som tillägg utöver avtalet */
  separate: number
  /** Glappfaktura gjord (täckning från glappfaktura eller pro rata) */
  gapDone: number
  /** Beslutade utan någon täckning ännu: glappfakturan väntar */
  gapWaiting: number
  /** Inbakade i premien */
  included: number
  /** Per kontrollrunda (följer inte flödet) */
  perRound: number
}

export interface AddonOutcome {
  groups: AddonGroup[]
  flow: AddonFlow
  count: number
  revenue: number
  billed: number
  cost: number
  /** Inköp delat med intäkt per år, null utan intäkt eller inköp */
  paybackYears: number | null
}

const GAP_SOURCES = new Set(['gap_invoice', 'prorata'])

export function isYearlyAddon(s: Pick<AddonStation, 'billingModel'>): boolean {
  return s.billingModel === 'per_year' || s.billingModel === 'per_month'
}

export function summarizeAddons(args: {
  stations: AddonStation[]
  /** Aktiva täckningskällor per station */
  coverage: Map<string, string[]>
  money: Map<string, StationMoney>
  groupOf: (s: AddonStation) => AddonGroupKey
  unitName: (unitId: string) => string
  typeName: (typeId: string | null) => string
}): AddonOutcome {
  const flow: AddonFlow = { placed: 0, toDecide: 0, separate: 0, gapDone: 0, gapWaiting: 0, included: 0, perRound: 0 }
  const groups = new Map<string, AddonGroup & { order: number; rowMap: Map<string, AddonRow & { prices: Set<number> }> }>()

  for (const s of args.stations) {
    if (!isYearlyAddon(s)) {
      if (s.billingModel === 'per_round') flow.perRound += 1
      continue
    }
    flow.placed += 1
    if (s.mode === 'included') {
      flow.included += 1
      continue
    }
    if (s.mode == null) flow.toDecide += 1
    if (s.mode === 'separate') {
      flow.separate += 1
      const cov = args.coverage.get(s.id) ?? []
      if (cov.some((c) => GAP_SOURCES.has(c))) flow.gapDone += 1
      else if (cov.length === 0) flow.gapWaiting += 1
    }

    const g = args.groupOf(s)
    let group = groups.get(g.key)
    if (!group) {
      group = { key: g.key, label: g.label, order: g.order, rows: [], count: 0, revenue: 0, rowMap: new Map() }
      groups.set(g.key, group)
    }
    const rowKey = `${s.unitId}|${s.typeId ?? ''}`
    let row = group.rowMap.get(rowKey)
    if (!row) {
      row = {
        unitId: s.unitId,
        unitName: args.unitName(s.unitId),
        typeName: args.typeName(s.typeId),
        count: 0,
        price: 0,
        mixedPrice: false,
        revenue: 0,
        billed: 0,
        cost: 0,
        toDecide: 0,
        prices: new Set(),
      }
      group.rowMap.set(rowKey, row)
    }
    const price = Number(s.priceAnnual ?? 0)
    row.count += 1
    row.revenue += price
    row.prices.add(price)
    row.cost += Number(s.cost ?? 0)
    row.billed += args.money.get(s.id)?.billed ?? 0
    if (s.mode == null) row.toDecide += 1
    group.count += 1
    group.revenue += price
  }

  const out: AddonGroup[] = [...groups.values()]
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'sv'))
    .map((g) => ({
      key: g.key,
      label: g.label,
      count: g.count,
      revenue: g.revenue,
      rows: [...g.rowMap.values()]
        .map(({ prices, ...r }) => ({ ...r, price: r.count > 0 ? r.revenue / r.count : 0, mixedPrice: prices.size > 1 }))
        .sort((a, b) => a.unitName.localeCompare(b.unitName, 'sv') || a.typeName.localeCompare(b.typeName, 'sv')),
    }))

  const count = out.reduce((s, g) => s + g.count, 0)
  const revenue = out.reduce((s, g) => s + g.revenue, 0)
  const billed = out.reduce((s, g) => s + g.rows.reduce((t, r) => t + r.billed, 0), 0)
  const cost = out.reduce((s, g) => s + g.rows.reduce((t, r) => t + r.cost, 0), 0)
  return { groups: out, flow, count, revenue, billed, cost, paybackYears: revenue > 0 && cost > 0 ? cost / revenue : null }
}

/**
 * Fakturerat per station ur fakturaraderna: radens belopp delas lika på
 * stationerna den gäller. Skickade och betalda räknas som fakturerat,
 * utkast och väntande som väntande, makulerade och krediterade inte alls.
 */
export function moneyPerStation(
  items: Array<{ station_ids: string[] | null; total_price: number | null; status: string | null }>
): Map<string, StationMoney> {
  const out = new Map<string, StationMoney>()
  for (const it of items) {
    const ids = it.station_ids ?? []
    if (ids.length === 0) continue
    const status = it.status ?? ''
    if (status === 'cancelled' || status === 'credited') continue
    const billed = status === 'sent' || status === 'paid' || status === 'booked' || status === 'overdue'
    const each = Number(it.total_price ?? 0) / ids.length
    for (const id of ids) {
      const m = out.get(id) ?? { billed: 0, pending: 0 }
      if (billed) m.billed += each
      else m.pending += each
      out.set(id, m)
    }
  }
  return out
}
