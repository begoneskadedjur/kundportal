// src/utils/customerRevenue.ts
//
// Kundens intäkt. Logiken bor sedan kundkort 3 etapp 1 i
// src/shared/kundkortTal.ts (EN källa för kundkortets tal). Exporterna här
// finns kvar för befintliga anropare och anropar kundkortTal.
//
// Beslut 2026-12-21: avtalsintäkt ('contract') är bara årspremien.
// Tilläggsstationer och arbete utöver avtalet är merförsäljning ('extra').
// Fakturor som väntar på godkännande räknas inte som intäkt.

import type { RecordBillingItem, RecordCase, RecordInvoice } from '../hooks/useCustomerRecord'
import {
  arendeBorttaget,
  arendeUtfort,
  intakter,
  type FakturaSlag,
  type IntaktsPost,
} from '../shared/kundkortTal'

export function isCaseCompleted(
  c: Pick<RecordCase, 'status' | 'completed_date' | 'origin' | 'created_at'>
): boolean {
  return arendeUtfort(c)
}

export type RevenueKind = 'contract' | 'extra'

export interface RevenueEntry extends IntaktsPost {
  /** contract = årspremie, extra = tillägg och arbete utöver avtalet */
  kind: RevenueKind
}

const kindFor = (slag: FakturaSlag): RevenueKind => (slag === 'premie' ? 'contract' : 'extra')

/**
 * Kundens intäktsposter: fakturerat (aldrig utkast eller makulerat),
 * underlag utan faktura och utförda ärenden före portalen utan faktura.
 */
export function buildRevenueEntries(
  invoices: RecordInvoice[],
  cases: RecordCase[],
  fallbackCustomerId: string,
  billingItems: RecordBillingItem[] = []
): RevenueEntry[] {
  return intakter({ invoices, cases, billingItems, fallbackCustomerId }).poster.map((p) => ({ ...p, kind: kindFor(p.slag) }))
}

export interface RevenueTotals {
  total: number
  contract: number
  extra: number
  historical: number
  count: number
}

export function sumRevenue(entries: RevenueEntry[]): RevenueTotals {
  let contract = 0
  let extra = 0
  let historical = 0
  for (const e of entries) {
    if (e.kind === 'contract') contract += e.amount
    else extra += e.amount
    if (e.historical) historical += e.amount
  }
  return { total: contract + extra, contract, extra, historical, count: entries.length }
}

/**
 * Ärenden som är sålda men INTE utförda: pipeline, aldrig intäkt.
 * Gäller i praktiken bara ärenden som skapats i portalen.
 */
export function sumPipeline(cases: RecordCase[]): { amount: number; count: number } {
  let amount = 0
  let count = 0
  for (const c of cases) {
    const p = Number(c.price ?? 0)
    if (p <= 0) continue
    if (arendeUtfort(c)) continue
    if (arendeBorttaget(c)) continue
    amount += p
    count += 1
  }
  return { amount, count }
}
