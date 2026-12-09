// src/pages/shared/intranet/guider/guide-saga-upp-avtal-kontor.tsx
// Guidemodul: Säga upp ett avtal eller en enhet, för kontoret (admin och
// koordinator, dator). Efterbildning av uppsägningen med avetablering (3.150.0):
// nya avtalskartan (kundkortet), enheten vald i trädet, enhetens Inställningar
// med delen Uppsägning och knappen Säg upp enheten (EnhetUppsagning i
// SettingsTab.tsx), rutan Säg upp <enhet> (SagUppEnhetModal) med konsekvensen
// från servern (AvetableringKonsekvens): Sista giltiga dag, Avetablering,
// Schemat och Premien. Påhittad kund: Exempel AB med enheten Butik Exempelgatan.

import { useState } from 'react'
import { Dator, Markor, Notis, OvningRam, type OvningSvar } from '../skarmkit'
import type { GuideModul } from './registry'

type Vy = 'trad' | 'installningar' | 'dialog' | 'klart'
interface Lage { vy: Vy }
type Tryck = (id: string) => void
const mkFor = (markera: string | undefined, nr: number) => (id: string) => (markera === id ? { pa: true, nr } : undefined)

const ENHETER = [
  { id: 'butik', namn: 'Butik Exempelgatan', del: 'Butiker, 4 200 kr per enhet och år' },
  { id: 'lager', namn: 'Lager Exempelvägen', del: 'Lager, fast premie' },
]

function Skarm({ l, markera, nr, tryck }: { l: Lage; markera?: string; nr: number; tryck: Tryck }) {
  const mk = mkFor(markera, nr)
  return (
    <Dator adress="koordinator › befintliga-kunder › Exempel AB">
      <div className="relative grid min-h-[380px] grid-cols-[180px_minmax(0,1fr)]">
        <div className="border-r border-slate-800 p-2.5">
          <p className="mb-2 text-[10px] uppercase tracking-wide text-slate-500">Avtalet</p>
          <p className="mb-1 text-[12px] font-semibold">Skadedjursavtal</p>
          {ENHETER.map((e) => (
            <Markor key={e.id} markor={e.id === 'butik' ? mk('enhet') : undefined} block>
              <button type="button" onClick={() => tryck(e.id === 'butik' ? 'enhet' : 'lager')}
                className={`mb-1 w-full rounded-lg px-2 py-1.5 text-left text-[12px] ${l.vy !== 'trad' && e.id === 'butik' ? 'bg-slate-800 text-white' : 'text-slate-300'}`}>
                {e.namn}
              </button>
            </Markor>
          ))}
        </div>
        <div className="grid content-start gap-2 p-3">
          {l.vy === 'trad' && <p className="text-[12px] text-slate-400">Välj enheten i trädet till vänster.</p>}
          {l.vy !== 'trad' && (
            <>
              <p className="text-[13px] font-semibold">Inställningar för Butik Exempelgatan</p>
              <p className="text-[11px] text-slate-400">Del: Butiker, 4 200 kr per enhet och år</p>
              <div className="mt-2 rounded-xl border border-slate-700 p-2.5">
                <p className="text-[12px] font-semibold">Uppsägning</p>
                {l.vy === 'klart' ? (
                  <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-amber-300"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" />Uppsagd, ingår i avtalet till och med 2027-06-30</p>
                ) : (
                  <>
                    <p className="mt-1 text-[11px] text-slate-500">Sista dagen räknas fram ur avtalets bindnings- och uppsägningstid.</p>
                    <Markor markor={mk('sagupp')}>
                      <button type="button" onClick={() => tryck('sagupp')} className="mt-2 rounded-lg border border-slate-600 px-3 py-1.5 text-[12px] font-semibold">Säg upp enheten</button>
                    </Markor>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {l.vy === 'dialog' && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-slate-950/70 p-3">
            <div className="w-full max-w-[420px] rounded-xl border border-slate-700 bg-slate-900 p-3 text-[11.5px]">
              <p className="text-[13px] font-semibold">Säg upp Butik Exempelgatan</p>
              <p className="mt-2 text-[10px] uppercase tracking-wide text-slate-500">Sista giltiga dag</p>
              <p><span className="font-semibold">2027-06-30</span> <span className="text-slate-500">Uppsägningen hinner före sista uppsägningsdag 2027-04-30.</span></p>
              <p className="mt-2 text-[10px] uppercase tracking-wide text-slate-500">Avetablering</p>
              <p className="flex gap-1.5"><span className="mt-1 h-1.5 w-1.5 rounded-full bg-[#20c58f]" />2027-07-01 kl 08:00, Anna Exempel. 12 avtalsstationer hämtas efter en sista kontroll. Ingen avgift.</p>
              <p className="mt-2 text-[10px] uppercase tracking-wide text-slate-500">Schemat</p>
              <p className="flex gap-1.5"><span className="mt-1 h-1.5 w-1.5 rounded-full bg-amber-400" />2 bokade besök efter sista dagen tas bort.</p>
              <p className="mt-2 text-[10px] uppercase tracking-wide text-slate-500">Premien</p>
              <p className="flex gap-1.5"><span className="mt-1 h-1.5 w-1.5 rounded-full bg-amber-400" />16 800 kr blir 12 600 kr per år från 2027-07-01.</p>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => tryck('avbryt')} className="rounded-lg px-3 py-1.5 text-[12px] text-slate-300">Avbryt</button>
                <Markor markor={mk('bekrafta')}>
                  <button type="button" onClick={() => tryck('bekrafta')} className="rounded-lg bg-amber-600 px-3 py-1.5 text-[12px] font-semibold text-[#fff]">Säg upp enheten</button>
                </Markor>
              </div>
            </div>
          </div>
        )}
        {l.vy === 'klart' && <Notis text="Butik Exempelgatan uppsagd, ingår i avtalet till och med 2027-06-30. Avetablering bokad 2027-07-01." />}
      </div>
    </Dator>
  )
}

const VISNING: { l: Lage; markera: string }[] = [
  { l: { vy: 'trad' }, markera: 'enhet' },
  { l: { vy: 'installningar' }, markera: 'sagupp' },
  { l: { vy: 'dialog' }, markera: 'bekrafta' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]
  return <Skarm l={v.l} markera={v.markera} nr={steg + 1} tryck={(id) => { if (id === v.markera) onNasta() }} />
}

const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: 'Exempel AB har sagt upp butiken på Exempelgatan. Lagret ska vara kvar. Säg upp butiken.' }

function Ovning() {
  const [l, setL] = useState<Lage>({ vy: 'trad' })
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const miss = (text: string) => { setFel((f) => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }
  const tryck = (id: string) => {
    if (l.vy === 'klart') return
    if (id === 'lager') return miss('Lagret ska vara kvar. Välj butiken.')
    if (l.vy === 'trad') {
      if (id === 'enhet') { setL({ vy: 'installningar' }); setSvar({ typ: 'tips', titel: 'Butikens inställningar', text: 'Uppsägningen ligger längst ner.' }) }
      else miss('Välj butiken i trädet.')
      return
    }
    if (l.vy === 'installningar') {
      if (id === 'sagupp') { setL({ vy: 'dialog' }); setSvar({ typ: 'tips', titel: 'Konsekvensen', text: 'Läs sista dag, avetablering, schemat och premien. Bekräfta sedan.' }) }
      else miss('Tryck Säg upp enheten under Uppsägning.')
      return
    }
    if (id === 'avbryt') return miss('Avbryt stänger rutan utan att säga upp. Bekräfta i stället.')
    if (id === 'bekrafta') {
      setL({ vy: 'klart' })
      setSvar({ typ: 'ok', titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart', text: `Butiken är uppsagd till och med 2027-06-30. Två besök efter dagen är borttagna, avetableringen är bokad 2027-07-01 och premien sänks från 2027-07-01. Lagret löper vidare.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'}.` : ''}` })
    }
  }
  const framsteg = l.vy === 'trad' ? 0 : l.vy === 'installningar' ? 1 : l.vy === 'dialog' ? 2 : 3
  return (
    <OvningRam framsteg={framsteg} totalt={3} svar={svar} onBorjaOm={() => { setL({ vy: 'trad' }); setSvar(BORJA); setFel(0) }} bred>
      <Skarm l={l} nr={0} tryck={tryck} />
    </OvningRam>
  )
}

export default { Visning, Ovning } satisfies GuideModul
