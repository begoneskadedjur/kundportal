// src/components/admin/customers/record/kundkort3/avsnitt/AvtalInnehall.tsx
// Avsnittet Avtal och innehåll (etapp 4: befintliga paneler flyttade hit).
// Avtalet som papper, avtalets grupper Avtalet, Omfattning, Innehåll och
// utrustning, Uppföljning och Puls (Så går avtalet), tidslinjen, Nytt avtal,
// avslutade avtal med Förnya och importrester. Byggs om i etapp 6.

import { useKundkort } from '../KundkortContext'
import { AvtalsGrupperFor, Avtalshistorik, Avtalspapper, FinnsUnder, Mangder, MedAvtal, NyttAvtalRad, Tidslinje, TommaAvtal } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

export default function AvtalInnehall() {
  const k = useKundkort()
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.avtal} visaVidFel>
      {() => (
        <div className="flex flex-col gap-10 min-w-0">
          {k.model.contracts.length === 0 ? (
            <TommaAvtal />
          ) : (
            <MedAvtal>
              {(tc) => (
                <div className="flex flex-col gap-10 min-w-0">
                  <Avtalspapper contractId={tc.contract.id} />
                  <AvtalsGrupperFor
                    tc={tc}
                    grupper={['avtalet', 'omfattning', 'innehall', 'uppfoljning', 'puls']}
                    rubrik="Avtalets innehåll"
                  />
                  {!tc.contract.fromCustomerRow && k.onDataChanged && (
                    <FinnsUnder
                      text="Markera avtalet som kontrollerat finns i gruppen Fakturering under Priser och prislista tills avsnittet byggts om."
                      knapp="Priser och prislista"
                      onClick={() => k.openSettingsGroup(tc.contract.id, 'fakturering')}
                    />
                  )}
                </div>
              )}
            </MedAvtal>
          )}
          <NyttAvtalRad />
          <Avtalshistorik />
          <Tidslinje />
        </div>
      )}
    </Mangder>
  )
}
