import { describe, it, expect } from 'vitest'
import {
  FORTNOX_TIMME_ENHET,
  effectiveServiceUnit,
  formatQuantityWithUnit,
  invoiceItemUnit,
  lineAmount,
  lineSummary,
  parseQuantityInput,
  pricePerUnitLabel,
  storedUnit,
} from './serviceUnit'
import { buildFortnoxInvoiceRows, type InvoiceItemLike } from './invoiceAddonLines'
import { calculateInvoiceTotals } from '../types/invoice'

describe('effektiv enhet', () => {
  it('bara prislistans timme ger timme, allt annat är styck', () => {
    expect(effectiveServiceUnit('timme')).toBe('timme')
    expect(effectiveServiceUnit('st')).toBe('st')
    expect(effectiveServiceUnit(null)).toBe('st')
    expect(effectiveServiceUnit(undefined)).toBe('st')
    // services.unit används aldrig som fallback: andra värden blir styck
    expect(effectiveServiceUnit('dag')).toBe('st')
  })

  it('sparas som timme eller null (styck rörs inte)', () => {
    expect(storedUnit('timme')).toBe('timme')
    expect(storedUnit('st')).toBeNull()
    expect(storedUnit(null)).toBeNull()
  })

  it('bara tjänsterader kan vara timrader på fakturan', () => {
    expect(invoiceItemUnit({ item_type: 'service', unit: 'timme' })).toBe('timme')
    expect(invoiceItemUnit({ item_type: 'article', unit: 'timme' })).toBeNull()
    expect(invoiceItemUnit({ item_type: 'service', unit: null })).toBeNull()
  })

  it('etiketter', () => {
    expect(pricePerUnitLabel('timme')).toBe('kr/timme')
    expect(pricePerUnitLabel(null)).toBe('kr/st')
    expect(formatQuantityWithUnit(2, 'timme')).toBe('2 timmar')
    expect(formatQuantityWithUnit(1, 'timme')).toBe('1 timme')
    expect(formatQuantityWithUnit(1.75, 'timme')).toBe('1,75 timmar')
    expect(formatQuantityWithUnit(3, 'st')).toBe('3 st')
    expect(lineSummary('Sanering Geting', 2, 'timme', 557)).toBe('Sanering Geting · 2 timmar × 557 kr')
  })
})

describe('antal', () => {
  it('timrader tar decimaler med komma, ingen avrundning', () => {
    expect(parseQuantityInput('1,75', 'timme')).toBe(1.75)
    expect(parseQuantityInput('0,5', 'timme')).toBe(0.5)
    expect(parseQuantityInput('2.125', 'timme')).toBe(2.125)
    expect(parseQuantityInput('0', 'timme')).toBeNull()
    expect(parseQuantityInput('abc', 'timme')).toBeNull()
  })

  it('styckrader är heltal minst 1 som idag', () => {
    expect(parseQuantityInput('3', 'st')).toBe(3)
    expect(parseQuantityInput('1,75', null)).toBe(1)
    expect(parseQuantityInput('0', 'st')).toBeNull()
  })
})

describe('belopp med decimalt antal', () => {
  it('1,75 timmar × 557 kr = 974,75 kr', () => {
    expect(lineAmount(1.75, 557)).toBe(974.75)
    expect(lineAmount(2, 557)).toBe(1114)
  })

  it('avrundas till öre, med rabatt', () => {
    expect(lineAmount(1.3, 399)).toBe(518.7)
    expect(lineAmount(1.5, 557, 10)).toBe(751.95)
  })

  it('fakturans summor och moms räknas på det decimala beloppet', () => {
    const totals = calculateInvoiceTotals([
      { total_price: lineAmount(1.75, 557), vat_rate: 25 } as never,
    ])
    expect(totals.subtotal).toBeCloseTo(974.75, 2)
    expect(totals.vat_amount).toBeCloseTo(243.69, 2)
    expect(totals.total_amount).toBeCloseTo(1218.44, 2)
  })
})

describe('Fortnox-raden', () => {
  const rad = (over: Partial<InvoiceItemLike> = {}): InvoiceItemLike => ({
    id: 'r1',
    article_code: '71',
    article_name: 'Sanering Geting',
    quantity: 2,
    unit_price: 557,
    total_price: 1114,
    vat_rate: 25,
    discount_percent: 0,
    ...over,
  })

  it('timrad: Unit med Fortnox enhetskod, antal och à-pris', () => {
    const [r] = buildFortnoxInvoiceRows([rad({ unit: 'timme' })], { vatIncluded: false })
    expect(r).toEqual({
      ArticleNumber: '71',
      Description: 'Sanering Geting',
      DeliveredQuantity: 2,
      Unit: FORTNOX_TIMME_ENHET,
      Price: 557,
      VAT: 25,
    })
  })

  it('decimalt antal skickas som det är', () => {
    const [r] = buildFortnoxInvoiceRows([rad({ unit: 'timme', quantity: 1.75, total_price: 974.75 })], { vatIncluded: false })
    expect(r).toMatchObject({ DeliveredQuantity: 1.75, Unit: FORTNOX_TIMME_ENHET, Price: 557 })
  })

  it('egen enhetskod går att skicka in', () => {
    const [r] = buildFortnoxInvoiceRows([rad({ unit: 'timme' })], { vatIncluded: false, hourUnitCode: 'h' })
    expect(r).toMatchObject({ Unit: 'h' })
  })

  it('utan timme skickas raden exakt som idag, utan Unit', () => {
    const [utan] = buildFortnoxInvoiceRows([rad()], { vatIncluded: false })
    expect(utan).toEqual({ ArticleNumber: '71', Description: 'Sanering Geting', DeliveredQuantity: 2, Price: 557, VAT: 25 })
    const [st] = buildFortnoxInvoiceRows([rad({ unit: 'st' })], { vatIncluded: false })
    expect('Unit' in st).toBe(false)
  })
})
