import { describe, expect, it } from 'vitest'
import {
  byggAlla,
  byggPortalfaktura,
  byggRader,
  fakturansSlag,
  periodUrText,
  skaSkrivas,
  svenskMidnatt,
  type AvtalIn,
  type Forslag,
  type Kontext,
  type KundIn,
  type PortalAvtalsfaktura,
  type PortalOriginal,
  type SpegelFaktura,
  type Underlag,
} from './fortnoxFakturaSkapare'
import { fakturaLage, fakturaUrsprung, intakter, summeraFakturor } from './kundkortTal'

const KUND: KundIn = {
  id: 'kund-1',
  customer_number: 1540,
  parent_customer_id: null,
  company_name: 'Testbolaget AB',
  organization_number: '556000-0000',
  billing_email: 'faktura@example.se',
  contact_email: null,
  contact_phone: null,
  billing_address: 'Gatan 1',
  contact_address: null,
}

const ENHET: KundIn = { ...KUND, id: 'enhet-1', customer_number: 515, parent_customer_id: 'hk-1' }

function avtal(p: Partial<AvtalIn> = {}): AvtalIn {
  return {
    id: 'avtal-1',
    customer_id: KUND.id,
    status: 'active',
    template_id: '8486368',
    oneflow_contract_id: '123',
    contract_start_date: '2025-02-10',
    start_date: null,
    contract_end_date: '2027-02-10',
    effective_end_date: null,
    terminated_at: null,
    billing_frequency: 'annual',
    billing_anchor_month: null,
    billing_anchor_mode: 'start_day',
    annual_value: 26900,
    ...p,
  }
}

function faktura(p: Partial<SpegelFaktura> = {}): SpegelFaktura {
  return {
    dokumentnummer: 900,
    fakturadatum: '2026-07-01',
    kundnummer: '1540',
    netto: 3490,
    totalt: 4362.5,
    moms: 872.5,
    kredit: false,
    makulerad: false,
    kreditreferens: null,
    ert_ordernummer: null,
    anmarkning: '\n\n\n\nÖversänder faktura enligt överenskommelse.\n\n\n\n',
    rader: [{ beskrivning: 'Sanering Råtta', artikelnummer: '27', antal: 1, a_pris: 3490, totalt: 3490, husarbete: false }],
    fakturatyp: 'INVOICE',
    avtalsreferens: null,
    skattereduktion: 'none',
    ...p,
  }
}

const premie = (p: Partial<SpegelFaktura> = {}) =>
  faktura({
    dokumentnummer: 43,
    fakturadatum: '2026-02-05',
    netto: 27705,
    totalt: 34631.25,
    moms: 6926.25,
    rader: [{ beskrivning: 'Skadedjursavtal Betongstation', artikelnummer: '32', antal: 1, a_pris: 27705, totalt: 27705, husarbete: false }],
    ...p,
  })

const ctx = (p: Partial<Kontext> = {}): Kontext => ({ kund: KUND, avtal: [], avtalsfakturor: [], ...p })

describe('hjälpare', () => {
  it('svensk midnatt med rätt offset vinter och sommar', () => {
    expect(svenskMidnatt('2026-02-05')).toBe('2026-02-04T23:00:00.000Z')
    expect(svenskMidnatt('2026-07-01')).toBe('2026-06-30T22:00:00.000Z')
  })

  it('period ur text: datumintervall och "avser månad"', () => {
    expect(periodUrText({ rader: [{ beskrivning: 'Årspremie, 2026-10-01 t.o.m. 2027-09-30', artikelnummer: '32', antal: 1, a_pris: 1, totalt: 1, husarbete: false }], anmarkning: null })).toEqual({ start: '2026-10-01', end: '2027-09-30' })
    expect(periodUrText({ rader: [{ beskrivning: 'Avser februari 2026', artikelnummer: null, antal: 0, a_pris: 0, totalt: 0, husarbete: false }], anmarkning: null })).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(periodUrText({ rader: [], anmarkning: 'Inget datum här' })).toBeNull()
  })

  it('slag efter raderna', () => {
    expect(fakturansSlag(faktura()).slag).toBe('arbete')
    expect(fakturansSlag(premie()).slag).toBe('premie')
    expect(fakturansSlag(faktura({ rader: [{ beskrivning: 'Skadedjursskydd enligt avtal, avser januari 2026', artikelnummer: null, antal: 1, a_pris: 100, totalt: 100, husarbete: false }] })).slag).toBe('premie')
    expect(fakturansSlag(faktura({ rader: [{ beskrivning: 'Mekanisk fälla, tilläggsstation', artikelnummer: '144', antal: 2, a_pris: 50, totalt: 100, husarbete: false }] })).slag).toBe('tillagg')
  })

  it('rader med priser inkl. moms räknas om till exkl. moms och summerar till netto', () => {
    const f = faktura({ netto: 2792, moms: 698, totalt: 3490, rader: [{ beskrivning: 'Sanering Silverfisk', artikelnummer: '51', antal: 1, a_pris: 3490, totalt: 3490, husarbete: false }] })
    const rader = byggRader(f, { slag: 'arbete', contractId: null, rotRut: null })
    expect(rader).toHaveLength(1)
    expect(rader[0].total_price).toBe(2792)
    expect(rader[0].unit_price).toBe(2792)
    expect(rader[0].vat_rate).toBe(25)
  })

  it('tomma textrader tas bort, textrader med innehåll behålls utan belopp', () => {
    const f = faktura({
      rader: [
        { beskrivning: 'Sanering Råtta', artikelnummer: '27', antal: 1, a_pris: 3490, totalt: 3490, husarbete: false },
        { beskrivning: '', artikelnummer: null, antal: 0, a_pris: 0, totalt: 0, husarbete: false },
        { beskrivning: 'Avser besöket 2026-06-20', artikelnummer: null, antal: 0, a_pris: 0, totalt: 0, husarbete: false },
      ],
    })
    const rader = byggRader(f, { slag: 'arbete', contractId: null, rotRut: null })
    expect(rader.map((r) => [r.article_name, r.total_price, r.line_kind])).toEqual([
      ['Sanering Råtta', 3490, 'service'],
      ['Avser besöket 2026-06-20', 0, null],
    ])
  })
})

describe('byggPortalfaktura', () => {
  it('arbete blir merförsäljning som portalens egna adhoc-fakturor', () => {
    const f = byggPortalfaktura(faktura(), ctx())
    expect(f.atgard).toBe('skapa')
    expect(f.koppling).toBe('merforsaljning')
    expect(f.osakerhet).toBe('ingen')
    const inv = f.invoice!
    expect(inv).toMatchObject({
      invoice_type: 'adhoc',
      contract_invoice_kind: 'premium',
      customer_id: 'kund-1',
      contract_id: null,
      status: 'sent',
      is_historical: false,
      fortnox_document_number: '900',
      subtotal: 3490,
      vat_amount: 872.5,
      total_amount: 4362.5,
      billing_period_start: '2026-07-01',
      billing_period_end: '2026-07-31',
      sent_at: '2026-06-30T22:00:00.000Z',
      created_at: '2026-06-30T22:00:00.000Z',
      notes: null,
      credited_fortnox_document_number: null,
    })
    expect(inv.invoice_number).toMatch(/^INV-202607-\d{4}$/)
    expect(f.items).toEqual([
      { article_code: '27', article_name: 'Sanering Råtta', quantity: 1, unit_price: 3490, total_price: 3490, vat_rate: 25, line_kind: 'service', contract_id: null, rot_rut_type: null },
    ])
  })

  it('premie med ett levande avtal kopplas till avtalet och perioden runt fakturadatumet', () => {
    const f = byggPortalfaktura(premie(), ctx({ avtal: [avtal({ annual_value: 27705 })] }))
    expect(f.koppling).toBe('avtal')
    expect(f.contract_id).toBe('avtal-1')
    expect(f.period_start).toBe('2026-02-10')
    expect(f.period_end).toBe('2027-02-09')
    expect(f.osakerhet).toBe('lag') // perioden härledd, ingen periodtext
    expect(f.invoice).toMatchObject({ invoice_type: 'contract', contract_invoice_kind: 'premium', contract_id: 'avtal-1', billing_period_start: '2026-02-10' })
    expect(f.items[0]).toMatchObject({ line_kind: 'premium', contract_id: 'avtal-1' })
  })

  it('periodtext på fakturan gör kopplingen säker', () => {
    const f = byggPortalfaktura(
      premie({ rader: [{ beskrivning: 'Årspremie Skadedjursavtal, 2026-02-10 t.o.m. 2027-02-09', artikelnummer: '32', antal: 1, a_pris: 27705, totalt: 27705, husarbete: false }] }),
      ctx({ avtal: [avtal({ annual_value: 27705 })] })
    )
    expect(f.osakerhet).toBe('ingen')
    expect(f.period_start).toBe('2026-02-10')
  })

  it('utkast för perioden: koppla utkastet, skapa ingen ny faktura', () => {
    const utkast: PortalAvtalsfaktura = {
      id: 'u1', invoice_number: 'INV-202601-0042', contract_id: 'avtal-1', status: 'pending_approval',
      billing_period_start: '2026-02-10', billing_period_end: '2027-02-09', is_historical: false, fortnox_document_number: null, contract_invoice_kind: 'premium',
    }
    const f = byggPortalfaktura(premie(), ctx({ avtal: [avtal({ annual_value: 27705 })], avtalsfakturor: [utkast] }))
    expect(f.atgard).toBe('koppla_utkast')
    expect(f.utkast).toBe('INV-202601-0042')
    expect(f.invoice).toBeNull()
  })

  it('perioden redan fakturerad i portalen: hög osäkerhet, skrivs inte', () => {
    const fnr: PortalAvtalsfaktura = {
      id: 'f1', invoice_number: 'F-51', contract_id: 'avtal-1', status: 'paid',
      billing_period_start: '2026-02-10', billing_period_end: '2027-02-09', is_historical: true, fortnox_document_number: '51', contract_invoice_kind: 'premium',
    }
    const f = byggPortalfaktura(premie(), ctx({ avtal: [avtal({ annual_value: 27705 })], avtalsfakturor: [fnr] }))
    expect(f.osakerhet).toBe('hog')
    expect(skaSkrivas(f)).toBe(false)
    expect(skaSkrivas(f, { medOsakra: true })).toBe(true)
  })

  it('premie utan avtal i portalen blir merförsäljning med hög osäkerhet', () => {
    const f = byggPortalfaktura(premie(), ctx())
    expect(f.koppling).toBe('merforsaljning')
    expect(f.osakerhet).toBe('hog')
    expect(f.invoice?.invoice_type).toBe('adhoc')
  })

  it('avtal på kundraden (syntetiskt) ger contract_id NULL som portalens egna', () => {
    const synth = avtal({ id: 'synth-kund-1', template_id: 'synthetic', syntetiskt: true, annual_value: 27705 })
    const f = byggPortalfaktura(premie(), ctx({ avtal: [synth] }))
    expect(f.koppling).toBe('avtal')
    expect(f.contract_id).toBe('synth-kund-1')
    expect(f.invoice?.invoice_type).toBe('contract')
    expect(f.invoice?.contract_id).toBeNull()
    expect(f.items[0].contract_id).toBeNull()
  })

  it('enhet med eget kundnummer: fakturan på enheten, huvudkontorets avtal', () => {
    const hkAvtal = avtal({ id: 'hk-avtal', customer_id: 'hk-1', annual_value: 11520 })
    const f = byggPortalfaktura(
      premie({ dokumentnummer: 843, kundnummer: '515', netto: 11520, totalt: 14400, moms: 2880, rader: [{ beskrivning: 'Skadedjursavtal Gnagare', artikelnummer: '38', antal: 1, a_pris: 11520, totalt: 11520, husarbete: false }] }),
      { kund: ENHET, avtal: [hkAvtal], avtalsfakturor: [] }
    )
    expect(f.enhet).toBe(true)
    expect(f.customer_id).toBe('enhet-1')
    expect(f.invoice?.customer_id).toBe('enhet-1')
    expect(f.contract_id).toBe('hk-avtal')
    expect(f.skal.join(' ')).toContain('Enhet med eget kundnummer')
  })
})

describe('krediter (byggAlla)', () => {
  const underlag = (saknade: SpegelFaktura[], extra: Partial<Underlag> = {}): Underlag => ({
    saknade,
    spegel: saknade.map((s) => ({ dokumentnummer: s.dokumentnummer, netto: s.netto, kreditreferens: s.kreditreferens, kredit: s.kredit, makulerad: s.makulerad })),
    kundPerNummer: new Map([['1540', KUND], ['515', ENHET]]),
    avtalPerKund: new Map(),
    avtalsfakturor: [],
    portalPerNummer: new Map(),
    ...extra,
  })

  it('helkrediterad faktura skapas makulerad, krediten skapas inte', () => {
    const original = premie({ kreditreferens: 45 })
    const kredit = premie({ dokumentnummer: 45, netto: -27705, totalt: -34631.25, moms: -6926.25, kredit: true, rader: [{ beskrivning: 'Skadedjursavtal Betongstation', artikelnummer: '32', antal: -1, a_pris: 27705, totalt: -27705, husarbete: false }] })
    const ut = byggAlla(underlag([kredit, original], { avtalPerKund: new Map([[KUND.id, [avtal({ annual_value: 27705 })]]]) }))
    const o = ut.find((f) => f.dokumentnummer === 43) as Forslag
    const k = ut.find((f) => f.dokumentnummer === 45) as Forslag
    expect(o.atgard).toBe('skapa')
    expect(o.invoice?.status).toBe('cancelled')
    expect(o.invoice?.notes).toContain('Krediterad i sin helhet i Fortnox med kreditfaktura 45')
    expect(k.atgard).toBe('hoppa_over')
    expect(k.koppling).toBe('kredit_via_original')
    expect(k.invoice).toBeNull()
  })

  it('delkredit av merförsäljning på en enhet blir en kreditfaktura med negativt belopp', () => {
    const original = faktura({ dokumentnummer: 451, kundnummer: '515', netto: 15960, totalt: 19950, moms: 3990, kreditreferens: 612 })
    const kredit = faktura({ dokumentnummer: 612, kundnummer: '515', netto: -11970, totalt: -14962.5, moms: -2992.5, kredit: true, rader: [{ beskrivning: 'Sanering Råtta', artikelnummer: '27', antal: -1, a_pris: 11970, totalt: -11970, husarbete: false }] })
    const ut = byggAlla(underlag([original, kredit]))
    const k = ut.find((f) => f.dokumentnummer === 612) as Forslag
    expect(k.atgard).toBe('skapa')
    expect(k.koppling).toBe('kredit')
    expect(k.customer_id).toBe('enhet-1')
    expect(k.invoice).toMatchObject({ invoice_type: 'adhoc', subtotal: -11970, total_amount: -14962.5, credited_fortnox_document_number: '451', status: 'sent' })
    expect(k.items[0].total_price).toBe(-11970)
    const o = ut.find((f) => f.dokumentnummer === 451) as Forslag
    expect(o.invoice?.status).toBe('sent')
  })

  it('kredit mot betald avtalsfaktura i portalen blir premiejustering på avtalet', () => {
    const pOrig: PortalOriginal = {
      invoice_number: 'F-1000', status: 'paid', invoice_type: 'contract', contract_invoice_kind: 'premium',
      contract_id: 'avtal-1', billing_period_start: '2026-02-13', billing_period_end: '2027-02-12',
    }
    const kredit = premie({ dokumentnummer: 1222, netto: -3332, totalt: -4165, moms: -833, kredit: true, rader: [{ beskrivning: 'Avtal mekanisk fälla', artikelnummer: '39', antal: -1, a_pris: 3332, totalt: -3332, husarbete: false }] })
    const spegel = [
      { dokumentnummer: 1000, netto: 3332, kreditreferens: 1222, kredit: false, makulerad: false },
      { dokumentnummer: 1222, netto: -3332, kreditreferens: null, kredit: true, makulerad: false },
    ]
    const ut = byggAlla(underlag([kredit], { spegel, portalPerNummer: new Map([['1000', pOrig]]) }))
    expect(ut[0].atgard).toBe('skapa')
    expect(ut[0].invoice).toMatchObject({
      invoice_type: 'contract', contract_invoice_kind: 'adjustment', contract_id: 'avtal-1',
      billing_period_start: '2026-02-13', subtotal: -3332, credited_fortnox_document_number: '1000',
    })
  })

  it('originalet redan makulerat i portalen: krediten skapas inte', () => {
    const pOrig: PortalOriginal = { invoice_number: 'F-59', status: 'cancelled', invoice_type: 'contract', contract_invoice_kind: 'premium', contract_id: null, billing_period_start: null, billing_period_end: null }
    const kredit = faktura({ dokumentnummer: 233, netto: -9995, totalt: -12493.75, moms: -2498.75, kredit: true })
    const spegel = [
      { dokumentnummer: 59, netto: 9995, kreditreferens: 233, kredit: false, makulerad: false },
      { dokumentnummer: 233, netto: -9995, kreditreferens: null, kredit: true, makulerad: false },
    ]
    const ut = byggAlla(underlag([kredit], { spegel, portalPerNummer: new Map([['59', pOrig]]) }))
    expect(ut[0].atgard).toBe('hoppa_over')
    expect(ut[0].koppling).toBe('kredit_via_original')
  })

  it('två fakturor för samma avtal får inte samma period', () => {
    const a = avtal({ billing_frequency: 'monthly', annual_value: 12 * 7755, contract_start_date: '2025-01-14', billing_anchor_mode: null })
    const jan = premie({ dokumentnummer: 29, fakturadatum: '2026-02-03', netto: 7755, totalt: 9693.75, moms: 1938.75, rader: [{ beskrivning: 'Skadedjursskydd lastkaj, avser januari 2026', artikelnummer: null, antal: 1, a_pris: 7755, totalt: 7755, husarbete: false }] })
    const jan2 = premie({ dokumentnummer: 31, fakturadatum: '2026-02-04', netto: 7755, totalt: 9693.75, moms: 1938.75, rader: jan.rader })
    const ut = byggAlla(underlag([jan, jan2], { avtalPerKund: new Map([[KUND.id, [a]]]) }))
    expect(ut[0].period_start).toBe('2026-01-01')
    expect(ut[0].osakerhet).toBe('ingen')
    expect(ut[1].osakerhet).toBe('hog')
    expect(ut[1].skal.join(' ')).toContain('Perioden finns redan på Fortnox 29')
  })
})

describe('kundkortets tal räknar de skapade fakturorna utan specialfall', () => {
  it('premie, merförsäljning, kredit och makulerad', () => {
    const ut = byggAlla({
      saknade: [
        premie({ dokumentnummer: 43, kreditreferens: null }),
        faktura({ dokumentnummer: 451, netto: 15960, totalt: 19950, moms: 3990, kreditreferens: 612 }),
        faktura({ dokumentnummer: 612, netto: -11970, totalt: -14962.5, moms: -2992.5, kredit: true }),
        faktura({ dokumentnummer: 700, netto: 5000, totalt: 6250, moms: 1250, kreditreferens: 701 }),
        faktura({ dokumentnummer: 701, netto: -5000, totalt: -6250, moms: -1250, kredit: true }),
      ],
      spegel: [
        { dokumentnummer: 43, netto: 27705, kreditreferens: null, kredit: false, makulerad: false },
        { dokumentnummer: 451, netto: 15960, kreditreferens: 612, kredit: false, makulerad: false },
        { dokumentnummer: 612, netto: -11970, kreditreferens: null, kredit: true, makulerad: false },
        { dokumentnummer: 700, netto: 5000, kreditreferens: 701, kredit: false, makulerad: false },
        { dokumentnummer: 701, netto: -5000, kreditreferens: null, kredit: true, makulerad: false },
      ],
      kundPerNummer: new Map([['1540', KUND]]),
      avtalPerKund: new Map([[KUND.id, [avtal({ annual_value: 27705 })]]]),
      avtalsfakturor: [],
      portalPerNummer: new Map(),
    })
    // Som raderna ser ut efter körningen (synken har satt betald)
    const fakturor = ut
      .filter((f) => f.invoice)
      .map((f, i) => ({
        ...f.invoice!,
        id: `ny-${i}`,
        status: f.invoice!.status === 'cancelled' ? 'cancelled' : 'paid',
        balance_due: 0,
        due_date: null,
      }))
    expect(fakturor).toHaveLength(4) // 43, 451, 612 (delkredit), 700 makulerad; 701 skapas inte
    for (const f of fakturor) expect(fakturaUrsprung(f)).toBe('portalen')
    expect(fakturaLage(fakturor.find((f) => f.fortnox_document_number === '700')!, '2026-12-21')).toBe('makulerad')

    const s = summeraFakturor(fakturor, '2026-12-21')
    expect(s.premie).toBe(27705)
    expect(s.arbete).toBe(15960 - 11970)
    expect(s.merforsaljning).toBe(15960 - 11970)
    expect(s.fakturerat).toBe(27705 + 15960 - 11970)
    expect(s.historik).toBe(0)
    expect(s.antal).toBe(3)

    const r = intakter({ invoices: fakturor, cases: [], billingItems: [], fallbackCustomerId: KUND.id, today: '2026-12-21' })
    expect(r.summor.total).toBe(27705 + 15960 - 11970)
    expect(r.summor.historik).toBe(0)
  })

  it('underlagsrad med samma Fortnox-nummer räknas inte två gånger', () => {
    const f = byggPortalfaktura(faktura({ dokumentnummer: 950 }), ctx())
    const inv = { ...f.invoice!, id: 'x', status: 'paid', balance_due: 0, due_date: null }
    const r = intakter({
      invoices: [inv],
      cases: [],
      billingItems: [
        { id: 'b1', customer_id: KUND.id, billing_period_start: '2026-06-01', article_name: 'Sanering', total_price: 3490, status: 'paid', invoice_number: '950', fortnox_document_number: null },
      ],
      fallbackCustomerId: KUND.id,
      today: '2026-12-21',
    })
    expect(r.summor.total).toBe(3490)
    expect(r.summor.underlag).toBe(0)
  })
})
