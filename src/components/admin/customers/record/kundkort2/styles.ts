// src/components/admin/customers/record/kundkort2/styles.ts
// Klasser och små rena hjälpare för kundkortet i Avtalskarta 2. Knapparna och
// korten kommer från teknikervyn (utrustningUi) så att stilen är densamma.

import type { EffectiveSource } from '../../../../../types/contractParts'
import type { PaperInk } from '../paperInk'

export { KNAPP_PRIMAR, KNAPP_SEKUNDAR, KNAPP_TYST, KORT, RADKNAPP } from '../../../../technician/ny/utrustning/utrustningUi'

export const LANK =
  'inline-flex items-center min-h-[44px] px-2 -mx-2 rounded-lg text-sm font-medium text-[#20c58f] hover:text-[#5eead4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

export const FALT =
  'w-full h-11 px-3 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-sm placeholder:text-slate-600 focus:outline-none focus:border-[#20c58f]'

/** Flerradigt fält i samma stil som FALT */
export const TEXTFALT =
  'w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-sm leading-relaxed placeholder:text-slate-600 focus:outline-none focus:border-[#20c58f] resize-y'

/** Grön Spara bredvid ett fält (samma som enhetens och delens inställningar) */
export const SPARA_KNAPP =
  'h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#20c58f] text-[#04281c] text-sm font-semibold hover:bg-[#1bb07f] disabled:opacity-50 flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

/** Mindre sekundär knapp i en rad (Lägg till enheter, Öppna redigeraren) */
export const RAD_SEKUNDAR =
  'h-11 px-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-900 text-slate-100 text-sm font-medium hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

/**
 * Kundkortets toner för de delade avtalssektionerna (§ 6 Premie i settings-
 * läget). Samma slate-skala som kortet i övrigt, aldrig papprets eller den
 * gamla panelens. Tonerna är temats variabler så att ljust tema följer med
 * (globals.css skriver om slate-skalan); danger är hex eftersom den används
 * med alfa-tillägg (`${ink.danger}55`).
 */
export const KUNDKORT_INK: PaperInk = {
  sheet: 'var(--color-slate-900)',
  primary: 'var(--color-slate-100)',
  secondary: 'var(--color-slate-300)',
  muted: 'var(--color-slate-500)',
  rule: 'var(--color-slate-800)',
  positive: '#20c58f',
  warn: 'var(--color-amber-400)',
  danger: '#f87171',
}

/** "eget värde", "ärvd från Pos. 9", "ärvd från avtalet", "ärvd från kunden", "saknas" */
export function kallText(
  source: EffectiveSource | null | undefined,
  own: EffectiveSource,
  partLabel?: string | null
): string {
  if (!source) return 'saknas'
  if (source === own) return 'eget värde'
  if (source === 'del') return `ärvd från ${partLabel || 'delen'}`
  if (source === 'avtal') return 'ärvd från avtalet'
  if (source === 'kund') return 'ärvd från kunden'
  return 'ärvd från enheten'
}

// Översiktens sektionsstil (ui.tsx: Sektion, Siffror, Fakta)

/** Länk i en sektionsrubrik (Ändra, Fakturor, Tillägg och utfall) */
export const SEKTION_LANK =
  'inline-flex items-center gap-1 min-h-[28px] text-xs font-medium text-[#20c58f] hover:text-[#5eead4] rounded whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

/** Tabellramen (Ärenden-flikens stil) */
export const TABELL = 'overflow-hidden rounded-2xl border border-slate-700'
/** Kolumnrubrikraden i en tabell */
export const TABELL_HUVUD = 'gap-3 border-b border-slate-700 px-4 py-2 text-[10.5px] uppercase tracking-[.1em] text-slate-500'
/** En klickbar tabellrad */
export const TABELL_RAD =
  'group w-full gap-3 border-t border-slate-800/70 first:border-t-0 px-4 py-2.5 min-h-[44px] items-center text-left transition-colors hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]'

/** Filterknapp som i Utrustning-fliken */
export function filterKnapp(on: boolean): string {
  return `inline-flex items-center gap-1.5 text-xs rounded-lg border px-2.5 py-1.5 min-h-[32px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
    on ? 'border-[#20c58f]/50 bg-[#20c58f]/10 text-[#20c58f]' : 'border-slate-700 text-slate-400 hover:text-slate-200'
  }`
}

// Inställningsflikens kompakta form (samma sektionsstil som Översikten)

/** Kompakt fält: full tryckyta på mobil, lägre från sm */
export const FALT_KOMPAKT =
  'w-full h-11 sm:h-9 px-3 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm placeholder:text-slate-600 focus:outline-none focus:border-[#20c58f] disabled:opacity-60'

/** Kompakt Spara bredvid ett fält */
export const SPARA_KOMPAKT =
  'h-11 sm:h-9 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#20c58f] text-[#04281c] text-sm font-semibold hover:bg-[#1bb07f] disabled:opacity-50 flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

/** Kompakt sekundärknapp (Ångra, Säg upp) */
export const SEKUNDAR_KOMPAKT =
  'h-11 sm:h-9 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-900 text-slate-100 text-sm font-medium hover:bg-slate-800 disabled:opacity-50 flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

/** Röd länk i en sektionsrubrik (Sätt manuell spärr) */
export const SEKTION_LANK_ROD =
  'inline-flex items-center gap-1 min-h-[28px] text-xs font-medium text-red-300 hover:text-red-200 rounded whitespace-nowrap disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400'

/** Tyst länk i en sektionsrubrik (Pausa automatiken) */
export const SEKTION_LANK_TYST =
  'inline-flex items-center gap-1 min-h-[28px] text-xs font-medium text-slate-400 hover:text-slate-200 rounded whitespace-nowrap disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'
