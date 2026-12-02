// Antalet förslag mot Google Ads som väntar på svar, till fliketiketten "Åtgärder 3".
//
//   const antal = useVantandeForslag(behorighet.atgarder, omladdning)
//   {f.id === 'atgarder' && antal ? `${f.namn} ${antal}` : f.namn}
//
// Ger null utan behörighet, medan det hämtas och vid fel. Hämtar om när omladdning ändras och när ett
// förslag besvaras i fliken Åtgärder (händelsen FORSLAG_ANDRAT på window).

import { useEffect, useState } from 'react'
import { adsAtgarderService } from '../../../../services/adsAtgarderService'

export const FORSLAG_ANDRAT = 'fm-ads-forslag-andrat'

/** Anropas efter ett sparat svar så att fliketiketten räknas om. */
export function meddelaForslagAndrat(): void {
  try {
    window.dispatchEvent(new Event(FORSLAG_ANDRAT))
  } catch {
    // Utan window finns ingen etikett att uppdatera
  }
}

export function useVantandeForslag(aktiv: boolean, omladdning = 0): number | null {
  const [antal, setAntal] = useState<number | null>(null)
  const [andrat, setAndrat] = useState(0)

  useEffect(() => {
    const lyssna = () => setAndrat((n) => n + 1)
    window.addEventListener(FORSLAG_ANDRAT, lyssna)
    return () => window.removeEventListener(FORSLAG_ANDRAT, lyssna)
  }, [])

  useEffect(() => {
    if (!aktiv) {
      setAntal(null)
      return
    }
    let pa = true
    adsAtgarderService
      .antalVantande()
      .then((n) => pa && setAntal(n))
      .catch(() => pa && setAntal(null))
    return () => {
      pa = false
    }
  }, [aktiv, omladdning, andrat])

  return antal
}
