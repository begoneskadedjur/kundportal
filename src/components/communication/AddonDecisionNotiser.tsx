// src/components/communication/AddonDecisionNotiser.tsx
// Sektionen "Att besluta · N" överst i klockan och i Alla notifikationer
// (3.161.0). Ett kort per enhet och avtal med tillägg som väntar på beslut,
// ur addon_decision_queue. Korten ligger kvar tills tilläggen är beslutade:
// notisen kan inte markeras läst (databasen håller den oläst) och sektionen
// läser kön, inte notisernas läst-status. Besluta öppnar kundkortet med
// beslutsrutan (samma länk som arbetslistans addon_decide).

import { Icon } from '../icons/Icon'
import {
  addonAgeTone,
  addonDecisionBase,
  addonDecideLink,
  addonDecisionInvoice,
  addonStationsCount,
  krText,
  nameInitials,
  stationsText,
  workdaysSince,
  workdaysText,
  type AddonQueueRow,
} from '../../shared/addonDecisionQueue'

const AGE_CLASS = { grey: 'text-slate-400', yellow: 'text-yellow-400', red: 'text-red-400' } as const

interface Props {
  rows: AddonQueueRow[]
  today: string
  /** Gå till kundkortet med beslutsrutan öppen */
  onOpen: (href: string) => void
}

export default function AddonDecisionNotiser({ rows, today, onOpen }: Props) {
  if (rows.length === 0) return null
  const base = addonDecisionBase(window.location.pathname)
  return (
    <section aria-label={`Att besluta, ${rows.length}`} className="border-b border-slate-700 bg-yellow-400/5">
      <div className="px-4 pt-2.5 pb-1 flex items-center gap-1.5 text-xs font-semibold text-yellow-400">
        <span className="w-1.5 h-1.5 rounded-full bg-yellow-400" />
        Att besluta · {rows.length}
      </div>
      <ul className="divide-y divide-slate-700/50">
        {rows.map((row) => {
          const inv = addonDecisionInvoice(row, today)
          const age = workdaysSince(row.marked_day, today)
          const caseNumbers = row.cases.map((c) => c.case_number).filter(Boolean).join(', ')
          return (
            <li key={`${row.unit_id}|${row.contract_id}`} className="px-4 py-2.5">
              <div className="flex items-start gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-white leading-snug">
                    {addonStationsCount(row.station_count)} att besluta · {row.root_name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {row.unit_name !== row.root_name ? `${row.unit_name} · ` : ''}
                    {stationsText(row.types)}
                    {caseNumbers ? <span className="font-mono text-slate-300"> · {caseNumbers}</span> : null}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="text-slate-200 tabular-nums">Faktura vid beslut {krText(inv.total)}</span>
                    <span className={AGE_CLASS[addonAgeTone(age)]}>{age > 0 ? `väntat ${workdaysText(age)}` : 'utsatt i dag'}</span>
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <div className="flex -space-x-1.5">
                    {row.technicians.slice(0, 2).map((t) => (
                      <span
                        key={t.id}
                        title={t.name}
                        aria-label={t.name}
                        className="w-6 h-6 rounded-full bg-slate-700 border border-slate-800 text-[10px] font-semibold text-slate-100 flex items-center justify-center"
                      >
                        {nameInitials(t.name)}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpen(addonDecideLink(base, row))}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#20c58f] hover:bg-[#1bab7c] text-[#fff] text-xs font-semibold inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                  >
                    <Icon name="kund.beslut" size={16} />
                    Besluta
                  </button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
