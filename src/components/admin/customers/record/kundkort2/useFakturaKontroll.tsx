// src/components/admin/customers/record/kundkort2/useFakturaKontroll.tsx
// Kontrollera fakturorna i nya kundkortet: samma flöde som gemets och § 6:s
// "kontrollera" i gamla avtalskartan. Planen räknas fram för kunden, jämförs
// med fakturorna och visas i BillingPlanPreviewModal innan något skrivs.
// Används av Att göra (Faktura att skapa), knappen Kontrollera fakturorna i
// Fakturering och intäkter (kundkort 3, etapp 11) och avtalets
// faktureringsregler (Planera fakturor). Ingen ny fakturalogik: samma anrop som
// kartan (ContractInvoiceGenerator).

import { useState } from 'react'
import toast from 'react-hot-toast'
import BillingPlanPreviewModal from '../../BillingPlanPreviewModal'
import { ContractInvoiceGenerator, type BillingPlan, type BillingPlanEntry } from '../../../../../services/contractInvoiceGenerator'
import { hasFortnoxCheckCandidates } from '../../../../../services/fortnoxPlanCheck'
import { ContractDraftSync } from '../../../../../services/contractDraftSync'
import { isoDate } from './agreement'

export interface FakturaKontroll {
  /** Räkna fram planen och öppna rutan (eller ge beskedet att allt stämmer) */
  open: () => Promise<void>
  /** Rutan, renderas en gång i kundkortet */
  element: React.ReactNode
  /** Bumpas när planen skrivits, så att panelen läser om sin fakturaplan */
  appliedKey: number
  /** Planen räknas fram (knappen visar att något händer) */
  laddar: boolean
}

export function useFakturaKontroll(rootId: string, onChanged: () => void | Promise<void>): FakturaKontroll {
  const [plan, setPlan] = useState<BillingPlan | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [handEditedIds, setHandEditedIds] = useState<Set<string>>(() => new Set())
  const [appliedKey, setAppliedKey] = useState(0)

  const open = async () => {
    setLoading(true)
    setIsOpen(true)
    try {
      const plans = await ContractInvoiceGenerator.planCombinedForCustomer(rootId)
      const merged = ContractInvoiceGenerator.mergePlans(rootId, plans)
      // Handändrade utkast märks i rutan (samma flaggor som kartan läste)
      const existingIds = [...new Set(merged.entries.map((e) => e.existingId).filter((id): id is string => !!id))]
      ContractDraftSync.getHandEditedFlags(existingIds)
        .then((flags) => setHandEditedIds(new Set([...flags.entries()].filter(([, v]) => v === 'hand_edited').map(([k]) => k))))
        .catch((err) => console.warn('[Kundkortet] Handflaggorna kunde inte läsas:', err))
      setPlan(merged)
      // Passerade perioder utan faktura och utkast för perioder som börjat
      // håller rutan öppen (registrera utanför portalen, kontroll mot Fortnox).
      if (
        merged.summary.create + merged.summary.update + merged.summary.delete + merged.summary.historical + merged.summary.uncovered === 0 &&
        !hasFortnoxCheckCandidates(merged)
      ) {
        setIsOpen(false)
        setPlan(null)
        toast.success(
          merged.summary.uncovered > 0
            ? `Fakturorna stämmer redan. ${merged.summary.uncovered} passerad period saknar faktura i portalen, koppla den under Fakturering och intäkter, Så faktureras kunden.`
            : 'Fakturorna stämmer redan med avtalen.'
        )
      }
    } catch (err) {
      setIsOpen(false)
      toast.error(err instanceof Error ? err.message : 'Kunde inte beräkna fakturaplanen')
    } finally {
      setLoading(false)
    }
  }

  /** Passerad period utan faktura: registrera som fakturerad utanför portalen och räkna om planen */
  const markOutside = async (entry: BillingPlanEntry, input: { amount: number; invoicedAt: string; note: string | null }) => {
    if (!entry.planned) return
    await ContractInvoiceGenerator.markPeriodInvoicedOutside(rootId, entry.contractId ?? null, entry.planned, input)
    toast.success(`Perioden ${isoDate(entry.planned.periodStart)} är registrerad som fakturerad utanför portalen.`)
    await onChanged()
    setAppliedKey((k) => k + 1)
    await open()
  }

  /** Planen kommer från rutan: efter Fortnox-kontrollen och användarens val */
  const apply = async (checked: BillingPlan) => {
    try {
      const r = await ContractInvoiceGenerator.apply(checked)
      const linked = r.linkedIds?.length ?? 0
      toast.success(
        `Fakturor: ${r.createdIds.length} nya, ${r.updatedIds.length} uppdaterade, ${r.deletedIds.length} borttagna` +
          (linked ? `, ${linked} kopplade till Fortnox${r.indexedSteps ? ` (${r.indexedSteps} indexsteg)` : ''}` : '') +
          '.'
      )
      if (r.fortnoxSkipped) toast(`${r.fortnoxSkipped} Fortnox-koppling hoppades över (inget val, eller utkastet ändrat).`)
      for (const msg of r.indexErrors ?? []) toast.error(`Indexsteget kunde inte läggas: ${msg}`)
      setIsOpen(false)
      setPlan(null)
      await onChanged()
      setAppliedKey((k) => k + 1)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte applicera fakturaplanen')
    }
  }

  const element = (
    <BillingPlanPreviewModal
      isOpen={isOpen}
      plan={plan}
      loading={loading}
      handEditedIds={handEditedIds}
      onConfirm={(checked) => void apply(checked)}
      onMarkOutside={markOutside}
      onCancel={() => {
        setIsOpen(false)
        setPlan(null)
      }}
    />
  )

  return { open, element, appliedKey, laddar: loading }
}
