import { describe, expect, it } from 'vitest'
import { moneyPerStation, summarizeAddons, type AddonStation } from './tillagg'

const st = (id: string, over: Partial<AddonStation> = {}): AddonStation => ({
  id,
  kind: 'outdoor',
  unitId: 'u1',
  contractId: 'c1',
  typeId: 'mek',
  billingModel: 'per_year',
  mode: 'separate',
  priceAnnual: 2348,
  cost: 3550,
  ...over,
})

describe('summarizeAddons', () => {
  const base = {
    groupOf: (s: AddonStation) => ({ key: s.unitId === 'u1' ? 'p6' : 'p9', label: s.unitId === 'u1' ? 'Pos. 6' : 'Pos. 9', order: s.unitId === 'u1' ? 6 : 9 }),
    unitName: (id: string) => (id === 'u1' ? 'Återvinningscentralen' : 'Reningsverket'),
    typeName: (id: string | null) => (id === 'mek' ? 'Mekanisk fälla' : 'Ljusfälla'),
  }

  it('grupperar per del, enhet och typ och räknar flödet', () => {
    const out = summarizeAddons({
      ...base,
      stations: [
        st('a'),
        st('b'),
        st('c', { typeId: 'ljus', priceAnnual: 1686, cost: 2419, mode: null }),
        st('d', { unitId: 'u2', mode: 'included' }),
        st('e', { unitId: 'u2', billingModel: 'per_round' }),
      ],
      coverage: new Map([['a', ['gap_invoice']], ['b', ['fortnox_manual']]]),
      money: moneyPerStation([{ station_ids: ['a', 'b'], total_price: 4696, status: 'sent' }]),
    })
    expect(out.flow).toEqual({ placed: 4, toDecide: 1, separate: 2, gapDone: 1, gapWaiting: 0, included: 1, perRound: 1 })
    expect(out.groups).toHaveLength(1)
    expect(out.groups[0].rows.map((r) => [r.typeName, r.count, r.revenue, r.billed, r.toDecide])).toEqual([
      ['Ljusfälla', 1, 1686, 0, 1],
      ['Mekanisk fälla', 2, 4696, 4696, 0],
    ])
    expect(out.revenue).toBe(4696 + 1686)
    expect(out.cost).toBe(3550 * 2 + 2419)
    expect(out.paybackYears).toBeCloseTo((3550 * 2 + 2419) / (4696 + 1686))
  })

  it('beslutad utan täckning väntar på glappfaktura', () => {
    const out = summarizeAddons({ ...base, stations: [st('a')], coverage: new Map(), money: new Map() })
    expect(out.flow.gapWaiting).toBe(1)
  })
})

describe('moneyPerStation', () => {
  it('delar radens belopp och skiljer fakturerat från väntande', () => {
    const m = moneyPerStation([
      { station_ids: ['a', 'b'], total_price: 100, status: 'paid' },
      { station_ids: ['a'], total_price: 30, status: 'pending_approval' },
      { station_ids: ['a'], total_price: 999, status: 'cancelled' },
    ])
    expect(m.get('a')).toEqual({ billed: 50, pending: 30 })
    expect(m.get('b')).toEqual({ billed: 50, pending: 0 })
  })
})
