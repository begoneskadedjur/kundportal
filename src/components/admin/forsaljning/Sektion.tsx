// Gemensamma byggstenar för Försäljning och marknad: Sektion, InfoKnapp, Forklaring och Statusrad.
// Regler (Christian): inga KPI-kort, inga piller, bara portalens egna ikoner (Icon) och bara där de
// säger något, förklarande text bakom (i) så att varje sektion läses på några sekunder: rubrik, en
// rad, diagram eller tabell. Färger via Tailwind-klasserna som byter tema själva.

import { useId, useState, type ReactNode } from 'react'
import { Icon, type IconName } from '../../icons/Icon'

/** Runda (i)-knappen som fäller ut en förklaring. Styrs av föräldern (oppen, onVaxla). */
export function InfoKnapp({
  oppen,
  onVaxla,
  kontrollerar,
  etikett = 'Så räknas det',
}: {
  oppen: boolean
  onVaxla: () => void
  /** id på förklaringen som knappen fäller ut. */
  kontrollerar?: string
  etikett?: string
}) {
  return (
    <button
      type="button"
      onClick={onVaxla}
      aria-expanded={oppen}
      aria-controls={kontrollerar}
      aria-label={etikett}
      title={etikett}
      className={`w-7 h-7 flex-none inline-flex items-center justify-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
        oppen ? 'border-slate-400 bg-slate-700 text-white' : 'border-slate-600 text-slate-400 hover:text-white hover:border-slate-400'
      }`}
    >
      <Icon name="allman.info" size={16} />
    </button>
  )
}

/** Den utfällda förklaringen: en ruta med en eller flera stycken. */
export function Forklaring({ id, children, className = '' }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <div id={id} className={`px-4 py-3 rounded-lg bg-slate-900/60 border border-slate-700 text-[13px] leading-relaxed text-slate-300 space-y-1.5 ${className}`}>
      {children}
    </div>
  )
}

/**
 * En sektion: rubrik med valfri ikon, högst en rad undertext, valfri (i) med förklaring, valfritt
 * innehåll till höger om rubriken (växlar, export), och innehållet.
 */
export function Sektion({
  titel,
  ikon,
  under,
  info,
  hoger,
  children,
  className = '',
}: {
  titel: ReactNode
  ikon?: IconName
  /** Högst en rad. Längre förklaringar hör hemma i info. */
  under?: ReactNode
  /** Förklaringen bakom (i). Utan info visas ingen knapp. */
  info?: ReactNode
  hoger?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const [oppen, setOppen] = useState(false)
  const id = useId()
  return (
    <section className={`bg-slate-800/40 border border-slate-700 rounded-xl px-4 py-4 sm:px-6 sm:py-5 min-w-0 flex flex-col gap-3 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold text-white flex items-center gap-2.5 min-w-0">
              {ikon && <Icon name={ikon} size={20} className="text-slate-400 flex-none" />}
              <span className="min-w-0">{titel}</span>
            </h2>
            {info && <InfoKnapp oppen={oppen} onVaxla={() => setOppen((o) => !o)} kontrollerar={id} />}
          </div>
          {under && <p className="text-[13px] text-slate-400 mt-0.5 truncate">{under}</p>}
        </div>
        {hoger}
      </div>
      {info && oppen && <Forklaring id={id}>{info}</Forklaring>}
      {children}
    </section>
  )
}

export type StatusTon = 'ok' | 'varning' | 'fel' | 'neutral'

const TON: Record<StatusTon, string> = {
  ok: 'bg-[#20c58f]',
  varning: 'bg-amber-400',
  fel: 'bg-red-400',
  neutral: 'bg-slate-400',
}

/** Statusrad: punkt och platt text (aldrig piller). */
export function Statusrad({ ton, children, className = '' }: { ton: StatusTon; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-start gap-2 text-[13px] text-slate-300 ${className}`}>
      <span className={`mt-[7px] w-2 h-2 rounded-full flex-none ${TON[ton]}`} aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </span>
  )
}

/** Tomt läge inne i en sektion. */
export function Tomt({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-slate-500">{children}</p>
}

/** Felruta. */
export function Fel({ children }: { children: ReactNode }) {
  return <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-3">{children}</div>
}

/** Understrukna växlar (aldrig piller), till exempel Kundgrupp eller Källa. */
export function Vaxlar<T extends string>({
  val,
  varde,
  onVal,
  etikett,
}: {
  val: Array<[T, string]>
  varde: T
  onVal: (v: T) => void
  etikett: string
}) {
  return (
    <div role="radiogroup" aria-label={etikett} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
      {val.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={varde === v}
          onClick={() => onVal(v)}
          className={`pb-0.5 border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-t ${
            varde === v ? 'border-[#20c58f] text-white font-medium' : 'border-transparent text-slate-400 hover:text-white'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
