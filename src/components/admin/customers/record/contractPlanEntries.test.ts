import { describe, expect, it } from 'vitest'
import type { BillingPlan, BillingPlanEntry } from '../../../../services/contractInvoiceGenerator'
import type { PremiumPlanEntry } from './ContractPremiumSection'
import { buildPlanEntriesByContract, fortnoxCheckKeys, hasPlannedInvoice, planEntryKey } from './contractPlanEntries'

const planned = (periodStart: string) => ({
  periodStart,
  periodEnd: `${Number(periodStart.slice(0, 4)) + 1}${periodStart.slice(4)}`,
  subtotal: 1000,
  invoiceDate: periodStart,
  dueDate: periodStart,
})

const entry = (over: Partial<BillingPlanEntry>): BillingPlanEntry =>
  ({ action: 'keep', kind: 'premium', planned: planned('2027-01-01'), ...over }) as unknown as BillingPlanEntry

const pe = (over: Partial<PremiumPlanEntry>): PremiumPlanEntry => ({
  action: 'keep',
  kind: 'premium',
  periodStart: '2027-01-01',
  periodEnd: '2027-12-31',
  subtotal: 1000,
  invoiceDate: '2027-01-01',
  dueDate: '2027-01-31',
  ...over,
})

describe('hasPlannedInvoice', () => {
  it('nästa period finns som faktura', () => {
    expect(hasPlannedInvoice([pe({ existingStatus: 'draft' })], '2026-12-17')).toBe(true)
  })
  it('perioden ska skapas: inte planerad', () => {
    expect(hasPlannedInvoice([pe({ action: 'create' })], '2026-12-17')).toBe(false)
  })
  it('alla perioder har faktura och inget kvar att skapa (sista året i bindningstiden)', () => {
    expect(hasPlannedInvoice([pe({ periodStart: '2026-01-01', existingStatus: 'paid' })], '2026-12-17')).toBe(true)
  })
  it('tilläggsfakturor räknas inte', () => {
    expect(hasPlannedInvoice([pe({ kind: 'equipment', existingStatus: 'draft' })], '2026-12-17')).toBe(false)
  })
})

describe('buildPlanEntriesByContract', () => {
  it('samlade rader räknas till varje avtal de bär, okopplade märks', () => {
    const plan = {
      contractId: null,
      consolidated: true,
      entries: [
        entry({
          contractId: null,
          rows: [
            { article_name: 'A', quantity: 1, unit_price: 500, total_price: 500, contract_id: 'c1' },
            { article_name: 'B', quantity: 1, unit_price: 500, total_price: 500, contract_id: 'c2' },
          ] as unknown as BillingPlanEntry['rows'],
        }),
        entry({ contractId: 'c1', planned: undefined }),
      ],
    } as unknown as BillingPlan
    const map = buildPlanEntriesByContract([plan], new Set(['c2|premium|2027-01-01']))
    expect(map.get('c1')).toHaveLength(1)
    expect(map.get('c1')![0].fortnoxUnlinked).toBeUndefined()
    expect(map.get('c2')![0].fortnoxUnlinked).toBe(true)
    expect(map.get('c1')![0].consolidated).toBe(true)
  })
})

describe('fortnoxCheckKeys', () => {
  it('kopplingar och val mot Fortnox', () => {
    const entries = [
      entry({ action: 'link-fortnox' as BillingPlanEntry['action'], contractId: 'c1', existingId: 'inv1' }),
      entry({ action: 'keep', contractId: 'c2' }),
      entry({ action: 'overdue-send' as BillingPlanEntry['action'], contractId: 'c3' }),
    ]
    const r = fortnoxCheckKeys(entries)
    expect([...r.unlinked]).toEqual(['c1|premium|2027-01-01'])
    expect(r.waiting).toEqual(['inv1', planEntryKey(entries[2])])
  })
})
