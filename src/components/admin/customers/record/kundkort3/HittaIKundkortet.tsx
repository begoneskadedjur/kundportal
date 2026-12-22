// src/components/admin/customers/record/kundkort3/HittaIKundkortet.tsx
// Hitta i kundkortet (kundkort 3, etapp 5, skissens k_hitta.png): sök bland
// kundkortets funktioner och välj en rad så öppnas rätt avsnitt, med
// avtalets inställningsgrupp öppen när funktionen har en. Listan finns i
// funktioner.ts. Öppnas med knappen och från Översiktens Vanliga
// uppgifter (händelsen HITTA_HANDELSE).

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as TangentHandelse } from 'react'
import Portal from '../../../../ui/Portal'
import { Icon } from '../../../../icons/Icon'
import { useKundkort } from './KundkortContext'
import { useAvsnittsRubrik } from './Meny'
import { FUNKTIONER, HITTA_HANDELSE, sokFunktioner, type Funktion } from './funktioner'
import { GRUPPENS_AVSNITT } from '../../../../../shared/kundkortUrl'

export default function HittaIKundkortet() {
  const k = useKundkort()
  const rubrik = useAvsnittsRubrik()
  const [oppen, setOppen] = useState(false)
  const [fraga, setFraga] = useState('')
  const [forut, setForut] = useState(false)
  const [aktiv, setAktiv] = useState(0)
  const faltRef = useRef<HTMLInputElement>(null)
  const listaRef = useRef<HTMLUListElement>(null)
  const knappRef = useRef<HTMLButtonElement>(null)
  const listId = useId()

  const stang = useCallback(() => {
    setOppen(false)
    knappRef.current?.focus()
  }, [])
  const oppna = useCallback(() => {
    setFraga('')
    setAktiv(0)
    setOppen(true)
  }, [])

  // Översiktens länk (Ctrl+K är redan portalens sökning och används inte här)
  useEffect(() => {
    window.addEventListener(HITTA_HANDELSE, oppna)
    return () => window.removeEventListener(HITTA_HANDELSE, oppna)
  }, [oppna])

  useEffect(() => {
    if (!oppen) return
    const t = window.setTimeout(() => faltRef.current?.focus(), 0)
    const forra = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.clearTimeout(t)
      document.body.style.overflow = forra
    }
  }, [oppen])

  // Anteckningar finns bara för kontoret. Raden Du tittar på finns inte för
  // en liten kund (samma regel som döljer Urvalsrad), så inte heller funktionen.
  const lista = useMemo(
    () => FUNKTIONER.filter((f) => (f.avsnitt !== 'anteckningar' || k.isOffice) && !(k.litenKund && f.var === 'raden Du tittar på')),
    [k.isOffice, k.litenKund]
  )
  const traffar = useMemo(() => sokFunktioner(fraga, rubrik, lista), [fraga, rubrik, lista])

  useEffect(() => {
    listaRef.current?.querySelector<HTMLElement>(`[data-index="${aktiv}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [aktiv])

  const valj = (f: Funktion) => {
    setOppen(false)
    const tc = k.avsnittetsAvtal
    if (f.grupp && tc && !tc.contract.fromCustomerRow && k.onDataChanged) {
      // Gruppen Fakturering markerar Premien under Priser men ligger själv
      // under Fakturering och intäkter: funktionens avsnitt gäller
      if (GRUPPENS_AVSNITT[f.grupp].avsnitt === f.avsnitt) {
        k.openSettingsGroup(tc.contract.id, f.grupp)
        return
      }
      k.setSettingsOpen({ contractId: tc.contract.id, group: f.grupp, focusAnchor: false, jump: Date.now() })
    }
    k.openSection(f.avsnitt, f.avsnitt === 'fakturering' ? { under: f.under ?? null } : undefined)
  }

  const onKeyDown = (e: TangentHandelse) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      stang()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAktiv((i) => Math.min(traffar.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAktiv((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter' && traffar[aktiv]) {
      e.preventDefault()
      valj(traffar[aktiv])
    }
  }

  return (
    <>
      <div className="mt-3 flex justify-end">
        <button
          ref={knappRef}
          type="button"
          onClick={oppna}
          aria-haspopup="dialog"
          className="min-h-[44px] w-full sm:w-64 inline-flex items-center gap-2 px-3 rounded-xl border border-slate-700 bg-slate-900 text-left text-sm text-slate-400 hover:text-slate-200 hover:border-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          <Icon name="allman.sok" size={16} />
          <span className="flex-1 min-w-0 truncate">Hitta i kundkortet</span>
        </button>
      </div>

      {oppen && (
        <Portal>
          <div
            className="pointer-events-auto fixed inset-0 z-[60] bg-black/60 flex items-start justify-center p-3 sm:p-8 overflow-y-auto"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) stang()
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Hitta i kundkortet"
              onKeyDown={onKeyDown}
              className={`w-full ${forut ? 'max-w-5xl' : 'max-w-2xl'} rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl`}
            >
              <div className="p-3 border-b border-slate-800 flex items-center gap-2">
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                    <Icon name="allman.sok" size={16} />
                  </span>
                  <input
                    ref={faltRef}
                    value={fraga}
                    onChange={(e) => {
                      setFraga(e.target.value)
                      setAktiv(0)
                    }}
                    placeholder="Skriv vad du vill göra, till exempel säga upp, prislista eller ankarmånad"
                    aria-label="Hitta i kundkortet"
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={listId}
                    aria-activedescendant={traffar[aktiv] ? `${listId}-${aktiv}` : undefined}
                    className="w-full min-h-[44px] rounded-lg bg-slate-950 border border-slate-700 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-[#20c58f]"
                  />
                </div>
                <button
                  type="button"
                  onClick={stang}
                  aria-label="Stäng"
                  className="w-11 h-11 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                >
                  <Icon name="allman.stang" size={20} />
                </button>
              </div>
              <div className="px-3 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  {traffar.length} av {lista.length} funktioner. Välj en rad så öppnas rätt avsnitt.
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-[32px]">
                  <input
                    type="checkbox"
                    checked={forut}
                    onChange={(e) => setForut(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-950 text-[#20c58f] focus:ring-[#20c58f]"
                  />
                  Visa var funktionen låg i förra kundkortet
                </label>
              </div>
              <ul ref={listaRef} id={listId} role="listbox" aria-label="Funktioner" className="max-h-[65vh] overflow-y-auto divide-y divide-slate-800/70">
                {traffar.length === 0 && <li className="px-4 py-4 text-sm text-slate-500">Inget matchar. Prova ett annat ord.</li>}
                {traffar.map((f, i) => (
                  <li key={f.text} id={`${listId}-${i}`} role="option" aria-selected={i === aktiv} data-index={i}>
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => valj(f)}
                      onMouseEnter={() => setAktiv(i)}
                      className={`w-full grid ${forut ? 'sm:grid-cols-[1.2fr_1fr_1.3fr]' : 'sm:grid-cols-[1.4fr_1fr]'} gap-x-4 gap-y-0.5 px-4 py-2.5 min-h-[44px] text-left ${
                        i === aktiv ? 'bg-slate-800' : 'hover:bg-slate-800'
                      }`}
                    >
                      <span className="text-sm text-slate-100">{f.text}</span>
                      <span className="text-sm text-[#20c58f]">
                        {rubrik(f.avsnitt)}
                        <span className="text-slate-400">, {f.var}</span>
                      </span>
                      {forut && <span className="text-xs text-slate-500 self-center">Förut: {f.forut}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Portal>
      )}
    </>
  )
}
