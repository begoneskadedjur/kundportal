import { describe, expect, it } from 'vitest'
import { amountSignature, differsOnlyInEquipment, draftSignature, matchesSignature, type SignatureRow } from './draftSignature'
import { decideDraftSync, handEditedBySignature, isDraftLocked } from './contractDraftSync'
import { buildDraftContext, isSyncCandidate, targetForDraft, type DraftSourcesRaw, type SyncContractRow, type SyncDraft } from './contractDraftSyncRunner'
import { revertAddonItems, upliftAddonItems, upliftedUnitPrice, waitingForIndex, EMPTY_INDEX_SETTINGS, type IndexStepLike } from './contractIndexation'
import { buildContractInvoiceRows, contractSourcesFromRows, type ContractSourceItemRow } from './contractInvoiceRows'
import type { IndexValueRow } from './indexSeries'

const premium = (total: number, over: Partial<SignatureRow> = {}): SignatureRow => ({
  contract_id: 'c1',
  line_kind: 'premium',
  article_code: 'AVT',
  article_name: 'Årspremie Avtal, 2026-12-01 t.o.m. 2027-11-30',
  quantity: 1,
  unit_price: total,
  total_price: total,
  vat_rate: 25,
  discount_percent: 0,
  ...over,
})
const note = (text: string): SignatureRow => ({ contract_id: 'c1', line_kind: 'index_note', article_code: null, article_name: text, quantity: 0, unit_price: 0, total_price: 0, vat_rate: 25 })
const eq = (total: number, qty = 2): SignatureRow => ({ contract_id: 'c1', line_kind: 'equipment_annual', article_code: 'TS', article_name: 'Ljusfälla', quantity: qty, unit_price: total / qty, total_price: total, vat_rate: 25 })

describe('signaturen', () => {
  it('är oberoende av radernas ordning och känslig för text, belopp, märkning och anteckning', () => {
    const rows = [premium(24495), note('Indexuppräkning 3,6 %')]
    const meta = { invoice_marking: 'REF-1', notes: 'Årspremie Avtal' }
    const sig = draftSignature(rows, meta)
    expect(sig).toMatch(/^v1:[0-9a-f]{28}$/)
    expect(draftSignature([...rows].reverse(), meta)).toBe(sig)
    expect(draftSignature([premium(24495.001), rows[1]], meta)).toBe(sig)
    expect(draftSignature([premium(24496), rows[1]], meta)).not.toBe(sig)
    expect(draftSignature([premium(24495, { article_name: 'Annan text' }), rows[1]], meta)).not.toBe(sig)
    // Märkning och anteckning ingår inte (de får ändras i fakturamodalen)
    expect(draftSignature(rows, { ...meta, invoice_marking: 'REF-2' })).toBe(sig)
    expect(draftSignature(rows, { ...meta, notes: 'Ändrad' })).toBe(sig)
    expect(matchesSignature(sig, rows, meta)).toBe(true)
    expect(matchesSignature(null, rows, meta)).toBe(false)
  })

  it('tar siffror som text och tal lika (PostgREST ger tal, planen ger tal)', () => {
    const a = [premium(100)]
    const b = [{ ...premium(100), quantity: '1', unit_price: '100.00', total_price: '100' }]
    expect(draftSignature(a)).toBe(draftSignature(b))
  })

  it('beloppsjämförelsen och skillnad bara i tillägg', () => {
    expect(amountSignature([premium(100), eq(200)])).toBe(amountSignature([eq(200), premium(100, { article_name: 'x' })]))
    expect(differsOnlyInEquipment([premium(100), eq(200)], [premium(100), eq(300, 3)])).toBe(true)
    expect(differsOnlyInEquipment([premium(100), eq(200)], [premium(110), eq(200)])).toBe(false)
  })
})

describe('beslutet per utkast', () => {
  const base = { status: 'pending_approval', fortnox_document_number: null, invoice_number: 'INV-202612-0001', invoice_marking: 'REF', notes: 'N' }
  const before = [premium(24495)]
  const after = [premium(25377), note('Indexuppräkning 3,6 %')]

  it('låst: Fortnox-nummer, F-import, skickad', () => {
    expect(decideDraftSync({ invoice: { ...base, fortnox_document_number: '123' }, currentRows: before, targetRows: after }).action).toBe('locked')
    expect(decideDraftSync({ invoice: { ...base, invoice_number: 'F-12' }, currentRows: before, targetRows: after }).action).toBe('locked')
    expect(decideDraftSync({ invoice: { ...base, status: 'sent' }, currentRows: before, targetRows: after }).action).toBe('locked')
    expect(isDraftLocked({ status: 'ready' })).toBe(false)
  })

  it('stämmer redan: rörs inte', () => {
    expect(decideDraftSync({ invoice: base, currentRows: after, targetRows: after }).action).toBe('unchanged')
  })

  it('saknar period i planen: lämnas', () => {
    expect(decideDraftSync({ invoice: base, currentRows: before, targetRows: null }).action).toBe('no_plan')
  })

  it('orört enligt signaturen: räknas om, godkänt går tillbaka', () => {
    const sig = draftSignature(before, { invoice_marking: 'REF', notes: 'N' })
    const d = decideDraftSync({ invoice: { ...base, status: 'ready', generated_signature: sig }, currentRows: before, targetRows: after })
    expect(d).toMatchObject({ action: 'update', untouchedBy: 'signature', resetsApproval: true })
  })

  it('ändrat för hand enligt signaturen: lämnas; ändrad märkning räknas inte som handändring', () => {
    const sig = draftSignature(before, { invoice_marking: 'REF', notes: 'N' })
    expect(decideDraftSync({ invoice: { ...base, generated_signature: sig }, currentRows: [premium(20000)], targetRows: after }).action).toBe('hand_edited')
    expect(decideDraftSync({ invoice: { ...base, invoice_marking: 'NY', notes: 'Ny anteckning', generated_signature: sig }, currentRows: before, targetRows: after }).action).toBe('update')
    expect(handEditedBySignature({ generated_signature: null }, before)).toBeNull()
  })

  it('utan signatur: orört bara om det motsvarar planen före ändringen', () => {
    expect(decideDraftSync({ invoice: base, currentRows: before, targetRows: after, baselineRows: before })).toMatchObject({ action: 'update', untouchedBy: 'baseline' })
    expect(decideDraftSync({ invoice: base, currentRows: [premium(20000)], targetRows: after, baselineRows: before }).action).toBe('hand_edited')
    expect(decideDraftSync({ invoice: base, currentRows: before, targetRows: after }).action).toBe('hand_edited')
  })

  it('utan signatur: bara tilläggsraderna skiljer (nattjobbets regel för antalet stationer)', () => {
    const d = decideDraftSync({ invoice: base, currentRows: [premium(100), eq(200)], targetRows: [premium(100), eq(300, 3)] })
    expect(d).toMatchObject({ action: 'update', untouchedBy: 'equipment_only' })
  })

  it('samlad faktura utan signatur: regeln om tillägg gäller inte, avtalen jämförs var för sig', () => {
    const inv = { ...base, is_consolidated: true }
    const a = premium(100)
    const b = premium(100, { contract_id: 'c2' })
    expect(decideDraftSync({ invoice: inv, currentRows: [a, b], targetRows: [b, a] }).action).toBe('unchanged')
    expect(decideDraftSync({ invoice: inv, currentRows: [a, eq(200)], targetRows: [a, eq(300, 3)] }).action).toBe('hand_edited')
    const sig = draftSignature([a, b], { invoice_marking: 'REF', notes: 'N' })
    expect(decideDraftSync({ invoice: { ...inv, generated_signature: sig }, currentRows: [a, b], targetRows: [a, premium(110, { contract_id: 'c2' })] }).action).toBe('update')
  })
})

// ---------------------------------------------------------------------------
// Rutinen på riktiga källor (ingen databas: raderna skickas in)

const contract: SyncContractRow = {
  id: 'c1',
  customer_id: 'k1',
  annual_value: 24495,
  contract_start_date: '2025-12-01',
  contract_end_date: '2028-11-30',
  terminated_at: null,
  billing_frequency: 'annual',
  billing_anchor_month: 12,
  billing_active: true,
  notice_period_months: 3,
  display_name: 'Avtal',
}
const item = (over: Partial<ContractSourceItemRow>): ContractSourceItemRow => ({
  id: 'i1',
  article_code: 'TS',
  article_name: 'Ljusfälla',
  service_code: 'TS',
  service_name: 'Ljusfälla',
  quantity: 2,
  unit_price: 1000,
  total_price: 2000,
  vat_rate: 25,
  discount_percent: 0,
  billing_model: 'per_year',
  ...over,
})
const raw = (steps: IndexStepLike[], items: ContractSourceItemRow[] = []): DraftSourcesRaw => ({
  steps: steps.map((s) => ({ ...s, annual_value: Number(s.annual_value) })),
  items,
  ledger: [],
})
const fakeSb = {} as never
const START: IndexStepLike[] = [{ effective_from: '2025-12-01', annual_value: 24495, event_type: 'start', source: 'oneflow' }]
const AUTO: IndexStepLike = {
  effective_from: '2026-12-01',
  annual_value: 25377,
  event_type: 'indexation',
  source: 'auto_index',
  percent: 3.6,
  note: 'Indexuppräkning 3,6 % enligt Arbetskostnadsindex (AKI), juli 2025 till juli 2026',
}
const draftOf = (rows: ReturnType<typeof buildContractInvoiceRows>, over: Partial<SyncDraft> = {}): SyncDraft => ({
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

describe('rutinen: planen nu och planen före ändringen', () => {
  const ctxOpts = { today: '2026-10-25', fortnoxRanges: [], billingReference: null }

  it('utkast utan signatur från före indexsteget räknas om, med textraden', async () => {
    const ctx = await buildDraftContext(fakeSb, contract, { ...ctxOpts, raw: raw([...START, AUTO]) })
    expect(ctx.baseline).not.toBeNull()
    const contexts = new Map([['c1', ctx]])
    // Utkastet som Planera fakturor skrev före steget
    const pre = targetForDraft(draftOf([]), contexts, 'baseline')!
    expect(pre.rows.map((r) => r.total_price)).toEqual([24495])
    const draft = draftOf(pre.rows)
    const now = targetForDraft(draft, contexts, 'current')!
    expect(now.rows.map((r) => [r.line_kind, r.total_price])).toEqual([
      ['premium', 25377],
      ['index_note', 0],
    ])
    const d = decideDraftSync({ invoice: draft, currentRows: draft.invoice_items, targetRows: now.rows, baselineRows: pre.rows })
    expect(d).toMatchObject({ action: 'update', untouchedBy: 'baseline' })
  })

  it('avtal utan ändring: ingen planen-före, utkastet stämmer och rörs inte', async () => {
    const ctx = await buildDraftContext(fakeSb, contract, { ...ctxOpts, raw: raw(START) })
    expect(ctx.baseline).toBeNull()
    const contexts = new Map([['c1', ctx]])
    const target = targetForDraft(draftOf([]), contexts, 'current')!
    const draft = draftOf(target.rows)
    expect(decideDraftSync({ invoice: draft, currentRows: draft.invoice_items, targetRows: target.rows }).action).toBe('unchanged')
  })

  it('handändrat utkast utan signatur lämnas', async () => {
    const ctx = await buildDraftContext(fakeSb, contract, { ...ctxOpts, raw: raw([...START, AUTO]) })
    const contexts = new Map([['c1', ctx]])
    const pre = targetForDraft(draftOf([]), contexts, 'baseline')!
    const edited = draftOf(pre.rows.map((r) => ({ ...r, unit_price: 20000, total_price: 20000 })))
    const now = targetForDraft(edited, contexts, 'current')!
    expect(decideDraftSync({ invoice: edited, currentRows: edited.invoice_items, targetRows: now.rows, baselineRows: pre.rows }).action).toBe('hand_edited')
  })

  it('samlad faktura: alla avtals aktuella rader, bara när avtalen finns i planen', async () => {
    const c2: SyncContractRow = { ...contract, id: 'c2', annual_value: 10000, display_name: 'Avtal 2' }
    const ctx1 = await buildDraftContext(fakeSb, contract, { ...ctxOpts, raw: raw([...START, AUTO]) })
    const ctx2 = await buildDraftContext(fakeSb, c2, { ...ctxOpts, raw: raw([{ effective_from: '2025-12-01', annual_value: 10000, event_type: 'start' }]) })
    const contexts = new Map([
      ['c1', ctx1],
      ['c2', ctx2],
    ])
    const consolidated = draftOf(
      [
        { contract_id: 'c1', line_kind: 'premium', article_code: null, article_name: 'a', quantity: 1, unit_price: 24495, total_price: 24495, vat_rate: 25, discount_percent: 0 },
        { contract_id: 'c2', line_kind: 'premium', article_code: null, article_name: 'b', quantity: 1, unit_price: 10000, total_price: 10000, vat_rate: 25, discount_percent: 0 },
      ],
      { is_consolidated: true, contract_id: null }
    )
    const target = targetForDraft(consolidated, contexts, 'current')!
    expect(target.rows.filter((r) => r.line_kind === 'premium').map((r) => [r.contract_id, r.total_price])).toEqual([
      ['c1', 25377],
      ['c2', 10000],
    ])
    expect(targetForDraft(consolidated, new Map([['c1', ctx1]]), 'current')).toBeNull()
  })

  it('perioder som börjat före innevarande månad och glappfakturor prövas inte', () => {
    expect(isSyncCandidate({ billing_period_start: '2026-10-01', contract_invoice_kind: 'premium' }, '2026-11-15')).toBe(false)
    expect(isSyncCandidate({ billing_period_start: '2026-11-01', contract_invoice_kind: 'premium' }, '2026-11-15')).toBe(true)
    expect(isSyncCandidate({ billing_period_start: '2026-12-01', contract_invoice_kind: 'equipment_gap' }, '2026-11-15')).toBe(false)
  })
})

describe('tilläggen följer indexet', () => {
  it('samma avrundning som indexContracts, bara § 6-rader', () => {
    expect(upliftedUnitPrice(1000, 3.6)).toBe(1036)
    expect(upliftedUnitPrice(333.33, 3.6)).toBe(345.33)
    const items = [item({}), item({ id: 'p', billing_model: 'premium', unit_price: 5000, total_price: 5000, quantity: 1 }), item({ id: 'm', billing_model: 'per_month', unit_price: 85, quantity: 3, total_price: 255 })]
    const up = upliftAddonItems(items, 3.6)
    expect(up.map((i) => [i.id, i.unit_price, i.total_price])).toEqual([
      ['i1', 1036, 2072],
      ['p', 5000, 5000],
      ['m', 88.06, 264.18],
    ])
    expect(upliftAddonItems(items, 0)).toEqual(items)
  })

  it('priset före uppräkningen ur loggen (äldsta gamla priset)', () => {
    const items = [item({ unit_price: 1073.3, total_price: 2146.6 })]
    const back = revertAddonItems(items, [
      { effective_from: '2027-12-01', target_kind: 'line', target_id: 'i1', old_price: 1036, new_price: 1073.3 },
      { effective_from: '2026-12-01', target_kind: 'line', target_id: 'i1', old_price: 1000, new_price: 1036 },
      { effective_from: '2026-12-01', target_kind: 'outdoor_station', target_id: 'i1', old_price: 1, new_price: 2 },
    ])
    expect(back[0]).toMatchObject({ unit_price: 1000, total_price: 2000 })
  })

  it('tilläggsfakturan vars period börjar på steget får samma textrad, i förhandsvisningen räknas tilläggen upp', async () => {
    const ctx = await buildDraftContext(fakeSb, contract, {
      today: '2026-10-25',
      fortnoxRanges: [],
      billingReference: null,
      raw: raw(START, [item({})]),
      virtualStep: { effective_from: AUTO.effective_from, annual_value: 25377, percent: 3.6, note: AUTO.note as string },
    })
    const eqPeriod = ctx.current.equipmentPeriods.find((p) => p.periodStart === '2026-12-01')!
    const rows = buildContractInvoiceRows('c1', ctx.current.sources, eqPeriod)
    expect(rows.map((r) => [r.line_kind, r.unit_price, r.total_price])).toEqual([
      ['equipment_annual', 1036, 2072],
      ['index_note', 0, 0],
    ])
    expect(rows[1].article_name).toBe(AUTO.note)
    // Planen före ändringen: gamla priset, ingen textrad
    const basePeriod = ctx.baseline!.equipmentPeriods.find((p) => p.periodStart === '2026-12-01')!
    expect(buildContractInvoiceRows('c1', ctx.baseline!.sources, basePeriod).map((r) => [r.line_kind, r.total_price])).toEqual([['equipment_annual', 2000]])
  })

  it('utan uppräkning i loggen: ingen textrad på tilläggsfakturan (steg från före 3.134)', () => {
    const sources = contractSourcesFromRows('c1', { display_name: 'Avtal' }, [...START, AUTO] as never, [item({})], [])
    expect(sources.addonIndexNotes).toBeUndefined()
  })
})

describe('väntar på index', () => {
  const rows: IndexValueRow[] = [{ series: 'AKI_ARB_N', period: '2025-07-01', value_preliminary: null, value_definitive: 157.1 }]
  const aki = { ...EMPTY_INDEX_SETTINGS, index_mode: 'aki' as const }

  it('årsfakturan på avtalsdagen väntar när juli saknas', () => {
    const w = waitingForIndex({ settings: aki, contract, steps: START, periodStart: '2026-12-01', indexRows: rows })
    expect(w).toMatchObject({ waiting: true, contractDay: '2026-12-01', startsOnContractDay: true })
    expect(w.result?.reason).toContain('juli 2026')
  })

  it('månadsbetalare: månaderna efter avtalsdagen i samma avtalsår väntar också', () => {
    const monthly = { ...contract, billing_frequency: 'monthly', billing_anchor_month: null }
    const w = waitingForIndex({ settings: aki, contract: monthly, steps: START, periodStart: '2027-02-01', indexRows: rows })
    expect(w).toMatchObject({ waiting: true, contractDay: '2026-12-01', startsOnContractDay: false })
  })

  it('väntar inte: steget finns, annat läge, första avtalsåret', () => {
    expect(waitingForIndex({ settings: aki, contract, steps: [...START, AUTO], periodStart: '2026-12-01', indexRows: rows }).waiting).toBe(false)
    expect(waitingForIndex({ settings: { ...aki, index_mode: 'manual' }, contract, steps: START, periodStart: '2026-12-01', indexRows: rows }).waiting).toBe(false)
    expect(waitingForIndex({ settings: aki, contract, steps: START, periodStart: '2025-12-01', indexRows: rows }).waiting).toBe(false)
  })
})
