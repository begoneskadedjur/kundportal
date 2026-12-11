// src/components/technician/ny/etablering/etableringLogik.ts
// Rena hjälpfunktioner för teknikerns Etablering (NyEtableringArk).

/** Kundraden som formuläret behöver (customers) */
export interface EtabKund {
  id: string
  company_name: string | null
  parent_customer_id: string | null
  is_multisite: boolean | null
  is_active: boolean | null
  organization_id: string | null
  site_type: string | null
  site_name: string | null
  customer_number: string | number | null
  organization_number: string | null
  contact_person: string | null
  contact_phone: string | null
  contact_email: string | null
  contact_address: string | null
  billing_email: string | null
  billing_address: string | null
  billing_reference: string | null
  work_order_number_enabled: boolean | null
  work_object_enabled: boolean | null
  room_number_enabled: boolean | null
}

export const KUND_FALT =
  'id, company_name, parent_customer_id, is_multisite, is_active, organization_id, site_type, site_name, customer_number, organization_number, contact_person, contact_phone, contact_email, contact_address, billing_email, billing_address, billing_reference, work_order_number_enabled, work_object_enabled, room_number_enabled'

/** Längderna i Boka återbesök */
export const LANGDER = [30, 60, 90, 120] as const

export function langdText(min: number): string {
  return min < 60 ? `${min} min` : `${String(min / 60).replace('.', ',')} tim`
}

/** Närmaste hela tiotal minuter från nu (uppåt), sekunder nollade */
export function nuStart(nu: Date = new Date()): Date {
  const d = new Date(nu)
  d.setSeconds(0, 0)
  const rest = d.getMinutes() % 10
  if (rest !== 0 || nu.getSeconds() > 0 || nu.getMilliseconds() > 0) {
    d.setMinutes(d.getMinutes() - rest + 10)
  }
  return d
}

export function plusMinuter(d: Date, min: number): Date {
  return new Date(d.getTime() + min * 60_000)
}

/** HH:MM i svensk tid */
export function hhmm(d: Date): string {
  return d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
}

/** YYYY-MM-DD i webbläsarens lokala tid (för input type=date) */
export function datumVarde(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Lokalt Date från datum (YYYY-MM-DD) och klockslag (HH:MM), null om ofullständigt */
export function franDatumOchTid(datum: string, tid: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datum)
  const t = /^(\d{1,2}):(\d{2})$/.exec(tid)
  if (!m || !t) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]), 0, 0)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Beskrivningen till ärendet: det teknikern skrev plus antalet stationer */
export function byggBeskrivning(vad: string, ute: number, inne: number): string | null {
  const delar: string[] = []
  if (ute > 0) delar.push(`${ute} ute`)
  if (inne > 0) delar.push(`${inne} inne`)
  const stationer = delar.length > 0 ? `Stationer att sätta ut: ${delar.join(', ')}.` : ''
  const text = vad.trim()
  const ut = [text, stationer].filter(Boolean).join('\n\n')
  return ut || null
}

export function initialer(namn: string | null | undefined): string {
  return (namn || '')
    .split(' ')
    .filter(Boolean)
    .map(n => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase()
}

/** Samma urval som koordinatorns etablering: kunder som inte är enheter */
export function sokKunder(kunder: EtabKund[], sok: string, max = 30): EtabKund[] {
  const s = sok.toLowerCase().trim()
  if (!s) return []
  return kunder
    .filter(c => !c.parent_customer_id)
    .filter(c =>
      c.company_name?.toLowerCase().includes(s) ||
      c.customer_number?.toString().toLowerCase().includes(s) ||
      c.organization_number?.toLowerCase().includes(s)
    )
    .slice(0, max)
}

/** Enheterna under en multisite-kund, samma urval som SiteSelector */
export function enheterFor(kunder: EtabKund[], kund: EtabKund | null): EtabKund[] {
  if (!kund?.is_multisite || !kund.organization_id) return []
  return kunder
    .filter(c => c.organization_id === kund.organization_id && c.site_type === 'enhet' && c.is_multisite && c.is_active !== false)
    .sort((a, b) => (a.site_name || a.company_name || '').localeCompare(b.site_name || b.company_name || '', 'sv'))
}

/** Ärendemärkning som kunden (eller enheten, eller huvudkontoret) kräver */
export function kraverMarkning(
  kunder: EtabKund[],
  kund: EtabKund | null,
  enhet: EtabKund | null,
  flagga: 'work_order_number_enabled' | 'work_object_enabled' | 'room_number_enabled'
): boolean {
  if (!kund) return false
  if (kund[flagga]) return true
  if (enhet?.[flagga]) return true
  const parentId = kund.parent_customer_id ?? enhet?.parent_customer_id
  const parent = parentId ? kunder.find(c => c.id === parentId) : null
  return parent?.[flagga] === true
}
