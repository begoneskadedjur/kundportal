import { describe, it, expect } from 'vitest'
import type { RecordContract, RecordContractSite, RecordCustomer, RecordSchedule } from '../../../../../hooks/useCustomerRecord'
import type { ContractPart } from '../../../../../types/contractParts'
import { buildTree } from '../kundkort2/selection'
import { buildRegionLookup } from '../kundkort2/unitGroups'
import {
  byggEnhetsrader,
  filtrera,
  forvaldGruppering,
  gruppera,
  kallaText,
  kontaktStege,
  lageText,
  matcharSok,
  raknaFilter,
  referensStege,
  saknarKod,
  taktStege,
  taktText,
} from './enhetslista'

const TODAY = '2026-12-22'

const kund = (p: Partial<RecordCustomer> & { id: string }): RecordCustomer =>
  ({ company_name: p.site_name ?? 'Kund', is_active: true, ...p }) as unknown as RecordCustomer
const avtal = (p: Partial<RecordContract> & { id: string; customer_id: string }): RecordContract =>
  ({ status: 'signed', contract_start_date: '2026-01-01', ...p }) as unknown as RecordContract
const site = (p: Partial<RecordContractSite> & { id: string; contract_id: string; customer_id: string }): RecordContractSite =>
  ({ active_from: '2026-01-01', active_to: null, note: null, ...p }) as RecordContractSite
const schema = (customer_id: string, contract_id: string): RecordSchedule =>
  ({ id: `s-${customer_id}`, customer_id, contract_id, status: 'active' }) as unknown as RecordSchedule
const del = (p: Partial<ContractPart> & { id: string; contract_id: string; name: string }): ContractPart =>
  ({
    position: null,
    pricing_model: 'per_unit',
    unit_price: null,
    visit_frequency: null,
    visits_per_year: null,
    price_list_id: null,
    invoice_reference: null,
    contact_person: null,
    contact_email: null,
    contact_phone: null,
    agreed_station_counts: null,
    carrier_item_id: null,
    sort_order: null,
    active_from: null,
    active_to: null,
    created_at: null,
    updated_at: null,
    ...p,
  }) as ContractPart

// ---------------------------------------------------------------------------
// Multisite med delar (WBAB i liten skala)

describe('enhetslista: multisite med delar', () => {
  const root = kund({ id: 'hk', site_type: 'huvudkontor', is_multisite: true, billing_reference: null })
  const units = [
    kund({ id: 'a', site_name: 'Björkåsen', billing_reference: 'EX301', parent_customer_id: 'hk', contact_address: 'Exempelvägen 1' }),
    kund({ id: 'b', site_name: 'Nyhagen', billing_reference: null, parent_customer_id: 'hk' }),
    kund({ id: 'c', site_name: 'Gola', billing_reference: 'EX305', parent_customer_id: 'hk' }),
    kund({ id: 'd', site_name: 'Håksberget', billing_reference: 'EX309', parent_customer_id: 'hk', is_active: false }),
    kund({ id: 'e', site_name: 'Eget bolag', billing_reference: 'EB', parent_customer_id: 'hk', customer_number: 6012 }),
  ]
  const c1 = avtal({ id: 'k1', customer_id: 'hk', visit_frequency: 'quarterly', label: 'Skadedjursavtal' })
  const sites = [
    site({ id: 'cs-a', contract_id: 'k1', customer_id: 'a', part_id: 'p1' }),
    site({ id: 'cs-b', contract_id: 'k1', customer_id: 'b', part_id: 'p2', visits_per_year: 6 }),
    site({ id: 'cs-c', contract_id: 'k1', customer_id: 'c', part_id: 'p2', active_to: '2027-03-31' }),
    site({ id: 'cs-d', contract_id: 'k1', customer_id: 'd', part_id: 'p2' }),
  ]
  const parts = new Map([
    ['k1', [del({ id: 'p1', contract_id: 'k1', name: 'Avfall', position: '1' }), del({ id: 'p2', contract_id: 'k1', name: 'Tryckstegring', position: '2', visits_per_year: 2 })]],
  ])
  const model = buildTree({
    root,
    units,
    contracts: [c1],
    contractSites: sites,
    partsByContract: parts,
    stationsByUnit: new Map([['a', 21], ['b', 0], ['c', 4], ['d', 2]]),
    schedules: [schema('a', 'k1')],
    pendingAddonUnits: new Set(['c']),
    today: TODAY,
  })
  const rader = byggEnhetsrader({
    root,
    units,
    model,
    contracts: [c1],
    contractSites: sites,
    caseCounts: { a: 3 },
    stationsByUnit: new Map([['a', 21], ['b', 0], ['c', 4], ['d', 2]]),
    regions: null,
    today: TODAY,
  })
  const rad = (id: string) => rader.find((r) => r.id === id)!

  it('ger en rad per enhet med kod, takt, stationer, ärenden och avtal', () => {
    expect(rader).toHaveLength(5)
    expect(rad('a')).toMatchObject({ kod: 'EX301', kodKalla: 'enhet', stationer: 21, arenden: 3, avtal: 1, delId: 'p1' })
    expect(rad('a').takt).toBe('4 besök per år')
    expect(rad('a').taktEgen).toBe(false)
    expect(rad('b').takt).toBe('6 besök per år')
    expect(rad('b').taktEgen).toBe(true)
    expect(rad('c').takt).toBe('2 besök per år')
    expect(rad('e').egetKundnummer).toBe(6012)
    expect(rad('e').contractId).toBeNull()
    expect(rad('e').lage).toBe('utan-avtal')
  })

  it('filtret Saknar schema tar enheter i avtal utan schema, inte uppsagda eller avaktiverade', () => {
    expect(filtrera(rader, 'schema', '').map((r) => r.id)).toEqual(['b'])
  })

  it('filtret Saknar kod tar enheter utan egen kod', () => {
    expect(filtrera(rader, 'kod', '').map((r) => r.id)).toEqual(['b'])
    expect(saknarKod({ kodKalla: 'huvudkund' })).toBe(true)
  })

  it('filtret Uppsagda tar uppsagda och avaktiverade enheter', () => {
    expect(filtrera(rader, 'uppsagd', '').map((r) => r.id).sort()).toEqual(['c', 'd'])
    expect(lageText(rad('c'))).toBe('Uppsagd till 2027-03-31')
  })

  it('filtret Tillägg att besluta', () => {
    expect(filtrera(rader, 'tillagg', '').map((r) => r.id)).toEqual(['c'])
  })

  it('räknar alla filter på en gång', () => {
    expect(raknaFilter(rader)).toEqual({ alla: 5, schema: 1, kod: 1, uppsagd: 2, tillagg: 1 })
  })

  it('söker på namn, kod, adress och kundnummer utan skiftlägeskänslighet', () => {
    expect(matcharSok(rad('a'), 'björk')).toBe(true)
    expect(matcharSok(rad('a'), 'ex301')).toBe(true)
    expect(matcharSok(rad('a'), 'exempelvägen')).toBe(true)
    expect(matcharSok(rad('e'), '6012')).toBe(true)
    expect(matcharSok(rad('a'), 'gola')).toBe(false)
    expect(filtrera(rader, 'alla', '  ').length).toBe(5)
  })

  it('grupperar per del i avtalets ordning med Utan del sist', () => {
    expect(forvaldGruppering(model, null)).toBe('del')
    const g = gruppera(rader, 'del', { model, regions: null })
    expect(g.map((x) => x.namn)).toEqual(['Pos. 1 Avfall', 'Pos. 2 Tryckstegring', 'Utan del'])
    expect(g[1].rader.map((r) => r.id)).toEqual(['c', 'd', 'b'].sort((x, y) => rad(x).namn.localeCompare(rad(y).namn, 'sv')))
    expect(g[2].rader.map((r) => r.id)).toEqual(['e'])
  })

  it('utan gruppering blir det en grupp', () => {
    expect(gruppera(rader, 'ingen', { model, regions: null })).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// Regionskund (Lomma i liten skala)

describe('enhetslista: regionskund', () => {
  const root = kund({ id: 'hk', company_name: 'Lomma kommun', site_type: 'huvudkontor', is_regional: true, billing_reference: 'KOMMUNEN', contact_person: 'Kontoret' })
  const norra = kund({ id: 'r1', site_name: 'Norra', is_regional: true, parent_customer_id: 'hk', site_type: 'enhet', billing_reference: 'LOM-N' })
  const sodra = kund({ id: 'r2', site_name: 'Södra', is_regional: true, parent_customer_id: 'hk', site_type: 'enhet', billing_reference: null, contact_person: 'Regionchef Södra' })
  const tom = kund({ id: 'r3', site_name: 'Tom region', is_regional: true, parent_customer_id: 'hk', site_type: 'enhet' })
  const skolan = kund({ id: 'e1', site_name: 'Montessoriskolan', is_regional: false, region_customer_id: 'r1', parent_customer_id: 'hk', site_type: 'enhet' })
  const boendet = kund({ id: 'e2', site_name: 'Boendet', is_regional: false, region_customer_id: 'r2', parent_customer_id: 'hk', site_type: 'enhet' })
  const egen = kund({ id: 'e3', site_name: 'Egen kod', is_regional: false, region_customer_id: 'r1', parent_customer_id: 'hk', site_type: 'enhet', billing_reference: 'EGEN' })
  const units = [norra, sodra, tom, skolan, boendet, egen]
  const c1 = avtal({ id: 'k1', customer_id: 'hk', covers_all_sites: true, contract_type: 'Avropsavtal', label: 'Avropsavtal' } as Partial<RecordContract> & { id: string; customer_id: string })
  const regions = buildRegionLookup(root, units, null)
  const model = buildTree({
    root,
    units,
    contracts: [c1],
    contractSites: [],
    partsByContract: new Map(),
    stationsByUnit: null,
    schedules: [],
    pendingAddonUnits: new Set(),
    today: TODAY,
  })
  const rader = byggEnhetsrader({ root, units, model, contracts: [c1], contractSites: [], caseCounts: {}, stationsByUnit: null, regions, today: TODAY })
  const rad = (id: string) => rader.find((r) => r.id === id)!

  it('regioner är inte enheter', () => {
    expect(rader.map((r) => r.id).sort()).toEqual(['e1', 'e2', 'e3'])
  })

  it('enheten ärver koden från regionen, inte från kunden', () => {
    expect(rad('e1')).toMatchObject({ kod: 'LOM-N', kodKalla: 'region' })
    expect(rad('e3')).toMatchObject({ kod: 'EGEN', kodKalla: 'enhet' })
    expect(rad('e2')).toMatchObject({ kod: 'KOMMUNEN', kodKalla: 'huvudkund' })
    expect(filtrera(rader, 'kod', '').map((r) => r.id)).toEqual(['e2'])
  })

  it('avropsavtal som täcker alla ger Vid behov och inget saknat schema', () => {
    expect(rad('e1').takt).toBe('Vid behov')
    expect(rad('e1').avtal).toBe(1)
    expect(filtrera(rader, 'schema', '')).toHaveLength(0)
  })

  it('grupperar per region, tomma regioner bara när de ska visas', () => {
    expect(forvaldGruppering(model, regions)).toBe('region')
    const g = gruppera(rader, 'region', { model, regions, regionIds: ['r1', 'r2', 'r3'] })
    expect(g.map((x) => x.namn)).toEqual(['Norra', 'Södra'])
    const alla = gruppera(rader, 'region', { model, regions, regionIds: ['r1', 'r2', 'r3'], visaTomma: true })
    expect(alla.map((x) => x.namn)).toContain('Tom region')
  })

  it('arvsstegen för Lomma: enheten ärver referensen från regionen', () => {
    const stege = referensStege({
      enhet: { namn: 'Montessoriskolan', billing_reference: null, contact_person: null },
      region: { namn: 'Norra', billing_reference: 'LOM-N', contact_person: null },
      del: null,
      avtal: { namn: 'Avropsavtal', invoice_reference: 'AVTAL-REF' },
      kund: { namn: 'Lomma kommun', billing_reference: 'KOMMUNEN', contact_person: null },
    })
    expect(stege.map((s) => s.niva)).toEqual(['enhet', 'region', 'avtal', 'kund'])
    expect(stege.find((s) => s.galler)?.niva).toBe('region')
    expect(kallaText(stege, 'enhet')).toBe('ärvs från regionen Norra')
  })

  it('arvsstegen: enhetens egen kod vinner, annars avtalet före kunden', () => {
    const bas = {
      region: { namn: 'Södra', billing_reference: null, contact_person: null },
      del: null,
      avtal: { namn: 'Avtalet', invoice_reference: 'AVTAL-REF' },
      kund: { namn: 'Lomma kommun', billing_reference: 'KOMMUNEN', contact_person: null },
    }
    const egenKod = referensStege({ ...bas, enhet: { namn: 'E', billing_reference: 'EGEN', contact_person: null } })
    expect(kallaText(egenKod, 'enhet')).toBe('eget värde')
    const avtalet = referensStege({ ...bas, enhet: { namn: 'E', billing_reference: '  ', contact_person: null } })
    expect(avtalet.find((s) => s.galler)?.niva).toBe('avtal')
    const ingen = referensStege({ ...bas, avtal: null, kund: { ...bas.kund, billing_reference: null }, enhet: { namn: 'E', billing_reference: null, contact_person: null } })
    expect(kallaText(ingen, 'enhet')).toBe('saknas')
  })

  it('kontakt och takt följer sina kedjor', () => {
    const kontakt = kontaktStege({
      enhet: { namn: 'Boendet', billing_reference: null, contact_person: null },
      region: { namn: 'Södra', billing_reference: null, contact_person: 'Regionchef Södra' },
      del: null,
      avtal: null,
      kund: { namn: 'Lomma kommun', billing_reference: null, contact_person: 'Kontoret' },
    })
    expect(kontakt.find((s) => s.galler)?.varde).toBe('Regionchef Södra')
    const takt = taktStege({
      enhet: { namn: 'A', billing_reference: null, contact_person: null },
      region: null,
      del: { namn: 'Pos. 2', invoice_reference: null, contact_person: null, visit_frequency: null, visits_per_year: 2 },
      avtal: { namn: 'Avtalet', visit_frequency: 'quarterly' },
      kund: { namn: 'K', billing_reference: null, contact_person: null },
      enhetensTakt: null,
    })
    expect(takt.find((s) => s.galler)).toMatchObject({ niva: 'del', varde: '2 besök per år' })
  })

  it('taktText', () => {
    expect(taktText({ value: 'monthly', visitsPerYear: null })).toBe('12 besök per år')
    expect(taktText({ value: 'custom', visitsPerYear: null })).toBe('Anpassad')
    expect(taktText(null)).toBeNull()
  })
})
