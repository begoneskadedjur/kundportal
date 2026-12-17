// src/components/shared/rapportMottagare/useSkickaTillKund.tsx
// Ärendemodalernas "Skicka till kontaktperson" (rapportmenyn, verktygen och steget
// Rapport) öppnar samma ark som nya arbetsvyn i stället för att skicka direkt:
// kontaktpersonen står förifylld och fler mottagare kan läggas till.
//
//   const kundArk = useSkickaTillKund(franArbetsrapport(hook, {...}))
//   <button onClick={kundArk.oppna}>Skicka till kontaktperson</button>
//   {kundArk.ark}

import { useCallback, useState, type ReactNode } from 'react'
import { SkickaTillKundArk } from '../../technician/ny/rapporter/SkickaTillKundArk'
import type { RapportHandlingar } from '../../technician/ny/rapporter/rapportHandlingar'

export function useSkickaTillKund(rapport: RapportHandlingar | null): { oppna: () => Promise<void>; ark: ReactNode } {
  const [oppen, setOppen] = useState(false)
  const [skickar, setSkickar] = useState(false)
  // Async så att den passar rapportmenyns handlers (() => Promise<void>)
  const oppna = useCallback(async () => { setOppen(true) }, [])
  const stang = useCallback(() => setOppen(false), [])

  const ark = rapport ? (
    <SkickaTillKundArk
      oppen={oppen}
      rapportNamn={rapport.rapportNamn}
      arendenummer={rapport.arendenummer}
      mottagare={rapport.kundEpost ? [rapport.kundEpost] : []}
      arende={rapport.arende}
      tidigare={rapport.tidigareTillKund}
      skickar={skickar}
      onAvbryt={stang}
      onSkicka={lista => {
        setSkickar(true)
        void rapport.skickaTillKund(lista)
          .then(ok => { if (ok) setOppen(false) })
          .finally(() => setSkickar(false))
      }}
    />
  ) : null

  return { oppna, ark }
}
