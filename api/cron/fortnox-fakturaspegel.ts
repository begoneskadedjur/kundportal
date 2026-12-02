// api/cron/fortnox-fakturaspegel.ts
// Nattjobb för sidan Försäljning och marknad: speglar Fortnox-fakturor till fortnox_fakturor och
// klassar sedan om all försäljning med forsaljning_klassa(). Se api/_lib/fortnoxFakturaspegel.ts.
//
// Normalt: fakturor som är nya eller ändrade sedan förra körningen (Fortnox lastmodified, med tio
// minuters överlapp), bara detaljer för dem. Saknas vattenstämpel läses allt från 2026-02-02.
// ?fran=ÅÅÅÅ-MM-DD läser om alla fakturor från det fakturadatumet (vattenstämpeln rörs inte).
// Tidsgräns 240 s: hinns inte allt blir körningen 'partial' och svaret säger nasta_fran.
//
// Bara läsning i Fortnox. Körs 04:50 UTC via Vercel Cron, efter google-ads-statistik (04:30).

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { withCronLog } from '../_lib/cronLogger'
import { requireCronSecret } from '../_lib/cronAuth'
import { getValidAccessToken } from '../fortnox/refresh'
import { FORTNOX_HISTORIK_START, speglaFakturor, type Spegelresultat } from '../_lib/fortnoxFakturaspegel'

export const config = { maxDuration: 300 }

const OVERLAPP_MS = 10 * 60 * 1000
const TIDSGRANS_MS = 240 * 1000

const supabase = createClient(
  process.env.VITE_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!,
)

interface Sammanfattning {
  spegel?: Spegelresultat
  klassning?: unknown
  meddelande?: string
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  const begartFran = typeof req.query?.fran === 'string' ? req.query.fran : undefined
  if (begartFran !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(begartFran)) {
    return res.status(400).json({ success: false, error: 'fran ska vara ett datum ÅÅÅÅ-MM-DD' })
  }

  const result = await withCronLog<Sammanfattning>('fortnox-fakturaspegel', async () => {
    const s: Sammanfattning = {}
    const korningStart = new Date()

    const { data: lage, error: lageFel } = await supabase
      .from('fortnox_fakturaspegel_lage')
      .select('vattenstampel')
      .eq('id', 1)
      .maybeSingle()
    if (lageFel) {
      s.meddelande = `Kunde inte läsa spegelns läge: ${lageFel.message}`
      return { status: 'failed', summary: s, errorMessage: s.meddelande }
    }

    let fran = begartFran
    let sedan: Date | undefined
    if (!fran) {
      if (lage?.vattenstampel) sedan = new Date(new Date(lage.vattenstampel).getTime() - OVERLAPP_MS)
      else fran = FORTNOX_HISTORIK_START
    }

    try {
      const token = await getValidAccessToken()
      s.spegel = await speglaFakturor({ supabase, token, fran, sedan, tidsgransMs: TIDSGRANS_MS })
    } catch (err) {
      s.meddelande = err instanceof Error ? err.message : String(err)
      await supabase
        .from('fortnox_fakturaspegel_lage')
        .update({ senaste_korning: korningStart.toISOString(), senaste_lage: 'failed', senaste_fel: s.meddelande, uppdaterad_at: new Date().toISOString() })
        .eq('id', 1)
      return { status: 'failed', summary: s, errorMessage: s.meddelande }
    }

    // Vattenstämpeln flyttas bara när en vanlig körning hann klart.
    const uppdatering: Record<string, unknown> = {
      senaste_korning: korningStart.toISOString(),
      senaste_lage: s.spegel.klar ? 'success' : 'partial',
      senaste_fel: null,
      uppdaterad_at: new Date().toISOString(),
    }
    if (s.spegel.klar && !begartFran) uppdatering.vattenstampel = korningStart.toISOString()
    await supabase.from('fortnox_fakturaspegel_lage').update(uppdatering).eq('id', 1)

    const klass = await supabase.rpc('forsaljning_klassa')
    if (klass.error) {
      s.meddelande = `Spegeln klar men klassningen misslyckades: ${klass.error.message}`
      return { status: 'failed', summary: s, errorMessage: s.meddelande }
    }
    s.klassning = klass.data

    if (!s.spegel.klar) {
      s.meddelande = `Tidsgränsen nåddes. Fortsätt med ?fran=${s.spegel.nasta_fran}`
      return { status: 'partial', summary: s, errorMessage: s.meddelande }
    }
    return { status: 'success', summary: s }
  })

  return res
    .status(result.status === 'failed' ? 500 : 200)
    .json({ success: result.status !== 'failed', ...result.summary, error: result.errorMessage })
}
