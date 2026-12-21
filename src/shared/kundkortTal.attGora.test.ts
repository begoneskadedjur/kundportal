import { describe, expect, it } from 'vitest'
import { attGoraPerAvsnitt, byggAttGora, forsenadeKontroller, type AttGoraAvtal, type AttGoraUnderlag } from './kundkortTal'
import type { ContractWorkItem, WorkItemKind } from './contractWorkItems'

const IDAG = '2026-12-22'
const AVTAL = 'avtal-wbab'

function uppgift(kind: WorkItemKind, p: Partial<ContractWorkItem> = {}): ContractWorkItem {
  return {
    kind,
    root_customer_id: 'hk',
    root_name: 'Exempel Vatten',
    unit_id: null,
    unit_name: null,
    contract_id: AVTAL,
    station_kind: null,
    station_ids: null,
    station_count: 0,
    case_id: null,
    case_number: null,
    invoice_id: null,
    invoice_number: null,
    coverage_ids: null,
    conflict_ids: null,
    period_from: null,
    period_to: null,
    annual_kr: null,
    v2: true,
    instruction: `Instruktion för ${kind}`,
    sort_order: 1,
    sort_at: null,
    ...p,
  }
}

/** 53 enheter i tre delar som WBAB: 18 saknar schema, 2 är inte etablerade */
function wbabAvtal(kompletthet: AttGoraAvtal['kompletthet']): AttGoraAvtal {
  const enheter = Array.from({ length: 53 }, (_, i) => ({
    id: `e${i + 1}`,
    namn: `Enhet ${i + 1}`,
    saknarSchema: i >= 20 && i < 38,
    ejEtablerad: i === 50 || i === 51,
  }))
  return { id: AVTAL, namn: 'Skadedjursavtal WBAB', enheter, egen: null, kompletthet }
}

const KOMPLETTHET: NonNullable<AttGoraAvtal['kompletthet']> = [
  { key: 'schedule', label: '18 enheter saknar schema', hint: 'Skapa schemat ur § 3.', group: 'uppfoljning', vital: true },
  { key: 'billing', label: 'Faktureringsvillkor', hint: 'Frekvens och ankarmånad.', group: 'fakturering', vital: true },
  { key: 'frequency_check', label: 'Kontrollera faktureringsintervall', hint: 'Stäm av.', group: 'fakturering', vital: false },
  { key: 'bricks', label: '4 tilläggsstationer väntar på beslut', hint: 'Bestäm.', group: 'innehall', vital: false },
  { key: 'uncovered', label: 'En period saknar faktura', hint: 'Koppla.', group: 'fakturering', vital: false },
  { key: 'refs', label: 'Kod saknas på 5 enheter', hint: 'Enhetens kod blir Er referens.', group: 'referenser', vital: false },
  { key: 'signature', label: 'Signeringsdatum', hint: 'Ett osignerat avtal är ett utkast.', group: 'avtalet', vital: true },
]

/** 22 rader ur arbetslistan som i dag, med en dubblett och en rad utan avtal */
function wbabArbetslista(): ContractWorkItem[] {
  return [
    uppgift('addon_decide', { unit_id: 'e1', unit_name: 'Burmans', station_count: 3, station_kind: 'outdoor', station_ids: ['s1', 's2', 's3'] }),
    uppgift('addon_decide', { unit_id: 'e2', unit_name: 'Hammarbacken 2', station_count: 1, station_kind: 'outdoor', station_ids: ['s4'] }),
    // Samma rad två gånger (realtid och intervall i samma sekund)
    uppgift('addon_decide', { unit_id: 'e2', unit_name: 'Hammarbacken 2', station_count: 1, station_kind: 'outdoor', station_ids: ['s4'] }),
    uppgift('gap_invoice', { period_from: '2026-11-01', instruction: 'Tilläggen från 2026-11 saknar faktura.' }),
    uppgift('anchor_verify', { instruction: 'Kontrollera avtalsdagen.' }),
    ...Array.from({ length: 12 }, (_, i) => uppgift('addon_no_case', { unit_id: `e${i + 3}`, unit_name: `Enhet ${i + 3}`, station_ids: [`n${i}`], station_count: 1 })),
    uppgift('coverage_conflict', { invoice_id: 'f1' }),
    uppgift('coverage_conflict', { invoice_id: 'f2' }),
    uppgift('coverage_cancelled', { invoice_id: 'f3' }),
    // Rad utan avtal: hör till avtalet som har enheten
    uppgift('coverage_cancelled', { contract_id: null, unit_id: 'e40', unit_name: 'Enhet 40', invoice_id: 'f4' }),
    uppgift('addon_no_case', { unit_id: 'e16', unit_name: 'Enhet 16', station_ids: ['n99'], station_count: 1 }),
  ]
}

function wbab(over: Partial<AttGoraUnderlag> = {}): AttGoraUnderlag {
  return {
    arbetslista: wbabArbetslista(),
    avtal: [wbabAvtal(KOMPLETTHET)],
    helaKunden: true,
    enheter: null,
    forsenade: [
      { id: 'k1', caseId: 'c1', scheduledAt: '2026-11-02T08:00:00Z', tekniker: 'Anna' },
      { id: 'k2', caseId: 'c2', scheduledAt: '2026-12-01T08:00:00Z', tekniker: null },
    ],
    anteckningar: [{ id: 'not1', rubrik: 'Uppföljning 2026-12-01', text: 'Ring driften om nycklarna.' }],
    visaAvtal: false,
    idag: IDAG,
    ...over,
  }
}

describe('byggAttGora', () => {
  it('WBAB: en rad per sak, inga dubbletter', () => {
    const rader = byggAttGora(wbab())
    expect(wbabArbetslista()).toHaveLength(22)
    const nycklar = rader.map((r) => r.nyckel)
    expect(new Set(nycklar).size).toBe(nycklar.length)
    expect(nycklar).toEqual([
      'schema:avtal-wbab',
      'tillagg:avtal-wbab',
      'etablering:avtal-wbab',
      'faktura:avtal-wbab',
      'villkor:avtal-wbab',
      'uppgift:addon_no_case|avtal-wbab',
      'uppgift:coverage_conflict|avtal-wbab',
      'uppgift:coverage_cancelled|avtal-wbab',
      'kontroller:forsenade',
      'komplett:avtal-wbab:refs',
      'komplett:avtal-wbab:signature',
      'anteckning:not1',
    ])
  })

  it('slår ihop samma sak från arbetslistan, trädet och komplettheten', () => {
    const rader = byggAttGora(wbab())
    const per = new Map(rader.map((r) => [r.nyckel, r]))
    // 18 enheter utan schema: trädet och komplettheten blir en rad
    const schema = per.get('schema:avtal-wbab')
    expect(schema?.rubrik).toBe('18 enheter saknar schema')
    expect(schema?.antal).toBe(18)
    expect(schema?.kallor).toEqual(['enheter', 'kompletthet'])
    expect(schema?.avsnitt).toBe('arenden')
    // Tillägg: två enheter, dubbletten räknas en gång, komplettheten ingen egen rad
    const tillagg = per.get('tillagg:avtal-wbab')
    expect(tillagg?.rubrik).toBe('Tillägg att besluta på 2 enheter')
    expect(tillagg?.text).toBe('4 tilläggsstationer väntar på beslut: 3 på Burmans och 1 på Hammarbacken 2.')
    expect(tillagg?.kallor).toEqual(['arbetslista', 'kompletthet'])
    expect(tillagg?.handling).toEqual({ typ: 'besluta', contractId: AVTAL, unitId: null })
    // Faktura att skapa och perioden utan faktura är samma sak
    const faktura = per.get('faktura:avtal-wbab')
    expect(faktura?.rubrik).toBe('Faktura att skapa')
    expect(faktura?.kallor).toEqual(['arbetslista', 'kompletthet'])
    expect(faktura?.handling).toEqual({ typ: 'fakturakontroll' })
    // Avtalsdagen och faktureringsvillkoren
    const villkor = per.get('villkor:avtal-wbab')
    expect(villkor?.rubrik).toBe('Avtalsdag att kontrollera')
    expect(villkor?.avsnitt).toBe('fakturering')
    expect(villkor?.handling).toEqual({ typ: 'grupp', contractId: AVTAL, grupp: 'fakturering', focusAnchor: true })
    // 13 stationer utan ärende blir en rad; raden utan avtal hamnar på avtalet
    expect(per.get('uppgift:addon_no_case|avtal-wbab')?.antal).toBe(13)
    expect(per.get('uppgift:addon_no_case|avtal-wbab')?.rubrik).toBe('13 stationer utan ärende')
    expect(per.get('uppgift:coverage_cancelled|avtal-wbab')?.antal).toBe(2)
    // Koden på enheterna fylls i under Enheter
    expect(per.get('komplett:avtal-wbab:refs')?.avsnitt).toBe('enheter')
    expect(per.get('komplett:avtal-wbab:signature')?.rubrik).toBe('Signeringsdatum saknas')
    expect(per.get('kontroller:forsenade')?.rubrik).toBe('2 kontrollbesök har passerat utan avslut')
  })

  it('antal per avsnitt stämmer med menyns siffror och listans antal', () => {
    const rader = byggAttGora(wbab())
    const per = attGoraPerAvsnitt(rader)
    expect(per.oversikt).toBe(rader.length)
    const summa = Object.entries(per)
      .filter(([id]) => id !== 'oversikt')
      .reduce((s, [, n]) => s + (n ?? 0), 0)
    expect(summa).toBe(rader.length)
    expect(per).toEqual({
      oversikt: 12,
      arenden: 2,
      stationer: 3,
      fakturering: 4,
      enheter: 1,
      avtal: 1,
      anteckningar: 1,
    })
  })

  it('samma underlag ger samma rader (ingen dubblett vid omräkning)', () => {
    const a = byggAttGora(wbab())
    const b = byggAttGora(wbab({ arbetslista: [...wbabArbetslista(), ...wbabArbetslista()] }))
    expect(b.map((r) => r.nyckel)).toEqual(a.map((r) => r.nyckel))
    expect(b.find((r) => r.nyckel === 'tillagg:avtal-wbab')?.text).toBe(a.find((r) => r.nyckel === 'tillagg:avtal-wbab')?.text)
  })

  it('en del vald: bara delens enheter, inga punkter för hela avtalet', () => {
    const rader = byggAttGora(wbab({ helaKunden: false, enheter: new Set(['e1', 'e2', 'e21', 'e22', 'e23']) }))
    expect(rader.map((r) => r.nyckel)).toEqual(['schema:avtal-wbab', 'tillagg:avtal-wbab', 'kontroller:forsenade', 'anteckning:not1'])
    expect(rader[0].rubrik).toBe('3 enheter saknar schema')
    // Kompletheten räknas inte när en del är vald
    expect(rader[0].kallor).toEqual(['enheter'])
  })

  it('en enhet vald: tillägget gäller enheten', () => {
    const rader = byggAttGora(wbab({ helaKunden: false, enheter: new Set(['e1']), forsenade: [], anteckningar: [] }))
    expect(rader).toHaveLength(1)
    expect(rader[0].rubrik).toBe('3 tilläggsstationer att besluta på Burmans')
    expect(rader[0].handling).toEqual({ typ: 'besluta', contractId: AVTAL, unitId: 'e1' })
  })

  it('avtal vald: andra avtals uppgifter tas inte med', () => {
    const annat = uppgift('gap_invoice', { contract_id: 'annat-avtal' })
    const helt = byggAttGora(wbab({ arbetslista: [annat] , avtal: [wbabAvtal(null)], forsenade: [], anteckningar: [] }))
    expect(helt.some((r) => r.nyckel === 'faktura:annat-avtal')).toBe(true)
    const valt = byggAttGora(wbab({ arbetslista: [annat], avtal: [wbabAvtal(null)], helaKunden: false, forsenade: [], anteckningar: [] }))
    expect(valt.some((r) => r.nyckel.startsWith('faktura:'))).toBe(false)
  })

  it('flera avtal: avtalets namn står i raden och nycklarna skiljs åt', () => {
    const a: AttGoraAvtal = { id: 'a1', namn: 'Avtal A', enheter: [{ id: 'u1', namn: 'Huset', saknarSchema: true, ejEtablerad: false }], egen: null, kompletthet: null }
    const b: AttGoraAvtal = { id: 'a2', namn: 'Avtal B', enheter: [{ id: 'u2', namn: 'Lagret', saknarSchema: true, ejEtablerad: false }], egen: null, kompletthet: null }
    const rader = byggAttGora({ ...wbab(), arbetslista: [], avtal: [a, b], visaAvtal: true, forsenade: [], anteckningar: [] })
    expect(rader.map((r) => r.rubrik)).toEqual(['Huset saknar schema, Avtal A', 'Lagret saknar schema, Avtal B'])
    expect(new Set(rader.map((r) => r.nyckel)).size).toBe(2)
  })

  it('liten kund: avtalet utan enheter, tillägg från komplettheten och en anteckning', () => {
    const liten: AttGoraAvtal = {
      id: 'r1',
      namn: 'Skadedjursavtal Betongstation',
      enheter: [],
      egen: { id: 'kund', saknarSchema: false, ejEtablerad: false },
      kompletthet: [{ key: 'bricks', label: '3 tilläggsstationer väntar på beslut', hint: 'Bestäm om stationerna bakas in i premien.', group: 'innehall', vital: false }],
    }
    const rader = byggAttGora({ ...wbab(), arbetslista: [], avtal: [liten], forsenade: [], visaAvtal: false })
    expect(rader.map((r) => r.nyckel)).toEqual(['tillagg:r1', 'anteckning:not1'])
    expect(rader[0].rubrik).toBe('3 tilläggsstationer väntar på beslut')
    expect(attGoraPerAvsnitt(rader)).toEqual({ oversikt: 2, stationer: 1, anteckningar: 1 })
  })

  it('liten kund utan kod: Er referens i avtalets grupp Referenser', () => {
    const liten: AttGoraAvtal = {
      id: 'r1',
      namn: 'Avtal',
      enheter: [],
      egen: { id: 'kund', saknarSchema: false, ejEtablerad: false },
      kompletthet: [{ key: 'refs', label: 'Kod saknas på en enhet', hint: 'Koden blir Er referens.', group: 'referenser', vital: false }],
    }
    const rader = byggAttGora({ ...wbab(), arbetslista: [], avtal: [liten], forsenade: [], anteckningar: [] })
    expect(rader[0].rubrik).toBe('Er referens saknas')
    expect(rader[0].avsnitt).toBe('fakturering')
    expect(rader[0].handling).toEqual({ typ: 'grupp', contractId: 'r1', grupp: 'referenser', focusAnchor: false })
  })

  it('tom lista ger inga siffror', () => {
    expect(attGoraPerAvsnitt([])).toEqual({})
  })

  it('ett försenat besök öppnar ärendet', () => {
    const rader = byggAttGora(wbab({ arbetslista: [], avtal: [], anteckningar: [], forsenade: [{ id: 'k1', caseId: 'c1', scheduledAt: '2026-12-12', tekniker: 'Anna' }] }))
    expect(rader).toHaveLength(1)
    expect(rader[0].rubrik).toBe('Kontrollbesöket 2026-12-12 har passerat utan avslut')
    expect(rader[0].text).toBe('Försenat 10 dagar. Tekniker: Anna. Avsluta eller boka om besöket.')
    expect(rader[0].handling).toEqual({ typ: 'arende', caseId: 'c1' })
  })
})

describe('forsenadeKontroller', () => {
  it('samma predikat som Kräver handling: bokat, passerat, ärendet finns', () => {
    const forr = new Date(Date.now() - 3 * 86_400_000).toISOString()
    const sen = new Date(Date.now() + 3 * 86_400_000).toISOString()
    const rader = forsenadeKontroller(
      [
        { id: 'a', case_id: 'c1', scheduled_at: forr, status: 'scheduled' },
        { id: 'b', case_id: 'borta', scheduled_at: forr, status: 'scheduled' },
        { id: 'c', case_id: 'c2', scheduled_at: forr, status: 'completed' },
        { id: 'd', case_id: 'c3', scheduled_at: sen, status: 'scheduled' },
        { id: 'e', case_id: null, scheduled_at: forr, status: 'scheduled' },
      ],
      new Set(['c1', 'c2', 'c3'])
    )
    expect(rader.map((r) => r.id).sort()).toEqual(['a', 'e'])
  })
})
