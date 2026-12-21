// src/components/admin/customers/record/kundkort2/unitGroups.ts
// Gruppering, sortering och urval av enhetsrader i kundkortets träd och i
// § 1 Omfattning och pris. Rena funktioner utan databas och utan React.
//
// - Regionskund: regionerna blir rubrikrader (med enhetsantal och summerade
//   stationer) och de vanliga enheterna läggs indragna under sin region.
//   Enheter utan region samlas sist under "Utan region".
// - Kund utan regioner: fler än fem enheter visar de tre med flest
//   stationer och en rad "Visa alla N enheter".
// - Sortering: flest stationer först, sedan bokstavsordning.
// - En enda enhet eller ingen: listan visas som förut.

export interface GroupUnit {
  unitId: string
  name: string
  /** Aktiva stationer, null innan antalet är hämtat */
  stations: number | null
}

/** Regionerna i en regionskunds familj */
export interface RegionLookup {
  /** Regionen en vanlig enhet ligger i, null utan region */
  regionOf: (unitId: string) => string | null
  isRegion: (unitId: string) => boolean
  name: (regionId: string) => string
  /** Regionens egna stationer, null innan antalet är hämtat */
  stations: (regionId: string) => number | null
}

export interface RegionRowInput {
  id: string
  site_name?: string | null
  company_name?: string | null
  is_regional?: boolean | null
  region_customer_id?: string | null
}

/** Regionerna ur familjen. null när kunden inte är regionskund eller saknar regioner. */
export function buildRegionLookup(
  root: { is_regional?: boolean | null },
  rows: RegionRowInput[],
  stationsByUnit: Map<string, number> | null
): RegionLookup | null {
  if (!root.is_regional) return null
  const regions = new Map(rows.filter((r) => r.is_regional).map((r) => [r.id, r] as const))
  if (regions.size === 0) return null
  const regionByUnit = new Map<string, string>()
  for (const r of rows) {
    if (!r.is_regional && r.region_customer_id && regions.has(r.region_customer_id)) regionByUnit.set(r.id, r.region_customer_id)
  }
  return {
    regionOf: (id) => regionByUnit.get(id) ?? null,
    isRegion: (id) => regions.has(id),
    name: (id) => {
      const r = regions.get(id)
      return (r?.site_name || r?.company_name || '').trim()
    },
    stations: (id) => (stationsByUnit ? (stationsByUnit.get(id) ?? 0) : null),
  }
}

/** Flest stationer först, sedan bokstavsordning */
export function compareUnits(a: { name: string; stations: number | null }, b: { name: string; stations: number | null }): number {
  const sa = a.stations ?? 0
  const sb = b.stations ?? 0
  if (sa !== sb) return sb - sa
  return a.name.localeCompare(b.name, 'sv')
}

export function sortUnits<U extends GroupUnit>(units: U[]): U[] {
  return [...units].sort(compareUnits)
}

/** Summan av stationerna, null när inget antal är hämtat */
export function sumStations(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v != null)
  return known.length === 0 ? null : known.reduce((s, v) => s + v, 0)
}

/** Fler än så många enheter kortas till TOP_COUNT och "Visa alla" */
export const TRUNCATE_ABOVE = 5
export const TOP_COUNT = 3

/**
 * De enheter som syns i en lista utan regioner. Över TRUNCATE_ABOVE visas de
 * TOP_COUNT första (listan ska vara sorterad) och den valda enheten om den
 * annars hade gömts.
 */
export function topUnits<U extends GroupUnit>(sorted: U[], showAll: boolean, selectedUnitId?: string | null): { shown: U[]; hidden: number } {
  if (showAll || sorted.length <= TRUNCATE_ABOVE) return { shown: sorted, hidden: 0 }
  const shown = sorted.filter((u, i) => i < TOP_COUNT || (!!selectedUnitId && u.unitId === selectedUnitId))
  return { shown, hidden: sorted.length - shown.length }
}

export interface RegionGroup<U> {
  key: string
  regionId: string
  name: string
  /** Regionens egen rad i listan, null när regionen inte själv ingår */
  region: U | null
  /** Regionens vanliga enheter i listan, sorterade */
  units: U[]
  /** Regionens egna stationer plus enheternas */
  stations: number | null
}

export interface RegionGrouping<U> {
  regions: RegionGroup<U>[]
  /** Enheter utan region, sorterade */
  ungrouped: U[]
}

export const UTAN_REGION = 'utan-region'
export const regionKey = (regionId: string, prefix = '') => `${prefix}region:${regionId}`
export const utanRegionKey = (prefix = '') => `${prefix}${UTAN_REGION}`

export function groupByRegion<U extends GroupUnit>(units: U[], lookup: RegionLookup, prefix = ''): RegionGrouping<U> {
  const groups = new Map<string, { region: U | null; units: U[] }>()
  const ungrouped: U[] = []
  const group = (id: string) => {
    let g = groups.get(id)
    if (!g) {
      g = { region: null, units: [] }
      groups.set(id, g)
    }
    return g
  }
  for (const u of units) {
    if (lookup.isRegion(u.unitId)) {
      group(u.unitId).region = u
      continue
    }
    const r = lookup.regionOf(u.unitId)
    if (r && lookup.isRegion(r)) group(r).units.push(u)
    else ungrouped.push(u)
  }
  const regions: RegionGroup<U>[] = [...groups.entries()].map(([regionId, g]) => ({
    key: regionKey(regionId, prefix),
    regionId,
    name: g.region?.name ?? lookup.name(regionId),
    region: g.region,
    units: sortUnits(g.units),
    stations: sumStations([g.region ? g.region.stations : lookup.stations(regionId), ...g.units.map((u) => u.stations)]),
  }))
  regions.sort(compareUnits)
  return { regions, ungrouped: sortUnits(ungrouped) }
}

export type UnitRow<U> =
  | { type: 'region'; key: string; group: RegionGroup<U>; open: boolean }
  | { type: 'utan-region'; key: string; units: U[]; stations: number | null; open: boolean }
  | { type: 'unit'; key: string; unit: U; indent: boolean }
  | { type: 'visa-alla'; key: string; total: number; showingAll: boolean }

export interface LayoutOptions {
  /** Regionskundens regioner, null för vanliga kunder */
  regions: RegionLookup | null
  /** Om en grupp (region eller "Utan region") är utfälld */
  isOpen: (key: string) => boolean
  /** "Visa alla N enheter" är vald */
  showAll: boolean
  /** Den valda enheten syns även när "visa 3" annars hade gömt den */
  selectedUnitId?: string | null
  /** Prefix för gruppnycklarna, t.ex. avtalets id när flera avtal visas */
  keyPrefix?: string
}

/** True när listan grupperas per region */
function usesRegions<U extends GroupUnit>(units: U[], lookup: RegionLookup | null, prefix: string): RegionGrouping<U> | null {
  if (!lookup || units.length <= 1) return null
  const grouping = groupByRegion(units, lookup, prefix)
  return grouping.regions.length > 0 ? grouping : null
}

/** Raderna i ordning: rubriker, enheter (indragna under en rubrik) och "Visa alla". */
export function layoutUnits<U extends GroupUnit>(units: U[], opts: LayoutOptions): UnitRow<U>[] {
  const prefix = opts.keyPrefix ?? ''
  const unitRow = (u: U, indent: boolean): UnitRow<U> => ({ type: 'unit', key: `${prefix}enhet:${u.unitId}`, unit: u, indent })
  // En enda enhet eller ingen: som förut
  if (units.length <= 1) return units.map((u) => unitRow(u, false))

  const grouping = usesRegions(units, opts.regions, prefix)
  const out: UnitRow<U>[] = []
  if (grouping) {
    for (const g of grouping.regions) {
      const open = opts.isOpen(g.key)
      out.push({ type: 'region', key: g.key, group: g, open })
      if (open) for (const u of g.units) out.push(unitRow(u, true))
    }
    if (grouping.ungrouped.length > 0) {
      const key = utanRegionKey(prefix)
      const open = opts.isOpen(key)
      out.push({ type: 'utan-region', key, units: grouping.ungrouped, stations: sumStations(grouping.ungrouped.map((u) => u.stations)), open })
      if (open) for (const u of grouping.ungrouped) out.push(unitRow(u, true))
    }
    return out
  }

  const sorted = sortUnits(units)
  const { shown } = topUnits(sorted, opts.showAll, opts.selectedUnitId)
  for (const u of shown) out.push(unitRow(u, false))
  if (sorted.length > TRUNCATE_ABOVE) {
    out.push({ type: 'visa-alla', key: `${prefix}visa-alla`, total: sorted.length, showingAll: opts.showAll })
  }
  return out
}

/** Antal rader när allt är utfällt (avgör om § 1 börjar utfälld) */
export function expandedRowCount<U extends GroupUnit>(units: U[], regions: RegionLookup | null): number {
  return layoutUnits(units, { regions, isOpen: () => true, showAll: true }).filter((r) => r.type !== 'visa-alla').length
}

/**
 * Grupperna som måste vara utfällda för att den valda enheten ska synas:
 * dess region, eller "Utan region". Tom när listan inte grupperas, när
 * enheten inte finns i listan eller när den valda raden själv är en region.
 */
export function groupKeysToReveal<U extends GroupUnit>(units: U[], regions: RegionLookup | null, selectedUnitId: string | null, prefix = ''): string[] {
  if (!selectedUnitId) return []
  const grouping = usesRegions(units, regions, prefix)
  if (!grouping) return []
  const g = grouping.regions.find((x) => x.units.some((u) => u.unitId === selectedUnitId))
  if (g) return [g.key]
  if (grouping.ungrouped.some((u) => u.unitId === selectedUnitId)) return [utanRegionKey(prefix)]
  return []
}
