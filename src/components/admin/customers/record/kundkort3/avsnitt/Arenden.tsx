// src/components/admin/customers/record/kundkort3/avsnitt/Arenden.tsx
// Avsnittet Ärenden och kontroller (kundkort 3, etapp 10).
//   Enheter utan schema   enheter med kontroller enligt takt men utan aktivt
//                         schema, med Skapa schema ur avtalet (flyttat hit
//                         från avtalets grupp Uppföljning, som också har kvar
//                         panelen)
//   Ärenden och kontroller CustomerCasesSection: vaktronden (Kräver handling,
//                         ronden mot avtalet, extraärenden, tempo) och
//                         ärendeflödet grupperat i öppna, kontroller mot
//                         avtalet och avslutade per månad; rumsvyn med
//                         rumsanalysen för kunder med rumsnummer.
// Ärendet öppnas i läsvyn (setOpenCase). Ärendet styr kontrollen: tekniker
// och tid visas som ärendet säger.

import { useMemo } from 'react'
import { contractDisplayName, customerRowName } from '../../../../../../hooks/useCustomerRecord'
import { useTechnicians } from '../../../../../../hooks/useTechnicians'
import CustomerCasesSection from '../../CustomerCasesSection'
import ScheduleFromFollowupPanel from '../../ScheduleFromFollowupPanel'
import { activeScopeByContractOf, buildContractFollowup, contractLocations, type UnitFollowup } from '../../contractFollowup'
import { Sektion } from '../../kundkort2/ui'
import type { TreeContract } from '../../kundkort2/selection'
import { useKundkort } from '../KundkortContext'
import { Mangder, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

/** Enheter som ska ha kontroller men saknar aktivt schema, per avtal i urvalet */
function useUtanSchema(): { tc: TreeContract; units: UnitFollowup[] }[] {
  const k = useKundkort()
  const { root, units, data, today, scope, model, avsnittetsAvtal } = k
  return useMemo(() => {
    const locations = contractLocations(root, units)
    const locationIds = new Set(locations.map((l) => l.id))
    const activeScopeByContract = activeScopeByContractOf(data.contractSites, today)
    const avtal = (avsnittetsAvtal ? [avsnittetsAvtal] : model.contracts).filter((tc) => !tc.contract.fromCustomerRow)
    return avtal
      .map((tc) => {
        const f = buildContractFollowup(tc.contract, {
          activeScopeByContract,
          cases: data.cases,
          inspections: data.inspections,
          locations,
          locationIds,
          schedules: data.schedules,
          today,
        })
        // Samma regel som Skapa schema-panelen: kontroller enligt takt, inget bokat besök
        const saknar = f.units.filter((u) => u.serviceMode === 'inspection' && !u.nextVisitAt && (!scope.unitIds || scope.unitIds.has(u.unitId)))
        return { tc, units: saknar }
      })
      .filter((x) => x.units.length > 0)
  }, [root, units, data.contractSites, data.cases, data.inspections, data.schedules, today, scope, model, avsnittetsAvtal])
}

function EnheterUtanSchema() {
  const k = useKundkort()
  const lista = useUtanSchema()
  if (!k.onDataChanged || lista.length === 0) return null
  return <UtanSchemaLista lista={lista} />
}

/** Teknikerlistan till Skapa schema läses bara när någon enhet saknar schema */
function UtanSchemaLista({ lista }: { lista: { tc: TreeContract; units: UnitFollowup[] }[] }) {
  const k = useKundkort()
  const { technicians } = useTechnicians()
  const staff = useMemo(() => technicians.map((t) => ({ id: t.id, name: t.name })), [technicians])
  const antal = lista.reduce((s, x) => s + x.units.length, 0)
  const flera = lista.length > 1
  const namn = (id: string) => {
    const c = k.customerById.get(id)
    return c ? customerRowName(c) : 'Enhet'
  }
  return (
    <div id="enheter-utan-schema">
      <Sektion rubrik={`Enheter utan schema (${antal})`} label="Enheter utan schema">
        <div className="flex flex-col gap-4">
          {lista.map(({ tc, units }) => {
            const visade = units.slice(0, 4).map((u) => namn(u.unitId))
            return (
              <div key={tc.contract.id} className="flex flex-col gap-2">
                <p className="text-sm text-slate-300">
                  {flera && <span className="font-medium text-slate-100">{contractDisplayName(tc.contract)}: </span>}
                  {visade.join(', ')}
                  {units.length > 4 ? ` och ${units.length - 4} till` : ''}.{' '}
                  {units.length === 1
                    ? 'Enheten har kontroller enligt takt men inget aktivt schema, så inga besök bokas.'
                    : 'Enheterna har kontroller enligt takt men inget aktivt schema, så inga besök bokas.'}
                </p>
                <ScheduleFromFollowupPanel contract={tc.contract} units={units} staff={staff} onCreated={k.handleChanged} />
              </div>
            )
          })}
        </div>
      </Sektion>
    </div>
  )
}

export default function Arenden() {
  const k = useKundkort()
  const { casesF, inspectionsF, schedulesF, contractsF, sitesF, invoicesF, unitsF } = k.filtered
  return (
    <>
      <Urvalstext />
      <Mangder mangder={AVSNITTETS_MANGDER.arenden}>
        {() => (
          <div className="flex flex-col gap-8 min-w-0">
            <EnheterUtanSchema />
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
          </div>
        )}
      </Mangder>
    </>
  )
}
