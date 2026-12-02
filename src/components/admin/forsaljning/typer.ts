// Props som sidan Försäljning och marknad ger varje flik. Beskrivs i docs/forsaljning-marknad/sidan.md.

import type { Behorighet } from './behorighet'
import type { Urval } from './urval'

export interface FlikProps {
  /**
   * Sidans urval ur adressen: period (fran, till, dagar, giltig, gran), jämförelse (jamfor, fore) och
   * avtalsläge (avtal: 'ar1' första året eller 'hela' hela avtalstiden).
   */
  urval: Urval
  /** Vad användaren får se: belopp, annonser, åtgärder och vilka flikar som visas. */
  behorighet: Behorighet
  /**
   * Räknas upp när någon trycker Uppdatera i sidhuvudet. Lägg den i beroendelistan för hämtningen så
   * hämtar fliken om sina data.
   */
  omladdning: number
}
