// api/cron/addon-auto-decide.ts
// Alternativ B, fallback: stängda ärenden (de senaste 14 dagarna) med
// obeslutade tilläggsstationer prövas mot avtalets inställning
// "Tilläggsstationer beslutas". På avtal med direkt beslutas de som tillägg
// utöver avtalet och glappfakturan skapas (api/_lib/addonAutoDecision.ts).
// Fångar ärenden som stängts på annat sätt än via avslutsmodalerna eller där
// webbens anrop (api/addon-auto-decide.ts) inte gick fram. Ärenden på avtal
// som beslutas av kontoret prövas varje gång men lämnas orörda.
//
// ?dry=1 torrkör: beslutet räknas men ingenting skrivs (inga stationer, inga
// fakturor). ?days=N ändrar fönstret (1–90).

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireCronSecret } from '../_lib/cronAuth'
import { withCronLog } from '../_lib/cronLogger'
import { runAddonAutoDecision } from '../_lib/addonAutoDecision'

export const config = { maxDuration: 300 }

const supabase = createClient(
  process.env.VITE_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return
  const dryRun = req.query.dry === '1'
  const daysRaw = Number(req.query.days ?? 14)
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(Math.round(daysRaw), 1), 90) : 14

  const result = await withCronLog(dryRun ? 'addon-auto-decide-dry' : 'addon-auto-decide', async () => {
    const { data, error } = await supabase.rpc('addon_auto_decide_candidates', { p_days: days })
    if (error) throw new Error(`Ärendena kunde inte läsas: ${error.message}`)
    const cases = (data ?? []) as Array<{ case_id: string; case_number: string | null; stations: number }>
    const details: Array<{ case_number: string | null; summary: string; invoices?: unknown; error?: string }> = []
    let decided = 0
    let failed = 0
    for (const c of cases) {
      try {
        const run = await runAddonAutoDecision(supabase, c.case_id, { dryRun })
        decided += run.result.groups.filter((g) => g.status === 'decided' || g.status === 'would_decide').length
        if (run.error || run.invoices.some((i) => i.errors.length > 0)) failed++
        details.push({ case_number: c.case_number, summary: run.summary, ...(run.invoices.length ? { invoices: run.invoices } : {}), ...(run.error ? { error: run.error } : {}) })
      } catch (err) {
        failed++
        details.push({ case_number: c.case_number, summary: 'Fel', error: err instanceof Error ? err.message : String(err) })
      }
    }
    return {
      status: failed > 0 ? ('partial' as const) : ('success' as const),
      summary: { dry_run: dryRun, days, cases: cases.length, groups_decided: decided, failed, details },
    }
  })

  if (result.status === 'failed') return res.status(500).json({ success: false, error: result.errorMessage })
  return res.status(200).json({ success: true, ...(result.summary as object) })
}
