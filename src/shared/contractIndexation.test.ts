import { describe, expect, it } from 'vitest'
import {
  autoIndexStepRow,
  comparisonMonths,
  computeIndexation,
  contractYearBase,
  correctionPreview,
  countIndexModes,
  dueIndexDay,
  EMPTY_INDEX_SETTINGS,
  indexCalculationDay,
  indexModeCounterText,
  indexModeLabel,
  invoicePriceChangePreview,
  manualIndexWarnings,
  nextContractDay,
  parseIndexSettings,
  premiumStepInvoiceText,
  premiumStepNotes,
  premiumTodaySummary,
  premiumYearSummary,
  previousContractDay,
  priceNoteBelongsToPeriod,
  exactPreviousPeriodStart,
  INDEX_NOTE_SINCE,
  periodLengthMonths,
  validateIndexSettings,
  withVirtualIndexStep,
  type ContractIndexSettings,
  type IndexStepLike,
} from './contractIndexation'
import type { IndexValueRow } from './indexSeries'
import { buildContractInvoiceRows, contractSourcesFromRows } from './contractInvoiceRows'
import { computePlannedPeriods } from './contractPlanner'
import { withoutAutoIndexSteps } from './contractReview'

const AKI: ContractIndexSettings = { ...EMPTY_INDEX_SETTINGS, index_mode: 'aki' }

// Kokoskakan: avtalsdag 1 december, AKI arbetare juli 2025 157,1 och juli 2026 162,8
const ROWS: IndexValueRow[] = [
  { series: 'AKI_ARB_N', period: '2025-07-01', value_preliminary: 156.2, value_definitive: 157.1 },
  { series: 'AKI_ARB_N', period: '2026-07-01', value_preliminary: 162.8, value_definitive: null },
  { series: 'AKI_TJM_N', period: '2025-07-01', value_preliminary: 180, value_definitive: null },
  { series: 'AKI_TJM_N', period: '2026-07-01', value_preliminary: 184, value_definitive: null },
]

const START: IndexStepLike[] = [{ effective_from: '2025-12-01', annual_value: 24495, event_type: 'start', source: 'oneflow' }]

const KOKOS = {
  contract_start_date: '2025-12-01',
  billing_frequency: 'annual',
  billing_anchor_month: 12,
  billing_anchor_mode: null,
}

describe('avtalsdagen och jämförelsemånaden', () => {
  it('jämförelsemånaden är avtalsdagens månad minus fem, mot året innan', () => {
    expect(comparisonMonths('2026-12-01')).toEqual({ from: '2025-07-01', to: '2026-07-01' })
    expect(comparisonMonths('2027-03-15')).toEqual({ from: '2025-10-01', to: '2026-10-01' })
  })

  it('nästa avtalsdag räknar aldrig första avtalsårets start', () => {
    expect(contractYearBase(KOKOS)).toBe('2025-12-01')
    expect(nextContractDay(KOKOS, '2025-11-01')).toBe('2026-12-01')
    expect(nextContractDay(KOKOS, '2026-12-01')).toBe('2026-12-01')
    expect(nextContractDay(KOKOS, '2026-12-01', { inclusive: false })).toBe('2027-12-01')
    expect(previousContractDay(KOKOS, '2026-11-30')).toBeNull()
    expect(previousContractDay(KOKOS, '2027-06-01')).toBe('2026-12-01')
  })

  it('gamla läget: ankarmånaden den 1:a, startmånaden om ankare saknas', () => {
    expect(contractYearBase({ contract_start_date: '2025-03-15', billing_frequency: 'annual', billing_anchor_month: 1 })).toBe('2026-01-01')
    expect(contractYearBase({ contract_start_date: '2025-12-15', billing_frequency: 'monthly', billing_anchor_month: null })).toBe('2025-12-01')
    expect(contractYearBase({ contract_start_date: '2025-05-20', billing_frequency: 'quarterly', billing_anchor_month: 1 })).toBe('2025-05-01')
  })

  it('exakt avtalsdag: startdagen, klampad', () => {
    const c = { contract_start_date: '2024-02-29', billing_frequency: 'monthly', billing_anchor_mode: 'start_day' }
    expect(contractYearBase(c)).toBe('2024-02-29')
    expect(nextContractDay(c, '2025-01-01')).toBe('2025-02-28')
  })

  it('steget räknas 40 dagar före avtalsdagen och högst 31 dagar efter', () => {
    expect(indexCalculationDay('2027-01-15')).toBe('2026-12-06')
    expect(indexCalculationDay('2026-12-01')).toBe('2026-10-22')
    expect(dueIndexDay(KOKOS, '2026-10-22')).toBe('2026-12-01')
    expect(dueIndexDay(KOKOS, '2026-10-21')).toBeNull()
    expect(dueIndexDay(KOKOS, '2026-12-20')).toBe('2026-12-01')
    expect(dueIndexDay(KOKOS, '2027-01-05')).toBeNull()
  })
})

describe('årets justering', () => {
  it('exemplet: 157,1 till 162,8 ger 3,6 %, 24 495 kr ger 25 377 kr', () => {
    const r = computeIndexation({ settings: AKI, steps: START, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.state).toBe('apply')
    expect(r.indexPercent).toBe(3.6)
    expect(r.percent).toBe(3.6)
    expect(r.priceBefore).toBe(24495)
    expect(r.priceAfter).toBe(25377)
    expect(r.fromValue).toBe(157.1)
    expect(r.toValue).toBe(162.8)
    expect(r.toPreliminary).toBe(true)
    expect(r.fromPreliminary).toBe(false)
    expect(r.indexReference).toBe('AKI arbetare, näringsgren N, juli 2025 till juli 2026: 157,1 till 162,8')
    expect(r.invoiceText).toBe('Indexuppräkning 3,6 % enligt Arbetskostnadsindex (AKI), juli 2025 till juli 2026')
    const row = autoIndexStepRow('c1', r)
    expect(row).toMatchObject({ event_type: 'indexation', source: 'auto_index', percent: 3.6, annual_value: 25377, effective_from: '2026-12-01' })
    expect(row?.note).toBe(r.invoiceText)
  })

  it('tjänstemannaserien när den är vald', () => {
    const r = computeIndexation({ settings: { ...AKI, index_series: 'AKI_TJM_N' }, steps: START, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.percent).toBe(2.2)
    expect(r.indexReference).toContain('AKI tjänstemän, näringsgren N')
  })

  it('Högst slår till och syns i referensen och fakturatexten', () => {
    const r = computeIndexation({ settings: { ...AKI, index_cap_percent: 3 }, steps: START, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.state).toBe('apply')
    expect(r.percent).toBe(3)
    expect(r.indexPercent).toBe(3.6)
    expect(r.limitApplied).toBe('cap')
    expect(r.priceAfter).toBe(Math.round(24495 * 1.03))
    expect(r.indexReference).toContain('högst 3 % enligt avtalet')
    expect(r.invoiceText).toBe('Indexuppräkning 3 % enligt Arbetskostnadsindex (AKI), juli 2025 till juli 2026, högst 3 % enligt avtalet')
  })

  it('Lägst slår till när AKI ger mindre', () => {
    const r = computeIndexation({ settings: { ...AKI, index_floor_percent: 4 }, steps: START, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.limitApplied).toBe('floor')
    expect(r.percent).toBe(4)
    expect(r.priceAfter).toBe(Math.round(24495 * 1.04))
    expect(r.invoiceText).toContain('lägst 4 % enligt avtalet')
  })

  it('negativt index utan Lägst ger ingen höjning, priset sänks aldrig', () => {
    const down: IndexValueRow[] = [
      { series: 'AKI_ARB_N', period: '2025-07-01', value_preliminary: null, value_definitive: 160 },
      { series: 'AKI_ARB_N', period: '2026-07-01', value_preliminary: 159, value_definitive: null },
    ]
    const r = computeIndexation({ settings: AKI, steps: START, contractDay: '2026-12-01', indexRows: down })
    expect(r.state).toBe('no_increase')
    expect(r.priceAfter).toBeNull()
    expect(autoIndexStepRow('c1', r)).toBeNull()
  })

  it('saknat indexvärde ger väntar på index', () => {
    const r = computeIndexation({ settings: AKI, steps: START, contractDay: '2027-12-01', indexRows: ROWS })
    expect(r.state).toBe('waiting_for_index')
    expect(r.reason).toContain('juli 2027')
  })

  it('korrigering före avtalsdagen blir underlaget', () => {
    const steps: IndexStepLike[] = [...START, { effective_from: '2026-03-01', annual_value: 26000, event_type: 'adjustment', source: 'price_correction' }]
    const r = computeIndexation({ settings: AKI, steps, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.priceBefore).toBe(26000)
    expect(r.priceAfter).toBe(Math.round(26000 * 1.036))
  })

  it('redan inlagt steg på avtalsdagen: inget nytt', () => {
    const auto = computeIndexation({ settings: AKI, steps: START, contractDay: '2026-12-01', indexRows: ROWS })
    const steps = [...START, { ...autoIndexStepRow('c1', auto)! }]
    const r = computeIndexation({ settings: AKI, steps, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.state).toBe('already_done')
    expect(r.priceAfter).toBe(25377)
    expect(r.invoiceText).toBe(auto.invoiceText)
    expect(autoIndexStepRow('c1', r)).toBeNull()
  })

  it('manuellt pris på avtalsdagen ersätter årets indexering', () => {
    const steps: IndexStepLike[] = [...START, { effective_from: '2026-12-01', annual_value: 27500, event_type: 'adjustment', source: 'invoice_price' }]
    const r = computeIndexation({ settings: AKI, steps, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.state).toBe('already_done')
    expect(r.percent).toBe(12.3)
    expect(r.invoiceText).toBe('Prisjustering 12,3 % från 2026-12-01, enligt överenskommelse')
  })

  it('lägen utan automatik', () => {
    const base = { steps: START, contractDay: '2026-12-01', indexRows: ROWS }
    expect(computeIndexation({ ...base, settings: EMPTY_INDEX_SETTINGS }).state).toBe('not_set')
    expect(computeIndexation({ ...base, settings: { ...AKI, index_mode: 'none' } }).state).toBe('none')
    expect(computeIndexation({ ...base, settings: { ...AKI, index_mode: 'manual' } }).state).toBe('manual_missing')
    const done = computeIndexation({
      ...base,
      steps: [...START, { effective_from: '2026-12-01', annual_value: 25600, event_type: 'indexation', source: 'index', percent: 4.5, created_at: '2026-12-01T09:00:00+00:00' }],
      settings: { ...AKI, index_mode: 'manual' },
    })
    expect(done.state).toBe('manual_done')
    expect(done.invoiceText).toBe('Prisjustering 4,5 % från 2026-12-01')
  })

  it('månadsbetalare: nytt månadsbelopp från avtalsdagen och textrad på den månadens faktura', () => {
    const contract = {
      annual_value: 24000,
      contract_start_date: '2025-12-01',
      contract_end_date: null,
      terminated_at: null,
      billing_frequency: 'monthly',
      billing_anchor_month: null,
      billing_active: true,
      notice_period_months: 3,
    }
    const start: IndexStepLike[] = [{ effective_from: '2025-12-01', annual_value: 24000, event_type: 'start' }]
    expect(dueIndexDay(contract, '2026-11-20')).toBe('2026-12-01')
    const r = computeIndexation({ settings: AKI, steps: start, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.priceAfter).toBe(24864)
    const steps = withVirtualIndexStep(start, r)
    const sources = contractSourcesFromRows('c1', { display_name: 'Avtal' }, steps as never, [], [])
    const periods = computePlannedPeriods(contract, { steps: sources.steps, today: '2026-11-20', horizonEnd: '2027-02-01' })
    const nov = periods.find((p) => p.periodStart === '2026-11-01')!
    const dec = periods.find((p) => p.periodStart === '2026-12-01')!
    const jan = periods.find((p) => p.periodStart === '2027-01-01')!
    expect(nov.amount).toBe(2000)
    expect(dec.amount).toBe(2072)
    const decRows = buildContractInvoiceRows('c1', sources, dec)
    expect(decRows.map((x) => x.line_kind)).toEqual(['premium', 'index_note'])
    expect(decRows[1].article_name).toBe('Indexuppräkning 3,6 % enligt Arbetskostnadsindex (AKI), juli 2025 till juli 2026')
    expect(buildContractInvoiceRows('c1', sources, jan).some((x) => x.line_kind === 'index_note')).toBe(false)
    expect(buildContractInvoiceRows('c1', sources, nov).some((x) => x.line_kind === 'index_note')).toBe(false)
  })
})

describe('textraden på fakturan', () => {
  it('årsfaktura: textraden direkt under premieraden', () => {
    const r = computeIndexation({ settings: AKI, steps: START, contractDay: '2026-12-01', indexRows: ROWS })
    const steps = withVirtualIndexStep(START, r)
    const sources = contractSourcesFromRows('c1', { display_name: 'Avtal mekaniska fällor' }, steps as never, [], [])
    const period = {
      kind: 'premium' as const,
      periodStart: '2026-12-01',
      periodEnd: '2027-11-30',
      amount: 25377,
      annualInForce: 25377,
      equipmentRows: [],
      subtotal: 25377,
      vatAmount: 6344.25,
      totalAmount: 31721.25,
      invoiceDate: '2026-10-22',
      dueDate: '2026-11-21',
      isHistorical: false,
      sequenceNumber: 1,
      totalSequenceCount: 1,
    }
    const rows = buildContractInvoiceRows('c1', sources, period)
    expect(rows[0].line_kind).toBe('premium')
    expect(rows[1]).toMatchObject({ line_kind: 'index_note', total_price: 0, article_name: 'Indexuppräkning 3,6 % enligt Arbetskostnadsindex (AKI), juli 2025 till juli 2026' })
  })

  it('korrigering av importerat startpris ger ingen text', () => {
    const steps: IndexStepLike[] = [{ effective_from: '2025-12-01', annual_value: 25000, event_type: 'adjustment', source: 'price_correction' }]
    expect(premiumStepNotes(steps)).toEqual([])
    expect(premiumStepInvoiceText(steps[0], null)).toBeNull()
  })

  it('justering och indexering samma dag: justeringens text', () => {
    const steps: IndexStepLike[] = [
      ...START,
      { effective_from: '2026-12-01', annual_value: 25377, event_type: 'indexation', source: 'auto_index', note: 'Indexuppräkning 3,6 %' },
      { effective_from: '2026-12-01', annual_value: 27500, event_type: 'adjustment', source: 'invoice_price' },
    ]
    expect(premiumStepNotes(steps)).toEqual([
      { effective_from: '2026-12-01', text: 'Prisjustering 12,3 % från 2026-12-01, enligt överenskommelse', event_type: 'adjustment' },
    ])
  })

  it('justering som inte kommer från fakturan eller korrigeringen ger ingen text', () => {
    const step: IndexStepLike = { effective_from: '2026-12-01', annual_value: 27500, event_type: 'adjustment', source: 'karta' }
    expect(premiumStepInvoiceText(step, 24495)).toBeNull()
  })

  it('perioden som textraden hör till', () => {
    expect(priceNoteBelongsToPeriod('2026-12-01', { periodStart: '2026-12-01', periodEnd: '2027-11-30' })).toBe(true)
    // Gamla läget: steg mitt i en årsperiod hör till nästa period
    expect(priceNoteBelongsToPeriod('2026-03-01', { periodStart: '2026-01-01', periodEnd: '2026-12-31' })).toBe(false)
    expect(priceNoteBelongsToPeriod('2026-03-01', { periodStart: '2027-01-01', periodEnd: '2027-12-31' })).toBe(true)
    // Exakt avtalsdag: indexsteg högst 31 dagar in i perioden snäpper
    expect(priceNoteBelongsToPeriod('2026-03-01', { periodStart: '2026-02-15', periodEnd: '2027-02-14' }, { snaps: true })).toBe(true)
  })
})

describe('Korrigera pris och prisändring på faktura', () => {
  const INDEXED: IndexStepLike[] = [
    ...START,
    { effective_from: '2026-12-01', annual_value: 25377, event_type: 'indexation', source: 'auto_index', percent: 3.6 },
  ]

  it('bekräftelsetexten', () => {
    const p = correctionPreview({ steps: INDEXED, newAnnual: 26400, effectiveFrom: '2026-12-01' })
    expect(p.oldAnnual).toBe(25377)
    expect(p.confirmText).toBe(
      'Årspremien ändras från 25 377 kr till 26 400 kr från 2026-12-01. Nästa indexering räknas på 26 400 kr. Utkast som inte har gått till Fortnox räknas om.'
    )
  })

  it('förhandsbesked med tak: varningen', () => {
    const p = invoicePriceChangePreview({
      steps: INDEXED,
      periodStart: '2026-12-01',
      periodEnd: '2027-11-30',
      oldPremiumTotal: 25377,
      newPremiumTotal: 27500,
      settings: { index_cap_percent: 5 },
    })
    expect(p.oldAnnual).toBe(25377)
    expect(p.newAnnual).toBe(27500)
    expect(p.previousYearAnnual).toBe(24495)
    expect(p.increasePercent).toBe(12.3)
    expect(p.overCap).toBe(true)
    expect(p.warning).toBe('Höjningen mot förra avtalsåret blir 12,3 %. Avtalets tak är 5 % per år.')
    expect(p.replacesAutoIndex).toBe(true)
    expect(p.invoiceText).toBe('Prisjustering 12,3 % från 2026-12-01, enligt överenskommelse')
  })

  it('utan tak: ingen takmening', () => {
    const p = invoicePriceChangePreview({
      steps: INDEXED,
      periodStart: '2026-12-01',
      periodEnd: '2027-11-30',
      oldPremiumTotal: 25377,
      newPremiumTotal: 27500,
      settings: { index_cap_percent: null },
    })
    expect(p.warning).toBeNull()
    expect(p.increaseText).toBe('Höjningen mot förra avtalsåret blir 12,3 %.')
  })

  it('månadsfaktura räknas om till årspremie', () => {
    const p = invoicePriceChangePreview({
      steps: INDEXED,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      oldPremiumTotal: 2115,
      newPremiumTotal: 2200,
      settings: { index_cap_percent: null },
    })
    expect(p.newAnnual).toBe(26400)
  })

  it('varningar vid manuell indexjustering', () => {
    expect(manualIndexWarnings(4.5, { index_floor_percent: 1, index_cap_percent: 3 })).toEqual(['4,5 % är mer än avtalets högsta justering, 3 % per år.'])
    expect(manualIndexWarnings(0.5, { index_floor_percent: 1, index_cap_percent: 3 })).toEqual(['0,5 % är mindre än avtalets lägsta justering, 1 % per år.'])
    expect(manualIndexWarnings(2, { index_floor_percent: 1, index_cap_percent: 3 })).toEqual([])
    expect(manualIndexWarnings(9, { index_floor_percent: null, index_cap_percent: null })).toEqual([])
  })
})

describe('inställningar och översikt', () => {
  it('läser inställningarna defensivt', () => {
    expect(parseIndexSettings(null)).toEqual(EMPTY_INDEX_SETTINGS)
    expect(parseIndexSettings({ index_mode: 'aki', index_cap_percent: '3.5', index_notify: true, index_notified_for: '2026-12-01' })).toMatchObject({
      index_mode: 'aki',
      index_cap_percent: 3.5,
      index_notify: true,
      index_notified_for: '2026-12-01',
    })
    expect(parseIndexSettings({ index_mode: 'annat' }).index_mode).toBeNull()
    expect(validateIndexSettings({ index_floor_percent: 4, index_cap_percent: 3 })).toEqual(['Lägst kan inte vara större än Högst'])
  })

  it('etiketter och räknaren', () => {
    expect(indexModeLabel('aki')).toBe('Följer AKI')
    expect(indexModeLabel(null)).toBe('Ej bestämt')
    const counts = countIndexModes(['aki', 'aki', 'manual', null, 'none'])
    expect(indexModeCounterText(counts)).toBe('Följer AKI 2 · Manuellt 1 · Justeras inte 1 · Ej bestämt 1')
  })

  it('summor per år: avtal utan tidigare pris räknas inte in i höjningen', () => {
    const rows = premiumYearSummary([
      { id: 'a', steps: [...START, { effective_from: '2026-12-01', annual_value: 25377, event_type: 'indexation' }] },
      { id: 'b', steps: [{ effective_from: '2026-03-01', annual_value: 10000, event_type: 'indexation' }] },
    ])
    expect(rows).toEqual([{ year: 2026, contracts: 2, contractsWithPrevious: 1, increase: 882, averagePercent: 3.6, premiumAfter: 35377 }])
  })

  it('premiesumman i dag per betalningssätt', () => {
    const s = premiumTodaySummary(
      [
        { annual: 30000, billing_frequency: 'annual' },
        { annual: 10000, billing_frequency: 'monthly' },
        { annual: 0, billing_frequency: 'annual' },
        { annual: 10000, billing_frequency: 'quarterly' },
      ],
      3.8
    )
    expect(s.total).toBe(50000)
    expect(s.contracts).toBe(3)
    expect(s.increase).toBe(1900)
    expect(s.rows.map((r) => [r.label, r.contracts, r.premium, r.share])).toEqual([
      ['Per år', 1, 30000, 60],
      ['Per månad', 1, 10000, 20],
      ['Övriga', 1, 10000, 20],
    ])
  })
})

describe('Kontrollerat: automatiska indexsteg räknas inte som ändring', () => {
  it('tar bort automatiska steg och räknar premien utan dem', () => {
    const events = [
      { event_type: 'start', annual_value: 24495, effective_from: '2025-12-01', source: 'oneflow' },
      { event_type: 'indexation', annual_value: 25377, effective_from: '2026-12-01', source: 'auto_index' },
    ]
    const r = withoutAutoIndexSteps(25377, events, '2026-12-02')
    expect(r.annual_value).toBe(24495)
    expect(r.events).toHaveLength(1)
    // Manuell indexering räknas som förut
    const manual = withoutAutoIndexSteps(25377, [{ ...events[0] }, { ...events[1], source: 'index' }], '2026-12-02')
    expect(manual.annual_value).toBe(25377)
    expect(manual.events).toHaveLength(2)
  })
})

describe('Korrigera pris i avtalskartan ger ingen textrad', () => {
  it('korrigering med tidigare pris: ingen text, prisändring via fakturan: text', () => {
    const base: IndexStepLike[] = [{ effective_from: '2025-12-01', annual_value: 24495, event_type: 'start' }]
    const correction: IndexStepLike = { effective_from: '2026-12-01', annual_value: 26400, event_type: 'adjustment', source: 'price_correction' }
    const viaInvoice: IndexStepLike = { effective_from: '2026-12-01', annual_value: 27500, event_type: 'adjustment', source: 'invoice_price' }
    expect(premiumStepNotes([...base, correction])).toEqual([])
    expect(premiumStepNotes([...base, viaInvoice])).toHaveLength(1)
    expect(premiumStepNotes([...base, viaInvoice])[0].text).toBe('Prisjustering 12,3 % från 2026-12-01, enligt överenskommelse')
  })
})

describe('rättningar efter granskningen 2026-12-01', () => {
  it('textraden hör inte till nästa period när den är längre (skottår, månad, kvartal, halvår)', () => {
    // Årsperiod med 29 februari
    expect(priceNoteBelongsToPeriod('2026-04-01', { periodStart: '2027-04-01', periodEnd: '2028-03-31' })).toBe(false)
    expect(priceNoteBelongsToPeriod('2026-04-01', { periodStart: '2026-04-01', periodEnd: '2027-03-31' })).toBe(true)
    // Månadsbetalare, steg 1 februari: bara februarifakturan
    expect(priceNoteBelongsToPeriod('2026-02-01', { periodStart: '2026-03-01', periodEnd: '2026-03-31' })).toBe(false)
    expect(priceNoteBelongsToPeriod('2026-02-01', { periodStart: '2026-02-01', periodEnd: '2026-02-28' })).toBe(true)
    // Kvartal, steg 1 januari: inte Q2
    expect(priceNoteBelongsToPeriod('2026-01-01', { periodStart: '2026-04-01', periodEnd: '2026-06-30' })).toBe(false)
    expect(priceNoteBelongsToPeriod('2026-01-01', { periodStart: '2026-01-01', periodEnd: '2026-03-31' })).toBe(true)
    // Halvår, steg 1 januari: inte H2
    expect(priceNoteBelongsToPeriod('2026-01-01', { periodStart: '2026-07-01', periodEnd: '2026-12-31' })).toBe(false)
    expect(priceNoteBelongsToPeriod('2026-01-01', { periodStart: '2026-01-01', periodEnd: '2026-06-30' })).toBe(true)
    // Steg mitt i en månad hör till nästa månad
    expect(priceNoteBelongsToPeriod('2026-03-15', { periodStart: '2026-04-01', periodEnd: '2026-04-30' })).toBe(true)
    expect(priceNoteBelongsToPeriod('2026-03-15', { periodStart: '2026-03-01', periodEnd: '2026-03-31' })).toBe(false)
  })

  it('periodens månader tål månadsslut och skottår', () => {
    expect(periodLengthMonths('2027-04-01', '2028-03-31')).toBe(12)
    expect(periodLengthMonths('2024-02-29', '2025-02-27')).toBe(12)
    expect(periodLengthMonths('2026-01-31', '2026-02-27')).toBe(1)
    expect(periodLengthMonths('2026-01-01', '2026-03-31')).toBe(3)
  })

  it('exakt avtalsdag med dag 31: föregående periodstart ur avtalets start', () => {
    expect(exactPreviousPeriodStart('2025-12-31', '2026-02-28', '2026-03-30')).toBe('2026-01-31')
    // Steget 2026-01-31 hör till januariperioden, inte februari
    const feb = { periodStart: '2026-02-28', periodEnd: '2026-03-30' }
    expect(priceNoteBelongsToPeriod('2026-01-31', feb, { previousPeriodStart: '2026-01-31' })).toBe(false)
    expect(priceNoteBelongsToPeriod('2026-01-31', { periodStart: '2026-01-31', periodEnd: '2026-02-27' }, { previousPeriodStart: '2025-12-31' })).toBe(true)
  })

  it('manuella indexsteg ger text bara om de skapats från INDEX_NOTE_SINCE', () => {
    expect(INDEX_NOTE_SINCE).toBe('2026-12-01')
    const step: IndexStepLike = { effective_from: '2026-12-01', annual_value: 25600, event_type: 'indexation', source: 'index', percent: 4.5 }
    expect(premiumStepInvoiceText(step, 24495)).toBeNull()
    expect(premiumStepInvoiceText({ ...step, created_at: '2026-11-30T23:00:00+00:00' }, 24495)).toBeNull()
    expect(premiumStepInvoiceText({ ...step, created_at: '2026-12-01T08:00:00+00:00' }, 24495)).toBe('Prisjustering 4,5 % från 2026-12-01')
    // De befintliga stegen i trappan ger aldrig text
    expect(premiumStepNotes([...START, { ...step, source: 'manual', created_at: '2026-10-01T08:00:00+00:00' }])).toEqual([])
    // Automatiskt steg och prisändring via fakturan ger alltid text, oavsett created_at
    expect(premiumStepInvoiceText({ ...step, source: 'auto_index', note: 'Indexuppräkning 3,6 %', created_at: null }, 24495)).toBe('Indexuppräkning 3,6 %')
    expect(premiumStepInvoiceText({ effective_from: '2026-12-01', annual_value: 27500, event_type: 'adjustment', source: 'invoice_price' }, 24495)).toBe(
      'Prisjustering 12,3 % från 2026-12-01, enligt överenskommelse'
    )
  })

  it('manuellt indexsteg tidigare under avtalsåret stoppar den automatiska indexeringen', () => {
    const steps: IndexStepLike[] = [...START, { effective_from: '2026-03-01', annual_value: 25500, event_type: 'indexation', source: 'index', percent: 4.1 }]
    const r = computeIndexation({ settings: AKI, steps, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.state).toBe('already_done')
    expect(r.existingStep?.effective_from).toBe('2026-03-01')
    expect(r.reason).toContain('2026-03-01')
    expect(r.invoiceText).toBeNull()
    // Nästa avtalsår räknas som vanligt (underlaget är det manuella priset)
    const rows2: IndexValueRow[] = [
      ...ROWS,
      { series: 'AKI_ARB_N', period: '2027-07-01', value_preliminary: 167.7, value_definitive: null },
    ]
    const next = computeIndexation({ settings: AKI, steps, contractDay: '2027-12-01', indexRows: rows2 })
    expect(next.state).toBe('apply')
    expect(next.priceBefore).toBe(25500)
  })

  it('automatiskt steg exakt ett år tidigare stoppar inte', () => {
    const rows2: IndexValueRow[] = [
      ...ROWS,
      { series: 'AKI_ARB_N', period: '2027-07-01', value_preliminary: 167.7, value_definitive: null },
    ]
    const steps: IndexStepLike[] = [...START, { effective_from: '2026-12-01', annual_value: 25377, event_type: 'indexation', source: 'auto_index', note: 'x' }]
    const r = computeIndexation({ settings: AKI, steps, contractDay: '2027-12-01', indexRows: rows2 })
    expect(r.state).toBe('apply')
    expect(r.priceBefore).toBe(25377)
  })

  it('en korrigering tidigare under året stoppar inte, en justering på avtalsdagen gör det', () => {
    const earlier: IndexStepLike[] = [...START, { effective_from: '2026-06-01', annual_value: 26000, event_type: 'adjustment', source: 'price_correction' }]
    expect(computeIndexation({ settings: AKI, steps: earlier, contractDay: '2026-12-01', indexRows: ROWS }).state).toBe('apply')
    const onDay: IndexStepLike[] = [...START, { effective_from: '2026-12-01', annual_value: 26000, event_type: 'adjustment', source: 'price_correction' }]
    const r = computeIndexation({ settings: AKI, steps: onDay, contractDay: '2026-12-01', indexRows: ROWS })
    expect(r.state).toBe('already_done')
    expect(r.existingStep?.event_type).toBe('adjustment')
  })
})
