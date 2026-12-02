// api/cron/ads-atgarder.ts
// Nattjobb för sidan Försäljning och marknad, fliken Åtgärder (Google Ads).
//
// 1. ads_uppfoljning_berakna() fyller uppföljningen dag 14 och dag 28 för de genomförda ändringarna
//    i ads_andringar ur google_ads_kampanj_dag, google_ads_konvertering_dag och portalens förfrågningar.
// 2. ads_forslag_regler() skapar nya förslag i ads_forslag ur två regler (sökterm över 1 000 kr på
//    28 dagar utan förfrågan, kampanj som tappar över 15 procent visningsandel på budget med bättre
//    intäkt per annonskrona än kontot), utan dubbletter, och tar tillbaka förslag vars vänta-datum
//    passerat.
//
// Jobbet läser bara databasen. Det anropar aldrig Google Ads och ändrar ingenting i kontot.
// Logiken bor i supabase/migrations/20261203_ads_atgarder.sql (bara service role får köra funktionerna).
// Körs 06:00 UTC via Vercel Cron, efter google-ads-statistik (04:30) och web-inquiries-utfall (05:30).

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { withCronLog } from '../_lib/cronLogger'
import { requireCronSecret } from '../_lib/cronAuth'

export const config = { maxDuration: 60 }

const supabase = createClient(
  process.env.VITE_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!,
)

interface Sammanfattning {
  uppfoljning?: unknown
  regler?: unknown
  meddelande?: string
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  const result = await withCronLog<Sammanfattning>('ads-atgarder', async () => {
    const s: Sammanfattning = {}

    const upp = await supabase.rpc('ads_uppfoljning_berakna')
    if (upp.error) {
      s.meddelande = `Uppföljningen kunde inte räknas: ${upp.error.message}`
      return { status: 'failed', summary: s, errorMessage: s.meddelande }
    }
    s.uppfoljning = upp.data

    const regler = await supabase.rpc('ads_forslag_regler')
    if (regler.error) {
      s.meddelande = `Reglerna för nya förslag kunde inte köras: ${regler.error.message}`
      return { status: 'partial', summary: s, errorMessage: s.meddelande }
    }
    s.regler = regler.data
    return { status: 'success', summary: s }
  })

  return res
    .status(result.status === 'failed' ? 500 : 200)
    .json({ success: result.status !== 'failed', ...result.summary, error: result.errorMessage })
}
