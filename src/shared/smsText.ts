// src/shared/smsText.ts
// Text för kund-SMS (bokningsbekräftelse, återbesök, ombokning). Rena funktioner
// som både api/send-sms.ts och klienten använder, så att meddelandet byggs på
// ett enda sätt.
//
// Tider visas alltid i svensk tid (Europe/Stockholm), oberoende av serverns
// eller webbläsarens tidszon. Veckodagar och månader kommer från egna listor,
// inte från ICU, så texten blir densamma i Node och i webbläsaren.

export type SmsTidslage = 'klockslag' | 'tidsspann'
export type SmsCaseKalla = 'private_cases' | 'business_cases' | 'cases'

const TIDSZON = 'Europe/Stockholm'
const VECKODAGAR = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag']
const MANADER = [
  'januari', 'februari', 'mars', 'april', 'maj', 'juni',
  'juli', 'augusti', 'september', 'oktober', 'november', 'december'
]

interface SvenskaDelar {
  ar: number
  manad: number // 1–12
  dag: number
  timme: number
  minut: number
}

function tillDate(v: string | Date | null | undefined): Date | null {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(v)
  return isNaN(d.getTime()) ? null : d
}

const delFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIDSZON,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

function svenskaDelar(d: Date): SvenskaDelar {
  const delar: Record<string, string> = {}
  for (const p of delFormat.formatToParts(d)) delar[p.type] = p.value
  return {
    ar: Number(delar.year),
    manad: Number(delar.month),
    dag: Number(delar.day),
    timme: Number(delar.hour) % 24,
    minut: Number(delar.minute)
  }
}

const tvaSiffror = (n: number) => String(n).padStart(2, '0')

/** "08.00" i svensk tid. */
export function formatKlockslag(v: string | Date | null | undefined): string {
  const d = tillDate(v)
  if (!d) return ''
  const s = svenskaDelar(d)
  return `${tvaSiffror(s.timme)}.${tvaSiffror(s.minut)}`
}

/** "onsdag 17 december" i svensk tid. */
export function formatDatum(v: string | Date | null | undefined): string {
  const d = tillDate(v)
  if (!d) return ''
  const s = svenskaDelar(d)
  // Veckodagen räknas på det svenska kalenderdatumet, inte på UTC-dagen
  const veckodag = new Date(Date.UTC(s.ar, s.manad - 1, s.dag)).getUTCDay()
  return `${VECKODAGAR[veckodag]} ${s.dag} ${MANADER[s.manad - 1]}`
}

/**
 * "kl 08.00" (klockslag) eller "mellan kl 08.00 och 10.00" (tidsspann).
 * Saknas sluttid, eller är den inte efter starten, blir det klockslag.
 */
export function formatTidpunkt(
  start: string | Date | null | undefined,
  slut: string | Date | null | undefined,
  tidslage: SmsTidslage
): string {
  const s = tillDate(start)
  if (!s) return ''
  const e = tillDate(slut)
  if (tidslage === 'tidsspann' && e && e.getTime() > s.getTime()) {
    return `mellan kl ${formatKlockslag(s)} och ${formatKlockslag(e)}`
  }
  return `kl ${formatKlockslag(s)}`
}

/** Ersätter {{namn}} med värdet. Okända variabler blir tomma. */
export function fyllMall(mall: string, variabler: Record<string, string | null | undefined>): string {
  return mall
    .replace(/\{\{(\w+)\}\}/g, (_, nyckel: string) => (variabler[nyckel] ?? '').toString())
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export interface SmsUnderlag {
  kontaktnamn?: string | null
  tekniker?: string | null
  start?: string | Date | null
  slut?: string | Date | null
  tidslage: SmsTidslage
  arendenummer?: string | null
  adress?: string | null
  skadedjur?: string | null
}

/**
 * Alla variabler en mall kan använda. De äldre (tid, starttid, sluttid, adress,
 * kundnamn, efternamn, skadedjur) finns kvar så att äldre mallar fungerar.
 */
export function byggSmsVariabler(u: SmsUnderlag): Record<string, string> {
  const helt = (u.kontaktnamn ?? '').trim()
  const delar = helt.split(/\s+/).filter(Boolean)
  return {
    fornamn: delar[0] ?? '',
    efternamn: delar.slice(1).join(' '),
    kundnamn: helt,
    tekniker: (u.tekniker ?? '').trim(),
    datum: formatDatum(u.start),
    tidpunkt: formatTidpunkt(u.start, u.slut, u.tidslage),
    tid: formatKlockslag(u.start),
    starttid: formatKlockslag(u.start),
    sluttid: formatKlockslag(u.slut),
    arendenummer: (u.arendenummer ?? '').trim(),
    adress: (u.adress ?? '').trim(),
    skadedjur: (u.skadedjur ?? '').trim()
  }
}

/** "+46701234567" av "070-123 45 67", "0046 70..." eller "+46 70...". */
export function formatSvensktNummer(nummer: string): string {
  const rent = nummer.replace(/[\s\-()./]/g, '')
  if (rent.startsWith('+')) return rent
  if (rent.startsWith('00')) return '+' + rent.slice(2)
  if (rent.startsWith('0')) return '+46' + rent.slice(1)
  return rent
}

/**
 * Kan numret ta emot SMS? Svenska nummer måste vara mobilnummer (07x).
 * Utländska nummer (+ annan landskod) godtas.
 */
export function arMobilnummer(nummer: string | null | undefined): boolean {
  if (!nummer || !nummer.trim()) return false
  const n = formatSvensktNummer(nummer.trim())
  if (!/^\+\d{8,15}$/.test(n)) return false
  if (n.startsWith('+46')) return /^\+467\d{8}$/.test(n)
  return true
}
