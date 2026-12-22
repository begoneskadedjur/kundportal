// src/components/admin/customers/record/kundkort2/KundensAvtalsfakturering.tsx
// Kundens avtalsfakturering under Inställningar på kundnivå: samlingsfaktura
// eller en faktura per avtal och Kontrollera fakturorna. Samma val som gemet
// ovanför pappren i gamla avtalskartan, samma anrop
// (ContractScopeService.setContractInvoiceMode, indexContracts).
//
// Kundkort 3, etapp 9: Indexera alla avtal (bara admin) ligger i
// IndexeraAllaAvtal och visas under Priser och prislista, Prisjustering.
// Etapp 11: valet samlingsfaktura eller en faktura per avtal ligger i
// FakturorPerAvtalVal och visas som regeln Flera avtal i Så faktureras kunden.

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
  /** Används inte längre här (Indexera alla flyttade till Priser och prislista) */
  isAdmin: boolean
  canEdit: boolean
  onOpenPlan: () => void
  onChanged: () => void | Promise<void>
  /** Fler faktarader i samma sektion (Ärenden faktureras) */
  children?: ReactNode
}

/** Summan av årspremierna som gäller i dag för kundens levande avtal */
function useArssumma(papers: RecordContract[], premiumEvents: RecordPremiumEvent[]): number {
  return useMemo(
    () => papers.reduce((s, c) => s + (contractEffectiveAnnualValue(c, premiumEvents.filter((e) => e.contract_id === c.id)) ?? 0), 0),
    [papers, premiumEvents]
  )
}

/** Kundens val: samlingsfaktura eller en faktura per avtal (contract_invoice_mode) */
function avtalensFakturaLage(root: RecordCustomer): 'per_contract' | 'consolidated' {
  return (root as unknown as { contract_invoice_mode?: string | null }).contract_invoice_mode === 'consolidated' ? 'consolidated' : 'per_contract'
}

/**
 * Valet Enskilda fakturor eller Samlingsfaktura med sparandet. Visas i
 * Så faktureras kunden (regeln Flera avtal) och i rutan nedan.
 */
export function FakturorPerAvtalVal({
  root,
  canEdit,
  onChanged,
}: {
  root: RecordCustomer
  canEdit: boolean
  onChanged: () => void | Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const invoiceMode = avtalensFakturaLage(root)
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
  return (
    <span role="radiogroup" aria-label="Årspremierna faktureras" className="flex flex-col sm:flex-row sm:flex-wrap gap-x-5">
      {(['per_contract', 'consolidated'] as const).map((m) => (
        <label key={m} className="inline-flex items-center gap-2 min-h-[36px] text-sm text-slate-200 cursor-pointer">
          <input
            type="radio"
            name={`avtalens-fakturor-${root.id}`}
            checked={invoiceMode === m}
            disabled={!canEdit || busy}
            onChange={() => void setInvoiceMode(m)}
            className="w-4 h-4 border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]"
          />
          {m === 'per_contract' ? 'Enskilda fakturor, varje avtal för sig' : 'Samlingsfaktura, en rad per avtal'}
        </label>
      ))}
    </span>
  )
}

export default function KundensAvtalsfakturering({ root, papers, premiumEvents, canEdit, onOpenPlan, onChanged, children }: Props) {
  const annualSum = useArssumma(papers, premiumEvents)

  if (papers.length === 0) return null

  return (
    <div>
      <Sektion
        rubrik="Avtalens fakturering"
        hjalp={KUND_HJALP.avtalensFakturering}
        hoger={
          <span className="inline-flex flex-wrap items-baseline justify-end gap-x-3">
            <button type="button" onClick={onOpenPlan} className={SEKTION_LANK}>
              Kontrollera fakturorna
            </button>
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
                  <span>Årspremierna faktureras</span>
                  <InfoTip text={KUND_HJALP.arspremierna} etikett="Årspremierna faktureras" />
                </span>
              }
              bred
            >
              <FakturorPerAvtalVal root={root} canEdit={canEdit} onChanged={onChanged} />
            </Fakta>
          )}
          {children}
        </FaktaLista>
      </Sektion>
    </div>
  )
}

/**
 * Indexera alla kundens avtal (bara admin, beslut 2026-12-02): knappen och
 * rutan med bekräftelsen. Samma anrop och texter som förut.
 */
export function IndexeraAllaAvtal({
  papers,
  premiumEvents,
  isAdmin,
  onChanged,
  knappKlass,
  children = 'Indexera alla avtal',
}: {
  papers: RecordContract[]
  premiumEvents: RecordPremiumEvent[]
  isAdmin: boolean
  onChanged: () => void | Promise<void>
  knappKlass: string
  children?: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [indexOpen, setIndexOpen] = useState(false)
  const annualSum = useArssumma(papers, premiumEvents)
  const periodStarts = useMemo(() => papers.map((c) => ({ id: c.id, name: contractDisplayName(c), date: nextInvoicePeriodStart(c) })), [papers])
  if (papers.length === 0 || !isAdmin) return null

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
    <>
      <button type="button" onClick={() => setIndexOpen(true)} disabled={busy} className={knappKlass}>
        {children}
      </button>
      {indexOpen && (
        <IndexAllModal
          count={papers.length}
          annualSum={annualSum}
          periodStarts={periodStarts}
          busy={busy}
          onClose={() => setIndexOpen(false)}
          onConfirm={(input) => void indexAll(input)}
        />
      )}
    </>
  )
}
