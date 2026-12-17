// api/addon-auto-decide.ts
// Alternativ B: tilläggsstationerna på ett stängt ärende beslutas direkt som
// tillägg utöver avtalet när avtalets inställning är "direkt" (förval: avtal
// utan premie), och glappfakturan skapas. Anropas av webben direkt efter
// avslutet, även när teknikern stänger (teknikern får inte skriva avtal eller
// fakturor, därför service role här). Logiken: api/_lib/addonAutoDecision.ts.
//
// POST { caseId } -> { summary, result, invoices }
// Inloggad personal (admin, koordinator, tekniker). Beslutet styrs helt av
// avtalets inställning och kräver att ärendet är stängt, så anropet kan inte
// besluta något som kontoret inte redan sagt ja till.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireAuth } from './_lib/auth'
import { runAddonAutoDecision } from './_lib/addonAutoDecision'

export const config = { maxDuration: 120 }

const supabase = createClient(
  process.env.VITE_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Bara POST' })
  const auth = await requireAuth(req, res, ['admin', 'koordinator', 'technician'])
  if (!auth) return
  const caseId = (req.body as { caseId?: unknown } | undefined)?.caseId
  if (typeof caseId !== 'string' || !UUID.test(caseId)) return res.status(400).json({ error: 'Ange ärendets id' })
  try {
    const run = await runAddonAutoDecision(supabase, caseId)
    if (run.error) return res.status(500).json({ error: run.summary })
    return res.status(200).json({ summary: run.summary, result: run.result, invoices: run.invoices })
  } catch (err) {
    console.error('[addon-auto-decide] fel:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Okänt fel' })
  }
}
