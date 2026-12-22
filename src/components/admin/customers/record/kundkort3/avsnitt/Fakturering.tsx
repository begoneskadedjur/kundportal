// src/components/admin/customers/record/kundkort3/avsnitt/Fakturering.tsx
// Avsnittet Fakturering och intäkter (kundkort 3, etapp 11, skissens
// k_multi_fakt_*). Fakturering finns på ett ställe: här. Översikt, Priser och
// Löptid länkar hit.
//
// Överst Att rätta (Att göras rader för avsnittet), sedan underflikarna:
// - Så faktureras kunden: meningen, reglerna med Varför och Ändra,
//   Kontrollera fakturorna (fakturering/SaFaktureras.tsx)
// - Kommande: planerade fakturor med Varför per rad (fakturering/Kommande.tsx)
// - Fakturor: portalens, skapade ur Fortnox och importerade, alla märkta
//   (BillingChainSection)
// - Intäkter (RevenueSection)
// - Betalningsspärr (PaymentBlockSection)
// Underflikarna monteras vid första besöket och göms sedan med hidden.
//
// Underfliken ligger i adressen (?under=).

import { useState, type ReactNode } from 'react'
import { customerRowName } from '../../../../../../hooks/useCustomerRecord'
import BillingChainSection from '../../BillingChainSection'
import RevenueSection from '../../RevenueSection'
import PaymentBlockSection from '../../PaymentBlockSection'
import { useKundkort } from '../KundkortContext'
import { Mangder, PlanFelruta, Urvalstext } from '../delar'
import { AVSNITTETS_MANGDER, FAKTURERING_FLIKAR, type FaktureringUnder } from '../avsnitt'
import SaFaktureras from '../fakturering/SaFaktureras'
import Kommande from '../fakturering/Kommande'
import AttRatta from '../fakturering/AttRatta'

function Fakturor() {
  const k = useKundkort()
  const { unitsF, contractsF, invoicesF, casesF, billingF } = k.filtered
  return (
    <Mangder mangder={AVSNITTETS_MANGDER['fakturering.fakturor']}>
      {() => (
        <BillingChainSection root={k.root} units={unitsF} contracts={contractsF} invoices={invoicesF} cases={casesF} billingItems={billingF} />
      )}
    </Mangder>
  )
}

function KommandeFlik() {
  return (
    <>
      <PlanFelruta />
      <Mangder mangder={AVSNITTETS_MANGDER['fakturering.kommande']}>{() => <Kommande />}</Mangder>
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
  kommande: () => <KommandeFlik />,
  fakturor: () => <Fakturor />,
  intakter: () => <Intakter />,
  sparr: () => <Sparr />,
}

export default function Fakturering() {
  const k = useKundkort()
  // Antalet rader i Kommande står i flikens rubrik
  const antalKommande = k.upcoming === null ? null : k.upcoming.length + k.beyond.length
  const aktiv: FaktureringUnder = k.under ?? 'sa'
  const valj = (f: FaktureringUnder) => k.setUnder(f)
  // Underflikarna monteras vid första besöket och göms sedan med hidden
  const [besokta, setBesokta] = useState<ReadonlySet<FaktureringUnder>>(() => new Set([aktiv]))
  if (!besokta.has(aktiv)) setBesokta(new Set([...besokta, aktiv]))
  return (
    <>
      <AttRatta onReglerOppnade={() => valj('sa')} />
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
                onClick={() => valj(f.id)}
                className={`min-h-[44px] text-sm border-b-2 -mb-px whitespace-nowrap transition-colors ${
                  active ? 'border-[#20c58f] text-slate-50 font-semibold' : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {f.rubrik}
                {f.id === 'kommande' && antalKommande != null && antalKommande > 0 ? ` (${antalKommande})` : ''}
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
