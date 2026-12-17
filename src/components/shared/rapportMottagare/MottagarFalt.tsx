// src/components/shared/rapportMottagare/MottagarFalt.tsx
// Mottagare när en rapport skickas till kunden: listan (ett mejl till alla),
// ett fält för att lägga till fler och "Tidigare mottagare hos kunden" som läggs
// till med ett tryck. Används i teknikerns skicka-ark, Mina rapporter, kontroll-
// rapportens ruta och ärendemodalernas bekräftelse.
// Rader med platt text, inga piller. Adressen i fältet räknas med när man skickar
// även om man inte tryckt Lägg till (se useMottagare().slutlig).
//
//   const m = useMottagare(kundEpost ? [kundEpost] : [])
//   <MottagarFalt id="x" varde={m} arende={{ id, kalla: 'cases' }} />
//   skicka(m.slutlig)

import { useCallback, useMemo, useState } from 'react'
import { Icon } from '../../icons/Icon'
import { useTidigareMottagare } from './useTidigareMottagare'
import {
  MAX_RAPPORTMOTTAGARE, arGiltigMottagare, finnsIListan, laggTill, stadaLista, type RapportArende,
} from './mottagarLogik'

export interface MottagarVarde {
  mottagare: string[]
  setMottagare: (l: string[]) => void
  utkast: string
  setUtkast: (t: string) => void
  /** Listan plus en giltig adress som står kvar i fältet */
  slutlig: string[]
  /** Fältet innehåller något som inte är en adress */
  utkastFel: boolean
  aterstall: (l: string[]) => void
}

export function useMottagare(start: string[]): MottagarVarde {
  const [mottagare, setMottagare] = useState<string[]>(() => stadaLista(start))
  const [utkast, setUtkast] = useState('')
  const slutlig = useMemo(() => {
    const t = utkast.trim()
    if (!t) return stadaLista(mottagare)
    return laggTill(stadaLista(mottagare), t).lista
  }, [mottagare, utkast])
  const utkastFel = useMemo(() => {
    const t = utkast.trim()
    return !!t && laggTill([], t).ogiltiga.length > 0
  }, [utkast])
  const aterstall = useCallback((l: string[]) => { setMottagare(stadaLista(l)); setUtkast('') }, [])
  return { mottagare, setMottagare, utkast, setUtkast, slutlig, utkastFel, aterstall }
}

function kortDatum(iso: string): string {
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
}

interface Props {
  id: string
  varde: MottagarVarde
  /** Ärendet, för Tidigare mottagare hos kunden. null: inga förslag. */
  arende: RapportArende | null
  disabled?: boolean
  /** telefon: stora tryckytor (nya arbetsvyn). kompakt: ärendemodalerna och panelen på datorn. */
  storlek?: 'telefon' | 'kompakt'
}

export function MottagarFalt({ id, varde, arende, disabled = false, storlek = 'telefon' }: Props) {
  const { mottagare, setMottagare, utkast, setUtkast, utkastFel } = varde
  const [fel, setFel] = useState<string | null>(null)
  const { tidigare } = useTidigareMottagare(arende)
  const [visaAlla, setVisaAlla] = useState(false)
  const stor = storlek === 'telefon'

  const fullt = mottagare.length >= MAX_RAPPORTMOTTAGARE
  const forslag = tidigare.filter(t => !finnsIListan(mottagare, t.epost))
  const synligaForslag = visaAlla ? forslag : forslag.slice(0, 4)

  const lagg = (text: string): boolean => {
    if (!text.trim()) return true
    const r = laggTill(mottagare, text)
    setMottagare(r.lista)
    if (r.ogiltiga.length > 0) {
      setUtkast(r.ogiltiga.join(' '))
      setFel(r.ogiltiga.length === 1 ? `${r.ogiltiga[0]} är inte en giltig e-postadress.` : 'Några av adresserna är inte giltiga.')
      return false
    }
    setUtkast('')
    setFel(r.fullt ? `Högst ${MAX_RAPPORTMOTTAGARE} mottagare per utskick.` : null)
    return true
  }

  const radHojd = stor ? 'min-h-[48px]' : 'min-h-[36px]'
  const text = stor ? 'text-[15px]' : 'text-sm'
  const knapp = `${stor ? 'w-11 h-11' : 'w-8 h-8'} flex-shrink-0 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]`

  return (
    <div className="flex flex-col gap-2">
      {mottagare.length > 0 && (
        <ul aria-label="Mottagare" className="rounded-xl border border-slate-700 bg-slate-950/40 divide-y divide-slate-800">
          {mottagare.map(m => (
            <li key={m} className={`flex items-center gap-2 pl-3 pr-1 ${radHojd}`}>
              <Icon name="kontakt.mejl" size={stor ? 20 : 16} className="text-[#20c58f] flex-shrink-0" />
              <span className={`flex-1 min-w-0 truncate ${text} font-medium text-white`} data-epost>{m}</span>
              <button
                type="button"
                onClick={() => { setMottagare(mottagare.filter(x => x !== m)); setFel(null) }}
                disabled={disabled}
                aria-label={`Ta bort ${m}`}
                className={knapp}
              >
                <Icon name="allman.stang" size={stor ? 20 : 16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <label htmlFor={id} className="sr-only">Lägg till mottagare</label>
        <input
          id={id}
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={utkast}
          onChange={e => { setUtkast(e.target.value); setFel(null) }}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
              e.preventDefault()
              lagg(utkast)
            }
          }}
          onBlur={() => { if (utkast.trim() && arGiltigMottagare(utkast)) lagg(utkast) }}
          disabled={disabled || fullt}
          placeholder={fullt ? `Högst ${MAX_RAPPORTMOTTAGARE} mottagare` : mottagare.length ? 'Lägg till fler, namn@foretag.se' : 'namn@foretag.se'}
          aria-invalid={!!fel || utkastFel}
          data-epost
          className={`flex-1 min-w-0 rounded-xl border bg-slate-950/60 px-3 ${stor ? 'h-12 text-base' : 'h-9 text-sm'} text-white placeholder-slate-500 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#20c58f] ${fel || utkastFel ? 'border-red-500/70' : 'border-slate-700'}`}
        />
        <button
          type="button"
          onClick={() => lagg(utkast)}
          disabled={disabled || fullt || !utkast.trim()}
          className={`${stor ? 'h-12 px-3.5 text-[15px]' : 'h-9 px-3 text-sm'} flex-shrink-0 flex items-center gap-1.5 rounded-xl border border-slate-600 font-medium text-white hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]`}
        >
          <Icon name="allman.plus" size={stor ? 20 : 16} />
          Lägg till
        </button>
      </div>
      {fel
        ? <p className="text-[13px] text-red-400">{fel}</p>
        : utkastFel && <p className="text-[13px] text-red-400">Ange en giltig e-postadress.</p>}

      {forslag.length > 0 && !fullt && (
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-slate-400">
            <Icon name="allman.historik" size={16} />
            Tidigare mottagare hos kunden
          </p>
          <ul className="flex flex-col">
            {synligaForslag.map(t => (
              <li key={t.epost}>
                <button
                  type="button"
                  onClick={() => { setMottagare([...mottagare, t.epost]); setFel(null) }}
                  disabled={disabled}
                  aria-label={`Lägg till ${t.epost}`}
                  className={`w-full flex items-center gap-2 px-2 ${radHojd} rounded-lg text-left hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]`}
                >
                  <Icon name="allman.plus" size={stor ? 20 : 16} className="text-[#20c58f] flex-shrink-0" />
                  <span className={`flex-1 min-w-0 truncate ${text} text-slate-200`} data-epost>{t.epost}</span>
                  <span className="text-[12px] text-slate-500 flex-shrink-0">{kortDatum(t.senast)}</span>
                </button>
              </li>
            ))}
          </ul>
          {forslag.length > 4 && (
            <button
              type="button"
              onClick={() => setVisaAlla(v => !v)}
              className="self-start px-2 py-1 text-[13px] font-medium text-[#20c58f] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
            >
              {visaAlla ? 'Visa färre' : `Visa alla ${forslag.length}`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default MottagarFalt
