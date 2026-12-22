// src/components/admin/customers/record/kundkort2/PremieGrupp.tsx
// Premien och prisjusteringen, utbrutna ur FaktureringGrupp (kundkort 3,
// etapp 9). Samma komponenter och samma skrivningar som förut:
// - Korrigera pris (ContractPriceCorrection, bara admin, med bekräftelse)
// - § 6 i premieläget (ContractPremiumSection del="premie"): kontrollerat,
//   premie att bekräfta, första årspremien, trappan och stegformuläret
// - Prisjusteringen (ContractIndexSettingsPanel)
// Faktureringsreglerna (frekvens, ankarmånad, avtalsåret) står kvar i
// FaktureringGrupp tills etapp 11. Ingen beräkning ändras här.

import { ContractIndexSettingsPanel, ContractPriceCorrection } from '../ContractIndexPanels'
import ContractPremiumSection from '../ContractPremiumSection'
import type { ReactNode } from 'react'
import type { GruppData } from './AvtalsGrupper'
import { FALT_KOMPAKT, KUNDKORT_INK } from './styles'

/** Stegformuläret öppnas av avsnittets knappar (ny nyckel = nytt formulär) */
export type StegBegaran = { typ: 'step_up' | 'indexation'; nyckel: number }

/**
 * Premien för avtalet. Utan styrning (grupplistan) som i gamla gruppen:
 * Korrigera pris när trappan finns, sedan § 6 med trappan och stegknapparna.
 * Avsnittet Priser och prislista ritar trappan och knapparna själv och skickar
 * med vilket formulär som är öppet.
 */
export function PremieGrupp({
  d,
  styrd,
}: {
  d: GruppData
  styrd?: { korrigera: boolean; steg: StegBegaran | null }
}) {
  const c = d.contract
  const visaKorrigera = styrd ? styrd.korrigera && d.premiumEvents.length > 0 : d.premiumEvents.length > 0
  return (
    <div>
      {/* Korrigera pris (bara admin, med bekräftelse) när avtalet har en premietrappa.
          Utan trappa sätts första startpriset i formuläret nedan, som förut. */}
      {visaKorrigera && (
        <div className={styrd ? 'rounded-xl border border-slate-700 px-4 py-3 mb-3' : 'pb-3 mb-3 border-b border-slate-800'}>
          <ContractPriceCorrection contract={c} premiumEvents={d.premiumEvents} annualInForce={d.annualInForce} archived={false} onCorrected={d.onPriceCorrected} />
        </div>
      )}
      <ContractPremiumSection
        del="premie"
        utanTrappvy={!!styrd}
        stegBegaran={styrd?.steg ?? null}
        contract={c}
        premiumEvents={d.premiumEvents}
        annualInForce={d.annualInForce}
        ink={KUNDKORT_INK}
        inputClass={FALT_KOMPAKT}
        archived={false}
        mode="settings"
        invoiceMode={d.invoiceMode}
        planEntries={d.planEntries}
        handEditedIds={d.handEditedIds}
        onLinkFortnox={d.onLinkFortnox}
        onSavePremium={d.onSavePremium}
        onConfirmPremium={d.onConfirmPremium}
        onAddPremiumEvent={d.onAddPremiumEvent}
        review={d.review}
        onMarkReviewed={d.onMarkReviewed}
      />
    </div>
  )
}

/** Prisjusteringen: läge, AKI-serie, gränser och mejla kunden */
export function PrisjusteringGrupp({ d, kundkort = false, knappar }: { d: GruppData; kundkort?: boolean; knappar?: ReactNode }) {
  return (
    <ContractIndexSettingsPanel
      contract={d.contract}
      status={d.indexStatus}
      archived={false}
      onSaved={d.onBillingModeChanged}
      kundkort={kundkort}
      knappar={knappar}
    />
  )
}
