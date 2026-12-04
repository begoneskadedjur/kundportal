// src/components/admin/customers/record/kundkort2/NyDel.tsx
// Ny del i tre steg och Dela upp i delar (Avtalskarta 2, etapp 3b, skissen
// NyDel.dc.html). Steg 1 namn, position, prismodell och pris. Steg 2 takt
// (ärvs från avtalet som standard; det som ingår är avtalets lista). Steg 3
// enheter: sök och flerval, varje enhet ligger i exakt en del eller på avrop,
// flytt från en annan del syns. Konsekvensen (ny premie och nästa årsfakturas
// rader) visas innan något sparas. Inga befintliga datum ändras.

import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Icon } from '../../../../icons/Icon'
import {
  VISIT_FREQUENCY_LABEL,
  VISITS_PER_YEAR_BY_FREQUENCY,
  contractDisplayName,
  contractEffectiveAnnualValue,
  type RecordPremiumEvent,
} from '../../../../../hooks/useCustomerRecord'
import { annualValueInForce } from '../../../../../shared/contractPlanner'
import {
  ContractPartWizardService,
  NEW_PART_ROW,
  SPLIT_PART_ID,
} from '../../../../../services/contractPartWizardService'
import type { PricingModel } from '../../../../../types/contractParts'
import { planPartChange, type PlanPart, type PlanPremiumRow } from '../../../../../utils/contractPartPremium'
import { antal, includedServices, isoDate, kr, partLabel, taktText } from './agreement'
import type { TreeContract, TreeUnit } from './selection'
import type { ContractLine } from './useKundkortData'
import { FALT, KNAPP_PRIMAR, KNAPP_TYST, KORT } from './styles'
import { StatusPunkt } from './ui'

const NEW_PART_ID = 'ny-del'

const MODELLER: { key: PricingModel; namn: string; text: string }[] = [
  { key: 'fixed', namn: 'Fast pris per år', text: 'Ett belopp för hela delen, oavsett antal enheter.' },
  { key: 'per_unit', namn: 'Pris per enhet och år', text: 'Premien räknas om när en enhet läggs till eller tas bort.' },
  { key: 'none', namn: 'Ingen egen premie', text: 'Delen ingår i en annan dels pris, till exempel med egen takt.' },
]

const FREQ_OPTIONS = Object.keys(VISITS_PER_YEAR_BY_FREQUENCY)

export interface NyDelProps {
  tc: TreeContract
  lines: ContractLine[] | null
  premiumEvents: RecordPremiumEvent[]
  /** Start på nästa premieperiod som inte gått till Fortnox */
  nextPeriodStart: string | null
  isAdmin: boolean
  /** 'ny' = Ny del i tre steg, 'dela' = Dela upp i delar */
  mode: 'ny' | 'dela'
  onClose: () => void
  onSaved: () => void
}

function parsePrice(v: string): number | null {
  const t = v.replace(/\s/g, '').replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** Var enheten ligger i dag, som text */
function placeText(u: TreeUnit, tc: TreeContract): string {
  const p = tc.parts.find((x) => x.part.id === u.partId)
  if (p) return partLabel(p.part)
  if (u.serviceMode === 'on_demand') return 'Avrop'
  return tc.parts.length > 0 ? 'Ingen del' : contractDisplayName(tc.contract)
}

export default function NyDel(p: NyDelProps) {
  const { tc } = p
  const c = tc.contract
  const events = useMemo(() => p.premiumEvents.filter((e) => e.contract_id === c.id), [p.premiumEvents, c.id])
  const carrier = p.lines?.find((l) => l.is_premium_carrier && l.item_type === 'service') ?? null
  const splitFirst = tc.parts.length === 0
  const premiumToday = contractEffectiveAnnualValue(c, events)
  const inspectionUnits = tc.units.filter((u) => u.contractSiteId && u.serviceMode !== 'on_demand')

  const [steg, setSteg] = useState(1)
  const [namn, setNamn] = useState('')
  const [position, setPosition] = useState('')
  const [modell, setModell] = useState<PricingModel>('fixed')
  const [pris, setPris] = useState('')
  const [takt, setTakt] = useState('')
  const [q, setQ] = useState('')
  const [valda, setValda] = useState<Set<string>>(new Set())
  const [del1Namn, setDel1Namn] = useState(contractDisplayName(c))
  const [busy, setBusy] = useState(false)

  const premiumRows: PlanPremiumRow[] = useMemo(
    () =>
      (p.lines ?? [])
        .filter(
          (l) =>
            l.item_type === 'service' &&
            (l.billing_model ?? 'premium') === 'premium' &&
            !l.station_type_id &&
            !l.is_addon_station_line &&
            !l.is_addon_labour_line
        )
        .map((l) => ({
          id: l.id,
          name: (l.service_name ?? l.article_name ?? '').trim() || 'Rad',
          is_premium_carrier: l.is_premium_carrier,
          premium_share: l.premium_share == null ? null : Number(l.premium_share),
        })),
    [p.lines]
  )

  const effectiveFrom = p.nextPeriodStart
  const premiumBefore = annualValueInForce(
    { annual_value: (c as { annual_value?: number | null }).annual_value ?? 0 },
    events.map((e) => ({ effective_from: e.effective_from, annual_value: e.annual_value, event_type: e.event_type })),
    effectiveFrom ?? isoDate(new Date().toISOString())
  )

  const partsBefore: PlanPart[] = splitFirst
    ? carrier
      ? [{ id: SPLIT_PART_ID, label: del1Namn || 'Del 1', pricing_model: 'fixed', unit_price: premiumToday, carrier_item_id: carrier.id, units: inspectionUnits.length }]
      : []
    : tc.parts.map((tp) => ({
        id: tp.part.id,
        label: partLabel(tp.part),
        pricing_model: tp.part.pricing_model,
        unit_price: tp.part.unit_price,
        carrier_item_id: tp.part.carrier_item_id,
        units: tp.units.length,
      }))

  const selectable = tc.units.filter((u) => !!u.contractSiteId)
  const selectedUnits = selectable.filter((u) => valda.has(u.unitId))
  const fromPart = (u: TreeUnit): string | null => (splitFirst ? (u.serviceMode !== 'on_demand' ? SPLIT_PART_ID : null) : u.partId)
  const priceNum = parsePrice(pris)
  const newLabel = partLabel({ position: position.trim() || null, name: namn.trim() || 'Ny del' })

  const plan = (() => {
    if (p.mode === 'dela') return null
    const moved = new Map<string, number>()
    for (const u of selectedUnits) {
      const from = fromPart(u)
      if (from) moved.set(from, (moved.get(from) ?? 0) + 1)
    }
    const after: PlanPart[] = [
      ...partsBefore.map((pt) => ({ ...pt, units: pt.units - (moved.get(pt.id) ?? 0) })),
      {
        id: NEW_PART_ID,
        label: newLabel,
        pricing_model: modell,
        unit_price: modell === 'none' ? null : priceNum,
        carrier_item_id: modell !== 'none' ? NEW_PART_ROW : null,
        units: selectedUnits.length,
      },
    ]
    return planPartChange({ premiumBefore, rows: premiumRows, partsBefore, partsAfter: after })
  })()

  // ---- Hinder ----
  const blockers: string[] = []
  if (!carrier) blockers.push('Avtalet saknar avtalstyp i § 4 (bärande raden). Sätt avtalstypen i gamla avtalskartan först.')
  if (p.lines == null) blockers.push('Avtalets rader hämtas.')
  const saveBlockers: string[] = []
  if (plan && plan.delta !== 0) {
    if (!p.isAdmin) saveBlockers.push('Premien ändras. Bara admin kan ändra premien.')
    if (!effectiveFrom) saveBlockers.push('Nästa period är inte känd, premien kan inte ändras härifrån.')
  }
  if (plan?.overAllocated) saveBlockers.push('Delarna blir dyrare än premien. Kontrollera priserna.')

  const step1Ok = namn.trim().length > 0 && (modell === 'none' || (priceNum != null && priceNum > 0))

  const save = async () => {
    if (!carrier) return
    setBusy(true)
    try {
      if (p.mode === 'dela') {
        await ContractPartWizardService.split({
          contractId: c.id,
          name: del1Namn,
          premium: premiumToday,
          carrierItemId: carrier.id,
          siteIds: inspectionUnits.map((u) => u.contractSiteId as string),
        })
        toast.success('Avtalet är delat. Del 1 bär premien.')
      } else if (plan) {
        await ContractPartWizardService.createPart(
          {
            contractId: c.id,
            contractCustomerId: c.customer_id ?? '',
            carrier: { id: carrier.id, service_id: carrier.service_id, service_code: carrier.service_code },
            splitFirst: splitFirst ? { name: del1Namn, premium: premiumToday, siteIds: inspectionUnits.map((u) => u.contractSiteId as string) } : null,
            part: {
              name: namn,
              position: position.trim() || null,
              pricing_model: modell,
              unit_price: modell === 'none' ? null : priceNum,
              visit_frequency: takt || null,
              visits_per_year: takt ? VISITS_PER_YEAR_BY_FREQUENCY[takt] ?? null : null,
            },
            siteIds: selectedUnits.map((u) => u.contractSiteId as string),
            plan,
            effectiveFrom,
          },
          tc.parts.map((tp) => tp.part)
        )
        toast.success(`${newLabel} är skapad`)
      }
      p.onSaved()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara delen')
    } finally {
      setBusy(false)
    }
  }

  // ---- Dela upp i delar ----
  if (p.mode === 'dela') {
    return (
      <section aria-label="Dela upp i delar" className={`${KORT} p-5 flex flex-col gap-4`}>
        <Rubrik titel="Dela upp i delar" text="Avtalet får del 1 med dagens premie. Sedan kan du lägga till fler delar med eget pris eller egen takt." />
        {blockers.length > 0 ? (
          <Hinder items={blockers} />
        ) : (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-sm text-slate-300">Namn på del 1</span>
              <input className={FALT} value={del1Namn} onChange={(e) => setDel1Namn(e.target.value)} />
            </label>
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 flex flex-col gap-1 text-sm">
              <p className="text-slate-200">
                Del 1 får {antal(inspectionUnits.length, 'enhet', 'enheter')} och dagens premie {kr(premiumToday)} per år.
              </p>
              <p className="text-slate-400">Beloppet ändras inte. Enheter på avrop ligger kvar på avrop. Inga datum ändras.</p>
              <p className="text-slate-400">Nästa årsfaktura får raden "Årspremie {del1Namn || 'Del 1'}".</p>
            </div>
          </>
        )}
        <Knappar
          bak="Avbryt"
          onBak={p.onClose}
          fram={busy ? 'Sparar' : 'Dela upp'}
          onFram={() => void save()}
          framAv={busy || blockers.length > 0 || !del1Namn.trim()}
        />
      </section>
    )
  }

  // ---- Ny del ----
  const stegNamn = ['Delen och priset', 'Takt', 'Enheter']
  const ql = q.trim().toLowerCase()
  const synliga = selectable.filter((u) => !ql || u.name.toLowerCase().includes(ql))
  const utanRad = tc.units.filter((u) => !u.contractSiteId)
  const included = p.lines ? includedServices(p.lines, new Set(tc.parts.map((tp) => tp.part.carrier_item_id).filter((x): x is string => !!x))) : []
  const avtaletsTakt = taktText(c.visit_frequency, c.visits_per_year)
  const vaxla = (id: string) =>
    setValda((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <section aria-label="Ny del" className={`${KORT} p-5 flex flex-col gap-5`}>
      <Rubrik
        titel="Ny del"
        text="En del är en rubrik i avtalet med eget pris och egen takt. Samma pris och samma takt? Lägg enheten i en befintlig del i stället."
      />

      <ol className="grid grid-cols-3 gap-2" aria-label="Steg">
        {stegNamn.map((t, i) => (
          <li key={t} aria-current={i + 1 === steg ? 'step' : undefined} className="flex flex-col gap-1.5">
            <span className={`h-1 rounded-full ${i + 1 <= steg ? 'bg-[#20c58f]' : 'bg-slate-700'}`} />
            <span className={`text-xs ${i + 1 === steg ? 'text-slate-50 font-semibold' : 'text-slate-400'}`}>
              {i + 1} · {t}
            </span>
          </li>
        ))}
      </ol>

      {blockers.length > 0 && <Hinder items={blockers} />}

      {splitFirst && carrier && (
        <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 flex flex-col gap-2 text-sm">
          <p className="text-slate-200">Avtalet har ingen del än. Det delas först upp: del 1 får dagens premie {kr(premiumToday)} per år och avtalets enheter.</p>
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Namn på del 1</span>
            <input className={FALT} value={del1Namn} onChange={(e) => setDel1Namn(e.target.value)} />
          </label>
        </div>
      )}

      {steg === 1 && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_10rem] gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-sm text-slate-300">Namn på delen</span>
              <input className={FALT} value={namn} onChange={(e) => setNamn(e.target.value)} placeholder="Till exempel Tryckstegringar" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm text-slate-300">Position (valfritt)</span>
              <input className={FALT} value={position} onChange={(e) => setPosition(e.target.value)} placeholder="2" />
            </label>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm text-slate-300 mb-1">Hur är delen prissatt?</legend>
            {MODELLER.map((m) => {
              const vald = m.key === modell
              return (
                <label
                  key={m.key}
                  className={`flex items-start gap-3 min-h-[52px] p-3 rounded-xl border cursor-pointer ${vald ? 'border-[#20c58f] bg-[#052e22]' : 'border-slate-700 bg-slate-950 hover:border-slate-500'}`}
                >
                  <input type="radio" name="prismodell" className="mt-1 accent-[#20c58f]" checked={vald} onChange={() => setModell(m.key)} />
                  <span className="flex flex-col">
                    <span className="text-sm font-semibold text-slate-100">{m.namn}</span>
                    <span className="text-xs text-slate-400">{m.text}</span>
                  </span>
                </label>
              )
            })}
          </fieldset>
          {modell !== 'none' && (
            <label className="flex flex-col gap-1 max-w-xs">
              <span className="text-sm text-slate-300">{modell === 'per_unit' ? 'Pris per enhet och år (kr)' : 'Pris per år (kr)'}</span>
              <input className={`${FALT} tabular-nums`} inputMode="decimal" value={pris} onChange={(e) => setPris(e.target.value)} />
            </label>
          )}
        </div>
      )}

      {steg === 2 && (
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 max-w-sm">
            <span className="text-sm text-slate-300">Takt för delens enheter</span>
            <select className={FALT} value={takt} onChange={(e) => setTakt(e.target.value)}>
              <option value="">Som avtalet ({avtaletsTakt})</option>
              {FREQ_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {VISIT_FREQUENCY_LABEL[f]} ({VISITS_PER_YEAR_BY_FREQUENCY[f]}/år)
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-500">{takt ? 'Eget värde. En enhet med egen takt går före delens.' : 'Ärvs från avtalet.'}</span>
          </label>
          <div className="flex flex-col gap-1">
            <p className="text-sm text-slate-300">Vad ingår i delen?</p>
            <p className="text-sm text-slate-400">
              Samma som avtalet i övrigt{included.length > 0 ? `: ${included.join(', ')}.` : '.'} Det som ingår faktureras med årspremien och ärenden för det blir 0 kr.
            </p>
          </div>
        </div>
      )}

      {steg === 3 && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <label className="relative flex-1">
              <span className="sr-only">Sök enheter</span>
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                <Icon name="allman.sok" size={16} />
              </span>
              <input className={`${FALT} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök enheter i avtalet" />
            </label>
            <button
              type="button"
              className="h-11 px-4 rounded-xl border border-slate-600 text-sm font-semibold text-slate-100 hover:bg-slate-800 disabled:opacity-50"
              disabled={synliga.length === 0}
              onClick={() => setValda((prev) => new Set([...prev, ...synliga.map((u) => u.unitId)]))}
            >
              Välj alla som visas
            </button>
          </div>
          {selectable.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">Avtalet har inga enheter med egen omfattningsrad. Delen kan skapas utan enheter.</p>
          ) : (
            <ul className="flex flex-col max-h-[26rem] overflow-y-auto rounded-xl border border-slate-800">
              {synliga.map((u) => {
                const vald = valda.has(u.unitId)
                const nu = placeText(u, tc)
                const flytt = vald && (!!u.partId || u.serviceMode === 'on_demand' || splitFirst)
                return (
                  <li key={u.unitId} className="border-b border-slate-800/70 last:border-b-0">
                    <label className={`flex items-center gap-3 min-h-[52px] px-3 py-2 cursor-pointer ${vald ? 'bg-[#052e22]' : 'hover:bg-slate-800/40'}`}>
                      <input type="checkbox" className="w-5 h-5 accent-[#20c58f] flex-shrink-0" checked={vald} onChange={() => vaxla(u.unitId)} />
                      <span className="flex-1 min-w-0 text-sm text-slate-100 truncate">{u.name}</span>
                      <span className={`text-xs flex-shrink-0 ${flytt ? 'text-amber-400' : 'text-slate-400'}`}>{flytt ? `flyttas från ${nu}` : nu}</span>
                    </label>
                  </li>
                )
              })}
              {synliga.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">Inga enheter matchar sökningen.</li>}
            </ul>
          )}
          {utanRad.length > 0 && (
            <p className="text-xs text-slate-500">
              {antal(utanRad.length, 'enhet', 'enheter')} saknar egen omfattningsrad och kan inte placeras i en del härifrån.
            </p>
          )}
        </div>
      )}

      {plan && steg === 3 && <Konsekvens plan={plan} effectiveFrom={effectiveFrom} modell={modell} antalValda={selectedUnits.length} priceNum={priceNum} />}
      {steg === 3 && saveBlockers.length > 0 && <Hinder items={saveBlockers} />}

      <Knappar
        bak={steg === 1 ? 'Avbryt' : 'Tillbaka'}
        onBak={() => (steg === 1 ? p.onClose() : setSteg((s) => s - 1))}
        fram={steg === 3 ? (busy ? 'Sparar' : 'Spara del') : 'Nästa'}
        onFram={() => (steg === 3 ? void save() : setSteg((s) => s + 1))}
        framAv={busy || blockers.length > 0 || (steg === 1 && !step1Ok) || (steg === 3 && saveBlockers.length > 0)}
      />
    </section>
  )
}

function Rubrik({ titel, text }: { titel: string; text: string }) {
  return (
    <header className="flex items-start gap-3">
      <span className="text-[#20c58f] flex-shrink-0 mt-0.5">
        <Icon name="avtalskarta.del" size={24} />
      </span>
      <div className="min-w-0">
        <h3 className="text-base font-semibold text-slate-50">{titel}</h3>
        <p className="text-sm text-slate-400">{text}</p>
      </div>
    </header>
  )
}

function Hinder({ items }: { items: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      {items.map((t) => (
        <StatusPunkt key={t} ton="rod">
          {t}
        </StatusPunkt>
      ))}
    </div>
  )
}

function Knappar({ bak, onBak, fram, onFram, framAv }: { bak: string; onBak: () => void; fram: string; onFram: () => void; framAv: boolean }) {
  return (
    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
      <button type="button" onClick={onBak} className={`${KNAPP_TYST} sm:min-w-[9rem]`}>
        {bak}
      </button>
      <button type="button" onClick={onFram} disabled={framAv} className={`${KNAPP_PRIMAR} sm:min-w-[9rem] disabled:opacity-50 disabled:cursor-not-allowed`}>
        {fram}
      </button>
    </div>
  )
}

function Konsekvens({
  plan,
  effectiveFrom,
  modell,
  antalValda,
  priceNum,
}: {
  plan: NonNullable<ReturnType<typeof planPartChange>>
  effectiveFrom: string | null
  modell: PricingModel
  antalValda: number
  priceNum: number | null
}) {
  const changed = plan.partPremiums.filter((x) => x.id !== NEW_PART_ID && Math.abs(x.after - x.before) > 0.004)
  const ny = plan.partPremiums.find((x) => x.id === NEW_PART_ID)
  return (
    <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 flex flex-col gap-3 text-sm" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-slate-300">
          {modell === 'per_unit'
            ? `${antal(antalValda, 'enhet', 'enheter')} × ${kr(priceNum)}`
            : modell === 'fixed'
              ? `Fast pris, ${antal(antalValda, 'enhet', 'enheter')} valda`
              : `Ingen egen premie, ${antal(antalValda, 'enhet', 'enheter')} valda`}
        </span>
        <span className="font-semibold text-slate-100 tabular-nums">{ny && ny.after > 0 ? `${kr(ny.after)}/år` : 'ingen egen premie'}</span>
      </div>
      {changed.map((x) => (
        <div key={x.id} className="flex items-baseline justify-between gap-3">
          <span className="text-amber-400">{x.label} ändras när enheter flyttas</span>
          <span className="tabular-nums text-slate-300">
            {kr(x.before)} till {kr(x.after)}
          </span>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-3 border-t border-slate-800 pt-3">
        <span className="text-slate-200">Premie per år</span>
        <span className="font-semibold text-slate-50 tabular-nums">
          {plan.delta === 0 ? `${kr(plan.premiumAfter)}, oförändrad` : `${kr(plan.premiumBefore)} till ${kr(plan.premiumAfter)}`}
        </span>
      </div>
      {plan.delta !== 0 && (
        <p className="text-slate-400">
          Gäller från {effectiveFrom ?? 'nästa period'}. Ett nytt steg läggs i premietrappan; tidigare perioder och fakturor ändras inte.
        </p>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-slate-300">Nästa årsfaktura{effectiveFrom ? ` (period från ${effectiveFrom})` : ''} får raderna</p>
        {plan.rows.length === 0 ? (
          <p className="text-slate-500">Inga premierader.</p>
        ) : (
          plan.rows.map((r) => (
            <div key={r.id} className="flex items-baseline justify-between gap-3">
              <span className="text-slate-200 truncate">{r.label}</span>
              <span className="tabular-nums text-slate-300">{kr(r.amount)}</span>
            </div>
          ))
        )}
      </div>
      <p className="text-xs text-slate-500">Inga befintliga datum ändras. Utkast som inte gått till Fortnox räknas om.</p>
    </div>
  )
}
