// src/components/admin/customers/record/kundkort2/AttGora.tsx
// "Att göra" bredvid avtalsöversikten: arbetslistans uppgifter
// (contract_work_items) och det trädet ser (enhet utan schema, ej etablerad).
// Listan byggs i todos.ts.

import type { TodoItem } from './todos'

export default function AttGora({ items, onOpen }: { items: TodoItem[]; onOpen: (item: TodoItem) => void }) {
  return (
    <aside aria-label="Att göra" className="rounded-2xl bg-slate-900 border border-slate-700/60 p-4 flex flex-col gap-1 self-start">
      <h3 className="text-[15px] font-semibold text-slate-100 pb-1">Att göra</h3>
      {items.length === 0 && <span className="text-sm text-slate-500 py-2">Inget att göra.</span>}
      {items.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onOpen(t)}
          className="flex items-start gap-2.5 min-h-[44px] py-2 px-2 -mx-2 rounded-lg text-left hover:bg-slate-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-500 flex-shrink-0 mt-1.5" />
          <span className="flex flex-col min-w-0">
            <span className="text-sm text-slate-100">{t.rubrik}</span>
            <span className="text-xs text-slate-400 leading-relaxed">{t.text}</span>
          </span>
        </button>
      ))}
    </aside>
  )
}
