// api/cron/sync-scb-index.ts
// Daglig hämtning av Arbetskostnadsindex (AKI) från SCB:s öppna API till
// tabellen index_values, som underlag för prisjustering av avtal.
// Själva hämtningen bor i api/_lib/scbIndexSync.ts och delas med
// api/index/sync-now (knappen "Hämta från SCB nu").
//
// ?dry=1 hämtar och tolkar men skriver inget. Svaret visar antal rader och
// de tre senaste månaderna per serie. CRON_SECRET krävs även då.
//
// Fel i en serie stoppar inte nästa; körningen får då status 'partial'.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireCronSecret } from '../_lib/cronAuth'
import { withCronLog } from '../_lib/cronLogger'
import { runScbIndexSync } from '../_lib/scbIndexSync'

export const config = { maxDuration: 60 }

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  const dry = req.query.dry === '1' || req.query.dry === 'true'

  const result = await withCronLog('sync-scb-index', () => runScbIndexSync(supabase, { dry }))

  if (result.status === 'failed') {
    return res.status(500).json({ success: false, error: result.errorMessage, ...result.summary })
  }
  return res.status(200).json({ success: true, ...result.summary })
}
