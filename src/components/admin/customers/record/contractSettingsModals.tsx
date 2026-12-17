// src/components/admin/customers/record/contractSettingsModals.tsx
// Rutorna som avtalets inställningar öppnar: signeringsdatum, besöksfrekvens,
// enhetens besöksplan (§ 3) och Indexera alla avtal. Utbrutna ur gamla
// avtalskartan (ContractMapSection) så att nya kundkortet använder samma.

import { useEffect, useState } from 'react'
import { Icon } from '../../../icons/Icon'
import Modal from '../../../ui/Modal'
import Button from '../../../ui/Button'
import DateField from '../../../ui/DateField'
import {
  VISIT_FREQUENCY_LABEL,
  VISITS_PER_YEAR_BY_FREQUENCY,
  formatDateSv,
  formatKr,
  type RecordContract,
} from '../../../../hooks/useCustomerRecord'
import { ContractIndexService } from '../../../../services/contractIndexService'
import { manualIndexWarnings, type ContractIndexSettings } from '../../../../shared/contractIndexation'
import type { UnitFollowup } from './contractFollowup'

const FALT_KLASS =
  'w-full px-3 py-1.5 bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#20c58f]'

// ---------------------------------------------------------------------------
// Signeringsdatum: när kunden faktiskt skrev under
// ---------------------------------------------------------------------------

export function SignedAtModal({
  contract,
  busy,
  onClose,
  onSave,
}: {
  contract: RecordContract
  busy: boolean
  onClose: () => void
  onSave: (date: string | null) => void
}) {
  const [date, setDate] = useState(contract.signed_at ?? '')

  return (
    <Modal
      isOpen
      onClose={onClose}
      usePortal
      size="sm"
      title={
        <span className="flex items-center gap-1.5">
          <Icon name="kund.avtal" size={16} className="text-[#20c58f]" />
          När signerades avtalet?
        </span>
      }
      footer={
        <div className="px-4 py-2.5 flex items-center justify-between gap-2">
          {contract.signed_at ? (
            <Button variant="ghost" size="sm" onClick={() => onSave(null)} disabled={busy}>
              Ta bort datum
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Avbryt
            </Button>
            <Button variant="primary" size="sm" onClick={() => onSave(date || null)} disabled={busy || !date}>
              Spara
            </Button>
          </div>
        </div>
      }
    >
      <div className="p-4 space-y-3">
        <p className="text-xs text-slate-400">
          Datumet kunden skrev under, hämtas från Oneflow-dokumentet. Inte samma sak som när avtalet lades upp i portalen.
        </p>
        {/* DateField, inte <input type="date">: Chrome struntar i lang="sv-SE"
            och visar mm/dd/yyyy efter webbläsarens språk. */}
        <DateField
          value={date}
          onChange={setDate}
          autoFocus
          aria-label="Signeringsdatum"
          className="w-full pl-9 pr-3 py-1.5 bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
        />
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Besöksfrekvens: hur ofta kunden ska besökas enligt avtalet
// ---------------------------------------------------------------------------

export function VisitFrequencyModal({
  contract,
  busy,
  onClose,
  onSave,
}: {
  contract: RecordContract
  busy: boolean
  onClose: () => void
  onSave: (frequency: string | null, visitsPerYear: number | null) => void
}) {
  const [frequency, setFrequency] = useState<string | null>(contract.visit_frequency ?? null)
  const [visits, setVisits] = useState<string>(contract.visits_per_year != null ? String(contract.visits_per_year) : '')

  // Byt frekvens → förvälj standardantalet (12/4/2/1), custom behåller inmatat
  const pickFrequency = (f: string) => {
    setFrequency(f)
    const preset = VISITS_PER_YEAR_BY_FREQUENCY[f]
    if (preset) setVisits(String(preset))
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      usePortal
      size="sm"
      title={
        <span className="flex items-center gap-1.5">
          <Icon name="kund.schema" size={16} className="text-[#20c58f]" />
          Besöksfrekvens enligt avtalet
        </span>
      }
      footer={
        <div className="px-4 py-2.5 flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => onSave(null, null)} disabled={busy} title="Avropsavtal och liknande har ingen fast besöksfrekvens">
            Ingen fast frekvens (avrop)
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Avbryt
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => onSave(frequency, visits ? parseInt(visits, 10) : null)}
              disabled={busy || !frequency}
            >
              Spara
            </Button>
          </div>
        </div>
      }
    >
      <div className="p-4 space-y-3">
        <p className="text-xs text-slate-400">
          Visas för den som lägger upp ronderingsschemat och används som facit i uppföljningen.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(VISIT_FREQUENCY_LABEL).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => pickFrequency(value)}
              aria-pressed={frequency === value}
              className={`min-h-[44px] text-left text-sm rounded-xl border px-3 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                frequency === value
                  ? 'border-[#20c58f] bg-[#20c58f]/10 text-[#20c58f] font-semibold'
                  : 'border-slate-700/60 text-slate-200 hover:border-[#20c58f]/60'
              }`}
            >
              {label}
              {VISITS_PER_YEAR_BY_FREQUENCY[value] && (
                <span className="block text-[10px] font-normal text-slate-500">{VISITS_PER_YEAR_BY_FREQUENCY[value]} besök/år</span>
              )}
            </button>
          ))}
        </div>
        <label className="block text-xs font-medium text-slate-400">
          Antal besök per år
          <input
            type="number"
            min={1}
            max={52}
            value={visits}
            onChange={(e) => setVisits(e.target.value)}
            placeholder="t.ex. 6"
            className={`mt-1 ${FALT_KLASS}`}
          />
        </label>
        <p className="text-[11px] text-slate-500">Fyll i om avtalet anger ett antal som inte matchar intervallet, t.ex. 6 besök per år.</p>
      </div>
    </Modal>
  )
}

/**
 * Indexera alla kundens levande avtal i ett steg (gemet). Samma procent och
 * datum på alla; fakturaansvarig indexerar utan annan godkännare (beslut
 * 2026-09-02). Utrustning per styck och år räknas upp om rutan är ikryssad.
 */
export function IndexAllModal({
  count,
  annualSum,
  periodStarts,
  busy,
  onClose,
  onConfirm,
}: {
  count: number
  annualSum: number
  /** Nästa periodstart per papper, null för avrop och avtal utan rytm */
  periodStarts: Array<{ id: string; name: string; date: string | null }>
  busy: boolean
  onClose: () => void
  onConfirm: (input: { mode: 'date' | 'period'; effectiveFrom: string; percent: number; note: string | null; includeEquipment: boolean }) => void
}) {
  const nextYear = new Date()
  nextYear.setFullYear(nextYear.getFullYear() + 1)
  const datedStarts = periodStarts.filter((p) => p.date)
  // Nästa periodstart är rätt datum när avtalen har egna rytmer (Pelican: nio i
  // april, ett i februari). Gemensamt datum för kunder som indexeras på årsskiftet.
  const [mode, setMode] = useState<'date' | 'period'>(datedStarts.length > 0 ? 'period' : 'date')
  const [effectiveFrom, setEffectiveFrom] = useState(`${nextYear.getFullYear()}-01-01`)
  const [percent, setPercent] = useState('')
  const [note, setNote] = useState('AKI')
  const [includeEquipment, setIncludeEquipment] = useState(true)
  const pct = Number(percent.replace(',', '.'))
  const valid = Number.isFinite(pct) && pct !== 0 && (mode === 'period' ? datedStarts.length > 0 : !!effectiveFrom)
  const preview = valid ? Math.round(annualSum * (1 + pct / 100)) : null
  // Bekräftelsen före skrivning (beslut 2026-12-02: manuell indexering kräver admin och bekräftelse)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => {
    setConfirming(false)
  }, [mode, effectiveFrom, percent, note, includeEquipment])
  const confirmCount = mode === 'period' ? datedStarts.length : count
  const uniqueStarts = [...new Set(datedStarts.map((p) => p.date as string))].sort()
  const confirmWhen =
    mode === 'date'
      ? `från ${effectiveFrom}`
      : uniqueStarts.length === 1
        ? `från ${uniqueStarts[0]}`
        : 'från varje avtals nästa periodstart'
  const confirmText = valid
    ? `${confirmCount} avtal räknas upp med ${String(pct).replace('.', ',')} % ${confirmWhen}. Utkast som inte har gått till Fortnox räknas om.`
    : ''
  // Sammanfattning av periodstarterna: "9 avtal 2027-04-01, 1 avtal 2027-02-01"
  const startSummary = Object.entries(
    datedStarts.reduce<Record<string, number>>((acc, p) => {
      acc[p.date as string] = (acc[p.date as string] ?? 0) + 1
      return acc
    }, {})
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, n]) => `${n} avtal ${formatDateSv(date)}`)
    .join(', ')
  const withoutStart = periodStarts.length - datedStarts.length

  // Avtalens gränser (Lägst och Högst) för varningen. Varning, inte spärr.
  const [limits, setLimits] = useState<Map<string, ContractIndexSettings>>(new Map())
  const idsKey = periodStarts.map((p) => p.id).join(',')
  useEffect(() => {
    let cancelled = false
    Promise.all(periodStarts.map(async (p) => [p.id, await ContractIndexService.getSettings(p.id)] as const))
      .then((rows) => {
        if (!cancelled) setLimits(new Map(rows))
      })
      .catch((err) => console.warn('[Avtalskarta] Avtalens gränser kunde inte läsas:', err))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey])
  const outside =
    Number.isFinite(pct) && pct !== 0
      ? periodStarts
          .map((p) => {
            const s = limits.get(p.id)
            return { id: p.id, name: p.name, warnings: s ? manualIndexWarnings(pct, s) : [] }
          })
          .filter((r) => r.warnings.length > 0)
      : []

  return (
    <Modal isOpen onClose={onClose} usePortal title={`Indexera ${count} avtal`} size="sm">
      <div className="p-4 space-y-3">
        <p className="text-xs text-slate-400">
          Ett steg i varje avtals premietrappa med samma procent. Nuvarande summa {formatKr(annualSum)}/år
          {preview != null ? `, blir ${formatKr(preview)}/år` : ''}. Avtal som redan har en indexering på eller efter datumet hoppas över. Utkasten räknas om direkt; utkast som är ändrade för hand lämnas och syns i beskedet. Skickade fakturor rörs aldrig.
        </p>
        <div className="space-y-1.5">
          <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="radio"
              name="index-mode"
              checked={mode === 'period'}
              onChange={() => setMode('period')}
              disabled={datedStarts.length === 0}
              className="mt-0.5 w-3.5 h-3.5 border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]"
            />
            <span>
              Vid varje avtals nästa periodstart
              {startSummary && <span className="block text-slate-500">{startSummary}{withoutStart ? `, ${withoutStart} utan rytm hoppas över` : ''}</span>}
            </span>
          </label>
          <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="radio"
              name="index-mode"
              checked={mode === 'date'}
              onChange={() => setMode('date')}
              className="mt-0.5 w-3.5 h-3.5 border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]"
            />
            <span>Samma datum för alla</span>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={`text-xs text-slate-400 ${mode === 'period' ? 'opacity-50' : ''}`}>
            Gäller från
            <DateField
              value={effectiveFrom}
              onChange={setEffectiveFrom}
              disabled={mode === 'period'}
              aria-label="Gäller från"
              className="mt-1 w-full pl-9 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:ring-2 focus:ring-[#20c58f] focus:outline-none disabled:opacity-60"
            />
          </label>
          <label className="text-xs text-slate-400">
            Procent
            <input
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              inputMode="decimal"
              placeholder="t.ex. 3,1"
              autoFocus
              className="mt-1 w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:ring-2 focus:ring-[#20c58f] focus:outline-none"
            />
          </label>
        </div>
        <label className="block text-xs text-slate-400">
          Notering
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="t.ex. AKI näringsgren N, dec 2026"
            className="mt-1 w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:ring-2 focus:ring-[#20c58f] focus:outline-none"
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includeEquipment}
            onChange={(e) => setIncludeEquipment(e.target.checked)}
            className="w-4 h-4 rounded border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]"
          />
          Räkna även upp utrustning per styck och år (§ 5)
        </label>
        {outside.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 space-y-1.5">
            <div className="text-xs font-semibold text-amber-300">
              {outside.length === 1 ? '1 avtal hamnar utanför sina gränser' : `${outside.length} avtal hamnar utanför sina gränser`}
            </div>
            {outside.map((r) => (
              <div key={r.id} className="flex items-start gap-2 text-xs text-slate-300">
                <span className="mt-[5px] w-1.5 h-1.5 rounded-full flex-shrink-0 bg-amber-400" aria-hidden />
                <span>
                  <span className="text-white">{r.name}</span>: {r.warnings.join(' ')}
                </span>
              </div>
            ))}
            <div className="text-[11px] text-slate-500">Du kan indexera ändå.</div>
          </div>
        )}
        {!confirming ? (
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-700/50">
            <button onClick={onClose} disabled={busy} className="text-xs text-slate-400 hover:text-slate-200">
              Avbryt
            </button>
            <button
              onClick={() => valid && setConfirming(true)}
              disabled={!valid || busy}
              className="bg-[#20c58f] text-[#fff] text-sm font-semibold rounded-xl px-4 py-2 hover:brightness-110 disabled:opacity-50"
            >
              {outside.length > 0 ? 'Indexera ändå' : 'Indexera'}
            </button>
          </div>
        ) : (
          // Bekräftelsen, samma stil som Korrigera pris. Först "Bekräfta" skriver.
          <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-3 space-y-2.5">
            <p className="text-[12px] text-slate-300 leading-relaxed">
              <b className="text-white">Bekräfta indexeringen.</b> {confirmText}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-md border border-slate-600 text-slate-200 hover:border-[#20c58f] disabled:opacity-50"
              >
                Avbryt
              </button>
              <button
                type="button"
                onClick={() => valid && onConfirm({ mode, effectiveFrom, percent: pct, note: note.trim() || null, includeEquipment })}
                disabled={!valid || busy}
                className="inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-md bg-[#20c58f] text-[#fff] font-semibold hover:brightness-110 disabled:opacity-50"
              >
                Bekräfta
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

/**
 * § 3 per enhet: driftläge (stationskontroll eller avrop) och besökstakt.
 * Tom takt = avtalets förval. Avrop har ingen takt.
 */
export function SitePlanModal({
  unitName,
  unit,
  contractFrequency,
  contractVisits,
  busy,
  onClose,
  onSave,
}: {
  unitName: string
  unit: UnitFollowup
  contractFrequency: string | null
  contractVisits: number | null
  busy: boolean
  onClose: () => void
  onSave: (input: { serviceMode: 'inspection' | 'on_demand'; frequency: string | null; visitsPerYear: number | null }) => void
}) {
  const [mode, setMode] = useState<'inspection' | 'on_demand'>(unit.serviceMode)
  const [frequency, setFrequency] = useState<string>(unit.inherited ? '' : (unit.frequency ?? ''))
  const [visits, setVisits] = useState<string>(unit.inherited ? '' : unit.visitsPerYear != null ? String(unit.visitsPerYear) : '')
  const inputCls = 'mt-1 w-full px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:ring-2 focus:ring-[#20c58f] focus:outline-none'

  return (
    <Modal isOpen onClose={onClose} usePortal title={`Besöksplan · ${unitName}`} size="sm">
      <div className="p-4 space-y-3">
        <label className="text-xs text-slate-400 block">
          Driftläge
          <select value={mode} onChange={(e) => setMode(e.target.value as 'inspection' | 'on_demand')} className={inputCls} autoFocus>
            <option value="inspection">Stationskontroll (återkommande schema)</option>
            <option value="on_demand">Avrop (ärendestyrd, inget schema)</option>
          </select>
        </label>
        {mode === 'inspection' && (
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-slate-400">
              Frekvens
              <select value={frequency} onChange={(e) => setFrequency(e.target.value)} className={inputCls}>
                <option value="">
                  Avtalets förval{contractFrequency ? ` (${(VISIT_FREQUENCY_LABEL[contractFrequency] ?? contractFrequency).toLowerCase()})` : ''}
                </option>
                {Object.entries(VISIT_FREQUENCY_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Besök per år
              <input
                value={visits}
                onChange={(e) => setVisits(e.target.value)}
                inputMode="numeric"
                placeholder={contractVisits != null ? `förval ${contractVisits}` : frequency ? String(VISITS_PER_YEAR_BY_FREQUENCY[frequency] ?? '') : ''}
                className={inputCls}
              />
            </label>
          </div>
        )}
        <p className="text-[11px] text-slate-500">
          {mode === 'on_demand'
            ? 'Enheten flaggas inte som "utan schema" i ronderingsöversikten. Extra besök bokas som vanliga ärenden.'
            : 'Takten visas vid schemaläggning och används för utfallet i § 3. Tom takt = avtalets förval.'}
        </p>
        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-700/50">
          <button onClick={onClose} disabled={busy} className="text-xs text-slate-400 hover:text-slate-200">
            Avbryt
          </button>
          <button
            onClick={() =>
              onSave({
                serviceMode: mode,
                frequency: mode === 'inspection' && frequency ? frequency : null,
                visitsPerYear:
                  mode === 'inspection'
                    ? visits
                      ? Number(visits)
                      : frequency
                        ? (VISITS_PER_YEAR_BY_FREQUENCY[frequency] ?? null)
                        : null
                    : null,
              })
            }
            disabled={busy}
            className="bg-[#20c58f] text-[#fff] text-sm font-semibold rounded-xl px-4 py-2 hover:brightness-110 disabled:opacity-50"
          >
            Spara
          </button>
        </div>
      </div>
    </Modal>
  )
}

