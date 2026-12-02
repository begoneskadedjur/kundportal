// Liggande delad stapel med antal i fälten, och en förklarad teckenförklaring. Används av "Vad har
// förfrågningarna blivit?" och cookiesamtycket, och kan användas av de andra flikarna.

import type { ReactNode } from 'react'
import { tal } from '../marknad/marknadFormat'
import { textPa } from './farger'

export interface Stapeldel {
  id: string
  namn: string
  antal: number
  farg: string
}

/** En stapel. Fält under minbredd visar inte talet (det står i titeln). */
export function DeladStapel({ delar, hojd = 26, etikett, visaTal = true }: { delar: Stapeldel[]; hojd?: number; etikett: string; visaTal?: boolean }) {
  const summa = delar.reduce((s, d) => s + d.antal, 0)
  const synliga = delar.filter((d) => d.antal > 0)
  return (
    <div
      className="flex gap-0.5 w-full rounded overflow-hidden bg-slate-700/30"
      style={{ height: hojd }}
      role="img"
      aria-label={`${etikett}: ${synliga.map((d) => `${d.namn} ${tal(d.antal)}`).join(', ') || 'inga'}`}
    >
      {summa > 0 &&
        synliga.map((d) => (
          <span
            key={d.id}
            title={`${d.namn}: ${tal(d.antal)}`}
            className="flex items-center justify-center text-xs font-semibold tabular-nums overflow-hidden first:rounded-l last:rounded-r"
            style={{ flex: `${d.antal} 1 0`, minWidth: visaTal ? 22 : 2, background: d.farg, color: textPa(d.farg) }}
          >
            {visaTal ? tal(d.antal) : null}
          </span>
        ))}
    </div>
  )
}

/** Teckenförklaring: färgruta, namn och en förklarande rad under. */
export function Teckenforklaring({ poster }: { poster: Array<{ id: string; namn: string; farg: string; forklaring?: ReactNode; varde?: ReactNode }> }) {
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-x-5 gap-y-2 text-[13px]">
      {poster.map((p) => (
        <li key={p.id} className="flex items-start gap-2">
          <span className="w-3 h-3 rounded-sm flex-none mt-1" style={{ background: p.farg }} aria-hidden="true" />
          <span className="min-w-0">
            <span className="font-medium text-slate-200">{p.namn}</span>
            {p.varde != null && <span className="ml-1.5 text-slate-400 tabular-nums">{p.varde}</span>}
            {p.forklaring && <span className="block text-slate-400">{p.forklaring}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}
