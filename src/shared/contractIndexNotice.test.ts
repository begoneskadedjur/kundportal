import { describe, it, expect } from 'vitest'
import {
  buildIndexNoticeEmail,
  decideIndexNotice,
  limitFromReference,
  noticeCandidate,
  noticeDayFor,
  noticeEventRow,
  resolveNoticeRecipient,
  type NoticeContract,
  type NoticeCustomer,
} from './contractIndexNotice'
import { autoIndexStepRow, computeIndexation, dueIndexDay, EMPTY_INDEX_SETTINGS, type ContractIndexSettings, type IndexStepLike } from './contractIndexation'
import type { IndexValueRow } from './indexSeries'

const TODAY = '2026-10-15'
const DAY = '2026-12-01'

const contract = (over: Partial<NoticeContract> = {}): NoticeContract => ({
  id: 'c1',
  status: 'active',
  type: 'contract',
  annual_value: 24495,
  contract_start_date: '2024-12-01',
  contract_end_date: '2027-11-30',
  terminated_at: null,
  effective_end_date: null,
  notice_period_months: 3,
  billing_active: true,
  billing_frequency: 'annual',
  billing_anchor_month: null,
  billing_anchor_mode: 'start_day',
  template_id: 'tmpl',
  oneflow_contract_id: '123',
  display_name: null,
  label: 'Skadedjursavtal',
  contract_type: null,
  company_name: 'Exempel AB',
  billing_email: null,
  contact_email: null,
  ...over,
})

const settings = (over: Partial<ContractIndexSettings> = {}): ContractIndexSettings => ({
  ...EMPTY_INDEX_SETTINGS,
  index_mode: 'aki',
  index_series: 'AKI_ARB_N',
  index_notify: true,
  ...over,
})

const rows = (from: number, to: number): IndexValueRow[] => [
  { series: 'AKI_ARB_N', period: '2025-07-01', value_preliminary: null, value_definitive: from },
  { series: 'AKI_ARB_N', period: '2026-07-01', value_preliminary: to, value_definitive: null },
]

const startStep: IndexStepLike = { effective_from: '2024-12-01', annual_value: 24495, event_type: 'start', source: 'contract' }
const recipient = { email: 'faktura@exempel.se', source: 'fakturamejl' as const }

describe('noticeCandidate', () => {
  it('tar med ett avtal med avisering på och avtalsdag inom 60 dagar', () => {
    expect(noticeCandidate(contract(), settings(), TODAY)).toEqual({ day: DAY, skip: null })
  })

  it('samma avtalsdag som dueIndexDay med 60 dagars framförhållning och utan efterhand', () => {
    expect(noticeDayFor(contract(), TODAY)).toBe(dueIndexDay(contract(), TODAY, { leadDays: 60, graceDays: -1 }))
    expect(noticeDayFor(contract(), '2026-09-30')).toBeNull() // 62 dagar
    expect(noticeDayFor(contract(), '2026-10-02')).toBe(DAY) // 60 dagar
    expect(noticeDayFor(contract(), '2026-12-01')).toBeNull() // avtalsdagen själv är för sent
  })

  it('hoppar över avisering av, fel läge, ej fakturerat och uppsagt före avtalsdagen', () => {
    expect(noticeCandidate(contract(), settings({ index_notify: false }), TODAY).skip).toBe('not_enabled')
    expect(noticeCandidate(contract(), settings({ index_mode: 'none' }), TODAY).skip).toBe('mode')
    expect(noticeCandidate(contract({ billing_active: false }), settings(), TODAY).skip).toBe('billing_off')
    expect(
      noticeCandidate(contract({ terminated_at: '2026-09-01T10:00:00+02:00', effective_end_date: '2026-11-30' }), settings(), TODAY).skip
    ).toBe('terminated')
  })

  it('redan aviserad för avtalsdagen prövas inte igen', () => {
    expect(noticeCandidate(contract(), settings({ index_notified_for: DAY }), TODAY)).toEqual({ day: DAY, skip: 'already_notified' })
    // aviserad förra året räknas inte
    expect(noticeCandidate(contract(), settings({ index_notified_for: '2025-12-01' }), TODAY).skip).toBeNull()
  })
})

describe('decideIndexNotice', () => {
  const base = { customerName: 'Exempel AB', contractDay: DAY, locked: false, recipient }

  it('AKI med höjning: mejlet går med pris före och efter', () => {
    const d = decideIndexNotice({ ...base, contract: contract(), settings: settings(), steps: [startStep], indexRows: rows(157.1, 162.8) })
    expect(d.outcome).toBe('send')
    expect(d.percent).toBe(3.6)
    expect(d.priceBefore).toBe(24495)
    expect(d.priceAfter).toBe(25377)
    const mail = buildIndexNoticeEmail(d.content!)
    expect(mail.subject).toBe('Prisjustering av ert avtal från 2026-12-01')
    expect(mail.text).toContain('Nuvarande årspremie: 24 495 kr')
    expect(mail.text).toContain('Ny årspremie från 2026-12-01: 25 377 kr')
    expect(mail.text).toContain(
      'Justeringen följer Arbetskostnadsindex (AKI) från SCB för arbetare, näringsgren N, juli 2025 till juli 2026: 3,6 %.'
    )
    expect(mail.text).toContain('Justeringen står på den första fakturan som gäller från 2026-12-01.')
    expect(mail.text).toContain('010 280 44 10')
    expect(mail.text).not.toContain('Nytt månadsbelopp')
    for (const s of [mail.subject, mail.text, mail.html]) {
      expect(s).not.toMatch(/[–—!]/)
      expect(s.toLowerCase()).not.toContain('garanti')
    }
  })

  it('AKI med inlagt automatiskt steg ger samma mejl som det tänkta steget', () => {
    const result = computeIndexation({ settings: settings(), steps: [startStep], contractDay: DAY, indexRows: rows(157.1, 162.8), fallbackAnnual: 24495 })
    const step = autoIndexStepRow('c1', result)!
    const withStep = decideIndexNotice({ ...base, contract: contract(), settings: settings(), steps: [startStep, step], indexRows: rows(157.1, 162.8) })
    const virtual = decideIndexNotice({ ...base, contract: contract(), settings: settings(), steps: [startStep], indexRows: rows(157.1, 162.8) })
    expect(withStep.outcome).toBe('send')
    expect(buildIndexNoticeEmail(withStep.content!).text).toBe(buildIndexNoticeEmail(virtual.content!).text)
  })

  it('gräns som slagit till: högst X % enligt avtalet, även ur stegets index_reference', () => {
    const s = settings({ index_cap_percent: 3.5 })
    const d = decideIndexNotice({ ...base, contract: contract(), settings: s, steps: [startStep], indexRows: rows(157.1, 163.6) })
    expect(d.outcome).toBe('send')
    expect(d.percent).toBe(3.5)
    expect(d.priceAfter).toBe(25352)
    const text = buildIndexNoticeEmail(d.content!).text
    expect(text).toContain('Arbetskostnadsindex (AKI) från SCB för arbetare, näringsgren N, juli 2025 till juli 2026: 4,1 %. Justeringen blir högst 3,5 % enligt avtalet.')

    const result = computeIndexation({ settings: s, steps: [startStep], contractDay: DAY, indexRows: rows(157.1, 163.6), fallbackAnnual: 24495 })
    const step = autoIndexStepRow('c1', result)!
    expect(limitFromReference(step.index_reference)).toEqual({ indexPercent: 4.1, limitApplied: 'cap', limitPercent: 3.5 })
    const fromStep = decideIndexNotice({ ...base, contract: contract(), settings: s, steps: [startStep, step], indexRows: rows(157.1, 163.6) })
    expect(buildIndexNoticeEmail(fromStep.content!).text).toBe(text)
  })

  it('ingen höjning: inget mejl', () => {
    const d = decideIndexNotice({ ...base, contract: contract(), settings: settings(), steps: [startStep], indexRows: rows(160, 159) })
    expect(d.outcome).toBe('no_increase')
    expect(d.content).toBeNull()
  })

  it('väntar på index när värdet saknas', () => {
    const d = decideIndexNotice({ ...base, contract: contract(), settings: settings(), steps: [startStep], indexRows: rows(157.1, 162.8).slice(0, 1) })
    expect(d.outcome).toBe('waiting_for_index')
  })

  it('manuellt utan steg: nytt pris saknas', () => {
    const d = decideIndexNotice({ ...base, contract: contract(), settings: settings({ index_mode: 'manual' }), steps: [startStep], indexRows: [] })
    expect(d.outcome).toBe('manual_missing')
  })

  it('manuellt med steg på avtalsdagen: "Justeringen är X %."', () => {
    const step: IndexStepLike = { effective_from: DAY, annual_value: 25600, event_type: 'indexation', source: 'manual', percent: 4.5 }
    const d = decideIndexNotice({ ...base, contract: contract(), settings: settings({ index_mode: 'manual' }), steps: [startStep, step], indexRows: [] })
    expect(d.outcome).toBe('send')
    expect(buildIndexNoticeEmail(d.content!).text).toContain('Justeringen är 4,5 %.')
  })

  it('för sent: fakturan har gått till Fortnox', () => {
    const d = decideIndexNotice({ ...base, locked: true, contract: contract(), settings: settings(), steps: [startStep], indexRows: rows(157.1, 162.8) })
    expect(d.outcome).toBe('too_late')
    expect(d.content).toBeNull()
  })

  it('månadsbetalare får det nya månadsbeloppet', () => {
    const d = decideIndexNotice({
      ...base,
      contract: contract({ billing_frequency: 'monthly' }),
      settings: settings(),
      steps: [startStep],
      indexRows: rows(157.1, 162.8),
    })
    expect(d.content?.monthlyAfter).toBe(2115)
    expect(buildIndexNoticeEmail(d.content!).text).toContain('Nytt månadsbelopp från 2026-12-01: 2 115 kr')
  })

  it('saknad mejladress: inget mejl', () => {
    const d = decideIndexNotice({ ...base, recipient: null, contract: contract(), settings: settings(), steps: [startStep], indexRows: rows(157.1, 162.8) })
    expect(d.outcome).toBe('missing_email')
    expect(d.content).toBeNull()
  })
})

describe('resolveNoticeRecipient', () => {
  const cust = (over: Partial<NoticeCustomer>): NoticeCustomer => ({
    id: 'k1',
    company_name: 'Exempel AB',
    customer_number: 5001,
    organization_number: '556000-0001',
    parent_customer_id: null,
    invoice_delivery_method: 'email',
    billing_email: null,
    billing_address: null,
    contact_email: null,
    ...over,
  })

  it('fakturamejlet går först, sedan kontaktpersonen', () => {
    expect(resolveNoticeRecipient({ contract: {}, customer: cust({ billing_email: 'f@x.se', contact_email: 'k@x.se' }), parent: null })).toEqual({
      email: 'f@x.se',
      source: 'fakturamejl',
    })
    expect(resolveNoticeRecipient({ contract: {}, customer: cust({ contact_email: 'k@x.se' }), parent: null })?.source).toBe('kontaktperson')
  })

  it('enhet utan eget kundnummer och org.nr: huvudkontorets fakturamejl', () => {
    const parent = cust({ id: 'hk', billing_email: 'ekonomi@hk.se' })
    const site = cust({ id: 'e1', customer_number: null, organization_number: null, parent_customer_id: 'hk', billing_email: 'enhet@x.se' })
    expect(resolveNoticeRecipient({ contract: {}, customer: site, parent })).toEqual({ email: 'ekonomi@hk.se', source: 'fakturamejl_huvudkontor' })
  })

  it('ingen giltig adress ger null', () => {
    expect(resolveNoticeRecipient({ contract: { billing_email: 'Box 12, 831 90 Östersund' }, customer: cust({}), parent: null })).toBeNull()
  })
})

describe('noticeEventRow', () => {
  it('beskriver när och till vilken adress mejlet gick', () => {
    const d = decideIndexNotice({
      customerName: 'Exempel AB',
      contractDay: DAY,
      locked: false,
      recipient,
      contract: contract(),
      settings: settings(),
      steps: [startStep],
      indexRows: rows(157.1, 162.8),
    })
    const row = noticeEventRow({ contractId: 'c1', content: d.content!, recipient, sentAt: '2026-10-15', resendId: 'r1' })
    expect(row.event_type).toBe('indexation')
    expect(row.detail).toBe('Mejl 2026-10-15 till faktura@exempel.se: årspremien 24 495 kr blir 25 377 kr från 2026-12-01 (3,6 %)')
    expect(row.metadata).toMatchObject({ kind: 'index_notice', contract_day: DAY, to: 'faktura@exempel.se' })
  })
})
