// src/components/coordinator/dashboard/AddonDecisionEscalation.tsx
// Rutan överst på koordinatorns startsida (3.161.0): tillägg som väntat på
// beslut i 5 arbetsdagar eller mer. Går inte att stänga; den försvinner när
// tilläggen är beslutade. Visa i faktureringen öppnar Avtalskunder med
// gruppen Tillägg att besluta framme.

import { Link } from 'react-router-dom'
import { Icon } from '../../icons/Icon'
import { useAddonDecisionQueue } from '../../../hooks/useAddonDecisionQueue'
import {
  ADDON_ESCALATE_WORKDAYS,
  groupQueueByCustomer,
  krText,
  workdaysSince,
  workdaysText,
} from '../../../shared/addonDecisionQueue'
import { todayIso } from '../../../shared/addonEconomics'

export default function AddonDecisionEscalation({ basePath = '/koordinator' }: { basePath?: string }) {
  const { rows } = useAddonDecisionQueue()
  const today = todayIso()
  const late = rows.filter((r) => workdaysSince(r.marked_day, today) >= ADDON_ESCALATE_WORKDAYS)
  if (late.length === 0) return null
  const customers = groupQueueByCustomer(late, today)
  const total = customers.reduce((s, c) => s + c.amount, 0)
  const n = customers.length

  return (
    <section
      role="alert"
      aria-label="Tillägg som inte är fakturerade"
      className="p-4 rounded-xl border border-red-400/40 bg-red-500/10"
    >
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <span className="w-2 h-2 rounded-full bg-red-400 flex-shrink-0" />
            {n} {n === 1 ? 'kund har' : 'kunder har'} tillägg som inte är fakturerade
          </h2>
          <ul className="mt-2 space-y-1">
            {customers.map((c) => (
              <li key={c.rootId} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-slate-200">{c.name}</span>
                <span className="shrink-0 text-xs text-red-300 tabular-nums">{workdaysText(c.workdays)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-400 tabular-nums">
            Sammanlagt {krText(total)} exkl. moms som faktureras när tilläggen beslutas.
          </p>
        </div>
        <Link
          to={`${basePath}/fakturering?tillagg=1`}
          className="min-h-[44px] px-3.5 rounded-lg bg-[#20c58f] hover:bg-[#1bab7c] text-[#fff] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          <Icon name="kund.fakturavag" size={16} />
          Visa i faktureringen
        </Link>
      </div>
    </section>
  )
}
