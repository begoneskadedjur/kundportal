// src/components/technician/ny/rapporter/SkickaTillKundArk.tsx
// Bekräftelse innan en rapport skickas till kunden i nya arbetsvyn.
// Bottenark i telefonen, ruta på datorn (samma mönster som SkapaArk).
// Ligger i <Portal> med z-index över ärendemodalen (Modal.tsx använder 9999); yttersta
// overlayn har pointer-events-auto eftersom #modal-root släpper igenom klick.
// Adressen går att ändra i arket (felstavad adress i ärendet). Ändringen gäller bara
// utskicket: onSkicka får adressen som står i fältet, ärendet ändras inte.
//
//   <SkickaTillKundArk oppen rapportNamn="Saneringsrapport" arendenummer="BE-1"
//     epost="kund@exempel.se" onAvbryt={...} onSkicka={adress => ...} skickar={false} />

import { useEffect, useRef, useState } from 'react'
import Portal from '../../../ui/Portal'
import { Icon } from '../../../icons/Icon'
import { arGiltigEpost, bestamdForm } from './rapportLogik'

interface Props {
  oppen: boolean
  rapportNamn: string
  arendenummer: string | null
  /** Adressen som står i fältet när arket öppnas */
  epost: string
  /** Text om ett tidigare utskick, till exempel "Rapporten skickades till kunden 2 dagar sedan." */
  tidigare?: string | null
  /** Text under adressen. Utelämnad: att adressen kan ändras här och bara gäller utskicket. */
  adressHjalp?: string
  skickar: boolean
  onAvbryt: () => void
  /** Får adressen som står i fältet (trimmad och giltig) */
  onSkicka: (epost: string) => void
}

export function SkickaTillKundArk({ oppen, rapportNamn, arendenummer, epost, tidigare, adressHjalp, skickar, onAvbryt, onSkicka }: Props) {
  const avbrytRef = useRef<HTMLButtonElement>(null)
  const [adress, setAdress] = useState(epost)

  useEffect(() => {
    if (oppen) avbrytRef.current?.focus()
  }, [oppen])

  // Fältet börjar om från ärendets adress varje gång arket öppnas
  useEffect(() => {
    if (oppen) setAdress(epost)
  }, [oppen, epost])

  useEffect(() => {
    if (!oppen) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !skickar) onAvbryt() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [oppen, skickar, onAvbryt])

  if (!oppen) return null

  const giltig = arGiltigEpost(adress)

  return (
    <Portal>
      <div className="fixed inset-0 z-[10000] pointer-events-auto flex items-end lg:items-center justify-center">
        <div className="absolute inset-0 bg-slate-950/70" aria-hidden="true" onClick={() => { if (!skickar) onAvbryt() }} />
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="skicka-kund-rubrik"
          aria-describedby="skicka-kund-text"
          className="relative w-full lg:max-w-md bg-slate-900 border-t lg:border border-slate-700 rounded-t-3xl lg:rounded-2xl shadow-2xl px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] lg:p-5 flex flex-col gap-3"
        >
          <span aria-hidden="true" className="lg:hidden block mx-auto mb-1 w-10 h-1 rounded-full bg-slate-600" />
          <h2 id="skicka-kund-rubrik" className="text-lg font-semibold text-white">Skicka till kund?</h2>
          <p id="skicka-kund-text" className="text-sm text-slate-300 leading-relaxed">
            {`${bestamdForm(rapportNamn).charAt(0).toUpperCase()}${bestamdForm(rapportNamn).slice(1)}`}
            {arendenummer ? <> för <span className="font-mono">{arendenummer}</span></> : null} skickas till:
          </p>
          <label htmlFor="skicka-kund-adress" className="sr-only">Kundens e-postadress</label>
          <input
            id="skicka-kund-adress"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={adress}
            onChange={e => setAdress(e.target.value)}
            disabled={skickar}
            aria-invalid={!giltig}
            aria-describedby="skicka-kund-adress-hjalp"
            placeholder="namn@foretag.se"
            data-epost
            className={`w-full rounded-xl border bg-slate-950/60 px-3.5 py-3 text-base font-semibold text-white placeholder-slate-500 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#20c58f] ${giltig ? 'border-slate-700' : 'border-red-500/70'}`}
          />
          {giltig
            ? <p id="skicka-kund-adress-hjalp" className="text-[13px] text-slate-400">{adressHjalp ?? 'Fel adress? Ändra den här. Ändringen gäller bara det här utskicket, ärendet ändras inte.'}</p>
            : <p id="skicka-kund-adress-hjalp" className="text-[13px] text-red-400">Ange en giltig e-postadress.</p>}
          {tidigare && (
            <p className="flex items-start gap-2 text-[13px] text-amber-300">
              <Icon name="kund.info" size={16} className="mt-0.5 flex-shrink-0" />
              {tidigare} Skickar du nu får kunden en ny version.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              ref={avbrytRef}
              type="button"
              onClick={onAvbryt}
              disabled={skickar}
              className="h-12 rounded-xl border border-slate-600 text-[15px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
            >
              Avbryt
            </button>
            <button
              type="button"
              onClick={() => onSkicka(adress.trim())}
              disabled={skickar || !giltig}
              className="h-12 flex items-center justify-center gap-2 rounded-xl bg-[#20c58f] text-[#04281c] text-[15px] font-semibold hover:bg-[#1bb07f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:ring-[#20c58f]"
            >
              {skickar ? <Icon name="allman.laddar" size={20} className="animate-spin" /> : <Icon name="rapport.skicka" size={20} />}
              {skickar ? 'Skickar...' : 'Skicka'}
            </button>
          </div>
        </section>
      </div>
    </Portal>
  )
}

export default SkickaTillKundArk
