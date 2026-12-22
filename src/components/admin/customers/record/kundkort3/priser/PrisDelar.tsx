// src/components/admin/customers/record/kundkort3/priser/PrisDelar.tsx
// Delarna i avsnittet Priser och prislista (kundkort 3, etapp 9, skissens
// d_multi_priser, k_region_priser och k_liten_priser). Bara visning: datan
// och skrivningarna kommer från avsnittet (Priser.tsx) och avtalets grupper.

import type { ReactNode, Ref } from 'react'
import { Icon } from '../../../../../icons/Icon'
import { formatKr } from '../../../../../../hooks/useCustomerRecord'
import type { AvropService } from '../../ContractPriceListSection'
import { SEKUNDAR_KOMPAKT, TABELL, TABELL_HUVUD } from '../../kundkort2/styles'
import { MedTips, Siffra, Siffror, StatusPunkt } from '../../kundkort2/ui'
import type { PrislistaSteg, Tjanstegrupp, TrappRad } from './priser'

// ---------------------------------------------------------------------------
// Sektionen

/**
 * En sektion i avsnittet: versal rubrik med (i), en rad under (Gäller hela
 * avtalet) och länkarna till höger. Markeras en stund vid hopp utifrån.
 */
export function PrisSektion({
  id,
  rubrik,
  hjalp,
  under,
  lankar,
  sektionRef,
  markerad = false,
  children,
}: {
  id: string
  rubrik: string
  hjalp?: string
  under?: ReactNode
  lankar?: ReactNode
  sektionRef?: Ref<HTMLElement>
  markerad?: boolean
  children: ReactNode
}) {
  return (
    <section
      ref={sektionRef}
      aria-label={rubrik}
      data-prissektion={id}
      className={`scroll-mt-24 min-w-0 rounded-xl transition-shadow ${markerad ? 'ring-2 ring-[#20c58f]/60 ring-offset-8 ring-offset-slate-950' : ''}`}
    >
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1 border-b-[1.5px] border-slate-700 pb-1.5 mb-3.5">
        <div className="min-w-0">
          <MedTips hjalp={hjalp} etikett={rubrik}>
            <h3 className="text-[11px] font-bold uppercase tracking-[.15em] text-slate-400">{rubrik}</h3>
          </MedTips>
          {under && <p className="text-xs text-slate-500">{under}</p>}
        </div>
        {lankar && <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-0">{lankar}</div>}
      </div>
      {children}
    </section>
  )
}

/** Underrubrik i en sektion (Premietrappa, Premien per del) */
export function Underrubrik({ children, hjalp }: { children: string; hjalp?: string }) {
  return (
    <div className="pt-5 pb-1.5">
      <MedTips hjalp={hjalp} etikett={children}>
        <h4 className="text-[10.5px] font-semibold uppercase tracking-[.12em] text-slate-500">{children}</h4>
      </MedTips>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tre sorters pris

export function TreSorterPris({ utanPremie, onDolj }: { utanPremie: boolean; onDolj: () => void }) {
  const delar = [
    {
      rubrik: '1. Premien',
      text: `Ett fast belopp per år för det som ingår i avtalet. Faktureras i förskott enligt avtalets rytm.${utanPremie ? ' Det här avtalet har ingen premie.' : ''}`,
    },
    { rubrik: '2. Prislistan', text: 'Priser för det som beställs utöver avtalet, per ärende. En tjänst är antingen per styck eller per timme.' },
    { rubrik: '3. Tillägg', text: 'Stationer utöver avtalet, per station och år. Priset hämtas från prislistan när kontoret beslutar tillägget.' },
  ]
  return (
    <section aria-label="Tre sorters pris" className="rounded-2xl border border-slate-700 bg-slate-900/40 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-sm font-semibold text-slate-100">Tre sorters pris</h3>
        <button
          type="button"
          onClick={onDolj}
          className="min-h-[44px] sm:min-h-[28px] text-xs font-medium text-[#20c58f] hover:text-[#5eead4] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          Dölj förklaringen
        </button>
      </div>
      <div className="grid gap-4 pt-2 sm:grid-cols-3">
        {delar.map((d) => (
          <div key={d.rubrik} className="min-w-0">
            <p className="text-sm font-semibold text-slate-200">{d.rubrik}</p>
            <p className="text-sm text-slate-400">{d.text}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Premien

export function PremieSiffror({
  arspremie,
  perFaktura,
  frekvens,
  gallerSedan,
  gallerSedanNot,
}: {
  arspremie: number | null
  perFaktura: number | null
  frekvens: string | null
  gallerSedan: string | null
  gallerSedanNot: string | null
}) {
  return (
    <Siffror min={150}>
      <Siffra varde={arspremie != null ? formatKr(arspremie) : 'ej satt'} ton={arspremie != null ? 'neutral' : 'gul'} etikett="Årspremie i dag" not="exklusive moms" />
      <Siffra varde={perFaktura != null ? formatKr(perFaktura) : 'saknas'} ton={perFaktura != null ? 'neutral' : 'tom'} etikett="Per faktura" not={frekvens ?? 'rytm saknas'} />
      <Siffra varde={gallerSedan ?? 'saknas'} ton={gallerSedan ? 'neutral' : 'tom'} etikett="Gäller sedan" not={gallerSedanNot} />
    </Siffror>
  )
}

const TRAPP_KOLUMNER = 'grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:grid-cols-[9rem_minmax(0,1fr)_8rem_6.5rem]'

/** Premietrappan som tabell: gäller från, vad och pris per år, den som gäller nu markerad */
export function Premietrappa({ rader }: { rader: TrappRad[] }) {
  if (rader.length === 0) {
    return <p className="text-sm text-slate-500 py-1">Ingen startpunkt ännu. Sätts automatiskt när årspremien sparas.</p>
  }
  return (
    <div className={TABELL} role="table" aria-label="Premietrappa">
      <div role="row" className={`hidden sm:grid ${TRAPP_KOLUMNER} ${TABELL_HUVUD}`}>
        <span role="columnheader">Gäller från</span>
        <span role="columnheader">Vad</span>
        <span role="columnheader" className="text-right">
          Pris per år
        </span>
        <span role="columnheader" className="sr-only">
          Läge
        </span>
      </div>
      {rader.map((r) => (
        <div
          key={r.id}
          role="row"
          title={r.not ?? undefined}
          className={`grid ${TRAPP_KOLUMNER} gap-3 border-t border-slate-800/70 first:border-t-0 px-4 py-2.5 min-h-[44px] items-center text-sm`}
        >
          <span role="cell" className={`tabular-nums ${r.kommande ? 'text-slate-500' : 'text-slate-200'}`}>
            {r.datum}
          </span>
          <span role="cell" className={`min-w-0 ${r.kommande ? 'text-slate-500' : 'text-slate-200'}`}>
            {r.vad}
            {r.not && r.pris == null && <span className="block text-xs text-slate-500">{r.not}</span>}
          </span>
          <span role="cell" className={`text-right tabular-nums ${r.kommande ? 'text-slate-500' : 'text-slate-100'}`}>
            {r.pris != null ? formatKr(r.pris) : ''}
          </span>
          <span role="cell" className="col-span-3 sm:col-span-1 sm:text-left">
            {r.gallerNu && <StatusPunkt ton="gron">gäller nu</StatusPunkt>}
            {r.kommande && <span className="text-xs text-slate-500">kommande</span>}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Knapparna under trappan. Bara administratörer kan ändra premien. */
export function PremieKnappar({
  isAdmin,
  harTrappa,
  aktiv,
  onSteg,
  onIndex,
  onKorrigera,
}: {
  isAdmin: boolean
  harTrappa: boolean
  aktiv: 'steg' | 'index' | 'korrigera' | null
  onSteg: () => void
  onIndex: () => void
  onKorrigera: () => void
}) {
  const knapp = (namn: 'steg' | 'index' | 'korrigera', text: string, onClick: () => void, ikon?: ReactNode) => (
    <button
      type="button"
      onClick={onClick}
      disabled={!isAdmin}
      aria-pressed={aktiv === namn}
      className={`${SEKUNDAR_KOMPAKT} ${aktiv === namn ? '!border-[#20c58f]/60' : ''}`}
    >
      {ikon}
      {text}
    </button>
  )
  return (
    <div className="flex flex-col gap-1.5 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {knapp('steg', 'Lägg till steg', onSteg, <Icon name="allman.plus" size={16} />)}
        {knapp('index', 'Indexjustering', onIndex)}
        {harTrappa && knapp('korrigera', 'Korrigera pris', onKorrigera)}
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          <Icon name="allman.las" size={16} />
          Bara administratörer
        </span>
      </div>
      <p className="text-xs text-slate-500">
        Innan något sparas visas vilka fakturautkast som räknas om. Fakturor som gått till Fortnox och utkast som ändrats för hand rörs inte.
      </p>
    </div>
  )
}

export interface DelRad {
  id: string
  namn: string
  prismodell: string
  /** "1 446 kr per enhet" vid pris per enhet */
  not: string | null
  enheter: number
  perAr: number
  vald: boolean
}

const DEL_KOLUMNER = 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_5rem_7rem]'

/** Premien per del: del, prismodell, antal enheter och pris per år, summan sist */
export function PremiePerDel({ rader, summa, onValj }: { rader: DelRad[]; summa: number | null; onValj?: (id: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className={TABELL} role="table" aria-label="Premien per del">
        <div role="row" className={`hidden sm:grid ${DEL_KOLUMNER} ${TABELL_HUVUD}`}>
          <span role="columnheader">Del</span>
          <span role="columnheader">Prismodell</span>
          <span role="columnheader" className="text-right">
            Enheter
          </span>
          <span role="columnheader" className="text-right">
            Per år
          </span>
        </div>
        {rader.map((r) => (
          <div
            key={r.id}
            role="row"
            className={`grid ${DEL_KOLUMNER} gap-x-3 gap-y-0.5 border-t border-slate-800/70 first:border-t-0 px-4 py-2.5 min-h-[44px] items-center text-sm ${
              r.vald ? 'bg-slate-800/40' : ''
            }`}
          >
            <span role="cell" className="min-w-0 text-slate-100">
              {onValj ? (
                <button
                  type="button"
                  onClick={() => onValj(r.id)}
                  className="text-left hover:text-[#20c58f] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                >
                  {r.namn}
                </button>
              ) : (
                r.namn
              )}
            </span>
            <span role="cell" className="order-3 sm:order-none col-span-2 sm:col-span-1 min-w-0 text-slate-300">
              {r.prismodell}
              {r.not && <span className="block text-xs text-slate-500">{r.not}</span>}
            </span>
            <span role="cell" className="hidden sm:block text-right tabular-nums text-slate-300">
              {r.enheter}
            </span>
            <span role="cell" className="text-right tabular-nums text-slate-100">
              {formatKr(r.perAr)}
            </span>
          </div>
        ))}
        <div role="row" className={`grid ${DEL_KOLUMNER} gap-3 border-t border-slate-700 px-4 py-2.5 min-h-[44px] items-center text-sm font-semibold`}>
          <span role="cell" className="text-slate-100 sm:col-span-3">
            Avtalets premie
          </span>
          <span role="cell" className="text-right tabular-nums text-slate-50">
            {summa != null ? formatKr(summa) : ''}
          </span>
        </div>
      </div>
      <p className="text-xs text-slate-500">Premien är summan av delarna. Med pris per enhet ändras premien när en enhet läggs till eller sägs upp.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Prislistan

/** Arvsstegen: listorna från vänster, den som gäller markerad */
export function Prislistesteg({ fraga, steg }: { fraga: string; steg: PrislistaSteg[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm text-slate-200">{fraga}</p>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-2" aria-label="Prislistor i den ordning de gäller">
        {steg.map((s, i) => (
          <li key={s.niva} className="flex items-center gap-1.5">
            <span
              aria-current={s.galler ? 'true' : undefined}
              className={`flex flex-col rounded-lg border px-2.5 py-1 text-xs leading-tight ${
                s.galler ? 'border-[#20c58f]/60 bg-[#20c58f]/5' : 'border-slate-700'
              }`}
            >
              <span className={s.galler ? 'text-[#20c58f]' : 'text-slate-500'}>{s.etikett}</span>
              <span className={s.galler ? 'font-semibold text-slate-50' : 'text-slate-400'}>
                {s.anvandsInte ? `${s.text}, används inte` : s.text}
              </span>
            </span>
            {i < steg.length - 1 && <Icon name="allman.chevron" size={16} className="text-slate-600" />}
          </li>
        ))}
      </ol>
      <p className="text-xs text-slate-500">
        Den första listan från vänster som finns gäller. Tjänster som saknas i listan prissätts i ärendet via prisguiden och offereras till kunden.
      </p>
    </div>
  )
}

const PRIS_KOLUMNER = 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_9rem]'

function Debiteras({ timme }: { timme: boolean }) {
  return <StatusPunkt ton={timme ? 'bla' : 'gra'}>{timme ? 'Per timme' : 'Per styck'}</StatusPunkt>
}

/** Prislistans tjänster med pris, grupperade: tjänst, debiteras (styck eller timme) och pris */
export function PrislistaTabell({ grupper }: { grupper: Tjanstegrupp[] }) {
  return (
    <div className={TABELL} role="table" aria-label="Prislistan">
      <div role="row" className={`hidden sm:grid ${PRIS_KOLUMNER} ${TABELL_HUVUD}`}>
        <span role="columnheader">Tjänst</span>
        <span role="columnheader">Debiteras</span>
        <span role="columnheader" className="text-right">
          Pris
        </span>
      </div>
      {grupper.map((g) => (
        <div key={g.grupp} role="rowgroup">
          <div role="row" className="border-t border-slate-800/70 first:border-t-0 bg-slate-900/50 px-4 py-1.5 text-[10.5px] uppercase tracking-[.1em] text-slate-500">
            <span role="rowheader">{g.grupp}</span>
          </div>
          {g.tjanster.map((t) => {
            const timme = t.unit === 'timme'
            const pris = t.price ?? 0
            return (
              <div key={t.serviceId} role="row" className={`grid ${PRIS_KOLUMNER} gap-x-3 gap-y-0.5 border-t border-slate-800/70 px-4 py-2.5 min-h-[44px] items-center text-sm`}>
                <span role="cell" className="min-w-0 text-slate-100">
                  {t.name}
                </span>
                <span role="cell" className="order-3 sm:order-none col-span-2 sm:col-span-1">
                  <Debiteras timme={timme} />
                </span>
                <span role="cell" className="text-right tabular-nums text-slate-100 whitespace-nowrap">
                  {pris <= 0 ? <span className="text-slate-500">ingår, 0 kr</span> : `${formatKr(pris)}${timme ? ' per timme' : ''}`}
                </span>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** Förklaringen under tabellen: per styck och per timme med exempel ur listan */
export function DebiteringsForklaring({ styck, timme }: { styck: AvropService | null; timme: AvropService | null }) {
  const timmePris = timme?.price ?? null
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-700 px-4 py-3">
          <Debiteras timme={false} />
          <p className="pt-1 text-sm text-slate-400">
            Ett fast pris per utförd tjänst. Teknikern väljer tjänsten i ärendet och kan inte ändra priset.
            {styck?.price ? ` Exempel: ${styck.name}, 1 st, ${formatKr(styck.price)}.` : ''}
          </p>
        </div>
        <div className="rounded-xl border border-slate-700 px-4 py-3">
          <Debiteras timme />
          <p className="pt-1 text-sm text-slate-400">
            Teknikern anger antal timmar i ärendet och fakturan visar timmarna.
            {timme && timmePris ? ` Exempel: ${timme.name}, 2 timmar × ${formatKr(timmePris)} = ${formatKr(timmePris * 2)}.` : ''}
          </p>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Om en tjänst är per styck eller per timme bestäms i prislistan, inte i kundkortet. Ett byte av prislista gäller nya ärenden direkt och syns i avtalets historik.
      </p>
    </div>
  )
}

/** Övriga tjänster utan pris i listan: offereras per ärende. Hopfälld, listan är lång. */
export function OvrigaTjanster({ grupper, antal, oppen, onVaxla }: { grupper: Tjanstegrupp[]; antal: number; oppen: boolean; onVaxla: () => void }) {
  if (antal === 0) return null
  return (
    <div>
      <button
        type="button"
        onClick={onVaxla}
        aria-expanded={oppen}
        className="inline-flex items-center gap-1 min-h-[44px] text-sm font-medium text-[#20c58f] hover:text-[#5eead4] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
      >
        Övriga {antal} tjänster, separat offert
        <Icon name="allman.chevron" size={16} className={`transition-transform ${oppen ? 'rotate-90' : ''}`} />
      </button>
      {oppen && (
        <div className="flex flex-col gap-2 pb-1">
          <p className="text-xs text-slate-500">Prissätts via prisguiden i ärendet och offereras till kunden innan arbetet utförs.</p>
          {grupper.map((g) => (
            <div key={g.grupp}>
              <div className="text-xs text-slate-500">{g.grupp}</div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {g.tjanster.map((t) => (
                  <span key={t.serviceId} className="text-sm text-slate-400">
                    {t.name}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
