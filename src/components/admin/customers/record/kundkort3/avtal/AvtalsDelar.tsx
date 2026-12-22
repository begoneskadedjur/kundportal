// src/components/admin/customers/record/kundkort3/avtal/AvtalsDelar.tsx
// Delarna i avsnittet Avtal och innehåll (kundkort 3, etapp 6, skissens
// d_multi_avtal, d_liten_avtal och k_region_avtal2). Bara visning: allt kommer
// in som props, inget läser kundkortets context eller databasen. Avsnittet
// (avsnitt/AvtalInnehall.tsx) kopplar ihop dem med AvtalsInstallningar.

import type { ReactNode, Ref } from 'react'
import { Icon } from '../../../../../icons/Icon'
import { MedTips, StatusPunkt } from '../../kundkort2/ui'
import { AVTAL_SEKTIONER, SEKTION_HJALP, type AvtalsSektionId } from './sektioner'
import { SEKTION_LANK, TABELL, TABELL_HUVUD } from '../../kundkort2/styles'
import type { InnehallsRad } from './innehall'

type Ton = 'gron' | 'gul' | 'rod' | 'bla' | 'gra'

/** Länk i en sektionsrubrik, med pil när den leder till ett annat avsnitt */
export function RubrikLank({ children, onClick, pil = false }: { children: ReactNode; onClick: () => void; pil?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`${SEKTION_LANK} min-h-[44px] sm:min-h-[28px]`}>
      {children}
      {pil && <Icon name="allman.chevron" size={16} />}
    </button>
  )
}

/** Textlänk i innehållet (Visa avtalets händelser, Alla enheter) */
export function TextLank({ children, onClick, pil = true }: { children: ReactNode; onClick: () => void; pil?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 min-h-[44px] text-sm font-medium text-[#20c58f] hover:text-[#5eead4] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
    >
      {children}
      {pil && <Icon name="allman.chevron" size={16} />}
    </button>
  )
}

/**
 * En sektion i avsnittet: versal rubrik med (i), en rad under (Gäller hela
 * avtalet) och länkarna till höger. Markeras en stund vid hopp utifrån.
 */
export function AvtalsSektion({
  id,
  rubrik,
  under,
  lankar,
  sektionRef,
  markerad = false,
  children,
}: {
  id: AvtalsSektionId
  rubrik?: string
  under?: ReactNode
  lankar?: ReactNode
  sektionRef?: Ref<HTMLElement>
  markerad?: boolean
  children: ReactNode
}) {
  const text = rubrik ?? AVTAL_SEKTIONER.find((s) => s.id === id)?.rubrik ?? ''
  return (
    <section
      ref={sektionRef}
      aria-label={text}
      data-avtalssektion={id}
      className={`scroll-mt-24 min-w-0 rounded-xl transition-shadow ${markerad ? 'ring-2 ring-[#20c58f]/60 ring-offset-8 ring-offset-slate-950' : ''}`}
    >
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1 border-b-[1.5px] border-slate-700 pb-1.5 mb-3.5">
        <div className="min-w-0">
          <MedTips hjalp={SEKTION_HJALP[id]} etikett={text}>
            <h3 className="text-[11px] font-bold uppercase tracking-[.15em] text-slate-400">{text}</h3>
          </MedTips>
          {under && <p className="text-xs text-slate-500">{under}</p>}
        </div>
        {lankar && <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-0">{lankar}</div>}
      </div>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Avtalsväljaren

export interface ValjarAvtal {
  id: string
  namn: string
}

/** "Kunden har 2 avtal. Visar:" och avtalen som flikar. Bara när kunden har flera avtal. */
export function AvtalsValjare({ avtal, valtId, onValj }: { avtal: ValjarAvtal[]; valtId: string | null; onValj: (id: string) => void }) {
  if (avtal.length < 2) return null
  return (
    <div role="group" aria-label="Välj avtal" className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-2xl border border-slate-700 px-3 py-2">
      <span className="text-xs text-slate-500 px-1">
        Kunden har {avtal.length} avtal. {valtId ? 'Visar:' : 'Välj vilket du vill se:'}
      </span>
      {avtal.map((a) => {
        const vald = a.id === valtId
        return (
          <button
            key={a.id}
            type="button"
            aria-pressed={vald}
            onClick={() => onValj(a.id)}
            className={`min-h-[44px] sm:min-h-[36px] max-w-full px-3 rounded-lg text-sm text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
              vald ? 'bg-slate-800 text-slate-50 font-semibold' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
            }`}
          >
            <span className="block truncate">{a.namn}</span>
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Avtalets huvud

export interface SaknasRad {
  key: string
  text: string
  vital: boolean
  onClick?: () => void
}

/** Kortet överst: parterna, avtalets namn och läge, raden med datum och det som saknas */
export function AvtalsHuvud({
  parter,
  namn,
  lage,
  rad,
  saknas,
  extra,
}: {
  /** "Avtal mellan BeGone och ..." */
  parter: string
  namn: string
  lage: { ton: Ton; text: string }
  /** Ramavtal, signerat, löptid och option, redan ihopsatt */
  rad: string
  saknas: SaknasRad[]
  /** Länkar under kortet (Visa avtalet som dokument) */
  extra?: ReactNode
}) {
  return (
    <section aria-label="Avtalet" className="rounded-2xl border border-slate-700 px-5 py-4 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="text-[10.5px] uppercase tracking-[.1em] text-slate-500">{parter}</p>
          <h3 className="text-lg font-semibold text-slate-50 break-words">{namn}</h3>
        </div>
        <StatusPunkt ton={lage.ton}>{lage.text}</StatusPunkt>
      </div>
      {rad && <p className="text-sm text-slate-400 pt-0.5 break-words">{rad}</p>}
      {saknas.length > 0 && (
        <div className="mt-3 pt-3 border-t border-slate-800">
          <p className="text-[10.5px] uppercase tracking-[.1em] text-slate-500 pb-1">Det här saknas i avtalet</p>
          <ul className="flex flex-col">
            {saknas.map((s) => (
              <li key={s.key}>
                {s.onClick ? (
                  <button
                    type="button"
                    onClick={s.onClick}
                    className="min-h-[36px] text-left rounded hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                  >
                    <StatusPunkt ton={s.vital ? 'gul' : 'gra'}>{s.text}</StatusPunkt>
                  </button>
                ) : (
                  <StatusPunkt ton={s.vital ? 'gul' : 'gra'}>{s.text}</StatusPunkt>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {extra && <div className="mt-2 flex flex-wrap gap-x-4">{extra}</div>}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Grundfakta (läsvy)

export interface GrundfaktaVarden {
  namn: string | null
  avtalstyp: string | null
  ramavtal: string | null
  signerat: string | null
  saljare: { namn: string | null; arvs: boolean }
  kundansvarig: { namn: string | null; arvs: boolean }
  oneflowUrl: string | null
}

function FaktaPar({ etikett, children, not }: { etikett: string; children: ReactNode; not?: string }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-2 border-b border-slate-800/70 text-sm">
      <dt className="text-slate-500">{etikett}</dt>
      <dd className="min-w-0 text-slate-100 break-words">
        {children}
        {not && <span className="block text-xs text-slate-500">{not}</span>}
      </dd>
    </div>
  )
}

const saknasText = <StatusPunkt ton="gul">inte angett</StatusPunkt>

export function GrundfaktaLasvy({ v }: { v: GrundfaktaVarden }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10">
      <dl>
        {v.namn && <FaktaPar etikett="Avtalets namn">{v.namn}</FaktaPar>}
        <FaktaPar etikett="Avtalstyp">{v.avtalstyp ?? saknasText}</FaktaPar>
        <FaktaPar etikett="Ramavtal">{v.ramavtal ?? 'Inget'}</FaktaPar>
        <FaktaPar etikett="Signerat">{v.signerat ?? saknasText}</FaktaPar>
      </dl>
      <dl>
        <FaktaPar etikett="Säljare" not={v.saljare.arvs && v.saljare.namn ? 'ärvs från kundkortet' : undefined}>
          {v.saljare.namn ?? saknasText}
        </FaktaPar>
        <FaktaPar etikett="Kundansvarig" not={v.kundansvarig.arvs && v.kundansvarig.namn ? 'ärvs från kundkortet' : undefined}>
          {v.kundansvarig.namn ?? saknasText}
        </FaktaPar>
        <FaktaPar etikett="Avtalet i Oneflow">
          {v.oneflowUrl ? (
            <a href={v.oneflowUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#20c58f] hover:text-[#5eead4]">
              Öppna
              <Icon name="rapport.oppna" size={16} />
            </a>
          ) : (
            'Upplagt i portalen'
          )}
        </FaktaPar>
      </dl>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Omfattning (tabellen)

export interface OmfattningsRad {
  id: string
  namn: string
  /** Delen eller regionen */
  grupp: string | null
  fran: string | null
  lage: { ton: Ton; text: string }
  /** Avsluta täckning (bara rader med en egen omfattningsrad) */
  onAvsluta?: () => void
}

export function Omfattningstabell({
  rader,
  gruppRubrik,
  visa,
  avsluta,
}: {
  rader: OmfattningsRad[]
  /** Kolumnen mellan enhet och datum: Del, Region eller ingen */
  gruppRubrik: 'Del' | 'Region' | null
  /** Hur många rader som visas */
  visa: number
  /** Avsluta täckning visas på raderna */
  avsluta: boolean
}) {
  if (rader.length === 0) return null
  const kol = gruppRubrik
    ? 'sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_7rem_minmax(0,1fr)]'
    : 'sm:grid-cols-[minmax(0,2fr)_7rem_minmax(0,1fr)]'
  return (
    <div className={TABELL}>
      <div className={`hidden sm:grid ${kol} ${TABELL_HUVUD}`}>
        <span>Enhet</span>
        {gruppRubrik && <span>{gruppRubrik}</span>}
        <span>Gäller från</span>
        <span>Läge</span>
      </div>
      <ul>
        {rader.slice(0, visa).map((r) => (
          <li key={r.id} className={`grid grid-cols-[minmax(0,1fr)_auto] ${kol} gap-x-3 gap-y-0.5 items-center border-t border-slate-800/70 first:border-t-0 px-4 py-2.5 min-h-[44px] text-sm`}>
            <span className="text-slate-100 min-w-0 break-words">{r.namn}</span>
            {gruppRubrik && <span className="text-slate-300 min-w-0 truncate order-3 sm:order-none col-span-2 sm:col-span-1 text-xs sm:text-sm">{r.grupp ?? 'ingen'}</span>}
            <span className="text-slate-400 tabular-nums text-right sm:text-left">{r.fran ?? ''}</span>
            <span className="flex flex-wrap items-center gap-x-3 order-4 sm:order-none col-span-2 sm:col-span-1">
              <StatusPunkt ton={r.lage.ton}>{r.lage.text}</StatusPunkt>
              {avsluta && r.onAvsluta && (
                <button
                  type="button"
                  onClick={r.onAvsluta}
                  className="inline-flex items-center min-h-[44px] sm:min-h-[28px] text-sm text-slate-400 hover:text-red-300 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                >
                  Avsluta täckning
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Det här ingår (tabellen)

export function IngarTabell({ rader }: { rader: InnehallsRad[] }) {
  if (rader.length === 0) return <p className="text-sm text-slate-500">Inga tjänster ännu. Öppna redigeraren och lägg in vad kunden får.</p>
  const kol = 'sm:grid-cols-[minmax(0,1fr)_4rem_8rem_10rem]'
  return (
    <div className={TABELL}>
      <div className={`hidden sm:grid ${kol} ${TABELL_HUVUD}`}>
        <span>Tjänst</span>
        <span className="text-right">Antal</span>
        <span>Pris eller andel</span>
        <span>Faktureras</span>
      </div>
      <ul>
        {rader.map((r) => (
          <li key={r.id} className={`grid grid-cols-[minmax(0,1fr)_auto] ${kol} gap-x-3 gap-y-0.5 items-center border-t border-slate-800/70 first:border-t-0 px-4 py-2.5 min-h-[44px] text-sm`}>
            <span className="text-slate-100 min-w-0 break-words">
              {r.namn}
              {r.enhet && <span className="text-slate-500"> · {r.enhet}</span>}
            </span>
            <span className="text-slate-300 tabular-nums text-right">
              <span className="sm:hidden text-slate-500">Antal </span>
              {r.antal}
            </span>
            <span className="text-slate-300 tabular-nums">{r.prisEllerAndel}</span>
            <span className="text-right sm:text-left">
              <StatusPunkt ton={r.iPremien ? 'gron' : 'bla'}>{r.faktureras}</StatusPunkt>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Besök och takt (läsvy)

export function BesokLasvy({
  forval,
  egenTakt,
  utanSchema,
  schema,
}: {
  /** "4 besök per år", null = inte angett */
  forval: string | null
  /** Enheter med egen takt, null = visas inte (en enhet) */
  egenTakt: number | null
  /** Enheter utan schema, null = visas inte (en enhet) */
  utanSchema: number | null
  /** En enhet: schemats läge i stället för antalen */
  schema?: { ton: Ton; text: string } | null
}) {
  return (
    <div>
      <dl>
        <FaktaPar etikett="Förval för avtalet" not="gäller alla enheter utan egen takt">
          {forval ?? saknasText}
        </FaktaPar>
        {egenTakt !== null && (
          <FaktaPar etikett="Enheter med egen takt" not="ändras på enheten">
            {egenTakt}
          </FaktaPar>
        )}
        {utanSchema !== null && (
          <FaktaPar etikett="Enheter utan schema">
            {utanSchema > 0 ? <StatusPunkt ton="gul">{utanSchema}</StatusPunkt> : <StatusPunkt ton="gron">inga</StatusPunkt>}
          </FaktaPar>
        )}
        {schema && (
          <FaktaPar etikett="Schema">
            <StatusPunkt ton={schema.ton}>{schema.text}</StatusPunkt>
          </FaktaPar>
        )}
      </dl>
      <p className="text-xs text-slate-500 pt-2">En ändrad takt flyttar inga redan bokade besök.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fler avtal (listan)

export interface FlerAvtalRad {
  id: string
  namn: string
  period: string
  /** Förnya eller Skapa avtal av importresten */
  knapp?: { text: string; onClick: () => void }
  /** Avtalskortet med alla detaljer, visas när raden fälls ut */
  detaljer?: ReactNode
  /** Importrest: gul punkt och förklaring */
  importrest?: boolean
}

export function FlerAvtalLista({ rubrik, rader }: { rubrik: string; rader: FlerAvtalRad[] }) {
  if (rader.length === 0) return null
  return (
    <div className="pt-4">
      <p className="text-sm text-slate-200 pb-1">
        {rubrik} ({rader.length})
      </p>
      <ul className="border-t border-slate-800">
        {rader.map((r) => (
          <li key={r.id} className="border-b border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 min-h-[48px] py-1.5">
              <div className="min-w-0">
                {r.importrest ? (
                  <>
                    <StatusPunkt ton="gul">{r.namn}</StatusPunkt>
                    <p className="text-xs text-slate-500">Importrest från gamla systemet. Gör om till ett riktigt avtal, eller låt den ligga som historik.</p>
                  </>
                ) : (
                  <p className="text-sm text-slate-300 break-words">
                    {r.namn}
                    {r.period && <span className="text-slate-500"> · {r.period}</span>}
                  </p>
                )}
              </div>
              {r.knapp && (
                <button
                  type="button"
                  onClick={r.knapp.onClick}
                  className="inline-flex items-center min-h-[44px] text-sm font-medium text-[#20c58f] hover:text-[#5eead4] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                >
                  {r.knapp.text}
                </button>
              )}
            </div>
            {r.detaljer && (
              <details className="group pb-2">
                <summary className="list-none cursor-pointer inline-flex items-center gap-1 min-h-[36px] text-xs text-slate-400 hover:text-slate-200 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] [&::-webkit-details-marker]:hidden">
                  <Icon name="allman.chevron" size={16} className="transition-transform group-open:rotate-90" />
                  Visa avtalet
                </summary>
                <div className="pt-2">{r.detaljer}</div>
              </details>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
