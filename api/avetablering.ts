// api/avetablering.ts
// Uppsägning med avetablering (docs/avetablering/PLAN.md). Samma serverväg för
// alla uppsägningsrutor: ett avtal (avtalskartan), hela organisationen
// (kundlistan) och en enskild enhet (nya avtalskartan), plus ångra.
//
// POST { action: 'preview' | 'terminate' | 'undo', scope?, undo?, reason? }
//   preview   torrkörning, skriver ingenting: sista dag, avetableringar med
//             datum och tekniker, ärenden som tas bort, tilläggens avetablering,
//             premieändring för en enhet
//   terminate säger upp och returnerar samma plan plus vad som gjordes
//   undo      ångrar senaste uppsägningen ur journalen ({ found: false } när
//             avtalet sades upp före journalen fanns, då ångrar webben som förut)
//   undoCheck skriver ingenting: har avetableringen börjat (kontrollbesöket
//             pågår, stationer upphämtade)? Till bekräftelsen före ångra
//
// Bara admin och koordinator. Logiken körs med service role i api/_lib/avetablering.ts.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireAuth } from './_lib/auth'
import {
  applyTermination,
  checkUndo,
  planTermination,
  undoTermination,
  type TerminationScope,
  type UndoTarget,
} from './_lib/avetablering'

export const config = { maxDuration: 120 }

const supabase = createClient(
  process.env.VITE_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parseScope(raw: unknown): TerminationScope | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Record<string, unknown>
  if (s.kind === 'contract' && typeof s.contractId === 'string' && UUID.test(s.contractId)) {
    return { kind: 'contract', contractId: s.contractId }
  }
  if (s.kind === 'site' && typeof s.contractId === 'string' && typeof s.siteCustomerId === 'string' && UUID.test(s.contractId) && UUID.test(s.siteCustomerId)) {
    return { kind: 'site', contractId: s.contractId, siteCustomerId: s.siteCustomerId }
  }
  if (s.kind === 'organization' && Array.isArray(s.customerIds)) {
    const ids = s.customerIds.filter((x): x is string => typeof x === 'string' && UUID.test(x))
    if (ids.length > 0 && ids.length <= 500) return { kind: 'organization', customerIds: ids }
  }
  return null
}

function parseUndo(raw: unknown): UndoTarget | null {
  if (!raw || typeof raw !== 'object') return null
  const u = raw as Record<string, unknown>
  if (typeof u.terminationId === 'string' && UUID.test(u.terminationId)) return { terminationId: u.terminationId }
  if (typeof u.contractId === 'string' && UUID.test(u.contractId)) {
    const site = typeof u.siteCustomerId === 'string' && UUID.test(u.siteCustomerId) ? u.siteCustomerId : null
    return { contractId: u.contractId, siteCustomerId: site }
  }
  if (typeof u.customerId === 'string' && UUID.test(u.customerId)) return { customerId: u.customerId }
  return null
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Bara POST' })
  const auth = await requireAuth(req, res, ['admin', 'koordinator'])
  if (!auth) return

  const { data: profile } = await supabase.from('profiles').select('display_name').eq('user_id', auth.userId).maybeSingle()
  const actor = {
    userId: auth.userId,
    name: (profile as { display_name?: string | null } | null)?.display_name ?? auth.email ?? null,
    isAdmin: auth.isAdmin,
  }

  const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {}) as Record<string, unknown>
  const action = body.action
  try {
    if (action === 'preview' || action === 'terminate') {
      const scope = parseScope(body.scope)
      if (!scope) return res.status(400).json({ error: 'Ogiltig uppsägning' })
      if (action === 'preview') {
        const plan = await planTermination(supabase, scope, { actor })
        return res.status(200).json({ plan })
      }
      const reason = typeof body.reason === 'string' ? body.reason.slice(0, 500) : null
      const result = await applyTermination(supabase, scope, { reason, actor })
      return res.status(200).json(result)
    }
    if (action === 'undo') {
      const target = parseUndo(body.undo)
      if (!target) return res.status(400).json({ error: 'Ogiltig ångra' })
      const result = await undoTermination(supabase, target, actor)
      return res.status(200).json(result)
    }
    if (action === 'undoCheck') {
      const target = parseUndo(body.undo)
      if (!target) return res.status(400).json({ error: 'Ogiltig ångra' })
      const check = await checkUndo(supabase, target)
      return res.status(200).json({ check })
    }
    return res.status(400).json({ error: 'Okänd åtgärd' })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Okänt fel'
    console.error('[avetablering]', action, message)
    return res.status(500).json({ error: message })
  }
}
