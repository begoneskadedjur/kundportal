import { describe, expect, it } from 'vitest'
import {
  commissionPlanFromPosts,
  draftInvoiceTotals,
  enteredToUnitExVat,
  formatPriceInput,
  parsePriceInput,
  priceEditBlock,
  rowAmounts,
  unitExVatToDisplay,
  type PostLike,
} from './caseInvoicePriceEdit'

const baseInvoice = {
  status: 'pending_approval',
  invoice_type: 'case',
  case_type: 'business',
  case_id: 'c1',
  fortnox_document_number: null,
  rot_rut_type: null,
  items: [{ rot_rut_type: null }],
}

describe('priceEditBlock', () => {
  it('tillåter ärendefaktura före Fortnox', () => {
    expect(priceEditBlock(baseInvoice, { canEdit: true, stale: false })).toBeNull()
    expect(priceEditBlock({ ...baseInvoice, status: 'ready' }, { canEdit: true, stale: false })).toBeNull()
    expect(priceEditBlock({ ...baseInvoice, invoice_type: 'partial' }, { canEdit: true, stale: false })).toBeNull()
  })

  it('döljer för avtal, merförsäljning, Fortnox-nummer, låsta statusar och utan behörighet', () => {
    const ctx = { canEdit: true, stale: false }
    expect(priceEditBlock({ ...baseInvoice, invoice_type: 'contract', case_type: null }, ctx)).toBe('hidden')
    expect(priceEditBlock({ ...baseInvoice, invoice_type: 'adhoc' }, ctx)).toBe('hidden')
    expect(priceEditBlock({ ...baseInvoice, fortnox_document_number: '123' }, ctx)).toBe('hidden')
    for (const status of ['booked', 'sent', 'paid', 'cancelled']) {
      expect(priceEditBlock({ ...baseInvoice, status }, ctx)).toBe('hidden')
    }
    expect(priceEditBlock(baseInvoice, { canEdit: false, stale: false })).toBe('hidden')
  })

  it('förklarar ROT/RUT och inaktuell faktura', () => {
    const ctx = { canEdit: true, stale: false }
    expect(priceEditBlock({ ...baseInvoice, rot_rut_type: 'ROT' }, ctx)).toMatch(/ROT\/RUT/)
    expect(priceEditBlock({ ...baseInvoice, items: [{ rot_rut_type: 'RUT' }] }, ctx)).toMatch(/ROT\/RUT/)
    expect(priceEditBlock(baseInvoice, { canEdit: true, stale: true })).toMatch(/inaktuell/)
  })
})

describe('parsePriceInput och formatPriceInput', () => {
  it('läser svenska belopp', () => {
    expect(parsePriceInput('1 590')).toBe(1590)
    expect(parsePriceInput('1 590')).toBe(1590)
    expect(parsePriceInput('1590,5')).toBe(1590.5)
    expect(parsePriceInput('1 590 kr')).toBe(1590)
    expect(parsePriceInput('0')).toBe(0)
  })
  it('avvisar tomt, text och minus', () => {
    expect(parsePriceInput('')).toBeNull()
    expect(parsePriceInput('abc')).toBeNull()
    expect(parsePriceInput('-10')).toBeNull()
    expect(parsePriceInput('1,2,3')).toBeNull()
  })
  it('formaterar heltal utan decimaler', () => {
    expect(formatPriceInput(1590).replace(/\s/g, ' ')).toBe('1 590')
    expect(formatPriceInput(1590.5).replace(/\s/g, ' ')).toBe('1 590,50')
  })
})

describe('moms i rutan', () => {
  it('privat: inkl. moms tillbaka till exkl.', () => {
    expect(enteredToUnitExVat(2995, { inclVat: true, vatRate: 25 })).toBe(2396)
    expect(unitExVatToDisplay(2396, { inclVat: true, vatRate: 25 })).toBe(2995)
  })
  it('företag: exkl. moms rakt av', () => {
    expect(enteredToUnitExVat(1590, { inclVat: false, vatRate: 25 })).toBe(1590)
    expect(unitExVatToDisplay(1590, { inclVat: false, vatRate: 25 })).toBe(1590)
  })
})

describe('rowAmounts', () => {
  it('räknar som prisrutan: rabatt och antal står kvar', () => {
    expect(rowAmounts(1590, 1, 0)).toEqual({ unit_price: 1590, discounted_price: 1590, total_price: 1590 })
    expect(rowAmounts(1000, 2, 10)).toEqual({ unit_price: 1000, discounted_price: 900, total_price: 1800 })
  })
})

describe('draftInvoiceTotals', () => {
  const items = [
    { id: 'a', quantity: 1, unit_price: 1990, discount_percent: 0, total_price: 1990, vat_rate: 25 },
    { id: 'b', quantity: 2, unit_price: 500, discount_percent: 10, total_price: 900, vat_rate: 25 },
  ]
  it('osparat pris på en rad', () => {
    expect(draftInvoiceTotals(items, { a: 1590 })).toEqual({ subtotal: 2490, vat_amount: 622.5, total_amount: 3112.5 })
  })
  it('flera rader och rabattrad', () => {
    expect(draftInvoiceTotals(items, { a: 1590, b: 600 })).toEqual({ subtotal: 2670, vat_amount: 667.5, total_amount: 3337.5 })
  })
  it('skissens exempel: 1 590 kr ger 1 987,50 kr att fakturera', () => {
    expect(draftInvoiceTotals([items[0]], { a: 1590 }).total_amount).toBe(1987.5)
  })
})

describe('commissionPlanFromPosts', () => {
  const post = (o: Partial<PostLike>): PostLike => ({
    technician_id: 't1',
    technician_name: 'A',
    technician_email: null,
    share_percentage: 100,
    deductions: 0,
    notes: null,
    status: 'pending_invoice',
    case_title: 'Ärende',
    case_number: 'BE-1',
    ...o,
  })

  it('inga poster', () => {
    expect(commissionPlanFromPosts([])).toEqual({ kind: 'none' })
    expect(commissionPlanFromPosts([post({ status: 'cancelled' })])).toEqual({ kind: 'none' })
  })

  it('låst så fort en post lämnat pending_invoice', () => {
    const plan = commissionPlanFromPosts([post({}), post({ technician_id: 't2', status: 'ready_for_payout' })])
    expect(plan).toEqual({ kind: 'locked', status: 'ready_for_payout' })
  })

  it('en andel per tekniker när posterna ligger per besök, avdraget från första besöket', () => {
    const plan = commissionPlanFromPosts([
      post({ technician_id: 't1', technician_name: 'A', share_percentage: 60, deductions: 500 }),
      post({ technician_id: 't2', technician_name: 'B', share_percentage: 40, deductions: 500 }),
      post({ technician_id: 't1', technician_name: 'A', share_percentage: 60, deductions: 0 }),
      post({ technician_id: 't2', technician_name: 'B', share_percentage: 40, deductions: 0 }),
    ])
    expect(plan.kind).toBe('recalc')
    if (plan.kind !== 'recalc') return
    expect(plan.shares).toEqual([
      { technician_id: 't1', technician_name: 'A', share_percentage: 60 },
      { technician_id: 't2', technician_name: 'B', share_percentage: 40 },
    ])
    expect(plan.deductions).toBe(500)
    expect(plan.caseNumber).toBe('BE-1')
  })
})
