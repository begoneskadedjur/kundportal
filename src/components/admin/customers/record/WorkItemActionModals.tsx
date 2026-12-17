// src/components/admin/customers/record/WorkItemActionModals.tsx
// Rutorna för arbetslistans åtgärder: anteckning vid efterskänk eller
// fakturera igen, och välj ärende för en station utan ärende. Delas av gamla
// avtalskartans arbetslista och nya kundkortets uppgiftsruta.

import { useEffect, useState } from 'react'
import Modal from '../../../ui/Modal'
import { supabase } from '../../../../lib/supabase'
import type { ContractWorkItem } from '../../../../shared/contractWorkItems'

export function CoverageDecisionModal({
  title,
  item,
  intro,
  noteLabel,
  noteOptional = false,
  confirmLabel,
  busy,
  onClose,
  onConfirm,
}: {
  title: string
  item: ContractWorkItem
  intro: string
  noteLabel: string
  noteOptional?: boolean
  confirmLabel: string
  busy: boolean
  onClose: () => void
  onConfirm: (note: string) => void | Promise<void>
}) {
  const [note, setNote] = useState('')
  const valid = noteOptional || note.trim().length > 0
  return (
    <Modal isOpen onClose={onClose} usePortal size="sm" title={title}
      subtitle={`${item.unit_name ?? item.root_name} · faktura ${item.invoice_number ?? item.case_number ?? 'utan nummer'}`}>
      <div className="p-4 space-y-3">
        <p className="text-xs text-slate-400">{intro}</p>
        <label className="block text-xs font-medium text-slate-400">
          {noteLabel}
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            autoFocus
            className="mt-1 w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:ring-2 focus:ring-[#20c58f] focus:outline-none"
          />
        </label>
        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-700/50">
          <button type="button" onClick={onClose} disabled={busy} className="text-xs text-slate-400 hover:text-slate-200">
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => valid && void onConfirm(note.trim())}
            disabled={!valid || busy}
            className="bg-[#20c58f] text-[#fff] text-sm font-semibold rounded-xl px-4 py-2 hover:brightness-110 disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export interface CaseOption {
  id: string
  case_number: string | null
  title: string | null
  status: string | null
  created_at: string | null
}

export function ChooseCaseModal({
  item,
  busy,
  onClose,
  onConfirm,
}: {
  item: ContractWorkItem
  busy: boolean
  onClose: () => void
  onConfirm: (caseId: string) => void | Promise<void>
}) {
  const [cases, setCases] = useState<CaseOption[] | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const ids = [item.unit_id, item.root_customer_id].filter((x): x is string => !!x)
      const { data } = await supabase
        .from('cases')
        .select('id, case_number, title, status, created_at')
        .in('customer_id', ids)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(40)
      if (!cancelled) setCases((data ?? []) as CaseOption[])
    })()
    return () => {
      cancelled = true
    }
  }, [item.unit_id, item.root_customer_id])

  return (
    <Modal isOpen onClose={onClose} usePortal size="sm" title="Välj ärende"
      subtitle={`${item.station_count} ${item.station_count === 1 ? 'station' : 'stationer'} på ${item.unit_name ?? item.root_name}`}>
      <div className="p-4 space-y-3">
        <p className="text-xs text-slate-400">
          Välj ärendet där stationen sattes ut. Är ärendet öppet hamnar pro rata där, annars tar nästa planering det som en egen faktura.
        </p>
        {cases === null ? (
          <p className="text-xs text-slate-500 py-4 text-center">Hämtar ärenden</p>
        ) : cases.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">Enheten har inga ärenden.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto space-y-1">
            {cases.map((c) => (
              <label key={c.id} className="flex items-start gap-2 px-3 py-2 rounded-lg hover:bg-slate-800/50 cursor-pointer">
                <input
                  type="radio"
                  name="case"
                  checked={chosen === c.id}
                  onChange={() => setChosen(c.id)}
                  className="mt-0.5 w-3.5 h-3.5 border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]"
                />
                <span className="min-w-0">
                  <span className="text-sm text-white font-mono">{c.case_number ?? 'Ärende'}</span>
                  <span className="text-xs text-slate-400"> · {c.status ?? 'okänd status'}</span>
                  {c.title && <span className="block text-xs text-slate-400 truncate">{c.title}</span>}
                </span>
              </label>
            ))}
          </div>
        )}
        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-700/50">
          <button type="button" onClick={onClose} disabled={busy} className="text-xs text-slate-400 hover:text-slate-200">
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => chosen && void onConfirm(chosen)}
            disabled={!chosen || busy}
            className="bg-[#20c58f] text-[#fff] text-sm font-semibold rounded-xl px-4 py-2 hover:brightness-110 disabled:opacity-50"
          >
            Välj ärende
          </button>
        </div>
      </div>
    </Modal>
  )
}
