// api/index/sync-now.ts
// "Hämta från SCB nu" på indexsidan: samma hämtning som cron-jobbet
// api/cron/sync-scb-index (api/_lib/scbIndexSync.ts), startad av en inloggad
// admin eller koordinator. Svarar med samma summering som cron-jobbet.
// Körningen loggas i cron_runs som 'sync-scb-index-manual'.
//
// POST, Authorization: Bearer <Supabase-JWT>. ?dry=1 hämtar utan att skriva.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireAuth } from '../_lib/auth'
import { withCronLog } from '../_lib/cronLogger'
import { runScbIndexSync } from '../_lib/scbIndexSync'

export const config = { maxDuration: 60 }

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Bara POST' })
  }
  const auth = await requireAuth(req, res, ['admin', 'koordinator'])
  if (!auth) return

  const dry = req.query.dry === '1' || req.query.dry === 'true'
  const result = await withCronLog('sync-scb-index-manual', () => runScbIndexSync(supabase, { dry }))

  if (result.status === 'failed') {
    return res.status(500).json({ success: false, error: result.errorMessage, ...result.summary })
  }
  return res.status(200).json({ success: true, ...result.summary })
}
