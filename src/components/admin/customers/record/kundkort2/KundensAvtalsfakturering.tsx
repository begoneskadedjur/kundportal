// src/components/admin/customers/record/kundkort2/KundensAvtalsfakturering.tsx
// Kundens avtalsfakturering under Inställningar på kundnivå: samlingsfaktura
// eller en faktura per avtal, Kontrollera fakturorna och Indexera alla avtal
// (bara admin). Samma val som gemet ovanför pappren i gamla avtalskartan,
// samma anrop (ContractScopeService.setContractInvoiceMode, indexContracts).

import { useMemo, useState, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import {
  contractDisplayName,
  contractEffectiveAnnualValue,
  type RecordContract,
  type RecordCustomer,
  type RecordPremiumEvent,
} from '../../../../../hooks/useCustomerRecord'
import { ContractScopeService } from '../../../../../services/contractScopeService'
import { nextInvoicePeriodStart } from '../ContractPremiumSection'
import { toastWithDraftSync } from '../draftSyncFeedback'
import { IndexAllModal } from '../contractSettingsModals'
import { isoDate, kr } from './agreement'
import { SEKTION_LANK } from './styles'
import { Fakta, FaktaLista, InfoTip, Sektion } from './ui'
import { KUND_HJALP } from './installningarHjalp'

interface Props {
  root: RecordCustomer
  /** Kundens riktiga levande avtal (kartans papper) */
  papers: RecordContract[]
  premiumEvents: RecordPremiumEvent[]
  isAdmin: boolean
  canEdit: boolean
  onOpenPlan: () => void
  onChanged: () => void | Promise<void>
  /** Fler faktarader i samma sektion (Ärenden faktureras) */
  children?: ReactNode
}

export default function KundensAvtalsfakturering({ root, papers, premiumEvents, isAdmin, canEdit, onOpenPlan, onChanged, children }: Props) {
  const [busy, setBusy] = useState(false)
  const [indexOpen, setIndexOpen] = useState(false)
  const invoiceMode: 'per_contract' | 'consolidated' =
    (root as unknown as { contract_invoice_mode?: string | null }).contract_invoice_mode === 'consolidated' ? 'consolidated' : 'per_contract'
  const annualSum = useMemo(
    () => papers.reduce((s, c) => s + (contractEffectiveAnnualValue(c, premiumEvents.filter((e) => e.contract_id === c.id)) ?? 0), 0),
    [papers, premiumEvents]
  )
  const periodStarts = useMemo(() => papers.map((c) => ({ id: c.id, name: contractDisplayName(c), date: nextInvoicePeriodStart(c) })), [papers])

  if (papers.length === 0) return null

  const setInvoiceMode = async (mode: 'per_contract' | 'consolidated') => {
    if (mode === invoiceMode) return
    setBusy(true)
    try {
      await ContractScopeService.setContractInvoiceMode(root.id, mode)
      toast.success(
        mode === 'consolidated'
          ? 'Årspremierna faktureras nu på en samlad faktura, en rad per avtal. Kontrollera fakturorna för att byta ut befintliga utkast.'
          : 'Varje avtal faktureras nu för sig. Kontrollera fakturorna för att byta ut befintliga utkast.'
      )
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte ändra faktureringsläge')
    } finally {
      setBusy(false)
    }
  }

  const indexAll = async (input: { mode: 'date' | 'period'; effectiveFrom: string; percent: number; note: string | null; includeEquipment: boolean }) => {
    setBusy(true)
    try {
      const targets = papers.map((c) => ({
        contractId: c.id,
        effectiveFrom: input.mode === 'period' ? (periodStarts.find((p) => p.id === c.id)?.date ?? input.effectiveFrom) : input.effectiveFrom,
      }))
      const r = await ContractScopeService.indexContracts(targets, input)
      const already = r.skipped.filter((s) => s.reason === 'redan indexerat').length
      const noPremium = r.skipped.length - already
      const parts = [already ? `${already} var redan indexerade` : '', noPremium ? `${noPremium} utan premie` : ''].filter(Boolean)
      toastWithDraftSync(
        `${r.indexed} avtal indexerade med ${input.percent.toLocaleString('sv-SE')} %${
          input.mode === 'period' ? ' vid nästa periodstart' : ` från ${isoDate(input.effectiveFrom)}`
        }${parts.length ? ` (${parts.join(', ')})` : ''}.`,
        r.draftSync
      )
      setIndexOpen(false)
      await onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte indexera avtalen')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <Sektion
        rubrik="Avtalens fakturering"
        hjalp={KUND_HJALP.avtalensFakturering}
        hoger={
          <span className="inline-flex flex-wrap items-baseline justify-end gap-x-3">
            <button type="button" onClick={onOpenPlan} disabled={busy} className={SEKTION_LANK}>
              Kontrollera fakturorna
            </button>
            {/* Manuell indexering: bara admin (beslut 2026-12-02) */}
            {isAdmin && (
              <button type="button" onClick={() => setIndexOpen(true)} disabled={busy} className={SEKTION_LANK}>
                Indexera alla avtal
              </button>
            )}
          </span>
        }
      >
        <FaktaLista>
          <Fakta etikett="Avtal" bred hjalp={KUND_HJALP.avtal}>
            <span className="tabular-nums">{`${papers.length} avtal, ${kr(annualSum)}/år`}</span>
          </Fakta>
          {papers.length > 1 && (
            <Fakta
              etikett={
                <span className="inline-flex items-center gap-1.5">
                  <span id="avtalens-fakturor">Årspremierna faktureras</span>
                  <InfoTip text={KUND_HJALP.arspremierna} etikett="Årspremierna faktureras" />
                </span>
              }
              bred
            >
              <span role="radiogroup" aria-labelledby="avtalens-fakturor" className="flex flex-col sm:flex-row sm:flex-wrap gap-x-5">
                {(['per_contract', 'consolidated'] as const).map((m) => (
                  <label key={m} className="inline-flex items-center gap-2 min-h-[36px] text-sm text-slate-200 cursor-pointer">
                    <input
                      type="radio"
                      name="avtalens-fakturor"
                      checked={invoiceMode === m}
                      disabled={!canEdit || busy}
                      onChange={() => void setInvoiceMode(m)}
                      className="w-4 h-4 border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]"
                    />
                    {m === 'per_contract' ? 'Enskilda fakturor, varje avtal för sig' : 'Samlingsfaktura, en rad per avtal'}
                  </label>
                ))}
              </span>
            </Fakta>
          )}
          {children}
        </FaktaLista>
      </Sektion>
      {indexOpen && isAdmin && (
        <IndexAllModal
          count={papers.length}
          annualSum={annualSum}
          periodStarts={periodStarts}
          busy={busy}
          onClose={() => setIndexOpen(false)}
          onConfirm={(input) => void indexAll(input)}
        />
      )}
    </div>
  )
}
