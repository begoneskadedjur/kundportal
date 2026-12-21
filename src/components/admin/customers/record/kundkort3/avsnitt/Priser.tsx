// src/components/admin/customers/record/kundkort3/avsnitt/Priser.tsx
// Avsnittet Priser och prislista (etapp 4: befintliga paneler flyttade hit).
// Avtalets grupper Fakturering (årspremien, premietrappan, korrigera pris,
// prisjusteringen, kontrollerat avtal) och Prislista, och kundens
// avtalsfakturering med Indexera alla avtal. Delens och enhetens egna pris
// och prislista ställs in under Enheter och regioner. Byggs om i etapp 9.

import { useKundkort } from '../KundkortContext'
import { AvtalsGrupperFor, FinnsUnder, Mangder, MedAvtal } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'
import { Kundfakturering } from './Fakturering'

export default function Priser() {
  const k = useKundkort()
  const delEllerEnhet = k.selection.kind === 'del' || k.selection.kind === 'enhet'
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.priser} visaVidFel>
      {() => (
        <div className="flex flex-col gap-10 min-w-0">
          {delEllerEnhet && (
            <FinnsUnder
              text={`${k.selection.kind === 'del' ? 'Delens prismodell, pris och egna prislista' : 'Enhetens egna prislista'} ställs in under Enheter och regioner.`}
              avsnitt="enheter"
            />
          )}
          <MedAvtal>{(tc) => <AvtalsGrupperFor tc={tc} grupper={['fakturering', 'prislista']} rubrik="Premie, prisjustering och prislista" />}</MedAvtal>
          <Kundfakturering />
        </div>
      )}
    </Mangder>
  )
}
