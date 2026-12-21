// src/components/admin/customers/record/kundkort3/avsnitt/Stationer.tsx
// Avsnittet Stationer och tillägg (etapp 4: fliken Utrustning flyttad hit).
// Stationerna per enhet med karta och planritning, Tillägg och utfall och
// Besluta tillägg. Monteras bara medan avsnittet är öppet: kartan drar in
// Google Maps. Byggs om i etapp 10.

import { customerRowName } from '../../../../../../hooks/useCustomerRecord'
import { Icon } from '../../../../../icons/Icon'
import CustomerEquipmentSection from '../../CustomerEquipmentSection'
import TillaggUtfall from '../../kundkort2/TillaggUtfall'
import { KNAPP_SEKUNDAR } from '../../kundkort2/styles'
import { serializeSelection } from '../../kundkort2/selection'
import { Felruta } from '../Felruta'
import { useKundkort } from '../KundkortContext'
import { FinnsUnder, Mangder, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

export default function Stationer() {
  const k = useKundkort()
  const { equipmentFamily, inspectionsF } = k.filtered
  const tc = k.avsnittetsAvtal
  const unitId = k.selection.kind === 'enhet' ? k.selection.unitId : null
  const attBesluta = k.pendingStationsFor(tc?.contract.id ?? null, unitId ? new Set([unitId]) : null)
  return (
    <>
      <Urvalstext />
      <Mangder mangder={AVSNITTETS_MANGDER.stationer}>
        {() => (
          <div className="flex flex-col gap-6 min-w-0">
            {k.onDataChanged && k.model.contracts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-400">
                  {attBesluta > 0
                    ? `${attBesluta} ${attBesluta === 1 ? 'tilläggsstation väntar' : 'tilläggsstationer väntar'} på beslut.`
                    : 'Inga tilläggsstationer väntar på beslut.'}
                </p>
                <button type="button" onClick={() => k.decideAddons(tc?.contract.id ?? null, unitId)} className={KNAPP_SEKUNDAR}>
                  <Icon name="kund.beslut" size={16} />
                  Besluta tillägg
                </button>
              </div>
            )}
            {equipmentFamily ? (
              <CustomerEquipmentSection
                key={serializeSelection(k.selection)}
                root={equipmentFamily.root}
                units={equipmentFamily.units}
                inspections={inspectionsF}
              />
            ) : (
              <p className="text-sm text-slate-500">Inga enheter i urvalet.</p>
            )}
            <div>
              {k.stationer.fel && !k.stationer.rader ? (
                <Felruta mangd="tilläggsstationerna" detalj={k.stationer.fel} onForsokIgen={k.stationer.lasOm} />
              ) : (
                <TillaggUtfall
                  data={k.addonData}
                  model={k.model}
                  scope={k.scope}
                  unitName={(id) => {
                    const c = k.customerById.get(id)
                    return c ? customerRowName(c) : 'Okänd enhet'
                  }}
                  nextPeriodStart={k.nextPeriodStartFor}
                  onDecide={k.decideAddons}
                />
              )}
            </div>
            {k.onDataChanged && tc && !tc.contract.fromCustomerRow && (
              <FinnsUnder
                text="Om tilläggsstationer beslutas av kontoret eller direkt, tilläggsregler och faktureringsgrupper finns i avtalets grupp Innehåll och utrustning."
                knapp="Innehåll och utrustning"
                onClick={() => k.openSettingsGroup(tc.contract.id, 'innehall')}
              />
            )}
            {k.units.length > 0 && (
              <FinnsUnder text="Avtalat antal stationer per enhet eller del ställs in i enhetens eller delens inställningar under Enheter och regioner." avsnitt="enheter" />
            )}
          </div>
        )}
      </Mangder>
    </>
  )
}
