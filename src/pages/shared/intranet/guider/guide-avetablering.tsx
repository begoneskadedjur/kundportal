// src/pages/shared/intranet/guider/guide-avetablering.tsx
// Guidemodul: Göra en avetablering (tekniker, nya arbetsvyn, telefon och dator).
// Efterbildning av avetableringen (3.150.0): ärendet Avetablering i Idag
// (ikonen bokning.avetablering), steget Framme (Jag är framme), steget Arbetet
// med kontrollen (StationInspectionPanel med Kontrollera + hämta upp, knappen
// Spara och hämta upp) och listan Avetablering under (AvetableringPanel: Hämta upp,
// Saknas, Hämta upp alla). Klarmarkera kontrollen är spärrad tills alla stationer
// i ärendet är upphämtade eller saknade. Påhittad kund: Exempel AB. Inget sparas.

import { useState, type ReactNode } from 'react'
import { Icon } from '../../../../components/icons/Icon'
import { Dator, Markor, Notis, OvningRam, Telefon, type OvningSvar } from '../skarmkit'
import { useGuideEnhet } from '../skarmkit/nyvy'
import type { GuideModul } from './registry'

type StStatus = 'aktiv' | 'kontrollerad' | 'upphamtad' | 'saknas'
type Vy = 'idag' | 'framme' | 'arbete' | 'ark' | 'klart'
interface Lage { vy: Vy; st: StStatus[] }

const STATIONER = ['Betesstation, ute 1', 'Betesstation, ute 2', 'Fälla, källaren nr 3', 'Fälla, källaren nr 4']
const START: Lage = { vy: 'idag', st: ['aktiv', 'aktiv', 'aktiv', 'aktiv'] }

type Tryck = (id: string) => void
const mkFor = (markera: string | undefined, nr: number) => (id: string) => (markera === id ? { pa: true, nr } : undefined)

function Ram({ children }: { children: ReactNode }) {
  const enhet = useGuideEnhet()
  return enhet === 'dator'
    ? <Dator adress="technician › idag">{children}</Dator>
    : <Telefon>{children}</Telefon>
}

function Punkt({ s }: { s: StStatus }) {
  const [farg, text] = s === 'upphamtad' ? ['bg-slate-400', 'Upphämtad'] : s === 'saknas' ? ['bg-amber-400', 'Saknas'] : s === 'kontrollerad' ? ['bg-[#20c58f]', 'Kontrollerad'] : ['bg-[#20c58f]', 'Aktiv']
  return <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300"><span className={`h-1.5 w-1.5 rounded-full ${farg}`} />{text}</span>
}

function Skarm({ l, markera, nr, tryck }: { l: Lage; markera?: string; nr: number; tryck: Tryck }) {
  const mk = mkFor(markera, nr)
  const kvar = l.st.filter((s) => s === 'aktiv' || s === 'kontrollerad').length
  const allaKontrollerade = l.st.every((s) => s !== 'aktiv')
  return (
    <Ram>
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2.5">
          <Icon name="bokning.avetablering" size={20} className="text-orange-300" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">{l.vy === 'idag' ? 'Idag' : 'Avetablering, Exempel AB'}</p>
            {l.vy !== 'idag' && <p className="text-[11px] text-slate-400">2027-06-08 09:00, Exempelgatan 1</p>}
          </div>
        </div>

        {l.vy === 'idag' && (
          <div className="grid gap-2 p-3">
            <Markor markor={mk('arende')} block>
              <button type="button" onClick={() => tryck('arende')} className="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-slate-800/50 p-3 text-left">
                <Icon name="bokning.avetablering" size={24} className="text-orange-300" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">Exempel AB</span>
                  <span className="block text-[11px] text-slate-400">09:00, Avetablering</span>
                </span>
              </button>
            </Markor>
            <button type="button" onClick={() => tryck('annat')} className="flex w-full items-center gap-3 rounded-xl border border-slate-800 p-3 text-left opacity-70">
              <Icon name="station.runda" size={24} />
              <span className="text-[12px] text-slate-300">11:00, Kontrollbesök, Brf Exempelgården</span>
            </button>
          </div>
        )}

        {l.vy === 'framme' && (
          <div className="grid gap-3 p-3">
            <p className="text-[12px] text-slate-300">Avtalet gällde till och med 2027-06-07. Gör en sista kontroll med åtgång på varje station och hämta sedan upp den.</p>
            <Markor markor={mk('framme')} block>
              <button type="button" onClick={() => tryck('framme')} className="h-11 w-full rounded-xl bg-[#20c58f] text-[14px] font-semibold text-[#04281c]">Jag är framme</button>
            </Markor>
          </div>
        )}

        {(l.vy === 'arbete' || l.vy === 'ark' || l.vy === 'klart') && (
          <div className="grid gap-2 overflow-y-auto p-3">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Kontrollen</p>
            {STATIONER.slice(0, 2).map((namn, i) => (
              <Markor key={namn} markor={i === 0 ? mk('station') : undefined} block>
                <button type="button" onClick={() => tryck(i === 0 ? 'station' : 'station2')} className="flex w-full items-center justify-between rounded-lg border border-slate-700 px-2.5 py-2 text-left text-[12px]">
                  <span>{namn}</span><Punkt s={l.st[i]} />
                </button>
              </Markor>
            ))}
            <div className="mt-1 rounded-xl border border-slate-700 p-2.5">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold"><Icon name="bokning.avetablering" size={16} className="text-orange-300" />Avetablering</p>
              <p className="text-[11px] text-slate-400">{kvar === 0 ? 'Alla stationer är upphämtade eller saknade.' : `${kvar} av 4 stationer kvar.`}</p>
              {kvar > 0 && (
                <Markor markor={mk('alla')} block>
                  <button type="button" onClick={() => tryck('alla')} className="mt-2 h-10 w-full rounded-xl bg-[#20c58f] text-[13px] font-semibold text-[#04281c]">Hämta upp alla ({kvar})</button>
                </Markor>
              )}
              <ul className="mt-2 divide-y divide-slate-800">
                {STATIONER.map((namn, i) => (
                  <li key={namn} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="min-w-0"><span className="block truncate text-[12px]">{namn}</span><Punkt s={l.st[i]} /></span>
                    {(l.st[i] === 'aktiv' || l.st[i] === 'kontrollerad') && (
                      <span className="flex gap-1">
                        <Markor markor={i === 2 ? mk('saknas') : undefined}>
                          <button type="button" onClick={() => tryck(i === 2 ? 'saknas' : `saknas${i}`)} className="rounded-lg border border-slate-600 px-2 py-1 text-[11px]">Saknas</button>
                        </Markor>
                        <button type="button" onClick={() => tryck(`hamta${i}`)} className="rounded-lg border border-slate-600 px-2 py-1 text-[11px]">Hämta upp</button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <Markor markor={mk('klar')} block>
              <button type="button" onClick={() => tryck('klar')} aria-disabled={!(allaKontrollerade && kvar === 0)}
                className={`h-11 w-full rounded-xl text-[13px] font-semibold ${allaKontrollerade && kvar === 0 ? 'bg-[#20c58f] text-[#04281c]' : 'bg-slate-700 text-slate-400'}`}>
                Klarmarkera kontrollen
              </button>
            </Markor>
          </div>
        )}

        {l.vy === 'ark' && (
          <div className="absolute inset-x-0 bottom-0 z-20 grid gap-2 rounded-t-2xl border-t border-slate-700 bg-slate-900 p-3">
            <p className="text-[13px] font-semibold">Betesstation, ute 1</p>
            <p className="text-[11px] text-slate-400">Åtgång registrerad: 40 g. Hämta upp är valt.</p>
            <p className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-2 text-[11px] text-violet-200">Kontrollen sparas först, sedan hämtas stationen upp. Historiken finns kvar.</p>
            <Markor markor={mk('spara')} block>
              <button type="button" onClick={() => tryck('spara')} className="h-10 w-full rounded-xl bg-[#20c58f] text-[13px] font-semibold text-[#04281c]">Spara och hämta upp</button>
            </Markor>
          </div>
        )}
        {l.vy === 'klart' && <Notis text="Inspektion avslutad! Avetableringen är klar och rapporten skapad." />}
      </div>
    </Ram>
  )
}

// ─── Visning ───

const VISNING: { l: Lage; markera: string }[] = [
  { l: START, markera: 'arende' },
  { l: { ...START, vy: 'framme' }, markera: 'framme' },
  { l: { ...START, vy: 'arbete' }, markera: 'station' },
  { l: { ...START, vy: 'ark' }, markera: 'spara' },
  { l: { vy: 'arbete', st: ['upphamtad', 'kontrollerad', 'aktiv', 'kontrollerad'] }, markera: 'saknas' },
  { l: { vy: 'arbete', st: ['upphamtad', 'kontrollerad', 'saknas', 'kontrollerad'] }, markera: 'alla' },
  { l: { vy: 'arbete', st: ['upphamtad', 'upphamtad', 'saknas', 'upphamtad'] }, markera: 'klar' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]
  return <Skarm l={v.l} markera={v.markera} nr={steg + 1} tryck={(id) => { if (id === v.markera) onNasta() }} />
}

// ─── Övning ───

const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: 'Du ska avetablera Exempel AB. Station 1 ska kontrolleras och hämtas upp, fällan nr 3 finns inte kvar och resten hämtas upp efter kontrollen. Öppna ärendet.' }

function Ovning() {
  const enhet = useGuideEnhet()
  const [l, setL] = useState<Lage>(START)
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const miss = (text: string) => { setFel((f) => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }
  const tips = (titel: string, text: string) => setSvar({ typ: 'tips', titel, text })
  const setSt = (i: number, s: StStatus) => l.st.map((x, j) => (j === i ? s : x))

  const tryck = (id: string) => {
    if (l.vy === 'klart') return
    if (l.vy === 'idag') {
      if (id === 'arende') { setL({ ...l, vy: 'framme' }); tips('Avetableringen', 'Du är på plats hos kunden.') }
      else miss('Avetableringen har den orange ikonen med pilen uppåt.')
      return
    }
    if (l.vy === 'framme') {
      if (id === 'framme') { setL({ ...l, vy: 'arbete' }); tips('Arbetet', 'Börja med station 1: registrera åtgången och hämta upp den.') }
      else miss('Tryck Jag är framme.')
      return
    }
    if (l.vy === 'ark') {
      if (id === 'spara') { setL({ vy: 'arbete', st: ['upphamtad', 'kontrollerad', 'aktiv', 'kontrollerad'] }); tips('Station 1 är upphämtad', 'Du har kontrollerat de andra också. Fällan nr 3 finns inte kvar.') }
      else miss('Tryck Spara och hämta upp, så sparas kontrollen före upphämtningen.')
      return
    }
    if (id === 'station' && l.st[0] === 'aktiv') { setL({ ...l, vy: 'ark' }) ; tips('Stationen', 'Åtgången är registrerad och Hämta upp är valt.'); return }
    if (id.startsWith('hamta') && l.st[0] === 'aktiv') { miss('Registrera åtgången i kontrollen först. Tryck på station 1 överst.'); return }
    if (id === 'saknas' && l.st[0] !== 'aktiv') { setL({ ...l, st: setSt(2, 'saknas') }); tips('Fällan saknas', 'Hämta nu upp resten på en gång.'); return }
    if (id === 'alla' && l.st[0] !== 'aktiv') {
      if (l.st[2] !== 'saknas') { miss('Fällan nr 3 finns inte kvar. Markera den Saknas först, annars ser det ut som att den är upphämtad.'); return }
      setL({ ...l, st: l.st.map((s) => (s === 'saknas' ? s : 'upphamtad')) }); tips('Allt är klart', 'Klarmarkera kontrollen.'); return
    }
    if (id === 'klar') {
      if (l.st.some((s) => s === 'aktiv' || s === 'kontrollerad')) { miss('Knappen går först när alla stationer i ärendet är upphämtade eller saknade.'); return }
      setL({ ...l, vy: 'klart' })
      setSvar({ typ: 'ok', titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart', text: `Avetableringen är avslutad. Tre stationer är upphämtade och en saknades. Kunden ser dem som borttagna med datum.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'}.` : ''}` })
      return
    }
    miss(l.st[0] === 'aktiv' ? 'Börja med station 1 överst i kontrollen.' : 'Markera fällan nr 3 som Saknas, sedan Hämta upp alla.')
  }

  const framsteg = l.vy === 'idag' ? 0 : l.vy === 'framme' ? 1 : l.vy === 'ark' ? 3 : l.vy === 'klart' ? 7
    : l.st[0] === 'aktiv' ? 2 : l.st[2] !== 'saknas' ? 4 : l.st[3] !== 'upphamtad' ? 5 : 6
  return (
    <OvningRam framsteg={framsteg} totalt={7} svar={svar} onBorjaOm={() => { setL(START); setSvar(BORJA); setFel(0) }} bred={enhet === 'dator'}>
      <Skarm l={l} nr={0} tryck={tryck} />
    </OvningRam>
  )
}

export default { Visning, Ovning, enheter: ['mobil', 'dator'] } satisfies GuideModul
