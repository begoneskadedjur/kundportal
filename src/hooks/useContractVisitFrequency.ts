// src/hooks/useContractVisitFrequency.ts
// Besöksfrekvensen enligt kundens gällande avtal — underlag för den som lägger
// upp ett ronderingsschema. Avtalet är facit: det säger vad kunden faktiskt
// betalat för, till skillnad från customers.service_frequency som är fritext.
//
// Avtalet löses med samma prioritet som resten av systemet
// (contractResolver: eget avtal → contract_sites-täckning → HK:s covers_all_sites).
// Takten följer enhet → avtalsdel → avtal.

import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { resolveContractForCustomer } from '../services/contractResolver'
import { ContractPartsService } from '../services/contractPartsService'
import type { RecurringFrequency } from '../types/recurringSchedule'

export interface ContractVisitFrequency {
  frequency: RecurringFrequency | null
  visitsPerYear: number | null
  /** Det upplösta avtalets id — satt även när avtalet saknar frekvens, så
   *  wizarden kan berätta att valet kommer att sparas på avtalet. */
  contractId: string | null
}

const EMPTY: ContractVisitFrequency = { frequency: null, visitsPerYear: null, contractId: null }

export function useContractVisitFrequency(
  customerId: string | null | undefined,
  /** Valt avtal när kunden täcks av flera — annars slås det upp automatiskt. */
  preferredContractId?: string | null
) {
  const [data, setData] = useState<ContractVisitFrequency>(EMPTY)

  useEffect(() => {
    if (!customerId) {
      setData(EMPTY)
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const contractId =
          preferredContractId ?? (await resolveContractForCustomer(customerId))
        if (cancelled || !contractId) {
          if (!cancelled) setData(EMPTY)
          return
        }
        // Ordning enhet → del → avtal (Avtalskarta 2). Läses via RPC
        // contract_unit_effective eftersom tekniker saknar läsrätt på contracts.
        const effective = await ContractPartsService.effectiveForUnit(customerId, contractId).catch((err) => {
          console.warn('Kunde inte läsa enhetens takt via RPC, läser tabellerna:', err)
          return null
        })
        if (cancelled) return
        if (effective) {
          setData({
            frequency: (effective.visit_frequency?.value as RecurringFrequency | null) ?? null,
            visitsPerYear: effective.visit_frequency?.visits_per_year ?? null,
            contractId,
          })
          return
        }
        // Reserv: enhetens egen takt i § 3 (contract_sites), sedan delens, sedan avtalets förval.
        const [{ data: contract }, { data: site }] = await Promise.all([
          supabase.from('contracts').select('visit_frequency, visits_per_year').eq('id', contractId).maybeSingle(),
          supabase
            .from('contract_sites')
            .select('visit_frequency, visits_per_year, part:contract_parts(visit_frequency, visits_per_year)')
            .eq('contract_id', contractId)
            .eq('customer_id', customerId)
            .is('active_to', null)
            .maybeSingle(),
        ])
        if (cancelled) return
        const row = contract as { visit_frequency?: string | null; visits_per_year?: number | null } | null
        type Takt = { visit_frequency?: string | null; visits_per_year?: number | null }
        const unit = site as (Takt & { part?: Takt | null }) | null
        setData({
          frequency:
            ((unit?.visit_frequency ?? unit?.part?.visit_frequency ?? row?.visit_frequency) as RecurringFrequency | undefined) ?? null,
          visitsPerYear: unit?.visits_per_year ?? unit?.part?.visits_per_year ?? row?.visits_per_year ?? null,
          contractId,
        })
      } catch (err) {
        console.error('Kunde inte hämta avtalets besöksfrekvens:', err)
        if (!cancelled) setData(EMPTY)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [customerId, preferredContractId])

  return data
}
