// src/components/admin/customers/record/kundkort3/avsnitt/Arenden.tsx
// Avsnittet Ärenden och kontroller (etapp 4: fliken Ärenden flyttad hit).
// Ärendetyper, ärendeflödet, kontrollerna mot avtalet, rumsanalysen och
// läsvyn (CustomerCasesSection). Skapa schema ur avtalet ligger i avtalets
// grupp Uppföljning. Byggs om i etapp 10.

import CustomerCasesSection from '../../CustomerCasesSection'
import { useKundkort } from '../KundkortContext'
import { FinnsUnder, Mangder, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

export default function Arenden() {
  const k = useKundkort()
  const { casesF, inspectionsF, schedulesF, contractsF, sitesF, invoicesF, unitsF } = k.filtered
  const tc = k.avsnittetsAvtal
  return (
    <>
      <Urvalstext />
      <Mangder mangder={AVSNITTETS_MANGDER.arenden}>
        {() => (
          <div className="flex flex-col gap-6 min-w-0">
            <CustomerCasesSection
              root={k.root}
              units={unitsF}
              cases={casesF}
              inspections={inspectionsF}
              schedules={schedulesF}
              contracts={contractsF}
              contractSites={sitesF}
              invoices={invoicesF}
              onOpenCase={k.setOpenCase}
            />
            {k.onDataChanged && tc && !tc.contract.fromCustomerRow && (
              <FinnsUnder
                text="Skapa schema ur avtalet för enheter som saknar schema finns i avtalets grupp Uppföljning."
                knapp="Uppföljning"
                onClick={() => k.openSettingsGroup(tc.contract.id, 'uppfoljning')}
              />
            )}
          </div>
        )}
      </Mangder>
    </>
  )
}
