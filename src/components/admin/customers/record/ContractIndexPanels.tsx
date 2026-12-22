// src/components/admin/customers/record/ContractIndexPanels.tsx
// Prisjustering och Korrigera pris i avtalskartan (2026-12-01).
//
// Pappret läser, panelen styr: § 6 visar läget ("följer AKI · avisering av")
// och nästa indexering i premietrappan, inställningspanelens grupp Fakturering
// har blocken "Korrigera pris" och "Prisjustering". All data går via
// ContractIndexService; reglerna bor i src/shared/contractIndexation.ts.
//
// Korrigera pris: bara administratörer (useAuth().isAdmin, samma regel som
// ContractIndexService.currentActor). Bekräftelsen visar texten ur
// correctionConfirmation och utkasten som räknas om; först "Bekräfta" skriver.
// Prisjusteringens inställningar får admin och koordinator spara.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { Icon } from '../../../icons/Icon'
import DateField from '../../../ui/DateField'
import { useAuth } from '../../../../contexts/AuthContext'
import {
  ContractIndexService,
  type ContractIndexStatus,
  type CorrectionConfirmation,
} from '../../../../services/contractIndexService'
import {
  comparisonMonths,
  formatIndexPercent,
  formatKr,
  INDEX_MODE_LABEL,
  indexModeKey,
  monthName,
  monthText,
  validateIndexSettings,
  type ContractIndexSettings,
  type IndexMode,
} from '../../../../shared/contractIndexation'
import type { IndexSeriesKey } from '../../../../shared/indexSeries'
import { anchorDayText } from '../../../../shared/contractReview'
import { todayKey } from '../../../../utils/contractLifecycle'
import type { CustomerRecordData, RecordContract } from '../../../../hooks/useCustomerRecord'
import { PANEL_INPUT_CLASS } from './paperInk'
import { toastWithDraftSync } from './draftSyncFeedback'
import { InfoTip, MedTips, StatusPunkt } from './kundkort2/ui'
import { AVTAL_HJALP } from './kundkort2/installningarHjalp'

type PremiumEvent = CustomerRecordData['premiumEvents'][number]

const PRIMARY_BTN =
  'inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-md bg-[#20c58f] text-[#fff] font-semibold hover:brightness-110 disabled:opacity-50'
const SECONDARY_BTN =
  'inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-md border border-slate-600 text-slate-200 hover:border-[#20c58f] disabled:opacity-50'

function H6({ children, hjalp }: { children: React.ReactNode; hjalp?: string }) {
  return (
    <div className="mb-1.5">
      <MedTips hjalp={hjalp} etikett={typeof children === 'string' ? children : undefined}>
        <div className="text-[11px] font-semibold text-slate-300">{children}</div>
      </MedTips>
    </div>
  )
}

function Label({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="block text-[11px] text-slate-500 mb-1">
      {children}
    </label>
  )
}

// ---------------------------------------------------------------------------
// Läget per avtal (delas av pappret och panelen)

const INDEX_CHANGED_EVENT = 'contract-index-changed'

/** Säg till kartan att avtalets prisjustering ändrats (läses om på pappret och i panelen). */
export function notifyIndexChanged(contractId: string) {
  window.dispatchEvent(new CustomEvent(INDEX_CHANGED_EVENT, { detail: contractId }))
}

/** Signatur för omläsning: trappan och fälten avtalsdagen räknas ur. */
export function indexStatusSignal(contract: RecordContract, events: ReadonlyArray<PremiumEvent>): string {
  const c = contract as RecordContract & { billing_anchor_mode?: string | null }
  return [
    c.contract_start_date ?? '',
    c.billing_frequency ?? '',
    c.billing_anchor_month ?? '',
    c.billing_anchor_mode ?? '',
    c.annual_value ?? '',
    ...events.map((e) => `${e.id}:${e.effective_from}:${e.annual_value}:${e.event_type}`),
  ].join('|')
}

/** getIndexationStatus för avtalet, läses om när signalen ändras eller notifyIndexChanged anropas. */
export function useContractIndexStatus(contractId: string, signal: string): ContractIndexStatus | null {
  const [status, setStatus] = useState<ContractIndexStatus | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === contractId) setTick((t) => t + 1)
    }
    window.addEventListener(INDEX_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(INDEX_CHANGED_EVENT, onChange)
  }, [contractId])
  useEffect(() => {
    let cancelled = false
    ContractIndexService.getIndexationStatus(contractId)
      .then((s) => {
        if (!cancelled) setStatus(s)
      })
      .catch((err) => console.warn('[Avtalskarta] Prisjusteringen kunde inte läsas:', err))
    return () => {
      cancelled = true
    }
  }, [contractId, signal, tick])
  return status
}

/** "följer AKI · avisering av", "manuellt · avisering på", "justeras inte", "ej bestämt" */
export function indexPaperText(settings: ContractIndexSettings): string {
  const label = INDEX_MODE_LABEL[indexModeKey(settings.index_mode)]
  const mode = label.charAt(0).toLowerCase() + label.slice(1)
  if (settings.index_mode === 'aki' || settings.index_mode === 'manual') {
    return `${mode} · avisering ${settings.index_notify ? 'på' : 'av'}`
  }
  return mode
}

const parseAmount = (s: string): number => Number(s.replace(/\s/g, '').replace(',', '.'))

// ---------------------------------------------------------------------------
// Korrigera pris

export function ContractPriceCorrection({
  contract,
  premiumEvents,
  annualInForce,
  archived,
  onCorrected,
}: {
  contract: RecordContract
  premiumEvents: PremiumEvent[]
  annualInForce: number | null
  archived: boolean
  /** Efter en korrigering: läs om kartan och fakturaplanen */
  onCorrected?: () => void | Promise<void>
}) {
  const { isAdmin } = useAuth()
  // Förval: avtalets start när trappan bara har startpunkten, annars i dag
  const defaultDate = () => (premiumEvents.length <= 1 && contract.contract_start_date ? contract.contract_start_date.slice(0, 10) : todayKey())
  const [price, setPrice] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [confirmation, setConfirmation] = useState<CorrectionConfirmation | null>(null)
  const [busy, setBusy] = useState<'preview' | 'save' | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Nytt papper i panelen: börja om
  useEffect(() => {
    setPrice('')
    setDate(defaultDate())
    setConfirmation(null)
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contract.id])

  const value = parseAmount(price)
  const valid = price.trim() !== '' && Number.isFinite(value) && value > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date)
  const canEdit = isAdmin && !archived

  const review = async () => {
    if (!valid) {
      setError('Ange ett pris över noll och datumet som ÅÅÅÅ-MM-DD.')
      return
    }
    setError(null)
    setBusy('preview')
    try {
      setConfirmation(await ContractIndexService.correctionConfirmation(contract.id, value, date))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte räkna fram korrigeringen')
    } finally {
      setBusy(null)
    }
  }

  const confirm = async () => {
    if (!confirmation) return
    setBusy('save')
    try {
      const r = await ContractIndexService.correctPrice({ contractId: contract.id, annualValue: value, effectiveFrom: date })
      // Omräkningen (ContractDraftSync): antal omräknade, handändrade som lämnades, fel som egna rutor
      const parts = [
        `Årspremien är ${formatKr(confirmation.preview.newAnnual)}/år från ${date}.`,
        r.replacedAutoIndex ? 'Indexeringen samma dag ersattes av korrigeringen.' : '',
        r.recalculated.skippedLocked > 0 ? `${r.recalculated.skippedLocked} låsta fakturor rördes inte.` : '',
      ].filter(Boolean)
      toastWithDraftSync(parts.join(' '), r.recalculated)
      setConfirmation(null)
      setPrice('')
      notifyIndexChanged(contract.id)
      await onCorrected?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte korrigera priset')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <H6 hjalp={AVTAL_HJALP.korrigeraPris}>Korrigera pris</H6>
      <div className="text-[12px] text-slate-400">
        Årspremie idag{' '}
        <b className="text-white tabular-nums">{annualInForce ? `${formatKr(annualInForce)}/år` : 'ej satt'}</b>
      </div>

      {canEdit && (
        <>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <div>
              <Label htmlFor={`correct-price-${contract.id}`}>Nytt pris (kr/år)</Label>
              <input
                id={`correct-price-${contract.id}`}
                className={`${PANEL_INPUT_CLASS} tabular-nums`}
                inputMode="numeric"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value)
                  setConfirmation(null)
                }}
                placeholder={annualInForce ? String(Math.round(annualInForce)) : 'kr/år'}
                disabled={busy !== null}
              />
            </div>
            <div>
              <Label htmlFor={`correct-date-${contract.id}`}>Gäller från</Label>
              <DateField
                id={`correct-date-${contract.id}`}
                className={`${PANEL_INPUT_CLASS} pl-7`}
                value={date}
                onChange={(d) => {
                  setDate(d)
                  setConfirmation(null)
                }}
                disabled={busy !== null}
              />
            </div>
          </div>

          {error && <div className="mt-2 text-[11.5px] text-amber-300">{error}</div>}

          {!confirmation ? (
            <div className="mt-2.5">
              <button type="button" className={SECONDARY_BTN} disabled={!valid || busy !== null} onClick={() => void review()}>
                {busy === 'preview' && <Loader2 className="w-3 h-3 animate-spin" />}
                Korrigera pris
              </button>
            </div>
          ) : (
            <div className="mt-2.5 rounded-lg border border-slate-700 bg-slate-800/30 p-3 space-y-2.5">
              <p className="text-[12px] text-slate-300 leading-relaxed">
                <b className="text-white">Bekräfta korrigeringen.</b> {confirmation.preview.confirmText}
              </p>
              {confirmation.affectedDrafts.length > 0 ? (
                <div className="text-[11.5px] text-slate-400">
                  <div className="mb-1">Utkast som räknas om</div>
                  <ul className="space-y-0.5">
                    {confirmation.affectedDrafts.map((d) => (
                      <li key={d.id} className="flex items-baseline gap-2 tabular-nums text-slate-300">
                        <span className="text-white">{d.invoice_number || 'Utkast'}</span>
                        <span className="min-w-0 flex-1 truncate">
                          {d.billing_period_start && d.billing_period_end ? `${d.billing_period_start} till ${d.billing_period_end}` : ''}
                          {d.is_consolidated ? ' · samlad' : ''}
                        </span>
                        <span>{formatKr(d.subtotal)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="text-[11.5px] text-slate-400">Inga utkast finns att räkna om.</div>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" className={SECONDARY_BTN} disabled={busy !== null} onClick={() => setConfirmation(null)}>
                  Avbryt
                </button>
                <button type="button" className={PRIMARY_BTN} disabled={busy !== null} onClick={() => void confirm()}>
                  {busy === 'save' && <Loader2 className="w-3 h-3 animate-spin" />}
                  Bekräfta
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <div className="mt-2 flex items-center gap-1.5 text-[11.5px] text-slate-500">
        <Icon name="allman.las" size={16} />
        Bara administratörer kan korrigera priset.
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Prisjustering

const MODE_CHOICES: Array<{ value: IndexMode; label: string; text: string }> = [
  { value: 'none', label: INDEX_MODE_LABEL.none, text: 'Fast pris under hela avtalet.' },
  { value: 'manual', label: INDEX_MODE_LABEL.manual, text: 'Nytt pris sätts för hand inför avtalsdagen.' },
  { value: 'aki', label: INDEX_MODE_LABEL.aki, text: 'Premien räknas upp en gång per år på avtalsdagen efter vald indexserie, inom gränserna.' },
]

/** "AKI arbetare, näringsgren N" -> "Arbetare, näringsgren N" */
const seriesChoiceLabel = (short: string) => {
  const s = short.replace(/^AKI\s+/, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Det sparade talet med decimalkomma, oavrundat så att fältet inte ser ändrat ut */
const percentText = (n: number | null) => (n == null ? '' : String(n).replace('.', ','))
/** Tomt fält = ingen gräns (null), annars talet (NaN när det inte går att läsa) */
const parsePercent = (s: string): number | null => (s.trim() === '' ? null : Number(s.trim().replace(',', '.')))

interface Draft {
  mode: IndexMode | null
  series: IndexSeriesKey | null
  floor: string
  cap: string
  notify: boolean
}

const draftOf = (s: ContractIndexSettings): Draft => ({
  mode: s.index_mode,
  series: s.index_series,
  floor: percentText(s.index_floor_percent),
  cap: percentText(s.index_cap_percent),
  notify: s.index_notify,
})

export function ContractIndexSettingsPanel({
  contract,
  status,
  archived,
  onSaved,
  kundkort = false,
  knappar,
}: {
  contract: RecordContract
  status: ContractIndexStatus | null
  archived: boolean
  /** Efter sparning när ett indexsteg lades in eller utkast räknades om: läs om kartan */
  onSaved?: () => void | Promise<void>
  /**
   * Kundkort 3 (Priser och prislista): lägena som valbara rader med en rad
   * förklaring, ingen egen rubrik (avsnittet har den) och Ej bestämt som
   * gul statuspunkt. Samma fält, samma sparning.
   */
  kundkort?: boolean
  /** Fler knappar i knappraden (Indexera alla kundens avtal) */
  knappar?: ReactNode
}) {
  const { isAdmin, isKoordinator } = useAuth()
  const canEdit = (isAdmin || isKoordinator) && !archived
  const saved = status?.settings ?? null
  const savedKey = saved ? JSON.stringify(saved) : ''
  const [draft, setDraft] = useState<Draft | null>(saved ? draftOf(saved) : null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setDraft(saved ? draftOf(saved) : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey, contract.id])

  const series = useMemo(() => ContractIndexService.seriesOptions(), [])

  if (!status || !saved || !draft) {
    return (
      <div>
        {!kundkort && <H6>Prisjustering</H6>}
        <div className="flex items-center gap-1.5 text-[12px] text-slate-500">
          <Loader2 className="w-3 h-3 animate-spin" /> Läser prisjusteringen
        </div>
      </div>
    )
  }

  const patch = {
    index_mode: draft.mode,
    index_series: draft.series,
    index_floor_percent: parsePercent(draft.floor),
    index_cap_percent: parsePercent(draft.cap),
    index_notify: draft.notify,
  }
  const errors = validateIndexSettings(patch)
  const dirty =
    patch.index_mode !== saved.index_mode ||
    patch.index_series !== saved.index_series ||
    patch.index_notify !== saved.index_notify ||
    !Object.is(patch.index_floor_percent, saved.index_floor_percent) ||
    !Object.is(patch.index_cap_percent, saved.index_cap_percent)

  const nextDay = status.nextContractDay
  const comparison = nextDay ? comparisonMonths(nextDay) : null
  // Texten under rutan: tjänstens när inget är ändrat, annars samma formulering för utkastet
  const nextText = !dirty
    ? status.nextText
    : nextDay && comparison && draft.mode === 'aki'
      ? `Nästa justering ${nextDay}, räknas på AKI ${monthText(comparison.from)} till ${monthText(comparison.to)} och på priset som gäller då.`
      : nextDay && draft.mode === 'manual'
        ? `Nästa justering ${nextDay}, nytt pris sätts manuellt.`
        : null

  const set = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d))

  const save = async () => {
    if (errors.length > 0) return
    setSaving(true)
    try {
      const { settings: after, sync } = await ContractIndexService.saveSettingsWithSync(contract.id, {
        ...patch,
        // Serien skrivs bara när avtalet följer AKI och ingen är vald: förvalet blir synligt
        index_series: patch.index_mode === 'aki' ? (patch.index_series ?? series[0]?.key ?? null) : patch.index_series,
      })
      // Indexsteget som lades in direkt (avtalsdagen i fönstret): procenten ur läget efteråt
      const inserted = (sync?.indexSteps ?? []).filter((s) => s.inserted && s.contractId === contract.id && s.contractDay)
      const stepTexts: string[] = []
      if (inserted.length > 0) {
        const fresh = await ContractIndexService.getIndexationStatus(contract.id).catch(() => null)
        for (const s of inserted) {
          const res = [fresh?.current, fresh?.next].find((r) => r?.contractDay === s.contractDay)
          const pct = res?.percent
          stepTexts.push(
            pct != null
              ? `Indexsteget för ${s.contractDay} lades in: ${pct > 0 ? '+' : ''}${formatIndexPercent(pct)} %.`
              : `Indexsteget för ${s.contractDay} lades in.`
          )
        }
      }
      toastWithDraftSync([`Prisjusteringen sparad: ${indexPaperText(after)}.`, ...stepTexts].join(' '), sync)
      notifyIndexChanged(contract.id)
      // Trappan och planen kan ha ändrats: läs om pappret
      if (sync && (inserted.length > 0 || sync.updatedIds.length > 0)) await onSaved?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara prisjusteringen')
    } finally {
      setSaving(false)
    }
  }

  const aki = draft.mode === 'aki'
  const showNotify = draft.mode === 'aki' || draft.mode === 'manual'
  const seriesValue = draft.series ?? status.series

  return (
    <div>
      {!kundkort && <H6 hjalp={AVTAL_HJALP.prisjustering}>Prisjustering</H6>}
      {kundkort ? (
        <fieldset className="space-y-2">
          <legend className="sr-only">Prisjustering</legend>
          {MODE_CHOICES.map((m) => {
            const vald = draft.mode === m.value
            return (
              <label
                key={m.value}
                className={`flex items-start gap-3 rounded-xl border px-4 py-2.5 min-h-[48px] transition-colors ${canEdit ? 'cursor-pointer hover:bg-slate-800/40' : ''} ${
                  vald ? 'border-[#20c58f]/60 bg-[#20c58f]/5' : 'border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name={`index-mode-${contract.id}`}
                  checked={vald}
                  disabled={!canEdit || saving}
                  onChange={() => set({ mode: m.value })}
                  className="mt-1 text-[#20c58f] focus:ring-[#20c58f]"
                />
                <span className="min-w-0">
                  <span className="block text-sm text-slate-100">{m.label}</span>
                  <span className="block text-xs text-slate-400">{m.text}</span>
                </span>
              </label>
            )
          })}
          {draft.mode == null && (
            <p className="text-sm">
              <StatusPunkt ton="gul">Ej bestämt för avtalet. Välj ett läge så vet nästa person vad som gäller.</StatusPunkt>
            </p>
          )}
        </fieldset>
      ) : canEdit ? (
        <fieldset className="space-y-1">
          <legend className="sr-only">Prisjustering</legend>
          {MODE_CHOICES.map((m) => (
            <label key={m.value} className="flex items-center gap-2 text-[12.5px] text-white cursor-pointer">
              <input
                type="radio"
                name={`index-mode-${contract.id}`}
                checked={draft.mode === m.value}
                disabled={saving}
                onChange={() => set({ mode: m.value })}
                className="text-[#20c58f] focus:ring-[#20c58f]"
              />
              {m.label}
            </label>
          ))}
          {draft.mode == null && <div className="text-[11px] text-slate-500">Ej bestämt för avtalet.</div>}
        </fieldset>
      ) : (
        <div className="text-[12.5px] text-white">{INDEX_MODE_LABEL[indexModeKey(saved.index_mode)]}</div>
      )}

      {aki && (
        <div className="mt-2 ml-6 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center text-[12px] text-slate-400">
          <MedTips hjalp={AVTAL_HJALP.serie} etikett="Serie">
            <label htmlFor={`index-series-${contract.id}`}>Serie</label>
          </MedTips>
          {canEdit ? (
            <select
              id={`index-series-${contract.id}`}
              className={PANEL_INPUT_CLASS}
              value={seriesValue}
              disabled={saving}
              onChange={(e) => set({ series: e.target.value as IndexSeriesKey })}
            >
              {series.map((s) => (
                <option key={s.key} value={s.key}>
                  {seriesChoiceLabel(s.short)}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-white">{seriesChoiceLabel(status.seriesLabel)}</span>
          )}

          <MedTips hjalp={AVTAL_HJALP.jamforelsemanad} etikett="Jämförelsemånad">
            <label htmlFor={`index-month-${contract.id}`}>Jämförelsemånad</label>
          </MedTips>
          <div>
            <select id={`index-month-${contract.id}`} className={PANEL_INPUT_CLASS} value="latest" disabled={!canEdit} onChange={() => undefined}>
              <option value="latest">Senast publicerade när fakturan skapas</option>
            </select>
            {nextDay && comparison && (
              <div className="mt-1 text-[11.5px] text-slate-400">
                Blir <b className="text-white">{monthName(comparison.to)}</b> för avtalsdagen {anchorDayText(nextDay)}
              </div>
            )}
          </div>

          <span className="col-span-2 -mb-1">
            <MedTips hjalp={AVTAL_HJALP.granser} etikett="Gränser">
              <span>Gränser</span>
            </MedTips>
          </span>
          <div className="col-span-2">
            <div className="flex items-center gap-3 whitespace-nowrap">
              <span className="inline-flex items-center gap-1">
                <label htmlFor={`index-floor-${contract.id}`}>Lägst</label>
                <input
                  id={`index-floor-${contract.id}`}
                  className={`${PANEL_INPUT_CLASS} !w-16 text-right tabular-nums`}
                  inputMode="decimal"
                  value={draft.floor}
                  disabled={!canEdit || saving}
                  onChange={(e) => set({ floor: e.target.value })}
                />
                <span>%</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <label htmlFor={`index-cap-${contract.id}`}>Högst</label>
                <input
                  id={`index-cap-${contract.id}`}
                  className={`${PANEL_INPUT_CLASS} !w-16 text-right tabular-nums`}
                  inputMode="decimal"
                  value={draft.cap}
                  disabled={!canEdit || saving}
                  onChange={(e) => set({ cap: e.target.value })}
                />
                <span>%</span>
              </span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">per år</div>
          </div>
        </div>
      )}
      {aki && (
        <p className="mt-2.5 ml-6 text-[11.5px] text-slate-400 leading-relaxed">
          Justeras en gång per år på avtalsdagen. Kunder som betalar per månad får nytt månadsbelopp från samma dag.
        </p>
      )}

      {showNotify && (
        <div className="mt-3 pt-3 border-t border-slate-700 space-y-2.5">
          <div className="flex items-start gap-1.5">
          <label className={`grid grid-cols-[18px_1fr] gap-x-2 items-start ${canEdit ? 'cursor-pointer' : ''}`}>
            <input
              type="checkbox"
              checked={draft.notify}
              disabled={!canEdit || saving}
              onChange={(e) => set({ notify: e.target.checked })}
              className="mt-[3px] h-3.5 w-3.5 rounded border-slate-600 bg-slate-800 text-[#20c58f] focus:ring-[#20c58f]"
            />
            <span>
              <span className="block text-[12.5px] text-white">Mejla kunden före prisjusteringen</span>
              <span className="block mt-0.5 text-[11.5px] text-slate-400">Av som förval. Slås den på går mejlet 60 dagar före avtalsdagen.</span>
            </span>
          </label>
          <span className="pt-[1px]">
            <InfoTip text={AVTAL_HJALP.mejlaKunden} etikett="Mejla kunden före prisjusteringen" />
          </span>
          </div>
          <div className="flex items-center gap-2 text-[12px] text-slate-300">
            <span className="text-[#20c58f]">
              <Icon name="allman.bock" size={16} />
            </span>
            Indexeringen står alltid på fakturan.
          </div>
        </div>
      )}

      {nextText && (
        <div className="mt-3 flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800/40 px-3 py-2 text-[12px] text-slate-300">
          <span className="text-slate-400 flex-shrink-0">
            <Icon name="allman.kalender" size={16} />
          </span>
          <span>{nextText}</span>
        </div>
      )}

      {errors.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {errors.map((e) => (
            <div key={e} className="flex items-start gap-2 text-[11.5px] text-amber-300">
              <span className="mt-[6px] w-1.5 h-1.5 rounded-full flex-shrink-0 bg-amber-400" aria-hidden />
              {e}
            </div>
          ))}
        </div>
      )}

      {((canEdit && dirty) || knappar) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {canEdit && dirty && (
            <>
              <button type="button" className={PRIMARY_BTN} disabled={saving || errors.length > 0} onClick={() => void save()}>
                {saving && <Loader2 className="w-3 h-3 animate-spin" />}
                Spara prisjusteringen
              </button>
              <button type="button" className={SECONDARY_BTN} disabled={saving} onClick={() => setDraft(draftOf(saved))}>
                Ångra
              </button>
            </>
          )}
          {knappar}
        </div>
      )}
    </div>
  )
}
