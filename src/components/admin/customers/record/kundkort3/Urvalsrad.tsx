// src/components/admin/customers/record/kundkort3/Urvalsrad.tsx
// Raden Du tittar på (kundkort 3, etapp 4, skissen): vad kundkortet visar
// just nu (hela kunden, ett avtal, en del, en region eller en enhet), vägen
// dit som klickbara steg, Visa hela kunden och en sökbar väljare. Väljaren
// ersätter trädet till vänster och använder samma lista och sökning
// (ContractTree i läget valjare). Visas inte för en liten kund med en
// kundrad och högst ett avtal.

import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../../../icons/Icon'
import ContractTree from '../kundkort2/ContractTree'
import { antal } from '../kundkort2/agreement'
import { KNAPP_SEKUNDAR, KNAPP_TYST } from '../kundkort2/styles'
import { KUND } from '../kundkort2/selection'
import { raknaEnheter } from '../../../../../shared/kundkortTal'
import { useKundkort } from './KundkortContext'

export default function Urvalsrad() {
  const k = useKundkort()
  const [oppen, setOppen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const knappRef = useRef<HTMLButtonElement>(null)

  // Stäng med Escape och vid klick utanför
  useEffect(() => {
    if (!oppen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOppen(false)
        knappRef.current?.focus()
      }
    }
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOppen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [oppen])

  if (k.litenKund) return null

  const { selection, root, units, model } = k
  const n = raknaEnheter(root, units)
  const enheterText = [n.regioner > 0 ? antal(n.regioner, 'region', 'regioner') : null, n.enheter > 0 ? antal(n.enheter, 'enhet', 'enheter') : null]
    .filter(Boolean)
    .join(' och ')
  const harDelar = model.contracts.some((tc) => tc.parts.length > 0)
  const niva =
    selection.kind === 'kund'
      ? 'Hela kunden'
      : selection.kind === 'avtal'
        ? 'Avtal'
        : selection.kind === 'del'
          ? 'Del'
          : selection.kind === 'avrop'
            ? 'Avrop'
            : k.selectedRegionId === selection.unitId
              ? 'Region'
              : 'Enhet'
  const knappText = root.is_regional
    ? 'Välj region eller enhet'
    : harDelar
      ? 'Välj del eller enhet'
      : units.length > 0
        ? model.contracts.length > 1
          ? 'Välj avtal eller enhet'
          : 'Välj enhet'
        : 'Välj avtal'
  const beskrivning =
    selection.kind === 'kund'
      ? `Allt i kundkortet gäller hela kunden${enheterText ? ` med ${enheterText}` : ''}.`
      : selection.kind === 'enhet'
        ? 'Alla avsnitt visar bara det här urvalet. Det som ärvs från avtalet eller kunden står med källa.'
        : `Alla avsnitt visar bara ${k.urvalsNamn}.`

  const valj = (sel: Parameters<typeof k.select>[0]) => {
    k.select(sel)
    setOppen(false)
  }

  return (
    <div ref={ref} className="relative mt-5">
      <div
        className={`rounded-xl border px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 ${
          selection.kind === 'kund' ? 'border-slate-800 bg-slate-900/60' : 'border-[#20c58f]/40 bg-[#20c58f]/5'
        }`}
      >
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <p className="text-[11px] uppercase tracking-wider text-slate-500">Du tittar på · {niva}</p>
          <nav aria-label="Urval" className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
            {k.crumbs.map((c, i) => {
              const last = i === k.crumbs.length - 1
              return (
                <span key={`${i}-${c.label}`} className="inline-flex items-center gap-1.5 min-w-0">
                  {last ? (
                    <span aria-current="true" className="font-semibold text-slate-50 break-words">
                      {c.label}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => valj(c.sel)}
                      className="min-h-[32px] text-slate-300 hover:underline underline-offset-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
                    >
                      {c.label}
                    </button>
                  )}
                  {!last && (
                    <span className="text-slate-600">
                      <Icon name="avtalskarta.stangd" size={16} />
                    </span>
                  )}
                </span>
              )
            })}
          </nav>
          <p className="text-xs text-slate-400 mt-0.5">{beskrivning}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selection.kind !== 'kund' && (
            <button type="button" onClick={() => valj(KUND)} className={KNAPP_TYST}>
              Visa hela kunden
            </button>
          )}
          <button
            ref={knappRef}
            type="button"
            onClick={() => setOppen((o) => !o)}
            aria-expanded={oppen}
            aria-haspopup="true"
            className={KNAPP_SEKUNDAR}
          >
            <Icon name="avtalskarta.enhet" size={16} />
            {knappText}
            <Icon name="allman.chevron" size={16} className={`transition-transform ${oppen ? '-rotate-90' : 'rotate-90'}`} />
          </button>
        </div>
      </div>
      {oppen && (
        <div className="absolute z-30 right-0 left-0 lg:left-auto lg:w-[520px] top-full mt-1 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl max-h-[70vh] overflow-y-auto">
          <div className="flex items-center justify-between px-3 pt-2">
            <span className="text-xs text-slate-400">Välj vad du tittar på</span>
            <button
              type="button"
              onClick={() => setOppen(false)}
              aria-label="Stäng väljaren"
              className="w-11 h-11 grid place-items-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
            >
              <Icon name="allman.stang" size={16} />
            </button>
          </div>
          <ContractTree
            variant="valjare"
            model={model}
            customerName={k.customerName}
            looseUnits={k.looseUnits}
            selection={selection}
            onSelect={valj}
            noteFlag={k.noteFlag}
            unitKind={k.unitKind}
            regions={k.regionLookup}
            customerId={root.id}
          />
        </div>
      )}
    </div>
  )
}
