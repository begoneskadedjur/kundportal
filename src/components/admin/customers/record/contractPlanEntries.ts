// src/components/admin/customers/record/contractPlanEntries.ts
// Fakturaplanens rader per avtal (§ 6 och panelens Fakturering), utbrutet ur
// gamla avtalskartan så att kundkortets inställningspanel visar samma sak.
// Ren modul, inga anrop.

import type { BillingPlan, BillingPlanEntry } from '../../../../services/contractInvoiceGenerator'
import type { PremiumPlanEntry } from './ContractPremiumSection'

/** Nyckel för en planpost utan utkast (passerad period, Fortnox-koppling) */
export const planEntryKey = (e: BillingPlanEntry) => `p|${e.contractId ?? ''}|${e.kind ?? 'premium'}|${e.planned?.periodStart ?? ''}`

/**
 * Fakturaplanen är gjord när nästa period redan finns som faktura (utkast
 * eller skickad), eller när bindningstidens alla perioder har en faktura och
 * det inte finns något kvar att skapa. Sista året i bindningstiden har ingen
 * kommande period förrän cronen skapar förlängningen dagen efter sista
 * uppsägningsdag; då ska avtalet inte se oplanerat ut.
 */
export function hasPlannedInvoice(entries: PremiumPlanEntry[], today: string): boolean {
  const premium = entries.filter((e) => !e.kind || e.kind === 'premium')
  const exists = (e: PremiumPlanEntry) => !!e.existingStatus && e.action !== 'delete'
  if (premium.some((e) => e.periodStart > today && exists(e))) return true
  return premium.some(exists) && !premium.some((e) => e.action === 'create')
}

/** Planens rader per avtal (samlade rader räknas till varje avtal de bär) */
export function buildPlanEntriesByContract(billingPlans: BillingPlan[], fortnoxUnlinked: ReadonlySet<string>): Map<string, PremiumPlanEntry[]> {
  const map = new Map<string, PremiumPlanEntry[]>()
  for (const plan of billingPlans) {
    for (const e of plan.entries) {
      if (!e.planned) continue
      const ids = new Set<string>()
      if (e.contractId) ids.add(e.contractId)
      else if (plan.contractId) ids.add(plan.contractId)
      for (const r of e.rows ?? []) if (r.contract_id) ids.add(r.contract_id)
      const entry: PremiumPlanEntry = {
        action: e.action,
        kind: e.kind ?? 'premium',
        periodStart: e.planned.periodStart,
        periodEnd: e.planned.periodEnd,
        subtotal: e.planned.subtotal,
        invoiceDate: e.planned.invoiceDate,
        dueDate: e.planned.dueDate,
        existingStatus: e.existingStatus ?? null,
        existingId: e.existingId ?? null,
        consolidated: e.consolidated ?? plan.consolidated ?? false,
        reason: e.reason,
        rows: e.rows?.map((r) => ({ name: r.article_name, quantity: r.quantity, unit_price: r.unit_price, total_price: r.total_price, contract_id: r.contract_id ?? null })),
      }
      for (const id of ids) {
        const unlinked = fortnoxUnlinked.has(`${id}|${entry.kind}|${entry.periodStart}`)
        map.set(id, [...(map.get(id) ?? []), unlinked ? { ...entry, fortnoxUnlinked: true } : entry])
      }
    }
  }
  for (const list of map.values()) list.sort((a, b) => a.periodStart.localeCompare(b.periodStart))
  return map
}

/**
 * Fortnox-kontrollens resultat: utkast för perioder som börjat och vars
 * faktura redan finns i Fortnox ("avtal|kind|periodstart"), och posterna som
 * kräver ett val (koppla, välja faktura, skicka).
 */
export function fortnoxCheckKeys(entries: BillingPlanEntry[]): { unlinked: Set<string>; waiting: string[] } {
  const waiting = entries
    .filter((e) => e.action === 'link-fortnox' || e.action === 'link-fortnox-indexed' || e.action === 'overdue-send' || e.fortnox?.status === 'choose')
    .map((e) => e.existingId ?? planEntryKey(e))
  const unlinked = new Set<string>()
  for (const e of entries) {
    if (!e.planned || (e.action !== 'link-fortnox' && e.action !== 'link-fortnox-indexed')) continue
    const ids = new Set<string>()
    if (e.contractId) ids.add(e.contractId)
    for (const row of e.rows ?? []) if (row.contract_id) ids.add(row.contract_id)
    for (const id of ids) unlinked.add(`${id}|${e.kind ?? 'premium'}|${e.planned.periodStart}`)
  }
  return { unlinked, waiting }
}
