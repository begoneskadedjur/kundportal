// src/components/admin/customers/record/kundkort3/avsnitt/Inloggning.tsx
// Avsnittet Kundens inloggning (etapp 4: fliken Åtkomst flyttad hit).
// Kundens konton, roller och kontohistorik. Byggs om i etapp 12.

import AccessAccountsSection from '../../AccessAccountsSection'
import { useKundkort } from '../KundkortContext'
import { Mangder, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

export default function Inloggning() {
  const k = useKundkort()
  return (
    <>
      <Urvalstext />
      <Mangder mangder={AVSNITTETS_MANGDER.inloggning}>
        {() => <AccessAccountsSection access={k.filtered.accessF} customerById={k.customerById} units={k.filtered.unitsF} />}
      </Mangder>
    </>
  )
}
