// src/hooks/useNyaAvtal.ts
// Listan bakom sidan Nya avtal och räknaren i sidomenyn. En gemensam hämtning
// oavsett antal lyssnare, läses om var femte minut och efter varje beslut.
import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { NyaAvtalService, type NyttAvtal } from '../services/nyaAvtalService'

interface Lage {
  rader: NyttAvtal[] | null
  fel: string | null
}

const store = {
  lage: { rader: null, fel: null } as Lage,
  lyssnare: new Set<(l: Lage) => void>(),
  anvandare: null as string | null,
  timer: null as ReturnType<typeof setInterval> | null,
}

function satt(l: Lage) {
  store.lage = l
  store.lyssnare.forEach((f) => f(l))
}

export async function uppdateraNyaAvtal(): Promise<void> {
  const vem = store.anvandare
  if (!vem) return
  try {
    const rader = await NyaAvtalService.lista()
    if (store.anvandare === vem) satt({ rader, fel: null })
  } catch (e) {
    if (store.anvandare === vem) satt({ rader: store.lage.rader, fel: e instanceof Error ? e.message : 'Avtalen kunde inte hämtas' })
  }
}

function stoppa() {
  if (store.timer) clearInterval(store.timer)
  store.timer = null
  store.anvandare = null
  store.lage = { rader: null, fel: null }
}

/** aktiv = användaren har nytta av listan (räknaren bara för den som får godkänna) */
export function useNyaAvtal(aktiv = true): Lage {
  const { user } = useAuth()
  const [lage, setLage] = useState<Lage>(store.lage)
  useEffect(() => {
    if (!aktiv || !user?.id) return
    store.lyssnare.add(setLage)
    if (store.anvandare !== user.id) {
      stoppa()
      store.anvandare = user.id
      store.timer = setInterval(() => void uppdateraNyaAvtal(), 300000)
      void uppdateraNyaAvtal()
    }
    setLage(store.lage)
    return () => {
      store.lyssnare.delete(setLage)
      if (store.lyssnare.size === 0) stoppa()
    }
  }, [aktiv, user?.id])
  return lage
}

/** Antal avtal att godkänna, för sidomenyn. 0 för den som inte får godkänna fakturor. */
export function useNyaAvtalBadge(): number {
  const { profile } = useAuth()
  const aktiv = !!profile?.can_approve_invoices
  const { rader } = useNyaAvtal(aktiv)
  return aktiv ? (rader ?? []).filter((r) => r.vantar).length : 0
}
