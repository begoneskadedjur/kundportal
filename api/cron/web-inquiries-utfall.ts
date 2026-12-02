// api/cron/web-inquiries-utfall.ts
// Daglig cron för Leads (Webb): räknar om webbförfrågningarnas utfall och kontrollerar resultatet.
//
// 1. web_inquiries_berakna_utfall() räknar om kopplingar och status (vunnen när en faktura räknas
//    till förfrågan, bokad när kunden signerat eller är bokad framåt, förlorad när fristen gått ut).
//    Regeln står i supabase/migrations/20261203_web_inquiry_dubbletter_och_kontroll.sql och
//    20261203_web_inquiries_statusregel.sql. Bara service role får köra den.
// 2. web_inquiries_berakna_dubbletter() märker förfrågningar som har en annan förfrågan med samma
//    telefon, e-post eller person-/organisationsnummer inom 30 dagar före (web_inquiry_dubbletter).
//    Den nya web_inquiries_berakna_utfall() gör det själv; anropet här gör att dubbletterna räknas
//    om även innan den nya regeln är körd.
// 3. web_inquiries_kontroll() kontrollerar efter omräkningen: förlorade med signerad offert, vunna
//    utan faktura, bokade och förlorade med ärende som passerat planerat datum utan besök, och att
//    vunnet värde är detsamma i web_inquiry_statistik och marknad_utfall. Resultatet skrivs i
//    cron_runs.summary.kontroll. Avvikelser ger status partial, inte failed.
// Körs 05:30 UTC via Vercel Cron.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { withCronLog } from '../_lib/cronLogger'
import { requireCronSecret } from '../_lib/cronAuth'

export const config = { maxDuration: 60 }

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

interface Utfall {
  vunna: number
  forlorade: number
  kvar: number
}

interface Kontroll {
  forlorad_med_signerad_offert?: { antal: number }
  vunnen_utan_faktura?: { antal: number }
  bokad_arende_passerat_utan_besok?: { antal: number }
  vunnet_varde_lika?: { ok: boolean | null }
  [nyckel: string]: unknown
}

interface Sammanfattning {
  vunna: number
  forlorade: number
  kvar: number
  dubbletter?: number | null
  kontroll?: Kontroll | null
  avvikelser?: string[]
  meddelande?: string
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  const result = await withCronLog<Sammanfattning>('web-inquiries-utfall', async () => {
    const { data, error } = await supabase.rpc('web_inquiries_berakna_utfall')
    if (error) throw error
    const rad = (Array.isArray(data) ? data[0] : data) as Utfall | null
    const s: Sammanfattning = {
      vunna: rad?.vunna ?? 0,
      forlorade: rad?.forlorade ?? 0,
      kvar: rad?.kvar ?? 0,
    }

    const dubb = await supabase.rpc('web_inquiries_berakna_dubbletter')
    s.dubbletter = dubb.error ? null : (dubb.data as number)

    const kontroll = await supabase.rpc('web_inquiries_kontroll')
    if (kontroll.error) {
      s.meddelande = `Kontrollen kunde inte köras: ${kontroll.error.message}`
      return { status: 'partial', summary: s, errorMessage: s.meddelande }
    }
    const k = kontroll.data as Kontroll
    s.kontroll = k

    const avvikelser: string[] = []
    if ((k.forlorad_med_signerad_offert?.antal ?? 0) > 0) avvikelser.push('förlorad med signerad offert')
    if ((k.vunnen_utan_faktura?.antal ?? 0) > 0) avvikelser.push('vunnen utan faktura')
    if (k.vunnet_varde_lika?.ok === false) avvikelser.push('vunnet värde skiljer mellan statistiken och marknadssidan')
    if (avvikelser.length) {
      s.avvikelser = avvikelser
      return { status: 'partial', summary: s, errorMessage: `Kontrollen hittade: ${avvikelser.join(', ')}` }
    }
    return { status: 'success', summary: s }
  })

  if (result.status === 'failed') {
    return res.status(500).json({ success: false, error: result.errorMessage })
  }
  return res.status(200).json({ success: true, ...result.summary })
}
