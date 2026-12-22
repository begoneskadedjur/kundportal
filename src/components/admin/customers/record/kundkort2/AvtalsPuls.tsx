// src/components/admin/customers/record/kundkort2/AvtalsPuls.tsx
// Pulsen för avtalet i nya kundkortet (3.160.0): nästa faktura, besök,
// fakturerat, ärenden, marginal, tillägg över tid, stationer, att åtgärda,
// fakturaplan och dagar kvar till beslut. Samma innehåll och uträkningar som
// gamla panelens Puls-flik, i kundkortets stil som ett eget avsnitt.

import type { ReactNode } from 'react'
import {
  customerRowName,
  formatDateSv,
  formatKr,
  type RecordContract,
  type RecordCustomer,
} from '../../../../../hooks/useCustomerRecord'
import type { AddonBrick } from '../../../../../types/addonStations'
import { formatPayback, marginTone, paybackTone, toneTextClass, type MarginBreakdown } from '../../../../../shared/marginEngine'
import { formatMonthYearSv, type LedgerTotals } from '../../../../../shared/addonLedger'
import { formatHours } from '../../../../../shared/addonEconomics'
import type { useAddonLedger } from '../../../../../hooks/useAddonLedger'
import type { useContractFinancials } from '../../../../../hooks/useContractFinancials'
import { premiumSummary, type PremiumPlanEntry } from '../ContractPremiumSection'
import { termWatch } from '../ContractTermSection'
import type { ContractContent } from '../ContractContentSection'
import type { HistoryTab } from '../ContractHistoryModal'
import type { ContractFollowup } from '../contractFollowup'
import type { CompletenessResult, SettingsGroup } from '../contractCompleteness'
import { LANK } from './styles'
import { Icon } from '../../../../icons/Icon'
import { visaAttGora } from '../kundkort3/useAttGora'
import { Siffra, Siffror } from './ui'

const LANK_TEXT = 'text-[#20c58f] hover:text-[#5eead4] underline decoration-dotted'

function Ruta({ title, value, sub, tone, children }: { title: string; value?: ReactNode; sub?: ReactNode; tone?: 'warn'; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3 min-w-0">
      <div className="text-xs text-slate-400">{title}</div>
      {value !== undefined && (
        <div className={`mt-0.5 font-semibold tabular-nums ${tone === 'warn' ? 'text-amber-300 text-base' : 'text-slate-100 text-lg'}`}>{value}</div>
      )}
      {sub && <div className="text-sm text-slate-400 mt-0.5">{sub}</div>}
      {children}
    </div>
  )
}

const Small = ({ children }: { children: ReactNode }) => <small className="text-xs font-normal text-slate-400">{children}</small>

export interface AvtalsPulsProps {
  contract: RecordContract
  root: RecordCustomer
  customerById: Map<string, RecordCustomer>
  followup: ContractFollowup
  content: ContractContent
  ledger: ReturnType<typeof useAddonLedger>['ledger']
  fin: ReturnType<typeof useContractFinancials>
  completeness: CompletenessResult
  annualInForce: number | null
  planEntries: PremiumPlanEntry[]
  bricks: AddonBrick[]
  stationCount: { outdoor: number; indoor: number; addon: number } | null
  onOpenHistory: (tab: HistoryTab) => void
  onOpenGroup: (g: SettingsGroup) => void
  onLinkFortnox: (period: { periodStart: string; periodEnd: string; expectedSubtotal: number | null; kind?: string }) => void
  /**
   * Kundkort 3, Avtal och innehåll: marginal, täckningsbidrag, kontroller och
   * dagar till beslut som siffror, alla rutor bakom Visa hela pulsen
   */
  kompakt?: boolean
}

export default function AvtalsPuls(p: AvtalsPulsProps) {
  const { contract, followup, ledger, fin, completeness } = p
  const b = p.content.summary?.breakdown ?? null
  const parts = p.content.summary?.parts ?? null
  const settings = p.content.settings
  const ps = premiumSummary({ contract, annualInForce: p.annualInForce, planEntries: p.planEntries })
  const tw = termWatch(contract)
  const tone = b ? (b.labour_missing ? 'bad' : marginTone(b.headline_percent, settings)) : 'none'

  const marginal = (() => {
    if (!b) return null
    // Marginal i tre delar: premien mot sin arbetstid, tilläggen som resultat
    // över tid (ledgern), relationen som helhet. Se docs/marginal-premie-tillagg-plan.md
    const prem: MarginBreakdown = parts?.premium ?? b
    const tot: MarginBreakdown = parts?.total ?? b
    const lt: LedgerTotals | null = ledger?.totals ?? null
    const hasAddons = !!lt || !!parts?.addons
    const premTone = prem.labour_missing ? 'warn' : marginTone(prem.headline_percent, settings)
    const premShort = !prem.labour_missing && prem.contribution_ongoing < 0
    const pct = (v: number | null) => (v != null ? `${v.toFixed(1)} %` : '–')
    const signed = (v: number) => `${v >= 0 ? '+' : '−'}${formatKr(Math.abs(v))}`
    const resultCls = (v: number) => (v < 0 ? 'text-red-300' : 'text-emerald-300')
    const endTxt = ledger?.horizon.contractEnd ? new Date(ledger.horizon.contractEnd - 1).toISOString().slice(0, 10) : null
    const dt = 'text-slate-500'
    const dd = 'tabular-nums text-slate-200 text-right'
    return (
      <>
        <Ruta
          title={hasAddons ? 'Marginal' : b.headline_label}
          tone={prem.labour_missing ? 'warn' : premShort ? 'warn' : undefined}
          value={
            prem.labour_missing ? (
              prem.labour_warning === 'arbetstid för låg' ? 'Arbetstid för låg' : 'Arbetstid saknas'
            ) : hasAddons ? (
              <span className={toneTextClass(tone)}>{pct(tot.headline_percent)}</span>
            ) : (
              <span className={toneTextClass(tone)}>{pct(b.headline_percent)}</span>
            )
          }
        >
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-sm mt-2">
            {hasAddons ? (
              <>
                <dt className="text-slate-300 font-semibold pt-1">Premien</dt>
                <dd className={`tabular-nums text-right pt-1 ${prem.labour_missing ? 'text-amber-300' : toneTextClass(premTone)}`}>
                  {prem.labour_missing ? (prem.labour_warning ?? 'arbetstid saknas') : pct(prem.headline_percent)}
                </dd>
                <dt className={dt}>Årspremie</dt>
                <dd className={dd}>{formatKr(prem.revenue)}</dd>
                <dt className={dt}>Arbetstid och förbrukning</dt>
                <dd className={dd}>−{formatKr(prem.cost_ongoing)}</dd>
                <dt className={dt}>Täckningsbidrag per år</dt>
                <dd className={`tabular-nums text-right ${prem.contribution_ongoing < 0 ? 'text-red-300' : 'text-slate-100'}`}>{signed(prem.contribution_ongoing)}</dd>
                {premShort && (
                  <dd className="col-span-2 text-amber-300 text-xs pb-1">Premien täcker inte sin arbetstid.{tot.contribution_ongoing >= 0 ? ' Tilläggen bär avtalet.' : ''}</dd>
                )}

                <dt className="text-slate-300 font-semibold pt-2">Tillägg</dt>
                <dd className={`tabular-nums text-right pt-2 ${lt ? resultCls(lt.resultToEnd) : 'text-slate-200'}`}>
                  {lt ? `${signed(lt.resultToEnd)}${endTxt ? ` till ${endTxt}` : ''}` : pct(parts?.addons?.headline_percent ?? null)}
                </dd>
                {lt && (
                  <>
                    <dt className={dt}>Stationer</dt>
                    <dd className={dd}>
                      {lt.count} st{lt.removed > 0 ? `, ${lt.removed} borttagna` : ''}
                    </dd>
                    <dt className={dt}>Intäkt per år just nu</dt>
                    <dd className={dd}>{formatKr(lt.annualRunRate)}</dd>
                    <dt className={dt}>Fällor, engångs</dt>
                    <dd className={dd}>−{formatKr(lt.cost)}</dd>
                    {lt.labour && (
                      <>
                        <dt className={dt}>Arbetstid för att hantera tilläggen</dt>
                        <dd className={dd}>{formatHours(lt.labour.hours)} h/år</dd>
                        <dt className={`${dt} pl-2`}>Intäkt per år</dt>
                        <dd className={dd}>+{formatKr(lt.labour.annualRevenue)}</dd>
                        <dt className={`${dt} pl-2`}>Intern kostnad per år</dt>
                        <dd className={dd}>−{formatKr(lt.labour.annualCost)}</dd>
                      </>
                    )}
                    <dt className={dt}>Hittills</dt>
                    <dd className={`tabular-nums text-right ${resultCls(lt.resultToDate)}`}>{signed(lt.resultToDate)}</dd>
                    <dt className={dt}>Brytpunkt</dt>
                    <dd className={dd}>{formatMonthYearSv(lt.breakEvenAt)}</dd>
                    {lt.resultToOption != null && ledger?.horizon.optionEnd && (
                      <>
                        <dt className={dt}>Med option</dt>
                        <dd className={`tabular-nums text-right ${resultCls(lt.resultToOption)}`}>{signed(lt.resultToOption)}</dd>
                      </>
                    )}
                    {lt.priceMissing > 0 && <dd className="col-span-2 text-amber-300 text-xs">{lt.priceMissing} stationer saknar årspris</dd>}
                  </>
                )}

                <dt className="text-slate-300 font-semibold pt-2">Avtalsrelationen</dt>
                <dd className={`tabular-nums text-right pt-2 ${toneTextClass(tone)}`}>{tot.labour_missing ? '–' : pct(tot.headline_percent)}</dd>
                <dt className={dt}>Avtalsvärde per år</dt>
                <dd className={dd}>{formatKr(tot.revenue)}</dd>
                <dt className={dt}>Täckningsbidrag per år</dt>
                <dd className="tabular-nums text-slate-100 text-right">{signed(tot.contribution_ongoing)}</dd>
                {tot.cost_durable > 0 && (
                  <>
                    <dt className={dt}>Återbetald efter</dt>
                    <dd className={`tabular-nums text-right ${paybackTone(tot, settings) === 'bad' ? 'text-red-300' : 'text-slate-200'}`}>
                      {tot.payback_never ? 'aldrig med nuvarande kostnad' : formatPayback(tot.payback_years)}
                    </dd>
                    <dt className={dt}>Marginal år 1</dt>
                    <dd className="tabular-nums text-slate-400 text-right">{pct(tot.margin_percent_year1)}</dd>
                    {tot.margin_percent_3y != null && (
                      <>
                        <dt className={dt}>Över tre år</dt>
                        <dd className="tabular-nums text-slate-400 text-right">{pct(tot.margin_percent_3y)}</dd>
                      </>
                    )}
                  </>
                )}
                {parts && parts.unallocated_cost > 0 && (
                  <dd className="col-span-2 text-slate-500 text-xs pt-1">Omappade artiklar {formatKr(parts.unallocated_cost)} ligger på premien.</dd>
                )}
              </>
            ) : (
              <>
                <dt className={dt}>Avtalsvärde per år</dt>
                <dd className={dd}>{formatKr(b.revenue)}</dd>
                <dt className={dt}>Löpande kostnad</dt>
                <dd className={dd}>−{formatKr(b.cost_ongoing)}</dd>
                <dt className={dt}>Täckningsbidrag per år</dt>
                <dd className="tabular-nums text-slate-100 text-right">{formatKr(b.contribution_ongoing)}</dd>
                {b.cost_durable > 0 && (
                  <>
                    <dt className={dt}>Varaktig utrustning, engångs</dt>
                    <dd className={dd}>−{formatKr(b.cost_durable)}</dd>
                    <dt className={dt}>Återbetald efter</dt>
                    <dd className={`tabular-nums text-right ${paybackTone(b, settings) === 'bad' ? 'text-red-300' : 'text-slate-200'}`}>
                      {b.payback_never ? 'aldrig med nuvarande kostnad' : formatPayback(b.payback_years)}
                    </dd>
                    <dt className={dt}>Marginal år 1</dt>
                    <dd className="tabular-nums text-slate-400 text-right">{pct(b.margin_percent_year1)}</dd>
                    {b.margin_percent_3y != null && (
                      <>
                        <dt className={dt}>Över tre år</dt>
                        <dd className="tabular-nums text-slate-400 text-right">{pct(b.margin_percent_3y)}</dd>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </dl>
        </Ruta>
        {ledger && ledger.byType.length > 0 && (
          <Ruta title="Tillägg över tid" value={<span className={resultCls(ledger.totals.resultToEnd)}>{signed(ledger.totals.resultToEnd)}</span>}>
            <div className="overflow-x-auto">
              <table className="w-full text-xs mt-2 tabular-nums">
                <thead>
                  <tr className="text-slate-500 text-left">
                    <th className="font-normal pb-1">Typ</th>
                    <th className="font-normal pb-1 text-right">Hittills</th>
                    <th className="font-normal pb-1 text-right">{endTxt ? 'Till slut' : 'Vid slut'}</th>
                    <th className="font-normal pb-1 text-right">Bryt</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.byType.map((g) => (
                    <tr key={g.stationTypeName} className="border-t border-slate-800">
                      <td className="py-1 text-slate-300">
                        {g.stationTypeName}
                        <span className="text-slate-500"> {g.totals.count} st{g.totals.removed > 0 ? `, ${g.totals.removed} borttagna` : ''}</span>
                      </td>
                      <td className={`py-1 text-right ${resultCls(g.totals.resultToDate)}`}>{signed(g.totals.resultToDate)}</td>
                      <td className={`py-1 text-right ${resultCls(g.totals.resultToEnd)}`}>{signed(g.totals.resultToEnd)}</td>
                      <td className="py-1 text-right text-slate-300">{formatMonthYearSv(g.totals.breakEvenAt)}</td>
                    </tr>
                  ))}
                  {ledger.totals.labour && (
                    <tr className="border-t border-slate-800">
                      <td className="py-1 text-slate-300">
                        Arbetstid för att hantera tilläggen
                        <span className="text-slate-500"> {formatHours(ledger.totals.labour.hours)} h/år</span>
                      </td>
                      <td className={`py-1 text-right ${resultCls(ledger.totals.labour.resultToDate)}`}>{signed(ledger.totals.labour.resultToDate)}</td>
                      <td className={`py-1 text-right ${resultCls(ledger.totals.labour.resultToEnd)}`}>{signed(ledger.totals.labour.resultToEnd)}</td>
                      <td className="py-1 text-right text-slate-500">löpande</td>
                    </tr>
                  )}
                  <tr className="border-t border-slate-700">
                    <td className="py-1 text-slate-200 font-semibold">Tilläggen totalt</td>
                    <td className={`py-1 text-right ${resultCls(ledger.totals.resultToDate)}`}>{signed(ledger.totals.resultToDate)}</td>
                    <td className={`py-1 text-right ${resultCls(ledger.totals.resultToEnd)}`}>{signed(ledger.totals.resultToEnd)}</td>
                    <td className="py-1 text-right text-slate-300">{formatMonthYearSv(ledger.totals.breakEvenAt)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Ruta>
        )}
      </>
    )
  })()

  const rutor = (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
      <Ruta
        title="Nästa faktura"
        value={ps.paused ? (ps.pausedUntil ? `pausad till ${ps.pausedUntil}` : 'pausad') : ps.nextLabel ? formatDateSv(ps.nextLabel.date) : 'ingen planerad'}
        sub={
          ps.nextLabel ? (
            <>
              {ps.nextLabel.text}
              {ps.nextEquipment && (
                <>
                  <br />
                  Tillägg {formatDateSv(ps.nextEquipment.periodStart)} · {formatKr(ps.nextEquipment.subtotal)}
                  {ps.nextEquipment.kind === 'equipment_monthly' ? '/mån' : '/år'}
                </>
              )}
            </>
          ) : ps.frequencyLabel ? (
            ps.frequencyLabel
          ) : (
            'Sätt frekvens under Fakturering'
          )
        }
      />
      <Ruta
        title="Besök"
        value={
          <>
            {followup.visitsDone} <Small>utförda</Small>
            {followup.visitsBooked > 0 && (
              <>
                {' '}· {followup.visitsBooked} <Small>bokade</Small>
              </>
            )}
          </>
        }
        sub={
          <>
            {followup.nextVisit ? (
              <>
                Nästa <b className="text-slate-100 font-medium">{formatDateSv(followup.nextVisit.scheduled_at)}</b> ·{' '}
                {customerRowName(p.customerById.get(followup.nextVisit.customer_id) ?? p.root)}
              </>
            ) : (
              'Inget bokat'
            )}
            {' · '}
            <button type="button" onClick={() => p.onOpenHistory('besok')} className={LANK_TEXT}>
              historik
            </button>
          </>
        }
      />
      {fin && fin.invoice_count > 0 && (
        <Ruta
          title="Fakturerat"
          value={
            <>
              {formatKr(fin.invoiced)}
              <Small>
                {' '}
                · {fin.invoice_count} faktur{fin.invoice_count === 1 ? 'a' : 'or'}
              </Small>
            </>
          }
        >
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-sm mt-2">
            <dt className="text-slate-500">Betalt</dt>
            <dd className="tabular-nums text-slate-200 text-right">{formatKr(fin.paid)}</dd>
            <dt className="text-slate-500">Utestående</dt>
            <dd className={`tabular-nums text-right ${fin.outstanding > 0 ? 'text-amber-300' : 'text-slate-200'}`}>{formatKr(fin.outstanding)}</dd>
            {fin.premium_next && (
              <>
                <dt className="text-slate-500">Nästa premiesteg</dt>
                <dd className="tabular-nums text-slate-200 text-right">
                  {fin.premium_next.effective_from} · {formatKr(Number(fin.premium_next.annual_value))}
                </dd>
              </>
            )}
          </dl>
        </Ruta>
      )}
      <Ruta
        title="Ärenden"
        value={
          <>
            {followup.casesDone} <Small>utförda</Small>
            {followup.casesOpen > 0 && (
              <>
                {' '}· <span className="text-amber-300">{followup.casesOpen}</span> <Small>öppna</Small>
              </>
            )}
          </>
        }
        sub={
          <button type="button" onClick={() => p.onOpenHistory('arenden')} className={LANK_TEXT}>
            visa ärenden
          </button>
        }
      />
      {marginal}
      <Ruta
        title="Stationer"
        value={
          p.stationCount && p.stationCount.outdoor + p.stationCount.indoor > 0 ? (
            <>
              {p.stationCount.outdoor + p.stationCount.indoor} <Small>utplacerade</Small>
            </>
          ) : (
            'inga'
          )
        }
        sub={
          p.stationCount ? (
            <>
              {p.stationCount.outdoor} ute · {p.stationCount.indoor} inne
              {p.stationCount.addon > 0 ? ` · ${p.stationCount.addon} tillägg` : ''}
              {p.bricks.length > 0 ? ` · ${p.bricks.reduce((s, x) => s + x.count, 0)} väntar på beslut` : ''}
            </>
          ) : undefined
        }
      />
      {(completeness.missing.length > 0 || completeness.warnings.length > 0) && (
        <Ruta title={`Att åtgärda · ${completeness.missing.length + completeness.warnings.length}`}>
          {/* Kundkort 3, etapp 5: punkterna står i Att göra på Översikt, inte som egen lista här */}
          <p className="mt-1 text-sm text-slate-400">Det som saknas i avtalet står i Att göra på Översikt, ihop med kundens övriga uppgifter.</p>
          <button type="button" onClick={visaAttGora} className={`${LANK} gap-1`}>
            Visa i Att göra
            <Icon name="allman.chevron" size={16} />
          </button>
        </Ruta>
      )}
      {p.planEntries.length > 0 && (
        <Ruta title="Fakturaplan">
          <ul className="mt-1.5 space-y-1.5 text-sm">
            {p.planEntries
              .filter((e) => e.action !== 'delete')
              .slice(0, 8)
              .map((e) => (
                <li key={`${e.kind ?? 'premium'}|${e.periodStart}`} className="flex flex-wrap items-center gap-x-2">
                  <span className="tabular-nums text-slate-300">
                    {formatDateSv(e.periodStart)} till {formatDateSv(e.periodEnd)}
                  </span>
                  <span className="text-slate-500">{e.kind === 'equipment' || e.kind === 'equipment_monthly' ? 'tillägg' : ''}</span>
                  <span className="ml-auto tabular-nums text-slate-200">{formatKr(e.subtotal)}</span>
                  {e.action === 'uncovered' ? (
                    <button
                      type="button"
                      onClick={() => p.onLinkFortnox({ periodStart: e.periodStart, periodEnd: e.periodEnd, expectedSubtotal: e.subtotal || null, kind: e.kind })}
                      className="text-xs text-amber-300 underline decoration-dotted"
                    >
                      koppla Fortnox
                    </button>
                  ) : (
                    <span className="text-xs text-slate-500">{e.existingStatus === 'paid' ? 'betald' : e.existingStatus ? e.existingStatus : 'planerad'}</span>
                  )}
                </li>
              ))}
          </ul>
        </Ruta>
      )}
      {tw.decisionDate && (
        <Ruta
          title={tw.decisionKind}
          tone={tw.urgent ? 'warn' : undefined}
          value={tw.daysLeft !== null ? (tw.daysLeft < 0 ? 'passerat' : tw.daysLeft === 0 ? 'i dag' : `${tw.daysLeft} dagar`) : formatDateSv(tw.decisionDate)}
          sub={
            <>
              {formatDateSv(tw.decisionDate)}
              {tw.remindDate ? ` · påminnelse ${formatDateSv(tw.remindDate)}` : ''}
            </>
          }
        />
      )}
    </div>
  )
  if (!p.kompakt) return rutor

  // Kompakt (kundkort 3, Avtal och innehåll): fyra siffror, resten bakom Visa hela pulsen
  const prem: MarginBreakdown | null = parts?.premium ?? b
  const premTon = prem ? (prem.labour_missing ? 'warn' : marginTone(prem.headline_percent, settings)) : 'none'
  const planerade = followup.units.filter((u) => u.serviceMode === 'inspection').reduce((s, u) => s + (u.visitsPerYear ?? 0), 0)
  const utforda = followup.units.reduce((s, u) => s + u.doneThisYear, 0)
  const tillBeslut = tw.decisionKind === 'Beslut om option' ? 'Till besked om option' : `Till ${tw.decisionKind.toLowerCase()}`
  return (
    <div>
      <Siffror min={150}>
        <Siffra
          varde={!prem ? '–' : prem.labour_missing ? (prem.labour_warning === 'arbetstid för låg' ? 'Låg arbetstid' : 'Arbetstid saknas') : prem.headline_percent != null ? `${Math.round(prem.headline_percent)} %` : '–'}
          etikett="Marginal"
          not={!prem ? 'räknas när innehållet finns' : 'premien mot interna kostnader'}
          ton={premTon === 'bad' ? 'rod' : premTon === 'warn' ? 'gul' : prem ? 'neutral' : 'tom'}
        />
        <Siffra
          varde={prem && !prem.labour_missing ? formatKr(prem.contribution_ongoing) : '–'}
          etikett="Täckningsbidrag per år"
          ton={prem && !prem.labour_missing ? (prem.contribution_ongoing < 0 ? 'rod' : 'neutral') : 'tom'}
        />
        <Siffra
          varde={planerade > 0 ? `${utforda} av ${planerade}` : String(followup.visitsDone)}
          etikett="Kontroller utförda"
          not={`avtalsåret ${followup.contractYear}`}
        />
        {tw.decisionDate && tw.daysLeft !== null ? (
          <Siffra
            varde={tw.daysLeft < 0 ? 'passerat' : tw.daysLeft === 0 ? 'i dag' : `${tw.daysLeft} dagar`}
            etikett={tillBeslut}
            not={formatDateSv(tw.decisionDate)}
            ton={tw.urgent ? 'gul' : 'neutral'}
          />
        ) : (
          <Siffra varde="–" etikett="Inget beslutsdatum" not="löper tills vidare" ton="tom" />
        )}
      </Siffror>
      <details className="group mt-4">
        <summary className="list-none cursor-pointer inline-flex items-center gap-1 min-h-[44px] text-sm font-medium text-[#20c58f] hover:text-[#5eead4] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] [&::-webkit-details-marker]:hidden">
          <Icon name="allman.chevron" size={16} className="transition-transform group-open:rotate-90" />
          Visa hela pulsen
          <span className="text-slate-500 font-normal">· nästa faktura, besök, ärenden, marginal och stationer</span>
        </summary>
        <div className="pt-2">{rutor}</div>
      </details>
    </div>
  )
}
