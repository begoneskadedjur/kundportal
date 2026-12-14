import { describe, it, expect, vi } from 'vitest'

vi.mock('../lib/supabase', () => ({ supabase: {} }))

import {
  framforhallningGrupp, svenskDatum, svenskMidnatt, periodStart, trendStart, manaderFran,
  nyckeltal, trendPerManad, framforhallning, orsakNyckel, borttagenAvVisning, personPerOrsak,
  orsakPerTyp, ovrigtOchAnteckningar, vardePerArende, arendeUtanAktivFaktura, forlustGrupper,
  type BorttagetArende,
} from './borttagnaArendenStatistik'
import { borttagenAvNamn } from './caseDeleteService'

function a(over: Partial<BorttagetArende>): BorttagetArende {
  return {
    id: Math.random().toString(36).slice(2), typ: 'private', arendenummer: null, titel: 'T', kund: 'K',
    deletedAt: '2026-11-10T10:00:00Z', planeradStart: null, closeReason: 'kund_avbokade', anteckning: null,
    borttagenAv: 'Okänd', varde: null, ...over,
  }
}

describe('svensk tid', () => {
  it('dygnsgräns: 23:30 UTC är nästa dag i Sverige', () => {
    expect(svenskDatum('2026-11-10T23:30:00Z')).toBe('2026-11-11') // vinter +1
    expect(svenskDatum('2026-07-10T22:30:00Z')).toBe('2026-07-11') // sommar +2
    expect(svenskDatum('2026-07-10T21:30:00Z')).toBe('2026-07-10')
  })
  it('midnatt med rätt offset, även kring sommartidsbytena', () => {
    expect(svenskMidnatt('2026-01-15')).toBe('2026-01-15T00:00:00+01:00')
    expect(svenskMidnatt('2026-07-15')).toBe('2026-07-15T00:00:00+02:00')
    expect(svenskMidnatt('2026-03-29')).toBe('2026-03-29T00:00:00+01:00') // byte till sommartid kl 02
    expect(svenskMidnatt('2026-03-30')).toBe('2026-03-30T00:00:00+02:00')
    expect(svenskMidnatt('2026-10-25')).toBe('2026-10-25T00:00:00+02:00') // byte till vintertid kl 03
    expect(svenskMidnatt('2026-10-26')).toBe('2026-10-26T00:00:00+01:00')
  })
  it('period och trend', () => {
    const nu = new Date('2026-12-14T09:00:00Z')
    expect(periodStart('1m', nu)).toBe('2026-11-14')
    expect(periodStart('6m', nu)).toBe('2026-06-14')
    expect(periodStart('ytd', nu)).toBe('2026-01-01')
    expect(periodStart('1m', new Date('2026-03-31T10:00:00Z'))).toBe('2026-02-28')
    expect(trendStart('2026-11-14', nu)).toBe('2026-07-01') // minst sex månader
    expect(trendStart('2025-12-14', nu)).toBe('2025-12-01') // 12M följer perioden
    expect(manaderFran('2026-07-01', nu)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
  })
})

describe('framförhållning', () => {
  it('ingen tid bokad', () => {
    expect(framforhallningGrupp(null, '2026-11-10T10:00:00Z')).toBe('ingen_tid')
  })
  it('borttaget efter (eller vid) planerad tid', () => {
    expect(framforhallningGrupp('2026-11-10T08:00:00Z', '2026-11-10T10:00:00Z')).toBe('efter')
    expect(framforhallningGrupp('2026-11-10T10:00:00Z', '2026-11-10T10:00:00Z')).toBe('efter')
    expect(framforhallningGrupp('2026-11-01T08:00:00Z', '2026-11-10T10:00:00Z')).toBe('efter')
  })
  it('samma dag i svensk tid', () => {
    expect(framforhallningGrupp('2026-11-10T14:00:00Z', '2026-11-10T07:00:00Z')).toBe('samma_dag')
    // Borttaget 00:30 svensk tid (23:30 UTC dagen före), besök 09:00 samma svenska dag
    expect(framforhallningGrupp('2026-11-11T08:00:00Z', '2026-11-10T23:30:00Z')).toBe('samma_dag')
  })
  it('dygnsgränsen räknas i svensk tid, inte UTC', () => {
    // Sommar: borttaget 23:30 svensk tid (21:30 UTC), besök 08:00 nästa dag (06:00 UTC) = 1 dag före
    expect(framforhallningGrupp('2026-07-11T06:00:00Z', '2026-07-10T21:30:00Z')).toBe('d1_2')
    // Sommar: 00:30 svensk tid (22:30 UTC dagen före) = samma dag som besöket 08:00
    expect(framforhallningGrupp('2026-07-11T06:00:00Z', '2026-07-10T22:30:00Z')).toBe('samma_dag')
  })
  it('över sommartidsbytet', () => {
    // Borttaget lör 28 mars 12:00 (vintertid), besök mån 30 mars 08:00 (sommartid) = 2 dygn
    expect(framforhallningGrupp('2026-03-30T06:00:00Z', '2026-03-28T11:00:00Z')).toBe('d1_2')
    // Borttaget lör 24 okt 23:30 (sommartid, 21:30 UTC), besök sön 25 okt 23:30 (vintertid, 22:30 UTC) = 1 dygn
    expect(framforhallningGrupp('2026-10-25T22:30:00Z', '2026-10-24T21:30:00Z')).toBe('d1_2')
  })
  it('gränserna 2/3 och 7/8 dygn', () => {
    const del = '2026-11-01T09:00:00Z'
    expect(framforhallningGrupp('2026-11-03T09:00:00Z', del)).toBe('d1_2')
    expect(framforhallningGrupp('2026-11-04T09:00:00Z', del)).toBe('d3_7')
    expect(framforhallningGrupp('2026-11-08T09:00:00Z', del)).toBe('d3_7')
    expect(framforhallningGrupp('2026-11-09T09:00:00Z', del)).toBe('over_vecka')
  })
  it('summerar antal och värde per grupp', () => {
    const r = framforhallning([
      a({ planeradStart: null, varde: 100 }),
      a({ planeradStart: '2026-11-20T09:00:00Z', varde: 50 }),
      a({ planeradStart: '2026-11-20T09:00:00Z', varde: null }),
    ])
    expect(r.find(x => x.grupp === 'ingen_tid')).toMatchObject({ antal: 1, varde: 100 })
    expect(r.find(x => x.grupp === 'd3_7')).toMatchObject({ antal: 0 })
    expect(r.find(x => x.grupp === 'over_vecka')).toMatchObject({ antal: 2, varde: 50 })
  })
})

describe('orsaker och nyckeltal', () => {
  it('orsaksnyckel', () => {
    expect(orsakNyckel(null)).toBe('ingen')
    expect(orsakNyckel('')).toBe('ingen')
    expect(orsakNyckel('dublett')).toBe('dublett')
    expect(orsakNyckel('Klicktest 2026-12-11')).toBe('okand')
  })
  it('vanligaste orsak exkluderar Övrigt när det går', () => {
    const k = nyckeltal([
      a({ closeReason: 'ovrigt', varde: 1000 }), a({ closeReason: 'ovrigt' }), a({ closeReason: 'ovrigt' }),
      a({ closeReason: 'dublett', varde: 0 }), a({ closeReason: null }),
    ])
    expect(k.antal).toBe(5)
    expect(k.tappatVarde).toBe(1000)
    expect(k.utanPris).toBe(4)
    expect(k.vanligasteOrsak).toMatchObject({ nyckel: 'dublett', antal: 1, inklOvrigt: false })
    expect(k.andelMedOrsak).toBeCloseTo(0.8)
  })
  it('bara Övrigt: tas med och markeras', () => {
    const k = nyckeltal([a({ closeReason: 'ovrigt' }), a({ closeReason: null })])
    expect(k.vanligasteOrsak).toMatchObject({ nyckel: 'ovrigt', inklOvrigt: true })
  })
  it('trend per månad i svensk tid', () => {
    const t = trendPerManad([
      a({ deletedAt: '2026-10-31T23:30:00Z', closeReason: 'dublett' }), // 1 nov svensk tid
      a({ deletedAt: '2026-11-15T10:00:00Z', closeReason: 'dublett' }),
      a({ deletedAt: '2026-10-15T10:00:00Z', closeReason: 'ovrigt' }),
    ], ['2026-10', '2026-11'])
    expect(t[0]).toMatchObject({ manad: '2026-10', totalt: 1, ovrigt: 1 })
    expect(t[1]).toMatchObject({ manad: '2026-11', totalt: 2, dublett: 2 })
  })
  it('korstabeller', () => {
    const lista = [
      a({ typ: 'contract', closeReason: 'dublett', borttagenAv: 'Anna' }),
      a({ typ: 'private', closeReason: 'dublett', borttagenAv: 'Anna' }),
      a({ typ: 'private', closeReason: 'ovrigt', borttagenAv: 'Bo' }),
    ]
    const ot = orsakPerTyp(lista)
    expect(ot.rader.find(r => r.nyckel === 'dublett')?.celler).toEqual({ private: 1, business: 0, contract: 1 })
    const po = personPerOrsak(lista)
    expect(po.rader[0]).toMatchObject({ nyckel: 'Anna', totalt: 2 })
    expect(po.rader[0].celler.dublett).toBe(2)
  })
  it('övrigt och anteckningar', () => {
    const l = ovrigtOchAnteckningar([
      a({ closeReason: 'ovrigt', deletedAt: '2026-11-01T00:00:00Z' }),
      a({ closeReason: 'dublett', anteckning: 'Se annat ärende' , deletedAt: '2026-11-05T00:00:00Z' }),
      a({ closeReason: 'dublett', anteckning: '  ' }),
    ])
    expect(l).toHaveLength(2)
    expect(l[0].anteckning).toBe('Se annat ärende')
  })
  it('borttagen av', () => {
    expect(borttagenAvVisning('Kim', 'Tekniker')).toBe('Kim')
    expect(borttagenAvVisning(null, 'Tekniker')).toBe('Tekniker')
    expect(borttagenAvVisning(null, null)).toBe('Okänd')
    expect(borttagenAvNamn({ display_name: null, full_name: null, email: 'kim.k@example.se' })).toBe('kim.k')
    expect(borttagenAvNamn({ display_name: 'Kim', email: 'x@y' })).toBe('Kim')
  })
})

describe('värde och förlorade affärer', () => {
  it('fakturarader: strukna och avtalets rader räknas inte', () => {
    const v = vardePerArende([
      { case_id: '1', case_type: 'private', total_price: 100, status: 'pending' },
      { case_id: '1', case_type: 'private', total_price: 50, status: 'cancelled' },
      { case_id: '2', case_type: 'contract', total_price: 70, status: 'pending', covered_by_contract: true },
      { case_id: '2', case_type: 'contract', total_price: 30, status: 'billed' },
    ])
    expect(v.get('private:1')).toBe(100)
    expect(v.get('contract:2')).toBe(30)
  })
  it('ärende utan aktiv faktura', () => {
    expect(arendeUtanAktivFaktura('skip', [])).toBe('skip')
    expect(arendeUtanAktivFaktura('pending', ['cancelled', 'cancelled'])).toBe('makulerad')
    expect(arendeUtanAktivFaktura('pending', ['cancelled', 'paid'])).toBeNull()
    expect(arendeUtanAktivFaktura('paid', [])).toBeNull()
  })
  it('grupper', () => {
    const g = forlustGrupper([
      { id: '1', kalla: 'offert', orsak: 'overdue', datum: '', namn: '', varde: 100 },
      { id: '2', kalla: 'offert', orsak: 'overdue', datum: '', namn: '', varde: null },
    ])
    expect(g[0]).toMatchObject({ antal: 2, varde: 100, utanVarde: 1 })
  })
})
