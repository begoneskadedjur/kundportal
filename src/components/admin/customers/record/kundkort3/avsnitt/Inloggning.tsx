// src/components/admin/customers/record/kundkort3/avsnitt/Inloggning.tsx
// Avsnittet Kundens inloggning (etapp 12). Vilka hos kunden som kan logga in
// i kundportalen, vad de ser och om de använder den: personer, roller,
// täckning per enhet och kontohistorik (AccessAccountsSection). Följer
// urvalet i Du tittar på, så en vald enhet visar inloggningarna för enheten.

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
        {() => (
          <AccessAccountsSection
            access={k.filtered.accessF}
            customerById={k.customerById}
            units={k.filtered.unitsF}
            onVisaEnheter={() => k.openSection('enheter')}
          />
        )}
      </Mangder>
    </>
  )
}
