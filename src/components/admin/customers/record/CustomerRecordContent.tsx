// src/components/admin/customers/record/CustomerRecordContent.tsx
// Ingången till kundkortet, delad mellan kundsidan (density='full') och
// peek-panelen i kundlistan (density='peek'). Kunddata kommer från
// useCustomerRecord via anroparen.
//
// Kundkort 3 (4.0.0): full-läget lämnar över till kundkortets ram
// (kundkort3/KundkortRam) med menyn efter ansvar, raden Du tittar på och
// avsnitten. State, data och handlingar bor i kundkort3/KundkortContext.
// Adressen (?avsnitt=, ?urval=, ?under= och alla gamla former som ?tab=,
// ?panel= och ?todo=) läses i src/shared/kundkortUrl.ts.
//
// Peek visar som förut en kompakt version: RecordHeader och avtalskorten
// (kollapsade).

import { useMemo } from 'react'
import { customerRowName, type CustomerRecordData, type Datamangd } from '../../../../hooks/useCustomerRecord'
import RecordHeader from './RecordHeader'
import ContractCard from './ContractCard'
import { nextUpcomingEvent } from './ContractTimelineList'
import { buildUpcomingInvoiceEvents } from './useUpcomingInvoices'
import { KundkortProvider, deriveRecord, useFakturaplan } from './kundkort3/KundkortContext'
import KundkortRam from './kundkort3/KundkortRam'

function WhisperHeader({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs uppercase tracking-wide text-slate-500 mb-3">{children}</h2>
}

interface Props {
  data: CustomerRecordData
  /** T.ex. "/admin/befintliga-kunder" */
  basePath: string
  /** 'full' = hela sidan med meny och avsnitt, 'peek' = kompakt högerpanel */
  density: 'peek' | 'full'
  /** Refetch efter mutation. Saknas den kan kortet bara läsas. */
  onDataChanged?: () => void | Promise<void>
  /** Försök igen för en datamängd som inte gick att hämta (useCustomerRecord.retry) */
  onRetry?: (m: Datamangd) => void | Promise<void>
  /** Ett avsnitt behöver mängden (useCustomerRecord.begar, lata mängder) */
  onBegar?: (m: Datamangd) => void
}

export default function CustomerRecordContent({ data, basePath, density, onDataChanged, onRetry, onBegar }: Props) {
  if (density === 'peek') return <PeekContent data={data} basePath={basePath} />
  return (
    <KundkortProvider data={data} basePath={basePath} onDataChanged={onDataChanged} onRetry={onRetry} onBegar={onBegar}>
      <KundkortRam />
    </KundkortProvider>
  )
}

/** Peek: kompakt version, huvudet och avtalskorten (kollapsade, expanderbara) */
function PeekContent({ data, basePath }: { data: CustomerRecordData; basePath: string }) {
  const derived = useMemo(() => deriveRecord(data), [data])
  const { customer, root, units } = data
  const {
    customerById,
    additionsByCustomer,
    billingByCustomer,
    premiumByContract,
    sitesByContract,
    realContracts,
    liveContracts,
    activeContracts,
    familyAnnualValue,
    contractDistribution,
    baseTimelineEvents,
  } = derived

  // Nästa händelse i huvudet: avtalens datum och kommande fakturor ur planeraren
  const { upcoming, beyond } = useFakturaplan(data, liveContracts)
  const nextEvent = useMemo(
    () => nextUpcomingEvent([...baseTimelineEvents, ...buildUpcomingInvoiceEvents(upcoming, beyond, liveContracts)]),
    [baseTimelineEvents, upcoming, beyond, liveContracts]
  )

  // Regionskund: regionen en vanlig enhet ligger i
  const regionRow = root.is_regional && !customer.is_regional && customer.region_customer_id ? units.find((u) => u.id === customer.region_customer_id) : undefined

  return (
    <div>
      <RecordHeader
        customer={customer}
        root={root}
        unitsCount={units.length}
        regionsCount={root.is_regional ? units.filter((u) => u.is_regional).length : 0}
        regionName={regionRow ? customerRowName(regionRow) : null}
        familyAnnualValue={familyAnnualValue}
        activeContractsCount={activeContracts.length}
        contractDistribution={contractDistribution}
        nextEvent={nextEvent}
        basePath={basePath}
      />
      <section className="mt-5">
        <WhisperHeader>
          Avtal ({realContracts.length})
          {familyAnnualValue > 0 && <span className="tabular-nums"> · {familyAnnualValue.toLocaleString('sv-SE')} kr/år</span>}
        </WhisperHeader>
        <div className="space-y-3">
          {realContracts.map((contract) => {
            const owner = customerById.get(contract.customer_id ?? '') ?? root
            return (
              <ContractCard
                key={contract.id}
                contract={contract}
                owner={owner}
                root={root}
                additions={additionsByCustomer.get(owner.id) ?? []}
                billingItems={billingByCustomer.get(owner.id) ?? []}
                premiumEvents={premiumByContract.get(contract.id) ?? []}
                contractSites={sitesByContract.get(contract.id) ?? []}
                customerById={customerById}
                compact={false}
              />
            )
          })}
        </div>
        {realContracts.length === 0 && <p className="text-sm text-slate-500">Inga avtal registrerade för kunden.</p>}
      </section>
    </div>
  )
}
