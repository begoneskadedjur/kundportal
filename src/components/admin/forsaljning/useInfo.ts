// (i)-knapp med förklaring utanför Sektion, till exempel i sidhuvudet: <InfoKnapp> och <Forklaring> i Sektion.tsx.

import { useId, useState } from 'react'

/** Hook för en (i)-knapp med förklaring utanför Sektion (till exempel i sidhuvudet). */
export function useInfo(): { oppen: boolean; vaxla: () => void; id: string } {
  const [oppen, setOppen] = useState(false)
  const id = useId()
  return { oppen, vaxla: () => setOppen((o) => !o), id }
}
