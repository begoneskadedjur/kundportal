// api/_lib/indexedPremiumDrafts.ts
// Omräkningen av premieutkast efter ett nytt automatiskt indexsteg, delad
// mellan fakturajobbet (api/cron/generate-continuing-contracts.ts) och
// aviseringsjobbet (api/cron/contract-index-notice.ts). Flyttad ordagrant ur
// fakturajobbets refreshIndexedPremiumDrafts (2026-12-01) utan ändrat beteende.
//
// Regeln: ett indexsteg ändrar premien för perioder som redan har ett utkast
// (Planera fakturor skapar hela bindningstiden direkt). Redigerbara
// premieutkast per avtal, utan Fortnox-nummer, får nya rader och summor, men
// bara när utkastet exakt motsvarar planen FÖRE steget (annars är det ändrat
// för hand och lämnas). Samlade fakturor räknas om av Planera fakturor och
// före sändning, inte här.
//
// Uppdelat i två steg så att varje jobb själv avgör om det skriver:
// planIndexedPremiumDraftRefresh läser och räknar, applyIndexedPremiumDraftRefresh
// skriver ett utkast. Torrkörning anropar bara det första.

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  computePlannedPeriods,
  DEFAULT_INVOICE_LEAD_DAYS,
  type EquipmentInvoiceMode,
  type PlannedPeriod,
  type PlanningContract,
} from '../../src/shared/contractPlanner'
import { findPlannedFor, matchModeFor } from '../../src/shared/contractInvoiceMatch'
import {
  buildContractInvoiceRows,
  invoiceTotals,
  toInvoiceItemRows,
  type ContractSourcesData,
  type InvoiceRowSpec,
} from '../../src/shared/contractInvoiceRows'
import { isLockedInvoice } from '../../src/shared/contractIndexLoader'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>

export type IndexedDraftContract = PlanningContract & {
  id: string
  billing_anchor_mode?: string | null
}

export interface IndexedDraftRefresh {
  invoiceId: string
  status: string | null
  /** Perioden enligt planen med steget */
  planned: PlannedPeriod
  rows: InvoiceRowSpec[]
  subtotal: number
  vat: number
  total: number
}

/**
 * Utkasten som ska räknas om efter steget, med nya rader och summor. Skriver
 * inget. sources: källorna med steget; preIndex: samma källor utan steget.
 */
export async function planIndexedPremiumDraftRefresh(
  sb: AnyClient,
  args: {
    contract: IndexedDraftContract
    sources: ContractSourcesData & { equipmentInvoiceMode: EquipmentInvoiceMode }
    preIndex: ContractSourcesData
    today: string
  }
): Promise<IndexedDraftRefresh[]> {
  const { contract, sources, preIndex: pre, today } = args
  const { data: invoices } = await sb
    .from('invoices')
    .select('id, status, invoice_number, fortnox_document_number, billing_period_start, billing_period_end, is_consolidated, invoice_items(line_kind, total_price, quantity)')
    .eq('contract_id', contract.id)
    .eq('invoice_type', 'contract')
    .eq('contract_invoice_kind', 'premium')
    .in('status', ['draft', 'pending_approval', 'ready'])
  type Inv = {
    id: string
    status: string | null
    invoice_number: string | null
    fortnox_document_number: string | null
    billing_period_start: string | null
    billing_period_end: string | null
    is_consolidated: boolean | null
    invoice_items: Array<{ line_kind: string | null; total_price: number | null; quantity: number | null }> | null
  }
  const mode = matchModeFor(contract)
  const planOpts = {
    equipment: sources.equipment,
    leadDays: DEFAULT_INVOICE_LEAD_DAYS,
    window: 'binding' as const,
    today,
    equipmentMode: sources.equipmentInvoiceMode,
  }
  const newPeriods = computePlannedPeriods(contract, { ...planOpts, steps: sources.steps })
  const prePeriods = computePlannedPeriods(contract, { ...planOpts, steps: pre.steps })
  const sig = (rows: Array<{ line_kind?: string | null; total_price?: number | null; quantity?: number | null }>) =>
    rows.map((r) => `${r.line_kind ?? ''}|${Math.round(Number(r.total_price ?? 0) * 100)}|${Number(r.quantity ?? 0)}`).sort().join(';')
  const out: IndexedDraftRefresh[] = []
  for (const inv of (invoices ?? []) as Inv[]) {
    if (inv.is_consolidated || !inv.billing_period_start || isLockedInvoice(inv)) continue
    const range = { start: inv.billing_period_start, end: inv.billing_period_end }
    const plannedNew = findPlannedFor(newPeriods, range, mode)
    const plannedPre = findPlannedFor(prePeriods, range, mode)
    if (!plannedNew || !plannedPre) continue
    const rowsPre = buildContractInvoiceRows(contract.id, pre, plannedPre)
    const existing = inv.invoice_items ?? []
    if (sig(existing) !== sig(rowsPre)) continue
    const rows = buildContractInvoiceRows(contract.id, sources, plannedNew)
    if (sig(rows) === sig(existing)) continue
    const { subtotal, vat, total } = invoiceTotals(rows)
    out.push({ invoiceId: inv.id, status: inv.status, planned: plannedNew, rows, subtotal, vat, total })
  }
  return out
}

/** Skriver ett omräknat utkast: nya rader och summor (godkänd faktura granskas igen). */
export async function applyIndexedPremiumDraftRefresh(sb: AnyClient, r: IndexedDraftRefresh): Promise<void> {
  await sb.from('invoice_items').delete().eq('invoice_id', r.invoiceId)
  await sb.from('invoice_items').insert(toInvoiceItemRows(r.invoiceId, r.rows))
  await sb
    .from('invoices')
    .update({
      subtotal: r.subtotal,
      vat_amount: r.vat,
      total_amount: r.total,
      // Godkänd faktura vars rader ändrats ska granskas igen
      ...(r.status === 'ready' ? { status: 'pending_approval' } : {}),
    })
    .eq('id', r.invoiceId)
}
