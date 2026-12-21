import { describe, expect, it } from 'vitest'
import {
  avtalForEnhet,
  avtaletsSistaDag,
  avtalsaretBorjar,
  beslutOmOptionSenast,
  datum,
  fakturaLage,
  fakturaSlag,
  fakturaUrsprung,
  intakter,
  raknaEnheter,
  raknaEnheterAvAntal,
  raknaEnheterAvId,
  senasteFaktura,
  sistaUppsagningsdag,
  summeraFakturor,
  underlagSlag,
} from './kundkortTal'

const TODAY = '2026-12-21'

type Inv = Parameters<typeof summeraFakturor>[0][number]
let n = 0
function inv(p: Partial<Inv>): Inv {
  n += 1
  return {
    id: `i${n}`,
    customer_id: 'k',
    case_id: null,
    invoice_type: 'contract',
    invoice_number: `INV-${n}`,
    status: 'paid',
    subtotal: 100,
    total_amount: 125,
    billing_period_start: '2026-01-01',
    is_historical: false,
    due_date: null,
    created_at: '2026-01-01T10:00:00Z',
    contract_invoice_kind: 'premium',
    balance_due: null,
    fortnox_document_number: null,
    sent_at: null,
    ...p,
  }
}

describe('fakturaklassning', () => {
  it('slag: premie, tillägg och arbete', () => {
    expect(fakturaSlag({ invoice_type: 'contract', contract_invoice_kind: 'premium' })).toBe('premie')
    expect(fakturaSlag({ invoice_type: 'contract', contract_invoice_kind: null })).toBe('premie')
    expect(fakturaSlag({ invoice_type: 'contract', contract_invoice_kind: 'equipment' })).toBe('tillagg')
    expect(fakturaSlag({ invoice_type: 'contract', contract_invoice_kind: 'equipment_monthly' })).toBe('tillagg')
    expect(fakturaSlag({ invoice_type: 'contract', contract_invoice_kind: 'equipment_gap' })).toBe('tillagg')
    expect(fakturaSlag({ invoice_type: 'adhoc', contract_invoice_kind: 'premium' })).toBe('arbete')
    expect(fakturaSlag({ invoice_type: 'case' })).toBe('arbete')
  })

  it('läge: utkast, makulerad, betald, delbetald, skickad', () => {
    expect(fakturaLage(inv({ status: 'pending_approval' }), TODAY)).toBe('utkast')
    expect(fakturaLage(inv({ status: 'draft' }), TODAY)).toBe('utkast')
    expect(fakturaLage(inv({ status: 'ready' }), TODAY)).toBe('utkast')
    expect(fakturaLage(inv({ status: 'cancelled' }), TODAY)).toBe('makulerad')
    expect(fakturaLage(inv({ status: 'paid' }), TODAY)).toBe('betald')
    expect(fakturaLage(inv({ status: 'sent', balance_due: 0 }), TODAY)).toBe('betald')
    expect(fakturaLage(inv({ status: 'sent', balance_due: 50, total_amount: 125, due_date: '2027-01-10' }), TODAY)).toBe('delbetald')
    expect(fakturaLage(inv({ status: 'sent', due_date: '2027-01-10' }), TODAY)).toBe('skickad')
  })

  it('förfallen bara när fakturan är skickad', () => {
    expect(fakturaLage(inv({ status: 'sent', due_date: '2026-12-01' }), TODAY)).toBe('forfallen')
    expect(fakturaLage(inv({ status: 'overdue', due_date: '2026-12-01' }), TODAY)).toBe('forfallen')
    expect(fakturaLage(inv({ status: 'pending_approval', due_date: '2026-01-01' }), TODAY)).toBe('utkast')
  })

  it('ursprung: från Fortnox bara för F-nummer', () => {
    expect(fakturaUrsprung({ is_historical: true, invoice_number: 'F-951' })).toBe('fortnox_import')
    expect(fakturaUrsprung({ is_historical: true, invoice_number: 'INV-202605-0048' })).toBe('import_antagande')
    expect(fakturaUrsprung({ is_historical: false, invoice_number: 'INV-202610-0039' })).toBe('portalen')
  })
})

describe('summeraFakturor', () => {
  it('räknar aldrig utkast eller makulerat som fakturerat', () => {
    const s = summeraFakturor(
      [
        inv({ subtotal: 1000 }),
        inv({ subtotal: 200, contract_invoice_kind: 'equipment' }),
        inv({ subtotal: 50, invoice_type: 'adhoc' }),
        inv({ subtotal: 74591, status: 'pending_approval' }),
        inv({ subtotal: 999, status: 'cancelled' }),
      ],
      TODAY
    )
    expect(s.fakturerat).toBe(1250)
    expect(s.premie).toBe(1000)
    expect(s.tillagg).toBe(200)
    expect(s.arbete).toBe(50)
    expect(s.merforsaljning).toBe(250)
    expect(s.vantar).toBe(74591)
    expect(s.vantarAntal).toBe(1)
  })

  it('historik skiljer Fortnox från importens antaganden (Rågstacken)', () => {
    const s = summeraFakturor(
      [
        inv({ subtotal: 119000, is_historical: true, invoice_number: 'INV-202605-0048' }),
        inv({ subtotal: 52436, is_historical: true, invoice_number: 'F-951', invoice_type: 'adhoc' }),
        inv({ subtotal: 126247, invoice_number: 'INV-202610-0039' }),
      ],
      TODAY
    )
    expect(s.historik).toBe(171436)
    expect(s.fortnox).toBe(52436)
  })
})

describe('senasteFaktura', () => {
  it('senaste skickade efter fakturadatum, aldrig utkast', () => {
    const a = inv({ sent_at: '2026-09-24', billing_period_start: '2026-09-24', invoice_type: 'adhoc' })
    const b = inv({ sent_at: '2026-11-02T08:00:00+00:00', billing_period_start: '2026-11-01' })
    const c = inv({ status: 'pending_approval', billing_period_start: '2027-06-30' })
    const s = senasteFaktura([a, b, c], TODAY)
    expect(s?.faktura.id).toBe(b.id)
    expect(s?.datum).toBe('2026-11-02')
  })
})

describe('intakter', () => {
  const base = { fallbackCustomerId: 'k', today: TODAY }
  const arende = (p: Record<string, unknown>) => ({
    id: `c${++n}`,
    customer_id: 'k',
    case_number: null,
    title: 'Ärende',
    status: 'Avslutat',
    completed_date: '2025-05-01',
    origin: 'case' as const,
    created_at: '2025-04-01',
    scheduled_start: null,
    price: 1000,
    ...p,
  })

  it('beloppsspärren tar bort ärenden med samma belopp som en faktura', () => {
    const r = intakter({
      ...base,
      invoices: [inv({ subtotal: 5000 })],
      cases: [arende({ price: 5000 }), arende({ price: 1200 })],
      billingItems: [],
    })
    expect(r.summor.total).toBe(6200)
    expect(r.summor.arenden).toBe(1200)
    expect(r.summor.premie).toBe(5000)
    expect(r.summor.arbete).toBe(1200)
  })

  it('utkast är aldrig intäkt men spärrar sitt ärende', () => {
    const r = intakter({
      ...base,
      invoices: [inv({ subtotal: 800, status: 'pending_approval', case_id: 'X', invoice_type: 'adhoc' })],
      cases: [arende({ id: 'X', price: 800 })],
      billingItems: [],
    })
    expect(r.summor.total).toBe(0)
    expect(r.fakturor.vantar).toBe(800)
  })

  it('arkiverade och borttagna ärenden räknas inte', () => {
    const r = intakter({
      ...base,
      invoices: [],
      cases: [arende({ legacy_archived_at: '2026-05-01' }), arende({ status: 'Borttaget' })],
      billingItems: [],
    })
    expect(r.summor.total).toBe(0)
  })

  it('underlag med faktura räknas inte två gånger', () => {
    const r = intakter({
      ...base,
      invoices: [
        inv({ invoice_number: 'F-219', billing_period_start: '2026-03-10', subtotal: 8162.4, is_historical: true }),
        inv({ invoice_number: 'INV-202608-0021', billing_period_start: null, subtotal: 2484, invoice_type: 'adhoc', fortnox_document_number: '788' }),
        inv({ status: 'cancelled', billing_period_start: '2026-09-01', subtotal: 1866, invoice_type: 'adhoc' }),
      ],
      cases: [],
      billingItems: [
        { id: 'b1', customer_id: 'k', billing_period_start: '2026-03-01', article_name: 'Historisk avtalsfaktura', total_price: 8162.4, status: 'paid', invoice_number: '219', fortnox_document_number: null },
        { id: 'b2', customer_id: 'k', billing_period_start: '2026-08-19', article_name: 'Sanering Geting', total_price: 2484, status: 'invoiced', invoice_number: 'INV-202608-0021', fortnox_document_number: '788' },
        { id: 'b3', customer_id: 'k', billing_period_start: '2026-09-01', article_name: 'Tilläggsstation per år', total_price: 1865.53, status: 'invoiced', invoice_number: null, fortnox_document_number: null },
        { id: 'b4', customer_id: 'k', billing_period_start: '2024-08-01', article_name: 'Historisk avtalsfaktura', total_price: 11495, status: 'paid', invoice_number: null, fortnox_document_number: null },
      ],
    })
    expect(r.poster.filter((p) => p.source === 'billing_item').map((p) => p.id)).toEqual(['b4'])
    expect(r.summor.underlag).toBe(11495)
  })

  it('underlagsraders slag efter artikel, inte "engång"', () => {
    expect(underlagSlag({ article_name: 'Historisk avtalsfaktura' })).toBe('premie')
    expect(underlagSlag({ article_name: 'Historisk engångsfaktura' })).toBe('arbete')
    expect(underlagSlag({ article_name: 'Sanering Råtta' })).toBe('arbete')
    expect(underlagSlag({ article_name: 'Mekanisk fälla (tilläggsstation)' })).toBe('tillagg')
  })
})

describe('datum', () => {
  it('ÅÅÅÅ-MM-DD, tidsstämplar i svensk tid', () => {
    expect(datum('2026-11-01')).toBe('2026-11-01')
    expect(datum('2026-11-01T23:30:00+00:00')).toBe('2026-11-02')
    expect(datum(null)).toBe('')
  })
})

describe('sista uppsägningsdag', () => {
  const ragstacken = {
    contract_start_date: '2023-03-01',
    contract_end_date: '2026-11-01',
    notice_period_months: 3,
    renewal_mode: 'rolling',
    terminated_at: null,
    effective_end_date: null,
  }

  it(`Rågstacken ger 2027-08-01 (TZ=${process.env.TZ ?? 'lokal'})`, () => {
    expect(sistaUppsagningsdag(ragstacken, TODAY)).toBe('2027-08-01')
  })

  it('option ger ingen sista uppsägningsdag men beslut om option', () => {
    const lomma = {
      ...ragstacken,
      contract_start_date: '2026-10-11',
      contract_end_date: '2028-10-11',
      renewal_mode: 'option',
      option_decision_deadline: '2028-04-11',
    }
    expect(sistaUppsagningsdag(lomma, TODAY)).toBeNull()
    expect(beslutOmOptionSenast(lomma)).toBe('2028-04-11')
    expect(beslutOmOptionSenast({ ...lomma, option_decision_deadline: null })).toBeNull()
  })

  it('avtalstidens sista dag är dagen före periodskiftet', () => {
    expect(avtaletsSistaDag(ragstacken)).toBe('2026-10-31')
    expect(avtaletsSistaDag({ contract_end_date: '2026-11-01', effective_end_date: '2026-12-31' })).toBe('2026-12-31')
    expect(avtaletsSistaDag({ contract_end_date: null, effective_end_date: null })).toBeNull()
  })
})

describe('avtalsaretBorjar', () => {
  it('följer ankarmånaden (Rågstacken: november)', () => {
    expect(avtalsaretBorjar({ contract_start_date: '2023-03-01', contract_end_date: '2026-11-01', notice_period_months: 3, terminated_at: null, effective_end_date: null, billing_anchor_month: 11 }, TODAY)).toBe('2026-11-01')
    expect(avtalsaretBorjar({ contract_start_date: '2023-03-01', contract_end_date: null, notice_period_months: 3, terminated_at: null, effective_end_date: null, billing_anchor_month: 11 }, '2026-10-15')).toBe('2025-11-01')
  })
  it('utan ankarmånad: startmånaden', () => {
    expect(avtalsaretBorjar({ contract_start_date: '2023-03-15', contract_end_date: null, notice_period_months: 3, terminated_at: null, effective_end_date: null }, TODAY)).toBe('2026-03-01')
  })
  it('exakt avtalsdag (Lomma)', () => {
    expect(avtalsaretBorjar({ contract_start_date: '2026-10-11', contract_end_date: '2028-10-11', notice_period_months: 3, terminated_at: null, effective_end_date: null, billing_anchor_mode: 'start_day' }, TODAY)).toBe('2026-10-11')
  })
})

describe('antal', () => {
  it('raknaEnheter för Lomma: 4 regioner, 5 enheter', () => {
    const units = [
      ...Array.from({ length: 4 }, () => ({ is_regional: true })),
      ...Array.from({ length: 5 }, () => ({ is_regional: false })),
    ]
    expect(raknaEnheter({ is_regional: true }, units)).toEqual({ regioner: 4, enheter: 5, totalt: 9 })
    expect(raknaEnheterAvAntal(true, 9, 4)).toEqual({ regioner: 4, enheter: 5, totalt: 9 })
    expect(raknaEnheterAvId(['r1', 'u1', 'u2'], (id) => id.startsWith('r'))).toEqual({ regioner: 1, enheter: 2, totalt: 3 })
  })
  it('vanlig multisite: inga regioner', () => {
    expect(raknaEnheter({ is_regional: false }, [{ is_regional: true }, {}])).toEqual({ regioner: 0, enheter: 2, totalt: 2 })
  })

  const avtal = (p: Record<string, unknown>) => ({
    id: 'a',
    customer_id: 'hk',
    status: 'active',
    template_id: 'local',
    oneflow_contract_id: null,
    effective_end_date: null,
    contract_end_date: '2028-10-11',
    terminated_at: null,
    covers_all_sites: false,
    ...p,
  }) as unknown as Parameters<typeof avtalForEnhet>[1][number]

  it('avtalForEnhet med covers_all_sites', () => {
    const contracts = [avtal({ covers_all_sites: true })]
    expect(avtalForEnhet({ id: 'e1' }, contracts, [], TODAY)).toHaveLength(1)
  })
  it('avtalForEnhet: eget avtal, omfattningsrad och avslutat täcker-alla', () => {
    const contracts = [
      avtal({ id: 'egen', customer_id: 'e1' }),
      avtal({ id: 'site' }),
      avtal({ id: 'slut', covers_all_sites: true, status: 'ended', contract_end_date: '2025-01-01' }),
    ]
    const sites = [
      { contract_id: 'site', customer_id: 'e1', active_to: null },
      { contract_id: 'site', customer_id: 'e2', active_to: '2026-01-01' },
    ]
    expect(avtalForEnhet({ id: 'e1' }, contracts, sites, TODAY).map((c) => c.id).sort()).toEqual(['egen', 'site'])
    expect(avtalForEnhet({ id: 'e2' }, contracts, sites, TODAY)).toHaveLength(0)
  })
})
