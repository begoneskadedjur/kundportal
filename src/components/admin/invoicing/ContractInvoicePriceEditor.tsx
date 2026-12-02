// src/components/admin/invoicing/ContractInvoicePriceEditor.tsx
// Prisjustering och prisändring på AVTALSFAKTUROR i fakturamodalen (skisserna
// Avtalsfaktura med indexering och Redigera priset på avtalsfakturan, godkända
// 2026-12). Delarna placeras av InvoiceDetailModal:
//   - ContractPriceAdjustmentBlock: rutan Prisjustering i vänsterkolumnen
//   - ContractInvoicePriceCell: premieradens pris med pennan, och fältet
//     "Pris exkl. moms" när raden redigeras (bara admin)
//   - ContractInvoicePricePanel: förhandsbeskedet, motiveringen, Avbryt och
//     Spara nytt pris, direkt under premieraden
//   - ContractInvoicePriceConfirm: andra steget, Bekräfta prisändringen
// Data och sparning: useContractInvoicePriceEdit och ContractIndexService.

import type { ReactNode } from 'react'
import { Icon } from '../../icons/Icon'
import Portal from '../../ui/Portal'
import type { InvoiceItem } from '../../../types/invoice'
import { formatIndexPercent, formatIndexValue, formatKr } from '../../../shared/contractIndexation'
import type { InvoicePriceAdjustmentInfo, InvoicePriceChangeContext } from '../../../services/contractIndexService'
import { carriesAdjustment, waitingForIndexText, type ContractInvoicePriceEdit } from '../../../hooks/useContractInvoicePriceEdit'

const signedPercent = (n: number) => `${n > 0 ? '+' : ''}${formatIndexPercent(n)} %`

// ---------------------------------------------------------------------------
// Rutan Prisjustering

function MapLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Öppnar avtalskartan i en ny flik"
      className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
    >
      Indexinställningar i avtalskartan
      <Icon name="rapport.oppna" size={16} className="w-3.5 h-3.5" />
    </button>
  )
}

function Row({ label, children, value, strong }: { label: string; children: ReactNode; value?: ReactNode; strong?: 'semibold' | 'bold' }) {
  const cell = 'py-1.5 border-b border-slate-700/40'
  return (
    <>
      <span className={`${cell} text-slate-400`}>{label}</span>
      <span className={`${cell} text-slate-300 leading-snug min-w-0`}>{children}</span>
      <span className={`${cell} text-right text-white tabular-nums whitespace-nowrap ${strong === 'bold' ? 'font-bold' : strong === 'semibold' ? 'font-semibold' : ''}`}>
        {value ?? ''}
      </span>
    </>
  )
}

function indexValuesText(idx: NonNullable<InvoicePriceAdjustmentInfo['index']>): string | null {
  if (idx.fromValue == null && idx.toValue == null) return null
  const v = (n: number | null, prel: boolean) => (n == null ? 'saknas' : `${formatIndexValue(n)}${prel ? ' (prel.)' : ''}`)
  return `${v(idx.fromValue, idx.fromPreliminary)} till ${v(idx.toValue, idx.toPreliminary)}`
}

function AdjustmentPost({ info, showName }: { info: InvoicePriceAdjustmentInfo; showName: boolean }) {
  const r = info.result
  const idx = info.index
  const name = showName ? <div className="text-xs font-medium text-slate-300 mb-1">{info.contractLabel ?? 'Avtal'}</div> : null
  // Utkastet väntar på index: tydlig rad i varningsfärg, ersätter läget som förklaring
  const waitingText = waitingForIndexText(info)
  const waitingLine = waitingText ? (
    <div className="flex items-start gap-2 mt-2 text-[13px] text-amber-400">
      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" aria-hidden />
      <span>{waitingText}</span>
    </div>
  ) : null

  // Ej bestämt och ingen justering: en rad
  if (info.settings.index_mode == null && !carriesAdjustment(info)) {
    return (
      <div>
        {name}
        <div className="text-[13px] text-slate-400">Prisjustering: ej bestämt</div>
      </div>
    )
  }

  // Läget är satt men fakturans period hör inte till någon avtalsdag
  if (!info.applies || !r) {
    return (
      <div>
        {name}
        <div className="grid grid-cols-[150px_1fr_auto] gap-x-3 text-[13px]">
          <Row label="Läge">{info.modeLabel}</Row>
        </div>
        {waitingLine ?? <div className="mt-2 text-xs text-slate-400">{info.stateLabel}</div>}
      </div>
    )
  }

  const showReason = (r.state === 'waiting_for_index' && !waitingLine) || r.state === 'no_increase' || r.state === 'manual_missing'
  return (
    <div>
      {name}
      <div className="grid grid-cols-[150px_1fr_auto] gap-x-3 text-[13px]">
        <Row
          label="Förra avtalsåret"
          value={info.previousYear?.annual != null ? formatKr(info.previousYear.annual) : '-'}
        >
          {info.previousYear ? `${info.previousYear.start} till ${info.previousYear.end}` : '-'}
        </Row>

        {idx ? (
          <Row label="Indexering" strong="semibold" value={idx.percent != null ? signedPercent(idx.percent) : '-'}>
            {idx.seriesLabel}, {idx.monthsText}
            {indexValuesText(idx) && (
              <span className="block text-slate-400 tabular-nums">{indexValuesText(idx)}</span>
            )}
            {idx.limitApplied && idx.limitPercent != null && idx.indexPercent != null && (
              <span className="block text-slate-400">
                AKI {formatIndexPercent(idx.indexPercent)} %, {idx.limitApplied === 'cap' ? 'högst' : 'lägst'} {formatIndexPercent(idx.limitPercent)} % enligt avtalet
              </span>
            )}
            {showReason && <span className="block text-amber-400">{r.reason}</span>}
          </Row>
        ) : (
          <Row label="Indexering" strong="semibold" value={info.percent != null ? signedPercent(info.percent) : ''}>
            {r.existingStep?.event_type === 'adjustment'
              ? r.existingStep.source === 'invoice_price' ? 'Manuellt pris, ändrat på fakturan' : 'Manuellt pris'
              : info.modeLabel}
            {showReason && <span className="block text-amber-400">{r.reason}</span>}
          </Row>
        )}

        <Row
          label="Nytt pris"
          strong="bold"
          value={info.newPrice.annual != null ? formatKr(info.newPrice.annual) : '-'}
        >
          {info.newPrice.from ? `från ${info.newPrice.from}` : info.stateLabel}
        </Row>
      </div>
      {waitingLine}
      <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-2 text-xs text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${info.notify ? 'bg-[#20c58f]' : 'bg-slate-500'}`} aria-hidden />
          {info.notifyText}
        </span>
        {info.invoiceText && (
          info.invoiceTextOnInvoice ? (
            <span className="inline-flex items-center gap-1 text-[#20c58f]">
              <Icon name="allman.bock" size={16} className="w-3.5 h-3.5" />
              Står på fakturan
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden />
              Står inte på fakturan än
            </span>
          )
        )}
      </div>
    </div>
  )
}

export function ContractPriceAdjustmentBlock({
  infos,
  onOpenMap,
}: {
  infos: InvoicePriceAdjustmentInfo[]
  onOpenMap: (contractId: string | null) => void
}) {
  if (infos.length === 0) return null
  const anySet = infos.some(i => i.settings.index_mode != null || carriesAdjustment(i))

  // Ej bestämt utan justering: en enda rad med länken
  if (!anySet) {
    return (
      <div className="flex items-center justify-between gap-3 border-t border-slate-700/50 pt-3 text-[13px]">
        <span className="inline-flex items-center gap-1.5 text-slate-400">
          <Icon name="allman.marknad" size={16} className="text-slate-500" />
          Prisjustering: ej bestämt
        </span>
        <MapLink onClick={() => onOpenMap(infos[0]?.contractId ?? null)} />
      </div>
    )
  }

  const many = infos.length > 1
  return (
    <section aria-labelledby="prisjustering-rubrik" className="border-t border-slate-700/50 pt-3">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 id="prisjustering-rubrik" className="flex items-center gap-1.5 text-sm font-semibold text-white">
          <Icon name="allman.marknad" size={16} className="text-[#20c58f]" />
          Prisjustering
        </h3>
        <MapLink onClick={() => onOpenMap(infos[0]?.contractId ?? null)} />
      </div>
      <div className={many ? 'space-y-4' : ''}>
        {infos.map(info => (
          <AdjustmentPost key={info.contractId} info={info} showName={many} />
        ))}
      </div>
    </section>
  )
}

/** Raden under fakturaraderna när utkastet är ändrat för hand (bara redigerbara avtalsfakturor). */
export function HandEditedNote({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <div className="flex items-start gap-2 px-3 py-2 border-t border-slate-700 text-xs text-slate-400">
      <span className="mt-1 w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" aria-hidden />
      <span>Ändrat för hand. Fakturan räknas inte om automatiskt.</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Premieradens pris

export function ContractInvoicePriceCell({
  edit,
  item,
  children,
}: {
  edit: ContractInvoicePriceEdit
  item: InvoiceItem
  /** Cellens vanliga innehåll (priset) */
  children: ReactNode
}) {
  if (edit.block !== null) return <>{children}</>
  const editable = edit.rowEditable(item)
  if (editable === null) return <>{children}</>
  if (editable !== true) {
    return (
      <span className="inline-flex items-center gap-1.5" title={editable}>
        <Icon name="allman.las" size={16} className="text-slate-500" />
        {children}
      </span>
    )
  }

  if (edit.activeItemId !== item.id) {
    const busy = edit.activeItemId != null && edit.dirty
    return (
      <span className="inline-flex items-center justify-end gap-1">
        {children}
        <button
          type="button"
          onClick={() => edit.open(item)}
          disabled={busy || edit.saving}
          aria-label={`Redigera priset, ${item.article_name}`}
          title={busy ? 'Spara eller avbryt den andra prisändringen först' : 'Redigera priset'}
          className="w-7 h-7 inline-grid place-items-center rounded-md text-slate-400 hover:text-white hover:bg-slate-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          <Icon name="rapport.penna" size={16} />
        </button>
      </span>
    )
  }

  const changed = edit.isChanged(item)
  const invalid = edit.isInvalid(item)
  const inputId = `avtalspris-${item.id}`
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <label htmlFor={inputId} className="sr-only">Pris exkl. moms, {item.article_name}</label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoFocus
        value={edit.inputValue(item)}
        disabled={edit.saving}
        onChange={e => edit.setInput(item, e.target.value)}
        onBlur={edit.closeIfUnchanged}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); edit.requestConfirm() }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); edit.cancel() }
        }}
        title="Pris exkl. moms"
        aria-invalid={invalid || undefined}
        className={`w-28 px-2 py-1 text-right text-sm tabular-nums bg-slate-900/50 border rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-[#20c58f] disabled:opacity-50 ${
          invalid ? 'border-red-500/60' : changed ? 'border-[#20c58f]' : 'border-slate-700'
        }`}
      />
      <span className="text-xs text-slate-400">kr</span>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Förhandsbeskedet (panelen och bekräftelsen delar texterna)

function AnnualSentence({ ctx }: { ctx: InvoicePriceChangeContext }) {
  const p = ctx.preview
  const strong = 'font-semibold text-white'
  return (
    <span>
      Årspremien i avtalskartan ändras
      {p.oldAnnual != null && <> från <b className={strong}>{formatKr(p.oldAnnual)}</b></>}
      {' '}till <b className={strong}>{formatKr(p.newAnnual)}</b> från {p.effectiveFrom}. Kommande fakturor räknas på det nya priset.
    </span>
  )
}

function IncreaseLine({ ctx }: { ctx: InvoicePriceChangeContext }) {
  const p = ctx.preview
  const text = p.warning ?? p.increaseText
  if (!text) return null
  const warn = !!p.warning
  return (
    <div className={`flex items-start gap-2.5 ${warn ? 'text-amber-400' : 'text-slate-300'}`}>
      <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${warn ? 'bg-amber-400' : 'bg-slate-500'}`} aria-hidden />
      <span>{text}</span>
    </div>
  )
}

function NoticeLines({ ctx, notifyText }: { ctx: InvoicePriceChangeContext; notifyText: string | null }) {
  const p = ctx.preview
  return (
    <div className="space-y-1.5 text-xs text-slate-400">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {notifyText && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" aria-hidden />
            {notifyText}.
          </span>
        )}
        {p.invoiceText ? (
          <span className="inline-flex items-center gap-1 text-[#20c58f]">
            <Icon name="allman.bock" size={16} className="w-3.5 h-3.5" />
            Prisändringen står på fakturan.
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" aria-hidden />
            Ingen textrad om prisändringen på fakturan.
          </span>
        )}
      </div>
      {p.invoiceText && <div className="text-[13px] text-slate-300">{p.invoiceText}</div>}
    </div>
  )
}

const notifyTextFor = (infos: InvoicePriceAdjustmentInfo[], ctx: InvoicePriceChangeContext | null): string | null =>
  ctx ? infos.find(i => i.contractId === ctx.contractId)?.notifyText ?? null : null

export function ContractInvoicePricePanel({
  edit,
  item,
  infos,
  colSpan,
}: {
  edit: ContractInvoicePriceEdit
  item: InvoiceItem
  infos: InvoicePriceAdjustmentInfo[]
  colSpan: number
}) {
  if (edit.block !== null || edit.activeItemId !== item.id || !edit.dirty) return null
  const ctx = edit.preview
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 pb-3 pt-1">
        <div className="border border-slate-700 rounded-lg p-3 space-y-2.5 text-[13px] text-slate-300">
          {edit.hasInvalid ? (
            <p className="text-xs text-red-400">Skriv ett belopp i kronor större än noll, till exempel 27 500.</p>
          ) : edit.previewError ? (
            <p className="text-xs text-red-400">{edit.previewError}</p>
          ) : !ctx ? (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Icon name="allman.laddar" size={16} className="animate-spin" />
              Räknar förhandsbeskedet...
            </div>
          ) : (
            <>
              <div className="flex items-start gap-2.5">
                <Icon name="dok.avtal" size={16} className="text-slate-400 flex-shrink-0 mt-0.5" />
                <AnnualSentence ctx={ctx} />
              </div>
              <div className="pt-2.5 border-t border-slate-700/50 space-y-2">
                <IncreaseLine ctx={ctx} />
                <div className={ctx.preview.warning || ctx.preview.increaseText ? 'pl-[18px]' : ''}>
                  <label htmlFor="avtalspris-motivering" className="block text-xs font-medium text-slate-400 mb-1">
                    Motivering <span className="text-amber-400">(krävs)</span>
                  </label>
                  <textarea
                    id="avtalspris-motivering"
                    rows={2}
                    value={edit.reason}
                    disabled={edit.saving}
                    onChange={e => edit.setReason(e.target.value)}
                    placeholder="Varför priset avviker från indexeringen"
                    aria-invalid={edit.reasonMissing || undefined}
                    className={`w-full px-3 py-1.5 text-[13px] bg-slate-800/50 border rounded-lg text-white placeholder-slate-500 resize-none focus:outline-none focus:ring-2 focus:ring-[#20c58f] disabled:opacity-50 ${
                      edit.reasonMissing ? 'border-red-500/60' : 'border-slate-700'
                    }`}
                  />
                  {edit.reasonMissing && <p className="mt-1 text-xs text-red-400">Skriv en motivering innan priset sparas.</p>}
                </div>
              </div>
              <div className="pt-2.5 border-t border-slate-700/50">
                <NoticeLines ctx={ctx} notifyText={notifyTextFor(infos, ctx)} />
              </div>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-700/50">
            <button
              type="button"
              onClick={edit.cancel}
              disabled={edit.saving}
              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-sm text-white rounded-lg transition-colors disabled:opacity-50"
            >
              Avbryt
            </button>
            <button
              type="button"
              onClick={edit.requestConfirm}
              disabled={edit.saving || edit.hasInvalid || !ctx || edit.previewLoading}
              className="flex items-center gap-2 px-3 py-1.5 bg-[#20c58f] hover:bg-[#1bb07e] text-sm font-semibold text-[#fff] rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Icon name="allman.bock" size={16} />
              Spara nytt pris
            </button>
          </div>
        </div>
      </td>
    </tr>
  )
}

// ---------------------------------------------------------------------------
// Andra steget: Bekräfta prisändringen

export function ContractInvoicePriceConfirm({
  edit,
  infos,
}: {
  edit: ContractInvoicePriceEdit
  infos: InvoicePriceAdjustmentInfo[]
}) {
  const ctx = edit.preview
  if (!edit.confirming || !ctx) return null
  return (
    <Portal>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center p-4 pointer-events-auto"
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); edit.closeConfirm() } }}
      >
        <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={edit.closeConfirm} />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bekrafta-prisandring"
          className="relative w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl"
        >
          <div className="p-4 space-y-3 text-[13px] text-slate-300">
            <h3 id="bekrafta-prisandring" className="flex items-center gap-1.5 text-sm font-semibold text-white">
              <Icon name="allman.marknad" size={16} className="text-[#20c58f]" />
              Bekräfta prisändringen.
            </h3>
            <AnnualSentence ctx={ctx} />
            <IncreaseLine ctx={ctx} />
            <div>
              <div className="text-xs font-medium text-slate-400 mb-1">Motivering</div>
              <p className="text-slate-200 whitespace-pre-wrap break-words">{edit.reason.trim()}</p>
            </div>
            <div className="pt-2.5 border-t border-slate-700/50">
              <NoticeLines ctx={ctx} notifyText={notifyTextFor(infos, ctx)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 px-4 py-2.5 border-t border-slate-700/50">
            <button
              type="button"
              onClick={edit.closeConfirm}
              disabled={edit.saving}
              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-sm text-white rounded-lg transition-colors disabled:opacity-50"
            >
              Avbryt
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => { void edit.confirm() }}
              disabled={edit.saving}
              className="flex items-center gap-2 px-3 py-1.5 bg-[#20c58f] hover:bg-[#1bb07e] text-sm font-semibold text-[#fff] rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Icon name={edit.saving ? 'allman.laddar' : 'allman.bock'} size={16} className={edit.saving ? 'animate-spin' : undefined} />
              {edit.saving ? 'Sparar...' : 'Bekräfta'}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
