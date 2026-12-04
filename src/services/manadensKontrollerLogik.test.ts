import { describe, expect, it } from 'vitest'
import { arForsenad } from './technicianEquipmentService'
import {
  byggManadsbild, flyttaManad, klassa, manadensLage, manadsDagar, synligaRader, tillKontroll,
  type KontrollRadata, type TeknikerIn,
} from './manadensKontrollerLogik'

// 2026-12-03 12:00 svensk tid (UTC+1)
const NU = new Date('2026-12-03T11:00:00Z')

function radata(del: Partial<KontrollRadata> & { id: string }): KontrollRadata {
  return {
    status: 'scheduled',
    technician_id: 't1',
    scheduled_at: '2026-12-10T08:00:00+01:00',
    scheduled_end: '2026-12-10T09:00:00+01:00',
    completed_at: null,
    total_outdoor_stations: 4,
    total_indoor_stations: 2,
    inspected_outdoor_stations: 0,
    inspected_indoor_stations: 0,
    customer_id: 'k1',
    recurring_schedule_id: 's1',
    kund: { company_name: 'Exempel AB', site_name: null, contact_address: null, is_test_customer: false },
    arende: null,
    frekvens: 'monthly',
    ...del,
  }
}

const TEKNIKER: TeknikerIn[] = [
  { id: 't1', namn: 'Anna Exempel', roll: 'Skadedjurstekniker', aktiv: true },
  { id: 't2', namn: 'Bo Exempel', roll: 'Skadedjurstekniker', aktiv: true },
  { id: 't3', namn: 'Cecilia Exempel', roll: 'Skadedjurstekniker', aktiv: true },
  { id: 't4', namn: 'Koordinator Exempel', roll: 'Koordinator', aktiv: true },
]

describe('arForsenad', () => {
  it('bara bokade vars sluttid eller starttid har passerat', () => {
    const nu = NU.getTime()
    expect(arForsenad('scheduled', '2026-12-03T08:00:00+01:00', '2026-12-03T09:00:00+01:00', nu)).toBe(true)
    expect(arForsenad('scheduled', '2026-12-03T08:00:00+01:00', '2026-12-03T13:00:00+01:00', nu)).toBe(false)
    expect(arForsenad('scheduled', '2026-12-03T08:00:00+01:00', null, nu)).toBe(true)
    expect(arForsenad('in_progress', '2026-11-03T08:00:00+01:00', null, nu)).toBe(false)
    expect(arForsenad('scheduled', null, null, nu)).toBe(false)
  })
})

describe('tillKontroll', () => {
  it('ärendets tekniker och tid gäller när ärendet har en starttid', () => {
    const k = tillKontroll(radata({
      id: 'a',
      arende: { id: 'c1', case_number: 'BE-1', status: 'Bokad', primary_technician_id: 't2', scheduled_start: '2026-12-15T07:00:00Z', scheduled_end: '2026-12-15T08:00:00Z' },
    }))
    expect(k.teknikerId).toBe('t2')
    expect(k.dag).toBe('2026-12-15')
    expect(k.foljerInteArendet).toBe(true)
  })

  it('ärende utan tekniker ger Utan tekniker, och ärende utan tid behåller kontrollens tid', () => {
    const k = tillKontroll(radata({
      id: 'a',
      arende: { id: 'c1', case_number: null, status: 'Bokad', primary_technician_id: null, scheduled_start: null, scheduled_end: null },
    }))
    expect(k.teknikerId).toBeNull()
    expect(k.dag).toBe('2026-12-10')
  })

  it('lika tider med olika skrivsätt räknas som samma', () => {
    const k = tillKontroll(radata({
      id: 'a',
      arende: { id: 'c1', case_number: null, status: 'Bokad', primary_technician_id: 't1', scheduled_start: '2026-12-10T07:00:00Z', scheduled_end: '2026-12-10T08:00:00Z' },
    }))
    expect(k.foljerInteArendet).toBe(false)
  })

  it('utförda kontroller jämförs inte med ärendet', () => {
    const k = tillKontroll(radata({
      id: 'a', status: 'completed', completed_at: '2026-12-01T10:00:00Z',
      arende: { id: 'c1', case_number: null, status: 'Avslutat', primary_technician_id: 't2', scheduled_start: '2026-12-15T07:00:00Z', scheduled_end: null },
    }))
    expect(k.foljerInteArendet).toBe(false)
    expect(k.arendetAvslutat).toBe(false)
  })

  it('kundnamnet får enheten när den inte redan står i namnet', () => {
    expect(tillKontroll(radata({ id: 'a', kund: { company_name: 'Exempel AB', site_name: 'Lager', contact_address: null, is_test_customer: false } })).kund).toBe('Exempel AB, Lager')
    expect(tillKontroll(radata({ id: 'a', kund: { company_name: 'Exempel AB Lager', site_name: 'Lager', contact_address: null, is_test_customer: false } })).kund).toBe('Exempel AB Lager')
  })
})

describe('månaden', () => {
  it('räknar dagar, flyttar månad och avgör läget i svensk tid', () => {
    expect(manadsDagar('2026-02')).toHaveLength(28)
    const dec = manadsDagar('2026-12')
    expect(dec[dec.length - 1]).toBe('2026-12-31')
    expect(flyttaManad('2026-12', 1)).toBe('2027-01')
    expect(flyttaManad('2026-01', -1)).toBe('2025-12')
    expect(manadensLage('2026-12', NU)).toBe('innevarande')
    expect(manadensLage('2026-11', NU)).toBe('avslutad')
    expect(manadensLage('2027-01', NU)).toBe('kommande')
    // 2026-11-30 23:30 UTC är 2026-12-01 00:30 i Sverige
    expect(manadensLage('2026-12', new Date('2026-11-30T23:30:00Z'))).toBe('innevarande')
  })
})

describe('innevarande månad', () => {
  const nu = NU.getTime()
  it('utförd räknas på avslutsdagen oavsett planerad dag', () => {
    const k = tillKontroll(radata({ id: 'a', status: 'completed', scheduled_at: '2026-11-25T08:00:00+01:00', scheduled_end: null, completed_at: '2026-12-02T10:00:00+01:00' }))
    expect(klassa(k, '2026-12', 'innevarande', nu)).toMatchObject({ typ: 'utford', plombDag: '2026-12-02' })
  })

  it('utförd 00:30 den första räknas till den nya månaden', () => {
    const k = tillKontroll(radata({ id: 'a', status: 'completed', completed_at: '2026-11-30T23:30:00Z' }))
    expect(klassa(k, '2026-12', 'innevarande', nu)?.typ).toBe('utford')
    expect(klassa(k, '2026-11', 'avslutad', nu)).toBeNull()
  })

  it('försenad från tidigare månad och från månaden', () => {
    const gammal = tillKontroll(radata({ id: 'a', scheduled_at: '2026-10-07T08:00:00+02:00', scheduled_end: null }))
    const ny = tillKontroll(radata({ id: 'b', scheduled_at: '2026-12-02T08:00:00+01:00', scheduled_end: '2026-12-02T09:00:00+01:00' }))
    expect(klassa(gammal, '2026-12', 'innevarande', nu)).toMatchObject({ typ: 'forsenad', tidigare: true, plombDag: null })
    expect(klassa(ny, '2026-12', 'innevarande', nu)).toMatchObject({ typ: 'forsenad', tidigare: false, plombDag: '2026-12-02' })
  })

  it('påbörjad är aldrig försenad, kvar är bokad senare i månaden', () => {
    const pag = tillKontroll(radata({ id: 'a', status: 'in_progress', scheduled_at: '2026-11-16T08:00:00+01:00', scheduled_end: null }))
    expect(klassa(pag, '2026-12', 'innevarande', nu)).toMatchObject({ typ: 'pagaende', tidigare: true })
    const kvar = tillKontroll(radata({ id: 'b' }))
    expect(klassa(kvar, '2026-12', 'innevarande', nu)).toMatchObject({ typ: 'kvar', plombDag: '2026-12-10' })
    const nasta = tillKontroll(radata({ id: 'c', scheduled_at: '2027-01-10T08:00:00+01:00', scheduled_end: null }))
    expect(klassa(nasta, '2026-12', 'innevarande', nu)).toBeNull()
  })

  it('inställda och testkunder räknas inte', () => {
    expect(klassa(tillKontroll(radata({ id: 'a', status: 'cancelled' })), '2026-12', 'innevarande', nu)).toBeNull()
    expect(klassa(tillKontroll(radata({ id: 'b', kund: { company_name: 'Demo AB', site_name: null, contact_address: null, is_test_customer: true } })), '2026-12', 'innevarande', nu)).toBeNull()
  })
})

describe('avslutad månad', () => {
  const nu = NU.getTime()
  const nov = (del: Partial<KontrollRadata> & { id: string }) => tillKontroll(radata({ scheduled_at: '2026-11-20T08:00:00+01:00', scheduled_end: null, ...del }))
  it('delar upp de planerade i utfallet', () => {
    expect(klassa(nov({ id: 'a', status: 'completed', completed_at: '2026-11-21T10:00:00+01:00' }), '2026-11', 'avslutad', nu)).toMatchObject({ typ: 'utford', plombDag: '2026-11-21' })
    expect(klassa(nov({ id: 'b', status: 'completed', completed_at: '2026-12-02T10:00:00+01:00' }), '2026-11', 'avslutad', nu)).toMatchObject({ typ: 'utfordSenare', plombDag: '2026-11-20' })
    expect(klassa(nov({ id: 'c', status: 'in_progress' }), '2026-11', 'avslutad', nu)?.typ).toBe('pagaende')
    expect(klassa(nov({ id: 'd' }), '2026-11', 'avslutad', nu)).toMatchObject({ typ: 'inteUtford', plombDag: '2026-11-20' })
  })

  it('utförda från tidigare månader', () => {
    const k = tillKontroll(radata({ id: 'a', status: 'completed', scheduled_at: '2026-10-20T08:00:00+02:00', scheduled_end: null, completed_at: '2026-11-03T10:00:00+01:00' }))
    expect(klassa(k, '2026-11', 'avslutad', nu)).toMatchObject({ typ: 'utfordTidigare', plombDag: null })
  })
})

describe('byggManadsbild', () => {
  it('per tekniker, läge, Utan tekniker, utan kontroller och Att reda ut', () => {
    const rader = [
      tillKontroll(radata({ id: 'a', scheduled_at: '2026-10-07T08:00:00+02:00', scheduled_end: null })),
      tillKontroll(radata({ id: 'b' })),
      tillKontroll(radata({ id: 'b' })),
      tillKontroll(radata({ id: 'c', technician_id: 't2' })),
      tillKontroll(radata({
        id: 'd',
        arende: { id: 'c4', case_number: null, status: 'Avslutat', primary_technician_id: null, scheduled_start: '2026-12-12T07:00:00Z', scheduled_end: null },
      })),
    ]
    const bild = byggManadsbild(rader, TEKNIKER, '2026-12', NU)
    expect(bild.tekniker.map(t => t.namn)).toEqual(['Anna Exempel', 'Bo Exempel'])
    const anna = bild.tekniker[0]
    expect(anna.summa.antal.forsenad).toBe(1)
    expect(anna.summa.antal.kvar).toBe(1)
    expect(anna.summa.stationer.kvar).toBe(6)
    expect(anna.lage.text).toBe('Ligger efter')
    expect(bild.tekniker[1].lage.text).toBe('I fas')
    expect(bild.utanTekniker?.poster).toHaveLength(1)
    expect(bild.utanKontroller).toEqual(['Cecilia Exempel'])
    expect(bild.attRedaUt.arendetAvslutat.map(p => p.k.id)).toEqual(['d'])
    expect(bild.attRedaUt.utanTekniker.map(p => p.k.id)).toEqual(['d'])
    expect(bild.attRedaUt.foljerInte.map(p => p.k.id)).toEqual(['d'])
    expect(bild.attRedaUt.utanArende.map(p => p.k.id).sort()).toEqual(['a', 'b', 'c'])
    expect(bild.summa.planerade).toBe(3)
    expect(bild.summa.forsenadeTidigare).toBe(1)

    const synliga = synligaRader(bild, '', 'fors', 'kontroller')
    expect(synliga[0].rad.namn).toBe('Utan tekniker')
    expect(synliga[1].rad.namn).toBe('Anna Exempel')

    const kundSok = synligaRader(bild, 'exempel ab', 'namn', 'kontroller')
    expect(kundSok.every(s => s.kundTraff)).toBe(true)
  })

  it('avslutad månad ger lägena Inte utfört, Påbörjade kvar och Allt utfört', () => {
    const rader = [
      tillKontroll(radata({ id: 'a', scheduled_at: '2026-11-20T08:00:00+01:00', scheduled_end: null })),
      tillKontroll(radata({ id: 'b', technician_id: 't2', status: 'in_progress', scheduled_at: '2026-11-20T08:00:00+01:00', scheduled_end: null })),
      tillKontroll(radata({ id: 'c', technician_id: 't3', status: 'completed', scheduled_at: '2026-11-20T08:00:00+01:00', scheduled_end: null, completed_at: '2026-11-20T10:00:00+01:00' })),
    ]
    const bild = byggManadsbild(rader, TEKNIKER, '2026-11', NU)
    expect(bild.tekniker.map(t => t.lage.text)).toEqual(['Inte utfört', 'Påbörjade kvar', 'Allt utfört'])
  })

  it('kommande månad: bokade, inga försenade', () => {
    const rader = [
      tillKontroll(radata({ id: 'a', scheduled_at: '2026-10-07T08:00:00+02:00', scheduled_end: null })),
      tillKontroll(radata({ id: 'b', scheduled_at: '2027-01-12T08:00:00+01:00', scheduled_end: null })),
    ]
    const bild = byggManadsbild(rader, TEKNIKER, '2027-01', NU)
    expect(bild.tekniker[0].summa.antal.kvar).toBe(1)
    expect(bild.tekniker[0].summa.antal.forsenad).toBe(0)
    expect(bild.tekniker[0].lage.text).toBe('I fas')
  })
})
