// src/components/admin/customers/record/kundkort3/avsnitt/Enheter.tsx
// Avsnittet Enheter och regioner (etapp 4: befintliga paneler flyttade hit).
// Kunden eller avtalet vald: enhetslistan med Lägg till enhet, Hantera
// regioner och Gör om till kund med flera enheter (UnitsSection), Ny del och
// Dela upp i delar. Del vald: delens inställningar. Enhet vald: enhetens
// inställningar. Byggs om i etapp 8.

import Icon from '../../../../../icons/Icon'
import UnitsSection from '../../UnitsSection'
import NyDel from '../../kundkort2/NyDel'
import { AvropSettings, PartSettings, UnitSettings } from '../../kundkort2/SettingsTab'
import { sumOnSite } from '../../kundkort2/useKundkortData'
import { KNAPP_SEKUNDAR } from '../../kundkort2/styles'
import { findContract, type TreeContract } from '../../kundkort2/selection'
import { useKundkort } from '../KundkortContext'
import { FinnsUnder, Mangder } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

function Enhetslista() {
  const k = useKundkort()
  if (!k.showUnitsSection) {
    return (
      <FinnsUnder
        text="Kunden har en plats. Adress, kontakt och kundnummer står under Kunduppgifter."
        avsnitt="kund"
      />
    )
  }
  return (
    <UnitsSection
      rubrik={`${k.root.is_regional ? 'Regioner och enheter' : 'Enheter'} (${k.units.length})`}
      root={k.root}
      units={k.units}
      contracts={k.realContracts}
      contractSites={k.data.contractSites}
      caseCounts={k.caseCounts}
      basePath={k.basePath}
      currentCustomerId={k.customer.id}
      onChanged={k.onDataChanged}
    />
  )
}

/** Ny del och Dela upp i delar för avtalet (kräver avtalets bärande § 4-rad) */
function DelKnappar({ tc }: { tc: TreeContract }) {
  const k = useKundkort()
  const lines = k.contractLines ? k.contractLines.get(tc.contract.id) ?? [] : null
  const canPart = k.canEdit && !!k.onDataChanged && !!lines?.some((l) => l.is_premium_carrier)
  if (!canPart || tc.contract.fromCustomerRow) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => k.openPartWizard(tc.contract.id, 'ny')} className={KNAPP_SEKUNDAR}>
        <Icon name="allman.plus" size={16} />
        Ny del
      </button>
      {tc.parts.length === 0 && (
        <button type="button" onClick={() => k.openPartWizard(tc.contract.id, 'dela')} className={KNAPP_SEKUNDAR}>
          <Icon name="avtalskarta.del" size={16} />
          Dela upp i delar
        </button>
      )}
    </div>
  )
}

function Guide() {
  const k = useKundkort()
  const wizard = k.partWizard
  const tc = wizard ? findContract(k.model, wizard.contractId) : null
  if (!wizard || !tc) return null
  return (
    <NyDel
      key={`${tc.contract.id}-${wizard.mode}`}
      tc={tc}
      lines={k.contractLines ? k.contractLines.get(tc.contract.id) ?? [] : null}
      premiumEvents={k.premiumByContract.get(tc.contract.id) ?? []}
      nextPeriodStart={k.nextPeriodStartFor(tc.contract.id)}
      isAdmin={k.isAdmin}
      mode={wizard.mode}
      onClose={() => k.setPartWizard(null)}
      onSaved={() => {
        k.setPartWizard(null)
        void k.handleChanged()
      }}
    />
  )
}

function Innehall() {
  const k = useKundkort()
  const { selection, selContract, selPart, selUnit, selUnitCustomer, stationInfo } = k
  // Underlaget för premien när delens pris eller enhetens del ändras
  const premieFor = (contractId: string) => ({
    lines: k.contractLines ? k.contractLines.get(contractId) ?? [] : null,
    premiumEvents: k.premiumByContract.get(contractId) ?? [],
    nextPeriodStart: k.nextPeriodStartFor(contractId),
    isAdmin: k.isAdmin,
  })
  if (selection.kind === 'del' && selContract && selPart) {
    return (
      <PartSettings
        tc={selContract}
        tp={selPart}
        onSite={sumOnSite(stationInfo?.byType ?? null, selPart.units.map((u) => u.unitId))}
        onSaved={() => void k.handleChanged()}
        premie={premieFor(selContract.contract.id)}
      />
    )
  }
  if (selection.kind === 'avrop' && selContract) return <AvropSettings tc={selContract} />
  if (selection.kind === 'enhet') {
    if (selContract && selUnit) {
      const cs = selUnit.contractSiteId ? k.data.contractSites.find((x) => x.id === selUnit.contractSiteId) : undefined
      return (
        <div className="flex flex-col gap-10 min-w-0">
          <UnitSettings
            tc={selContract}
            unit={selUnit}
            customer={selUnitCustomer}
            agreedCounts={cs?.agreed_station_counts ?? null}
            onSite={sumOnSite(stationInfo?.byType ?? null, [selUnit.unitId])}
            onSaved={() => void k.handleChanged()}
            premie={premieFor(selContract.contract.id)}
          />
          {k.selectedRegionId === selection.unitId && <Enhetslista />}
        </div>
      )
    }
    return (
      <div className="flex flex-col gap-10 min-w-0">
        <p className="text-sm text-slate-500">Enheten ligger inte i något avtal. Lägg till den i ett avtal under Avtal och innehåll, Omfattning.</p>
        <Enhetslista />
      </div>
    )
  }
  // Kunden eller ett avtal vald: enhetslistan, Ny del och Dela upp
  return (
    <div className="flex flex-col gap-6 min-w-0">
      {k.avsnittetsAvtal && <DelKnappar tc={k.avsnittetsAvtal} />}
      <Enhetslista />
    </div>
  )
}

export default function Enheter() {
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.enheter} visaVidFel>
      {() => (
        <div className="flex flex-col gap-10 min-w-0">
          <Guide />
          <Innehall />
        </div>
      )}
    </Mangder>
  )
}
