import { describe, expect, it } from 'vitest'
import { faktureringsMening, krText, periodManader, periodText, rytmText, varforDarefter, varforKommande, type KommandeIn } from './regler'

const arsvisNovember = { billing_frequency: 'annual', billing_anchor_month: 11, contract_start_date: '2023-03-01' }

describe('faktureringsMening', () => {
  it('Rågstacken: årsvis i november, en faktura per avtal, per ärende, e-post', () => {
    expect(faktureringsMening({ avtal: [arsvisNovember], samlingsfaktura: false, arenden: 'per_case', fakturavag: 'email' })).toBe(
      'Kunden faktureras årsvis i november, en faktura per avtal, ärenden per ärende, via e-post.'
    )
  })

  it('ankarmånaden saknas: startmånaden gäller (som planeraren)', () => {
    expect(rytmText([{ billing_frequency: 'annual', billing_anchor_month: null, contract_start_date: '2024-06-15' }])).toBe('årsvis i juni')
  })

  it('avtalsdagen: startmånaden gäller före ankarmånaden', () => {
    expect(
      rytmText([{ billing_frequency: 'annual', billing_anchor_month: 1, billing_anchor_mode: 'start_day', contract_start_date: '2026-06-30' }])
    ).toBe('årsvis i juni')
  })

  it('halvårsvis och kvartalsvis räknas från startmånaden', () => {
    expect(rytmText([{ billing_frequency: 'semi_annual', contract_start_date: '2025-11-01' }])).toBe('halvårsvis i maj och november')
    expect(periodManader({ billing_frequency: 'quarterly', contract_start_date: '2025-11-01' })).toEqual([2, 5, 8, 11])
    expect(rytmText([{ billing_frequency: 'monthly', contract_start_date: '2025-11-01' }])).toBe('månadsvis')
  })

  it('samlingsfaktura gäller bara med flera avtal', () => {
    const tva = [arsvisNovember, { billing_frequency: 'annual', billing_anchor_month: 6, contract_start_date: '2024-06-01' }]
    expect(faktureringsMening({ avtal: tva, samlingsfaktura: true, arenden: 'monthly_batch', fakturavag: 'einvoice' })).toBe(
      'Kunden faktureras årsvis i juni och november, en samlingsfaktura för alla avtal, ärenden samlat per månad, via e-faktura.'
    )
    expect(faktureringsMening({ avtal: [arsvisNovember], samlingsfaktura: true, arenden: 'per_case', fakturavag: 'print' })).toBe(
      'Kunden faktureras årsvis i november, en faktura per avtal, ärenden per ärende, via brev.'
    )
  })

  it('olika rytmer slås ihop', () => {
    expect(rytmText([arsvisNovember, { billing_frequency: 'monthly', contract_start_date: '2024-01-01' }])).toBe('årsvis i november och månadsvis')
  })

  it('utan avtal, utan rytm och utan fakturaväg', () => {
    expect(faktureringsMening({ avtal: [], samlingsfaktura: false, arenden: 'per_case', fakturavag: 'email' })).toBe(
      'Kunden har inget avtal, ärenden faktureras per ärende, via e-post.'
    )
    expect(faktureringsMening({ avtal: [{ billing_frequency: null }], samlingsfaktura: false, arenden: 'per_case', fakturavag: null })).toBe(
      'Avtalet saknar faktureringsrytm, ärenden faktureras per ärende, fakturavägen är inte satt.'
    )
  })
})

describe('periodText', () => {
  it('ankarmånad, avtalsdag och månadsvis', () => {
    expect(periodText(arsvisNovember)).toBe('Årsvis, avtalsåret börjar 1 november')
    expect(periodText({ billing_frequency: 'annual', billing_anchor_mode: 'start_day', contract_start_date: '2026-06-30' })).toBe(
      'Årsvis, följer avtalsdagen (30 juni)'
    )
    expect(periodText({ billing_frequency: 'monthly' })).toBe('Månadsvis, en period per kalendermånad')
    expect(periodText({ billing_frequency: null })).toBe('Faktureringsrytm saknas')
  })
})

describe('varforKommande', () => {
  const premie: KommandeIn = {
    kind: 'premium',
    periodStart: '2027-11-01',
    periodEnd: '2028-10-31',
    invoiceDate: '2027-09-22',
    amount: 74591,
    subtotal: 74591,
    annualInForce: 74591,
    utkastFinns: false,
  }

  it('årspremien: regel, belopp, förskott och när utkastet skapas', () => {
    expect(varforKommande(premie, arsvisNovember)).toBe(
      'Avtalet faktureras årsvis och avtalsåret börjar 1 november. ' +
        'Årspremien 74 591 kr faktureras för perioden 2027-11-01 till 2028-10-31. ' +
        'Fakturan skickas 2027-09-22, 40 dagar före periodstart, så kunden betalar i förskott. ' +
        'Utkastet skapas 2027-09-22 och väntar sedan på godkännande.'
    )
  })

  it('kvartalsvis delar premien, tillägg på samma faktura och utkast som finns', () => {
    const text = varforKommande(
      { ...premie, periodStart: '2027-02-01', periodEnd: '2027-04-30', invoiceDate: '2027-01-01', amount: 25000, subtotal: 27500, annualInForce: 100000, utkastFinns: true },
      { billing_frequency: 'quarterly', contract_start_date: '2025-11-01' }
    )
    expect(text).toContain('Avtalet faktureras kvartalsvis och perioderna börjar 1 februari, maj, augusti och november.')
    expect(text).toContain('Årspremien 100 000 kr delas i 4 lika delar, 25 000 kr för perioden 2027-02-01 till 2027-04-30.')
    expect(text).toContain('Tilläggsstationer på samma faktura ger 2 500 kr.')
    expect(text).toContain('Utkastet finns redan')
  })

  it('månadsfaktura skapas en vecka före', () => {
    const text = varforKommande(
      { ...premie, periodStart: '2027-02-01', periodEnd: '2027-02-28', invoiceDate: '2027-02-01', creationDate: '2027-01-25', amount: 1000, subtotal: 1000, annualInForce: 12000 },
      { billing_frequency: 'monthly' }
    )
    expect(text).toContain('Fakturan skickas 2027-02-01.')
    expect(text).toContain('Utkastet skapas 2027-01-25')
    expect(text).toContain('delas i 12 lika delar, 1 000 kr')
  })

  it('tilläggsstationer, samlingsfaktura, förlängning och faktureringsgrupp', () => {
    const v2 = varforKommande({ ...premie, kind: 'equipment', billingGroupName: 'Månadsgruppen' }, { ...arsvisNovember, addon_rules: 'v2' })
    expect(v2).toContain('Tilläggsstationerna följer premien')
    expect(v2).toContain('faktureringsgruppen Månadsgruppen')
    expect(varforKommande({ ...premie, kind: 'equipment' }, arsvisNovember)).toContain('på egen faktura i samband med årsfakturan')
    const sam = varforKommande({ ...premie, consolidated: true, renewal: true }, null)
    expect(sam).toContain('Premien för perioden 2027-11-01 till 2028-10-31 är 74 591 kr.')
    expect(sam).toContain('samlingsfaktura')
    expect(sam).toContain('nästa avtalsår')
  })

  it('därefter: sista uppsägningsdag och dagen utkastet skapas', () => {
    expect(varforDarefter({ periodStart: '2028-11-01', periodEnd: '2029-10-31', planDate: '2028-08-02', noticeDeadline: '2028-08-01' })).toBe(
      'Avtalet löper vidare. Perioden 2028-11-01 till 2029-10-31 planeras först när sista uppsägningsdag passerat (2028-08-01), och utkastet skapas 2028-08-02 om avtalet inte sägs upp.'
    )
  })

  it('krText', () => {
    expect(krText(1234567)).toBe('1 234 567 kr')
    expect(krText(0)).toBe('0 kr')
  })
})
