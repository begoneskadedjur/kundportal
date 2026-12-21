// api/cron/fortnox-skapa-portalfakturor.ts
// Nattsteg (kundkort 3, etapp 3, ändrad 2026-12-21): Fortnox-fakturor som skickats direkt i Fortnox
// för kunder i portalen och som saknas i invoices blir vanliga portalfakturor. Regeln:
// src/shared/fortnoxFakturaSkapare.ts, läsning och skrivning: api/_lib/fortnoxFakturaSkapare.ts.
//
// Schemalagt i vercel.json 05:20 UTC, efter fakturaspegeln (04:50 UTC). Christian sa ja 2026-12-21.
// Skriver alltid, utom när miljövariabeln FORTNOX_SKAPA_PORTALFAKTUROR = 'off' (nödbroms) eller
// med ?torr=1; då körs bara förslagen och svaret visar sammanfattningen.
// Förslag med hög osäkerhet skrivs aldrig av nattsteget; de syns i svaret och i cron_runs.
//
// Bara GET i Fortnox. Inga kundnamn i svaret eller loggen.

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { withCronLog } from '../_lib/cronLogger'
import { requireCronSecret } from '../_lib/cronAuth'
import { getValidAccessToken } from '../fortnox/refresh'
import { skapaFortnoxLasare } from '../_lib/fortnoxFakturaspegel'
import { foreslaPortalfakturor, skrivPortalfakturor, type Skrivresultat } from '../_lib/fortnoxFakturaSkapare'

export const config = { maxDuration: 300 }

const supabase = createClient(
  process.env.VITE_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!,
)

interface Sammanfattning {
  torr: boolean
  saknade: number
  skapa: number
  koppla_utkast: number
  hoppa_over: number
  hog_osakerhet: number[]
  utkast: { fortnox: number; utkast: string | null }[]
  skrivna?: { skapade: number; fanns_redan: number; fel: { fortnox: number; fel?: string }[] }
  meddelande?: string
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return

  const torr = process.env.FORTNOX_SKAPA_PORTALFAKTUROR === 'off' || req.query?.torr === '1' || req.query?.torr === 'true'

  const result = await withCronLog<Sammanfattning>('fortnox-skapa-portalfakturor', async () => {
    const { forslag } = await foreslaPortalfakturor(supabase)
    const s: Sammanfattning = {
      torr,
      saknade: forslag.length,
      skapa: forslag.filter((f) => f.atgard === 'skapa').length,
      koppla_utkast: forslag.filter((f) => f.atgard === 'koppla_utkast').length,
      hoppa_over: forslag.filter((f) => f.atgard === 'hoppa_over').length,
      hog_osakerhet: forslag.filter((f) => f.osakerhet === 'hog').map((f) => f.dokumentnummer),
      utkast: forslag.filter((f) => f.atgard === 'koppla_utkast').map((f) => ({ fortnox: f.dokumentnummer, utkast: f.utkast })),
    }
    if (torr) return { status: 'success', summary: s }

    const lasare = skapaFortnoxLasare(await getValidAccessToken())
    const ut: Skrivresultat[] = await skrivPortalfakturor(supabase, forslag, { lasare })
    const fel = ut.filter((r) => r.utfall === 'fel')
    s.skrivna = {
      skapade: ut.filter((r) => r.utfall === 'skapad').length,
      fanns_redan: ut.filter((r) => r.utfall === 'finns_redan').length,
      fel: fel.map((r) => ({ fortnox: r.dokumentnummer, fel: r.fel })),
    }
    if (fel.length > 0) {
      s.meddelande = `${fel.length} fakturor kunde inte skapas`
      return { status: 'partial', summary: s, errorMessage: s.meddelande }
    }
    return { status: 'success', summary: s }
  })

  return res
    .status(result.status === 'failed' ? 500 : 200)
    .json({ success: result.status !== 'failed', ...result.summary, error: result.errorMessage })
}
