// api/avtalsavstamning.ts - Avstämningen av avtalsfaktureringen, räknad nu.
// GET, admin och koordinator. Bara läsning. Spegeln av Fortnox läses med
// service role, därför en endpoint och inte ett anrop från webben.
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireAuth } from './_lib/auth'
import { lasAvstamning } from './_lib/avtalsavstamning'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const auth = await requireAuth(req, res, ['admin', 'koordinator'])
  if (!auth) return
  try {
    const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY!)
    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json(await lasAvstamning(db))
  } catch (err) {
    console.error('Avstämningen misslyckades:', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Avstämningen kunde inte räknas' })
  }
}
