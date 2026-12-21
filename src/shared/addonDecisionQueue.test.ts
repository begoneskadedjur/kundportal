import { describe, expect, it } from 'vitest'
import {
  addonAgeTone,
  addonDecideLink,
  addonDecisionInvoice,
  buildAddonReminderEmail,
  groupQueueByCustomer,
  isAddonDecisionNotification,
  nameInitials,
  normalizeQueueRow,
  stationsText,
  stationTypePlural,
  workdaysSince,
  type AddonQueueRow,
} from './addonDecisionQueue'

// Sporthallen (BE-0010161): 5 mekaniska fällor och 2 plåtstationer satta ut
// 2026-12-16, nästa periodstart 2027-06-30.
const sporthallen = (): AddonQueueRow =>
  normalizeQueueRow({
    root_customer_id: 'root',
    root_name: 'Lugnet i Falun AB',
    organization_id: null,
    unit_id: 'unit',
    unit_name: 'Sporthallen',
    contract_id: 'avtal',
    contract_name: 'Avropsavtal',
    contract_annual_value: null,
    station_count: 7,
    annual_kr: '16012.00',
    marked_at: '2026-12-16T12:20:33+00:00',
    marked_day: '2026-12-16',
    next_period_start: '2027-06-30',
    types: [
      { station_type_id: 'mek', name: 'Mekanisk fälla', model: 'per_year', count: 5, annual_each: '2348.00', start_day: '2026-12-16', outdoor_ids: ['a', 'b', 'c', 'd', 'e'], indoor_ids: [] },
      { station_type_id: 'plat', name: 'Plåtstation', model: 'per_year', count: 2, annual_each: 2136, start_day: '2026-12-16', outdoor_ids: ['f', 'g'], indoor_ids: [] },
    ],
    cases: [{ case_id: 'c1', case_number: 'BE-0010161', open: false }],
    technicians: [{ id: 't1', name: 'Liam Norman' }],
    approvers: 'Christian Karlsson, Peter Bergqvist',
  })

describe('workdaysSince', () => {
  it('räknar arbetsdagar efter utsättningen', () => {
    // Måndag 2026-12-14
    expect(workdaysSince('2026-12-14', '2026-12-14')).toBe(0)
    expect(workdaysSince('2026-12-14', '2026-12-15')).toBe(1)
    expect(workdaysSince('2026-12-14', '2026-12-16')).toBe(2)
  })
  it('hoppar över helgen', () => {
    // Fredag 2026-12-11 → måndag 2026-12-14 = 1
    expect(workdaysSince('2026-12-11', '2026-12-14')).toBe(1)
    // Utsatt lördag: måndag = 1
    expect(workdaysSince('2026-12-12', '2026-12-14')).toBe(1)
  })
  it('hoppar över röda dagar', () => {
    // Onsdag 2026-12-23: julafton (to), juldagen (fre), annandag (lör) är inte arbetsdagar
    expect(workdaysSince('2026-12-23', '2026-12-28')).toBe(1)
    // Nyårsafton och nyårsdagen
    expect(workdaysSince('2026-12-30', '2027-01-04')).toBe(1)
  })
  it('ger 0 utan datum eller med datum i framtiden', () => {
    expect(workdaysSince(null, '2026-12-17')).toBe(0)
    expect(workdaysSince('2026-12-20', '2026-12-17')).toBe(0)
  })
})

describe('addonAgeTone', () => {
  it('är gul från 1 och röd från 5', () => {
    expect(addonAgeTone(0)).toBe('grey')
    expect(addonAgeTone(1)).toBe('yellow')
    expect(addonAgeTone(4)).toBe('yellow')
    expect(addonAgeTone(5)).toBe('red')
  })
})

describe('addonDecisionInvoice', () => {
  it('räknar som beslutsrutan: från utsättningen till dagen före nästa periodstart', () => {
    const inv = addonDecisionInvoice(sporthallen(), '2026-12-17')
    // Samma som fakturan INV-202612-0058: 8 598,20 kr
    expect(inv.total).toBeCloseTo(8598.2, 2)
    expect(inv.from).toBe('2026-12-16')
    expect(inv.to).toBe('2027-06-29')
    expect(inv.perYear).toBe(16012)
    expect(inv.missingPrice).toBe(false)
    expect(inv.openCases).toEqual([])
  })
  it('lägger stationer per månad för sig och flaggar saknat pris', () => {
    const r = sporthallen()
    r.types = [
      { ...r.types[0], model: 'per_month', count: 2, annual_each: 1200 },
      { ...r.types[1], annual_each: null },
    ]
    const inv = addonDecisionInvoice(r, '2026-12-17')
    expect(inv.total).toBe(0)
    expect(inv.monthly).toEqual([{ name: 'Mekanisk fälla', count: 2, perMonth: 100 }])
    expect(inv.missingPrice).toBe(true)
  })
  it('säger vilka ärenden som fortfarande är öppna', () => {
    const r = sporthallen()
    r.cases = [{ case_id: 'c1', case_number: 'BE-1', open: true }]
    expect(addonDecisionInvoice(r, '2026-12-17').openCases).toEqual(['BE-1'])
  })
})

describe('texter', () => {
  it('skriver stationerna per typ i plural', () => {
    expect(stationsText(sporthallen().types)).toBe('5 mekaniska fällor, 2 plåtstationer')
    expect(stationsText([{ name: 'Mekanisk fälla', count: 1 }])).toBe('1 mekanisk fälla')
    expect(stationTypePlural('Avloppsfälla RAT-EXX')).toBe('avloppsfällor RAT-EXX')
    expect(stationTypePlural('Ljusfälla')).toBe('ljusfällor')
  })
  it('ger initialer', () => {
    expect(nameInitials('Liam Norman')).toBe('LN')
    expect(nameInitials('Sofia')).toBe('S')
  })
  it('känner igen notisen om tillägg att besluta', () => {
    expect(isAddonDecisionNotification({ case_type: 'customer', title: '7 tilläggsstationer att besluta · Lugnet' })).toBe(true)
    expect(isAddonDecisionNotification({ case_type: 'customer', title: '2 att göra på avtalskartan · Lugnet' })).toBe(false)
    expect(isAddonDecisionNotification({ case_type: 'private', title: '7 tilläggsstationer att besluta · Lugnet' })).toBe(false)
  })
  it('länkar till beslutsrutan i kundkortet', () => {
    expect(addonDecideLink('/koordinator', sporthallen())).toBe(
      '/koordinator/befintliga-kunder/root?avsnitt=stationer&todo=addon_decide&contract=avtal&unit=unit'
    )
  })
})

describe('groupQueueByCustomer', () => {
  it('samlar per kund med äldsta åldern och summan', () => {
    const a = sporthallen()
    const b = { ...sporthallen(), unit_id: 'unit2', marked_day: '2026-12-10' }
    const [c] = groupQueueByCustomer([a, b], '2026-12-17')
    expect(c.rows).toHaveLength(2)
    expect(c.stations).toBe(14)
    expect(c.workdays).toBe(5)
    expect(c.amount).toBeCloseTo(8598.2 * 2, 1)
  })
})

describe('buildAddonReminderEmail', () => {
  it('har ämnet, raden per enhet och länken till beslutsrutan', () => {
    const mail = buildAddonReminderEmail({
      customerName: 'Lugnet i Falun AB',
      rows: [sporthallen()],
      today: '2026-12-18',
      appUrl: 'https://portal.test',
      base: '/admin',
      recipientName: 'Sofia',
    })
    expect(mail.subject).toBe('7 tilläggsstationer väntar på beslut · Lugnet i Falun AB')
    expect(mail.text).toContain('Satta ut 2026-12-16 av Liam Norman')
    expect(mail.text).toContain('5 mekaniska fällor, 2 plåtstationer · BE-0010161')
    expect(mail.text).toMatch(/Faktura vid beslut: 8\s598 kr exkl\. moms/)
    expect(mail.html).toContain('https://portal.test/admin/befintliga-kunder/root?avsnitt=stationer&amp;todo=addon_decide&amp;contract=avtal&amp;unit=unit')
  })
})
