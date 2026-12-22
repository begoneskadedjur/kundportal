import { describe, expect, it } from 'vitest'
import { annanSummaIAvtalet, arNyttAvtal, felIUppgifter, forslag, normaltForstaDatum, planeraFakturor, sistaUppsagningsdag, slutdatumFor, vantarPaGodkannande, type AvtalsKalla } from './nyaAvtal'

const IDAG = '2026-12-22'
const kumminen: AvtalsKalla = {
  type: 'contract', status: 'signed', template_id: '8462854', oneflow_contract_id: '16035534', signed_at: '2026-11-20', created_at: '2026-11-20T12:21:03Z',
  contract_start_date: '2027-01-01', contract_end_date: '2030-01-01', contract_length: '3 år', total_value: 79856,
}
const u = (over = {}) => ({ ...forslag(kumminen, 79856, 'BRF Exempel'), ...over })
const plan = (over = {}, idag = IDAG) => planeraFakturor(u(over), { idag, betalningsvillkor: 30 })

describe('vilka avtal som listas', () => {
  it('signerat i Oneflow utan fakturor väntar på godkännande', () => {
    expect(arNyttAvtal(kumminen)).toBe(true)
    expect(vantarPaGodkannande({ harFakturor: false, beslut: null, pausad: false })).toBe(true)
    expect(vantarPaGodkannande({ harFakturor: false, beslut: 'utkast', pausad: false })).toBe(true)
    expect(vantarPaGodkannande({ harFakturor: false, beslut: 'oppnad', pausad: false })).toBe(true)
  })
  it('gamla, uppsagda, importerade och osignerade avtal listas inte', () => {
    expect(arNyttAvtal({ ...kumminen, signed_at: '2024-09-10', created_at: '2026-11-02' })).toBe(false)
    expect(arNyttAvtal({ ...kumminen, terminated_at: '2026-12-01' })).toBe(false)
    expect(arNyttAvtal({ ...kumminen, template_id: 'imported' })).toBe(false)
    expect(arNyttAvtal({ ...kumminen, status: 'pending' })).toBe(false)
  })
  it('avtal upplagt för hand efter lanseringen listas även med gammalt signeringsdatum', () => {
    expect(arNyttAvtal({ ...kumminen, signed_at: '2026-06-01', created_at: '2027-01-10' })).toBe(true)
  })
  it('fakturor, godkänt, ej fakturera och pausat är klara', () => {
    expect(vantarPaGodkannande({ harFakturor: true, beslut: null, pausad: false })).toBe(false)
    expect(vantarPaGodkannande({ harFakturor: false, beslut: 'godkant', pausad: false })).toBe(false)
    expect(vantarPaGodkannande({ harFakturor: false, beslut: 'ej', pausad: false })).toBe(false)
    expect(vantarPaGodkannande({ harFakturor: false, beslut: null, pausad: true })).toBe(false)
  })
})

describe('förslaget', () => {
  it('läser avtalet och fyller i standard för resten', () => {
    expect(u()).toMatchObject({ start: '2027-01-01', bindning: 36, uppsagningManader: 2, pris: 79856, intervall: 'annual', prisjustering: 'aki' })
    expect(sistaUppsagningsdag(u())).toBe('2029-11-01')
  })
  it('ett slutdatum som inte är jämna månader behålls', () => {
    const f = forslag({ ...kumminen, contract_start_date: '2026-06-30', contract_end_date: '2028-06-29' }, 100, 'X')
    expect(f.bindning).toBe('datum')
    expect(slutdatumFor(f)).toBe('2028-06-29')
  })
  it('utan slutdatum: avtalslängden, annars tills vidare', () => {
    expect(forslag({ ...kumminen, contract_end_date: null }, 1, 'X').bindning).toBe(36)
    expect(forslag({ ...kumminen, contract_end_date: null, contract_length: null }, 1, 'X').bindning).toBe('tillsvidare')
  })
})

describe('avropsavtal', () => {
  const lomma = { ...kumminen, contract_type: 'Avropsavtal', label: 'Avropsavtal', total_value: null, price_list_id: 'p1' }
  it('typen förvald ur avtalet, utom när det finns en årspremie', () => {
    expect(forslag(lomma, null, 'X')).toMatchObject({ form: 'avrop', prislista: 'p1', arendefaktura: 'per_case' })
    expect(forslag(lomma, 5000, 'X').form).toBe('premie')
    expect(u().form).toBe('premie')
  })
  it('behöver prislista men inget pris, och ger inga avtalsfakturor', () => {
    const f = forslag(lomma, null, 'X')
    expect(felIUppgifter(f, IDAG)).toBeNull()
    expect(felIUppgifter({ ...f, prislista: null }, IDAG)).toContain('prislistan')
    expect(planeraFakturor({ ...f, pris: 5000 }, { idag: IDAG, betalningsvillkor: 30 })).toEqual([])
  })
})

describe('två summor i avtalets tabell', () => {
  const grupp = (l1: string, l2: string, rader: Array<[number, number]>, p2 = true) => [{
    configuration: { columns: [{ key: 'price_1', label: l1, enabled: true }, { key: 'price_2', label: l2, enabled: p2 }] },
    products: rader.map(([a, b]) => ({ price_1: { amount: { amount: String(a) } }, price_2: { amount: { amount: String(b) } }, quantity: { amount: 1 } })),
  }]
  it('per enhet och totalt (SI STO)', () => {
    const g = grupp('Per enhet', 'Pris totalt', [[1995, 7980], [1195, 4780]])
    expect(annanSummaIAvtalet(g, 3190)).toEqual({ belopp: 12760, text: '"Pris totalt"' })
    expect(annanSummaIAvtalet(g, 12760)).toBeNull()
  })
  it('service och material läggs ihop', () => {
    expect(annanSummaIAvtalet(grupp('Service', 'Material', [[5000, 1200]]), 5000)?.belopp).toBe(6200)
  })
  it('en synlig kolumn eller tom kolumn ger inget val', () => {
    expect(annanSummaIAvtalet(grupp('Pris', 'Pris totalt', [[79856, 0]], false), 79856)).toBeNull()
    expect(annanSummaIAvtalet(grupp('Pris', 'Pris totalt', [[15900, 0]]), 15900)).toBeNull()
    expect(annanSummaIAvtalet(null, 100)).toBeNull()
  })
})

describe('fakturorna', () => {
  it('Kumminen: tre fakturor, den första i dag', () => {
    const p = plan()
    expect(p.map((f) => [f.periodStart, f.periodSlut, f.belopp, f.fakturadatum])).toEqual([
      ['2027-01-01', '2027-12-31', 79856, '2026-12-22'],
      ['2028-01-01', '2028-12-31', 79856, '2027-11-22'],
      ['2029-01-01', '2029-12-31', 79856, '2028-11-22'],
    ])
    expect(p[0].forfallodag).toBe('2027-01-21')
  })
  it('valt datum gäller bara första fakturan', () => {
    const p = plan({ forsta: '2027-01-04' })
    expect(p[0].fakturadatum).toBe('2027-01-04')
    expect(p[0].forfallodag).toBe('2027-02-03')
    expect(p[1].fakturadatum).toBe('2027-11-22')
  })
  it('kvartalsvis: tolv fakturor à en fjärdedel', () => {
    const p = plan({ intervall: 'quarterly' })
    expect(p).toHaveLength(12)
    expect(p.every((f) => f.belopp === 19964)).toBe(true)
  })
  it('godkänt efter startmånaden: första året kommer med och går att välja bort', () => {
    const p = plan({}, '2027-02-10')
    expect(p[0]).toMatchObject({ passerad: true, med: true, fakturadatum: '2027-02-10' })
    expect(p).toHaveLength(3)
    const utan = plan({ hoppaOver: ['2027-01-01'], forsta: '2027-12-01' }, '2027-02-10')
    expect(utan[0].med).toBe(false)
    expect(utan[1]).toMatchObject({ med: true, fakturadatum: '2027-12-01' })
  })
  it('avtalsdag mitt i månaden ger perioder från dagen', () => {
    expect(plan({ start: '2027-03-15', bindning: 12 })[0]).toMatchObject({ periodStart: '2027-03-15', periodSlut: '2028-03-14' })
  })
  it('inget räknas när uppgifter saknas', () => {
    expect(plan({ pris: null })).toEqual([])
    expect(felIUppgifter(u({ pris: 0 }), IDAG)).toMatch(/årspremien/)
    expect(felIUppgifter(u({ forsta: '2026-12-01' }), IDAG)).toMatch(/passerat/)
  })
  it('normalt datum', () => {
    expect(normaltForstaDatum('2027-05-01', 'annual')).toBe('2027-03-22')
    expect(normaltForstaDatum('2027-05-01', 'monthly')).toBe('2027-05-01')
  })
})
