// src/pages/shared/intranet/guider/guide-avtal-i-delar-kontor.tsx
// Guidemodul: Lägg upp ett avtal i delar (admin, dator).
// Kundkortet efter Avtalskarta 2, etapp 3b (3.146.0): AgreementDocument (§ 1 Omfattning och pris,
// länkarna Ny del och Dela upp i delar), NyDel (stegen 1 · Delen och priset, 2 · Takt,
// 3 · Enheter, Namn på delen, Position (valfritt), Hur är delen prissatt?, Pris per år (kr),
// Takt för delens enheter, Vad ingår i delen?, flyttas från, konsekvensen och Spara del),
// toasten "<del> är skapad" och SettingsTab för delen (Avtalat antal stationer, Spara delen).
// Konsekvensen räknas med portalens egen planPartChange. Kund och belopp är påhittade.

import { useState } from 'react'
import { Dator, Markor, Notis, OvningRam, type MarkorProps, type OvningSvar } from '../skarmkit'
import { Icon } from '../../../../components/icons/Icon'
import { planPartChange, type PlanPart } from '../../../../utils/contractPartPremium'
import type { GuideModul } from './registry'

type Vy = 'avtal' | 'steg1' | 'steg2' | 'steg3' | 'sparad' | 'delinst'
interface Lage { vy: Vy; fylld: boolean; modell: 'fixed' | 'per_unit' | 'none'; valda: string[] }

const ENHETER = [
  { id: 'lager', namn: 'Exempel AB Lager' },
  { id: 'kontor', namn: 'Exempel AB Kontor' },
  { id: 'pumphus', namn: 'Exempel AB Pumphus' },
]
const DEL1 = 'Pos. 1 Fastigheter'
const DEL2 = 'Pos. 2 Tryckstegringar'
const PRIS = 12000
const PREMIE = 40000
const FRAN = '2027-06-30'

const kr = (n: number) => `${Math.round(n).toLocaleString('sv-SE')} kr`
const mk = (markera: string | undefined, id: string, nr: number): MarkorProps | undefined =>
  markera === id ? { pa: true, nr } : undefined

function plan(valda: number) {
  const fore: PlanPart[] = [{ id: 'd1', label: DEL1, pricing_model: 'fixed', unit_price: PREMIE, carrier_item_id: 'r1', units: 3 }]
  const efter: PlanPart[] = [
    { ...fore[0]!, units: 3 - valda },
    { id: 'ny', label: DEL2, pricing_model: 'fixed', unit_price: PRIS, carrier_item_id: 'ny-rad', units: valda },
  ]
  return planPartChange({
    premiumBefore: PREMIE,
    rows: [{ id: 'r1', name: 'Serviceavtal', is_premium_carrier: true, premium_share: null }],
    partsBefore: fore,
    partsAfter: efter,
  })
}

function FRad({ e, v, n }: { e: string; v: string; n?: string }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-slate-800/70 py-1 text-[11.5px] last:border-b-0">
      <span className="text-slate-400">{e}</span>
      <span className="truncate text-slate-100">{v}</span>
      <span className="text-right tabular-nums text-slate-400">{n ?? ''}</span>
    </div>
  )
}

function Knapp({ prim, children, onClick, markor }: { prim?: boolean; children: string; onClick: () => void; markor?: MarkorProps }) {
  return (
    <Markor markor={markor}>
      <button type="button" onClick={onClick}
        className={`min-h-[36px] min-w-[7rem] rounded-xl px-3 text-[12px] font-semibold ${prim ? 'bg-[#20c58f] text-[#04281c]' : 'border border-slate-600 text-slate-200'}`}>
        {children}
      </button>
    </Markor>
  )
}

function Guiden({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const steg = l.vy === 'steg1' ? 1 : l.vy === 'steg2' ? 2 : 3
  const p = plan(l.valda.length)
  return (
    <section aria-label="Ny del" className="grid gap-3 rounded-2xl border border-slate-700/60 bg-slate-900 p-3">
      <header className="flex items-start gap-2">
        <Icon name="avtalskarta.del" size={20} className="mt-0.5 text-[#20c58f]" />
        <div>
          <p className="text-[13px] font-semibold text-slate-50">Ny del</p>
          <p className="text-[11px] text-slate-400">En del är en rubrik i avtalet med eget pris och egen takt. Samma pris och samma takt? Lägg enheten i en befintlig del i stället.</p>
        </div>
      </header>
      <ol className="grid grid-cols-3 gap-2" aria-label="Steg">
        {['Delen och priset', 'Takt', 'Enheter'].map((t, i) => (
          <li key={t} className="grid gap-1">
            <span className={`h-1 rounded-full ${i + 1 <= steg ? 'bg-[#20c58f]' : 'bg-slate-700'}`} />
            <span className={`text-[10.5px] ${i + 1 === steg ? 'font-semibold text-slate-50' : 'text-slate-400'}`}>{i + 1} · {t}</span>
          </li>
        ))}
      </ol>

      {steg === 1 && (
        <div className="grid gap-2">
          <Markor block markor={mk(markera, 'namn', nr)}>
            <button type="button" onClick={() => tryck('namn')} className="grid w-full grid-cols-[minmax(0,1fr)_5rem] gap-2 text-left">
              <span className="grid gap-0.5">
                <span className="text-[11px] text-slate-300">Namn på delen</span>
                <span className={`rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11.5px] ${l.fylld ? 'text-slate-100' : 'text-slate-500'}`}>{l.fylld ? 'Tryckstegringar' : 'Till exempel Tryckstegringar'}</span>
              </span>
              <span className="grid gap-0.5">
                <span className="text-[11px] text-slate-300">Position (valfritt)</span>
                <span className={`rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11.5px] ${l.fylld ? 'text-slate-100' : 'text-slate-500'}`}>2</span>
              </span>
            </button>
          </Markor>
          <p className="text-[11px] text-slate-300">Hur är delen prissatt?</p>
          {([
            ['fixed', 'Fast pris per år', 'Ett belopp för hela delen, oavsett antal enheter.'],
            ['per_unit', 'Pris per enhet och år', 'Premien räknas om när en enhet läggs till eller tas bort.'],
            ['none', 'Ingen egen premie', 'Delen ingår i en annan dels pris, till exempel med egen takt.'],
          ] as const).map(([id, namn, text]) => (
            <button key={id} type="button" role="radio" aria-checked={l.modell === id} onClick={() => tryck(`modell:${id}`)}
              className={`flex items-start gap-2 rounded-xl border p-2 text-left ${l.modell === id ? 'border-[#20c58f] bg-[#052e22]' : 'border-slate-700 bg-slate-950'}`}>
              <span className={`mt-[3px] h-3 w-3 flex-none rounded-full border-2 ${l.modell === id ? 'border-[#20c58f] bg-[#20c58f]' : 'border-slate-500'}`} aria-hidden />
              <span>
                <span className="block text-[11.5px] font-semibold text-slate-100">{namn}</span>
                <span className="block text-[10.5px] text-slate-400">{text}</span>
              </span>
            </button>
          ))}
          <span className="grid max-w-[12rem] gap-0.5">
            <span className="text-[11px] text-slate-300">Pris per år (kr)</span>
            <span className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11.5px] tabular-nums text-slate-100">{l.fylld ? '12000' : ''}&nbsp;</span>
          </span>
        </div>
      )}

      {steg === 2 && (
        <div className="grid gap-2">
          <span className="grid max-w-[16rem] gap-0.5">
            <span className="text-[11px] text-slate-300">Takt för delens enheter</span>
            <span className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11.5px] text-slate-100">Kvartalsvis (4/år)</span>
            <span className="text-[10.5px] text-slate-500">Eget värde. En enhet med egen takt går före delens.</span>
          </span>
          <p className="text-[11px] text-slate-300">Vad ingår i delen?</p>
          <p className="text-[11px] text-slate-400">Samma som avtalet i övrigt: Kontroll av stationer, Inspektion. Det som ingår faktureras med årspremien och ärenden för det blir 0 kr.</p>
        </div>
      )}

      {steg === 3 && (
        <div className="grid gap-2">
          <ul className="overflow-hidden rounded-xl border border-slate-800">
            {ENHETER.map(u => {
              const vald = l.valda.includes(u.id)
              return (
                <li key={u.id} className="border-b border-slate-800/70 last:border-b-0">
                  <Markor block markor={mk(markera, `enhet:${u.id}`, nr)}>
                    <button type="button" onClick={() => tryck(`enhet:${u.id}`)} className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left ${vald ? 'bg-[#052e22]' : ''}`}>
                      <span className={`flex h-4 w-4 items-center justify-center rounded border ${vald ? 'border-[#20c58f] bg-[#20c58f] text-[#04281c]' : 'border-slate-500'}`} aria-hidden>
                        {vald && <Icon name="allman.bock" size={16} className="h-3 w-3" />}
                      </span>
                      <span className="flex-1 text-[11.5px] text-slate-100">{u.namn}</span>
                      <span className={`text-[10.5px] ${vald ? 'text-amber-400' : 'text-slate-400'}`}>{vald ? `flyttas från ${DEL1}` : DEL1}</span>
                    </button>
                  </Markor>
                </li>
              )
            })}
          </ul>
          <div className="grid gap-1 rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-slate-300">Fast pris, {l.valda.length} {l.valda.length === 1 ? 'enhet' : 'enheter'} valda</span>
              <span className="font-semibold tabular-nums text-slate-100">{kr(PRIS)}/år</span>
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-800 pt-1">
              <span className="text-slate-200">Premie per år</span>
              <span className="font-semibold tabular-nums text-slate-50">{kr(p.premiumBefore)} till {kr(p.premiumAfter)}</span>
            </div>
            <p className="text-slate-400">Gäller från {FRAN}. Ett nytt steg läggs i premietrappan; tidigare perioder och fakturor ändras inte.</p>
            <p className="text-slate-300">Nästa årsfaktura (period från {FRAN}) får raderna</p>
            {p.rows.map(r => (
              <div key={r.id} className="flex justify-between gap-2">
                <span className="text-slate-200">{r.label}</span>
                <span className="tabular-nums text-slate-300">{kr(r.amount)}</span>
              </div>
            ))}
            <p className="text-[10px] text-slate-500">Inga befintliga datum ändras. Utkast som inte gått till Fortnox räknas om.</p>
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Knapp onClick={() => tryck('bak')}>{steg === 1 ? 'Avbryt' : 'Tillbaka'}</Knapp>
        <Knapp prim onClick={() => tryck(steg === 3 ? 'spara' : 'nasta')} markor={mk(markera, steg === 3 ? 'spara' : 'nasta', nr)}>{steg === 3 ? 'Spara del' : 'Nästa'}</Knapp>
      </div>
    </section>
  )
}

function Skarm({ l, tryck, markera, nr }: { l: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const sparad = l.vy === 'sparad' || l.vy === 'delinst'
  const trad = [
    { id: 'kund', djup: 0, ikon: 'allman.foretag' as const, namn: 'Exempel AB · Serviceavtal', meta: sparad ? '2 delar · 3 enheter' : '1 del · 3 enheter' },
    { id: 'del1', djup: 1, ikon: 'avtalskarta.oppen' as const, namn: DEL1, meta: sparad ? `2 enheter · ${kr(PREMIE)}` : `3 enheter · ${kr(PREMIE)}` },
    ...(sparad ? [{ id: 'del2', djup: 1, ikon: 'avtalskarta.oppen' as const, namn: DEL2, meta: `1 enhet · ${kr(PRIS)}` }] : []),
  ]
  const valt = l.vy === 'delinst' ? 'del2' : 'kund'
  return (
    <Dator adress="admin › befintliga-kunder › Exempel AB">
      <div className="relative grid gap-3 p-3 sm:grid-cols-[170px_minmax(0,1fr)]">
        <nav aria-label="Avtalet" className="flex flex-col gap-0.5 self-start rounded-2xl border border-slate-700/60 bg-slate-900 p-1.5">
          <span className="px-2 pb-1 pt-1 text-[11px] text-slate-400">Välj vad du tittar på</span>
          {trad.map(t => (
            <button key={t.id} type="button" onClick={() => tryck(`trad:${t.id}`)} style={{ paddingLeft: 6 + t.djup * 12 }}
              className={`flex items-center gap-1.5 rounded-lg py-1 pr-1.5 text-left ${t.id === valt ? 'bg-slate-800 text-slate-50' : 'text-slate-300'}`}>
              <span className={t.id === valt ? 'text-[#20c58f]' : 'text-slate-500'}><Icon name={t.ikon} size={16} /></span>
              <span className="flex min-w-0 flex-col">
                <span className={`truncate text-[11.5px] ${t.id === valt ? 'font-semibold' : ''}`}>{t.namn}</span>
                <span className="truncate text-[10px] text-slate-500">{t.meta}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="grid min-w-0 gap-2">
          <div className="flex gap-3 overflow-x-auto border-b border-slate-800 text-[11.5px]">
            {['Översikt', 'Ärenden', 'Utrustning', 'Fakturering', 'Intäkter', 'Inställningar', 'Åtkomst'].map(f => (
              <span key={f} className={`whitespace-nowrap border-b-2 pb-1 ${f === (l.vy === 'delinst' ? 'Inställningar' : 'Översikt') ? 'border-[#20c58f] font-semibold text-slate-50' : 'border-transparent text-slate-400'}`}>{f}</span>
            ))}
          </div>
          {(l.vy === 'steg1' || l.vy === 'steg2' || l.vy === 'steg3') && <Guiden l={l} tryck={tryck} markera={markera} nr={nr} />}
          {l.vy === 'delinst' ? (
            <div className="rounded-2xl border border-slate-700/60 bg-slate-900 p-3">
              <p className="mb-1 text-[12.5px] font-semibold text-slate-100">Inställningar för {DEL2}</p>
              <p className="mb-1 text-[11px] text-slate-400">Ett tomt fält ärvs från avtalet. Enheterna i delen ärver från delen.</p>
              <FRad e="Prismodell" v="Fast pris per år" />
              <FRad e="Pris per år (kr)" v="12000" />
              <FRad e="Takt" v="Kvartalsvis" n="eget värde" />
              <FRad e="Prislista" v="Som avtalet" n="ärvd från avtalet" />
              <FRad e="Er referens" v="" n="ärvd från avtalet" />
              <p className="mt-2 text-[12px] font-semibold text-slate-100">Avtalat antal stationer</p>
              <p className="text-[10.5px] text-amber-400">Förifyllt ur avtalstexten. Kontrollera och spara.</p>
              <FRad e="Betongstation" v="Avtalat 4" n="På plats 4" />
              <p className="text-[10.5px] text-slate-500">Avtalat mot på plats. Bara information. Inget ändras automatiskt.</p>
              <div className="mt-2 flex justify-end">
                <Knapp prim onClick={() => tryck('spara-delen')} markor={mk(markera, 'spara-delen', nr)}>Spara delen</Knapp>
              </div>
            </div>
          ) : (
            <article className="overflow-hidden rounded-2xl border border-slate-700/60 bg-slate-900">
              <header className="flex items-center gap-2 border-b border-slate-800 px-3 py-2">
                <Icon name="kund.avtal" size={20} className="text-[#20c58f]" />
                <p className="text-[12.5px] font-semibold text-slate-50">Serviceavtal</p>
              </header>
              <section className="px-3 py-2">
                <p className="mb-1 text-[12px] font-semibold text-slate-100">§ 1 Omfattning och pris</p>
                <FRad e={DEL1} v={`${sparad ? 2 : 3} enheter · 4/år`} n={kr(PREMIE)} />
                {sparad && <FRad e={DEL2} v="1 enhet · 4/år" n={kr(PRIS)} />}
                <FRad e="Avrop" v="0 enheter · vid behov" n="per ärende" />
                <FRad e="Premie per år" v="" n={kr(sparad ? PREMIE + PRIS : PREMIE)} />
                <div className="pt-1.5">
                  <Markor markor={mk(markera, 'nydel', nr)}>
                    <button type="button" onClick={() => tryck('nydel')} className="text-[11.5px] font-semibold text-[#20c58f]">Ny del</button>
                  </Markor>
                </div>
              </section>
            </article>
          )}
        </div>
        {l.vy === 'sparad' && <Notis text={`${DEL2} är skapad`} />}
      </div>
    </Dator>
  )
}

// ─── Visning ───

const BAS: Lage = { vy: 'avtal', fylld: false, modell: 'fixed', valda: [] }
const FYLLD: Lage = { ...BAS, fylld: true }
const VISNING: { l: Lage; markera: string }[] = [
  { l: BAS, markera: 'nydel' },
  { l: { ...BAS, vy: 'steg1' }, markera: 'namn' },
  { l: { ...FYLLD, vy: 'steg1' }, markera: 'nasta' },
  { l: { ...FYLLD, vy: 'steg2' }, markera: 'nasta' },
  { l: { ...FYLLD, vy: 'steg3' }, markera: 'enhet:pumphus' },
  { l: { ...FYLLD, vy: 'steg3', valda: ['pumphus'] }, markera: 'spara' },
  { l: { ...FYLLD, vy: 'delinst', valda: ['pumphus'] }, markera: 'spara-delen' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]!
  return <Skarm l={v.l} markera={v.markera} nr={steg + 1} tryck={id => { if (id === v.markera) onNasta() }} />
}

// ─── Övning ───

const UPPDRAG = `Lägg till delen ${DEL2} med fast pris ${kr(PRIS)} per år. Enheten Exempel AB Pumphus ska ingå. Spara delen.`
const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: UPPDRAG }

function Ovning() {
  const [l, setL] = useState<Lage>(BAS)
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const miss = (text: string) => { setFel(f => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }
  const tips = (titel: string, text: string) => setSvar({ typ: 'tips', titel, text })

  const tryck = (id: string) => {
    if (l.vy === 'sparad' || l.vy === 'delinst') return
    if (id === 'bak') {
      if (l.vy === 'steg1') { setL({ ...l, vy: 'avtal' }); return miss('Avbryt stänger Ny del utan att spara. Tryck Ny del igen.') }
      setL({ ...l, vy: l.vy === 'steg3' ? 'steg2' : 'steg1' })
      return tips('Tillbaka', 'Du är ett steg bakåt. Inget är sparat än.')
    }
    if (l.vy === 'avtal') {
      if (id === 'nydel') { setL({ ...l, vy: 'steg1' }); tips('Steg 1', 'Fyll i namnet och positionen. Tryck på fälten.') }
      else miss('Ny del står under § 1 Omfattning och pris i avtalet.')
      return
    }
    if (l.vy === 'steg1') {
      if (id === 'namn') { setL({ ...l, fylld: true }); tips('Namn och pris', 'Tryckstegringar, position 2 och 12000 kr per år är ifyllt. Kontrollera prissättningen och tryck Nästa.') }
      else if (id.startsWith('modell:')) {
        const m = id.slice(7) as Lage['modell']
        setL({ ...l, modell: m })
        if (m === 'fixed') tips('Fast pris per år', 'Rätt. Ett belopp för hela delen.')
        else miss(m === 'per_unit' ? 'Pris per enhet och år räknar om premien med antalet enheter. Uppdraget var fast pris.' : 'Ingen egen premie ger delen inget pris. Uppdraget var 12 000 kr per år.')
      } else if (id === 'nasta') {
        if (!l.fylld) miss('Namnet och priset saknas. Tryck på fältet Namn på delen.')
        else if (l.modell !== 'fixed') miss('Välj Fast pris per år först.')
        else { setL({ ...l, vy: 'steg2' }); tips('Steg 2', 'Takten för delens enheter. Kvartalsvis är valt. Tryck Nästa.') }
      } else miss('Fyll i steg 1 och tryck Nästa.')
      return
    }
    if (l.vy === 'steg2') {
      if (id === 'nasta') { setL({ ...l, vy: 'steg3' }); tips('Steg 3', 'Kryssa i enheterna som ska ingå i delen.') }
      else miss('Tryck Nästa för att välja enheter.')
      return
    }
    if (l.vy === 'steg3') {
      if (id.startsWith('enhet:')) {
        const e = id.slice(6)
        const valda = l.valda.includes(e) ? l.valda.filter(x => x !== e) : [...l.valda, e]
        setL({ ...l, valda })
        if (e !== 'pumphus' && valda.includes(e)) miss(`${ENHETER.find(u => u.id === e)?.namn} ska ligga kvar i ${DEL1}. Tryck igen för att ta bort krysset.`)
        else tips('Enheterna', 'Läs konsekvensen under listan: premien före och efter och raderna på nästa årsfaktura.')
      } else if (id === 'spara') {
        if (!l.valda.includes('pumphus')) miss('Exempel AB Pumphus är inte vald.')
        else if (l.valda.length > 1) miss('Bara Exempel AB Pumphus ska ingå. Ta bort de andra kryssen.')
        else {
          setL({ ...l, vy: 'sparad' })
          setSvar({
            typ: 'ok',
            titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart',
            text: `${DEL2} är skapad. Premien blir ${kr(PREMIE + PRIS)} per år från ${FRAN}, och nästa årsfaktura får en rad per del.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'} på vägen, det gör inget.` : ''}`,
          })
        }
      } else miss('Kryssa i Exempel AB Pumphus och tryck Spara del.')
    }
  }

  const framsteg = { avtal: 0, steg1: l.fylld ? 2 : 1, steg2: 3, steg3: 4, sparad: 5, delinst: 5 }[l.vy]
  return (
    <OvningRam bred framsteg={framsteg} totalt={5} svar={svar} onBorjaOm={() => { setL(BAS); setSvar(BORJA); setFel(0) }}>
      <Skarm l={l} tryck={tryck} nr={0} />
    </OvningRam>
  )
}

export default { Visning, Ovning } satisfies GuideModul
