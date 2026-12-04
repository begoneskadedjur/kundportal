// src/pages/shared/intranet/interactive/nyvy/ArvKedja.tsx
// Prova själv: vilket värde gäller för enheten? Samma ordning som kundkortets
// Inställningar (useUnitEffective, kallText i kundkort2/styles.ts):
//   Er referens, kontakt och prislista: enhet, del, avtal, kund
//   Takt: enhet, del, avtal
// Första nivån som har ett värde vinner. Källan visas som portalen skriver den:
// "eget värde", "ärvd från Pos. 2 Lager", "ärvd från avtalet", "ärvd från kunden".

import { useState } from 'react'
import { Icon } from '../../../../../components/icons/Icon'

type Niva = 'enhet' | 'del' | 'avtal' | 'kund'
type Falt = 'referens' | 'takt'

const NIVAER: { id: Niva; namn: string }[] = [
  { id: 'enhet', namn: 'Enheten Exempel AB Lager' },
  { id: 'del', namn: 'Delen Pos. 2 Lager' },
  { id: 'avtal', namn: 'Avtalet' },
  { id: 'kund', namn: 'Kunden Exempel AB' },
]

const VARDEN: Record<Falt, Record<Niva, string | null>> = {
  referens: { enhet: 'LAGER-17', del: '4471', avtal: '1000', kund: 'Ekonomi' },
  takt: { enhet: '12/år', del: '4/år', avtal: '6/år', kund: null },
}

const KALLA: Record<Niva, string> = {
  enhet: 'eget värde',
  del: 'ärvd från Pos. 2 Lager',
  avtal: 'ärvd från avtalet',
  kund: 'ärvd från kunden',
}

export default function ArvKedja() {
  const [falt, setFalt] = useState<Falt>('referens')
  const [pa, setPa] = useState<Record<Niva, boolean>>({ enhet: false, del: true, avtal: true, kund: true })
  const nivaer = NIVAER.filter(n => VARDEN[falt][n.id] != null)
  const vinnare = nivaer.find(n => pa[n.id])
  const varde = vinnare ? VARDEN[falt][vinnare.id] : null

  return (
    <div className="my-5 grid gap-3 rounded-xl border border-slate-700 bg-slate-800/30 p-4">
      <div className="flex items-center gap-2">
        <Icon name="avtalskarta.del" size={20} className="text-[#20c58f]" />
        <p className="text-sm font-semibold text-white">Prova: vilket värde gäller för enheten?</p>
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Fält</legend>
        <div className="flex flex-wrap gap-1.5">
          {([['referens', 'Er referens'], ['takt', 'Takt']] as const).map(([id, text]) => (
            <button key={id} type="button" role="radio" aria-checked={falt === id} onClick={() => setFalt(id)}
              className={`min-h-[40px] rounded-lg border px-3 text-sm ${falt === id ? 'border-[#20c58f] bg-[#20c58f]/10 font-semibold text-white' : 'border-slate-700 bg-slate-900/40 text-slate-300'}`}>
              {text}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Vem har ett eget värde?</legend>
        {nivaer.map(n => (
          <label key={n.id} className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3 ${vinnare?.id === n.id ? 'border-[#20c58f] bg-[#20c58f]/10' : 'border-slate-700 bg-slate-900/40'}`}>
            <input type="checkbox" className="h-5 w-5 accent-[#20c58f]" checked={pa[n.id]} onChange={() => setPa(p => ({ ...p, [n.id]: !p[n.id] }))} />
            <span className="flex-1 text-sm text-slate-200">{n.namn}</span>
            <span className={`text-sm tabular-nums ${pa[n.id] ? 'text-slate-300' : 'text-slate-600 line-through'}`}>{VARDEN[falt][n.id]}</span>
          </label>
        ))}
      </fieldset>
      <div className="rounded-xl border border-[#20c58f]/30 bg-slate-900 p-3" role="status" aria-live="polite">
        <p className="text-xs text-slate-400">{falt === 'referens' ? 'Er referens' : 'Takt'} för Exempel AB Lager</p>
        <p className="text-[15px] font-semibold text-white">{varde ?? 'saknas'}</p>
        <p className="text-sm text-slate-400">{vinnare ? KALLA[vinnare.id] : 'Ingen nivå har ett värde.'}</p>
      </div>
      <p className="text-xs text-slate-500">
        {falt === 'referens'
          ? 'Er referens, kontakt och prislista ärvs i ordningen enhet, del, avtal, kund.'
          : 'Takten ärvs i ordningen enhet, del, avtal. Kunden har ingen takt.'}
      </p>
    </div>
  )
}
