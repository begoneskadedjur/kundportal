// src/components/admin/customers/record/kundkort3/loptid/LoptidDelar.tsx
// Delarna i avsnittet Löptid och uppsägning (kundkort 3, etapp 7, skissens
// d_multi_loptid, k_liten_loptid och k_region_enhet_uppsagning). Bara
// visning: allt kommer in som props, inget läser kundkortets context eller
// databasen. Avsnittet (avsnitt/Loptid.tsx) kopplar ihop dem.

import { useState, type ReactNode } from 'react'
import { Icon } from '../../../../../icons/Icon'
import { MedTips } from '../../kundkort2/ui'
import { NIVA_TEXT, kallaText, type ArvsSteg } from '../enhetslista'
import type { FaktaRad, HanderRad, LoptidsVy, Stapel, Ton } from './loptid'

const TON_KLASS: Record<Exclude<Ton, null>, string> = { gul: 'text-amber-300', rod: 'text-red-300' }

/** Textlänk (Visa vad som händer, Ångra uppsägningen) */
function Lank({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1 min-h-[44px] text-sm font-medium text-[#20c58f] hover:text-[#5eead4] disabled:opacity-50 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
    >
      {children}
    </button>
  )
}

const KNAPP_ROD =
  'min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-lg border border-red-400/45 bg-red-900/25 text-red-200 text-sm font-semibold whitespace-nowrap hover:bg-red-900/40 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'
const KNAPP_NEUTRAL =
  'min-h-[44px] inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-600 bg-slate-900 text-slate-100 text-sm font-semibold whitespace-nowrap hover:bg-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

// ---------------------------------------------------------------------------
// Löptiden

/** Stapeln: start, i dag, sista uppsägningsdag (eller besked om option) och slutet */
export function Loptidsstapel({ stapel }: { stapel: Stapel }) {
  const { start, slut, mitt, mittPos, idagPos } = stapel
  return (
    <div data-loptid="stapel">
      {slut && (
        <div className="relative pt-5 pb-1">
          <div className="relative h-2 rounded-full bg-slate-800">
            <div className="absolute inset-y-0 left-0 rounded-full bg-[#20c58f]" style={{ width: `${idagPos}%` }} />
            <div className="absolute -top-1.5 h-5 w-0.5 bg-[#20c58f]" style={{ left: `${idagPos}%` }} aria-hidden />
            {mitt && mittPos != null && <div className="absolute -top-1 h-4 w-0.5 bg-amber-400" style={{ left: `${mittPos}%` }} aria-hidden />}
          </div>
          <div
            className="absolute top-0 text-[11px] font-semibold text-[#20c58f] -translate-x-1/2 whitespace-nowrap"
            style={{ left: `${Math.min(94, Math.max(6, idagPos))}%` }}
          >
            I dag
          </div>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
        <span className="flex flex-col">
          <span className="text-slate-200 tabular-nums">{start}</span>
          <span className="text-slate-500">start</span>
        </span>
        <span className="flex flex-col items-center text-center">
          <span className={`tabular-nums ${mitt ? 'text-amber-300' : 'text-slate-200'}`}>{mitt ?? 'ingen'}</span>
          <span className="text-slate-500">{stapel.mittEtikett}</span>
        </span>
        <span className="flex flex-col items-end text-right">
          <span className="text-slate-200 tabular-nums">{slut ?? 'tills vidare'}</span>
          <span className="text-slate-500">{stapel.slutEtikett}</span>
        </span>
      </div>
    </div>
  )
}

function Faktalista({ rader }: { rader: FaktaRad[] }) {
  return (
    <dl className="min-w-0">
      {rader.map((r) => (
        <div key={r.etikett} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 py-2 border-b border-slate-800/70 last:border-b-0">
          <dt className="text-sm text-slate-400">{r.etikett}</dt>
          <dd className="min-w-0">
            <span className={`block text-sm ${r.ton ? TON_KLASS[r.ton] : 'text-slate-100'} ${/^\d{4}-\d{2}-\d{2}$/.test(r.varde) ? 'tabular-nums whitespace-nowrap' : ''}`}>
              {r.varde}
            </span>
            {r.not && <span className="block text-[11px] text-slate-500">{r.not}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Stapeln, faktan i två spalter och meningen om uppsägning i dag */
export function LoptidOversikt({ vy }: { vy: LoptidsVy }) {
  return (
    <div className="flex flex-col gap-4 min-w-0">
      {vy.stapel && <Loptidsstapel stapel={vy.stapel} />}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10">
        <Faktalista rader={vy.vanster} />
        <Faktalista rader={vy.hoger} />
      </div>
      {vy.sistaDag ? (
        <p className="text-sm text-slate-300">
          Avtalet är uppsagt och gäller och faktureras till och med sista dagen{' '}
          <b className="text-slate-100 tabular-nums whitespace-nowrap">{vy.sistaDag}</b>.
        </p>
      ) : vy.sistaDagOmIdag ? (
        <p className="text-sm text-slate-300">
          Sägs avtalet upp i dag blir sista dagen <b className="text-slate-100 tabular-nums whitespace-nowrap">{vy.sistaDagOmIdag}</b>. {vy.efterMening}
        </p>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Det här händer

/** Visa och dölj vad som händer, och raderna */
export function DetHarHander({ rader, forvaltOppen = true }: { rader: HanderRad[]; forvaltOppen?: boolean }) {
  const [oppen, setOppen] = useState(forvaltOppen)
  return (
    <div className="min-w-0">
      <Lank onClick={() => setOppen((v) => !v)}>
        {oppen ? 'Dölj vad som händer' : 'Visa vad som händer'}
        <Icon name="allman.chevron" size={16} className={`transition-transform ${oppen ? 'rotate-90' : ''}`} />
      </Lank>
      {oppen && (
        <dl aria-label="Det här händer" className="min-w-0">
          {rader.map((r) => (
            <div key={r.etikett} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-4 py-2 border-b border-slate-800/70 last:border-b-0">
              <dt className="text-sm text-slate-400">{r.etikett}</dt>
              <dd className="min-w-0">
                <span className="block text-sm text-slate-100">{r.varde}</span>
                {r.not && <span className="block text-[11px] text-slate-500">{r.not}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/** Rutans ram: röd kant eftersom en uppsägning är svår att backa i praktiken */
function Ruta({ rubrik, ingress, hjalp, children }: { rubrik: string; ingress: ReactNode; hjalp?: string; children: ReactNode }) {
  return (
    <section aria-label={rubrik} className="min-w-0 rounded-2xl border border-red-500/30 bg-slate-900/40 p-4 sm:p-5 flex flex-col gap-3">
      <div>
        <MedTips hjalp={hjalp} etikett={rubrik}>
          <h4 className="text-[15px] font-semibold text-slate-100">{rubrik}</h4>
        </MedTips>
        <p className="text-sm text-slate-400 mt-1">{ingress}</p>
      </div>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Säg upp hela avtalet

export function AvtaletsUppsagning({
  lage,
  enheter,
  rader,
  sistaDag,
  orsak,
  busy,
  onSagUpp,
  onAngra,
}: {
  /** sag-upp = kan sägas upp, angra = uppsagt och löpande, null = går inte här */
  lage: 'sag-upp' | 'angra' | null
  /** Antal enheter i avtalet (0 = kunden är platsen) */
  enheter: number
  rader: HanderRad[]
  /** Uppsagt: sista dagen */
  sistaDag: string | null
  /** Varför avtalet inte kan sägas upp här (lage null) */
  orsak: string | null
  busy: boolean
  onSagUpp: () => void
  onAngra: () => void
}) {
  if (lage === 'angra') {
    return (
      <Ruta rubrik="Avtalet är uppsagt" ingress={`Avtalet löper och faktureras till och med ${sistaDag ?? 'sista dagen'}. Ångra uppsägningen om kunden stannar.`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" onClick={onAngra} disabled={busy} className={KNAPP_NEUTRAL}>
            <Icon name="avtalskarta.angrauppsagning" size={20} />
            Ångra uppsägningen
          </button>
          <span className="text-xs text-slate-500">Scheman återupptas och avetableringen tas bort. Inget ändras förrän du bekräftar i rutan.</span>
        </div>
      </Ruta>
    )
  }
  const ingress = `Används när kunden lämnar oss eller avtalet ska ersättas.${enheter > 1 ? ` Alla ${enheter} enheter i avtalet avslutas.` : ''}`
  return (
    <Ruta rubrik="Säg upp hela avtalet" ingress={ingress}>
      <DetHarHander rader={rader} />
      {lage === 'sag-upp' ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
          <button type="button" onClick={onSagUpp} disabled={busy} className={KNAPP_ROD}>
            <Icon name="avtalskarta.sagupp" size={20} />
            Säg upp avtalet
          </button>
          <span className="text-xs text-slate-500">Rutan visar samma uppgifter innan något sparas. Avtalet sparas som historik och uppsägningen kan ångras.</span>
        </div>
      ) : (
        orsak && <p className="text-sm text-slate-400">{orsak}</p>
      )}
    </Ruta>
  )
}

// ---------------------------------------------------------------------------
// Säg upp en enhet

/** Arvsstegen: enhet, region eller del, avtal, kund. Det gröna steget gäller. */
export function Uppsagningsstege({ stege }: { stege: ArvsSteg[] }) {
  const galler = stege.find((s) => s.galler)
  return (
    <div className="min-w-0 pt-1">
      <p className="text-sm text-slate-400">
        Uppsägningen för enheten <span className="text-[11px] text-slate-500">{kallaText(stege, 'enhet')}</span>
      </p>
      <span className="block text-sm text-slate-100">{galler?.varde ?? 'saknas'}</span>
      <ol className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]" aria-label="Arvsstegen för uppsägningen">
        {stege.map((s, i) => (
          <li key={s.niva} className="flex items-center gap-1.5">
            {i > 0 && <Icon name="allman.chevron" size={16} className="text-slate-600" />}
            <span className={s.galler ? 'text-[#20c58f] font-medium' : s.varde ? 'text-slate-400' : 'text-slate-600'}>
              {NIVA_TEXT[s.niva]}
              {s.niva === 'region' || s.niva === 'del' ? ` ${s.namn}` : ''}: {s.varde ?? 'ingen egen'}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function EnhetensUppsagning({
  enheter,
  valtId,
  kalla,
  onValj,
  rader,
  stege,
  tillaten,
  orsak,
  onSagUpp,
  hjalp,
}: {
  hjalp?: string
  enheter: { id: string; namn: string }[]
  valtId: string | null
  /** vald i urvalet, exempel */
  kalla: string | null
  onValj: (id: string) => void
  rader: HanderRad[]
  stege: ArvsSteg[]
  tillaten: boolean
  orsak: string | null
  onSagUpp: (() => void) | null
}) {
  return (
    <Ruta rubrik="Säg upp en enhet" hjalp={hjalp} ingress="Används när kunden lämnar en plats. Avtalet och övriga enheter löper vidare.">
      {enheter.length === 0 ? (
        <p className="text-sm text-slate-400">Ingen enhet i avtalet kan sägas upp ensam just nu. Enheter utan egen rad i omfattningen följer avtalet.</p>
      ) : (
        <>
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor="loptid-enhet" className="text-xs font-medium text-slate-400">
                Enhet
              </label>
              {kalla && <span className="text-[11px] text-slate-500">{kalla}</span>}
            </div>
            <select
              id="loptid-enhet"
              value={valtId ?? ''}
              onChange={(e) => onValj(e.target.value)}
              className="mt-1 w-full h-11 px-3 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-[#20c58f]"
            >
              {enheter.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.namn}
                </option>
              ))}
            </select>
          </div>
          <DetHarHander rader={rader} />
          <Uppsagningsstege stege={stege} />
          {onSagUpp && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
              <button type="button" onClick={onSagUpp} disabled={!tillaten} title={!tillaten ? orsak ?? undefined : undefined} className={KNAPP_ROD}>
                <Icon name="avtalskarta.sagupp" size={20} />
                Säg upp enheten
              </button>
              <span className="text-xs text-slate-500">
                {tillaten ? 'Rutan visar samma uppgifter innan något sparas. Kan ångras här så länge avetableringen inte har börjat.' : orsak}
              </span>
            </div>
          )}
        </>
      )}
    </Ruta>
  )
}

/** Enheter som redan är uppsagda, med Ångra uppsägningen */
export function RedanUppsagt({
  rader,
  angrar,
  onAngra,
}: {
  rader: { id: string; namn: string; sistaDag: string; kanAngra: boolean }[]
  angrar: string | null
  onAngra: ((id: string) => void) | null
}) {
  if (rader.length === 0) return null
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-[.12em] text-slate-500 pb-1">Redan uppsagt</p>
      <ul>
        {rader.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-slate-800/70 last:border-b-0 py-1">
            <span className="text-sm text-slate-100 min-w-0">
              {r.namn}{' '}
              <span className="inline-flex items-center gap-1.5 text-red-300">
                <span className="w-1.5 h-1.5 rounded-full bg-red-400" aria-hidden />
                sista dag <span className="tabular-nums">{r.sistaDag}</span>
              </span>
            </span>
            {r.kanAngra && onAngra && (
              <Lank onClick={() => onAngra(r.id)} disabled={angrar != null}>
                <Icon name="avtalskarta.angrauppsagning" size={16} />
                {angrar === r.id ? 'Ångrar' : 'Ångra uppsägningen'}
              </Lank>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Radera avtalet

export function RaderaAvtalet({ onRadera }: { onRadera: (() => void) | null }) {
  return onRadera ? (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-300">
        Avtalet skapades i portalen och kan raderas så länge det saknar fakturarader, ärenden och kontrollbesök. Har det historik säger du upp det i stället.
      </p>
      <div>
        <button type="button" onClick={onRadera} className={KNAPP_ROD}>
          <Icon name="allman.radera" size={20} />
          Radera avtalet
        </button>
      </div>
    </div>
  ) : (
    <p className="text-sm text-slate-300">
      Finns bara för avtal som skapats i portalen och som saknar fakturarader, ärenden och kontrollbesök. Det här avtalet kommer inte från portalen och kan därför inte
      raderas. Säg upp det i stället.
    </p>
  )
}
