// api/cron/avtalsavstamning.ts
// Dagligt mejl: stämmer avtalen, portalens fakturor och Fortnox överens, och
// gick nattens jobb klart? Körs 06:50 UTC, efter alla nattjobb.
//
// Mejlet går varje dag, även när allt stämmer. Uteblir det är det i sig ett
// tecken på fel. Kan avstämningen inte räknas (databasen svarar inte) går ett
// mejl om det; därför läses mottagaren ur miljön och inte ur databasen.
//
// ?dry=1 skickar inget och skriver inget, svaret visar mejlet.
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireCronSecret } from '../_lib/cronAuth'
import { withCronLog, type CronRunResult } from '../_lib/cronLogger'
import { lasAvstamning } from '../_lib/avtalsavstamning'
import { baseTemplate } from '../email-templates'
import { avstamningsMejl } from '../../src/shared/avtalsavstamning'

export const config = { maxDuration: 120 }

const JOBB = 'avtalsavstamning'
const APP_URL = process.env.VITE_APP_URL || 'https://kundportal.vercel.app'
const LANK = `${APP_URL}/admin/avstamning`
/** Flera adresser: kommatecken */
const MOTTAGARE = (process.env.AVSTAMNING_EPOST || 'christian.karlsson@begone.se').split(',').map((s) => s.trim()).filter(Boolean)

const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY!)

async function skicka(amne: string, html: string, text: string): Promise<void> {
  if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY saknas')
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'BeGone Kundportal <noreply@begone.se>', to: MOTTAGARE, subject: amne, html: baseTemplate(html, amne), text }),
  })
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`)
}

type Summering = { avvikelser?: number; nya?: number; nycklar?: string[]; amne?: string; text?: string }

async function kor(dry: boolean): Promise<CronRunResult<Summering>> {
  let a: Awaited<ReturnType<typeof lasAvstamning>>
  let tidigare = new Set<string>()
  try {
    a = await lasAvstamning(db)
    const { data, error } = await db.from('cron_runs').select('summary').eq('job_name', JOBB).eq('status', 'success').order('started_at', { ascending: false }).limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    tidigare = new Set(((data as { summary?: Summering } | null)?.summary?.nycklar) ?? [])
  } catch (err) {
    const fel = err instanceof Error ? err.message : String(err)
    if (!dry) {
      const s = `Dagens avstämning av avtalsfaktureringen kunde inte räknas: ${fel}. Kontrollera att portalen svarar och öppna avstämningen.`
      await skicka('Avtalsfakturering: avstämningen kunde inte köras', `<p>${s.replace(/</g, '&lt;')}</p><p><a href="${LANK}">Öppna avstämningen</a></p>`, `${s}\n${LANK}`)
    }
    return { status: 'failed', summary: {}, errorMessage: fel }
  }
  const mejl = avstamningsMejl({ avvikelser: a.avvikelser, tidigare, avtal: a.avtal, lank: LANK })
  if (!dry) await skicka(mejl.amne, mejl.html, mejl.text)
  return {
    status: 'success',
    summary: {
      avvikelser: a.avvikelser.length,
      nya: a.avvikelser.filter((x) => !tidigare.has(x.nyckel)).length,
      nycklar: a.avvikelser.map((x) => x.nyckel),
      amne: mejl.amne,
      ...(dry ? { text: mejl.text } : {}),
    },
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!requireCronSecret(req, res)) return
  const dry = req.query.dry === '1'
  const r = dry ? await kor(true) : await withCronLog<Summering>(JOBB, () => kor(false))
  return res.status(r.status === 'failed' ? 500 : 200).json({ success: r.status !== 'failed', ...r.summary, error: r.errorMessage })
}
