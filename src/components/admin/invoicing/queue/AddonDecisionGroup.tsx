// src/components/admin/invoicing/queue/AddonDecisionGroup.tsx
// Gruppen "Tillägg att besluta" överst i Faktureringen (3.161.0), i flikarna
// Avtalskunder och Merförsäljning avtal i läget Att hantera. En rad per enhet
// och avtal ur addon_decision_queue: utsättningen med ålder i arbetsdagar,
// kund och enhet, ärende och stationer per typ, perioden, teknikern och
// beloppet fakturan blir. Besluta öppnar samma beslutsruta som kundkortet
// (AddonDecisionModal). Raden kan inte döljas; den försvinner när tilläggen
// är beslutade. Bara faktureringsansvariga beslutar, övriga ser vem som gör det.

import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../../icons/Icon'
import AddonDecisionModal from '../../customers/record/AddonDecisionModal'
import { ADDON_GROUP_ANCHOR, promptForQueueRow } from './addonDecisionParts'
import type { AddonDecisionPrompt } from '../../customers/record/AddonDecisionCore'
import {
  addonAgeTone,
  addonDecisionInvoice,
  addonStationsCount,
  customerUnitText,
  krText,
  nameInitials,
  stationsText,
  workdaysSince,
  workdaysText,
  type AddonQueueRow,
} from '../../../../shared/addonDecisionQueue'
import { StatusText } from './QueueParts'
import { fmtNum, type Tone } from './queueUtils'

const AGE_TONE: Record<ReturnType<typeof addonAgeTone>, Tone> = { grey: 'grey', yellow: 'yellow', red: 'red' }

interface Props {
  rows: AddonQueueRow[]
  today: string
  canDecide: boolean
  /** Beslutet är sparat: läs om kön och fakturorna */
  onDecided: () => void | Promise<void>
  /** Scrolla fram gruppen (länken från koordinatorns startsida) */
  focus?: boolean
}

export default function AddonDecisionGroup({ rows, today, canDecide, onDecided, focus = false }: Props) {
  const [prompt, setPrompt] = useState<AddonDecisionPrompt | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  // En gång, när raderna har lästs
  const scrolled = useRef(false)
  useEffect(() => {
    if (!focus || scrolled.current || rows.length === 0) return
    scrolled.current = true
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [focus, rows.length])

  // Kvittot ligger kvar i rutan efter beslutet, även när sista raden försvunnit
  const modal = prompt && (
    <AddonDecisionModal
      key={`${prompt.contractId}|${prompt.bricks[0]?.brick.unitId ?? ''}`}
      prompt={prompt}
      onClose={() => setPrompt(null)}
      onDecided={onDecided}
    />
  )
  if (rows.length === 0) return modal || null

  const invoices = rows.map((r) => addonDecisionInvoice(r, today))
  const total = invoices.reduce((s, i) => s + i.total, 0)
  const stations = rows.reduce((s, r) => s + r.station_count, 0)
  const approvers = rows[0]?.approvers || 'faktureringsansvarig'

  return (
    <div id={ADDON_GROUP_ANCHOR} ref={ref} className="scroll-mt-4">
      <div className="flex items-center bg-yellow-400/10 border-b border-slate-800">
        <span className="w-11 flex-none" />
        <div className="flex-1 min-w-0 flex items-center justify-between gap-3 py-2.5 pr-4">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0 bg-yellow-400" />
            <span className="text-sm font-semibold text-white">Tillägg att besluta</span>
            <span className="text-xs text-slate-500 truncate">
              {canDecide ? 'Fakturan skapas när du beslutar' : `Beslutas av ${approvers}`}
            </span>
          </div>
          <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
            {addonStationsCount(stations)} · {krText(total)} exkl. moms
          </span>
        </div>
      </div>

      {rows.map((row, i) => {
        const inv = invoices[i]
        const age = workdaysSince(row.marked_day, today)
        const tone = AGE_TONE[addonAgeTone(age)]
        const caseNumbers = row.cases.map((c) => c.case_number).filter(Boolean).join(', ')
        const tech = row.technicians
        return (
          <div key={`${row.unit_id}|${row.contract_id}`} className="flex items-stretch border-b border-slate-800/70">
            <span className="w-11 flex-none" />
            <div className="flex-1 min-w-0 grid grid-cols-[120px_minmax(240px,1fr)_44px_110px_auto] gap-3 items-center py-2.5 pr-3">
              <div className="flex flex-col gap-0.5">
                <span className="font-mono text-[13px] text-white">{row.marked_day ?? '-'}</span>
                <StatusText tone={tone}>{workdaysText(age)}</StatusText>
              </div>

              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-sm font-medium text-white truncate">{customerUnitText(row)}</span>
                <span className="text-xs text-slate-400 truncate">
                  {caseNumbers && <span className="font-mono text-slate-300">{caseNumbers} · </span>}
                  {stationsText(row.types)}
                </span>
                <span className="text-[11px] text-slate-500 truncate tabular-nums">
                  {inv.from && inv.to && inv.total > 0 ? `${inv.from} t.o.m. ${inv.to}, ` : ''}
                  därefter {krText(inv.perYear)} per år
                  {inv.openCases.length > 0 ? ` · läggs på ärende ${inv.openCases.join(', ')}` : ''}
                  {inv.missingPrice ? ' · pris saknas på någon station' : ''}
                </span>
              </div>

              <div className="flex -space-x-1.5">
                {tech.length === 0 ? (
                  <span className="text-xs text-slate-500">-</span>
                ) : (
                  tech.slice(0, 2).map((t) => (
                    <span
                      key={t.id}
                      title={t.name}
                      aria-label={t.name}
                      className="w-7 h-7 rounded-full bg-slate-700 border border-slate-900 text-[10px] font-semibold text-slate-100 flex items-center justify-center"
                    >
                      {nameInitials(t.name)}
                    </span>
                  ))
                )}
              </div>

              <div className="text-right">
                <span className="block text-sm font-semibold text-white tabular-nums">{fmtNum(inv.total)}</span>
                <span className="block text-[11px] text-slate-500">exkl. moms</span>
              </div>

              {canDecide ? (
                <button
                  type="button"
                  onClick={() => setPrompt(promptForQueueRow(row))}
                  className="min-h-[44px] px-3 rounded-lg bg-[#20c58f] hover:bg-[#1bab7c] text-[#fff] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                >
                  <Icon name="kund.beslut" size={16} />
                  Besluta
                </button>
              ) : (
                <span className="text-[11px] text-slate-500 max-w-[140px] leading-snug">Beslutas av {approvers}</span>
              )}
            </div>
          </div>
        )
      })}

      {modal}
    </div>
  )
}
