// src/components/admin/customers/record/kundkort2/TillaggUtfall.tsx
// Tillägg och utfall (Avtalskarta 2, etapp 3b, skissen Tillagg.dc.html):
// alla stationer utöver premien i urvalet, per del, enhet och typ, med antal,
// pris per år, intäkt per år, fakturerat, inköp och återbetalning, och flödet
// utsättning → beslut → glappfaktura → årsfaktura. Bara läsning; obeslutade
// leder till befintliga Besluta tillägg.

import { formatPayback } from '../../../../../shared/marginEngine'
import { contractDisplayName } from '../../../../../hooks/useCustomerRecord'
import { antal, kr, partLabel } from './agreement'
import { findContract, type Scope, type TreeModel } from './selection'
import { summarizeAddons, type AddonGroupKey, type AddonStation } from './tillagg'
import type { AddonData } from './useKundkortData'
import { KORT, LANK } from './styles'
import { Paragraf, StatusPunkt, TomText } from './ui'

export interface TillaggUtfallProps {
  data: AddonData | null
  model: TreeModel
  scope: Scope
  unitName: (unitId: string) => string
  /** Nästa premieperiods start per avtal (årsfakturan där tilläggen följer med) */
  nextPeriodStart: (contractId: string) => string | null
  /** Öppna Besluta tillägg för avtalet och enheten */
  onDecide: (contractId: string | null, unitId: string | null) => void
}

export default function TillaggUtfall(p: TillaggUtfallProps) {
  const { model, scope } = p
  if (!p.data) {
    return (
      <div id="tillagg-och-utfall" className={KORT}>
        <Paragraf rubrik="Tillägg och utfall">
          <TomText>Hämtar tilläggen.</TomText>
        </Paragraf>
      </div>
    )
  }

  // Stationens avtal: tilläggsavtalet, annars avtalet enheten ligger i (om entydigt)
  const contractOf = (s: AddonStation): string | null => {
    if (s.contractId) return s.contractId
    const owners = model.contracts.filter((c) => c.units.some((u) => u.unitId === s.unitId) || (c.units.length === 0 && c.contract.customer_id === s.unitId))
    return owners.length === 1 ? owners[0].contract.id : null
  }
  const stations = p.data.stations
    .map((s) => ({ ...s, contractId: contractOf(s) }))
    .filter((s) => (!scope.contractIds || (!!s.contractId && scope.contractIds.has(s.contractId))) && (!scope.unitIds || scope.unitIds.has(s.unitId)))

  const multi = model.contracts.length > 1
  const contractIndex = new Map(model.contracts.map((c, i) => [c.contract.id, i]))
  const groupOf = (s: AddonStation): AddonGroupKey => {
    const tc = findContract(model, s.contractId)
    if (!tc) return { key: 'utan-avtal', label: 'Utan avtal', order: 99_000 }
    const ci = (contractIndex.get(tc.contract.id) ?? 0) * 1000
    const prefix = multi ? `${contractDisplayName(tc.contract)} · ` : ''
    if (tc.parts.length === 0) return { key: tc.contract.id, label: contractDisplayName(tc.contract), order: ci }
    const unit = tc.units.find((u) => u.unitId === s.unitId)
    const pi = tc.parts.findIndex((tp) => tp.part.id === unit?.partId)
    if (pi >= 0) return { key: `${tc.contract.id}|${tc.parts[pi].part.id}`, label: `${prefix}${partLabel(tc.parts[pi].part)}`, order: ci + pi }
    if (unit?.serviceMode === 'on_demand') return { key: `${tc.contract.id}|avrop`, label: `${prefix}Avrop`, order: ci + 900 }
    return { key: `${tc.contract.id}|utan`, label: `${prefix}Utan del`, order: ci + 950 }
  }

  const out = summarizeAddons({
    stations,
    coverage: p.data.coverage,
    money: p.data.money,
    groupOf,
    unitName: p.unitName,
    typeName: (id) => (id ? p.data!.typeNames.get(id) ?? 'Okänd typ' : 'Utan typ'),
  })

  const firstPending = stations.find((s) => s.billingModel !== 'per_round' && s.mode == null) ?? null
  const contractIdsInScope = [...new Set(stations.map((s) => s.contractId).filter((x): x is string => !!x))]
  const nextDates = [...new Set(contractIdsInScope.map((id) => p.nextPeriodStart(id)).filter((x): x is string => !!x))].sort()
  const units = new Set(out.groups.flatMap((g) => g.rows.map((r) => r.unitId)))

  const nyckeltal = [
    { etikett: 'Tilläggsstationer', varde: `${out.count} st`, not: out.count > 0 ? `på ${antal(units.size, 'enhet', 'enheter')}` : '' },
    { etikett: 'Intäkt per år', varde: kr(out.revenue), not: out.billed > 0 ? `${kr(out.billed)} fakturerat hittills` : 'inget fakturerat än' },
    { etikett: 'Inköp', varde: kr(out.cost), not: 'utrustning hos kunden' },
    {
      etikett: 'Återbetalt efter',
      varde: out.paybackYears != null ? formatPayback(out.paybackYears) : 'saknas',
      not: out.paybackYears != null ? 'därefter intäkt varje år' : 'inköp eller pris saknas',
    },
  ]

  const flode = [
    { steg: '1 · Utsatt av tekniker', antal: String(out.flow.placed), text: 'Markerad som tillägg per år eller per månad', ton: 'gra' as const },
    {
      steg: '2 · Att besluta',
      antal: String(out.flow.toDecide),
      text: out.flow.toDecide > 0 ? 'Väntar på pris och del från kontoret' : 'Inget att besluta',
      ton: out.flow.toDecide > 0 ? ('gul' as const) : ('gron' as const),
    },
    {
      steg: '3 · Glappfaktura',
      antal: out.flow.gapWaiting > 0 ? `${out.flow.gapWaiting} väntar` : String(out.flow.gapDone),
      text: out.flow.gapWaiting > 0 ? `${out.flow.gapDone} fakturerade, resten skapas vid nästa planering` : 'Från utsättningen till nästa avtalsår',
      ton: out.flow.gapWaiting > 0 ? ('gul' as const) : ('gron' as const),
    },
    {
      steg: '4 · I årsfakturan',
      antal: String(out.flow.separate),
      text: nextDates.length > 0 ? `Från ${nextDates[0]}, samma tillfälle som premien` : 'Samma tillfälle som premien',
      ton: 'gron' as const,
    },
  ]

  return (
    <div id="tillagg-och-utfall" className={KORT}>
      <Paragraf rubrik="Tillägg och utfall">
        <p className="text-sm text-slate-400 pb-3">Alla stationer utöver premien, var de står, vad de kostade och vad de ger per år.</p>

        {out.flow.placed === 0 && out.flow.perRound === 0 ? (
          <TomText>Inga tilläggsstationer i urvalet.</TomText>
        ) : (
          <div className="flex flex-col gap-5">
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {nyckeltal.map((n) => (
                <div key={n.etikett} className="rounded-xl bg-slate-950 border border-slate-800 p-3">
                  <dt className="text-xs text-slate-500">{n.etikett}</dt>
                  <dd className="text-lg font-semibold text-slate-50 tabular-nums">{n.varde}</dd>
                  <dd className="text-xs text-slate-400">{n.not}</dd>
                </div>
              ))}
            </dl>

            <section aria-label="Från utsättning till faktura" className="flex flex-col gap-2">
              <h4 className="text-sm font-semibold text-slate-200">Från utsättning till faktura</h4>
              <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {flode.map((f, i) => (
                  <li key={f.steg} className={`rounded-xl border p-3 flex flex-col gap-1 ${i === 3 ? 'border-[#20c58f]/60' : 'border-slate-700'}`}>
                    <span className="text-xs text-slate-400">{f.steg}</span>
                    <span className="text-lg font-semibold text-slate-50 tabular-nums">{f.antal}</span>
                    <StatusPunkt ton={f.ton}>{f.text}</StatusPunkt>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500">
                {out.flow.included > 0 && <span>{antal(out.flow.included, 'station', 'stationer')} inbakade i premien</span>}
                {out.flow.perRound > 0 && <span>{antal(out.flow.perRound, 'station', 'stationer')} debiteras per kontrollrunda</span>}
                {out.flow.toDecide > 0 && (
                  <button type="button" className={LANK} onClick={() => p.onDecide(firstPending?.contractId ?? null, firstPending?.unitId ?? null)}>
                    Besluta tillägg
                  </button>
                )}
              </div>
            </section>

            {out.groups.length > 0 && (
              <div className="overflow-x-auto -mx-1 px-1">
                <table className="w-full min-w-[46rem] text-sm">
                  <thead>
                    <tr className="text-xs text-slate-500 text-left">
                      <th className="font-normal py-2 pr-3">Enhet</th>
                      <th className="font-normal py-2 pr-3">Typ</th>
                      <th className="font-normal py-2 pr-3 text-right">Antal</th>
                      <th className="font-normal py-2 pr-3 text-right">Pris per år</th>
                      <th className="font-normal py-2 pr-3 text-right">Intäkt per år</th>
                      <th className="font-normal py-2 pr-3 text-right">Fakturerat</th>
                      <th className="font-normal py-2 pr-3 text-right">Inköp</th>
                      <th className="font-normal py-2 text-right">Återbetald</th>
                    </tr>
                  </thead>
                  {out.groups.map((g) => (
                    <tbody key={g.key}>
                      <tr className="border-t border-slate-700">
                        <th colSpan={4} scope="rowgroup" className="text-left py-2 pr-3 font-semibold text-slate-100">
                          {g.label}
                        </th>
                        <td colSpan={4} className="py-2 text-right text-slate-400 tabular-nums">
                          {g.count} st · {kr(g.revenue)} per år
                        </td>
                      </tr>
                      {g.rows.map((r) => {
                        const ater =
                          r.cost <= 0 ? null : r.billed >= r.cost ? 'ja' : r.revenue > 0 ? `efter ${formatPayback(r.cost / r.revenue)}` : 'aldrig'
                        return (
                          <tr key={`${r.unitId}|${r.typeName}`} className="border-t border-slate-800/70">
                            <td className="py-2 pr-3 text-slate-200">{r.unitName}</td>
                            <td className="py-2 pr-3 text-slate-300">
                              <span className="flex flex-col">
                                {r.typeName}
                                {r.toDecide > 0 && (
                                  <button type="button" className="text-left" onClick={() => p.onDecide(contractIdFor(stations, r.unitId), r.unitId)}>
                                    <StatusPunkt ton="gul">{r.toDecide} att besluta</StatusPunkt>
                                  </button>
                                )}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums text-slate-200">{r.count}</td>
                            <td className="py-2 pr-3 text-right tabular-nums text-slate-300">
                              {kr(r.price)}
                              {r.mixedPrice && <span className="block text-xs text-amber-400">olika priser</span>}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums text-slate-200">{kr(r.revenue)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{kr(r.billed)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{r.cost > 0 ? kr(r.cost) : 'saknas'}</td>
                            <td className="py-2 text-right">
                              {ater === 'ja' ? <StatusPunkt ton="gron">ja</StatusPunkt> : <span className="text-slate-400">{ater ?? ''}</span>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  ))}
                </table>
              </div>
            )}

            <p className="text-xs text-slate-500">
              Inköp ur stationens produkt. Fakturerat är skickade och betalda fakturor i portalen; fakturor gjorda direkt i Fortnox syns inte här. Arbetstiden för kontrollerna räknas mot premien, inte mot tilläggen.
            </p>
          </div>
        )}
      </Paragraf>
    </div>
  )
}

function contractIdFor(stations: AddonStation[], unitId: string): string | null {
  return stations.find((s) => s.unitId === unitId && s.mode == null)?.contractId ?? null
}
