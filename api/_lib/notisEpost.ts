// api/_lib/notisEpost.ts
// Skickar e-post för notiser som köats med email_status = 'pending'.
//
// Notisen skapas av public.notis_skapa() (direkt, via RPC skapa_notis eller
// från databastriggers). Funktionen sätter 'pending' när personen valt e-post
// för typen på Mitt konto. Körs från cronet send-booking-notifications
// (var 5:e minut), så ingen egen cron behövs.

import type { SupabaseClient } from '@supabase/supabase-js'
import { baseTemplate } from '../email-templates'

const RESEND_API_KEY = process.env.RESEND_API_KEY
const APP_URL = process.env.VITE_APP_URL || 'https://kundportal.vercel.app'
const MAX_ATTEMPTS = 5
const BATCH_LIMIT = 200

type NotisRad = {
  id: string
  recipient_id: string
  type: string | null
  title: string
  preview: string | null
  case_title: string | null
  sender_name: string | null
  email_attempts: number
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function bygg(namn: string, rad: NotisRad, typEtikett: string | null): { subject: string; html: string } {
  const subject = rad.title
  const content = `
    <h2 style="margin: 0 0 8px; font-size: 18px; color: #1e293b;">Hej ${escapeHtml(namn)}!</h2>
    <p style="margin: 0 0 16px; font-size: 15px; color: #1e293b; font-weight: 600;">${escapeHtml(rad.title)}</p>
    ${rad.case_title ? `<p style="margin: 0 0 8px; font-size: 14px; color: #475569;">${escapeHtml(rad.case_title)}</p>` : ''}
    ${rad.preview ? `<p style="margin: 0 0 16px; font-size: 14px; color: #475569; white-space: pre-line;">${escapeHtml(rad.preview)}</p>` : ''}
    ${rad.sender_name ? `<p style="margin: 0 0 16px; font-size: 13px; color: #64748b;">Från ${escapeHtml(rad.sender_name)}</p>` : ''}
    <p style="margin: 16px 0 0; font-size: 14px;">
      <a href="${APP_URL}" style="color: #0f766e; text-decoration: underline;">Öppna portalen</a>
      och klicka på klockan för att gå vidare.
    </p>
    <p style="margin: 24px 0 0; font-size: 12px; color: #64748b;">
      Du får det här mejlet för att du valt e-post för ${typEtikett ? `"${escapeHtml(typEtikett)}"` : 'den här notisen'}.
      Du kan ändra det under Mitt konto i portalen.
    </p>`
  return { subject, html: baseTemplate(content, subject) }
}

async function skicka(to: string, subject: string, html: string): Promise<void> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: 'BeGone Kundportal <noreply@begone.se>', to: [to], subject, html }),
  })
  if (!response.ok) {
    throw new Error(`Resend ${response.status}: ${await response.text()}`)
  }
}

export async function skickaVantandeNotisMejl(
  supabase: SupabaseClient
): Promise<{ skickade: number; fel: number }> {
  if (!RESEND_API_KEY) return { skickade: 0, fel: 0 }

  const { data, error } = await supabase
    .from('notifications')
    .select('id, recipient_id, type, title, preview, case_title, sender_name, email_attempts')
    .eq('email_status', 'pending')
    .order('created_at', { ascending: true })
    .limit(BATCH_LIMIT)
  if (error) throw new Error(`Notismejl: ${error.message}`)
  const rader = (data ?? []) as NotisRad[]
  if (rader.length === 0) return { skickade: 0, fel: 0 }

  const mottagarIds = [...new Set(rader.map(r => r.recipient_id))]
  const { data: profiler } = await supabase
    .from('profiles')
    .select('id, email, display_name')
    .in('id', mottagarIds)
  const profilPerId = new Map((profiler ?? []).map(p => [p.id as string, p as { id: string; email: string | null; display_name: string | null }]))

  const typKeys = [...new Set(rader.map(r => r.type).filter((t): t is string => !!t))]
  const { data: typer } = typKeys.length
    ? await supabase.from('notification_types').select('key, etikett').in('key', typKeys)
    : { data: [] as Array<{ key: string; etikett: string }> }
  const etikettPerTyp = new Map((typer ?? []).map(t => [t.key as string, t.etikett as string]))

  let skickade = 0
  let fel = 0
  for (const rad of rader) {
    const profil = profilPerId.get(rad.recipient_id)
    if (!profil?.email) {
      await supabase.from('notifications')
        .update({ email_status: 'failed', email_error: 'Mottagaren saknar e-postadress' })
        .eq('id', rad.id)
      fel++
      continue
    }
    try {
      const { subject, html } = bygg(
        profil.display_name || profil.email,
        rad,
        rad.type ? etikettPerTyp.get(rad.type) ?? null : null
      )
      await skicka(profil.email, subject, html)
      await supabase.from('notifications')
        .update({ email_status: 'sent', email_sent_at: new Date().toISOString(), email_error: null })
        .eq('id', rad.id)
      skickade++
    } catch (e) {
      const meddelande = e instanceof Error ? e.message : String(e)
      const forsok = rad.email_attempts + 1
      await supabase.from('notifications')
        .update({
          email_attempts: forsok,
          email_error: meddelande,
          ...(forsok >= MAX_ATTEMPTS ? { email_status: 'failed' } : {}),
        })
        .eq('id', rad.id)
      fel++
    }
  }
  return { skickade, fel }
}
