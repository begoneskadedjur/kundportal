// src/components/admin/customers/record/kundkort3/KundkortRam.tsx
// Kundkortets ram (kundkort 3, etapp 4, skissen): huvudet, betalningsspärrens
// remsa, raden Du tittar på, menyn efter ansvar till vänster och avsnittet
// till höger. Avsnitten monteras vid första besöket och göms sedan med
// hidden (avmonteras aldrig), utom Stationer och tillägg som drar in Google
// Maps och bara är monterat medan det visas. Rutorna (ärendets läsvy,
// Besluta tillägg, uppgifterna, Nytt avtal, Säg upp, Kontrollera fakturorna)
// ligger här så att de kan öppnas från vilket avsnitt som helst.

import type { ComponentType } from 'react'
import { contractDisplayName, customerRowName } from '../../../../../hooks/useCustomerRecord'
import RecordHeader from '../RecordHeader'
import CaseDetailPanel from '../CaseDetailPanel'
import AddonDecisionModal from '../AddonDecisionModal'
import { PaymentBlockStrip } from '../PaymentBlockSection'
import { AngraUppsagningModal, SagUppAvtaletModal, angraUppsagningen, sagUppAvtalet } from '../AvtalUppsagning'
import UppgiftModal from '../kundkort2/UppgiftModal'
import NyttAvtalModal from '../kundkort2/NyttAvtalModal'
import { KUND } from '../kundkort2/selection'
import { useKundkort } from './KundkortContext'
import Meny, { useAvsnittsRubrik } from './Meny'
import Urvalsrad from './Urvalsrad'
import HittaIKundkortet from './HittaIKundkortet'
import { AvsnittetsId } from './avsnittetsId'
import { AVSNITT, AVSNITT_IDS, type AvsnittId } from './avsnitt'
import Oversikt from './avsnitt/Oversikt'
import AvtalInnehall from './avsnitt/AvtalInnehall'
import Enheter from './avsnitt/Enheter'
import Priser from './avsnitt/Priser'
import Loptid from './avsnitt/Loptid'
import Arenden from './avsnitt/Arenden'
import Stationer from './avsnitt/Stationer'
import Fakturering from './avsnitt/Fakturering'
import Kunduppgifter from './avsnitt/Kunduppgifter'
import Inloggning from './avsnitt/Inloggning'
import Anteckningar from './avsnitt/Anteckningar'

/** Komponenten för varje avsnitt (avsnitt.ts har id, rubrik och ikon) */
export const AVSNITT_KOMPONENT: Record<AvsnittId, ComponentType> = {
  oversikt: Oversikt,
  avtal: AvtalInnehall,
  enheter: Enheter,
  priser: Priser,
  loptid: Loptid,
  arenden: Arenden,
  stationer: Stationer,
  fakturering: Fakturering,
  kund: Kunduppgifter,
  inloggning: Inloggning,
  anteckningar: Anteckningar,
}

/** Avsnitt som bara är monterade medan de visas */
const BARA_NAR_OPPET: ReadonlySet<AvsnittId> = new Set(['stationer'])

function Rutor() {
  const k = useKundkort()
  const lage = k.uppsagningLage
  const stangUppsagning = () => k.setUppsagningOppen(false)
  return (
    <>
      {k.openCase && <CaseDetailPanel caseRow={k.openCase} onClose={() => k.setOpenCase(null)} />}
      {k.addonDecision && (
        <AddonDecisionModal
          key={k.addonDecision.contractId}
          prompt={k.addonDecision}
          onClose={() => k.setAddonDecision(null)}
          onDecided={async () => {
            k.bumpBricks()
            k.refreshWorkItems()
            await k.handleChanged()
          }}
        />
      )}
      {k.uppsagningOppen && lage?.kind === 'sag-upp' && (
        <SagUppAvtaletModal
          contracts={lage.contracts}
          initialId={lage.initialId}
          busy={k.uppsagningBusy}
          onClose={stangUppsagning}
          onConfirm={async (contract, reason) => {
            k.setUppsagningBusy(true)
            try {
              if (await sagUppAvtalet(contract, reason)) {
                stangUppsagning()
                await k.handleChanged()
              }
            } finally {
              k.setUppsagningBusy(false)
            }
          }}
        />
      )}
      {k.uppsagningOppen && lage?.kind === 'angra' && (
        <AngraUppsagningModal
          contract={lage.contract}
          busy={k.uppsagningBusy}
          onClose={stangUppsagning}
          onConfirm={async () => {
            k.setUppsagningBusy(true)
            try {
              if (await angraUppsagningen(lage.contract)) {
                stangUppsagning()
                await k.handleChanged()
              }
            } finally {
              k.setUppsagningBusy(false)
            }
          }}
        />
      )}
      {k.openWorkItem && (
        <UppgiftModal
          key={`${k.openWorkItem.kind}|${k.openWorkItem.contract_id}|${k.openWorkItem.unit_id}|${k.openWorkItem.invoice_id}`}
          item={k.openWorkItem}
          contractLabel={(() => {
            const w = k.openWorkItem
            const c = w.contract_id ? k.realContracts.find((x) => x.id === w.contract_id) : undefined
            return c ? contractDisplayName(c) : null
          })()}
          canApprove={!!k.profile?.can_approve_invoices}
          onClose={() => k.setOpenWorkItem(null)}
          onDone={async () => {
            k.refreshWorkItems()
            await k.handleChanged()
          }}
        />
      )}
      {k.nyttAvtal && (
        <NyttAvtalModal
          root={k.root}
          units={k.units}
          contracts={k.data.contracts}
          initialSource={k.nyttAvtal.source}
          onClose={() => k.setNyttAvtal(null)}
          onCreated={async (id) => {
            await k.handleChanged()
            // Det nya avtalet: Premien under Priser, där årspremien sätts
            k.setSettingsOpen({ contractId: id, group: 'fakturering', focusAnchor: false, jump: Date.now() })
            k.openSection('priser')
            k.setRawUrval(`avtal:${id}`)
          }}
        />
      )}
      {k.fakturaKontroll.element}
      {k.angraFranTidslinje && (
        <AngraUppsagningModal
          contract={k.angraFranTidslinje}
          busy={k.uppsagningBusy}
          onClose={() => k.setAngraFranTidslinje(null)}
          onConfirm={async () => {
            const c = k.angraFranTidslinje
            if (!c) return
            k.setUppsagningBusy(true)
            try {
              if (await angraUppsagningen(c)) {
                k.setAngraFranTidslinje(null)
                await k.handleChanged()
              }
            } finally {
              k.setUppsagningBusy(false)
            }
          }}
        />
      )}
    </>
  )
}

export default function KundkortRam() {
  const k = useKundkort()
  const rubrik = useAvsnittsRubrik()
  const { customer, root, units } = k
  // Regionskund: regionen en vanlig enhet ligger i
  const regionRow = root.is_regional && !customer.is_regional && customer.region_customer_id ? units.find((u) => u.id === customer.region_customer_id) : undefined

  return (
    <div className="min-w-0">
      <RecordHeader
        customer={customer}
        root={root}
        unitsCount={units.length}
        regionsCount={root.is_regional ? units.filter((u) => u.is_regional).length : 0}
        regionName={regionRow ? customerRowName(regionRow) : null}
        familyAnnualValue={k.familyAnnualValue}
        activeContractsCount={k.activeContracts.length}
        contractDistribution={k.contractDistribution}
        nextEvent={k.nextEvent}
        basePath={k.basePath}
        onRedigera={() => k.openSection('kund')}
      />

      <PaymentBlockStrip
        customerId={customer.id}
        version={k.paymentBlockVersion}
        basePath={k.basePath}
        onOpenBilling={() => {
          k.select(KUND)
          k.openSection('fakturering', { under: 'sparr' })
        }}
      />

      <HittaIKundkortet />

      <Urvalsrad />

      <div className="mt-5 grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)] gap-5 items-start">
        <div className="min-w-0 lg:sticky lg:top-4">
          <Meny />
        </div>

        <main className="min-w-0" aria-label={rubrik(k.avsnitt)}>
          {AVSNITT_IDS.map((id) => {
            const visas = k.avsnitt === id
            const monterad = BARA_NAR_OPPET.has(id) ? visas : k.besokta.has(id)
            if (!monterad) return null
            if (id === 'anteckningar' && !k.isOffice) return null
            const Komponent = AVSNITT_KOMPONENT[id]
            return (
              <section key={id} hidden={!visas} aria-labelledby={`avsnitt-${id}`} className="min-w-0">
                <header className="mb-5">
                  <h2 id={`avsnitt-${id}`} className="text-xl font-semibold text-slate-50 break-words">
                    {rubrik(id)}
                  </h2>
                  <p className="text-sm text-slate-400 mt-0.5">{AVSNITT[id].beskrivning}</p>
                </header>
                <AvsnittetsId.Provider value={id}>
                  <Komponent />
                </AvsnittetsId.Provider>
              </section>
            )
          })}
        </main>
      </div>

      <Rutor />
    </div>
  )
}
