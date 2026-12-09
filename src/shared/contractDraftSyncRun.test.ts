import { describe, expect, it } from 'vitest'
import { buildDraftContext, runDraftSync, targetForDraft, type SyncContractRow, type SyncDraft } from './contractDraftSyncRunner'
import { keylessInvoiceCoversAll } from './addonPlanV2'
import type { AddonV2Inputs } from './addonV2Loader'
import type { EquipmentLine } from './contractPlanner'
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
    if (name === 'contract_draft_replace_rows' || name === 'contract_draft_replace_rows_keyed') return { data: { ok: true, status: 'pending_approval' }, error: null }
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

// ---------------------------------------------------------------------------
// Tilläggsutkast utan märkningsnyckel (2026-12-09): hemgrupp i stället för
// Planera fakturor

describe('tilläggsutkast utan märkningsnyckel får sin hemgrupp', () => {
  const v2Contract: SyncContractRow = { ...contract, addon_rules: 'v2' }
  const eqLine = (id: string, marking: string, stations: string[], unit: string): EquipmentLine => ({
    id,
    contract_id: 'c1',
    name: 'Mekanisk fälla (tilläggsstation)',
    code: '602',
    quantity: stations.length,
    unit_price_annual: 2348,
    unit_price_month: 2348 / 12,
    vat_rate: 25,
    billing_model: 'per_year',
    billing_start_date: null,
    station_ids: stations,
    site_customer_id: `U-${id}`,
    unit_name: unit,
    marking,
  })
  const lines = [eqLine('A', 'YX201', ['a1'], 'Björnhyttan'), eqLine('B', 'YX206', ['b1', 'b2'], 'Gonäs')]
  const v2Inputs: AddonV2Inputs = { split: true, lines, coverage: [], gaps: [], gapError: null, billingGroups: [], groupSplit: true }

  async function ctxV2() {
    return buildDraftContext({} as never, v2Contract, {
      today: '2026-11-25',
      fortnoxRanges: [],
      billingReference: null,
      raw: { steps, items: [], ledger: [] },
      v2Inputs,
    })
  }
  // Ett gammalt utkast med båda märkningarnas rader (före delningen)
  async function oldDraft(over: Partial<SyncDraft> = {}): Promise<{ draft: SyncDraft; byKey: Map<string, InvoiceRowSpec[]> }> {
    const ctx = await ctxV2()
    const byKey = new Map<string, InvoiceRowSpec[]>()
    for (const key of ['YX201', 'YX206']) {
      const t = targetForDraft(
        draftWith([], { contract_invoice_kind: 'equipment', marking_key: key }),
        new Map([['c1', ctx]]),
        'current'
      )
      byKey.set(key, t!.rows)
    }
    const all = [...byKey.get('YX201')!, ...byKey.get('YX206')!]
    const draft = draftWith(all, { contract_invoice_kind: 'equipment', ...over })
    draft.invoice_items = draft.invoice_items.map((it, i) => ({ ...it, station_ids: all[i].station_ids ?? null }))
    return { draft, byKey }
  }
  const tablesV2 = (draft: SyncDraft) => ({ ...tablesFor(draft), contracts: [v2Contract] })
  const run = (sb: never, dryRun = false) =>
    runDraftSync(sb, { contractIds: ['c1'], today: '2026-11-25', dryRun, v2Inputs: new Map([['c1', v2Inputs]]), raw: new Map([['c1', { steps, items: [], ledger: [] }]]) })

  it('planen har en tilläggsperiod per märkning', async () => {
    const { byKey } = await oldDraft()
    expect(byKey.get('YX201')!.map((r) => r.station_ids)).toEqual([['a1']])
    expect(byKey.get('YX206')!.map((r) => r.station_ids)).toEqual([['b1', 'b2']])
  })

  it('utan märkning: gruppen med flest av utkastets stationer, nyckel och märkning skrivs med raderna', async () => {
    const { draft, byKey } = await oldDraft()
    const db = fakeDb(tablesV2(draft))
    const r = await run(db.sb)
    expect(r.left).toEqual([])
    expect(r.updated.map((u) => [u.invoiceNumber, u.assign, u.subtotalBefore, u.subtotalAfter])).toEqual([
      ['INV-202610-0001', { markingKey: 'YX206', marking: 'YX206' }, 3 * 2348, 2 * 2348],
    ])
    const call = db.rpcs.find((x) => x.name === 'contract_draft_replace_rows_keyed')!
    const p = call.params as { p_marking_key: string; p_invoice_marking: string; p_items: Array<{ station_ids: string[] }> }
    expect(p.p_marking_key).toBe('YX206')
    expect(p.p_invoice_marking).toBe('YX206')
    expect(p.p_items.map((x) => x.station_ids)).toEqual(byKey.get('YX206')!.map((x) => x.station_ids))
    // Bara den nya funktionen: nyckeln och raderna i samma transaktion
    expect(db.rpcs.some((x) => x.name === 'contract_draft_replace_rows')).toBe(false)
  })

  it('märkningen på utkastet vinner över antalet stationer', async () => {
    const { draft } = await oldDraft({ invoice_marking: 'yx201' })
    const db = fakeDb(tablesV2(draft))
    const r = await run(db.sb)
    expect(r.updated.map((u) => [u.assign?.markingKey, u.subtotalAfter])).toEqual([['YX201', 2348]])
  })

  it('samma belopp som hemgruppen: nyckeln skrivs ändå', async () => {
    const { byKey } = await oldDraft()
    const rows = byKey.get('YX206')!
    const d = draftWith(rows, { contract_invoice_kind: 'equipment' })
    d.invoice_items = d.invoice_items.map((it, i) => ({ ...it, station_ids: rows[i].station_ids ?? null }))
    const db = fakeDb(tablesV2(d))
    const r = await run(db.sb)
    expect(r.unchanged).toBe(0)
    expect(r.updated.map((u) => u.assign?.markingKey)).toEqual(['YX206'])
  })

  it('torrkörning skriver ingenting', async () => {
    const { draft } = await oldDraft()
    const db = fakeDb(tablesV2(draft))
    const r = await run(db.sb, true)
    expect(r.updated.map((u) => u.assign?.markingKey)).toEqual(['YX206'])
    expect(db.rpcs.filter((x) => x.name.startsWith('contract_draft_replace'))).toEqual([])
    expect(db.writes).toEqual([])
  })

  it('ändrat för hand (signaturen stämmer inte): lämnas orört med texten Ändrat för hand', async () => {
    const { draft } = await oldDraft({ generated_signature: 'v1:annan' })
    const db = fakeDb(tablesV2(draft))
    const r = await run(db.sb)
    expect(r.updated).toEqual([])
    expect(r.left.map((l) => l.action)).toEqual(['hand_edited'])
    expect(db.rpcs.filter((x) => x.name.startsWith('contract_draft_replace'))).toEqual([])
    expect(
      decideDraftSync({ invoice: { status: 'pending_approval' }, currentRows: [{ line_kind: 'premium', total_price: 1, quantity: 1 }], targetRows: [{ line_kind: 'premium', total_price: 2, quantity: 1 }] }).reason
    ).toBe('Ändrat för hand, kontrollera')
  })

  it('inga dubbletter: ett utkast med nyckel täcker bara sin grupp, utan nyckel och omräknat bara gruppen utan märkning', async () => {
    const ctx = await ctxV2()
    const contexts = new Map([['c1', ctx]])
    const keyed = targetForDraft(draftWith([], { contract_invoice_kind: 'equipment', marking_key: 'YX206' }), contexts, 'current')!
    expect(keyed.assign).toBeUndefined()
    expect(keyed.rows.flatMap((r) => r.station_ids ?? [])).toEqual(['b1', 'b2'])
    // Nattjobbets regel för fakturor utan nyckel
    expect(keylessInvoiceCoversAll({ status: 'pending_approval', signed: false }, true)).toBe(true)
    expect(keylessInvoiceCoversAll({ status: 'pending_approval', signed: true }, true)).toBe(false)
    expect(keylessInvoiceCoversAll({ status: 'sent', signed: true }, true)).toBe(true)
    expect(keylessInvoiceCoversAll({ status: 'pending_approval', signed: true, invoice_number: 'F-1' }, true)).toBe(true)
    expect(keylessInvoiceCoversAll({ status: 'pending_approval', signed: true }, false)).toBe(true)
  })
})
