// Valet Räkna med i värdet (se RaknaMedIVardet.tsx), sparat per användare i webbläsaren.

import { useCallback, useState } from 'react'
import { useAuth } from '../../../../contexts/AuthContext'
import { lasUrval, sparaUrval, type DokUrval } from '../../webLeads/statistik/dokumentData'

export type RaknaMedVal = Partial<Pick<DokUrval, 'signerat' | 'vantar' | 'forfallet'>>

export function useRaknaMedIVardet(): [DokUrval, (andring: RaknaMedVal) => void] {
  const { user } = useAuth()
  const id = user?.id ?? null
  const [urval, setUrval] = useState<DokUrval>(() => lasUrval(id))
  const andra = useCallback(
    (andring: RaknaMedVal) => {
      setUrval((u) => {
        const ny = { ...u, ...andring, visa: true }
        sparaUrval(id, ny)
        return ny
      })
    },
    [id],
  )
  return [urval, andra]
}
