// Nyckeltalstabell: ersätter rutnät av nyckeltalsrutor. En rad per nyckeltal med perioden, underlag,
// föregående period, förändring och en liten trendlinje. Används av Förfrågningar och Annonser och
// av de andra flikarna.
//
//   <Nyckeltalstabell trendRubrik="Per vecka" jamfor={urval.jamfor} rader={[
//     { namn: 'Förfrågningar', varde: tal(152), underlag: 'nyförsäljning', fore: tal(130),
//       forandring: { nu: 152, fore: 130 }, trend: [18, 20, 14] },
//   ]} />

import { useId, type ReactNode } from 'react'
import { tal } from '../marknad/marknadFormat'
import { useSerieFarger } from './farger'

const NB = String.fromCharCode(160)

export interface Forandring {
  nu: number | null | undefined
  fore: number | null | undefined
  /** relativ: procent (standard). pe: procentenheter för andelar (nu och fore som 0..1). */
  satt?: 'relativ' | 'pe'
  /** Lägre är bättre (svarstid, kostnad per konvertering). */
  omvand?: boolean
  /** Ingen färg: ökning är varken bra eller dålig (till exempel kostnad). */
  neutral?: boolean
}

export interface Nyckeltalsrad {
  namn: string
  varde: ReactNode
  /** Kort text om underlaget: "26 % av alla", "50 av 152". */
  underlag?: ReactNode
  /** Föregående period, formaterat. */
  fore?: ReactNode
  forandring?: Forandring
  /** Värden per hink i perioden; null hoppas över. Saknas eller platt nolla: ingen linje. */
  trend?: Array<number | null>
  /** Underrad (indragen, normal vikt), till exempel konverteringstyper under Konverteringar. */
  under?: boolean
  /** Dämpad rad (inget underlag). */
  dampad?: boolean
}

/** Förändringen som platt text med tecken och färg. */
export function ForandringText({ nu, fore, satt = 'relativ', omvand = false, neutral = false }: Forandring) {
  if (nu == null || fore == null || !Number.isFinite(nu) || !Number.isFinite(fore)) return <span className="text-slate-500">–</span>
  let skillnad: number
  let text: string
  if (satt === 'pe') {
    skillnad = (nu - fore) * 100
    const abs = Math.abs(skillnad)
    text = `${tal(abs, abs < 10 && abs % 1 ? 1 : 0)}${NB}p.e.`
  } else {
    if (fore === 0) return <span className="text-slate-500">{nu === 0 ? 'oförändrat' : 'ny mot noll'}</span>
    skillnad = (nu - fore) / Math.abs(fore)
    text = `${tal(Math.abs(skillnad) * 100, 0)}${NB}%`
  }
  const lika = Math.abs(skillnad) < (satt === 'pe' ? 0.5 : 0.005)
  if (lika) return <span className="text-slate-400">oförändrat</span>
  const upp = skillnad > 0
  const bra = neutral ? null : omvand ? !upp : upp
  const farg = bra == null ? 'text-slate-300' : bra ? 'text-[#20c58f]' : 'text-red-400'
  return (
    <span className={farg}>
      {upp ? '+' : '−'}
      {text}
      <span className="sr-only">{upp ? ' upp' : ' ner'} mot föregående period</span>
    </span>
  )
}

/** Liten trendlinje (140 × 28), sista punkten markerad. */
export function Trendlinje({ varden, titel, farg }: { varden: Array<number | null>; titel?: string; farg?: string }) {
  const f = useSerieFarger()
  const id = useId()
  const B = 140
  const H = 28
  const giltiga = varden.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null && Number.isFinite(p[1]))
  if (varden.length < 2 || giltiga.length < 2) return <span className="text-slate-600" aria-hidden="true">–</span>
  const max = Math.max(...giltiga.map((p) => p[1]))
  const min = Math.min(0, ...giltiga.map((p) => p[1]))
  if (max === 0 && min === 0) return <span className="text-slate-600" aria-hidden="true">–</span>
  const sp = max - min || 1
  const x = (i: number) => 3 + (i / (varden.length - 1)) * (B - 6)
  const y = (v: number) => H - 3 - ((v - min) / sp) * (H - 6)
  const linje = giltiga.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const sista = giltiga[giltiga.length - 1]!
  const fg = farg ?? f.trendlinje
  return (
    <svg viewBox={`0 0 ${B} ${H}`} width={B} height={H} className="block" role="img" aria-labelledby={id}>
      <title id={id}>{titel ?? 'Trend under perioden'}</title>
      <polyline points={linje} fill="none" stroke={fg} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(sista[0])} cy={y(sista[1])} r={2.5} fill={fg} />
    </svg>
  )
}

export function Nyckeltalstabell({
  rader,
  jamfor,
  trendRubrik = 'Trend',
  forsteRubrik = 'Nyckeltal',
  visaUnderlag = true,
  foreRubrik = 'Föregående period',
}: {
  rader: Nyckeltalsrad[]
  /** Visa kolumnerna Föregående period och Förändring. */
  jamfor: boolean
  trendRubrik?: string
  forsteRubrik?: string
  visaUnderlag?: boolean
  foreRubrik?: string
}) {
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] tabular-nums min-w-[640px]">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">{forsteRubrik}</th>
            <th scope="col" className="px-2 py-2 text-right font-medium">Perioden</th>
            {visaUnderlag && <th scope="col" className="px-2 py-2 text-left font-medium">Underlag</th>}
            {jamfor && <th scope="col" className="px-2 py-2 text-right font-medium">{foreRubrik}</th>}
            {jamfor && <th scope="col" className="px-2 py-2 text-right font-medium">Förändring</th>}
            <th scope="col" className="px-2 py-2 text-left font-medium">{trendRubrik}</th>
          </tr>
        </thead>
        <tbody>
          {rader.map((r) => (
            <tr key={r.namn} className="border-b border-slate-700/50 last:border-b-0">
              <th
                scope="row"
                className={`py-2.5 text-left ${r.under ? 'pl-6 pr-2 font-normal text-slate-300' : 'px-2 font-medium text-slate-200'}`}
              >
                {r.namn}
              </th>
              <td className={`px-2 py-2.5 text-right whitespace-nowrap ${r.under ? 'text-slate-200' : 'text-[15px] font-semibold'} ${r.dampad ? 'text-slate-500' : 'text-white'}`}>
                {r.varde}
              </td>
              {visaUnderlag && <td className="px-2 py-2.5 text-slate-400">{r.underlag}</td>}
              {jamfor && <td className="px-2 py-2.5 text-right text-slate-400 whitespace-nowrap">{r.fore ?? '–'}</td>}
              {jamfor && (
                <td className="px-2 py-2.5 text-right whitespace-nowrap">{r.forandring ? <ForandringText {...r.forandring} /> : <span className="text-slate-500">–</span>}</td>
              )}
              <td className="px-2 py-1.5">{r.trend ? <Trendlinje varden={r.trend} titel={`${r.namn} under perioden`} /> : <span className="text-slate-600" aria-hidden="true">–</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
