// src/components/admin/customers/record/kundkort2/useUnitEffective.ts
// Effektiva värden och källa per fält för en enhet (RPC contract_unit_effective).

import { useEffect, useState } from 'react'
import { ContractPartsService } from '../../../../../services/contractPartsService'
import type { EffectiveUnitValues } from '../../../../../types/contractParts'

/** Effektiva värden och källa per fält för en enhet (contract_unit_effective). */
export function useUnitEffective(unitId: string | null, contractId: string | null, reloadKey = 0) {
  const [value, setValue] = useState<EffectiveUnitValues | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!unitId) {
      setValue(null)
      return
    }
    let cancelled = false
    setLoading(true)
    ContractPartsService.effectiveForUnit(unitId, contractId)
      .then((v) => {
        if (!cancelled) setValue(v)
      })
      .catch(() => {
        if (!cancelled) setValue(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [unitId, contractId, reloadKey])
  return { value, loading }
}
