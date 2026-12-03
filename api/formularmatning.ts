// api/formularmatning.ts
// Anonym räkning av formulären och telefonklicken på nya begone.se (src/lib/matning.ts i repot begone-se).
// Säljprojektet docs/begone-se/salj/landningssida-rattor-2026-12, steg 1. Christian 2026-12-03: räknas även för
// besökare utan samtycke, utan cookies och utan personuppgifter.
//
// Varje anrop räknar upp ett antal per dag i formular_matning (RPC formular_matning_rakna). Ingen rad per besökare.
// Här läses aldrig IP-adress, user agent, cookies eller Referer, och inget sådant sparas, inte heller som hash.
// Hastighetsbegränsningen är därför gemensam för alla besökare (ingen nyckel per IP).
//
// Publik endpoint utan inloggning:
//   1. CORS: samma tillåtna ursprung som api/forfragan.ts och api/samtycke.ts (api/_lib/begoneSeCors.ts).
//   2. Högst 1 kB. Kroppen skickas som text/plain (ingen förfrågan i förväg) eller application/json.
//   3. Validering mot fasta listor: händelse, sida (bara sökväg), steg, fält, plats, formulärets plats, fel och enhet.
//      Okänt värde ger 400; inget fritt ifyllt kan sparas.
//   4. withinRateLimit med en gemensam nyckel (3 000 anrop per 10 min) mot översvämning.
//
// Anrop: POST { h, sida, steg?, falt?, plats?, form_plats?, fel?, enhet? } -> 204
// Fel: { fel: 'origin' | 'metod' | 'for_stor' | 'format' | 'validering' | 'rate_limited' | 'serverfel', falt? }

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { satsBegoneSeCors } from './_lib/begoneSeCors'
import { withinRateLimit } from './_lib/rateLimit'

export const config = { maxDuration: 10 }

const MAX_BYTES = 1024

export const HANDELSER = new Set([
  'form_visning', 'form_start', 'form_step', 'form_error', 'form_submit', 'form_submit_ok',
  'form_submit_fail', 'form_abandon', 'tel_click',
])
const STEG = new Set(['1', '1b', '2', '3'])
/** Formulärets fältnamn (Offertflode.astro). Aldrig värden. */
const FALT = new Set(['djur', 'kundtyp', 'foretag', 'postnummer', 'namn', 'telefon', 'epost', 'behov', 'verksamhet', 'bilder'])
const PLATSER = new Set(['header', 'bottenrad', 'hero', 'faq', 'avslut', 'formular', 'film', 'sidfot', 'ovrigt'])
const FORM_PLATSER = new Set(['hero', 'avslut', 'sida'])
const FEL = new Set(['nat', 'server', 'validering', 'for_manga'])
const ENHETER = new Set(['mobil', 'dator'])
/** Sajtens sökvägar: gemener, siffror, bindestreck, understreck och snedstreck. Ingen frågesträng eller ankare. */
const SIDA = /^\/[a-z0-9_\-/]{0,199}$/

let db: SupabaseClient | null = null
function supabase(): SupabaseClient {
  if (db) return db
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const nyckel = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
  if (!url || !nyckel) throw new Error('formularmatning: Supabase-miljön saknas')
  db = createClient(url, nyckel, { auth: { autoRefreshToken: false, persistSession: false } })
  return db
}

function lasKropp(req: VercelRequest): Record<string, unknown> | null {
  let b: unknown = req.body
  if (Buffer.isBuffer(b)) b = b.toString('utf8')
  if (typeof b === 'string') {
    if (b.length > MAX_BYTES) return null
    try {
      b = JSON.parse(b)
    } catch {
      return null
    }
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null
  return b as Record<string, unknown>
}

export class MatningsFel extends Error {
  constructor(public falt: string) {
    super(`validering:${falt}`)
  }
}

export interface MatningsRad {
  p_handelse: string
  p_sida: string
  p_steg: string
  p_falt: string
  p_plats: string
  p_form_plats: string
  p_fel: string
  p_enhet: string
}

/** Valfri kod ur en lista: saknas den blir den tom sträng, okänd ger fel. */
function kod(body: Record<string, unknown>, namn: string, tillatna: Set<string>): string {
  const v = body[namn]
  if (v == null || v === '') return ''
  if (typeof v !== 'string' || !tillatna.has(v)) throw new MatningsFel(namn)
  return v
}

/** Kontrollerar kroppen och översätter den till argumenten för formular_matning_rakna. Kastar MatningsFel. */
export function valideraMatning(body: Record<string, unknown>): MatningsRad {
  const h = typeof body.h === 'string' ? body.h : ''
  if (!HANDELSER.has(h)) throw new MatningsFel('h')
  const sida = typeof body.sida === 'string' ? body.sida.toLowerCase() : ''
  if (!SIDA.test(sida)) throw new MatningsFel('sida')
  // Bara de fält som hör till händelsen sparas, så att antalen inte splittras.
  const rad: MatningsRad = {
    p_handelse: h,
    p_sida: sida,
    p_steg: kod(body, 'steg', STEG),
    p_falt: h === 'form_error' ? kod(body, 'falt', FALT) : '',
    p_plats: h === 'tel_click' ? kod(body, 'plats', PLATSER) : '',
    p_form_plats: h === 'tel_click' || h === 'form_visning' ? '' : kod(body, 'form_plats', FORM_PLATSER),
    p_fel: h === 'form_submit_fail' ? kod(body, 'fel', FEL) : '',
    p_enhet: kod(body, 'enhet', ENHETER),
  }
  if (h === 'form_error' && !rad.p_falt) throw new MatningsFel('falt')
  if (h === 'tel_click' && !rad.p_plats) throw new MatningsFel('plats')
  return rad
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const tillaten = satsBegoneSeCors(req, res)
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(tillaten ? 204 : 403).end()
  if (!tillaten) return res.status(403).json({ fel: 'origin' })
  if (req.method !== 'POST') return res.status(405).json({ fel: 'metod' })

  const langd = Number(req.headers['content-length'] || 0)
  if (langd > MAX_BYTES) return res.status(413).json({ fel: 'for_stor' })
  const body = lasKropp(req)
  if (!body) return res.status(400).json({ fel: 'format' })

  let rad: MatningsRad
  try {
    rad = valideraMatning(body)
  } catch (e) {
    if (e instanceof MatningsFel) return res.status(400).json({ fel: 'validering', falt: e.falt })
    return res.status(400).json({ fel: 'format' })
  }

  // En gemensam gräns för alla besökare: ingen nyckel per IP, eftersom räkningen inte får använda IP-adressen.
  if (!(await withinRateLimit('formularmatning:alla', 3000, 600))) return res.status(429).json({ fel: 'rate_limited' })

  try {
    const { error } = await supabase().rpc('formular_matning_rakna', rad)
    if (error) {
      console.error('[formularmatning] kunde inte räkna', error.code)
      return res.status(500).json({ fel: 'serverfel' })
    }
    return res.status(204).end()
  } catch {
    console.error('[formularmatning] oväntat fel')
    return res.status(500).json({ fel: 'serverfel' })
  }
}
