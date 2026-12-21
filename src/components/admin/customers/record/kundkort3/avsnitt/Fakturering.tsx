// src/components/admin/customers/record/kundkort3/avsnitt/Fakturering.tsx
// Avsnittet Fakturering och intäkter (etapp 4: befintliga paneler flyttade
// hit) med fyra underflikar:
// - Så faktureras kunden: kundens avtalsfakturering (samlingsfaktura,
//   Indexera alla, Kontrollera fakturorna), ärenden per ärende eller per
//   månad, fakturavägen och avtalets referenser.
// - Fakturor och kommande: fakturakedjan med kommande fakturor.
// - Intäkter.
// - Betalningsspärr.
// Underfliken ligger i adressen (?under=) men läggs inte i historiken.
// Byggs om i etapp 11.

import { useState, type ReactNode } from 'react'
import { customerRowName } from '../../../../../../hooks/useCustomerRecord'
import BillingChainSection from '../../BillingChainSection'
import RevenueSection from '../../RevenueSection'
import PaymentBlockSection from '../../PaymentBlockSection'
import AdhocGroupingRow from '../../AdhocGroupingRow'
import InvoiceDeliveryPanel from '../../../../invoicing/InvoiceDeliveryPanel'
import KundensAvtalsfakturering from '../../kundkort2/KundensAvtalsfakturering'
import { FaktaLista, Sektion } from '../../kundkort2/ui'
import { useKundkort } from '../KundkortContext'
import { AvtalsGrupperFor, FinnsUnder, Mangder, MedAvtal, PlanFelruta, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER, FAKTURERING_FLIKAR, type FaktureringUnder } from '../avsnitt'

/** Kundens avtalsfakturering med raden Ärenden per ärende eller per månad (används även i Priser) */
export function Kundfakturering() {
  const k = useKundkort()
  const adhocRad = (
    <AdhocGroupingRow customerId={k.customer.id} value={k.customer.adhoc_invoice_grouping} canEdit={k.canEdit} onSaved={() => k.onDataChanged?.()} />
  )
  if (!k.onDataChanged) {
    return (
      <Sektion rubrik="Fakturering" label="Fakturering">
        <FaktaLista>{adhocRad}</FaktaLista>
      </Sektion>
    )
  }
  return (
    <KundensAvtalsfakturering
      root={k.root}
      papers={k.papers}
      premiumEvents={k.data.premiumEvents}
      isAdmin={k.isAdmin}
      canEdit={k.canEdit}
      onOpenPlan={() => void k.fakturaKontroll.open()}
      onChanged={k.handleChanged}
    >
      {adhocRad}
    </KundensAvtalsfakturering>
  )
}

function SaFaktureras() {
  const k = useKundkort()
  // Avtalsdag att kontrollera (anchor_verify) landar här: gruppen Fakturering
  // visas då med kontrollformuläret öppet, och står kvar medan gruppen används
  const [avtalsdagFor, setAvtalsdagFor] = useState<string | null>(null)
  const ankare = k.settingsOpen?.focusAnchor && k.settingsOpen.group === 'fakturering' ? k.settingsOpen.contractId : null
  if (ankare && ankare !== avtalsdagFor) setAvtalsdagFor(ankare)
  return (
    <Mangder mangder={AVSNITTETS_MANGDER['fakturering.sa']} visaVidFel>
      {() => (
        <div className="flex flex-col gap-10 min-w-0">
          <Kundfakturering />
          <FinnsUnder
            text="Frekvens, ankarmånad och avtalsår ställs in under Priser och prislista tills avsnittet byggts om."
            knapp="Priser och prislista"
            onClick={() =>
              k.avsnittetsAvtal && !k.avsnittetsAvtal.contract.fromCustomerRow
                ? k.openSettingsGroup(k.avsnittetsAvtal.contract.id, 'fakturering')
                : k.openSection('priser')
            }
          />
          <InvoiceDeliveryPanel
            variant="sektion"
            customerId={k.customer.id}
            canEdit={k.canEdit}
            actorName={k.profile?.display_name || k.profile?.email || 'Okänd'}
            onSaved={() => k.onDataChanged?.()}
          />
          {k.model.contracts.length > 0 && (
            <MedAvtal>
              {(tc) =>
                avtalsdagFor === tc.contract.id ? (
                  <AvtalsGrupperFor tc={tc} grupper={['fakturering', 'referenser']} rubrik="Avtalsdag och referenser" />
                ) : (
                  <AvtalsGrupperFor tc={tc} grupper={['referenser']} rubrik="Referenser på fakturan" />
                )
              }
            </MedAvtal>
          )}
        </div>
      )}
    </Mangder>
  )
}

function Fakturor() {
  const k = useKundkort()
  const { unitsF, contractsF, invoicesF, casesF, billingF } = k.filtered
  return (
    <>
      <PlanFelruta />
      <Mangder mangder={AVSNITTETS_MANGDER['fakturering.fakturor']}>
        {() => (
          <BillingChainSection
            root={k.root}
            units={unitsF}
            contracts={contractsF}
            invoices={invoicesF}
            cases={casesF}
            billingItems={billingF}
            sharedUpcoming={k.sharedUpcoming}
          />
        )}
      </Mangder>
    </>
  )
}

function Intakter() {
  const k = useKundkort()
  const { unitsF, invoicesF, additionsF, casesF, billingF, workF } = k.filtered
  return (
    <Mangder mangder={AVSNITTETS_MANGDER['fakturering.intakter']}>
      {() => (
        <RevenueSection root={k.root} units={unitsF} invoices={invoicesF} additions={additionsF} cases={casesF} billingItems={billingF} workItems={workF} />
      )}
    </Mangder>
  )
}

function Sparr() {
  const k = useKundkort()
  return (
    <PaymentBlockSection
      customerId={k.customer.id}
      customerName={customerRowName(k.customer)}
      version={k.paymentBlockVersion}
      onChanged={k.bumpPaymentBlock}
      basePath={k.basePath}
    />
  )
}

const INNEHALL: Record<FaktureringUnder, () => ReactNode> = {
  sa: () => <SaFaktureras />,
  fakturor: () => <Fakturor />,
  intakter: () => <Intakter />,
  sparr: () => <Sparr />,
}

export default function Fakturering() {
  const k = useKundkort()
  const aktiv: FaktureringUnder = k.under ?? 'sa'
  // Underflikarna monteras vid första besöket och göms sedan med hidden
  const [besokta, setBesokta] = useState<ReadonlySet<FaktureringUnder>>(() => new Set([aktiv]))
  if (!besokta.has(aktiv)) setBesokta(new Set([...besokta, aktiv]))
  return (
    <>
      <div className="border-b border-slate-800 mb-5">
        <div role="tablist" aria-label="Fakturering och intäkter" className="flex flex-wrap items-center gap-x-5">
          {FAKTURERING_FLIKAR.map((f) => {
            const active = aktiv === f.id
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => k.setUnder(f.id)}
                className={`min-h-[44px] text-sm border-b-2 -mb-px whitespace-nowrap transition-colors ${
                  active ? 'border-[#20c58f] text-slate-50 font-semibold' : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {f.rubrik}
              </button>
            )
          })}
        </div>
      </div>
      <Urvalstext />
      {FAKTURERING_FLIKAR.filter((f) => besokta.has(f.id)).map((f) => (
        <div key={f.id} role="tabpanel" aria-label={f.rubrik} hidden={aktiv !== f.id}>
          {INNEHALL[f.id]()}
        </div>
      ))}
    </>
  )
}
