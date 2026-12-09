// StatusLegend.tsx — Inline statusfärg-legend
import { STATUS_LEGEND } from './scheduleConstants'

export function StatusLegend() {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-xs text-slate-400">
      {STATUS_LEGEND.map(s => (
        <span key={s.label} className="flex items-center gap-1.5 whitespace-nowrap">
          <span className={`w-2.5 h-2.5 rounded-full ${s.color}`} />
          {s.label}
        </span>
      ))}
    </div>
  )
}
