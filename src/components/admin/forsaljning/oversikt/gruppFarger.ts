// Färger för fliken Översikt. Intäktsgrupperna, kanalerna och spårat står i farger.ts (samma färg i
// alla flikar och i rapporten); här läggs bara det som är Översiktens eget till.

import { useSerieFarger } from '../farger'

export function useOversiktFarger() {
  const f = useSerieFarger()
  return {
    ...f,
    portal: f.kanal.portal,
    fortnox: f.kanal.fortnox,
    /** Spårat till webbförfrågan utan Google Ads, när Google Ads-delen visas för sig. */
    sparatOvrigt: f.ljust ? '#64748b' : '#cbd5e1',
    andring: f.ljust ? '#b45309' : '#fbbf24',
  }
}

export type OversiktFarger = ReturnType<typeof useOversiktFarger>
