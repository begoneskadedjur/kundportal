import { describe, expect, it } from 'vitest'
import {
  addonControlDates,
  addonControlWindow,
  addonsControlledOn,
  caseFate,
  countsAsControl,
  decommissionComplete,
  findDecommissionSlot,
  firstWorkdayAfter,
  groupAddonsByPaidThrough,
  isDecommission,
  siteTerminability,
  stationInDecommission,
  SITE_IN_FIXED_PREMIUM,
  stationCountHeading,
} from './avetablering'

// Väggtid som UTC-ögonblick räcker för testerna: krocken jämförs i samma skala
const toInstant = (d: string, hhmm: string) => Date.parse(`${d}T${hhmm}:00Z`)
const at = (d: string, hhmm: string) => toInstant(d, hhmm)

describe('firstWorkdayAfter', () => {
  it('nästa dag när den är vardag', () => {
    expect(firstWorkdayAfter('2027-06-07')).toBe('2027-06-08')
  })
  it('hoppar över helg', () => {
    expect(firstWorkdayAfter('2027-06-04')).toBe('2027-06-07') // fredag → måndag
  })
  it('hoppar över helgdagar (jul och nyår)', () => {
    expect(firstWorkdayAfter('2028-12-23')).toBe('2028-12-27')
    expect(firstWorkdayAfter('2028-12-30')).toBe('2029-01-02')
  })
  it('hoppar över nationaldagen', () => {
    expect(firstWorkdayAfter('2027-06-05')).toBe('2027-06-07')
    expect(firstWorkdayAfter('2028-06-05')).toBe('2028-06-07') // 6 juni tisdag 2028 är röd dag
  })
})

describe('findDecommissionSlot', () => {
  it('första vardagen på schemats klockslag när teknikern är ledig', () => {
    const s = findDecommissionSlot({ afterDate: '2027-06-04', durationMinutes: 60, preferredTime: '09:00', bookings: [], toInstant })
    expect(s.date).toBe('2027-06-07')
    expect(s.start).toBe(at('2027-06-07', '09:00'))
    expect(s.conflictFree).toBe(true)
  })
  it('flyttar till nästa lediga halvtimme vid krock', () => {
    const s = findDecommissionSlot({
      afterDate: '2027-06-04', durationMinutes: 60, preferredTime: '09:00', toInstant,
      bookings: [{ start: at('2027-06-07', '08:30'), end: at('2027-06-07', '10:15') }],
    })
    expect(s.date).toBe('2027-06-07')
    expect(s.start).toBe(at('2027-06-07', '10:30'))
  })
  it('går till nästa dag när hela dagen är full', () => {
    const s = findDecommissionSlot({
      afterDate: '2027-06-04', durationMinutes: 60, preferredTime: '08:00', toInstant,
      bookings: [{ start: at('2027-06-07', '07:00'), end: at('2027-06-07', '18:00') }],
    })
    expect(s.date).toBe('2027-06-08')
  })
  it('hoppar över frånvaro och dagar teknikern inte arbetar', () => {
    const ws = {
      monday: { start: '08:00', end: '16:00', active: false },
      tuesday: { start: '08:00', end: '16:00', active: true },
      wednesday: { start: '08:00', end: '16:00', active: true },
    }
    const s = findDecommissionSlot({
      afterDate: '2027-06-04', durationMinutes: 60, toInstant, workSchedule: ws, bookings: [],
      absences: [{ from: '2027-06-08', to: '2027-06-08' }],
    })
    expect(s.date).toBe('2027-06-09')
  })
  it('väljer första vardagen och flaggar krock när inget är ledigt', () => {
    const s = findDecommissionSlot({
      afterDate: '2027-06-04', durationMinutes: 60, preferredTime: '09:00', toInstant, maxDays: 3,
      bookings: [{ start: at('2027-06-05', '00:00'), end: at('2027-06-09', '00:00') }],
    })
    expect(s.date).toBe('2027-06-07')
    expect(s.conflictFree).toBe(false)
  })
})

describe('groupAddonsByPaidThrough', () => {
  it('tillägg utan betalt framåt följer med avtalets avetablering', () => {
    const g = groupAddonsByPaidThrough([
      { id: 'a', indoor: false, paidThrough: null },
      { id: 'b', indoor: true, paidThrough: '2027-03-01' },
    ], '2027-06-06')
    expect(g.withContract.map((x) => x.id)).toEqual(['a', 'b'])
    expect(g.later).toEqual([])
  })
  it('samma första vardag ger ett besök', () => {
    // Sista dag fredag, betalt till lördag: båda ger måndag
    const g = groupAddonsByPaidThrough([{ id: 'a', indoor: false, paidThrough: '2027-06-05' }], '2027-06-04')
    expect(g.withContract.map((x) => x.id)).toEqual(['a'])
  })
  it('grupperar senare tillägg per betalt datum i ordning', () => {
    const g = groupAddonsByPaidThrough([
      { id: 'a', indoor: false, paidThrough: '2027-12-31' },
      { id: 'b', indoor: false, paidThrough: '2027-09-30' },
      { id: 'c', indoor: true, paidThrough: '2027-12-31' },
    ], '2027-06-06')
    expect(g.withContract).toEqual([])
    expect(g.later.map((l) => [l.paidThrough, l.stations.map((s) => s.id)])).toEqual([
      ['2027-09-30', ['b']],
      ['2027-12-31', ['a', 'c']],
    ])
  })
})

describe('caseFate', () => {
  const base = { id: 'x', status: 'Bokad', service_type: 'inspection' }
  it('utförda och borttagna rörs inte', () => {
    expect(caseFate({ ...base, status: 'Avslutat', day: '2028-01-01' }, '2027-06-06', null)).toBe('untouched')
    expect(caseFate({ ...base, status: 'Borttaget', day: '2028-01-01' }, '2027-06-06', null)).toBe('untouched')
  })
  it('bokade till och med sista dagen ligger kvar', () => {
    expect(caseFate({ ...base, day: '2027-06-06' }, '2027-06-06', null)).toBe('keep')
  })
  it('bokade efter sista dagen tas bort, även fristående ärenden', () => {
    expect(caseFate({ ...base, day: '2027-06-07' }, '2027-06-06', null)).toBe('remove')
    expect(caseFate({ ...base, service_type: 'routine', day: '2027-07-01' }, '2027-06-06', null)).toBe('remove')
    expect(caseFate({ ...base, service_type: 'establishment', day: '2027-07-01' }, '2027-06-06', null)).toBe('remove')
  })
  it('kontroller före tilläggens avetablering ligger kvar, inte extrabesök', () => {
    expect(caseFate({ ...base, day: '2027-08-01' }, '2027-06-06', '2027-10-01')).toBe('keep_for_addons')
    expect(caseFate({ ...base, service_type: 'routine', day: '2027-08-01' }, '2027-06-06', '2027-10-01')).toBe('remove')
    expect(caseFate({ ...base, day: '2027-10-02' }, '2027-06-06', '2027-10-01')).toBe('remove')
  })
  it('avetableringen skyddas alltid', () => {
    expect(caseFate({ ...base, service_type: 'decommission', day: '2027-06-07' }, '2027-06-06', null)).toBe('protected')
  })
})

describe('siteTerminability', () => {
  it('premie per enhet: premien minskar med enhetens pris', () => {
    const r = siteTerminability({ part: { id: 'p', pricing_model: 'per_unit', unit_price: 4200 }, serviceMode: 'inspection', sitesInPart: 12 })
    expect(r).toMatchObject({ allowed: true, premiumChangePerYear: -4200, endsPart: false })
  })
  it('fast premie, ensam i delen: delen avslutas', () => {
    const r = siteTerminability({ part: { id: 'p', pricing_model: 'fixed', unit_price: null }, serviceMode: 'inspection', sitesInPart: 1 })
    expect(r).toMatchObject({ allowed: true, endsPart: true })
  })
  it('fast premie med flera enheter: gråad', () => {
    const r = siteTerminability({ part: { id: 'p', pricing_model: 'fixed', unit_price: null }, serviceMode: 'inspection', sitesInPart: 3 })
    expect(r.allowed).toBe(false)
    expect(r.reason).toBe(SITE_IN_FIXED_PREMIUM)
  })
  it('avrop: kan sägas upp utan premieändring', () => {
    expect(siteTerminability({ part: null, serviceMode: 'on_demand', sitesInPart: 5 })).toMatchObject({ allowed: true, premiumChangePerYear: 0 })
    expect(siteTerminability({ part: { id: 'p', pricing_model: 'none', unit_price: null }, serviceMode: 'inspection', sitesInPart: 5 }).allowed).toBe(true)
  })
  it('enhet utan del i ett avtal med flera enheter: gråad', () => {
    expect(siteTerminability({ part: null, serviceMode: 'inspection', sitesInPart: 4 }).allowed).toBe(false)
  })
})

describe('teknikerns avetablering', () => {
  it('avtalsstationer ingår, tillägg bara när ärendet tar dem', () => {
    const scope = { includesContractStations: true, addonIds: ['t1'] }
    expect(stationInDecommission({ id: 's1', is_addon: false }, scope)).toBe(true)
    expect(stationInDecommission({ id: 't1', is_addon: true }, scope)).toBe(true)
    expect(stationInDecommission({ id: 't2', is_addon: true }, scope)).toBe(false)
    expect(stationInDecommission({ id: 's1', is_addon: false }, { includesContractStations: false, addonIds: ['t2'] })).toBe(false)
  })
  it('färdig bara när allt är upphämtat eller saknas', () => {
    expect(decommissionComplete([{ status: 'removed' }, { status: 'missing' }])).toBe(true)
    expect(decommissionComplete([{ status: 'removed' }, { status: 'active' }])).toBe(false)
  })
  it('flaggan', () => {
    expect(isDecommission('decommission')).toBe(true)
    expect(isDecommission('establishment')).toBe(false)
  })
})

describe('stationCountHeading', () => {
  it('aktiva stationer som förut', () => {
    expect(stationCountHeading(24, [])).toBe('(24 stationer)')
    expect(stationCountHeading(1, [{ status_updated_at: '2027-06-07T08:00:00Z' }])).toBe('(1 station)')
  })
  it('alla upphämtade: antal och senaste dag', () => {
    expect(stationCountHeading(0, [
      { status_updated_at: '2027-06-07T08:00:00+02:00' },
      { status_updated_at: '2027-06-06T22:30:00Z' }, // 00:30 svensk tid 7 juni
    ])).toBe('Inga aktiva stationer, 2 upphämtade 2027-06-07')
  })
  it('inga stationer alls', () => {
    expect(stationCountHeading(0, [])).toBe('(0 stationer)')
  })
})

describe('kontroller för tilläggen efter avtalets slut', () => {
  const lastDay = '2027-06-06'
  const sched = {
    frequency: 'monthly' as const,
    dayPattern: 'first_weekday' as const,
    preferredTime: '09:00',
    durationMinutes: 60,
    scheduleStart: '2026-01-01',
    generatedUntil: '2027-06-07',
  }
  const grupp = (paidThrough: string, ...ids: string[]) => ({ paidThrough, stations: ids.map((id) => ({ id, indoor: false, paidThrough })) })

  it('inget fönster när inga tillägg löper längre', () => {
    expect(addonControlWindow({ later: [], lastDay, generatedUntil: '2027-06-07', today: '2026-12-09' })).toBeNull()
    expect(addonControlDates({ schedule: sched, later: [], lastDay, today: '2026-12-09', existingDays: [] })).toEqual([])
  })

  it('fönstret börjar där schemat slutar och slutar efter sista betalda dagen', () => {
    expect(addonControlWindow({ later: [grupp('2027-09-30', 'a')], lastDay, generatedUntil: '2027-06-07', today: '2026-12-09' }))
      .toEqual({ start: '2027-06-07', hardEnd: '2027-10-01' })
    // Aldrig före i dag
    expect(addonControlWindow({ later: [grupp('2027-09-30', 'a')], lastDay, generatedUntil: '2027-06-07', today: '2027-07-15' }))
      .toEqual({ start: '2027-07-15', hardEnd: '2027-10-01' })
    // Schemat har redan lagt ut allt
    expect(addonControlWindow({ later: [grupp('2027-09-30', 'a')], lastDay, generatedUntil: '2027-12-01', today: '2026-12-09' })).toBeNull()
  })

  it('månadskontroller fram till tilläggens avetablering, ingen efter', () => {
    const d = addonControlDates({ schedule: sched, later: [grupp('2027-09-30', 'a', 'b')], lastDay, today: '2026-12-09', existingDays: [] })
    expect(d.map((x) => x.day)).toEqual(['2027-07-01', '2027-08-02', '2027-09-01'])
    expect(d.every((x) => x.day > lastDay && x.day <= '2027-09-30')).toBe(true)
    expect(d[0].stations.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('grupper med olika betalda datum: varje grupp kontrolleras till sin avetablering', () => {
    const later = [grupp('2027-07-31', 'kort'), grupp('2027-10-31', 'lang')]
    const d = addonControlDates({ schedule: sched, later, lastDay, today: '2026-12-09', existingDays: [] })
    expect(d.map((x) => x.day)).toEqual(['2027-07-01', '2027-08-02', '2027-09-01', '2027-10-01'])
    expect(d[0].stations.map((s) => s.id)).toEqual(['kort', 'lang'])
    expect(d[1].stations.map((s) => s.id)).toEqual(['lang'])
    expect(addonsControlledOn('2027-07-31', later).map((s) => s.id)).toEqual(['kort', 'lang'])
    expect(addonsControlledOn('2027-08-01', later).map((s) => s.id)).toEqual(['lang'])
  })

  it('perioder som redan har en kontroll dubbleras inte', () => {
    const d = addonControlDates({ schedule: sched, later: [grupp('2027-09-30', 'a')], lastDay, today: '2026-12-09', existingDays: ['2027-07-05'] })
    expect(d.map((x) => x.day)).toEqual(['2027-08-02', '2027-09-01'])
  })

  it('kvartalsschema: bara kontroller med schemats frekvens', () => {
    const d = addonControlDates({ schedule: { ...sched, frequency: 'quarterly' }, later: [grupp('2027-12-31', 'a')], lastDay, today: '2026-12-09', existingDays: [] })
    expect(d.map((x) => x.day)).toEqual(['2027-07-01', '2027-10-01'])
  })

  it('tillägg betalda till samma dag som avtalet ger inga kontroller', () => {
    const g = groupAddonsByPaidThrough([{ id: 'a', indoor: false, paidThrough: lastDay }], lastDay)
    expect(g.later).toEqual([])
    expect(addonControlDates({ schedule: sched, later: g.later, lastDay, today: '2026-12-09', existingDays: [] })).toEqual([])
  })
})

describe('countsAsControl', () => {
  it('kontroll och avetablering räknas, borttagen avetablering och andra typer inte', () => {
    expect(countsAsControl('inspection')).toBe(true)
    expect(countsAsControl('decommission')).toBe(true)
    expect(countsAsControl('decommission', 'Avslutat')).toBe(true)
    expect(countsAsControl('decommission', 'Borttaget')).toBe(false)
    expect(countsAsControl('establishment')).toBe(false)
    expect(countsAsControl(null)).toBe(false)
  })
})
