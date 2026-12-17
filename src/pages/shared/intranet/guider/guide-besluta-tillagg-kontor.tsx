// src/pages/shared/intranet/guider/guide-besluta-tillagg-kontor.tsx
// Guidemodul: Besluta tilläggsstationer och skapa fakturan (admin och koordinator, dator).
// Flödet från 3.158.0, helt i nya kundkortet, och från 3.161.0 överst i klockan:
// - klockans sektion Att besluta · N (AddonDecisionNotiser) med ett kort per enhet:
//   N tilläggsstationer att besluta · kund, enhet och stationer, Faktura vid beslut,
//   åldern i arbetsdagar och knappen Besluta. Kortet ligger kvar tills tilläggen är
//   beslutade (addon_decision_queue, notisen kan inte markeras läst). Samma rad med
//   Besluta finns överst i Fakturering (AddonDecisionGroup),
// - Besluta öppnar kundkortet på Översikt med rutan Besluta tillägg öppen
//   (CustomerRecordContent, readInitialView ?todo=addon_decide). Samma ruta öppnas
//   från raden Tillägg att besluta under Att göra och från Besluta tillägg i § 3,
// - Besluta tillägg (AddonDecisionModal med AddonDecisionCore: Vad teknikern satte ut,
//   Arbetstid för att hantera tilläggen, Per år, Så faktureras det, Hur ska tillägget
//   faktureras?, Godkänn och skapa faktura),
// - kvittot Tillägget är beslutat med Öppna utkastet (InvoiceDetailModal).
// Beloppen räknas med portalens egna funktioner (timelineForProposal, addDaysIso).
// Påhittad kund och tekniker.

import { useState } from 'react'
import { Dator, Knapprad, Markor, OvningRam, PKnapp, Rad, type MarkorProps, type OvningSvar } from '../skarmkit'
import type { GuideModul } from './registry'
import { Icon } from '../../../../components/icons/Icon'
import { addDaysIso, formatKr, timelineForProposal } from '../../../../shared/addonEconomics'
import { addonDecideInstruction } from '../../../../shared/contractWorkItems'
import { stationsText } from '../../../../shared/addonDecisionQueue'
import { StationPunkt, TYPER } from './_stationer'

type Vy = 'notis' | 'beslut' | 'kvitto' | 'faktura'
interface Lage { vy: Vy; lage: 'separate' | 'included' }

const KUND = 'Exempel AB'
const ENHET = 'Exempel AB Lager'
const AVTAL = 'Serviceavtal'
const PRIS = 3600
const ANTAL = 2
const TIMPRIS = 1016
const TIMMAR = 1
const STATIONER = ANTAL * PRIS
const ARBETE = TIMMAR * TIMPRIS
const UTSATT = '2026-11-02'
const NASTA = '2027-06-30'
const FAKTURANR = '2026-1148'

const GAP = Math.round(
  timelineForProposal({ fromDate: UTSATT, startDate: NASTA, perUnitAnnual: PRIS, quantityNow: ANTAL, unit: 'station', model: 'per_year' }).totalNow * 100
) / 100
const TILL = addDaysIso(NASTA, -1)
const NOTIS_TITEL = `${ANTAL} tilläggsstationer att besluta · ${KUND}`
const NOTIS_RAD = `${ENHET} · ${stationsText([{ name: 'Mekanisk fälla', count: ANTAL }])} · BE-0004512`

const mk = (markera: string | undefined, id: string, nr: number): MarkorProps | undefined =>
  markera === id ? { pa: true, nr } : undefined

function Radio({ pa, titel, text, onClick }: { pa: boolean; titel: string; text: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={pa} onClick={onClick} className="flex items-start gap-2 text-left">
      <span className={`mt-[3px] h-3.5 w-3.5 flex-none rounded-full border-2 ${pa ? 'border-[#20c58f] bg-[#20c58f]' : 'border-slate-500'}`} aria-hidden />
      <span className="text-[11.5px]">
        <span className="block font-medium text-slate-100">{titel}</span>
        <span className="block text-slate-400">{text}</span>
      </span>
    </button>
  )
}

const FLIKAR = ['Översikt', 'Anteckningar', 'Ärenden', 'Utrustning', 'Fakturering', 'Intäkter', 'Inställningar', 'Åtkomst']

/** Kundkortet bakom rutan: trädet, flikarna, § 3 och Att göra */
function Kundkort({ tryck, klart }: { tryck: (id: string) => void; klart: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[150px_minmax(0,1fr)]">
      <nav aria-label="Trädet" className="hidden rounded-xl border border-slate-700/60 bg-slate-900 p-2 text-[11px] sm:block">
        <p className="mb-1 font-semibold text-slate-100">{KUND} · {AVTAL}</p>
        <p className="py-0.5 pl-2 text-slate-300">Exempel AB Kontor</p>
        <p className="flex items-center gap-1.5 py-0.5 pl-2 text-slate-300">
          {ENHET}
          {!klart && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />}
        </p>
      </nav>
      <div className="grid min-w-0 gap-2">
        <div role="tablist" aria-label="Flikar" className="flex gap-3 overflow-x-auto border-b border-slate-800 text-[11.5px]">
          {FLIKAR.map(f => (
            <span key={f} role="tab" aria-selected={f === 'Översikt'}
              className={`whitespace-nowrap border-b-2 pb-1 ${f === 'Översikt' ? 'border-[#20c58f] font-semibold text-slate-50' : 'border-transparent text-slate-400'}`}>
              {f}
            </span>
          ))}
        </div>
        <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_170px]">
          <div className="grid gap-1.5 rounded-xl border border-slate-600 bg-slate-100 p-3 text-slate-800">
            <p className="text-[12px] font-bold">{AVTAL}</p>
            <p className="text-[10.5px]">§ 1 Omfattning: Exempel AB Kontor, {ENHET}</p>
            <p className="text-[10.5px]">
              § 3 Tillägg utöver avtalet:{' '}
              {klart ? 'inga tillägg att besluta' : (
                <>
                  {ANTAL} tilläggsstationer att besluta ·{' '}
                  <button type="button" onClick={() => tryck('besluta-lank')} className="font-semibold text-[#0f8a63] underline">Besluta tillägg</button>
                </>
              )}
            </p>
          </div>
          <aside aria-label="Att göra" className="grid content-start gap-1 rounded-xl border border-slate-700/60 bg-slate-900 p-2">
            <p className="text-[12px] font-semibold text-slate-100">Att göra</p>
            {klart ? (
              <p className="text-[11px] text-slate-500">Inget att göra.</p>
            ) : (
              <button type="button" onClick={() => tryck('attgora')} className="flex items-start gap-1.5 text-left">
                <span className="mt-1 h-1.5 w-1.5 flex-none rounded-full bg-amber-500" aria-hidden />
                <span className="text-[11px]">
                  <span className="block text-slate-100">Tillägg att besluta, {ENHET}</span>
                  <span className="block text-slate-400">{addonDecideInstruction(ANTAL, ENHET, true)}</span>
                </span>
              </button>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}

/** Ram som modalen i portalen: rubrik, undertext, innehåll och knapprad */
function Ruta({ titel, undertext, children, knappar }: { titel: string; undertext: string; children: React.ReactNode; knappar: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-black/60 p-3">
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl" role="dialog" aria-label={titel}>
        <div className="border-b border-slate-700/50 px-3 py-2">
          <p className="text-sm font-semibold text-slate-100">{titel}</p>
          <p className="text-[11px] text-slate-400">{undertext}</p>
        </div>
        <div className="grid gap-2 p-3">{children}</div>
        <div className="border-t border-slate-700/50 px-3 py-2">
          <Knapprad>{knappar}</Knapprad>
        </div>
      </div>
    </div>
  )
}

function Skarm({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const utover = l.lage === 'separate'
  if (l.vy === 'faktura') {
    return (
      <Dator adress={`admin › befintliga-kunder › ${KUND}?tab=oversikt`}>
        <div className="grid gap-2 p-3">
          <p className="text-sm font-semibold text-slate-100">Faktura {FAKTURANR}</p>
          <p className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-300">
            <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden />Väntar på attest
          </p>
          <div className="grid gap-1 rounded-xl border border-slate-700 bg-slate-800/30 p-2.5">
            <Rad v={`Mekanisk fälla, ${ANTAL} st, ${ENHET}`} h={formatKr(GAP)} />
            <Rad v={`${UTSATT} till ${TILL}`} />
          </div>
          <p className="text-[11px] text-slate-500">Belopp exklusive moms.</p>
        </div>
      </Dator>
    )
  }
  return (
    <Dator adress={`admin › befintliga-kunder › ${KUND}?tab=oversikt`}>
      <div className="relative h-[600px] overflow-hidden p-3">
        <Kundkort tryck={tryck} klart={l.vy === 'kvitto'} />

        {l.vy === 'notis' && (
          <div className="absolute right-3 top-3 z-20 w-80 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
            <p className="border-b border-slate-700 px-3 py-2 text-[12px] font-semibold text-slate-100">Notifikationer</p>
            <div className="border-b border-slate-700 bg-yellow-400/5">
              <p className="flex items-center gap-1.5 px-3 pt-2 text-[11px] font-semibold text-yellow-400">
                <span className="h-1.5 w-1.5 rounded-full bg-yellow-400" aria-hidden />Att besluta · 1
              </p>
              <div className="flex items-start gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium text-white">{NOTIS_TITEL}</p>
                  <p className="text-[11px] text-slate-400">{NOTIS_RAD}</p>
                  <p className="mt-0.5 text-[11px]">
                    <span className="tabular-nums text-slate-200">Faktura vid beslut {formatKr(GAP)}</span>{' '}
                    <span className="text-yellow-400">väntat 2 arbetsdagar</span>
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span title="Anna Exempel" className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-700 text-[10px] font-semibold text-slate-100">AE</span>
                  <Markor markor={mk(markera, 'notis', nr)}>
                    <button type="button" onClick={() => tryck('notis')} className="inline-flex items-center gap-1 rounded-lg bg-[#20c58f] px-2 py-1 text-[11px] font-semibold text-[#fff]">
                      <Icon name="kund.beslut" size={16} />Besluta
                    </button>
                  </Markor>
                </div>
              </div>
            </div>
            <button type="button" onClick={() => tryck('annan-notis')} className="grid w-full gap-0.5 p-3 text-left">
              <span className="text-[12px] text-slate-300">Anna Exempel nämnde dig</span>
            </button>
          </div>
        )}

        {l.vy === 'beslut' && (
          <Ruta
            titel="Besluta tillägg"
            undertext={`${ENHET} · ${AVTAL}`}
            knappar={
              <>
                <PKnapp onClick={() => tryck('avbryt')}>Avbryt</PKnapp>
                <PKnapp prim onClick={() => tryck('godkann')} markor={mk(markera, 'godkann', nr)}>{utover ? 'Godkänn och skapa faktura' : 'Godkänn'}</PKnapp>
              </>
            }
          >
            <div className="grid gap-1.5 rounded-xl border border-slate-700 bg-slate-800/30 p-2.5">
              <p className="text-[11px] font-medium text-slate-400">Vad teknikern satte ut</p>
              <Markor block markor={mk(markera, 'pris', nr)}>
                <button type="button" onClick={() => tryck('pris')} className="flex w-full items-center gap-2 text-left text-[11.5px]">
                  <StationPunkt typ={TYPER.mekanisk} storlek={16} />
                  <span className="flex-1 text-slate-200">Mekanisk fälla</span>
                  <span className="text-slate-300">{ANTAL} st</span>
                  <span className="rounded-md border border-slate-700 bg-slate-800 px-1.5 tabular-nums text-slate-200">{PRIS}</span>
                  <span className="text-slate-400">kr per år</span>
                  <span className="w-16 text-right tabular-nums text-slate-100">{formatKr(STATIONER)}</span>
                </button>
              </Markor>
              <div className="flex items-center gap-2 border-t border-slate-700/50 pt-1.5 text-[11.5px]">
                <span className="flex-1">
                  <span className="block text-slate-200">Arbetstid för att hantera tilläggen</span>
                  <span className="block text-[10.5px] text-slate-500">Teknikerns förslag vid BE-0004512</span>
                </span>
                <span className="rounded-md border border-slate-700 bg-slate-800 px-1.5 text-slate-200">{TIMMAR}</span>
                <span className="w-16 text-right tabular-nums text-slate-100">{formatKr(ARBETE)}</span>
              </div>
              <Rad v={<span className="font-medium text-slate-300">Per år</span>} h={formatKr(STATIONER + ARBETE)} />
            </div>
            {utover && (
              <Markor block markor={mk(markera, 'sa', nr)}>
                <button type="button" onClick={() => tryck('sa')} className="block w-full rounded-xl border border-slate-700 bg-slate-800/30 p-2.5 text-left">
                  <span className="mb-1.5 block text-[11px] font-medium text-slate-400">Så faktureras det</span>
                  <span className="flex items-start gap-3 rounded-t-lg border-l-2 border-[#20c58f] bg-[#20c58f]/10 px-2.5 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11.5px] font-semibold tabular-nums text-slate-100">Från {UTSATT} till och med {TILL}</span>
                      <span className="block text-[10.5px] text-slate-400">Faktureras direkt när du godkänner</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[12.5px] font-bold tabular-nums text-slate-100">{formatKr(GAP)}</span>
                      <span className="block text-[10.5px] text-slate-500">en gång</span>
                    </span>
                  </span>
                  <span className="flex items-start gap-3 border-t border-slate-700/60 px-2.5 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11.5px] font-semibold tabular-nums text-slate-100">Därefter enligt avtal, från {NASTA}</span>
                      <span className="block text-[10.5px] text-slate-400">Med årsfakturan för tilläggen, varje avtalsår</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[12.5px] font-bold tabular-nums text-slate-100">{formatKr(STATIONER + ARBETE)}</span>
                      <span className="block text-[10.5px] text-slate-500">per år</span>
                    </span>
                  </span>
                  <span className="mt-1 block text-[10.5px] text-slate-500">Belopp exklusive moms. Perioden räknas från utsättningsdagen, inte från dagen beslutet tas.</span>
                </button>
              </Markor>
            )}
            <div className="grid gap-2 rounded-xl border border-slate-700 bg-slate-800/30 p-2.5">
              <p className="text-[11px] font-medium text-slate-400">Hur ska tillägget faktureras?</p>
              <Radio pa={utover} titel="Tillägg utöver avtalet" text="Premien och avtalets innehåll rörs inte. Tilläggen slutar när avtalet slutar." onClick={() => tryck('lage-separate')} />
              <Radio pa={!utover} titel="Lägg till i avtalet" text={`Årspremien höjs med ${formatKr(STATIONER + ARBETE)} och faktureras med avtalet.`} onClick={() => tryck('lage-included')} />
            </div>
          </Ruta>
        )}

        {l.vy === 'kvitto' && (
          <Ruta
            titel="Tillägget är beslutat"
            undertext={AVTAL}
            knappar={<PKnapp prim onClick={() => tryck('stang')}>Stäng</PKnapp>}
          >
            <p className="flex items-start gap-1.5 text-[12px] text-slate-200">
              <Icon name="allman.bock" size={16} className="mt-0.5 shrink-0 text-[#20c58f]" />
              {ANTAL} tilläggsstationer ligger som tillägg utöver avtalet.
            </p>
            <div className="grid gap-1.5 rounded-xl border border-slate-700 bg-slate-800/30 p-2.5 text-[11.5px]">
              <p className="text-[11px] font-medium text-slate-400">Så faktureras det</p>
              <p className="tabular-nums text-slate-100">
                Från {UTSATT} t.o.m. {TILL}: {formatKr(GAP)} exkl. moms, därefter {formatKr(STATIONER + ARBETE)} per år.
              </p>
              <div className="border-t border-slate-700/50 pt-1.5">
                <p className="text-slate-200">
                  Faktura <span className="font-mono">{FAKTURANR}</span> är skapad, {formatKr(GAP)} exkl. moms, och väntar på attest.
                </p>
                <Markor markor={mk(markera, 'utkast', nr)}>
                  <button type="button" onClick={() => tryck('utkast')} className="mt-1 inline-flex items-center gap-1.5 text-[#20c58f]">
                    <Icon name="kund.fakturavag" size={16} />
                    Öppna utkastet
                  </button>
                </Markor>
              </div>
            </div>
          </Ruta>
        )}
      </div>
    </Dator>
  )
}

// ─── Visning ───

const BAS: Lage = { vy: 'notis', lage: 'separate' }
const VISNING: { l: Lage; markera: string }[] = [
  { l: BAS, markera: 'notis' },
  { l: { ...BAS, vy: 'beslut' }, markera: 'pris' },
  { l: { ...BAS, vy: 'beslut' }, markera: 'sa' },
  { l: { ...BAS, vy: 'beslut' }, markera: 'godkann' },
  { l: { ...BAS, vy: 'kvitto' }, markera: 'utkast' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  if (steg >= VISNING.length) return <Skarm l={{ ...BAS, vy: 'faktura' }} tryck={() => {}} nr={0} />
  const v = VISNING[steg]!
  return <Skarm l={v.l} markera={v.markera} nr={steg + 1} tryck={id => { if (id === v.markera) onNasta() }} />
}

// ─── Övning ───

const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: `Klockan visar tillägg att besluta hos ${KUND}. Tryck Besluta.` }

const TIPS: Record<string, string> = {
  'annan-notis': 'Det är en fråga från Anna Exempel. Tilläggen ligger överst under Att besluta, tryck Besluta där.',
  'lage-included': 'Lägg till i avtalet höjer premien och skapar ingen egen faktura. Uppdraget var tillägg utöver avtalet.',
  avbryt: 'Avbryt stänger rutan utan beslut. Raden ligger kvar under Att göra och ingen faktura skapas.',
}

function Ovning() {
  const [l, setL] = useState<Lage>(BAS)
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const miss = (text: string) => { setFel(f => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }
  const tips = (titel: string, text: string) => setSvar({ typ: 'tips', titel, text })

  const tryck = (id: string) => {
    if (l.vy === 'faktura') return
    if (l.vy === 'notis') {
      // Notisen, raden under Att göra och Besluta tillägg i § 3 öppnar samma ruta
      if (id === 'notis' || id === 'attgora' || id === 'besluta-lank') {
        setL({ ...l, vy: 'beslut' })
        tips('Besluta tillägg', 'Priset och timmarna stämmer. Läs Så faktureras det och godkänn.')
      } else miss(TIPS[id] ?? 'Tryck Besluta under Att besluta i klockan.')
    } else if (l.vy === 'beslut') {
      if (id === 'lage-separate') { setL({ ...l, lage: 'separate' }); tips('Tillägg utöver avtalet', 'Det är rätt val. Så faktureras det visar fakturan som skapas.') }
      else if (id === 'lage-included') { setL({ ...l, lage: 'included' }); miss(TIPS[id]!) }
      else if (id === 'pris') tips('Priset', 'Årspriset kommer från prislistan. Det stämmer i uppdraget.')
      else if (id === 'sa') tips('Så faktureras det', `Fakturan från ${UTSATT} till och med ${TILL} skapas direkt, ${formatKr(GAP)}. Sedan följer tilläggen årsfakturan.`)
      else if (id === 'avbryt') { setL({ ...l, vy: 'notis' }); miss(TIPS.avbryt!) }
      else if (id === 'godkann') {
        if (l.lage !== 'separate') miss('Välj Tillägg utöver avtalet under Hur ska tillägget faktureras?')
        else {
          setL({ ...l, vy: 'kvitto' })
          tips('Kvittot', 'Rutan visar vad som faktureras och fakturans nummer. Öppna utkastet.')
        }
      } else miss(TIPS[id] ?? 'Tryck Godkänn och skapa faktura.')
    } else if (l.vy === 'kvitto') {
      if (id === 'utkast') {
        setL({ ...l, vy: 'faktura' })
        setSvar({
          typ: 'ok',
          titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart',
          text: `Fällorna ligger som tillägg utöver avtalet. Faktura ${FAKTURANR} för tiden från utsättningen är skapad och väntar på attest. Premien är orörd.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'} på vägen, det gör inget.` : ''}`,
        })
      } else miss('Tryck Öppna utkastet för att se fakturan.')
    }
  }

  const framsteg = l.vy === 'notis' ? 0 : l.vy === 'beslut' ? 1 : l.vy === 'kvitto' ? 2 : 3
  return (
    <OvningRam bred framsteg={framsteg} totalt={3} svar={svar} onBorjaOm={() => { setL(BAS); setSvar(BORJA); setFel(0) }}>
      <Skarm l={l} tryck={tryck} nr={0} />
    </OvningRam>
  )
}

export default { Visning, Ovning } satisfies GuideModul
