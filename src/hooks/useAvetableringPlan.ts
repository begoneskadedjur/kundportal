// src/hooks/useAvetableringPlan.ts
// Torrkörningen av en uppsägning (api/avetablering.ts, action preview) för
// uppsägningsrutorna. Hämtas om när scope ändras; null scope = ingen hämtning.

import { useEffect, useState } from 'react'
import { AvetableringService, type TerminationPlan, type TerminationScope } from '../services/avetableringService'

export function useAvetableringPlan(scope: TerminationScope | null): { plan: TerminationPlan | null; error: string | null; loading: boolean } {
  const [plan, setPlan] = useState<TerminationPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const key = scope ? JSON.stringify(scope) : ''
  useEffect(() => {
    if (!key) return
    let avbruten = false
    setLoading(true)
    setError(null)
    setPlan(null)
    AvetableringService.preview(JSON.parse(key) as TerminationScope)
      .then((p) => { if (!avbruten) setPlan(p) })
      .catch((e) => { if (!avbruten) setError(e instanceof Error ? e.message : 'Kunde inte räkna fram uppsägningen') })
      .finally(() => { if (!avbruten) setLoading(false) })
    return () => { avbruten = true }
  }, [key])
  return { plan, error, loading }
}
