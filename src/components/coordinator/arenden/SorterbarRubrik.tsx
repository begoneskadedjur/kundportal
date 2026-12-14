// src/components/coordinator/arenden/SorterbarRubrik.tsx
// Klickbar kolumnrubrik i koordinatorns ärendelista. Första klicket sorterar
// stigande, nästa fallande.

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'

export type Sortriktning = 'asc' | 'desc'

interface Props {
  label: string
  aktiv: boolean
  riktning: Sortriktning
  onSortera: () => void
  hoger?: boolean
}

export default function SorterbarRubrik({ label, aktiv, riktning, onSortera, hoger }: Props) {
  const Pil = !aktiv ? ArrowUpDown : riktning === 'asc' ? ArrowUp : ArrowDown
  return (
    <th
      aria-sort={aktiv ? (riktning === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`px-4 py-2 text-[10px] font-semibold uppercase tracking-wider ${hoger ? 'text-right' : 'text-left'}`}
    >
      <button
        type="button"
        onClick={onSortera}
        title={aktiv ? (riktning === 'asc' ? 'Sorterat stigande, klicka för fallande' : 'Sorterat fallande, klicka för stigande') : `Sortera på ${label.toLowerCase()}`}
        className={`group inline-flex items-center gap-1 uppercase tracking-wider transition-colors ${
          aktiv ? 'text-slate-200' : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        {label}
        <Pil className={`w-3 h-3 flex-shrink-0 ${aktiv ? 'text-[#20c58f]' : 'opacity-0 group-hover:opacity-60'}`} />
      </button>
    </th>
  )
}
