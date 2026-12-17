// api/_lib/rapportUtskick.ts
// Gemensamt för rapportutskick till kunden (send-work-report och
// generate-inspection-report-pdf): mottagarlistan kontrolleras här, och efter ett
// lyckat utskick loggas mottagarna i rapport_utskick (för "Tidigare mottagare hos
// kunden") och som systemrad i ärendets Kommunikation.
// Loggningen får aldrig stoppa ett utskick som redan gått iväg, så fel bara varnas.

import { createClient } from '@supabase/supabase-js'

export const MAX_RAPPORTMOTTAGARE = 10

export type RapportKalla = 'private_cases' | 'business_cases' | 'cases'
export type Rapporttyp = 'sanering' | 'arende' | 'kontroll'

const EPOST = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/

const KOMMENTAR_TYP: Record<RapportKalla, 'private' | 'business' | 'contract'> = {
  private_cases: 'private',
  business_cases: 'business',
  cases: 'contract',
}

const RAPPORT_NAMN: Record<Rapporttyp, string> = {
  sanering: 'Saneringsrapport',
  arende: 'Ärenderapport',
  kontroll: 'Kontrollrapport',
}

/**
 * Mottagarlistan ur anropet: en lista (nytt) eller en enda adress (äldre anrop).
 * Trimmar, tar bort dubbletter (skiftlägesokänsligt) och kontrollerar varje adress.
 */
export function lasMottagare(lista: unknown, enda?: unknown): { mottagare: string[] } | { fel: string } {
  const ra: unknown[] = Array.isArray(lista) ? lista : (typeof enda === 'string' && enda.trim() ? [enda] : [])
  const sedda = new Set<string>()
  const mottagare: string[] = []
  for (const v of ra) {
    if (typeof v !== 'string') return { fel: 'Ogiltig e-postadress' }
    const adress = v.trim()
    if (!adress) continue
    if (!EPOST.test(adress)) return { fel: `Ogiltig e-postadress: ${adress}` }
    const nyckel = adress.toLowerCase()
    if (sedda.has(nyckel)) continue
    sedda.add(nyckel)
    mottagare.push(adress)
  }
  if (mottagare.length === 0) return { fel: 'Lägg till minst en mottagare' }
  if (mottagare.length > MAX_RAPPORTMOTTAGARE) return { fel: `Högst ${MAX_RAPPORTMOTTAGARE} mottagare per utskick` }
  return { mottagare }
}

export function arRapportKalla(v: unknown): v is RapportKalla {
  return v === 'private_cases' || v === 'business_cases' || v === 'cases'
}

/** case_type i rapporthookarna (private/business/contract) till tabellnamn */
export function kallaFranCaseType(caseType: unknown): RapportKalla {
  if (caseType === 'private') return 'private_cases'
  if (caseType === 'business') return 'business_cases'
  return 'cases'
}

/** Loggar ett lyckat utskick till kunden. Kastar aldrig. */
export async function loggaRapportUtskick(opt: {
  userId: string
  caseId: string | null | undefined
  kalla: RapportKalla
  rapporttyp: Rapporttyp
  mottagare: string[]
}): Promise<void> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const nyckel = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!opt.caseId || !url || !nyckel) {
    if (!opt.caseId) console.warn('[rapportUtskick] inget ärende-id, utskicket loggas inte')
    return
  }
  try {
    const supabase = createClient(url, nyckel, { auth: { persistSession: false } })
    const { data: profil } = await supabase
      .from('profiles')
      .select('id')
      .eq('user_id', opt.userId)
      .maybeSingle()
    const profileId: string | null = profil?.id ?? null

    const { error } = await supabase.from('rapport_utskick').insert({
      case_id: opt.caseId,
      case_kalla: opt.kalla,
      rapporttyp: opt.rapporttyp,
      mottagare: opt.mottagare,
      skickat_av: profileId,
    })
    if (error) console.warn('[rapportUtskick] kunde inte logga utskicket:', error.message)

    // Systemrad i ärendets Kommunikation (samma format som SMS-raderna)
    if (profileId) {
      const { error: kommentarFel } = await supabase.from('case_comments').insert({
        case_id: opt.caseId,
        case_type: KOMMENTAR_TYP[opt.kalla],
        author_id: profileId,
        author_name: 'System',
        author_role: 'admin',
        content: `${RAPPORT_NAMN[opt.rapporttyp]} skickad till ${opt.mottagare.join(', ')}`,
        is_system_comment: true,
        system_event_type: 'status_change',
        attachments: [],
        mentioned_user_ids: [],
        mentioned_roles: [],
        mentions_all: false,
      })
      if (kommentarFel) console.warn('[rapportUtskick] kunde inte skriva systemrad:', kommentarFel.message)
    }
  } catch (e) {
    console.warn('[rapportUtskick] loggningen misslyckades:', e instanceof Error ? e.message : e)
  }
}
