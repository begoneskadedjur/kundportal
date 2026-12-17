// src/pages/shared/intranet/guider/guide-kundkortet-avtalet-kontor.tsx
// Guidemodul: Hitta rätt i kundkortet och avtalet (admin och koordinator, dator).
// Kundkortet efter Avtalskarta 2 (3.145.0 och 3.146.0): CustomerPeekPanel (Öppna som sida),
// CustomerRecordContent (brödsmulor, flikarna i RECORD_TABS, Visar bara ..., Inställningar
// med kunden vald: Kunden, Fakturaväg, Betalningsspärr, Enheter), kundkort2/ContractTree
// (Välj vad du tittar på, delar, enheter, Avrop, orange punkt), AgreementDocument (§ 1 till § 5,
// länken Gamla avtalskartan), ScopeOverview (enhetskortet med källa per fält), SettingsTab
// (Inställningar för enheten, Ett tomt fält ärvs i ordningen enhet, del, avtal, kund), AttGora och
// Anteckningar (3.148.0, egen flik sedan 2026-12-09: Ny anteckning, Viktigt, Uppföljning, Övrigt;
// i Översikt en kompakt ruta med de viktiga och länken Visa alla). Från 3.158.0 öppnar Besluta tillägg
// i § 3 och raden Tillägg att besluta under Att göra beslutsrutan i kundkortet (AddonDecisionModal),
// inte gamla avtalskartan.
// Kund, enheter, belopp och namn är påhittade.

import { useState, type ReactNode } from 'react'
import { Dator, Markor, OvningRam, type MarkorProps, type OvningSvar } from '../skarmkit'
import { Icon, type IconName } from '../../../../components/icons/Icon'
import type { GuideModul } from './registry'

type Sida = 'lista' | 'kort' | 'gamla'
type Urval = 'kund' | 'del1' | 'lager' | 'kontor' | 'del2' | 'pumphus' | 'avrop' | 'garage'
type Flik = 'Översikt' | 'Anteckningar' | 'Ärenden' | 'Utrustning' | 'Fakturering' | 'Intäkter' | 'Inställningar' | 'Åtkomst'
interface Lage { sida: Sida; urval: Urval; flik: Flik }

const FLIKAR: Flik[] = ['Översikt', 'Anteckningar', 'Ärenden', 'Utrustning', 'Fakturering', 'Intäkter', 'Inställningar', 'Åtkomst']
const KUND = 'Exempel AB · Serviceavtal'

const TRAD: { id: Urval; djup: number; ikon: IconName; namn: string; meta: string; punkt?: boolean }[] = [
  { id: 'kund', djup: 0, ikon: 'allman.foretag', namn: KUND, meta: '2 delar · 4 enheter', punkt: true },
  { id: 'del1', djup: 1, ikon: 'avtalskarta.oppen', namn: 'Pos. 1 Fastigheter', meta: '2 enheter · 40 000 kr', punkt: true },
  { id: 'lager', djup: 2, ikon: 'avtalskarta.enhet', namn: 'Exempel AB Lager', meta: '8 stationer' },
  { id: 'kontor', djup: 2, ikon: 'avtalskarta.enhet', namn: 'Exempel AB Kontor', meta: '6 stationer', punkt: true },
  { id: 'del2', djup: 1, ikon: 'avtalskarta.oppen', namn: 'Pos. 2 Tryckstegringar', meta: '1 enhet · 12 000 kr' },
  { id: 'pumphus', djup: 2, ikon: 'avtalskarta.enhet', namn: 'Exempel AB Pumphus', meta: '4 stationer' },
  { id: 'avrop', djup: 1, ikon: 'avtalskarta.oppen', namn: 'Avrop', meta: '1 enhet' },
  { id: 'garage', djup: 2, ikon: 'avtalskarta.enhet', namn: 'Exempel AB Garage', meta: '' },
]
const NAMN = Object.fromEntries(TRAD.map(t => [t.id, t.namn])) as Record<Urval, string>
const ENHETER = new Set<Urval>(['lager', 'kontor', 'pumphus', 'garage'])

const mk = (markera: string | undefined, id: string, nr: number): MarkorProps | undefined =>
  markera === id ? { pa: true, nr } : undefined

function Punkt({ farg, text }: { farg: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-300">
      <span className={`h-2 w-2 rounded-full ${farg}`} aria-hidden />{text}
    </span>
  )
}

function FRad({ e, v, n }: { e: string; v: string; n?: string }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-slate-800/70 py-1 text-[11.5px] last:border-b-0">
      <span className="text-slate-400">{e}</span>
      <span className="truncate text-slate-100">{v}</span>
      <span className="text-right text-slate-500">{n ?? ''}</span>
    </div>
  )
}

function Para({ nr, rubrik, children }: { nr?: number; rubrik: string; children: ReactNode }) {
  return (
    <section className="border-b border-slate-800 px-3 py-2 last:border-b-0">
      <p className="mb-1 text-[12px] font-semibold text-slate-100">{nr ? `§ ${nr} ` : ''}{rubrik}</p>
      {children}
    </section>
  )
}

function Avtalet({ tryck, markera, nr }: { tryck: (id: string) => void; markera?: string; nr: number }) {
  return (
    <div className="grid gap-2 xl:grid-cols-[minmax(0,1fr)_150px]">
      <article className="overflow-hidden rounded-xl border border-slate-700/60 bg-slate-900">
        <header className="flex items-start justify-between gap-2 border-b border-slate-800 px-3 py-2">
          <div className="flex items-center gap-2">
            <Icon name="kund.avtal" size={20} className="text-[#20c58f]" />
            <div>
              <p className="text-[12.5px] font-semibold text-slate-50">Serviceavtal</p>
              <p className="text-[11px] text-slate-400">mellan BeGone och Exempel AB</p>
            </div>
          </div>
          <Punkt farg="bg-[#20c58f]" text="Aktivt" />
        </header>
        <Para nr={1} rubrik="Omfattning och pris">
          <FRad e="Pos. 1 Fastigheter" v="2 enheter · 4/år" n="40 000 kr" />
          <FRad e="Pos. 2 Tryckstegringar" v="1 enhet · 4/år" n="12 000 kr" />
          <FRad e="Avrop" v="1 enhet · vid behov" n="per ärende" />
          <FRad e="Premie per år" v="" n="52 000 kr" />
        </Para>
        <Para nr={2} rubrik="Ingår i premien">
          <p className="text-[11.5px] text-slate-300">Kontroll av stationer, Inspektion.</p>
        </Para>
        <Para nr={3} rubrik="Tillägg utöver avtalet">
          <FRad e="2 tilläggsstationer" v="faktureras per år" n="7 200 kr/år" />
          <div className="flex items-center justify-between pt-1">
            <Punkt farg="bg-amber-500" text="2 tilläggsstationer att besluta" />
            <button type="button" onClick={() => tryck('besluta')} className="text-[11.5px] text-[#20c58f]">Besluta tillägg</button>
          </div>
        </Para>
        <Para nr={4} rubrik="Fakturering">
          <FRad e="Årspremie" v="årsvis" n="52 000 kr" />
        </Para>
        <Para nr={5} rubrik="Löptid">
          <FRad e="Avtalstid" v="2026-03-02 till tills vidare" />
        </Para>
        <footer className="flex items-center justify-between border-t border-slate-800 px-3 py-1.5 text-[11px] text-slate-500">
          <span>Signerat 2026-02-20</span>
          <Markor markor={mk(markera, 'gamla', nr)}>
            <button type="button" onClick={() => tryck('gamla')} className="underline-offset-2 hover:underline">Gamla avtalskartan</button>
          </Markor>
        </footer>
      </article>
      <div className="grid gap-2 self-start">
      <aside className="rounded-xl border border-slate-700/60 bg-slate-900 p-2.5">
        <p className="pb-1 text-[12px] font-semibold text-slate-100">Att göra</p>
        <button type="button" onClick={() => tryck('attgora')} className="flex items-start gap-2 text-left">
          <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-amber-500" aria-hidden />
          <span>
            <span className="block text-[11.5px] text-slate-100">Tillägg att besluta, Exempel AB Kontor</span>
            <span className="block text-[10.5px] text-slate-400">2 tilläggsstationer på Exempel AB Kontor väntar på beslut.</span>
          </span>
        </button>
        <button type="button" onClick={() => tryck('attgora')} className="mt-1.5 flex items-start gap-2 text-left">
          <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-amber-500" aria-hidden />
          <span>
            <span className="block text-[11.5px] text-slate-100">Uppföljning 2026-12-04, Exempel AB Pumphus</span>
            <span className="block text-[10.5px] text-slate-400">Ring fastighetsskötaren om nyckeln till pumphuset.</span>
          </span>
        </button>
      </aside>
      <aside className="rounded-xl border border-slate-700/60 bg-slate-900 p-2.5">
        <div className="flex items-center justify-between pb-1">
          <p className="text-[12px] font-semibold text-slate-100">Anteckningar</p>
          <button type="button" onClick={() => tryck('anteckningar')} className="text-[11px] text-[#20c58f]">Visa alla (3)</button>
        </div>
        <button type="button" onClick={() => tryck('anteckningar')} className="flex items-start gap-2 text-left">
          <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-amber-500" aria-hidden />
          <span>
            <span className="block text-[10.5px] text-slate-200">Tilläggen på Kontor fakturerades för hand 2026, därför är 2027 års tilläggsfaktura lägre.</span>
            <span className="block text-[10px] text-slate-500">Exempel AB Kontor, Anna Exempel, 2026-12-09</span>
          </span>
        </button>
      </aside>
      </div>
    </div>
  )
}

const ANTECKNINGAR: { sort: 'Viktigt' | 'Uppföljning' | 'Övrigt'; farg: string; rader: { var: string; urval: Urval[]; text: string; folj?: string; forfallen?: boolean; vem: string }[] }[] = [
  { sort: 'Viktigt', farg: 'bg-amber-500', rader: [{ var: 'Exempel AB Kontor', urval: ['kund', 'del1', 'kontor'], text: 'Tilläggen på Kontor fakturerades för hand 2026, därför är 2027 års tilläggsfaktura lägre.', vem: 'Anna Exempel, 2026-12-09' }] },
  { sort: 'Uppföljning', farg: 'bg-sky-500', rader: [
    { var: 'Exempel AB Pumphus', urval: ['kund', 'del2', 'pumphus'], text: 'Ring fastighetsskötaren om nyckeln till pumphuset.', folj: '2026-12-04', forfallen: true, vem: 'Bertil Exempel, 2026-11-27' },
  ] },
  { sort: 'Övrigt', farg: 'bg-slate-500', rader: [{ var: '', urval: ['kund'], text: 'Fakturan märks Ekonomi 4471 från januari.', vem: 'Anna Exempel, 2026-12-01' }] },
]

function AnteckningarFlik({ l, tryck }: { l: Lage; tryck: (id: string) => void }) {
  const enhet = ENHETER.has(l.urval)
  const grupper = ANTECKNINGAR.map(g => ({ ...g, rader: g.rader.filter(r => r.urval.includes(l.urval)) })).filter(g => g.rader.length > 0)
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-slate-500">{l.urval === 'kund' ? 'Visar allt för kunden.' : enhet ? `Visar bara ${NAMN[l.urval]}.` : `Visar ${NAMN[l.urval]}.`}</p>
        <button type="button" onClick={() => tryck('ny-anteckning')} className="inline-flex items-center gap-1 rounded-lg bg-[#20c58f] px-2.5 py-1 text-[11px] font-semibold text-[#04281c]">
          <Icon name="allman.plus" size={16} />Ny anteckning
        </button>
      </div>
      {grupper.length === 0 && <div className="rounded-xl border border-slate-700/60 bg-slate-900 p-3 text-[11.5px] text-slate-400">Inga öppna anteckningar.</div>}
      {grupper.map(g => (
        <section key={g.sort} className="rounded-xl border border-slate-700/60 bg-slate-900 px-3 py-2">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-100">
            <span className={`h-2 w-2 rounded-full ${g.farg}`} aria-hidden />{g.sort} <span className="font-normal text-slate-400">({g.rader.length})</span>
          </p>
          {g.rader.map(r => (
            <div key={r.text} className="border-b border-slate-800/70 py-1.5 last:border-b-0">
              <p className="flex flex-wrap items-center gap-x-2 text-[10.5px]">
                {r.var && l.urval === 'kund' && <span className="font-semibold text-slate-200">{r.var}</span>}
                {r.folj && <span className={r.forfallen ? 'font-semibold text-red-400' : 'text-slate-300'}>Följ upp {r.folj}{r.forfallen ? ', förfallen' : ''}</span>}
              </p>
              <p className="text-[11.5px] text-slate-100">{r.text}</p>
              <p className="text-[10px] text-slate-500">{r.vem}</p>
            </div>
          ))}
        </section>
      ))}
      <span className="text-[11px] text-[#20c58f]">Visa klara (2)</span>
    </div>
  )
}

function Innehall({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const enhet = ENHETER.has(l.urval)
  const namn = NAMN[l.urval]
  if (l.flik === 'Översikt') {
    if (l.urval === 'kund') return <Avtalet tryck={tryck} markera={markera} nr={nr} />
    if (l.urval === 'lager') {
      return (
        <div className="rounded-xl border border-slate-700/60 bg-slate-900">
          <Para rubrik="Exempel AB Lager">
            <FRad e="Del" v="Pos. 1 Fastigheter" />
            <FRad e="Takt" v="4/år" n="ärvd från Pos. 1 Fastigheter" />
            <FRad e="Nästa kontroll" v="2026-12-15" n="Anna Exempel" />
            <FRad e="Er referens" v="4471" n="ärvd från Pos. 1 Fastigheter" />
            <FRad e="Kontakt" v="Anna Exempel, 010 000 00 00" n="ärvd från kunden" />
            <FRad e="Stationer" v="8 stationer, varav 0 tillägg" />
            <div className="pt-1"><Punkt farg="bg-[#20c58f]" text="I schema" /></div>
          </Para>
        </div>
      )
    }
    return (
      <div className="rounded-xl border border-slate-700/60 bg-slate-900 p-3 text-[12px] text-slate-300">
        {enhet ? `Enhetskortet för ${namn}: del, takt, nästa kontroll, referens, kontakt och stationer.` : `${namn}: fakta och enheterna i listan.`}
      </div>
    )
  }
  if (l.flik === 'Anteckningar') return <AnteckningarFlik l={l} tryck={tryck} />
  if (l.flik === 'Inställningar') {
    if (l.urval === 'kund') {
      return (
        <div className="grid gap-2">
          {[
            ['Inställningar för Serviceavtal', 'Öppnar avtalets inställningar i panelen till höger.'],
            ['Kunden', 'Kundnummer 3512 · Org.nr 556000-0000 · Er referens Ekonomi'],
            ['Fakturaväg', 'E-post: faktura@exempel.se'],
            ['Betalningsspärr', 'Ingen spärr'],
            ['Enheter (4)', 'Lager, Kontor, Pumphus, Garage'],
          ].map(([t, x]) => (
            <div key={t} className="rounded-xl border border-slate-700/60 bg-slate-900 px-3 py-2">
              <p className="text-[12px] font-semibold text-slate-100">{t}</p>
              <p className="text-[11px] text-slate-400">{x}</p>
            </div>
          ))}
        </div>
      )
    }
    if (l.urval === 'lager') {
      return (
        <div className="rounded-xl border border-slate-700/60 bg-slate-900">
          <Para rubrik="Inställningar för Exempel AB Lager">
            <p className="pb-1 text-[11px] text-slate-400">Ett tomt fält ärvs i ordningen enhet, del, avtal, kund.</p>
            <FRad e="Del" v="Pos. 1 Fastigheter" n="eget värde" />
            <FRad e="Takt" v="Ärvs" n="ärvd från Pos. 1 Fastigheter" />
            <FRad e="Er referens" v="" n="ärvd från Pos. 1 Fastigheter" />
            <FRad e="Kontakt" v="" n="ärvd från kunden" />
            <FRad e="Prislista" v="Ärvs" n="ärvd från avtalet" />
          </Para>
          <Para rubrik="Avtalat antal stationer">
            <FRad e="Betongstation" v="Avtalat 6" n="På plats 6" />
            <FRad e="Mekanisk fälla" v="Avtalat 2" n="På plats 2" />
          </Para>
        </div>
      )
    }
    return <div className="rounded-xl border border-slate-700/60 bg-slate-900 p-3 text-[12px] text-slate-300">Inställningar för {namn}.</div>
  }
  return (
    <div className="grid gap-1.5">
      <p className="text-[11px] text-slate-500">{l.urval === 'kund' ? 'Visar allt för kunden.' : enhet ? `Visar bara ${namn}.` : `Visar ${namn}.`}</p>
      {l.flik === 'Ärenden' ? (
        (l.urval === 'kund' ? ['BE-0004520 · Exempel AB Kontor · Kontroll', 'BE-0004512 · Exempel AB Lager · Etablering'] : ['BE-0004512 · Exempel AB Lager · Etablering', 'BE-0004390 · Exempel AB Lager · Kontroll']).map(a => (
          <div key={a} className="rounded-lg border border-slate-700/60 bg-slate-900 px-3 py-1.5 text-[11.5px] text-slate-200">{a}</div>
        ))
      ) : (
        <div className="rounded-xl border border-slate-700/60 bg-slate-900 p-3 text-[12px] text-slate-300">{l.flik} för urvalet.</div>
      )}
    </div>
  )
}

function Skarm({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  if (l.sida === 'lista') {
    return (
      <Dator adress="koordinator › befintliga-kunder">
        <div className="relative min-h-[380px] p-3">
          <p className="mb-2 text-sm font-semibold text-white">Befintliga kunder</p>
          {['Exempel AB', 'Brf Exempelgården'].map((k, i) => (
            <div key={k} className={`mb-1 rounded-lg border px-3 py-2 text-[12px] ${i === 0 ? 'border-[#20c58f]/50 bg-slate-800/60 text-white' : 'border-slate-700 text-slate-300'}`}>{k}</div>
          ))}
          <div className="absolute inset-y-0 right-0 w-[230px] border-l border-slate-700 bg-slate-900 p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[12.5px] font-semibold text-white">Exempel AB</p>
              <Markor markor={mk(markera, 'sida', nr)}>
                <button type="button" onClick={() => tryck('sida')} className="text-[11.5px] text-[#20c58f]">Öppna som sida</button>
              </Markor>
            </div>
            <p className="text-[11px] text-slate-400">Kunden i korthet. Hela kundkortet med avtalet öppnas som egen sida.</p>
          </div>
        </div>
      </Dator>
    )
  }
  if (l.sida === 'gamla') {
    return (
      <Dator adress="koordinator › befintliga-kunder › Exempel AB">
        <div className="grid gap-3 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-slate-400">Gamla avtalskartan, kvar under övergången.</p>
            <button type="button" onClick={() => tryck('tillbaka')} className="rounded-xl border border-slate-700 px-3 py-1.5 text-[12px] text-slate-200">Tillbaka till översikten</button>
          </div>
          <div className="grid gap-1.5 rounded-xl border border-slate-600 bg-slate-100 p-3 text-slate-800 sm:w-2/3">
            <p className="text-[12px] font-bold">Serviceavtal</p>
            <p className="text-[10.5px]">§ 1 Omfattning: Exempel AB Lager, Kontor, Pumphus</p>
            <p className="text-[10.5px]">§ 5 Utrustning och § 6 Årspremie</p>
          </div>
        </div>
      </Dator>
    )
  }
  const crumbs: string[] = [KUND]
  if (l.urval === 'del1' || l.urval === 'lager' || l.urval === 'kontor') crumbs.push('Pos. 1 Fastigheter')
  if (l.urval === 'del2' || l.urval === 'pumphus') crumbs.push('Pos. 2 Tryckstegringar')
  if (l.urval === 'avrop' || l.urval === 'garage') crumbs.push('Avrop')
  if (ENHETER.has(l.urval)) crumbs.push(NAMN[l.urval])
  return (
    <Dator adress="koordinator › befintliga-kunder › Exempel AB">
      <div className="grid gap-3 p-3 sm:grid-cols-[190px_minmax(0,1fr)]">
        <nav aria-label="Avtalet" className="flex flex-col gap-0.5 self-start rounded-2xl border border-slate-700/60 bg-slate-900 p-1.5">
          <span className="px-2 pb-1 pt-1 text-[11px] text-slate-400">Välj vad du tittar på</span>
          {TRAD.map(t => {
            const aktuell = t.id === l.urval
            return (
              <Markor key={t.id} block markor={mk(markera, `trad:${t.id}`, nr)}>
                <button type="button" onClick={() => tryck(`trad:${t.id}`)} style={{ paddingLeft: 6 + t.djup * 12 }}
                  className={`flex w-full items-center gap-1.5 rounded-lg py-1 pr-1.5 text-left ${aktuell ? 'bg-slate-800 text-slate-50' : 'text-slate-300'}`}>
                  <span className={aktuell ? 'text-[#20c58f]' : 'text-slate-500'}><Icon name={t.ikon} size={16} /></span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate text-[11.5px] ${aktuell ? 'font-semibold' : ''}`}>{t.namn}</span>
                    {t.meta && <span className="truncate text-[10px] text-slate-500">{t.meta}</span>}
                  </span>
                  <span aria-hidden className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${t.punkt ? 'bg-amber-500' : 'bg-transparent'}`} />
                </button>
              </Markor>
            )
          })}
        </nav>
        <div className="min-w-0">
          <p className="mb-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-400">
            {crumbs.map((c, i) => (
              <span key={c} className="inline-flex items-center gap-1">
                {i > 0 && <span aria-hidden>›</span>}
                <span className={i === crumbs.length - 1 ? 'text-slate-100' : ''}>{c}</span>
              </span>
            ))}
          </p>
          <div role="tablist" aria-label="Flikar" className="mb-2 flex gap-3 overflow-x-auto border-b border-slate-800">
            {FLIKAR.map(f => (
              <Markor key={f} markor={mk(markera, `flik:${f}`, nr)}>
                <button type="button" role="tab" aria-selected={l.flik === f} onClick={() => tryck(`flik:${f}`)}
                  className={`whitespace-nowrap border-b-2 pb-1 text-[11.5px] ${l.flik === f ? 'border-[#20c58f] font-semibold text-slate-50' : 'border-transparent text-slate-400'}`}>
                  {f === 'Anteckningar' ? 'Anteckningar (3)' : f}
                </button>
              </Markor>
            ))}
          </div>
          <Innehall l={l} tryck={tryck} markera={markera} nr={nr} />
        </div>
      </div>
    </Dator>
  )
}

// ─── Visning ───

const KORT: Lage = { sida: 'kort', urval: 'kund', flik: 'Översikt' }
const VISNING: { l: Lage; markera: string }[] = [
  { l: { ...KORT, sida: 'lista' }, markera: 'sida' },
  { l: KORT, markera: 'trad:lager' },
  { l: { ...KORT, urval: 'lager' }, markera: 'flik:Ärenden' },
  { l: { ...KORT, urval: 'lager', flik: 'Ärenden' }, markera: 'flik:Inställningar' },
  { l: { ...KORT, urval: 'lager', flik: 'Inställningar' }, markera: 'trad:kund' },
  { l: { ...KORT, flik: 'Inställningar' }, markera: 'flik:Anteckningar' },
  { l: { ...KORT, flik: 'Anteckningar' }, markera: 'flik:Översikt' },
  { l: KORT, markera: 'gamla' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]!
  return <Skarm l={v.l} markera={v.markera} nr={steg + 1} tryck={id => { if (id === v.markera) onNasta() }} />
}

// ─── Övning ───

const UPPDRAG = 'Kunden Exempel AB är öppen. Ta reda på varifrån Exempel AB Lager får sin referens: öppna enhetens inställningar.'
const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: UPPDRAG }

function Ovning() {
  const [l, setL] = useState<Lage>(KORT)
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const [klar, setKlar] = useState(false)
  const miss = (text: string) => { setFel(f => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }

  const tryck = (id: string) => {
    if (klar) return
    if (id === 'gamla') return miss('Gamla avtalskartan behövs inte här. Enhetens inställningar står i kundkortet: välj enheten i trädet.')
    if (id === 'attgora' || id === 'besluta') return miss('Att göra visar det som ska göras, och Besluta tillägg öppnar beslutsrutan här i kundkortet. Uppdraget gäller referensen: välj Exempel AB Lager i trädet till vänster.')
    if (id === 'anteckningar' || id === 'ny-anteckning') return miss('Anteckningar är det kontoret skrivit om kunden. Referensen står i enhetens inställningar: välj Exempel AB Lager i trädet.')
    let n = l
    if (id.startsWith('trad:')) {
      const u = id.slice(5) as Urval
      if (u !== 'lager') {
        n = { ...l, urval: u }
        setL(n)
        return miss(ENHETER.has(u)
          ? `Det är ${NAMN[u]}. Uppdraget gäller Exempel AB Lager, under Pos. 1 Fastigheter.`
          : `Det är ${NAMN[u]}. Enheten Exempel AB Lager står under Pos. 1 Fastigheter i trädet.`)
      }
      n = { ...l, urval: 'lager' }
    } else if (id.startsWith('flik:')) {
      const f = id.slice(5) as Flik
      n = { ...l, flik: f }
      if (f !== 'Inställningar' && f !== 'Översikt') {
        setL(n)
        return miss(`${f} visar ${f === 'Ärenden' ? 'ärendena' : f === 'Anteckningar' ? 'kontorets anteckningar' : 'det som hör till fliken'} för urvalet. Referensen och dess källa står i Inställningar.`)
      }
    } else return
    setL(n)
    if (n.urval === 'lager' && n.flik === 'Inställningar') {
      setKlar(true)
      setSvar({
        typ: 'ok',
        titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart',
        text: `Enheten har ingen egen referens. Det står ärvd från Pos. 1 Fastigheter, så referensen ändras på delen om den gäller alla enheter i delen, annars skriver du ett eget värde här.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'} på vägen, det gör inget.` : ''}`,
      })
    } else if (n.urval === 'lager') {
      setSvar({ typ: 'tips', titel: 'Rätt enhet', text: 'Enhetskortet visar referensen. Öppna fliken Inställningar för att se fälten och varifrån de kommer.' })
    } else {
      setSvar({ typ: 'tips', titel: 'Inställningar', text: 'Fliken följer det som är valt i trädet. Välj Exempel AB Lager.' })
    }
  }

  const framsteg = klar ? 2 : l.urval === 'lager' || l.flik === 'Inställningar' ? 1 : 0
  return (
    <OvningRam bred framsteg={framsteg} totalt={2} svar={svar} onBorjaOm={() => { setL(KORT); setSvar(BORJA); setFel(0); setKlar(false) }}>
      <Skarm l={l} tryck={tryck} nr={0} />
    </OvningRam>
  )
}

export default { Visning, Ovning } satisfies GuideModul
