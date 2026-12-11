// api/send-sms.ts - Kund-SMS via ClickSend
//
// Två lägen:
//
// 1. Ärendeläge (nytt): POST { caseId, caseKalla, templateSlug, tidslage, forhandsvisa? }
//    Servern hämtar ärendet med service key och bygger texten med
//    src/shared/smsText.ts. forhandsvisa=true returnerar { text, till, namn }
//    utan att skicka; då får klienten skicka med osparade värden
//    (start, slut, kontaktnamn, telefon, tekniker) så att förhandsvisningen visar det som
//    gäller efter sparning. Vid riktigt utskick används bara databasens värden.
//    Behörighet: admin och koordinator alla ärenden, tekniker bara egna
//    (primär/sekundär/tertiär). Samma ärende + mall + text inom 5 minuter
//    skickas inte igen. Efter utskick skrivs en systemrad i ärendets
//    Kommunikation.
//
// 2. Gamla läget: POST { to, templateSlug, variables } eller { to, body }
//    (CreateCaseModal). Bara admin och koordinator.
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireAuth } from './_lib/auth'
import {
  byggSmsVariabler,
  fyllMall,
  formatSvensktNummer,
  arMobilnummer,
  type SmsCaseKalla,
  type SmsTidslage
} from '../src/shared/smsText'

const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!
const CLICKSEND_USERNAME = process.env.CLICKSEND_USERNAME!
const CLICKSEND_API_KEY = process.env.CLICKSEND_API_KEY!

const DUBBLETT_FONSTER_MS = 5 * 60 * 1000
const KALLOR: SmsCaseKalla[] = ['private_cases', 'business_cases', 'cases']
const KOMMENTAR_TYP: Record<SmsCaseKalla, 'private' | 'business' | 'contract'> = {
  private_cases: 'private',
  business_cases: 'business',
  cases: 'contract'
}

interface Avsandare {
  profileId: string | null
  technicianId: string | null
  arPersonal: boolean
  arTekniker: boolean
}

interface ArendeUnderlag {
  arendenummer: string
  kontaktnamn: string
  telefon: string
  tekniker: string
  start: string | null
  slut: string | null
  adress: string
  skadedjur: string
  teknikerIds: (string | null)[]
}

function adressText(adress: unknown): string {
  if (!adress) return ''
  if (typeof adress === 'object') {
    const a = adress as { formatted_address?: string }
    return a.formatted_address || ''
  }
  if (typeof adress === 'string') {
    try {
      const p = JSON.parse(adress)
      return p?.formatted_address || adress
    } catch {
      return adress
    }
  }
  return ''
}

async function hamtaAvsandare(supabase: SupabaseClient, userId: string): Promise<Avsandare> {
  const { data } = await supabase
    .from('profiles')
    .select('id, role, is_admin, extra_roles, technician_id')
    .eq('user_id', userId)
    .maybeSingle()
  const roller = new Set<string>()
  if (data?.role) roller.add(data.role)
  if (data?.is_admin) roller.add('admin')
  for (const r of (data?.extra_roles as string[] | null) || []) roller.add(r)
  return {
    profileId: data?.id ?? null,
    technicianId: data?.technician_id ?? null,
    arPersonal: roller.has('admin') || roller.has('koordinator'),
    arTekniker: roller.has('technician')
  }
}

async function hamtaArende(
  supabase: SupabaseClient,
  kalla: SmsCaseKalla,
  caseId: string
): Promise<ArendeUnderlag | null> {
  if (kalla === 'cases') {
    const { data, error } = await supabase
      .from('cases')
      .select('id, case_number, title, contact_person, contact_phone, scheduled_start, scheduled_end, address, pest_type, primary_technician_id, primary_technician_name, secondary_technician_id, tertiary_technician_id, customer:customers(contact_person, contact_phone)')
      .eq('id', caseId)
      .maybeSingle()
    if (error || !data) return null
    const kund = (Array.isArray(data.customer) ? data.customer[0] : data.customer) as
      { contact_person?: string | null; contact_phone?: string | null } | null
    const egetNummer = (data.contact_phone || '').trim()
    return {
      arendenummer: data.case_number || data.title || '',
      // Faller numret tillbaka på kunden följer namnet med, annars hälsar
      // SMS:et på fel person
      kontaktnamn: egetNummer ? (data.contact_person || '') : (kund?.contact_person || data.contact_person || ''),
      telefon: egetNummer || (kund?.contact_phone || '').trim(),
      tekniker: data.primary_technician_name || '',
      start: data.scheduled_start,
      slut: data.scheduled_end,
      adress: adressText(data.address),
      skadedjur: data.pest_type || '',
      teknikerIds: [data.primary_technician_id, data.secondary_technician_id, data.tertiary_technician_id]
    }
  }

  const { data, error } = await supabase
    .from(kalla)
    .select('id, case_number, title, kontaktperson, telefon_kontaktperson, start_date, due_date, adress, skadedjur, primary_assignee_id, primary_assignee_name, secondary_assignee_id, tertiary_assignee_id')
    .eq('id', caseId)
    .maybeSingle()
  if (error || !data) return null
  return {
    arendenummer: data.case_number || data.title || '',
    kontaktnamn: data.kontaktperson || '',
    telefon: (data.telefon_kontaktperson || '').trim(),
    tekniker: data.primary_assignee_name || '',
    start: data.start_date,
    slut: data.due_date,
    adress: adressText(data.adress),
    skadedjur: data.skadedjur || '',
    teknikerIds: [data.primary_assignee_id, data.secondary_assignee_id, data.tertiary_assignee_id]
  }
}

async function hamtaMall(supabase: SupabaseClient, slug: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('sms_templates')
    .select('body')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()
  if (error || !data) return null
  return data.body as string
}

async function skickaViaClickSend(till: string, text: string): Promise<{ ok: boolean; fel?: string }> {
  const svar = await fetch('https://rest.clicksend.com/v3/sms/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Basic ' + Buffer.from(`${CLICKSEND_USERNAME}:${CLICKSEND_API_KEY}`).toString('base64')
    },
    body: JSON.stringify({
      messages: [{ source: 'begone-kundportal', from: 'Begone', body: text, to: till }]
    })
  })
  const resultat = await svar.json().catch(() => null)
  if (resultat?.response_code === 'SUCCESS') return { ok: true }
  return { ok: false, fel: resultat ? JSON.stringify(resultat).slice(0, 500) : `HTTP ${svar.status}` }
}

async function loggaSms(
  supabase: SupabaseClient,
  rad: {
    case_id: string | null
    case_kalla: SmsCaseKalla | null
    template_slug: string | null
    till_nummer: string
    text: string
    skickat_av: string | null
    status: 'sent' | 'failed' | 'skipped_duplicate'
    fel?: string | null
  }
): Promise<void> {
  const { error } = await supabase.from('sms_log').insert({ ...rad, fel: rad.fel ?? null })
  if (error) console.warn('[send-sms] kunde inte logga i sms_log:', error.message)
}

// ─── Ärendeläget ─────────────────────────────────────────────────────────────

async function arendeLage(req: VercelRequest, res: VercelResponse) {
  const auth = await requireAuth(req, res, ['admin', 'koordinator', 'technician'])
  if (!auth) return

  const {
    caseId,
    caseKalla,
    templateSlug,
    tidslage,
    forhandsvisa,
    start: startOverride,
    slut: slutOverride,
    kontaktnamn: namnOverride,
    telefon: telefonOverride,
    tekniker: teknikerOverride
  } = req.body || {}

  if (typeof caseId !== 'string' || !caseId) return res.status(400).json({ error: 'caseId saknas' })
  if (!KALLOR.includes(caseKalla)) return res.status(400).json({ error: 'Okänd caseKalla' })
  if (typeof templateSlug !== 'string' || !templateSlug) return res.status(400).json({ error: 'templateSlug saknas' })
  if (tidslage !== 'klockslag' && tidslage !== 'tidsspann') {
    return res.status(400).json({ error: "tidslage ska vara 'klockslag' eller 'tidsspann'" })
  }
  const kalla = caseKalla as SmsCaseKalla
  const lage = tidslage as SmsTidslage
  const baraForhandsvisa = forhandsvisa === true

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  })

  const avsandare = await hamtaAvsandare(supabase, auth.userId)
  const arende = await hamtaArende(supabase, kalla, caseId)
  if (!arende) return res.status(404).json({ error: 'Ärendet hittades inte' })

  if (!avsandare.arPersonal) {
    const egen = avsandare.arTekniker && avsandare.technicianId &&
      arende.teknikerIds.includes(avsandare.technicianId)
    if (!egen) return res.status(403).json({ error: 'Behörighet saknas för ärendet' })
  }

  // Osparade värden gäller bara förhandsvisningen
  let start = arende.start
  let slut = arende.slut
  let kontaktnamn = arende.kontaktnamn
  let telefon = arende.telefon
  let tekniker = arende.tekniker
  if (baraForhandsvisa) {
    if (typeof startOverride === 'string' || startOverride === null) start = startOverride
    if (typeof slutOverride === 'string' || slutOverride === null) slut = slutOverride
    if (typeof namnOverride === 'string') kontaktnamn = namnOverride
    if (typeof telefonOverride === 'string' && telefonOverride.trim()) telefon = telefonOverride.trim()
    if (typeof teknikerOverride === 'string' && teknikerOverride.trim()) tekniker = teknikerOverride.trim()
  }

  const mall = await hamtaMall(supabase, templateSlug)
  if (!mall) return res.status(404).json({ error: `Mall '${templateSlug}' hittades inte` })

  const text = start
    ? fyllMall(mall, byggSmsVariabler({
        kontaktnamn,
        tekniker,
        start,
        slut,
        tidslage: lage,
        arendenummer: arende.arendenummer,
        adress: arende.adress,
        skadedjur: arende.skadedjur
      }))
    : ''

  if (baraForhandsvisa) {
    return res.status(200).json({
      text,
      till: telefon,
      namn: kontaktnamn,
      mobil: arMobilnummer(telefon)
    })
  }

  if (!start) return res.status(400).json({ error: 'Ärendet saknar bokad tid' })
  if (!telefon) return res.status(400).json({ error: 'Inget mobilnummer på ärendet' })
  if (!arMobilnummer(telefon)) return res.status(400).json({ error: `${telefon} är inte ett mobilnummer` })

  const till = formatSvensktNummer(telefon)

  // Dubblettskydd: samma ärende, mall och text inom 5 minuter
  const sedan = new Date(Date.now() - DUBBLETT_FONSTER_MS).toISOString()
  const { data: tidigare } = await supabase
    .from('sms_log')
    .select('id')
    .eq('case_id', caseId)
    .eq('template_slug', templateSlug)
    .eq('text', text)
    .eq('status', 'sent')
    .gte('created_at', sedan)
    .limit(1)
  if (tidigare && tidigare.length > 0) {
    await loggaSms(supabase, {
      case_id: caseId, case_kalla: kalla, template_slug: templateSlug,
      till_nummer: till, text, skickat_av: avsandare.profileId, status: 'skipped_duplicate'
    })
    return res.status(200).json({ ok: true, skickat: false, orsak: 'Samma SMS skickades för mindre än 5 minuter sedan', text, till: telefon, namn: kontaktnamn })
  }

  let resultat: { ok: boolean; fel?: string }
  try {
    resultat = await skickaViaClickSend(till, text)
  } catch (e: unknown) {
    resultat = { ok: false, fel: e instanceof Error ? e.message : String(e) }
  }

  await loggaSms(supabase, {
    case_id: caseId, case_kalla: kalla, template_slug: templateSlug,
    till_nummer: till, text, skickat_av: avsandare.profileId,
    status: resultat.ok ? 'sent' : 'failed', fel: resultat.fel ?? null
  })

  if (!resultat.ok) {
    console.error('[send-sms] ClickSend-fel:', resultat.fel)
    return res.status(502).json({ error: 'Kunde inte skicka SMS' })
  }

  // Systemrad i ärendets Kommunikation (samma format som createSystemComment)
  if (avsandare.profileId) {
    const { error: kommentarFel } = await supabase.from('case_comments').insert({
      case_id: caseId,
      case_type: KOMMENTAR_TYP[kalla],
      author_id: avsandare.profileId,
      author_name: 'System',
      author_role: 'admin',
      content: `SMS till ${kontaktnamn || 'kunden'}, ${telefon}: "${text}"`,
      is_system_comment: true,
      system_event_type: 'status_change',
      attachments: [],
      mentioned_user_ids: [],
      mentioned_roles: [],
      mentions_all: false
    })
    if (kommentarFel) console.warn('[send-sms] kunde inte skriva systemrad:', kommentarFel.message)
  }

  return res.status(200).json({ ok: true, skickat: true, text, till: telefon, namn: kontaktnamn })
}

// ─── Gamla läget (CreateCaseModal) ───────────────────────────────────────────

async function gamlaLaget(req: VercelRequest, res: VercelResponse) {
  // SMS kostar pengar per utskick - endast personal får skicka
  const auth = await requireAuth(req, res, ['admin', 'koordinator'])
  if (!auth) return

  const { to, templateSlug, variables, body: directBody } = req.body || {}
  if (!to) return res.status(400).json({ error: 'Telefonnummer saknas' })

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  })

  let messageBody: string
  if (templateSlug) {
    const mall = await hamtaMall(supabase, templateSlug)
    if (!mall) return res.status(404).json({ error: `Mall '${templateSlug}' hittades inte` })

    // Bokningsmallarna använder {{tidpunkt}} och {{arendenummer}}, som gamla
    // anropare inte skickar. Härled tidpunkten ur tid/starttid/sluttid och
    // stryk ärendedelen när numret saknas, så att texten inte blir trasig.
    const vars: Record<string, string> = { ...(variables || {}) }
    const punkt = (s: string | undefined) => (s || '').replace(':', '.')
    if (!vars.tidpunkt) {
      if (templateSlug === 'booking_timespan' && vars.starttid && vars.sluttid) {
        vars.tidpunkt = `mellan kl ${punkt(vars.starttid)} och ${punkt(vars.sluttid)}`
      } else if (vars.tid || vars.starttid) {
        vars.tidpunkt = `kl ${punkt(vars.tid || vars.starttid)}`
      }
    }
    let mallText = mall
    if (!vars.arendenummer) mallText = mallText.replace(/,? ?ärende \{\{arendenummer\}\}/g, '')
    messageBody = fyllMall(mallText, vars)
  } else if (directBody) {
    messageBody = String(directBody)
  } else {
    return res.status(400).json({ error: 'Ange templateSlug eller body' })
  }

  const till = formatSvensktNummer(String(to))
  const avsandare = await hamtaAvsandare(supabase, auth.userId)
  const resultat = await skickaViaClickSend(till, messageBody)
  await loggaSms(supabase, {
    case_id: null, case_kalla: null, template_slug: templateSlug || null,
    till_nummer: till, text: messageBody, skickat_av: avsandare.profileId,
    status: resultat.ok ? 'sent' : 'failed', fel: resultat.fel ?? null
  })

  if (resultat.ok) {
    console.log('SMS skickat')
    return res.status(200).json({ success: true, message: 'SMS skickat' })
  }
  console.error('ClickSend error:', resultat.fel)
  return res.status(500).json({ error: 'Kunde inte skicka SMS' })
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    if (req.body && typeof req.body === 'object' && 'caseId' in req.body) {
      return await arendeLage(req, res)
    }
    return await gamlaLaget(req, res)
  } catch (error: unknown) {
    console.error('SMS API error:', error)
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Okänt fel' })
  }
}
