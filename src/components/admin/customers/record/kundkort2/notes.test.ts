import { describe, it, expect } from 'vitest'
import type { RecordContract, RecordContractSite, RecordCustomer } from '../../../../../hooks/useCustomerRecord'
import type { ContractPart } from '../../../../../types/contractParts'
import type { CustomerNote } from '../../../../../types/customerNotes'
import { buildTree } from './selection'
import { dateFromKey, filterNotes, groupNotes, isFlagged, isOverdue, keyFromDate, noteTarget, noteTodos, noteWhere, openNoteCount, plusDate, sortNotes } from './notes'

const cust = (id: string, site_name: string | null = null) =>
  ({ id, company_name: `Bolag ${id}`, site_name, parent_customer_id: id === 'hk' ? null : 'hk', billing_reference: null }) as unknown as RecordCustomer
const site = (id: string, customerId: string, extra: Partial<RecordContractSite> = {}): RecordContractSite => ({
  id,
  contract_id: 'c1',
  customer_id: customerId,
  active_from: '2026-01-01',
  active_to: null,
  note: null,
  service_mode: 'inspection',
  part_id: null,
  ...extra,
})
const part = (id: string, position: string, name: string) =>
  ({ id, contract_id: 'c1', position, name, pricing_model: 'fixed', unit_price: 1000, sort_order: 0, created_at: '2026-12-01' }) as unknown as ContractPart

const model = buildTree({
  root: cust('hk'),
  units: [cust('e1', 'Avfallsanläggningen'), cust('e2', 'Reningsverket'), cust('e3', 'Brandstationen')],
  contracts: [{ id: 'c1', customer_id: 'hk', contract_type: 'Skadedjursavtal', label: null, covers_all_sites: false } as unknown as RecordContract],
  contractSites: [site('s1', 'e1', { part_id: 'p6' }), site('s2', 'e2', { part_id: 'p9' }), site('s3', 'e3', { service_mode: 'on_demand' })],
  partsByContract: new Map([['c1', [part('p6', '6', 'Avfall'), part('p9', '9', 'Reningsverk')]]]),
  stationsByUnit: null,
  schedules: [],
  pendingAddonUnits: new Set(),
  today: '2026-12-09',
})

const note = (id: string, extra: Partial<CustomerNote> = {}): CustomerNote => ({
  id,
  customer_id: 'hk',
  contract_id: null,
  part_id: null,
  kind: 'ovrigt',
  text: `Anteckning ${id}`,
  follow_up_date: null,
  done_at: null,
  done_by: null,
  done_by_name: null,
  created_by: null,
  created_by_name: 'Test',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  ...extra,
})

const notes = [
  note('kund'),
  note('avtal', { contract_id: 'c1' }),
  note('del6', { contract_id: 'c1', part_id: 'p6' }),
  note('e1', { customer_id: 'e1', contract_id: 'c1' }),
  note('e2', { customer_id: 'e2' }),
  note('e3', { customer_id: 'e3', contract_id: 'c1' }),
]
const ids = (rows: CustomerNote[]) => rows.map((n) => n.id).sort()

describe('filterNotes', () => {
  it('kunden visar allt, även enheternas', () => {
    expect(ids(filterNotes(notes, { kind: 'kund' }, model, 'hk'))).toEqual(ids(notes))
  })
  it('avtalet visar avtalets, delarnas och enheternas men inte kundens egna', () => {
    expect(ids(filterNotes(notes, { kind: 'avtal', contractId: 'c1' }, model, 'hk'))).toEqual(['avtal', 'del6', 'e1', 'e2', 'e3'])
  })
  it('delen visar delens och dess enheters', () => {
    expect(ids(filterNotes(notes, { kind: 'del', contractId: 'c1', partId: 'p6' }, model, 'hk'))).toEqual(['del6', 'e1'])
    expect(ids(filterNotes(notes, { kind: 'del', contractId: 'c1', partId: 'p9' }, model, 'hk'))).toEqual(['e2'])
  })
  it('avropet visar avropsenheternas, enheten bara sina', () => {
    expect(ids(filterNotes(notes, { kind: 'avrop', contractId: 'c1' }, model, 'hk'))).toEqual(['e3'])
    expect(ids(filterNotes(notes, { kind: 'enhet', contractId: 'c1', unitId: 'e1' }, model, 'hk'))).toEqual(['e1'])
  })
})

describe('noteTarget', () => {
  it('följer urvalet, avropet tar ingen ny anteckning', () => {
    expect(noteTarget({ kind: 'kund' }, model, 'hk')).toEqual({ customer_id: 'hk', contract_id: null, part_id: null })
    expect(noteTarget({ kind: 'del', contractId: 'c1', partId: 'p9' }, model, 'hk')).toEqual({ customer_id: 'hk', contract_id: 'c1', part_id: 'p9' })
    expect(noteTarget({ kind: 'enhet', contractId: 'c1', unitId: 'e2' }, model, 'hk')).toEqual({ customer_id: 'e2', contract_id: 'c1', part_id: null })
    expect(noteTarget({ kind: 'avrop', contractId: 'c1' }, model, 'hk')).toBeNull()
  })
})

describe('ordning, punkt och Att göra', () => {
  const today = '2026-12-09'
  const rows = [
    note('a', { created_at: '2026-12-05T10:00:00Z' }),
    note('b', { kind: 'viktigt' }),
    note('c', { kind: 'uppfoljning', follow_up_date: '2026-12-08', customer_id: 'e1', contract_id: 'c1' }),
    note('d', { kind: 'uppfoljning', follow_up_date: '2026-12-20' }),
    note('e', { kind: 'viktigt', done_at: '2026-12-02T10:00:00Z' }),
  ]
  it('viktigt först, sedan närmaste uppföljning, klara sist', () => {
    expect(sortNotes(rows).map((n) => n.id)).toEqual(['b', 'c', 'd', 'a', 'e'])
  })
  it('orange punkt för öppna viktiga och förfallna uppföljningar', () => {
    expect(rows.filter((n) => isFlagged(n, today)).map((n) => n.id)).toEqual(['b', 'c'])
    expect(isOverdue(note('x', { follow_up_date: today }), today)).toBe(true)
  })
  it('förfallen uppföljning blir en rad i Att göra med enhetens namn', () => {
    const names = { unit: (id: string) => (id === 'e1' ? 'Avfallsanläggningen' : null), contract: () => 'Avtalet' }
    const todos = noteTodos(rows, today, (n) => noteWhere(n, { kind: 'kund' }, model, 'hk', names))
    expect(todos).toHaveLength(1)
    expect(todos[0]).toMatchObject({ key: 'n:c', noteId: 'c', rubrik: 'Uppföljning 2026-12-08, Avfallsanläggningen' })
  })
  it('delens namn när anteckningen sitter på en del', () => {
    const names = { unit: () => null, contract: () => 'Avtalet' }
    expect(noteWhere(notes[2], { kind: 'kund' }, model, 'hk', names)).toBe('Pos. 6 Avfall')
    expect(noteWhere(notes[2], { kind: 'del', contractId: 'c1', partId: 'p6' }, model, 'hk', names)).toBeNull()
  })
})

describe('fliken Anteckningar', () => {
  const rows = [
    note('o1', { created_at: '2026-12-01T10:00:00Z' }),
    note('o2', { created_at: '2026-12-05T10:00:00Z' }),
    note('v1', { kind: 'viktigt' }),
    note('u2', { kind: 'uppfoljning', follow_up_date: '2026-12-20' }),
    note('u1', { kind: 'uppfoljning', follow_up_date: '2026-12-08' }),
    note('k1', { kind: 'viktigt', done_at: '2026-12-02T10:00:00Z' }),
  ]
  it('grupperar per sort, uppföljning på datum, klara för sig', () => {
    const g = groupNotes(rows)
    expect(g.viktigt.map((n) => n.id)).toEqual(['v1'])
    expect(g.uppfoljning.map((n) => n.id)).toEqual(['u1', 'u2'])
    expect(g.ovrigt.map((n) => n.id)).toEqual(['o2', 'o1'])
    expect(g.klara.map((n) => n.id)).toEqual(['k1'])
    expect(openNoteCount(rows)).toBe(5)
    expect(openNoteCount(null)).toBe(0)
  })
  it('datum räknas i lokal tid', () => {
    expect(plusDate('2026-12-28', 7, 'dagar')).toBe('2027-01-04')
    expect(plusDate('2026-03-28', 2, 'dagar')).toBe('2026-03-30')
    expect(plusDate('2026-01-31', 1, 'manader')).toBe('2026-02-28')
    expect(plusDate('2026-12-09', 1, 'manader')).toBe('2027-01-09')
    expect(keyFromDate(dateFromKey('2026-03-29'))).toBe('2026-03-29')
    expect(dateFromKey('')).toBeNull()
    expect(keyFromDate(null)).toBe('')
  })
})
