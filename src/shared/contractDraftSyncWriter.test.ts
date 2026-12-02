import { describe, expect, it } from 'vitest'
import { replaceContractDraftRows, sameDraftItems, type ExpectedDraftItem } from './contractDraftSyncRunner'
import { handEditedBySignature } from './contractDraftSync'
import type { InvoiceRowSpec } from './contractInvoiceRows'

// Låtsasdatabas med tillstånd: en faktura och dess rader. Filtren på
// uppdateringen av fakturan tillämpas (eq, in, is), så jämför-och-byt prövas
// på riktigt. failOn stoppar en operation (avbrott).
type Item = ExpectedDraftItem & { invoice_id: string; created_at: string }
function fakeDb(init: {
  rpcMissing: boolean
  invoice: Record<string, unknown>
  items: ExpectedDraftItem[]
  failOn?: 'delete' | 'insert'
}) {
  const state = {
    invoice: { id: 'inv1', generated_signature: null, generated_at: null, is_historical: false, ...init.invoice } as Record<string, unknown>,
    items: init.items.map((it, i) => ({ ...it, invoice_id: 'inv1', created_at: `2026-10-01T00:00:0${i}Z` })) as Item[],
    ops: [] as string[],
  }
  let rpcCalls = 0
  let nextId = 100
  const from = (table: string) => {
    let op = 'select'
    let payload: Record<string, unknown> | Record<string, unknown>[] | null = null
    const filters: Array<[string, string, unknown]> = []
    const b: Record<string, unknown> = {}
    const f = (kind: string) => (col: string, val: unknown) => {
      filters.push([kind, col, val])
      return b
    }
    const matches = (row: Record<string, unknown>) =>
      filters.every(([k, c, v]) => {
        if (k === 'eq') return row[c] === v
        if (k === 'is') return (row[c] ?? null) === v
        if (k === 'in') return (v as unknown[]).includes(row[c])
        return true
      })
    const run = async () => {
      if (table === 'invoices') {
        if (op === 'update') {
          if (!matches(state.invoice)) return { data: [], error: null }
          state.ops.push('update_invoice')
          Object.assign(state.invoice, payload)
          return { data: [{ id: 'inv1' }], error: null }
        }
        return { data: [{ id: 'inv1' }], error: null }
      }
      if (table === 'invoice_items') {
        if (op === 'insert') {
          if (init.failOn === 'insert') return { data: null, error: { message: 'avbrott' } }
          state.ops.push('insert')
          for (const r of payload as Record<string, unknown>[]) state.items.push({ ...(r as unknown as Item), id: `n${nextId++}` })
          return { data: null, error: null }
        }
        if (op === 'delete') {
          if (init.failOn === 'delete') return { data: null, error: { message: 'avbrott' } }
          state.ops.push('delete')
          const ids = (filters.find(([k, c]) => k === 'in' && c === 'id')?.[2] ?? []) as string[]
          state.items = state.items.filter((it) => !ids.includes(it.id))
          return { data: null, error: null }
        }
      }
      return { data: [], error: null }
    }
    Object.assign(b, {
      select: () => b,
      eq: f('eq'),
      in: f('in'),
      is: f('is'),
      limit: () => b,
      update: (p: Record<string, unknown>) => {
        op = 'update'
        payload = p
        return b
      },
      delete: () => {
        op = 'delete'
        return b
      },
      insert: (p: Record<string, unknown>[]) => {
        op = 'insert'
        payload = p
        return run()
      },
      maybeSingle: async () => ({ data: { ...state.invoice, invoice_items: state.items.map((it) => ({ ...it })) }, error: null }),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => run().then(res, rej),
    })
    return b
  }
  const sb = {
    from,
    rpc: async () => {
      rpcCalls++
      if (init.rpcMissing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
      return { data: { ok: true, status: 'pending_approval' }, error: null }
    },
  }
  return { sb: sb as never, state, rpcCount: () => rpcCalls }
}

const rows: InvoiceRowSpec[] = [
  { contract_id: 'c1', line_kind: 'premium', article_code: null, article_name: 'Årspremie', quantity: 1, unit_price: 25377, total_price: 25377, vat_rate: 25, discount_percent: 0 },
  { contract_id: 'c1', line_kind: 'index_note', article_code: null, article_name: 'Indexuppräkning 3,6 %', quantity: 0, unit_price: 0, total_price: 0, vat_rate: 25, discount_percent: 0 },
]
const current: ExpectedDraftItem[] = [{ id: 'row1', line_kind: 'premium', article_name: 'Årspremie', quantity: 1, unit_price: 24495, total_price: 24495 }]
const editable = { status: 'ready', invoice_type: 'contract', invoice_number: 'INV-202610-0001', fortnox_document_number: null }
const args = { invoiceId: 'inv1', expectedItems: current, rows, marking: null, notes: null }

describe('radbytet på ett avtalsutkast', () => {
  it('med databasfunktionen: i en transaktion, inga radbyten från klienten', async () => {
    const f = fakeDb({ rpcMissing: false, invoice: editable, items: current })
    const r = await replaceContractDraftRows(f.sb, args)
    expect(r).toEqual({ ok: true, status: 'pending_approval', atomic: true })
    expect(f.state.ops).toEqual([])
  })

  it('utan databasfunktionen: fakturan först, nya rader före borttagning av de gamla, atomic false', async () => {
    const f = fakeDb({ rpcMissing: true, invoice: editable, items: current })
    const r = await replaceContractDraftRows(f.sb, args)
    expect(r).toEqual({ ok: true, status: 'pending_approval', atomic: false })
    expect(f.state.ops).toEqual(['update_invoice', 'insert', 'delete'])
    expect(f.state.items.map((it) => it.total_price)).toEqual([25377, 0])
    expect(f.state.invoice).toMatchObject({ subtotal: 25377, vat_amount: 6344.25, total_amount: 31721.25, status: 'pending_approval' })
    expect(String(f.state.invoice.generated_signature)).toMatch(/^v1:/)
    // Signaturen stämmer med raderna efter bytet
    expect(handEditedBySignature(f.state.invoice, f.state.items)).toBe(false)
    // Funktionen provas inte igen i samma klient
    expect(f.rpcCount()).toBe(1)
  })

  it('två samtidiga körningar: en uppsättning rader, den andra avbryts som "räknas om av en annan körning"', async () => {
    const f = fakeDb({ rpcMissing: true, invoice: editable, items: current })
    const [a, b] = await Promise.all([replaceContractDraftRows(f.sb, args), replaceContractDraftRows(f.sb, args)])
    const results = [a, b]
    expect(results.filter((x) => x.ok)).toHaveLength(1)
    expect(results.find((x) => !x.ok)).toEqual({ ok: false, reason: 'concurrent' })
    expect(f.state.items.map((it) => it.total_price)).toEqual([25377, 0])
    expect(f.state.ops.filter((o) => o === 'insert')).toHaveLength(1)
  })

  it('avbrott efter inläggningen: gamla och nya rader finns kvar och signaturen stämmer inte', async () => {
    const f = fakeDb({ rpcMissing: true, invoice: editable, items: current, failOn: 'delete' })
    const r = await replaceContractDraftRows(f.sb, args)
    expect(r.ok).toBe(false)
    expect(f.state.items.map((it) => it.total_price)).toEqual([24495, 25377, 0])
    expect(handEditedBySignature(f.state.invoice, f.state.items)).toBe(true)
  })

  it('ändrade rader, Fortnox-nummer, skickad, historisk eller makulerad stoppar bytet innan något skrivs', async () => {
    const cases: Array<[Record<string, unknown>, ExpectedDraftItem[], string]> = [
      [editable, [{ ...current[0], unit_price: 20000, total_price: 20000 }], 'changed'],
      [{ ...editable, fortnox_document_number: '123' }, current, 'locked_fortnox'],
      [{ ...editable, status: 'sent' }, current, 'locked_status'],
      [{ ...editable, status: 'cancelled' }, current, 'locked_status'],
      [{ ...editable, is_historical: true }, current, 'locked_status'],
    ]
    for (const [invoice, items, reason] of cases) {
      const f = fakeDb({ rpcMissing: true, invoice, items })
      expect(await replaceContractDraftRows(f.sb, args)).toEqual({ ok: false, reason })
      expect(f.state.ops).toEqual([])
    }
  })

  it('samma rader oavsett ordning och talform', () => {
    const a: ExpectedDraftItem[] = [
      { id: '1', line_kind: 'premium', article_name: 'A', quantity: 1, unit_price: '100.00', total_price: 100 },
      { id: '2', line_kind: 'index_note', article_name: 'B', quantity: 0, unit_price: 0, total_price: 0 },
    ]
    expect(sameDraftItems(a, [...a].reverse())).toBe(true)
    expect(sameDraftItems(a, [a[0]])).toBe(false)
  })
})
