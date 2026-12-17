// src/components/shared/rapportMottagare/useTidigareMottagare.ts
// "Tidigare mottagare hos kunden": adresser som rapporter skickats till hos samma
// kund (avtalskund, organisationsnummer eller privatpersonens e-post), senast först.
// RPC tidigare_rapportmottagare räknar ut kunden ur ärendet.

import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import type { RapportArende } from './mottagarLogik'

export interface TidigareMottagare {
  epost: string
  senast: string
  antal: number
}

export function useTidigareMottagare(arende: RapportArende | null, aktiv = true): { tidigare: TidigareMottagare[]; laddar: boolean } {
  const [tidigare, setTidigare] = useState<TidigareMottagare[]>([])
  const [laddar, setLaddar] = useState(false)
  const id = arende?.id ?? null
  const kalla = arende?.kalla ?? null

  useEffect(() => {
    if (!aktiv || !id || !kalla) { setTidigare([]); return }
    let avbruten = false
    setLaddar(true)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(supabase.rpc as any)('tidigare_rapportmottagare', { p_case_id: id, p_kalla: kalla })
      .then(({ data, error }: { data: TidigareMottagare[] | null; error: { message: string } | null }) => {
        if (avbruten) return
        if (error) console.warn('Tidigare mottagare kunde inte hämtas:', error.message)
        setTidigare(error ? [] : (data ?? []))
      })
      .finally(() => { if (!avbruten) setLaddar(false) })
    return () => { avbruten = true }
  }, [id, kalla, aktiv])

  return { tidigare, laddar }
}
