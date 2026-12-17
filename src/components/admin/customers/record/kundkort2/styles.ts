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
 * gamla panelens.
 */
export const KUNDKORT_INK: PaperInk = {
  sheet: '#0f172a',
  primary: '#f1f5f9',
  secondary: '#cbd5e1',
  muted: '#64748b',
  rule: '#1e293b',
  positive: '#20c58f',
  warn: '#fbbf24',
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
