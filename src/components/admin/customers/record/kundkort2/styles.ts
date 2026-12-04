// src/components/admin/customers/record/kundkort2/styles.ts
// Klasser och små rena hjälpare för kundkortet i Avtalskarta 2. Knapparna och
// korten kommer från teknikervyn (utrustningUi) så att stilen är densamma.

import type { EffectiveSource } from '../../../../../types/contractParts'

export { KNAPP_PRIMAR, KNAPP_SEKUNDAR, KNAPP_TYST, KORT, RADKNAPP } from '../../../../technician/ny/utrustning/utrustningUi'

export const LANK =
  'inline-flex items-center min-h-[44px] px-2 -mx-2 rounded-lg text-sm font-medium text-[#20c58f] hover:text-[#5eead4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

export const FALT =
  'w-full h-11 px-3 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-sm placeholder:text-slate-600 focus:outline-none focus:border-[#20c58f]'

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
