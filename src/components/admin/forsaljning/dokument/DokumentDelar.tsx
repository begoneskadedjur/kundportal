// Delarna i fliken Offerter och avtal: de två slagen överst, diagrammen per månad, tabellerna Utfall och
// värde, Per ansvarig och Att agera på, ursprunget, efter signering och hur de vunna förfrågningarna
// fakturerades. Talen räknas om i dokumentVisning.ts. Inga KPI-kort och inga piller: platt text med
// statuspunkt. Kolumner med belopp visas inte alls utan behörigheten (belopp = false).

import { Fragment, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Icon } from '../../../icons/Icon'
import { kr, tal } from '../../marknad/marknadFormat'
import { useSerieFarger } from '../farger'
import { DeladStapel } from '../DeladStapel'
import { Statusrad, Tomt } from '../Sektion'
import type { EfterSignering, Kr, ListDokument, Skillnad, Ursprung, UrsprungNyckel } from '../../../../services/dokumentStatistikService'
import {
  URSPRUNG,
  UTFALL_NAMN,
  slagText,
  utfallsdelar,
  type AgeraRad,
  type AnsvarigDelVisning,
  type AnsvarigVisning,
  type Faktureringsdelar,
  type ManadMatt,
  type ManadStapel,
  type PerAnsvarig,
  type SlagOversikt,
  type Utfall,
  type Utfallsantal,
  type Utfallsrad,
} from './dokumentVisning'
import { useUtfallFarger, type UtfallFarg } from './dokumentFarger'

const NB = ' '
const pct = (p: number | null | undefined) => (p == null ? '–' : `${tal(p)}${NB}%`)
const dagar = (d: number | null | undefined) => (d == null ? '–' : tal(d, 1))

/** Siffercell. Nollor dämpas. */
function Tal({ v, belopp, fet }: { v: number | null; belopp?: boolean; fet?: boolean }) {
  return (
    <td className={`px-2 py-2.5 text-right tabular-nums whitespace-nowrap ${v ? (fet ? 'text-white font-semibold' : 'text-slate-200') : 'text-slate-500'}`}>
      {belopp ? kr(v) : tal(v)}
    </td>
  )
}

// ---------- De två slagen ----------

const SLAG_TEXT = {
  offert: {
    titel: 'Offerter',
    ikon: 'dok.offert' as const,
    forklaring: 'Ett pris på ett engångsjobb till privatperson eller företag. Signerad offert bokas som ärende och faktureras när jobbet är klart.',
  },
  avtal: {
    titel: 'Avtalsförslag',
    ikon: 'dok.avtal' as const,
    forklaring: 'Ett löpande skadedjursavtal med årspremie. Signerat avtal gör kunden till avtalskund.',
  },
}

function stapeldelar(u: Utfallsantal, farg: UtfallFarg) {
  return utfallsdelar(u).map((d) => ({ id: d.id, namn: UTFALL_NAMN[d.id], antal: d.antal, farg: farg[d.id] }))
}

function Ruta({ farg, children }: { farg: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-sm flex-none" style={{ background: farg }} aria-hidden="true" />
      {children}
    </span>
  )
}

export function Slagdel({ o, belopp, lage }: { o: SlagOversikt; belopp: boolean; lage: 'ar1' | 'hela' }) {
  const farg = useUtfallFarger()
  const t = SLAG_TEXT[o.slag]
  const varde = belopp && o.skickatVarde != null ? `${kr(o.skickatVarde)}${o.slag === 'avtal' ? (lage === 'hela' ? ', hela avtalstiden' : ', första året') : ''}` : null
  return (
    <section className="bg-slate-800/40 border border-slate-700 rounded-xl px-4 py-4 sm:px-6 sm:py-5 min-w-0 flex flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold text-white flex items-center gap-2.5">
          <Icon name={t.ikon} size={20} className="text-slate-400 flex-none" />
          {t.titel}
        </h2>
        <p className="text-[13px] text-slate-400 mt-0.5">{t.forklaring}</p>
      </div>
      <p className="text-[15px]">
        <span className="font-bold text-white">
          {tal(o.skickade)} skickade
        </span>
        {varde && <span className="text-slate-400 ml-2">{varde}</span>}
      </p>
      <DeladStapel delar={stapeldelar(o, farg)} hojd={28} etikett={`Utfall för ${t.titel.toLowerCase()}`} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-300">
        <Ruta farg={farg.signerad}>
          {tal(o.signerade)} signerade{belopp && o.signeratVarde != null ? `, ${kr(o.signeratVarde)}` : ''}
        </Ruta>
        <Ruta farg={farg.vantar}>{tal(o.vantar)} väntar svar</Ruta>
        <Ruta farg={farg.forfallen}>{tal(o.forfallna)} förfallna</Ruta>
        {o.avbojda == null ? <span className="text-slate-500">avböjda ingår i förfallna</span> : <Ruta farg={farg.avbojd}>{tal(o.avbojda)} avböjda</Ruta>}
      </div>
      <p className="text-[13px] text-slate-300">
        Vinstandel av avgjorda <span className="font-bold text-white">{pct(o.vinstandel)}</span>
      </p>
    </section>
  )
}

// ---------- Skickat per månad ----------

const SERIER: Array<{ nyckel: Exclude<keyof ManadStapel, 'manad' | 'etikett' | 'summa'>; namn: string; farg: keyof UtfallFarg }> = [
  { nyckel: 'forfallen', namn: 'Förfallen', farg: 'forfallen' },
  { nyckel: 'avbojd', namn: 'Avböjd', farg: 'avbojd' },
  { nyckel: 'ovrigt', namn: 'Väntar svar eller avböjd', farg: 'ovrigt' },
  { nyckel: 'vantar', namn: 'Väntar svar', farg: 'vantar' },
  { nyckel: 'signerad', namn: 'Signerad', farg: 'signerad' },
]

function Tips({ active, payload, label, matt }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string; payload: ManadStapel }>; label?: string; matt: ManadMatt }) {
  if (!active || !payload?.length) return null
  const f = (n: number) => (matt === 'varde' ? kr(n) : tal(n))
  return (
    <div className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 shadow-lg text-xs">
      <div className="text-slate-300 mb-1">
        {label}: {f(payload[0]!.payload.summa)} skickat
      </div>
      {[...payload].reverse().filter((p) => p.value > 0).map((p) => (
        <div key={p.name} className="flex items-center gap-2 text-white">
          <span className="inline-block w-2 h-2 rounded-sm" style={{ background: p.color }} />
          <span className="text-slate-300">{p.name}</span>
          <span className="ml-auto tabular-nums pl-3">{f(p.value)}</span>
        </div>
      ))}
    </div>
  )
}

/** Två små diagram med samma axel: offerter och avtalsförslag, staplade på utfall. */
export function ManadsDiagram({ offerter, avtal, matt }: { offerter: ManadStapel[]; avtal: ManadStapel[]; matt: ManadMatt }) {
  const farg = useUtfallFarger()
  const f = useSerieFarger()
  const max = Math.max(1, ...offerter.map((s) => s.summa), ...avtal.map((s) => s.summa))
  const anvanda = SERIER.filter((s) => [...offerter, ...avtal].some((m) => m[s.nyckel] > 0) || s.nyckel === 'signerad' || s.nyckel === 'vantar' || s.nyckel === 'forfallen' || (s.nyckel === 'avbojd' && matt === 'antal'))
  const axel = { fontSize: 11, fill: f.axel }
  const diagram = (titel: string, data: ManadStapel[]) => (
    <figure className="min-w-0">
      <figcaption className="text-sm font-medium text-slate-200 mb-2">{titel}</figcaption>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke={f.rutnat} strokeDasharray="2 4" />
            <XAxis dataKey="etikett" tick={axel} tickLine={false} axisLine={{ stroke: f.rutnat }} />
            <YAxis
              tick={axel}
              tickLine={false}
              axisLine={false}
              width={matt === 'varde' ? 56 : 28}
              allowDecimals={false}
              domain={[0, max]}
              tickFormatter={(v: number) => (matt === 'varde' ? `${tal(v / 1000)}${NB}tkr` : tal(v))}
            />
            <Tooltip cursor={{ fill: f.rutnat, opacity: 0.4 }} content={<Tips matt={matt} />} />
            {anvanda.map((s, i) => (
              <Bar
                key={s.nyckel}
                dataKey={s.nyckel}
                name={s.namn}
                stackId="u"
                fill={farg[s.farg]}
                stroke={f.yta}
                strokeWidth={1}
                maxBarSize={28}
                radius={i === anvanda.length - 1 ? [4, 4, 0, 0] : undefined}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-slate-300">
        {[...anvanda].reverse().map((s) => (
          <Ruta key={s.nyckel} farg={farg[s.farg]}>
            {s.namn}
          </Ruta>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {diagram('Offerter, privatperson och företag', offerter)}
        {diagram('Avtalsförslag', avtal)}
      </div>
    </div>
  )
}

// ---------- Utfall och värde ----------

export function UtfallTabell({ rader, belopp }: { rader: Utfallsrad[]; belopp: boolean }) {
  const kol: Array<[string, boolean]> = [
    ['Skickade', true],
    ['Skickat värde', belopp],
    ['Signerade', true],
    ['Signerat värde', belopp],
    ['Avböjda', true],
    ['Förfallna', true],
    ['Förfallet värde', belopp],
    ['Väntar svar', true],
    ['Väntar, värde', belopp],
    ['Vinstandel av avgjorda', true],
    ['Median dagar till signering', true],
  ]
  return (
    <div className="overflow-x-auto -mx-1">
      <table className={`w-full text-[13px] tabular-nums ${belopp ? 'min-w-[1080px]' : 'min-w-[760px]'}`}>
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">
              Slag
            </th>
            {kol
              .filter(([, v]) => v)
              .map(([namn]) => (
                <th key={namn} scope="col" className={`px-2 py-2 text-right font-medium ${namn === 'Avböjda' ? 'text-slate-200' : ''}`}>
                  {namn}
                </th>
              ))}
          </tr>
        </thead>
        <tbody>
          {rader.map((r) => {
            if (r.typ === 'grupp') {
              return (
                <tr key={r.id}>
                  <th scope="colgroup" colSpan={12} className="px-2 pt-3 pb-1 text-left text-xs font-semibold text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Icon name={r.id === 'g_avtal' ? 'dok.avtal' : 'dok.offert'} size={16} />
                      {r.namn}
                    </span>
                  </th>
                </tr>
              )
            }
            const fet = r.typ !== 'del'
            return (
              <tr key={r.id} className={r.typ === 'alla' ? 'border-t border-slate-600 font-semibold' : r.typ === 'summa' ? 'border-b border-slate-700' : 'border-b border-slate-700/40'}>
                <th scope="row" className={`py-2.5 text-left whitespace-nowrap ${r.typ === 'alla' ? 'px-2 text-white' : `pl-6 pr-2 ${fet ? 'font-semibold text-white' : 'font-normal text-slate-300'}`}`}>
                  {r.namn}
                </th>
                <Tal v={r.skickade} fet={fet} />
                {belopp && <Tal v={r.skickatVarde} belopp fet={fet} />}
                <Tal v={r.signerade} fet={fet} />
                {belopp && <Tal v={r.signeratVarde} belopp fet={fet} />}
                {r.avbojda == null ? <td className="px-2 py-2.5 text-right text-slate-500" title="Ingår i förfallna i webbunderlaget">–</td> : <Tal v={r.avbojda} fet={fet} />}
                <Tal v={r.forfallna} fet={fet} />
                {belopp && <Tal v={r.forfalletVarde} belopp fet={fet} />}
                <Tal v={r.vantar} fet={fet} />
                {belopp && <Tal v={r.vantarVarde} belopp fet={fet} />}
                <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-200">{pct(r.vinstandel)}</td>
                <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-300">{r.typ === 'alla' ? <span className="text-slate-500 font-normal">ej summerat</span> : dagar(r.median)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------- Per ansvarig ----------

function MiniStapel({ d, max, farg }: { d: AnsvarigDelVisning | null; max: number; farg: UtfallFarg }) {
  if (!d || !d.skickade) return <span className="text-slate-600" aria-hidden="true">–</span>
  const delar = utfallsdelar(d).filter((x) => x.antal > 0)
  return (
    <span
      className="flex gap-0.5 h-2.5 w-24"
      role="img"
      aria-label={delar.map((x) => `${UTFALL_NAMN[x.id]} ${x.antal}`).join(', ')}
    >
      {delar.map((x) => (
        <span key={x.id} className="block h-2.5 rounded-sm" style={{ width: `${(x.antal / Math.max(max, 1)) * 100}%`, background: farg[x.id as Utfall] }} />
      ))}
    </span>
  )
}

const STATUS_TEXT: Record<string, string> = {
  pending: 'väntar svar',
  overdue: 'förfallen',
  declined: 'avböjd',
  signed: 'signerad',
  active: 'aktivt',
  ended: 'avslutat',
}

function SkillnadLista({ titel, lista, dokLank }: { titel: string; lista: Skillnad[]; dokLank: (id: string) => string | null }) {
  if (!lista.length) return null
  return (
    <div className="space-y-1">
      <p className="font-medium text-slate-200">{titel}</p>
      <ul className="space-y-1">
        {lista.map((s) => {
          const lank = dokLank(s.id)
          return (
            <li key={s.id + s.finns_i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-slate-300 whitespace-nowrap">
                {s.typ === 'avtal' ? 'Avtal' : 'Offert'}, {STATUS_TEXT[s.status] ?? s.status}, {s.skapad}
              </span>
              <span className="text-slate-400">{s.skal}</span>
              {lank && (
                <Link to={lank} className="text-slate-300 underline underline-offset-2 hover:text-white">
                  Öppna
                </Link>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function AnsvarigTabell({ per, belopp, lage, dokLank }: { per: PerAnsvarig; belopp: boolean; lage: 'ar1' | 'hela'; dokLank: (id: string) => string | null }) {
  const farg = useUtfallFarger()
  const [oppen, setOppen] = useState<string | null>(null)
  const delKol = (d: AnsvarigDelVisning | null, max: number) => (
    <>
      <td className="px-2.5 py-2.5 border-l border-slate-700">
        <MiniStapel d={d} max={max} farg={farg} />
      </td>
      <Tal v={d?.skickade ?? 0} />
      <Tal v={d?.signerade ?? 0} />
      <Tal v={d?.forfallna ?? 0} />
      <Tal v={d?.vantar ?? 0} />
      {belopp && <Tal v={d?.signeratVarde ?? 0} belopp />}
    </>
  )
  const antalDelKol = belopp ? 6 : 5
  const kolumner = 1 + antalDelKol * 2 + (belopp ? 3 : 2)
  const rad = (r: AnsvarigVisning, total: boolean) => {
    const a = r.avstamning
    const kanOppnas = !total && (a.avvikelser.length > 0 || a.skapadeAtAndra.length > 0)
    const arOppen = oppen === r.nyckel
    const status = (
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        <span className={`w-2 h-2 rounded-full flex-none ${a.lage === 'stammer' ? 'bg-[#20c58f]' : a.lage === 'skiljer' ? 'bg-amber-400' : 'bg-slate-400'}`} aria-hidden="true" />
        {a.text}
      </span>
    )
    return (
      <Fragment key={r.nyckel}>
        <tr className={total ? 'border-t border-slate-600 font-semibold' : 'border-b border-slate-700/40'}>
          <th scope="row" className={`px-2 py-2.5 text-left whitespace-nowrap ${total ? 'text-white' : 'font-semibold text-slate-200'}`}>
            {r.namn}
          </th>
          {delKol(r.offerter, per.maxOfferter)}
          {delKol(r.avtal, per.maxAvtal)}
          <Tal v={r.avbojda} />
          {belopp && <Tal v={r.forfalletVarde} belopp />}
          <td className="px-2 py-2.5 border-l border-slate-700 text-slate-200">
            {kanOppnas ? (
              <button
                type="button"
                onClick={() => setOppen(arOppen ? null : r.nyckel)}
                aria-expanded={arOppen}
                className="inline-flex items-center gap-1.5 min-h-[32px] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
                title="Visa dokumenten som räknas olika"
              >
                {status}
                <span className="text-slate-500 text-xs">{arOppen ? 'Dölj' : 'Visa'}</span>
              </button>
            ) : (
              status
            )}
          </td>
        </tr>
        {kanOppnas && arOppen && (
          <tr className="border-b border-slate-700/40">
            <td colSpan={kolumner} className="px-3 py-3 bg-slate-900/40 text-[13px] space-y-3">
              <SkillnadLista titel="Räknas olika i statistiken och i personens Dokumentsignering" lista={a.avvikelser} dokLank={dokLank} />
              <SkillnadLista
                titel={`Skapade av ${r.namn} åt en annan ansvarig: syns i personens lista men räknas på den ansvarige, där de stämmer`}
                lista={a.skapadeAtAndra}
                dokLank={dokLank}
              />
            </td>
          </tr>
        )}
      </Fragment>
    )
  }
  if (!per.rader.length) return <Tomt>Inga skickade offerter eller avtalsförslag under perioden.</Tomt>
  return (
    <div className="overflow-x-auto -mx-1">
      <table className={`w-full text-[13px] tabular-nums ${belopp ? 'min-w-[1240px]' : 'min-w-[980px]'}`}>
        <thead>
          <tr className="text-slate-200">
            <th scope="col" rowSpan={2} className="px-2 py-2 text-left font-medium text-slate-400 align-bottom border-b border-slate-700">
              Ansvarig
            </th>
            {(['offert', 'avtal'] as const).map((s) => (
              <th key={s} scope="colgroup" colSpan={antalDelKol} className="px-2.5 py-2 text-left font-semibold border-l border-slate-700">
                <span className="inline-flex items-center gap-2">
                  <Icon name={SLAG_TEXT[s].ikon} size={16} className="text-slate-400" />
                  {SLAG_TEXT[s].titel}
                </span>
              </th>
            ))}
            <th scope="col" rowSpan={2} className="px-2 py-2 text-right font-medium text-slate-400 align-bottom border-b border-slate-700">
              Avböjda
            </th>
            {belopp && (
              <th scope="col" rowSpan={2} className="px-2 py-2 text-right font-medium text-slate-400 align-bottom border-b border-slate-700">
                Förfallet värde
              </th>
            )}
            <th scope="col" rowSpan={2} className="px-2 py-2 text-left font-semibold align-bottom border-b border-l border-slate-700">
              Dokumentsignering
            </th>
          </tr>
          <tr className="text-slate-400 border-b border-slate-700">
            {(['offert', 'avtal'] as const).map((s) => (
              <Fragment key={s}>
                <th scope="col" className="px-2.5 py-1.5 text-left font-medium border-l border-slate-700">
                  Utfall
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Skickade
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Signerade
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Förfallna
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  Väntar
                </th>
                {belopp && (
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">
                    {s === 'avtal' ? (lage === 'hela' ? 'Signerat värde, hela tiden' : 'Signerat värde, första året') : 'Signerat värde'}
                  </th>
                )}
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {per.rader.map((r) => rad(r, false))}
          {rad(per.totalt, true)}
        </tbody>
      </table>
    </div>
  )
}

/** Webbunderlaget: en rad per person, utan uppdelning och utan avstämning. */
export function AnsvarigTabellWebb({
  rader,
  belopp,
}: {
  rader: Array<{ namn: string; ovriga: boolean; skickade: number; signerade: number; vantar: number; forfallna: number; sigKr: Kr; forfKr: Kr }>
  belopp: boolean
}) {
  const farg = useUtfallFarger()
  const max = Math.max(1, ...rader.map((r) => r.skickade))
  if (!rader.length) return <Tomt>Inga offerter eller avtalsförslag till webbförfrågningar under perioden.</Tomt>
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] tabular-nums min-w-[680px]">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">
              Ansvarig
            </th>
            <th scope="col" className="px-2 py-2 text-left font-medium">
              Utfall
            </th>
            {['Skickade', 'Signerade', 'Väntar', 'Förfallna', ...(belopp ? ['Signerat värde', 'Förfallet värde'] : [])].map((k) => (
              <th key={k} scope="col" className="px-2 py-2 text-right font-medium">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rader.map((r) => (
            <tr key={r.namn} className="border-b border-slate-700/40">
              <th scope="row" className={`px-2 py-2.5 text-left font-semibold whitespace-nowrap ${r.ovriga ? 'text-slate-400' : 'text-slate-200'}`}>
                {r.namn}
              </th>
              <td className="px-2 py-2.5">
                <MiniStapel d={{ skickade: r.skickade, signerade: r.signerade, vantar: r.vantar, forfallna: r.forfallna, avbojda: null, signeratVarde: null }} max={max} farg={farg} />
              </td>
              <Tal v={r.skickade} />
              <Tal v={r.signerade} />
              <Tal v={r.vantar} />
              <Tal v={r.forfallna} />
              {belopp && <Tal v={r.sigKr} belopp />}
              {belopp && <Tal v={r.forfKr} belopp />}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------- Att agera på ----------

function DokumentRader({ dokument, belopp, dokLank }: { dokument: ListDokument[]; belopp: boolean; dokLank: (id: string) => string | null }) {
  if (!dokument.length) return <p className="text-slate-500">Inga dokument i listan.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] tabular-nums min-w-[640px]">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            {['Typ', 'Kund', 'Ansvarig', 'Skickad', ...(belopp ? ['Värde'] : []), 'Ålder', ''].map((k, i) => (
              <th key={k || i} scope="col" className={`px-2 py-1.5 font-medium ${k === 'Värde' || k === 'Ålder' ? 'text-right' : 'text-left'}`}>
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dokument.map((d) => {
            const lank = dokLank(d.id)
            return (
              <tr key={d.id} className="border-b border-slate-700/40 last:border-0">
                <td className="px-2 py-2 whitespace-nowrap text-slate-200">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={d.slag === 'avtal' ? 'dok.avtal' : 'dok.offert'} size={16} className="text-slate-400" />
                    {slagText(d)}
                  </span>
                </td>
                <td className="px-2 py-2 text-slate-300">{d.kund ?? '–'}</td>
                <td className="px-2 py-2 whitespace-nowrap text-slate-300">{d.ansvarig}</td>
                <td className="px-2 py-2 whitespace-nowrap text-slate-300">{d.skapad}</td>
                {belopp && <td className="px-2 py-2 text-right whitespace-nowrap text-slate-200">{d.varde ? kr(d.varde) : 'saknar värde'}</td>}
                <td className="px-2 py-2 text-right whitespace-nowrap text-slate-300">
                  {tal(d.dagar)} {d.dagar === 1 ? 'dag' : 'dagar'}
                </td>
                <td className="px-2 py-2 text-right">
                  {lank && (
                    <Link to={lank} className="inline-flex items-center min-h-[32px] text-slate-300 underline underline-offset-2 hover:text-white">
                      Öppna
                    </Link>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function AgeraTabell({ rader, belopp, dokLank }: { rader: AgeraRad[]; belopp: boolean; dokLank: (id: string) => string | null }) {
  const [oppen, setOppen] = useState<string | null>(null)
  const kolumner = belopp ? 5 : 4
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] tabular-nums min-w-[820px]">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">
              Lista
            </th>
            <th scope="col" className="px-2 py-2 text-left font-medium">
              Gäller
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              Antal
            </th>
            {belopp && (
              <th scope="col" className="px-2 py-2 text-right font-medium">
                Värde
              </th>
            )}
            <th scope="col" className="px-2 py-2 text-left font-medium">
              Nästa steg
            </th>
          </tr>
        </thead>
        <tbody>
          {rader.map((r) => {
            const arOppen = oppen === r.nyckel
            return (
              <Fragment key={r.nyckel}>
                <tr className="border-b border-slate-700/40">
                  <th scope="row" className="px-2 py-1 text-left font-medium text-slate-200">
                    <button
                      type="button"
                      onClick={() => setOppen(arOppen ? null : r.nyckel)}
                      aria-expanded={arOppen}
                      disabled={r.antal === 0}
                      className="w-full min-h-[44px] text-left inline-flex items-center gap-2 hover:text-white disabled:cursor-default disabled:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
                    >
                      <Statusrad ton={r.ton}>{r.namn}</Statusrad>
                    </button>
                  </th>
                  <td className="px-2 py-2.5 text-slate-300">{r.galler}</td>
                  <td className={`px-2 py-2.5 text-right font-semibold ${r.antal ? 'text-white' : 'text-slate-500'}`}>{tal(r.antal)}</td>
                  {belopp && <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-200">{r.utanVarde ? 'saknar värde' : kr(r.varde)}</td>}
                  <td className="px-2 py-2.5 text-slate-300">{r.antal ? r.steg : 'Inget att göra.'}</td>
                </tr>
                {arOppen && (
                  <tr className="border-b border-slate-700/40">
                    <td colSpan={kolumner} className="px-3 py-3 bg-slate-900/40">
                      <DokumentRader dokument={r.dokument} belopp={belopp} dokLank={dokLank} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---------- Ursprung och efter signering ----------

export function UrsprungTabell({ ursprung, belopp }: { ursprung: Partial<Record<UrsprungNyckel, Ursprung>>; belopp: boolean }) {
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] tabular-nums min-w-[420px]">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700">
            <th scope="col" className="px-2 py-2 text-left font-medium">
              Ursprung
            </th>
            {['Offerter', 'Avtalsförslag', 'Signerade', ...(belopp ? ['Signerat värde'] : [])].map((k) => (
              <th key={k} scope="col" className="px-2 py-2 text-right font-medium">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {URSPRUNG.map(([nyckel, namn]) => {
            const u = ursprung[nyckel]
            return (
              <tr key={nyckel} className="border-b border-slate-700/40 last:border-0">
                <th scope="row" className={`px-2 py-2.5 text-left font-medium ${u?.antal ? 'text-slate-200' : 'text-slate-500'}`}>
                  {namn}
                </th>
                <Tal v={u?.offerter ?? 0} />
                <Tal v={u?.avtal ?? 0} />
                <Tal v={u?.signerade ?? 0} />
                {belopp && <Tal v={u?.signerat_varde ?? 0} belopp />}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Rad({ namn, varde, under }: { namn: string; varde: ReactNode; under?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 border-b border-slate-700/40 last:border-0">
      <span className="text-slate-300">
        {namn}
        {under && <span className="block text-xs text-slate-500">{under}</span>}
      </span>
      <span className="text-white font-semibold tabular-nums whitespace-nowrap">{varde}</span>
    </div>
  )
}

export function EfterSigneringVy({ e, belopp }: { e: EfterSignering; belopp: boolean }) {
  const o = e.offerter
  const a = e.avtal
  const mot = o.fakturerat_mot_offert
  const motText =
    mot.antal === 0
      ? 'Inga än'
      : belopp && mot.offert_varde
        ? `${kr(mot.fakturerat_belopp)} av ${kr(mot.offert_varde)}`
        : `${tal(mot.antal)} ${mot.antal === 1 ? 'offert' : 'offerter'}`
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-[13px]">
      <div>
        <p className="flex items-center gap-2 font-medium text-slate-200 mb-1">
          <Icon name="dok.offert" size={16} className="text-slate-400" />
          Offerter
        </p>
        <Rad namn="Signerade" varde={tal(o.signerade)} />
        <Rad namn="Bokade" varde={tal(o.bokade)} />
        <Rad namn="Fakturerade" varde={belopp ? `${tal(o.fakturerade)}, ${kr(o.fakturerat_belopp)}` : tal(o.fakturerade)} />
        <Rad
          namn="Fakturerat mot offertens belopp"
          under={mot.antal ? `${tal(mot.antal)} ${mot.antal === 1 ? 'offert' : 'offerter'} med eget offertbelopp` : undefined}
          varde={motText}
        />
      </div>
      <div>
        <p className="flex items-center gap-2 font-medium text-slate-200 mb-1">
          <Icon name="dok.avtal" size={16} className="text-slate-400" />
          Avtal
        </p>
        <Rad namn="Signerade" varde={tal(a.signerade)} />
        <Rad namn="Kund upplagd" varde={tal(a.med_kund_kopplad)} />
        <Rad namn="Fakturerade" varde={belopp ? `${tal(a.fakturerade)}, ${kr(a.fakturerat_belopp)}` : tal(a.fakturerade)} />
      </div>
    </div>
  )
}

// ---------- Hur de vunna förfrågningarna fakturerades (webbunderlaget) ----------

function Fordelning({ titel, delar, total }: { titel: string; delar: Array<{ farg: string; text: string; belopp: number; tom?: boolean }>; total: number }) {
  const summa = delar.reduce((s, d) => s + d.belopp, 0)
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold text-white">{titel}</span>
        <span className="tabular-nums">
          <span className="font-bold text-white">{kr(summa)}</span>
          <span className="ml-2 text-slate-400">{total ? pct(Math.round((summa / total) * 100)) : '–'}</span>
        </span>
      </div>
      <div className="h-3 w-full rounded bg-slate-700/30 flex gap-0.5 overflow-hidden" role="img" aria-label={`${titel}: ${kr(summa)}`}>
        {delar.map((d) => (d.belopp > 0 && total > 0 ? <div key={d.text} className="h-full" style={{ width: `${(d.belopp / total) * 100}%`, background: d.farg }} /> : null))}
      </div>
      {delar.map((d) => (
        <div key={d.text} className={`flex items-center justify-between gap-3 text-[13px] ${d.belopp ? 'text-slate-300' : 'text-slate-500'}`}>
          <Ruta farg={d.farg}>{d.text}</Ruta>
          <span className="tabular-nums whitespace-nowrap">{kr(d.belopp)}</span>
        </div>
      ))}
    </div>
  )
}

export function FaktureradeVy({ f }: { f: Faktureringsdelar }) {
  const s = useSerieFarger()
  return (
    <div className="space-y-4">
      <Fordelning
        titel="Engångsjobb"
        total={f.total}
        delar={[
          { farg: s.kategori[0]!, text: 'Direkt på ärendet, utan offert', belopp: f.engang.direkt },
          { farg: s.kategori[1]!, text: 'Efter signerad offert', belopp: f.engang.efterOffert },
        ]}
      />
      <Fordelning
        titel="Avtal och avtalskunder"
        total={f.total}
        delar={[
          { farg: s.kategori[6]!, text: 'Avtalsfakturor efter signerat avtal', belopp: f.avtal.avtal },
          { farg: s.kategori[3]!, text: 'Offerter och ärenden till avtalskunder', belopp: f.avtal.avtalskund },
        ]}
      />
    </div>
  )
}
