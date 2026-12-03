// Behörigheten i Försäljning och marknad (Christians beslut 2026-12-02):
// kronor, annonser och åtgärder kräver behörigheten Marknadsansvarig (profiles.can_view_marketing),
// samma flagga som databasfunktionen har_marknadsbehorighet() kontrollerar i marknad_*, forsaljning_*
// och fm_annonser_*. Admin och koordinator utan den ser fliken Förfrågningar och antalen i
// Offerter och avtal, men inga belopp, och flikarna Översikt, Annonser och Åtgärder visas inte alls.
// Säljare har inte sidan alls (beslut 2026-12-03): ingen rutt, ingen menypost.
// Klienten döljer; databasen är spärren för det som kräver behörigheten.

import { useMemo } from 'react'
import { useAuth } from '../../../contexts/AuthContext'
import { FLIKAR, type FlikId } from './urval'

export interface Behorighet {
  /** Profilen har Marknadsansvarig. */
  marknadsansvarig: boolean
  /** Kronor får visas (fakturerat, värden, annonskostnad). */
  belopp: boolean
  annonser: boolean
  atgarder: boolean
  /** Flikarna som visas, i sidans ordning. */
  flikar: FlikId[]
}

const BARA_MARKNAD = new Set<FlikId>(['oversikt', 'annonser', 'atgarder'])

export function behorighetFor(profil: { can_view_marketing?: boolean | null } | null | undefined): Behorighet {
  const m = !!profil?.can_view_marketing
  return {
    marknadsansvarig: m,
    belopp: m,
    annonser: m,
    atgarder: m,
    flikar: FLIKAR.map((f) => f.id).filter((id) => m || !BARA_MARKNAD.has(id)),
  }
}

/** Fliken som visas: den begärda om den är tillåten, annars Förfrågningar. */
export function tillatenFlik(begard: FlikId, b: Behorighet): FlikId {
  return b.flikar.includes(begard) ? begard : 'forfragningar'
}

export function useForsaljningBehorighet(): Behorighet {
  const { profile } = useAuth()
  const m = !!profile?.can_view_marketing
  return useMemo(() => behorighetFor({ can_view_marketing: m }), [m])
}
