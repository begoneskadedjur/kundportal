// src/components/admin/customers/record/kundkort3/avsnitt/Oversikt.tsx
// Avsnittet Översikt (etapp 4: samma innehåll som förut i fliken Översikt).
// Kunden vald: Läget, avtalet som papper med Att göra och Anteckningar i
// högerspalten, Nytt avtal, avtalshistoriken och tidslinjen. Del, avrop,
// enhet eller region vald: dess översikt, regionens karta. Byggs om i etapp 5.

import type { ReactNode } from 'react'
import { customerRowName } from '../../../../../../hooks/useCustomerRecord'
import CustomerPulseRow from '../../CustomerPulseRow'
import { regionalKindLabel, unitsInRegion } from '../../../../../../shared/siteHierarchy'
import { RegionMapCard } from '../../kundkort2/RegionMapCard'
import { taktText } from '../../kundkort2/agreement'
import AttGora from '../../kundkort2/AttGora'
import { buildTodos, type TodoItem } from '../../kundkort2/todos'
import { AvropOverview, ContractUnitsOverview, PartOverview, UnitCard, type RegionUnitRow } from '../../kundkort2/ScopeOverview'
import { AnteckningarKort } from '../../kundkort2/Anteckningar'
import { filterNotes, noteTodos } from '../../kundkort2/notes'
import { KUND, findContract, findUnit, type Selection } from '../../kundkort2/selection'
import { Felruta, Laddar } from '../Felruta'
import { useKundkort } from '../KundkortContext'
import { Avtalshistorik, Avtalspapper, Felrutor, NyttAvtalRad, Tidslinje, TommaAvtal, useLaddarText } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

const TVA_SPALTER = 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_260px] gap-x-8 gap-y-10 items-start'

/**
 * Att göra och den kompakta rutan Anteckningar i högerspalten. notesSel null =
 * bara Att göra (övriga avtal hos en kund med flera).
 */
function Sidospalt({ todos, notesSel }: { todos: TodoItem[]; notesSel: Selection | null }) {
  const k = useKundkort()
  if (!notesSel) return <AttGora items={todos} onOpen={k.openTodo} />
  const scoped = k.allNotes ? filterNotes(k.allNotes, notesSel, k.model, k.root.id) : null
  const where = k.noteWhereFor(notesSel)
  return (
    <div className="flex flex-col gap-8 min-w-0">
      <AttGora items={[...todos, ...(scoped ? noteTodos(scoped, k.today, where) : [])]} onOpen={k.openTodo} />
      {k.isOffice && <AnteckningarKort notes={scoped} where={where} onOpen={k.openNotes} />}
    </div>
  )
}

/** Avtalet som papper med Att göra till höger. lead: Läget överst (kunden vald). */
function AvtalMedSidospalt({ contractId, unitIds, notesSel, lead }: { contractId: string; unitIds: Set<string> | null; notesSel: Selection | null; lead?: ReactNode }) {
  const k = useKundkort()
  const tc = findContract(k.model, contractId)
  if (!tc) return null
  return (
    <div className={TVA_SPALTER}>
      <div className="flex flex-col gap-10 min-w-0">
        {lead}
        <Avtalspapper contractId={contractId} />
      </div>
      <Sidospalt todos={buildTodos(tc, k.workItems, unitIds)} notesSel={notesSel} />
    </div>
  )
}

function Kunden() {
  const k = useKundkort()
  // Läget bygger på fakturor, ärenden och kontroller: visas först när de
  // finns. Har någon felat står felrutan överst i stället.
  const pulsLaddar = useLaddarText(['fakturor', 'arenden', 'kontroller'])
  const pulsFel = (['fakturor', 'arenden', 'kontroller'] as const).some((m) => k.data.lage[m] === 'fel')
  const pulse = pulsLaddar ? (
    <Laddar text={pulsLaddar} />
  ) : pulsFel ? null : (
    <CustomerPulseRow contracts={k.realContracts} annualValue={k.familyAnnualValue} cases={k.data.cases} inspections={k.data.inspections} invoices={k.data.invoices} />
  )
  return (
    <div className="space-y-10">
      {k.model.contracts.length === 0 ? (
        <div className={TVA_SPALTER}>
          <div className="flex flex-col gap-10 min-w-0">
            {pulse}
            <TommaAvtal />
          </div>
          <Sidospalt todos={[]} notesSel={KUND} />
        </div>
      ) : (
        k.model.contracts.map((tc, i) =>
          i === 0 ? (
            <AvtalMedSidospalt key={tc.contract.id} contractId={tc.contract.id} unitIds={null} notesSel={KUND} lead={pulse} />
          ) : (
            <div key={tc.contract.id} className="pt-10 border-t border-slate-800">
              <AvtalMedSidospalt contractId={tc.contract.id} unitIds={null} notesSel={null} />
            </div>
          )
        )
      )}
      <NyttAvtalRad />
      <Avtalshistorik />
      <Tidslinje />
    </div>
  )
}

function Enhet() {
  const k = useKundkort()
  const { selection, selContract, selUnit, selUnitCustomer, root, units, customerById, model, data, stationInfo } = k
  if (selection.kind !== 'enhet') return null
  const unitIds = new Set([selection.unitId])
  // Rubrikens etikett: Region, Enhet eller "Enhet i Centrum" (regionskund)
  const unitRegion =
    selUnitCustomer && root.is_regional
      ? selUnitCustomer.is_regional
        ? selUnitCustomer
        : selUnitCustomer.region_customer_id
          ? customerById.get(selUnitCustomer.region_customer_id) ?? null
          : null
      : null
  const kind = selUnitCustomer ? regionalKindLabel(selUnitCustomer, root) : null
  const kindLabel = kind === 'Enhet' && unitRegion && unitRegion.id !== selUnitCustomer?.id ? `Enhet i ${customerRowName(unitRegion)}` : kind
  const isRegion = k.selectedRegionId === selection.unitId
  // Regionens enheter som tabell: takt i avtalet, stationer och ärenden
  const regionUnits: RegionUnitRow[] | null = isRegion
    ? unitsInRegion(selection.unitId, units).map((u) => {
        const tu = findUnit(model, u.id)
        const utc = tu ? findContract(model, tu.contractId) : null
        const cs = utc ? data.contractSites.find((x) => x.contract_id === utc.contract.id && x.customer_id === u.id && !x.active_to) : undefined
        return {
          id: u.id,
          name: customerRowName(u),
          address: u.contact_address?.trim() || null,
          takt:
            tu && utc
              ? taktText(cs?.visit_frequency ?? utc.contract.visit_frequency, cs?.visits_per_year ?? utc.contract.visits_per_year, tu.serviceMode === 'on_demand')
              : 'inget avtal',
          stations: stationInfo ? stationInfo.total.get(u.id) ?? 0 : null,
          cases: k.caseCounts[u.id] ?? 0,
          selection: { kind: 'enhet', contractId: tu?.contractId ?? null, unitId: u.id },
        }
      })
    : null
  // Enheterna och Hantera regioner ligger under Enheter och regioner
  const toUnits = k.onDataChanged
    ? () => {
        k.select(KUND)
        k.openSection('enheter')
      }
    : undefined
  const unitCard = (
    <UnitCard
      color={unitRegion ? k.regionColors.get(unitRegion.id) ?? null : null}
      onManageRegions={isRegion && root.is_regional && root.organization_id ? toUnits : undefined}
      onEdit={k.onDataChanged && selContract && selUnit ? () => k.openSection('enheter') : undefined}
      regionUnits={regionUnits}
      onSelect={k.select}
      onAddUnit={isRegion ? toUnits : undefined}
      unit={selUnit}
      unitName={k.urvalsNamn}
      kindLabel={kindLabel}
      site={selUnitCustomer}
      region={unitRegion}
      hq={root}
      tc={selContract}
      inspections={data.inspections}
      stations={stationInfo}
      lines={selContract && k.contractLines ? k.contractLines.get(selContract.contract.id) ?? [] : null}
      pendingAddonStations={k.pendingStationsFor(selContract?.contract.id ?? null, unitIds)}
    />
  )
  return (
    <div className={TVA_SPALTER}>
      {isRegion && k.selectedRegionId ? (
        <div className="flex flex-col gap-10 min-w-0">
          {unitCard}
          <RegionMapCard
            regionId={k.selectedRegionId}
            regionName={k.urvalsNamn}
            shape={k.regionShapes === null ? undefined : k.regionShapes.get(k.selectedRegionId) ?? null}
            units={k.regionMapUnits}
            indoorByOwner={k.stationer.fel && !k.stationer.rader ? undefined : k.indoorByOwner}
          />
        </div>
      ) : (
        unitCard
      )}
      <Sidospalt todos={selContract ? buildTodos(selContract, k.workItems, unitIds) : []} notesSel={selection} />
    </div>
  )
}

function Innehall() {
  const k = useKundkort()
  const { selection, selContract, selPart } = k
  if (selection.kind === 'kund') return <Kunden />
  if (selection.kind === 'avtal') return <AvtalMedSidospalt contractId={selection.contractId} unitIds={null} notesSel={selection} />
  if (selection.kind === 'del' && selContract && selPart) {
    const unitIds = new Set(selPart.units.map((u) => u.unitId))
    return (
      <div className={TVA_SPALTER}>
        <PartOverview tc={selContract} tp={selPart} onSelect={k.select} />
        <Sidospalt todos={buildTodos(selContract, k.workItems, unitIds)} notesSel={selection} />
      </div>
    )
  }
  if (selection.kind === 'avrop' && selContract) {
    const unitIds = new Set(selContract.avrop.map((u) => u.unitId))
    return (
      <div className={TVA_SPALTER}>
        <AvropOverview tc={selContract} onSelect={k.select} />
        <Sidospalt todos={buildTodos(selContract, k.workItems, unitIds)} notesSel={selection} />
      </div>
    )
  }
  if (selection.kind === 'enhet') return <Enhet />
  return selContract ? <ContractUnitsOverview units={selContract.units} onSelect={k.select} /> : null
}

export default function Oversikt() {
  const k = useKundkort()
  return (
    <>
      <Felrutor mangder={AVSNITTETS_MANGDER.oversikt} />
      {k.stationer.fel && (
        <div className="mb-4">
          <Felruta mangd="stationerna" detalj={k.stationer.fel} onForsokIgen={k.stationer.lasOm} />
        </div>
      )}
      <Innehall />
    </>
  )
}
