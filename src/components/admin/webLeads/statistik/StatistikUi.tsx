// Byggstenar för statistiken över förfrågningar (Försäljning och marknad) och Leads (B2B): förändring,
// växlar som understrukna flikar och tunn andelsstapel. Inga piller. Nyckeltalsrutorna är borta sedan
// 2026-12-03: nyckeltal visas som tabell (forsaljning/Nyckeltalstabell).

import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { tal } from '../../marknad/marknadFormat'
import { NB } from './statistikData'

/** Förändring mot föregående period. relativ: procent, pe: procentenheter. omvand: lägre är bättre. */
export function Delta({
  nu,
  fore,
  satt = 'relativ',
  omvand = false,
}: {
  nu: number | null | undefined
  fore: number | null | undefined
  satt?: 'relativ' | 'pe'
  omvand?: boolean
}) {
  if (nu == null || fore == null || !Number.isFinite(nu) || !Number.isFinite(fore)) {
    return <span className="text-xs text-slate-500">ingen jämförelse</span>
  }
  let skillnad: number
  let text: string
  if (satt === 'pe') {
    skillnad = (nu - fore) * 100
    text = `${tal(Math.abs(skillnad), Math.abs(skillnad) < 10 && skillnad % 1 ? 1 : 0)}${NB}p.e.`
  } else {
    if (fore === 0) {
      return <span className="text-xs text-slate-500">{nu === 0 ? 'oförändrat' : 'ny mot noll'}</span>
    }
    skillnad = (nu - fore) / fore
    text = `${tal(Math.abs(skillnad) * 100, 0)}${NB}%`
  }
  const lika = Math.abs(skillnad) < (satt === 'pe' ? 0.5 : 0.005)
  const upp = skillnad > 0
  const bra = omvand ? !upp : upp
  const farg = lika ? 'text-slate-400' : bra ? 'text-[#20c58f]' : 'text-red-400'
  const Ikon = lika ? Minus : upp ? ArrowUp : ArrowDown
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs ${farg}`}>
      <Ikon className="w-3 h-3" aria-hidden="true" />
      {lika ? 'oförändrat' : text}
      <span className="sr-only">{lika ? '' : upp ? ' upp' : ' ner'} mot föregående period</span>
    </span>
  )
}

/** Understrukna växlar (aldrig piller). */
export function Vaxel<T extends string>({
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
    <div role="tablist" aria-label={etikett} className="flex flex-wrap gap-x-3 border-b border-slate-700/60 text-xs">
      {val.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={varde === v}
          onClick={() => onVal(v)}
          className={`pb-1.5 -mb-px border-b-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-t ${
            varde === v ? 'border-[#20c58f] text-white font-medium' : 'border-transparent text-slate-400 hover:text-white'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Tunn stapel för andelar i tabeller och listor. */
export function Andelsstapel({ andel, farg = 'bg-[#20c58f]' }: { andel: number; farg?: string }) {
  const p = Math.max(0, Math.min(1, andel))
  return (
    <div className="h-1 w-full bg-slate-700/40 rounded-full overflow-hidden" aria-hidden="true">
      <div className={`h-full rounded-full ${farg}`} style={{ width: `${p * 100}%` }} />
    </div>
  )
}
