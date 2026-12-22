// src/components/admin/customers/record/kundkort2/FaktureringsRegler.tsx
// Avtalets faktureringsregler (kundkort 3, etapp 11): frekvens och
// ankarmånad, perioder utan faktura och nästa faktura (ContractPremiumSection
// del="fakturering"), avtalsåret och tilläggsreglerna
// (ContractBillingModePanel) och faktureringsgrupperna för tillägg
// (AddonBillingGroupsPanel, bara med tilläggsregeln Följer premien).
// Flyttad ur gruppen Fakturering i AvtalsGrupper.tsx; FaktureringGrupp
// visar nu den här komponenten. Fakturering och intäkter, Så faktureras
// kunden, öppnar gruppen härifrån.
//
// Ärenden faktureras (per ärende eller samlat per månad) ligger på ett
// ställe: AdhocGroupingRow. Den står på kundnivå i Så faktureras kunden och
// visas här bara när avtalets kundrad är en annan än kunden (avropsavtal på
// en enhet), annars skulle samma val stå två gånger.

import type { GruppData } from './AvtalsGrupper'
import ContractPremiumSection from '../ContractPremiumSection'
import ContractBillingModePanel from '../ContractBillingModePanel'
import AddonBillingGroupsPanel from '../AddonBillingGroupsPanel'
import AdhocGroupingRow from '../AdhocGroupingRow'
import { FALT_KOMPAKT, KUNDKORT_INK } from './styles'

export default function FaktureringsRegler({ d }: { d: GruppData }) {
  const c = d.contract
  const adhocHar = d.adhoc && d.adhoc.customerId !== d.root.id ? d.adhoc : null
  return (
    <div>
      <ContractPremiumSection
        del="fakturering"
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
      <p className="mt-4 pt-3 border-t border-slate-800 text-sm text-slate-400">
        Faktureras {d.invoiceMode === 'consolidated' ? 'på kundens samlingsfaktura, som egen rad' : 'på egen faktura'}. Samlingsfakturan väljs för hela
        kunden under Så faktureras kunden.
      </p>
      <ContractBillingModePanel
        contract={c}
        archived={false}
        canApprove={d.canApprove}
        oneflowUrl={d.oneflowUrl}
        adhoc={null}
        focusAnchor={d.focusAnchor}
        onChanged={d.onBillingModeChanged}
        onOpenPlan={d.onOpenPlan}
      />
      {adhocHar && (
        <dl className="mt-4 pt-3 border-t border-slate-800">
          <AdhocGroupingRow customerId={adhocHar.customerId} value={adhocHar.value} canEdit={adhocHar.canEdit} onSaved={d.onBillingModeChanged} />
        </dl>
      )}
      {/* Faktureringsgrupper: bara nya tilläggsregler */}
      {c.addon_rules === 'v2' && (
        <div className="mt-4 pt-3 border-t border-slate-800">
          <AddonBillingGroupsPanel contract={c} archived={false} unitNameOf={d.unitNameOf} reloadKey={d.contentReloadKey} onChanged={d.onBillingModeChanged} />
        </div>
      )}
    </div>
  )
}
