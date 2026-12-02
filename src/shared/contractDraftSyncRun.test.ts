import { describe, expect, it } from 'vitest'
import { buildDraftContext, runDraftSync, targetForDraft, type SyncContractRow, type SyncDraft } from './contractDraftSyncRunner'
import { decideDraftSync } from './contractDraftSync'
import { draftSignature } from './draftSignature'
import type { ContractSourceStepRow, InvoiceRowSpec } from './contractInvoiceRows'

// Låtsasklient: varje tabell svarar med sina rader oavsett filter, uppdateringar och rpc sparas.
function fakeDb(tables: Record<string, unknown[]>) {
  const writes: Array<{ table: string; op: string; payload: unknown; filters: Array<[string, string, unknown]> }> = []
  const rpcs: Array<{ name: string; params: unknown }> = []
  const from = (table: string) => {
    let op = 'select'
    let payload: unknown = null
    const filters: Array<[string, string, unknown]> = []
    const b: Record<string, unknown> = {}
    const f = (kind: string) => (col: string, val: unknown) => {
      filters.push([kind, col, val])
      return b
    }
    Object.assign(b, {
      select: () => b,
      eq: f('eq'),
      in: f('in'),
      is: f('is'),
      neq: f('neq'),
      like: f('like'),
      not: () => b,
      order: () => b,
      limit: () => b,
      range: () => b,
      update: (p: unknown) => {
        op = 'update'
        payload = p
        return b
      },
      maybeSingle: () => Promise.resolve({ data: (tables[table] ?? [])[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
        if (op === 'update') {
          writes.push({ table, op, payload, filters })
          return Promise.resolve({ data: [{ id: 'x' }], error: null }).then(res, rej)
        }
        return Promise.resolve({ data: tables[table] ?? [], error: null }).then(res, rej)
      },
    })
    return b
  }
  const rpc = async (name: string, params: unknown) => {
    rpcs.push({ name, params })
    if (name === 'contract_addon_ledger') return { data: [], error: null }
    if (name === 'contract_draft_replace_rows') return { data: { ok: true, status: 'pending_approval' }, error: null }
    return { data: null, error: { code: 'PGRST202', message: 'saknas' } }
  }
  return { sb: { from, rpc } as never, writes, rpcs }
}

const contract: SyncContractRow = {
  id: 'c1',
  customer_id: 'k1',
  status: 'active',
  annual_value: 25000,
  contract_start_date: '2025-12-01',
  contract_end_date: '2028-11-30',
  terminated_at: null,
  billing_frequency: 'annual',
  billing_anchor_month: 12,
  billing_active: true,
  notice_period_months: 3,
  display_name: 'Avtal',
}
// Tillägg vid ärendeavslut (teknikern): steget finns, ingen planen-före
const steps: ContractSourceStepRow[] = [
  { effective_from: '2025-12-01', annual_value: 24495, event_type: 'start', source: 'oneflow', created_at: '2025-11-01T10:00:00Z' },
  { effective_from: '2026-12-01', annual_value: 25000, event_type: 'addition', source: 'karta', note: null, created_at: '2026-11-20T10:00:00Z' },
]

const draftWith = (rows: InvoiceRowSpec[], over: Partial<SyncDraft> = {}): SyncDraft => ({
  id: 'inv1',
  customer_id: 'k1',
  invoice_number: 'INV-202610-0001',
  status: 'pending_approval',
  fortnox_document_number: null,
  billing_period_start: '2026-12-01',
  billing_period_end: '2027-11-30',
  is_consolidated: false,
  contract_id: 'c1',
  contract_invoice_kind: 'premium',
  marking_key: null,
  addon_billing_group_id: null,
  invoice_marking: null,
  notes: null,
  subtotal: rows.reduce((s, r) => s + r.total_price, 0),
  generated_signature: null,
  invoice_items: rows.map((r, i) => ({
    id: `row${i}`,
    contract_id: r.contract_id,
    line_kind: r.line_kind,
    article_code: r.article_code,
    article_name: r.article_name,
    quantity: r.quantity,
    unit_price: r.unit_price,
    total_price: r.total_price,
    vat_rate: r.vat_rate,
    discount_percent: r.discount_percent,
  })),
  ...over,
})

async function planRows(): Promise<InvoiceRowSpec[]> {
  const ctx = await buildDraftContext({} as never, contract, {
    today: '2026-11-25',
    fortnoxRanges: [],
    billingReference: null,
    raw: { steps, items: [], ledger: [] },
  })
  return targetForDraft(draftWith([]), new Map([['c1', ctx]]), 'current')!.rows
}

const tablesFor = (draft: SyncDraft) => ({
  invoices: [draft],
  invoice_items: [],
  contracts: [contract],
  contract_premium_events: steps,
  case_billing_items: [],
  customers: [{ id: 'k1', billing_reference: null }],
  contract_index_addon_uplifts: [],
})

describe('sändningen och utkast utan signatur', () => {
  it('utan signatur, skiljer sig från planen, ingen planen-före: räknas om vid sändning', async () => {
    const rows = await planRows()
    expect(rows.map((r) => r.total_price)).toEqual([25000])
    const old = draftWith(rows.map((r) => ({ ...r, unit_price: 24495, total_price: 24495 })))
    // Nattjobbet och avtalskartan: lämnas (ingen signatur, ingen planen-före)
    expect(decideDraftSync({ invoice: old, currentRows: old.invoice_items, targetRows: rows }).action).toBe('hand_edited')
    // Sändningen: räknas om som före 3.134
    const db = fakeDb(tablesFor(old))
    const r = await runDraftSync(db.sb, { contractIds: ['c1'], invoiceIds: ['inv1'], today: '2026-11-25', dryRun: false, includeStarted: true, unsignedIsUntouched: true })
    expect(r.updated.map((u) => [u.invoiceId, u.untouchedBy, u.subtotalAfter])).toEqual([['inv1', 'unsigned_send', 25000]])
    expect(db.rpcs.some((x) => x.name === 'contract_draft_replace_rows')).toBe(true)
  })

  it('med signatur som inte stämmer: skickas som det är', async () => {
    const rows = await planRows()
    const signedOld = draftWith(rows.map((r) => ({ ...r, unit_price: 24495, total_price: 24495 })), { generated_signature: 'v1:annan' })
    const db = fakeDb(tablesFor(signedOld))
    const r = await runDraftSync(db.sb, { contractIds: ['c1'], invoiceIds: ['inv1'], today: '2026-11-25', dryRun: false, includeStarted: true, unsignedIsUntouched: true })
    expect(r.updated).toEqual([])
    expect(r.left.map((l) => l.action)).toEqual(['hand_edited'])
    expect(db.rpcs.some((x) => x.name === 'contract_draft_replace_rows')).toBe(false)
  })

  it('samlade fakturor utan signatur räknas inte om vid sändning (som förut)', () => {
    const a = { contract_id: 'c1', line_kind: 'premium', total_price: 100, quantity: 1 }
    const b = { contract_id: 'c2', line_kind: 'premium', total_price: 100, quantity: 1 }
    const d = decideDraftSync({
      invoice: { status: 'pending_approval', is_consolidated: true },
      currentRows: [a, b],
      targetRows: [a, { ...b, total_price: 110 }],
      unsignedIsUntouched: true,
    })
    expect(d.action).toBe('hand_edited')
  })
})

describe('signatur på utkast som redan stämmer', () => {
  it('exakt som planen och utan signatur: bara signaturen skrivs, villkorat', async () => {
    const rows = await planRows()
    const exact = draftWith(rows)
    const db = fakeDb(tablesFor(exact))
    const r = await runDraftSync(db.sb, { contractIds: ['c1'], today: '2026-11-25', dryRun: false })
    expect(r.unchanged).toBe(1)
    expect(r.signed).toBe(1)
    expect(r.updated).toEqual([])
    const w = db.writes.find((x) => x.table === 'invoices')!
    expect(Object.keys(w.payload as object).sort()).toEqual(['generated_at', 'generated_signature'])
    expect((w.payload as { generated_signature: string }).generated_signature).toBe(draftSignature(rows, { invoice_marking: null, notes: null }))
    expect(w.filters).toEqual(
      expect.arrayContaining([
        ['is', 'generated_signature', null],
        ['in', 'status', ['draft', 'pending_approval', 'ready']],
        ['is', 'fortnox_document_number', null],
      ])
    )
    expect(db.rpcs.some((x) => x.name === 'contract_draft_replace_rows')).toBe(false)
  })

  it('torrkörning räknar men skriver inte; annan text eller redan signatur ger ingen signatur', async () => {
    const rows = await planRows()
    const dry = fakeDb(tablesFor(draftWith(rows)))
    const r = await runDraftSync(dry.sb, { contractIds: ['c1'], today: '2026-11-25', dryRun: true })
    expect(r.signed).toBe(1)
    expect(dry.writes).toEqual([])

    const otherText = fakeDb(tablesFor(draftWith(rows.map((x) => ({ ...x, article_name: 'Äldre text' })))))
    const r2 = await runDraftSync(otherText.sb, { contractIds: ['c1'], today: '2026-11-25', dryRun: false })
    expect(r2.unchanged).toBe(1)
    expect(r2.signed).toBe(0)
    expect(otherText.writes).toEqual([])

    const already = fakeDb(tablesFor(draftWith(rows, { generated_signature: draftSignature(rows, {}) })))
    const r3 = await runDraftSync(already.sb, { contractIds: ['c1'], today: '2026-11-25', dryRun: false })
    expect(r3.signed).toBe(0)
  })
})
