import { describe, expect, it } from 'vitest'
import { avstamningsMejl, stamAvAvtal, type AvstamningAvtal, type AvstamningFaktura, type AvstamningUnderlag } from './avtalsavstamning'

const avtal = (o: Partial<AvstamningAvtal> = {}): AvstamningAvtal => ({
  id: 'a1', customer_id: 'k1', type: 'contract', status: 'active', signed_at: '2026-01-10', created_at: '2026-01-10',
  contract_start_date: '2026-03-01', contract_end_date: '2027-03-01', notice_period_months: 2, billing_frequency: 'annual',
  billing_anchor_mode: 'start_day', billing_active: true, annual_value: 12000, renewal_mode: 'rolling', oneflow_contract_id: '1', ...o,
})
const faktura = (o: Partial<AvstamningFaktura> = {}): AvstamningFaktura => ({
  id: 'f1', invoice_number: 'INV-1', invoice_type: 'contract', status: 'paid', customer_id: 'k1', customer_name: 'Kund AB', contract_id: 'a1', radAvtal: [],
  contract_invoice_kind: 'premium', is_consolidated: false, is_historical: false, billing_period_start: '2026-03-01', billing_period_end: '2027-02-28',
  subtotal: 12000, datum: '2026-02-20', sent_at: '2026-02-20T10:00:00Z', fortnox_document_number: '100', ...o,
})
const fx = { dokumentnummer: 100, fakturadatum: '2026-02-20', kundnummer: '7', netto: 12000, makulerad: false, kredit: false }
const u = (o: Partial<AvstamningUnderlag> = {}): AvstamningUnderlag => ({
  idag: '2026-12-22', nu: new Date('2026-12-22T07:00:00Z'), avtal: [avtal()], kunder: [{ id: 'k1', company_name: 'Kund AB', site_name: null, organization_number: '556000-1111', customer_number: 7, parent_customer_id: null }],
  steg: [], fakturor: [faktura()], fortnox: [fx], fortnoxLast: '2026-12-22T05:00:00Z', jobb: [], beslut: new Map(), ...o,
})
const typer = (x: AvstamningUnderlag) => stamAvAvtal(x).avvikelser.map((a) => a.typ)

describe('avstämningen', () => {
  it('allt stämmer', () => {
    expect(stamAvAvtal(u())).toMatchObject({ avvikelser: [], avtal: 1, aldrePerioder: 0 })
  })
  it('period utan faktura, och Fortnox-fakturan som kan höra till den', () => {
    const a = stamAvAvtal(u({ fakturor: [], fortnox: [] })).avvikelser
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ typ: 'period', belopp: 12000, nyckel: 'period|a1|2026-03-01' })
    expect(a[0].text).toContain('varken i portalen eller i Fortnox')
    expect(stamAvAvtal(u({ fakturor: [] })).avvikelser[0].text).toContain('Fortnox-faktura 100')
  })
  it('perioder före Fortnox-historiken räknas men larmar inte', () => {
    const r = stamAvAvtal(u({ avtal: [avtal({ contract_start_date: '2025-03-01', signed_at: '2025-02-01', created_at: '2025-02-01' })] }))
    expect(r.avvikelser).toEqual([])
    expect(r.aldrePerioder).toBe(1)
  })
  it('förlängningen larmar när nattjobbet skulle ha skapat den', () => {
    // Sista uppsägningsdag 2027-01-01
    expect(typer(u({ idag: '2027-01-01' }))).toEqual([])
    expect(typer(u({ idag: '2027-01-10' }))).toEqual(['period'])
  })
  it('uppsagt, pausat, avrop och testkund larmar inte', () => {
    expect(typer(u({ fakturor: [], avtal: [avtal({ billing_active: false })] }))).toEqual([])
    expect(typer(u({ fakturor: [], avtal: [avtal({ annual_value: null })] }))).toEqual([])
    expect(typer(u({ fakturor: [], kunder: [{ ...u().kunder[0], company_name: 'Demo AB' }] }))).toEqual([])
  })
  it('saknat intervall', () => {
    expect(stamAvAvtal(u({ avtal: [avtal({ billing_frequency: null })] })).avvikelser[0]).toMatchObject({ typ: 'plan' })
  })
  it('avtal utan kund: ny kund eller dubblett', () => {
    const los = avtal({ id: 'a2', customer_id: null, organization_number: '5560001111', company_name: 'Kund Aktiebolag' })
    expect(stamAvAvtal(u({ avtal: [avtal(), los] })).avvikelser[0].text).toContain('troligen en dubblett')
    expect(stamAvAvtal(u({ avtal: [avtal(), { ...los, organization_number: '556999-2222', company_name: 'Annan' }] })).avvikelser[0].text).toContain('inte upplagd')
  })
  it('nytt avtal vars första faktura skulle ha gått', () => {
    const ny = avtal({ signed_at: '2026-12-01', contract_start_date: '2027-01-01', contract_end_date: '2030-01-01' })
    expect(typer(u({ avtal: [ny], fakturor: [] }))).toEqual(['nytt_avtal'])
    expect(typer(u({ avtal: [ny], fakturor: [], beslut: new Map([['a1', 'godkant' as const]]) }))).toEqual(['period'])
  })
  it('Fortnox: annat belopp, makulerad, saknas', () => {
    expect(stamAvAvtal(u({ fortnox: [{ ...fx, netto: 15000 }] })).avvikelser[0]).toMatchObject({ typ: 'fortnox', belopp: 3000 })
    expect(stamAvAvtal(u({ fortnox: [{ ...fx, makulerad: true }] })).avvikelser[0].text).toContain('makulerad')
    expect(typer(u({ fortnox: [] }))).toEqual(['fortnox'])
    expect(typer(u({ fortnox: [], fortnoxLast: '2026-02-01T00:00:00Z' }))).toEqual([])
  })
  it('Fortnox: ROT-avdraget är ingen skillnad, momsen sägs ut', () => {
    const rot = faktura({ subtotal: 10501.6, total_amount: 13127, rot_rut_fortnox_amount: 4800 })
    expect(typer(u({ fakturor: [rot], fortnox: [{ ...fx, netto: 14341.6, totalt: 17927 }] })).filter((t) => t === 'fortnox')).toEqual([])
    const text = (portal: number, netto: number) => stamAvAvtal(u({ fakturor: [faktura({ subtotal: portal })], fortnox: [{ ...fx, netto }] })).avvikelser[0].text
    expect(text(1992, 2490)).toContain('portalen räknar')
    expect(text(2990, 2396)).toContain('Fortnox räknar')
    expect(text(1242, 1372)).toContain('Kontrollera')
  })
  it('faktura som väntar efter sitt datum', () => {
    const f = (datum: string) => faktura({ status: 'pending_approval', fortnox_document_number: null, datum })
    expect(typer(u({ fakturor: [f('2026-12-19')] }))).toEqual(['vantar'])
    expect(typer(u({ fakturor: [f('2026-12-20')] }))).toEqual([])
  })
  it('nattjobben', () => {
    const j = (status: string, started_at: string) => ({ job_name: 'generate-continuing-contracts', status, started_at, finished_at: null, error_message: 'timeout' })
    expect(typer(u({ jobb: [j('success', '2026-12-22T03:00:00Z')] }))).toEqual([])
    expect(typer(u({ jobb: [j('success', '2026-12-21T03:00:00Z'), j('failed', '2026-12-22T03:00:00Z')] }))).toEqual(['jobb'])
    expect(typer(u({ jobb: [j('success', '2026-12-21T03:00:00Z')] }))).toEqual(['jobb'])
    expect(typer(u({ jobb: [j('running', '2026-12-22T03:00:00Z')] }))).toEqual(['jobb'])
  })
})

describe('mejlet', () => {
  const a = stamAvAvtal(u({ fakturor: [], fortnox: [] })).avvikelser
  it('nytt visas, gammalt räknas', () => {
    const nytt = avstamningsMejl({ avvikelser: a, tidigare: new Set(), avtal: 1, lank: 'https://x' })
    expect(nytt.amne).toBe('Avtalsfakturering: 1 ny sak att titta på')
    expect(nytt.text).toContain('Kund AB')
    const gammalt = avstamningsMejl({ avvikelser: a, tidigare: new Set([a[0].nyckel]), avtal: 1, lank: 'https://x' })
    expect(gammalt.amne).toBe('Avtalsfakturering: inget nytt, 1 kvar sedan tidigare')
    expect(gammalt.text).not.toContain('Kund AB')
    expect(avstamningsMejl({ avvikelser: [], tidigare: new Set(), avtal: 1, lank: 'https://x' }).amne).toBe('Avtalsfakturering: allt stämmer')
  })
  it('namn escapas', () => {
    expect(avstamningsMejl({ avvikelser: [{ ...a[0], namn: '<b>A&B' }], tidigare: new Set(), avtal: 1, lank: 'x' }).html).toContain('&lt;b&gt;A&amp;B')
  })
})
