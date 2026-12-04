// src/pages/shared/intranet/guider/guide-manadens-kontroller.tsx
// Guidemodul: Följ upp månadens kontroller (admin och koordinator, dator).
// Sidan Månadens kontroller (src/pages/coordinator/ManadensKontrollerPage.tsx): menyposten
// direkt under Rondering & Schema, företagsraden, teknikerraden med läget, utfällningen med
// Försenade och knappen Öppna som öppnar ärendet. Namn och tal är påhittade.

import { useState } from 'react'
import { Dator, Markor, OvningRam, type MarkorProps, type OvningSvar } from '../skarmkit'
import { Icon } from '../../../../components/icons/Icon'
import type { GuideModul } from './registry'

const MENY = ['Översikt', 'Ärenden', 'Rondering & Schema', 'Månadens kontroller', 'Schemaoptimerare', 'Tickets']

type Vy = 'schema' | 'sida' | 'utfalld' | 'arende' | 'klart'

const FORSENADE = [
  { kund: 'Brf Exempelgården', dag: '2026-11-12', dagar: 21 },
  { kund: 'Exempel AB', dag: '2026-11-26', dagar: 7 },
]

function Punkt({ farg, text }: { farg: string; text: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${farg}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />{text}
    </span>
  )
}

function Skarm({ vy, tryck, markera, nr }: { vy: Vy; tryck: (id: string) => void; markera?: string; nr: number }) {
  const m = (id: string): MarkorProps | undefined => (markera === id ? { pa: true, nr } : undefined)
  const pa = vy !== 'schema'
  return (
    <Dator adress={pa ? 'koordinator › manadens-kontroller' : 'koordinator › rondering-schema'}>
      <div className="flex min-h-[380px]">
        <nav className="hidden w-40 flex-none border-r border-slate-700 bg-slate-950/40 p-2 sm:block">
          <p className="mb-2 px-2 text-[11px] font-bold text-[#20c58f]">BeGone</p>
          {MENY.map(t => {
            const aktiv = pa ? t === 'Månadens kontroller' : t === 'Rondering & Schema'
            return (
              <Markor key={t} block markor={m(`meny:${t}`)}>
                <button type="button" onClick={() => tryck(`meny:${t}`)}
                  className={`block w-full truncate rounded-md px-2 py-1 text-left text-[11.5px] ${aktiv ? 'bg-[#20c58f]/15 font-semibold text-[#20c58f]' : 'text-slate-400'}`}>
                  {t}
                </button>
              </Markor>
            )
          })}
        </nav>
        <div className="min-w-0 flex-1 p-3">
          {!pa ? (
            <>
              <p className="mb-2 text-sm font-semibold text-white">Rondering & Schema</p>
              <p className="text-[12px] text-slate-400">Kundernas återkommande scheman.</p>
            </>
          ) : (
            <div className="space-y-3">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <Icon name="utrustning.kontroller" size={16} className="text-[#20c58f]" />Månadens kontroller
              </p>
              <div className="rounded-lg border border-slate-700 p-2.5 text-[12px]">
                <p className="font-semibold text-white">december 2026</p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  <Punkt farg="text-[#20c58f]" text="12 utförda" />
                  <Punkt farg="text-slate-400" text="30 kvar" />
                  <Punkt farg="text-orange-400" text="3 försenade" />
                </p>
              </div>
              <div className="rounded-lg border border-slate-700 text-[12px]">
                <div className="flex items-center justify-between gap-2 p-2.5">
                  <Markor markor={m('tekniker')}>
                    <button type="button" onClick={() => tryck('tekniker')} className="text-left font-semibold text-white hover:underline">
                      Anna Exempel
                    </button>
                  </Markor>
                  <Markor markor={m('lage')}>
                    <button type="button" onClick={() => tryck('lage')}>
                      <Punkt farg="text-orange-400" text="Ligger efter" />
                    </button>
                  </Markor>
                </div>
                <p className="px-2.5 pb-2 text-[11px] text-slate-400">8 planerade i december, 64 stationer</p>
                {(vy === 'utfalld' || vy === 'arende' || vy === 'klart') && (
                  <div className="border-t border-slate-700 bg-slate-950/30 p-2.5">
                    <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-white">
                      <Icon name="arendelista.passerad" size={16} className="text-orange-400" />Försenade <span className="text-orange-400">2</span>
                    </p>
                    <ul className="divide-y divide-slate-700 rounded-lg border border-slate-700">
                      {FORSENADE.map((f, i) => (
                        <li key={f.kund} className="flex items-center gap-2 p-2">
                          <span className="w-1 self-stretch rounded-full bg-orange-500" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold text-white">{f.kund}</span>
                            <span className="block text-[11px] text-orange-400">{f.dagar} dagar sedan, bokad {f.dag}</span>
                          </span>
                          <Markor markor={m(`oppna:${i}`)}>
                            <button type="button" onClick={() => tryck(`oppna:${i}`)}
                              className="rounded-lg bg-[#20c58f] px-2.5 py-1 text-[11.5px] font-semibold text-[#04281c]">
                              Öppna
                            </button>
                          </Markor>
                          <button type="button" onClick={() => tryck(`schema:${i}`)} aria-label="Öppna kundens schema" className="rounded-lg p-1 text-slate-400">
                            <Icon name="kund.schema" size={16} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              {vy === 'arende' && (
                <div className="rounded-lg border border-slate-600 bg-slate-800/60 p-2.5 text-[12px]">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-white">Ärendet: Brf Exempelgården</p>
                    <Markor markor={m('stang')}>
                      <button type="button" onClick={() => tryck('stang')} aria-label="Stäng ärendet" className="rounded p-1 text-slate-300">
                        <Icon name="allman.stang" size={16} />
                      </button>
                    </Markor>
                  </div>
                  <p className="mt-1 text-slate-300">Tekniker: Anna Exempel. Tid: 2026-12-08 08:00. Här ändrar du tid och tekniker.</p>
                </div>
              )}
              {vy === 'klart' && <p className="text-[12px] text-[#20c58f]">Kontrollen ligger nu under Kvar i december.</p>}
            </div>
          )}
        </div>
      </div>
    </Dator>
  )
}

// ─── Visning ───

const VISNING: Array<{ vy: Vy; markera: string }> = [
  { vy: 'schema', markera: 'meny:Månadens kontroller' },
  { vy: 'sida', markera: 'lage' },
  { vy: 'sida', markera: 'tekniker' },
  { vy: 'utfalld', markera: 'oppna:0' },
  { vy: 'arende', markera: 'stang' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]!
  return <Skarm vy={v.vy} markera={v.markera} nr={steg + 1} tryck={id => { if (id === v.markera) onNasta() }} />
}

// ─── Övning ───

const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: 'Anna Exempel ligger efter. Öppna hennes äldsta försenade kontroll så att du kan boka om den.' }

function Ovning() {
  const [vy, setVy] = useState<Vy>('schema')
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const miss = (text: string) => { setFel(f => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }

  const tryck = (id: string) => {
    if (vy === 'klart') return
    if (vy === 'schema') {
      if (id === 'meny:Månadens kontroller') {
        setVy('sida')
        setSvar({ typ: 'tips', titel: 'Rätt sida', text: 'Anna Exempel ligger efter. Tryck på hennes namn för att se kunderna.' })
      } else miss('Uppföljningen per tekniker står på en egen sida, direkt under Rondering & Schema.')
      return
    }
    if (vy === 'sida') {
      if (id === 'tekniker') {
        setVy('utfalld')
        setSvar({ typ: 'tips', titel: 'Utfällt', text: 'Försenade står äldst först. Öppna den översta.' })
      } else if (id === 'lage') setSvar({ typ: 'tips', titel: 'Ligger efter', text: 'Minst en kontroll är försenad. Tryck på namnet för att se vilka.' })
      else miss('Tryck på teknikerns namn för att fälla ut raden.')
      return
    }
    if (vy === 'utfalld') {
      if (id === 'oppna:0') {
        setVy('klart')
        setSvar({
          typ: 'ok',
          titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart',
          text: `Ärendet öppnas. Där ändrar du tiden eller teknikern och sparar, och kontrollen följer med.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'} på vägen, det gör inget.` : ''}`,
        })
      } else if (id === 'oppna:1') miss('Den är försenad men inte äldst. Listan står äldst först.')
      else if (id.startsWith('schema:')) miss('Schemaikonen öppnar kundens återkommande schema. En enstaka kontroll flyttar du i ärendet med Öppna.')
      else miss('Tryck Öppna på den äldsta försenade kontrollen.')
    }
  }

  const framsteg = vy === 'schema' ? 0 : vy === 'sida' ? 1 : vy === 'utfalld' ? 2 : 3
  return (
    <OvningRam bred framsteg={framsteg} totalt={3} svar={svar} onBorjaOm={() => { setVy('schema'); setSvar(BORJA); setFel(0) }}>
      <Skarm vy={vy} tryck={tryck} nr={0} />
    </OvningRam>
  )
}

export default { Visning, Ovning } satisfies GuideModul
