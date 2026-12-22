// src/components/admin/customers/record/kundkort3/enhetslista.ts
// Enheter och regioner (kundkort 3, etapp 8): raderna i enhetslistan, sök,
// filter, gruppering och arvsstegen. Rena funktioner utan databas och utan
// React, så att listan går att testa och är snabb även för WBAB (53 enheter).
//
// Regler:
//   - Regioner är kundrader men inte enheter (kundkortTal.raknaEnheter). De
//     blir rubriker när listan grupperas per region och räknas aldrig i filtren.
//   - Koden är enhetens märkning på fakturan. Den följer kedjan enhet, region,
//     huvudkund via resolveSiteMarking (siteHierarchy). Kolumnen läses aldrig rått.
//   - Avtalen räknas med kundkortTal.avtalForEnhet (eget avtal, täcker alla och
//     omfattningsrader).
//   - Takten följer enhet, del, avtal (samma ordning som contract_unit_effective).

import {
  VISIT_FREQUENCY_LABEL,
  VISITS_PER_YEAR_BY_FREQUENCY,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
} from '../../../../../hooks/useCustomerRecord'
import { avtalForEnhet } from '../../../../../shared/kundkortTal'
import { resolveSiteMarking, siteDisplayName, type MarkingSource } from '../../../../../shared/siteHierarchy'
import { partLabel } from '../kundkort2/agreement'
import { compareUnits, type RegionLookup } from '../kundkort2/unitGroups'
import { UNIT_TODO_TEXT, type TreeContract, type TreeModel, type TreeUnit, type UnitTodo } from '../kundkort2/selection'

// ---------------------------------------------------------------------------
// Takt

export interface TaktKalla {
  value: string | null
  visitsPerYear: number | null
}

/** "4 besök per år", "Kvartalsvis", "Vid behov" eller null när takt saknas */
export function taktText(t: TaktKalla | null, vidBehov = false): string | null {
  if (vidBehov) return 'Vid behov'
  if (!t) return null
  const n = t.visitsPerYear ?? (t.value ? VISITS_PER_YEAR_BY_FREQUENCY[t.value] ?? null : null)
  if (n != null && n > 0) return `${n} besök per år`
  if (t.value) return VISIT_FREQUENCY_LABEL[t.value] ?? t.value
  return null
}

// ---------------------------------------------------------------------------
// Raderna

export type Lage = UnitTodo | 'uppsagd' | 'avaktiverad' | 'utan-avtal' | 'i-fas'

export interface Enhetsrad {
  id: string
  namn: string
  adress: string | null
  /** Märkningen som gäller och var den kommer ifrån (enhet, region, huvudkund) */
  kod: string | null
  kodKalla: MarkingSource | null
  /** Eget Fortnox-kundnummer, null = faktureras på huvudkunden */
  egetKundnummer: number | null
  takt: string | null
  /** true = enhetens egen takt, false = ärvd från delen eller avtalet */
  taktEgen: boolean
  stationer: number | null
  arenden: number
  avtal: number
  regionId: string | null
  /** Avtalet raden visas i och enhetens del där (null = avrop eller utan del) */
  contractId: string | null
  delId: string | null
  /** Sista dag i avtalet när enheten är uppsagd */
  uppsagdTill: string | null
  avaktiverad: boolean
  todos: UnitTodo[]
  lage: Lage
}

export interface EnhetslistaIndata {
  root: RecordCustomer
  units: RecordCustomer[]
  model: TreeModel
  contracts: RecordContract[]
  contractSites: Pick<RecordContractSite, 'contract_id' | 'customer_id' | 'active_to'>[]
  caseCounts: Record<string, number>
  stationsByUnit: Map<string, number> | null
  regions: RegionLookup | null
  /** Avtalet avsnittet visar (det valda eller kundens enda), annars första avtalet enheten ligger i */
  avtalId?: string | null
  today: string
}

function taktFor(tu: TreeUnit | null, tc: TreeContract | null): { text: string | null; egen: boolean } {
  if (!tu || !tc) return { text: null, egen: false }
  if (tu.serviceMode === 'on_demand') return { text: taktText(null, true), egen: false }
  if (tu.visitFrequency || tu.visitsPerYear != null) {
    return { text: taktText({ value: tu.visitFrequency, visitsPerYear: tu.visitsPerYear }), egen: true }
  }
  const part = tu.partId ? tc.parts.find((p) => p.part.id === tu.partId)?.part : null
  if (part && (part.visit_frequency || part.visits_per_year != null)) {
    return { text: taktText({ value: part.visit_frequency, visitsPerYear: part.visits_per_year }), egen: false }
  }
  const c = tc.contract
  return { text: taktText({ value: c.visit_frequency ?? null, visitsPerYear: c.visits_per_year ?? null }), egen: false }
}

function lageFor(rad: Pick<Enhetsrad, 'avaktiverad' | 'uppsagdTill' | 'contractId' | 'todos'>): Lage {
  if (rad.avaktiverad) return 'avaktiverad'
  if (rad.uppsagdTill) return 'uppsagd'
  if (!rad.contractId) return 'utan-avtal'
  return rad.todos[0] ?? 'i-fas'
}

export function lageText(rad: Pick<Enhetsrad, 'lage' | 'uppsagdTill'>): string {
  switch (rad.lage) {
    case 'avaktiverad':
      return 'Avaktiverad'
    case 'uppsagd':
      return rad.uppsagdTill ? `Uppsagd till ${rad.uppsagdTill}` : 'Uppsagd'
    case 'utan-avtal':
      return 'Inte i något avtal'
    case 'i-fas':
      return 'I fas'
    default:
      return UNIT_TODO_TEXT[rad.lage]
  }
}

/** En rad per enhet (regioner utelämnas). Sorterad efter namn. */
export function byggEnhetsrader(input: EnhetslistaIndata): Enhetsrad[] {
  const { root, units, model, contracts, contractSites, caseCounts, stationsByUnit, regions, avtalId } = input
  const byId = new Map(units.map((u) => [u.id, u]))
  const rader: Enhetsrad[] = []
  for (const u of units) {
    if (regions?.isRegion(u.id)) continue
    // Avtalet raden visas i: avsnittets avtal om enheten ligger där, annars det första
    const valt = avtalId ? model.contracts.find((c) => c.contract.id === avtalId) : null
    const tc =
      (valt && valt.units.some((x) => x.unitId === u.id) ? valt : null) ??
      model.contracts.find((c) => c.units.some((x) => x.unitId === u.id)) ??
      null
    const tu = tc ? tc.units.find((x) => x.unitId === u.id) ?? null : null
    const regionId = regions?.regionOf(u.id) ?? null
    const region = regionId ? byId.get(regionId) ?? null : null
    const marking = resolveSiteMarking(u, region, root)
    const takt = taktFor(tu, tc)
    const rad: Enhetsrad = {
      id: u.id,
      namn: siteDisplayName(u),
      adress: u.contact_address?.trim() || null,
      kod: marking.marking,
      kodKalla: marking.source,
      egetKundnummer: u.customer_number ?? null,
      takt: takt.text,
      taktEgen: takt.egen,
      stationer: stationsByUnit ? stationsByUnit.get(u.id) ?? 0 : null,
      arenden: caseCounts[u.id] ?? 0,
      avtal: avtalForEnhet(u, contracts, contractSites, input.today).length,
      regionId,
      contractId: tc?.contract.id ?? null,
      delId: tu?.partId ?? null,
      uppsagdTill: tu?.activeTo ?? null,
      avaktiverad: u.is_active === false,
      todos: tu?.todos ?? [],
      lage: 'i-fas',
    }
    rad.lage = lageFor(rad)
    rader.push(rad)
  }
  return rader.sort((a, b) => a.namn.localeCompare(b.namn, 'sv'))
}

// ---------------------------------------------------------------------------
// Sök och filter

export type Filter = 'alla' | 'schema' | 'kod' | 'uppsagd' | 'tillagg'

export const FILTER_TEXT: Record<Filter, string> = {
  alla: 'Alla',
  schema: 'Saknar schema',
  kod: 'Saknar kod',
  uppsagd: 'Uppsagda',
  tillagg: 'Tillägg att besluta',
}

export const FILTER_ORDNING: Filter[] = ['alla', 'schema', 'kod', 'uppsagd', 'tillagg']

/**
 * Saknar kod: varken enheten eller dess region har en märkning. En märkning
 * som bara ärvs från huvudkunden skiljer inte enheterna åt på fakturan.
 */
export function saknarKod(rad: Pick<Enhetsrad, 'kodKalla'>): boolean {
  return rad.kodKalla !== 'enhet' && rad.kodKalla !== 'region'
}

export function matcharFilter(rad: Enhetsrad, filter: Filter): boolean {
  switch (filter) {
    case 'alla':
      return true
    case 'schema':
      return !rad.avaktiverad && !rad.uppsagdTill && rad.todos.includes('schema')
    case 'kod':
      return !rad.avaktiverad && saknarKod(rad)
    case 'uppsagd':
      return rad.avaktiverad || !!rad.uppsagdTill
    case 'tillagg':
      return rad.todos.includes('tillagg')
  }
}

/** Antal rader per filter (filterraden) */
export function raknaFilter(rader: Enhetsrad[]): Record<Filter, number> {
  const out = { alla: 0, schema: 0, kod: 0, uppsagd: 0, tillagg: 0 } as Record<Filter, number>
  for (const r of rader) for (const f of FILTER_ORDNING) if (matcharFilter(r, f)) out[f] += 1
  return out
}

const norm = (s: string) => s.toLocaleLowerCase('sv').normalize('NFC')

/** Sök på namn, kod, adress och eget kundnummer. Tomt sökord ger alla. */
export function matcharSok(rad: Enhetsrad, sok: string): boolean {
  const q = norm(sok.trim())
  if (!q) return true
  const falt = [rad.namn, rad.kod ?? '', rad.adress ?? '', rad.egetKundnummer != null ? String(rad.egetKundnummer) : '']
  return falt.some((f) => norm(f).includes(q))
}

export function filtrera(rader: Enhetsrad[], filter: Filter, sok: string): Enhetsrad[] {
  return rader.filter((r) => matcharFilter(r, filter) && matcharSok(r, sok))
}

// ---------------------------------------------------------------------------
// Gruppering

export type Gruppering = 'ingen' | 'del' | 'region'

export interface Grupp {
  key: string
  /** del- eller region-id, null för "Utan del" och "Utan region" */
  id: string | null
  /** Avtalet delen hör till */
  contractId: string | null
  namn: string
  /** "Del", "Region" eller tomt */
  slag: 'Del' | 'Region' | 'Avrop' | null
  rader: Enhetsrad[]
}

/** Vilka grupperingar som går för kunden */
export function mojligaGrupperingar(model: TreeModel, regions: RegionLookup | null): Gruppering[] {
  const out: Gruppering[] = ['ingen']
  if (model.contracts.some((c) => c.parts.length > 0)) out.push('del')
  if (regions) out.push('region')
  return out
}

/** Förvald gruppering: region för regionskunder, del när något avtal har delar */
export function forvaldGruppering(model: TreeModel, regions: RegionLookup | null): Gruppering {
  if (regions) return 'region'
  if (model.contracts.some((c) => c.parts.length > 0)) return 'del'
  return 'ingen'
}

/**
 * Raderna i grupper. Per del: delarna i avtalets ordning, sedan avrop och
 * enheter utan del. Per region: regionerna (även tomma när inget filter
 * eller sök är aktivt), sedan "Utan region". Ingen gruppering: en grupp.
 */
export function gruppera(
  rader: Enhetsrad[],
  gruppering: Gruppering,
  opts: { model: TreeModel; regions: RegionLookup | null; regionIds?: string[]; visaTomma?: boolean }
): Grupp[] {
  if (gruppering === 'ingen') return [{ key: 'alla', id: null, contractId: null, namn: '', slag: null, rader }]

  if (gruppering === 'del') {
    const flera = opts.model.contracts.filter((c) => c.parts.length > 0).length > 1
    const grupper: Grupp[] = []
    const kvar = new Set(rader.map((r) => r.id))
    for (const tc of opts.model.contracts) {
      for (const tp of tc.parts) {
        const g = rader.filter((r) => r.contractId === tc.contract.id && r.delId === tp.part.id)
        g.forEach((r) => kvar.delete(r.id))
        if (g.length === 0 && !opts.visaTomma) continue
        grupper.push({
          key: `del:${tp.part.id}`,
          id: tp.part.id,
          contractId: tc.contract.id,
          namn: flera ? `${partLabel(tp.part)} (${tc.contract.label || 'avtal'})` : partLabel(tp.part),
          slag: 'Del',
          rader: g,
        })
      }
    }
    const utan = rader.filter((r) => kvar.has(r.id))
    if (utan.length > 0) grupper.push({ key: 'utan-del', id: null, contractId: null, namn: 'Utan del', slag: null, rader: utan })
    return grupper
  }

  const regions = opts.regions
  if (!regions) return [{ key: 'alla', id: null, contractId: null, namn: '', slag: null, rader }]
  const perRegion = new Map<string, Enhetsrad[]>()
  for (const id of opts.regionIds ?? []) perRegion.set(id, [])
  const utan: Enhetsrad[] = []
  for (const r of rader) {
    if (r.regionId && regions.isRegion(r.regionId)) perRegion.set(r.regionId, [...(perRegion.get(r.regionId) ?? []), r])
    else utan.push(r)
  }
  const grupper: Grupp[] = [...perRegion.entries()]
    .filter(([, g]) => g.length > 0 || opts.visaTomma)
    .map(([id, g]) => ({ key: `region:${id}`, id, contractId: null, namn: regions.name(id), slag: 'Region' as const, rader: g }))
    .sort((a, b) => compareUnits({ name: a.namn, stations: a.rader.length }, { name: b.namn, stations: b.rader.length }))
  if (utan.length > 0) grupper.push({ key: 'utan-region', id: null, contractId: null, namn: 'Utan region', slag: null, rader: utan })
  return grupper
}

// ---------------------------------------------------------------------------
// Arvsstegen: var ett värde kommer ifrån

export type Niva = 'enhet' | 'region' | 'del' | 'avtal' | 'kund'

export const NIVA_TEXT: Record<Niva, string> = {
  enhet: 'Enheten',
  region: 'Regionen',
  del: 'Delen',
  avtal: 'Avtalet',
  kund: 'Kunden',
}

export interface ArvsSteg {
  niva: Niva
  /** Namnet på nivån (regionens namn, delens namn) */
  namn: string
  varde: string | null
  /** Steget vars värde gäller */
  galler: boolean
}

export interface ArvsIndata {
  enhet: Pick<RecordCustomer, 'billing_reference' | 'contact_person'> & { namn: string } | null
  region: Pick<RecordCustomer, 'billing_reference' | 'contact_person'> & { namn: string } | null
  del: { namn: string; invoice_reference: string | null; contact_person: string | null; visit_frequency: string | null; visits_per_year: number | null } | null
  avtal: { namn: string; invoice_reference?: string | null; visit_frequency?: string | null; visits_per_year?: number | null } | null
  kund: Pick<RecordCustomer, 'billing_reference' | 'contact_person'> & { namn: string }
  /** Enhetens egen takt (omfattningsraden) */
  enhetensTakt?: TaktKalla | null
  /** Enheten är på avrop (service_mode on_demand): takten är Vid behov */
  vidBehov?: boolean
}

const ren = (v: string | null | undefined) => {
  const t = (v ?? '').trim()
  return t ? t : null
}

function markera(steg: Omit<ArvsSteg, 'galler'>[], vinnare: Niva | null): ArvsSteg[] {
  return steg.map((s) => ({ ...s, galler: s.niva === vinnare }))
}

/**
 * Er referens (koden) för en enhet. Enheten och regionen avgörs av
 * resolveSiteMarking (märkningskedjan enhet, region, huvudkund). Saknas båda
 * gäller delens, sedan avtalets referens (contract_unit_effective) och sist
 * kundens.
 */
export function referensStege(input: ArvsIndata): ArvsSteg[] {
  const steg: Omit<ArvsSteg, 'galler'>[] = []
  if (input.enhet) steg.push({ niva: 'enhet', namn: input.enhet.namn, varde: ren(input.enhet.billing_reference) })
  if (input.region) steg.push({ niva: 'region', namn: input.region.namn, varde: ren(input.region.billing_reference) })
  if (input.del) steg.push({ niva: 'del', namn: input.del.namn, varde: ren(input.del.invoice_reference) })
  if (input.avtal) steg.push({ niva: 'avtal', namn: input.avtal.namn, varde: ren(input.avtal.invoice_reference) })
  steg.push({ niva: 'kund', namn: input.kund.namn, varde: ren(input.kund.billing_reference) })

  const kedja = resolveSiteMarking(input.enhet, input.region, null)
  let vinnare: Niva | null = kedja.source === 'enhet' ? 'enhet' : kedja.source === 'region' ? 'region' : null
  if (!vinnare) vinnare = steg.find((s) => (s.niva === 'del' || s.niva === 'avtal' || s.niva === 'kund') && s.varde)?.niva ?? null
  return markera(steg, vinnare)
}

/** Kontaktperson: enheten, regionen eller delen, sist kunden */
export function kontaktStege(input: ArvsIndata): ArvsSteg[] {
  const steg: Omit<ArvsSteg, 'galler'>[] = []
  if (input.enhet) steg.push({ niva: 'enhet', namn: input.enhet.namn, varde: ren(input.enhet.contact_person) })
  if (input.region) steg.push({ niva: 'region', namn: input.region.namn, varde: ren(input.region.contact_person) })
  if (input.del) steg.push({ niva: 'del', namn: input.del.namn, varde: ren(input.del.contact_person) })
  steg.push({ niva: 'kund', namn: input.kund.namn, varde: ren(input.kund.contact_person) })
  return markera(steg, steg.find((s) => s.varde)?.niva ?? null)
}

/** Takt: enhetens omfattningsrad, delen, avtalet (som contract_unit_effective) */
export function taktStege(input: ArvsIndata): ArvsSteg[] {
  // Avrop: inga planerade besök, avtalet (eller enheten på avrop) säger Vid behov
  if (input.vidBehov) {
    return [{ niva: input.avtal ? 'avtal' : 'enhet', namn: input.avtal?.namn ?? input.enhet?.namn ?? '', varde: taktText(null, true), galler: true }]
  }
  const steg: Omit<ArvsSteg, 'galler'>[] = []
  if (input.enhet) steg.push({ niva: 'enhet', namn: input.enhet.namn, varde: taktText(input.enhetensTakt ?? null) })
  if (input.del) steg.push({ niva: 'del', namn: input.del.namn, varde: taktText({ value: input.del.visit_frequency, visitsPerYear: input.del.visits_per_year }) })
  if (input.avtal) {
    steg.push({
      niva: 'avtal',
      namn: input.avtal.namn,
      varde: taktText({ value: input.avtal.visit_frequency ?? null, visitsPerYear: input.avtal.visits_per_year ?? null }),
    })
  }
  return markera(steg, steg.find((s) => s.varde)?.niva ?? null)
}

/** "eget värde", "ärvs från regionen Norra", "saknas" */
export function kallaText(stege: ArvsSteg[], egen: Niva): string {
  const g = stege.find((s) => s.galler)
  if (!g) return 'saknas'
  if (g.niva === egen) return 'eget värde'
  return `ärvs från ${NIVA_TEXT[g.niva].toLocaleLowerCase('sv')}${g.namn ? ` ${g.namn}` : ''}`
}
