// api/_lib/addonAutoDecision.ts
// Alternativ B (Christian 2026-12-17): tilläggsstationer beslutas direkt som
// tillägg utöver avtalet när ärendet stängs, på avtal där inställningen
// "Tilläggsstationer beslutas" är direkt (förval: avtal utan premie).
//
// Körs med service role, eftersom teknikern som stänger ärendet inte får
// skriva avtal och fakturor (RLS). Två vägar anropar den:
//   - api/addon-auto-decide.ts direkt efter avslutet (kontorets avslutsmodaler
//     och teknikerns avslut)
//   - api/cron/addon-auto-decide.ts som fallback för ärenden som stängts på
//     annat sätt eller där anropet inte gick fram
//
// 1. Beslutet i databasen: addon_auto_decide_case (samma skrivningar som
//    kontorets "Tillägg utöver avtalet", allt eller inget per enhet och avtal,
//    loggar "Automatiskt beslut enligt avtalet" i contract_events).
// 2. Fakturorna per beslutat avtal: glappfakturan från utsättningsdagen,
//    kommande tilläggsutkast och omräkning av utkasten, med nattjobbets kod
//    (createAddonInvoicesForContract). Fakturorna hamnar under Kräver
//    godkännande som vanligt, attesten är kontrollen.

import type { SupabaseClient } from '@supabase/supabase-js'
import { createAddonInvoicesForContract } from '../cron/generate-continuing-contracts'
import { describeAutoDecision, parseAutoDecisionResult, type AutoDecisionResult } from '../../src/shared/addonAutoDecision'

export interface AutoDecisionRun {
  caseId: string
  result: AutoDecisionResult
  summary: string
  invoices: Array<{ contractId: string; gapCreated: number; upcomingCreated: number; draftsUpdated: number; errors: string[] }>
  error?: string
}

export async function runAddonAutoDecision(
  sb: SupabaseClient,
  caseId: string,
  opts: { dryRun?: boolean } = {}
): Promise<AutoDecisionRun> {
  const { data, error } = await sb.rpc('addon_auto_decide_case', { p_case_id: caseId, p_dry_run: opts.dryRun === true })
  if (error) {
    const result = parseAutoDecisionResult(null)
    return { caseId, result, summary: `Beslutet kunde inte prövas: ${error.message}`, invoices: [], error: error.message }
  }
  const result = parseAutoDecisionResult(data)
  const invoices: AutoDecisionRun['invoices'] = []
  if (!opts.dryRun) {
    for (const contractId of result.decided_contract_ids) {
      try {
        invoices.push({ contractId, ...(await createAddonInvoicesForContract(contractId)) })
      } catch (err) {
        invoices.push({ contractId, gapCreated: 0, upcomingCreated: 0, draftsUpdated: 0, errors: [err instanceof Error ? err.message : String(err)] })
      }
    }
  }
  return { caseId, result, summary: describeAutoDecision(result), invoices }
}
