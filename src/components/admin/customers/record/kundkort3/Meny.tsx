// src/components/admin/customers/record/kundkort3/Meny.tsx
// Kundkortets meny efter ansvar (kundkort 3, etapp 4, skissen): Översikt;
// Avtalet; Löpande arbete; Kunden. Till vänster på skrivbord, bakom knappen
// "Avsnitt: <namn>" på mobil. Har avsnittet punkter i Att göra (etapp 5,
// useAttGora) visas antalet med gul punkt; annars antal som flikarna visade
// dem förut (ärenden, öppna anteckningar).

import { useState } from 'react'
import { Icon } from '../../../../icons/Icon'
import { openNoteCount } from '../kundkort2/notes'
import { useKundkort } from './KundkortContext'
import { useAttGora } from './useAttGora'
import { AVSNITT, MENY, enheternasRubrik, type AvsnittId, type AvsnittInfo } from './avsnitt'

/** Avsnittets rubrik i menyn och överst i avsnittet (Enheter efter kundtyp) */
export function useAvsnittsRubrik(): (id: AvsnittId) => string {
  const k = useKundkort()
  return (id) =>
    id === 'enheter'
      ? enheternasRubrik({
          harEnheter: k.units.length > 0 || k.showUnitsSection,
          regionskund: !!k.root.is_regional,
          enhetVald: k.selection.kind === 'enhet' && k.selectedRegionId !== k.selection.unitId,
        })
      : AVSNITT[id].rubrik
}

export default function Meny() {
  const k = useKundkort()
  const rubrik = useAvsnittsRubrik()
  const [mobilOppen, setMobilOppen] = useState(false)
  const attGora = useAttGora()

  const antalFor = (id: AvsnittId): number | null => {
    if (id === 'arenden' && k.data.lage.arenden === 'klar') return k.filtered.casesF.length
    if (id === 'anteckningar' && k.notesInSelection) return openNoteCount(k.notesInSelection) || null
    return null
  }

  const synlig = (a: AvsnittInfo) => a.id !== 'anteckningar' || k.isOffice

  const lista = (
    <nav aria-label="Kundkortets avsnitt" className="flex flex-col gap-0.5 rounded-2xl bg-slate-900 border border-slate-700/60 p-2">
      {MENY.map((g, gi) => {
        const rader = g.avsnitt.filter(synlig)
        if (rader.length === 0) return null
        return (
          <div key={g.grupp ?? gi} className="flex flex-col gap-0.5">
            {g.grupp && <p className="text-[11px] uppercase tracking-wider text-slate-500 px-2.5 pt-3 pb-1">{g.grupp}</p>}
            {rader.map((a) => {
              const aktiv = k.avsnitt === a.id
              const att = attGora.perAvsnitt[a.id] ?? 0
              const n = att > 0 ? null : antalFor(a.id)
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-current={aktiv ? 'page' : undefined}
                  onClick={() => {
                    k.openSection(a.id)
                    setMobilOppen(false)
                  }}
                  className={`flex items-center gap-2.5 min-h-[44px] px-2.5 rounded-xl text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                    aktiv ? 'bg-slate-800 text-slate-50 font-semibold' : 'text-slate-300 hover:bg-slate-800/50'
                  }`}
                >
                  <span className={aktiv ? 'text-[#20c58f]' : 'text-slate-500'}>
                    <Icon name={a.ikon} size={16} />
                  </span>
                  <span className="flex-1 min-w-0 truncate">{rubrik(a.id)}</span>
                  {att > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-300 tabular-nums" title={`${att} att göra`}>
                      <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                      {att}
                    </span>
                  )}
                  {n != null && <span className="text-xs text-slate-500 tabular-nums">{n}</span>}
                </button>
              )
            })}
          </div>
        )
      })}
    </nav>
  )

  return (
    <>
      {/* Mobil: menyn bakom knappen */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setMobilOppen((o) => !o)}
          aria-expanded={mobilOppen}
          className="w-full min-h-[52px] flex items-center gap-3 px-4 rounded-xl border border-slate-700 bg-slate-900 text-left text-sm font-semibold text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          <Icon name="allman.meny" size={20} className="text-slate-400" />
          <span className="flex-1 min-w-0 truncate">Avsnitt: {rubrik(k.avsnitt)}</span>
          <Icon name="allman.chevron" size={16} className={`text-slate-400 transition-transform ${mobilOppen ? '-rotate-90' : 'rotate-90'}`} />
        </button>
        {mobilOppen && <div className="mt-2">{lista}</div>}
      </div>
      {/* Skrivbord: menyn till vänster */}
      <div className="hidden lg:block">{lista}</div>
    </>
  )
}
