// src/pages/shared/intranet/guider/guide-besluta-tillagg-kontor.tsx
// Guidemodul: Besluta tilläggsstationer och skapa fakturan (admin och koordinator, dator).
// Flödet efter Avtalskarta 2, etapp 1 och 3 (3.143.0 till 3.146.0):
// - notisen "N tilläggsstationer att besluta · kund" med förhandsraden per enhet
//   (addon_pending_refresh_notifications, 20261204_avtalskarta2_etapp1_notis.sql),
// - klicket öppnar kundkortet på gamla avtalskartan (CustomerRecordContent, "Gamla avtalskartan,
//   kvar under övergången.") med arbetslistan (ContractWorkList: Tillägg att besluta,
//   Tillägg utöver avtalet, Ingår i premien),
// - Besluta tillägg (AddonDropPrompt: Vad teknikern satte ut, Arbetstid för att hantera
//   tilläggen, Per år, Så faktureras det, Hur ska tillägget faktureras?, Godkänn och skapa faktura),
// - toasten i ContractMapSection och fakturan "Tillägg från utsättning" (BillingChainSection).
// Beloppen räknas med portalens egna funktioner (timelineForProposal, addDaysIso).
// Påhittad kund och tekniker.

import { useState } from 'react'
import { Dator, Knapprad, Markor, Notis, OvningRam, PKnapp, Rad, type MarkorProps, type OvningSvar } from '../skarmkit'
import type { GuideModul } from './registry'
import { Icon } from '../../../../components/icons/Icon'
import { addDaysIso, formatKr, timelineForProposal } from '../../../../shared/addonEconomics'
import { addonDecideInstruction } from '../../../../shared/contractWorkItems'
import { StationPunkt, TYPER } from './_stationer'

type Vy = 'notis' | 'karta' | 'beslut' | 'klart' | 'fakturor'
interface Lage { vy: Vy; lage: 'separate' | 'included' }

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
const NOTIS_TITEL = `${ANTAL} tilläggsstationer att besluta · Exempel AB`
const NOTIS_RAD = `${ENHET}: Mekanisk fälla ${ANTAL} st · satta ut av Anna Exempel (BE-0004512) · ${STATIONER.toLocaleString('sv-SE')} kr/år`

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

const FLIKAR = ['Översikt', 'Ärenden', 'Utrustning', 'Fakturering', 'Intäkter', 'Inställningar', 'Åtkomst']

function Flikrad({ aktiv, tryck, markor }: { aktiv: string; tryck: (id: string) => void; markor?: (id: string) => MarkorProps | undefined }) {
  return (
    <div role="tablist" aria-label="Flikar" className="flex gap-3 overflow-x-auto border-b border-slate-800 text-[11.5px]">
      {FLIKAR.map(f => (
        <Markor key={f} markor={markor?.(`flik:${f}`)}>
          <button type="button" role="tab" aria-selected={f === aktiv} onClick={() => tryck(`flik:${f}`)}
            className={`whitespace-nowrap border-b-2 pb-1 ${f === aktiv ? 'border-[#20c58f] font-semibold text-slate-50' : 'border-transparent text-slate-400'}`}>
            {f}
          </button>
        </Markor>
      ))}
    </div>
  )
}

function Skarm({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const utover = l.lage === 'separate'
  if (l.vy === 'fakturor') {
    return (
      <Dator adress="admin › befintliga-kunder › Exempel AB?tab=fakturering">
        <div className="grid gap-2 p-3">
          <Flikrad aktiv="Fakturering" tryck={() => {}} />
          <p className="text-[11px] text-slate-500">Visar allt för kunden.</p>
          <div className="flex items-center gap-3 rounded-lg border border-slate-700/60 bg-slate-900 px-3 py-2 text-[11.5px]">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-slate-100">Tillägg från utsättning · {FAKTURANR}</span>
              <span className="block text-slate-400">{UTSATT} till {TILL} · {ENHET}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-300"><span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden />Väntar på attest</span>
            <span className="w-20 text-right tabular-nums text-slate-100">{formatKr(GAP)}</span>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-slate-700/60 bg-slate-900 px-3 py-2 text-[11.5px]">
            <span className="min-w-0 flex-1 font-semibold text-slate-100">Årspremie · 2026-06-30</span>
            <span className="inline-flex items-center gap-1.5 text-slate-300"><span className="h-2 w-2 rounded-full bg-[#20c58f]" aria-hidden />Betald</span>
            <span className="w-20 text-right tabular-nums text-slate-100">52 000 kr</span>
          </div>
        </div>
      </Dator>
    )
  }
  return (
    <Dator adress="admin › befintliga-kunder › Exempel AB?tab=avtalskarta">
      <div className="relative h-[580px] overflow-hidden p-3">
        <div className="mb-2">
          <Flikrad aktiv="Översikt" tryck={tryck} markor={id => mk(markera, id, nr)} />
        </div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-slate-400">Gamla avtalskartan, kvar under övergången.</p>
          <span className="rounded-xl border border-slate-700 px-3 py-1 text-[11.5px] text-slate-200">Tillbaka till översikten</span>
        </div>
        {l.vy !== 'klart' ? (
          <div className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10">
            <div className="flex flex-wrap items-baseline gap-x-3 px-3 pb-1.5 pt-2">
              <span className="text-[12.5px] font-semibold text-amber-200">1 att göra på avtalskartan</span>
              <span className="text-[11px] text-amber-200/80">{ANTAL} tillägg att besluta · {formatKr(STATIONER)}/år</span>
            </div>
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2 border-t border-amber-500/15 px-3 py-2">
              <Icon name="kund.beslut" size={20} className="mt-0.5 shrink-0 text-amber-300" />
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-white">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden />
                  <span>Tillägg att besluta</span>
                  <span className="truncate font-normal text-slate-400">· {ENHET}</span>
                </div>
                <p className="mt-0.5 text-[11.5px] text-slate-200">{addonDecideInstruction(ANTAL, ENHET, true)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Markor markor={mk(markera, 'utover', nr)}>
                  <button type="button" onClick={() => tryck('utover')} className="rounded-md bg-[#20c58f] px-3 py-1 text-[11.5px] font-semibold text-[#04281c]">Tillägg utöver avtalet</button>
                </Markor>
                <button type="button" onClick={() => tryck('i-premien')} className="rounded-md border border-slate-600 px-3 py-1 text-[11.5px] text-slate-200">Ingår i premien</button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mb-3 rounded-xl border border-[#20c58f]/35 bg-[#20c58f]/5 px-3 py-2">
            <p className="text-[12.5px] font-semibold text-white">Alla tillägg beslutade</p>
          </div>
        )}
        <div className="grid gap-1.5 rounded-xl border border-slate-600 bg-slate-100 p-3 text-slate-800 sm:w-1/2" onClick={() => tryck('papper')}>
          <p className="text-[12px] font-bold">{AVTAL}</p>
          <p className="text-[10.5px]">§ 1 Omfattning: Exempel AB Kontor, {ENHET}</p>
          <p className="text-[10.5px]">§ 6 Årspremie: 52 000 kr, avtalsdag {NASTA.slice(5)}</p>
        </div>

        {l.vy === 'notis' && (
          <div className="absolute right-3 top-3 z-20 w-80 max-w-[calc(100%-1.5rem)] rounded-xl border border-slate-700 bg-slate-900 p-2 shadow-2xl">
            <p className="px-1 pb-1 text-[11px] font-semibold text-slate-400">Notiser</p>
            <Markor markor={mk(markera, 'notis', nr)} block>
              <button type="button" onClick={() => tryck('notis')} className="grid w-full gap-0.5 rounded-lg bg-slate-800/70 p-2 text-left">
                <span className="text-[12px] font-semibold text-white">{NOTIS_TITEL}</span>
                <span className="text-[11px] text-slate-400">{NOTIS_RAD}</span>
              </button>
            </Markor>
            <button type="button" onClick={() => tryck('annan-notis')} className="mt-1 grid w-full gap-0.5 rounded-lg p-2 text-left">
              <span className="text-[12px] text-slate-300">Anna Exempel nämnde dig</span>
            </button>
          </div>
        )}

        {l.vy === 'beslut' && (
          <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-black/50 p-3">
            <div className="grid w-full max-w-[460px] gap-2 rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl" role="dialog" aria-label="Besluta tillägg">
              <p className="text-sm font-semibold text-slate-100">Besluta tillägg</p>
              <div className="grid gap-1.5 rounded-xl border border-slate-700 bg-slate-800/30 p-2.5">
                <p className="text-[11px] font-medium text-slate-400">Vad teknikern satte ut</p>
                <Markor block markor={mk(markera, 'pris', nr)}>
                  <button type="button" onClick={() => tryck('pris')} className="flex w-full items-center gap-2 text-left text-[11.5px]">
                    <StationPunkt typ={TYPER.mekanisk} storlek={16} />
                    <span className="flex-1 text-slate-200">Mekanisk fälla</span>
                    <span className="text-slate-300">{ANTAL} st</span>
                    <span className="rounded-md border border-slate-700 bg-slate-800 px-1.5 tabular-nums text-slate-200">{PRIS}</span>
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
              <Knapprad>
                <PKnapp onClick={() => tryck('avbryt')}>Avbryt</PKnapp>
                <PKnapp prim onClick={() => tryck('godkann')} markor={mk(markera, 'godkann', nr)}>{utover ? 'Godkänn och skapa faktura' : 'Godkänn'}</PKnapp>
              </Knapprad>
            </div>
          </div>
        )}

        {l.vy === 'klart' && (
          <Notis text={`${ANTAL} st tilläggsstationer ligger nu som tillägg utöver ${AVTAL}, ${formatKr(STATIONER + ARBETE)} per år. Faktura ${FAKTURANR} är skapad, ${formatKr(GAP)} exkl. moms, och väntar på attest.`} />
        )}
      </div>
    </Dator>
  )
}

// ─── Visning ───

const BAS: Lage = { vy: 'notis', lage: 'separate' }
const VISNING: { l: Lage; markera: string }[] = [
  { l: BAS, markera: 'notis' },
  { l: { ...BAS, vy: 'karta' }, markera: 'utover' },
  { l: { ...BAS, vy: 'beslut' }, markera: 'pris' },
  { l: { ...BAS, vy: 'beslut' }, markera: 'sa' },
  { l: { ...BAS, vy: 'beslut' }, markera: 'godkann' },
  { l: { ...BAS, vy: 'klart' }, markera: 'flik:Fakturering' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]!
  if (steg >= VISNING.length) return <Skarm l={{ ...BAS, vy: 'fakturor' }} tryck={() => {}} nr={0} />
  return <Skarm l={v.l} markera={v.markera} nr={steg + 1} tryck={id => { if (id === v.markera) onNasta() }} />
}

// ─── Övning ───

const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: 'Du har fått en notis om Exempel AB. Öppna den.' }

const TIPS: Record<string, string> = {
  'annan-notis': 'Det är en fråga från Anna Exempel. Notisen om tilläggsstationerna ligger överst.',
  papper: 'Pappret visar avtalet. Det du ska göra står i arbetslistan överst.',
  'i-premien': 'Ingår i premien höjer årspremien. Uppdraget var att fakturera fällorna som tillägg utöver avtalet.',
  'lage-included': 'Lägg till i avtalet höjer premien och skapar ingen egen faktura. Uppdraget var tillägg utöver avtalet.',
  avbryt: 'Avbryt stänger rutan utan beslut. Raden ligger kvar i arbetslistan och ingen faktura skapas.',
}

function Ovning() {
  const [l, setL] = useState<Lage>(BAS)
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const miss = (text: string) => { setFel(f => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }
  const tips = (titel: string, text: string) => setSvar({ typ: 'tips', titel, text })

  const tryck = (id: string) => {
    if (l.vy === 'klart' || l.vy === 'fakturor') return
    if (l.vy === 'notis') {
      if (id === 'notis') { setL({ ...l, vy: 'karta' }); tips('Arbetslistan', 'Raden säger vad som väntar och på vilken enhet. Välj hur fällorna ska faktureras.') }
      else miss(TIPS[id] ?? `Tryck på notisen ${NOTIS_TITEL}.`)
    } else if (l.vy === 'karta') {
      if (id === 'utover') { setL({ ...l, vy: 'beslut' }); tips('Besluta tillägg', 'Priset och timmarna stämmer. Läs Så faktureras det och godkänn.') }
      else miss(TIPS[id] ?? 'Tryck Tillägg utöver avtalet på raden Tillägg att besluta.')
    } else if (l.vy === 'beslut') {
      if (id === 'lage-separate') { setL({ ...l, lage: 'separate' }); tips('Tillägg utöver avtalet', 'Det är rätt val. Så faktureras det visar fakturan som skapas.') }
      else if (id === 'lage-included') { setL({ ...l, lage: 'included' }); miss(TIPS[id]!) }
      else if (id === 'pris') tips('Priset', 'Årspriset kommer från prislistan. Det stämmer i uppdraget.')
      else if (id === 'sa') tips('Så faktureras det', `Fakturan från ${UTSATT} till och med ${TILL} skapas direkt, ${formatKr(GAP)}. Sedan följer tilläggen årsfakturan.`)
      else if (id === 'godkann') {
        if (l.lage !== 'separate') miss('Välj Tillägg utöver avtalet under Hur ska tillägget faktureras?')
        else {
          setL({ ...l, vy: 'klart' })
          setSvar({
            typ: 'ok',
            titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart',
            text: `Fällorna ligger som tillägg utöver avtalet. Faktura ${FAKTURANR} för tiden från utsättningen är skapad och väntar på attest. Premien är orörd.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'} på vägen, det gör inget.` : ''}`,
          })
        }
      } else miss(TIPS[id] ?? 'Tryck Godkänn och skapa faktura.')
    }
  }

  const framsteg = l.vy === 'notis' ? 0 : l.vy === 'karta' ? 1 : l.vy === 'beslut' ? 2 : 3
  return (
    <OvningRam bred framsteg={framsteg} totalt={3} svar={svar} onBorjaOm={() => { setL(BAS); setSvar(BORJA); setFel(0) }}>
      <Skarm l={l} tryck={tryck} nr={0} />
    </OvningRam>
  )
}

export default { Visning, Ovning } satisfies GuideModul
