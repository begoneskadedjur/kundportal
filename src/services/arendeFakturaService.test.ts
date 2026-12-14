import { describe, expect, it } from 'vitest'
import {
  aggregeraFakturor, arendeNyckel, beraknaBetalstatus, BETALSTATUS_INFO, fakturaArendeNyckel, fakturaTooltip,
  formatKronor, formatSenastAndrad, jamforVarden, senastAndrad, svenskDagnyckel, tolkaTid,
  type ArendeFakturaRad, type Betalstatus,
} from './arendeFakturaService'

const f = (over: Partial<ArendeFakturaRad>): ArendeFakturaRad => ({
  case_id: 'a', case_type: 'private', status: 'sent', subtotal: 1000, total_amount: 1250, due_date: '2026-12-31', ...over,
})
const IDAG = '2026-12-14'
const status = (typ: 'private' | 'business' | 'contract', fakturor: ArendeFakturaRad[], billing_status?: string) =>
  beraknaBetalstatus({ typ, billing_status }, aggregeraFakturor(fakturor).get(arendeNyckel(typ, 'a')), IDAG)

describe('fakturans ärende', () => {
  it('case_type styr tabellen, utan case_type är det cases', () => {
    expect(fakturaArendeNyckel({ case_id: 'x', case_type: 'private' })).toBe('private:x')
    expect(fakturaArendeNyckel({ case_id: 'x', case_type: 'business' })).toBe('business:x')
    expect(fakturaArendeNyckel({ case_id: 'x', case_type: null })).toBe('contract:x')
    expect(fakturaArendeNyckel({ case_id: null, case_type: null })).toBeNull()
  })

  it('summerar per ärende och hoppar över makulerade', () => {
    const m = aggregeraFakturor([
      f({ subtotal: 1000, total_amount: 1250 }),
      f({ subtotal: '500.50', total_amount: '625.63', status: 'paid' }),
      f({ subtotal: 9999, status: 'cancelled' }),
      f({ case_type: 'business', subtotal: 200 }),
    ])
    expect(m.get('private:a')).toMatchObject({ subtotal: 1500.5, antal: 2, statusar: ['sent', 'paid'] })
    expect(m.get('private:a')!.total).toBeCloseTo(1875.63)
    expect(m.get('business:a')!.subtotal).toBe(200)
  })
})

describe('betalstatus', () => {
  it('faktureras ej vinner över allt', () => {
    expect(status('private', [f({ status: 'overdue' })], 'skip')).toBe('faktureras_ej')
  })
  it('utan fakturor: avtalsärende ingår i avtal, annars ej fakturerad', () => {
    expect(status('contract', [])).toBe('ingar_i_avtal')
    expect(status('private', [])).toBe('ej_fakturerad')
    expect(status('private', [f({ status: 'cancelled' })])).toBe('ej_fakturerad')
  })
  it('bara utkast/väntande/klara räknas som ej fakturerad, även för avtalsärenden', () => {
    expect(status('private', [f({ status: 'draft' }), f({ status: 'ready' })])).toBe('ej_fakturerad')
    expect(status('contract', [f({ case_type: null, status: 'pending_approval' })])).toBe('ej_fakturerad')
  })
  it('alla betalda', () => {
    expect(status('business', [f({ case_type: 'business', status: 'paid' })])).toBe('betald')
  })
  it('förfallen: overdue eller sent/booked med förfallodag före i dag', () => {
    expect(status('private', [f({ status: 'overdue', due_date: '2027-01-01' })])).toBe('forfallen')
    expect(status('private', [f({ status: 'sent', due_date: '2026-12-13' })])).toBe('forfallen')
    expect(status('private', [f({ status: 'booked', due_date: '2026-12-13' })])).toBe('forfallen')
    expect(status('private', [f({ status: 'paid' }), f({ status: 'sent', due_date: '2026-12-01' })])).toBe('forfallen')
  })
  it('förfallodagen i dag är inte förfallen', () => {
    expect(status('private', [f({ status: 'sent', due_date: IDAG })])).toBe('fakturerad')
  })
  it('delvis betald och fakturerad', () => {
    expect(status('private', [f({ status: 'paid' }), f({ status: 'sent' })])).toBe('delvis_betald')
    expect(status('private', [f({ status: 'paid' }), f({ status: 'draft' })])).toBe('delvis_betald')
    expect(status('private', [f({ status: 'sent', due_date: null })])).toBe('fakturerad')
    expect(status('contract', [f({ case_type: null, status: 'sent' })])).toBe('fakturerad')
  })
  it('sorteringsordningen är åtgärd först', () => {
    const ordning = (Object.keys(BETALSTATUS_INFO) as Betalstatus[])
      .sort((a, b) => BETALSTATUS_INFO[a].ordning - BETALSTATUS_INFO[b].ordning)
      .map(k => BETALSTATUS_INFO[k].text)
    expect(ordning).toEqual(['Förfallen', 'Delvis betald', 'Fakturerad', 'Ej fakturerad', 'Betald', 'Faktureras ej', 'Ingår i avtal'])
  })
})

describe('format', () => {
  it('kronor med tusentalsavgränsare', () => {
    expect(formatKronor(12345.4).replace(/\s/g, ' ')).toBe('12 345 kr')
    expect(formatKronor(0).replace(/\s/g, ' ')).toBe('0 kr')
  })
  it('tooltip med inkl. moms och antal', () => {
    const s = aggregeraFakturor([f({ total_amount: 1250 }), f({ status: 'draft', total_amount: 500 })]).get('private:a')!
    expect(fakturaTooltip(s).replace(/\s/g, ' ')).toBe('1 750 kr inkl. moms, 2 fakturor, varav 1 ej skickade')
  })
})

describe('senast ändrad', () => {
  it('tid utan offset läses som UTC', () => {
    expect(tolkaTid('2026-12-14 10:00:00')).toBe(Date.parse('2026-12-14T10:00:00Z'))
    expect(tolkaTid('2026-12-14T10:00:00+01:00')).toBe(Date.parse('2026-12-14T09:00:00Z'))
    expect(tolkaTid(null)).toBeNull()
  })
  it('tar det senaste av fälten', () => {
    expect(senastAndrad({
      updated_at: '2026-01-01T00:00:00+00:00',
      billing_updated_at: '2026-12-10 08:00:00',
      completed_date: '2026-12-01T00:00:00+00:00',
      deleted_at: null,
    })).toBe(Date.parse('2026-12-10T08:00:00Z'))
    expect(senastAndrad({})).toBeNull()
  })
  it('relativ text i svensk tid', () => {
    const nu = Date.parse('2026-12-14T13:00:00Z') // 14:00 i Stockholm
    expect(formatSenastAndrad(nu - 10_000, nu)).toBe('Nyss')
    expect(formatSenastAndrad(nu - 12 * 60_000, nu)).toBe('12 min sedan')
    expect(formatSenastAndrad(Date.parse('2026-12-14T07:05:00Z'), nu)).toBe('i dag 08:05')
    expect(formatSenastAndrad(Date.parse('2026-12-13T22:30:00Z'), nu)).toBe('i går 23:30')
    expect(formatSenastAndrad(Date.parse('2026-12-03T13:32:00Z'), nu)).toBe('3 dec 14:32')
    expect(formatSenastAndrad(Date.parse('2025-06-01T10:00:00Z'), nu)).toBe('2025-06-01 12:00')
    expect(formatSenastAndrad(null, nu)).toBe('–')
  })
  it('svensk dagnyckel byter dygn vid svensk midnatt', () => {
    expect(svenskDagnyckel(Date.parse('2026-12-13T23:30:00Z'))).toBe('2026-12-14')
  })
})

describe('jämförelse', () => {
  it('tomma värden sist i båda riktningarna', () => {
    const v = [3, null, 1, '—' as const, 2]
    expect([...v].sort((a, b) => jamforVarden(a, b, 'asc'))).toEqual([1, 2, 3, null, '—'])
    expect([...v].sort((a, b) => jamforVarden(a, b, 'desc')).slice(0, 3)).toEqual([3, 2, 1])
  })
  it('text på svenska', () => {
    expect(['Örebro', 'Ale', 'Åre'].sort((a, b) => jamforVarden(a, b, 'asc'))).toEqual(['Ale', 'Åre', 'Örebro'])
  })
})
