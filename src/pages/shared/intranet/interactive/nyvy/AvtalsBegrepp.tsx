// src/pages/shared/intranet/interactive/nyvy/AvtalsBegrepp.tsx
// Prova själv: orden i kundkortets träd (Avtalskarta 2). Tryck på en rad i ett
// påhittat träd och läs vad ordet betyder. Samma ord, ikoner och ordning som
// ContractTree.tsx: kunden ihop med avtalet, delar, enheter under delen, Avrop
// sist. Tillägg är stationerna utöver premien (§ 3 och Tillägg och utfall).

import { useState } from 'react'
import { Icon, type IconName } from '../../../../../components/icons/Icon'

type Begrepp = 'avtal' | 'del' | 'enhet' | 'avrop' | 'tillagg'

const RADER: { id: Begrepp; djup: number; ikon: IconName; namn: string; meta: string; punkt?: boolean }[] = [
  { id: 'avtal', djup: 0, ikon: 'allman.foretag', namn: 'Exempel AB · Serviceavtal', meta: '2 delar · 4 enheter' },
  { id: 'del', djup: 1, ikon: 'avtalskarta.oppen', namn: 'Pos. 1 Fastigheter', meta: '2 enheter · 40 000 kr' },
  { id: 'enhet', djup: 2, ikon: 'avtalskarta.enhet', namn: 'Exempel AB Lager', meta: '8 stationer' },
  { id: 'tillagg', djup: 2, ikon: 'avtalskarta.enhet', namn: 'Exempel AB Kontor', meta: '6 stationer · tillägg att besluta', punkt: true },
  { id: 'del', djup: 1, ikon: 'avtalskarta.oppen', namn: 'Pos. 2 Tryckstegringar', meta: '1 enhet · 12 000 kr' },
  { id: 'avrop', djup: 1, ikon: 'avtalskarta.avrop', namn: 'Avrop', meta: '1 enhet' },
]

const TEXT: Record<Begrepp, { rubrik: string; text: string; exempel: string }> = {
  avtal: {
    rubrik: 'Avtal',
    text: 'Det kunden har skrivit under. Ett signerat avtal i Oneflow blir ett avtal här. Har kunden bara ett avtal står det ihop med kundens namn överst i trädet.',
    exempel: 'Översikten läser som avtalet: § 1 Omfattning och pris till § 5 Löptid.',
  },
  del: {
    rubrik: 'Del',
    text: 'En rubrik i avtalet med eget pris och egen takt. Premien är summan av delarna, och årsfakturan får en rad per del.',
    exempel: 'Pos. 2 Tryckstegringar: 1 enhet, 12 000 kr per år, kontroll 4 gånger per år.',
  },
  enhet: {
    rubrik: 'Enhet',
    text: 'Platsen där vi gör jobbet, med egen adress och egna stationer. Varje enhet ligger i en del eller på avrop. Det enheten saknar ärvs från delen, avtalet och kunden.',
    exempel: 'Exempel AB Lager ärver takten från Pos. 1 Fastigheter.',
  },
  avrop: {
    rubrik: 'Avrop',
    text: 'Enheter som beställer vid behov. Ingen fast premie och ingen fast takt. Varje ärende debiteras enligt prislistan.',
    exempel: 'Ett besök på avropet blir ett vanligt ärende med pris ur prislistan.',
  },
  tillagg: {
    rubrik: 'Tillägg',
    text: 'Stationer utöver det som ingår i premien. Teknikern sätter ut och markerar dem, kontoret beslutar pris och hur de faktureras. Orange punkt i trädet betyder att något ska göras.',
    exempel: 'Exempel AB Kontor: 2 tilläggsstationer väntar på beslut.',
  },
}

export default function AvtalsBegrepp() {
  const [vald, setVald] = useState(0)
  const rad = RADER[vald]!
  const t = TEXT[rad.id]
  return (
    <div className="my-5 grid gap-3 rounded-xl border border-slate-700 bg-slate-800/30 p-4">
      <div className="flex items-center gap-2">
        <Icon name="kund.avtal" size={20} className="text-[#20c58f]" />
        <p className="text-sm font-semibold text-white">Prova: tryck på en rad i trädet</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <nav aria-label="Påhittat träd" className="flex flex-col gap-0.5 rounded-2xl border border-slate-700/60 bg-slate-900 p-2">
          <span className="px-2.5 pb-1 pt-1 text-xs text-slate-400">Välj vad du tittar på</span>
          {RADER.map((r, i) => {
            const aktuell = i === vald
            return (
              <button
                key={r.namn}
                type="button"
                onClick={() => setVald(i)}
                aria-current={aktuell ? 'true' : undefined}
                style={{ paddingLeft: 10 + r.djup * 16 }}
                className={`flex min-h-[44px] items-center gap-2 rounded-xl py-1.5 pr-2.5 text-left ${aktuell ? 'bg-slate-800 text-slate-50' : 'text-slate-300 hover:bg-slate-800/50'}`}
              >
                <span className={aktuell ? 'text-[#20c58f]' : 'text-slate-500'}>
                  <Icon name={r.ikon} size={16} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`truncate text-sm ${aktuell ? 'font-semibold' : ''}`}>{r.namn}</span>
                  <span className="truncate text-xs text-slate-500">{r.meta}</span>
                </span>
                <span aria-hidden className={`h-2 w-2 flex-shrink-0 rounded-full ${r.punkt ? 'bg-amber-500' : 'bg-transparent'}`} />
              </button>
            )
          })}
        </nav>
        <div className="rounded-xl border border-[#20c58f]/30 bg-slate-900 p-3" role="status" aria-live="polite">
          <p className="text-[15px] font-semibold text-white">{t.rubrik}</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-300">{t.text}</p>
          <p className="mt-2 text-sm text-slate-400">{t.exempel}</p>
        </div>
      </div>
      <p className="text-xs text-slate-500">Kunden, delarna och enheterna är påhittade.</p>
    </div>
  )
}
