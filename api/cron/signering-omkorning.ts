// api/cron/signering-omkorning.ts
// Kör om signeringar som inte gick klart, varje timme (minut 25). Reglerna står
// i api/_lib/signeringOmkorning.ts. ?dry=1 provkör utan att skriva något.
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireCronSecret } from '../_lib/cronAuth'
import { withCronLog, type CronRunResult } from '../_lib/cronLogger'
import { korOmSigneringar } from '../_lib/signeringOmkorning'

export const config = { maxDuration: 300 }

const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY!)
type Summering = Awaited<ReturnType<typeof korOmSigneringar>>

async function kor(dry: boolean): Promise<CronRunResult<Summering>> {
  const s = await korOmSigneringar(db, dry)
  return s.fel.length > 0
    ? { status: 'partial', summary: s, errorMessage: `${s.fel.length} ${s.fel.length === 1 ? 'signering' : 'signeringar'} gick inte att köra om` }
    : { status: 'success', summary: s }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return
  if (req.query.dry === '1') {
    try {
      return res.status(200).json(await kor(true))
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : String(err) })
    }
  }
  const r = await withCronLog<Summering>('signering-omkorning', () => kor(false))
  return res.status(r.status === 'failed' ? 500 : 200).json({ success: r.status !== 'failed', ...r.summary, error: r.errorMessage })
}
