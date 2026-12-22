import { describe, expect, it } from 'vitest'
import { grupperaArenden, manadensAntal, manadsRubrik, svensktDatum, type GrupperbarRad } from './arendegrupper'

type Rad = GrupperbarRad & { id: string }
const rad = (id: string, p: Partial<GrupperbarRad>): Rad => ({ id, done: true, late: false, date: '2026-12-01', cat: 'kontroll', ...p })
const ids = (r: Rad[]) => r.map((x) => x.id)

describe('grupperaArenden', () => {
  it('delar i öppna, kontroller mot avtalet och avslutade', () => {
    const g = grupperaArenden([
      rad('k1', { date: '2026-12-08T09:00:00+01:00' }),
      rad('e1', { cat: 'extra', date: '2026-12-03' }),
      rad('t1', { cat: 'etabl', date: '2026-10-01' }),
      rad('b1', { done: false, date: '2027-02-02' }),
      rad('f1', { done: false, late: true, date: '2026-11-01' }),
    ])
    expect(ids(g.forsenade)).toEqual(['f1'])
    expect(ids(g.bokade)).toEqual(['b1'])
    expect(g.kontroller.map((m) => m.nyckel)).toEqual(['2026-12'])
    expect(g.avslutade.map((m) => m.nyckel)).toEqual(['2026-12', '2026-10'])
    expect(g.antal).toEqual({ oppna: 2, kontroller: 1, avslutade: 2 })
  })

  it('försenade äldst först, bokade närmast först', () => {
    const g = grupperaArenden([
      rad('f2', { done: false, late: true, date: '2026-12-01' }),
      rad('f1', { done: false, late: true, date: '2026-10-01' }),
      rad('b2', { done: false, date: '2027-03-01' }),
      rad('b1', { done: false, date: '2027-01-10' }),
      rad('b0', { done: false, date: null }),
    ])
    expect(ids(g.forsenade)).toEqual(['f1', 'f2'])
    expect(ids(g.bokade)).toEqual(['b1', 'b2', 'b0'])
  })

  it('månaderna senaste först, raderna senaste först inom månaden', () => {
    const g = grupperaArenden([
      rad('a', { date: '2026-11-02' }),
      rad('b', { date: '2026-12-20' }),
      rad('c', { date: '2026-12-05' }),
      rad('d', { date: '2025-12-31' }),
    ])
    expect(g.kontroller.map((m) => m.nyckel)).toEqual(['2026-12', '2026-11', '2025-12'])
    expect(ids(g.kontroller[0].rader)).toEqual(['b', 'c'])
    expect(g.kontroller[0].rubrik).toBe('december 2026')
  })

  it('månaden räknas i svensk tid', () => {
    // 2026-11-30 23:30 UTC är 2026-12-01 00:30 i Sverige
    const g = grupperaArenden([rad('a', { date: '2026-11-30T23:30:00Z' })])
    expect(g.kontroller[0].nyckel).toBe('2026-12')
  })

  it('rader utan datum hamnar sist under Utan datum', () => {
    const g = grupperaArenden([rad('a', { cat: 'extra', date: null }), rad('b', { cat: 'extra', date: '2026-01-02' })])
    expect(g.avslutade.map((m) => m.rubrik)).toEqual(['januari 2026', 'Utan datum'])
  })

  it('räknar kategorierna per månad', () => {
    const g = grupperaArenden([rad('a', { cat: 'extra' }), rad('b', { cat: 'extra' }), rad('c', { cat: 'etabl' })])
    expect(g.avslutade[0]).toMatchObject({ kontroller: 0, extra: 2, etableringar: 1 })
    expect(manadensAntal(g.avslutade[0])).toBe('2 extraärenden och 1 etablering')
  })

  it('tom lista ger tomma grupper', () => {
    const g = grupperaArenden([])
    expect(g).toEqual({ forsenade: [], bokade: [], kontroller: [], avslutade: [], antal: { oppna: 0, kontroller: 0, avslutade: 0 } })
  })
})

describe('hjälparna', () => {
  it('svensktDatum', () => {
    expect(svensktDatum('2026-12-01')).toBe('2026-12-01')
    expect(svensktDatum('2026-06-30T22:15:00Z')).toBe('2026-07-01')
    expect(svensktDatum(null)).toBeNull()
    expect(svensktDatum('inte ett datum')).toBeNull()
  })
  it('manadsRubrik och manadensAntal', () => {
    expect(manadsRubrik('2027-01')).toBe('januari 2027')
    expect(manadensAntal({ kontroller: 1, extra: 0, etableringar: 0 })).toBe('1 kontroll')
    expect(manadensAntal({ kontroller: 3, extra: 1, etableringar: 2 })).toBe('3 kontroller, 1 extraärende och 2 etableringar')
  })
})
