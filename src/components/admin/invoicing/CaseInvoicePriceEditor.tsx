// src/components/admin/invoicing/CaseInvoicePriceEditor.tsx
// Redigera priset på ett engångsärende direkt i fakturamodalen (skiss
// Faktura-engangsarende, godkänd 2026-12). Delarna placeras av
// InvoiceDetailModal i tabellen Fakturarader:
//   - CaseInvoicePriceBlockedNote: varför priset inte kan ändras (ROT/RUT m.m.)
//   - CaseInvoicePriceCell: Pris-cellen blir ett fält "Pris exkl. moms"
//     (inkl. moms på privatfakturor, samma enhet som kolumnen visar)
//   - CaseInvoicePricePanel: rutan om vad ändringen går igenom, Avbryt och
//     Spara nytt pris. Visas när ett pris är ändrat.
// Tillståndet ägs av useCaseInvoicePriceEdit. Avtalsfakturornas redigering
// läggs som en egen komponent bredvid, inte här.

import type { ReactNode } from 'react'
import { Icon } from '../../icons/Icon'
import type { InvoiceItem } from '../../../types/invoice'
import { formatInvoiceAmount } from '../../../types/invoice'
import { formatPriceInput } from '../../../shared/caseInvoicePriceEdit'
import type { CaseInvoicePriceEdit } from '../../../hooks/useCaseInvoicePriceEdit'

/** Texten vid fakturans knappar medan ett pris är osparat. */
export const PRICE_EDIT_PENDING_TEXT = 'Spara eller avbryt prisändringen först'

export function CaseInvoicePriceBlockedNote({ edit }: { edit: CaseInvoicePriceEdit }) {
  if (typeof edit.block !== 'string' || edit.block === 'hidden') return null
  return (
    <div className="flex items-start gap-2 px-3 py-2 border-b border-slate-700 text-xs text-slate-400">
      <span className="mt-1 w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" aria-hidden />
      <span>{edit.block}</span>
    </div>
  )
}

export function CaseInvoicePriceCell({
  edit,
  item,
  children,
}: {
  edit: CaseInvoicePriceEdit
  item: InvoiceItem
  /** Cellens vanliga innehåll (det låsta priset) */
  children: ReactNode
}) {
  if (edit.block !== null) return <>{children}</>
  const editable = edit.rowEditable(item)
  if (editable !== true) {
    return (
      <span className="inline-flex items-center gap-1.5" title={editable}>
        <Icon name="allman.las" size={16} className="text-slate-500" />
        {children}
      </span>
    )
  }
  const changed = edit.isChanged(item)
  const invalid = edit.isInvalid(item)
  const label = edit.inclVat ? 'Pris inkl. moms' : 'Pris exkl. moms'
  const inputId = `arendepris-${item.id}`
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <label htmlFor={inputId} className="sr-only">{label}, {item.article_name}</label>
      {changed && (
        <span className="text-xs text-slate-500 line-through tabular-nums">
          {formatPriceInput(edit.originalDisplay(item))}
        </span>
      )}
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={edit.inputValue(item)}
        disabled={edit.saving}
        onChange={e => edit.setInput(item, e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); void edit.save() }
          if (e.key === 'Escape') { e.preventDefault(); edit.cancel() }
        }}
        title={label}
        aria-invalid={invalid || undefined}
        className={`w-24 px-2 py-1 text-right text-sm tabular-nums bg-slate-900/50 border rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-[#20c58f] disabled:opacity-50 ${
          invalid ? 'border-red-500/60' : changed ? 'border-[#20c58f]' : 'border-slate-700'
        }`}
      />
      <span className="text-xs text-slate-400">kr</span>
    </span>
  )
}

function Check({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Icon name="allman.bock" size={16} className="text-[#20c58f] flex-shrink-0 mt-0.5" />
      <span>{children}</span>
    </li>
  )
}

function Locked({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Icon name="allman.las" size={16} className="text-slate-400 flex-shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  )
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-amber-400">
      <span className="mt-1.5 mx-[5px] w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" aria-hidden />
      <span>{children}</span>
    </li>
  )
}

export function CaseInvoicePricePanel({ edit, colSpan }: { edit: CaseInvoicePriceEdit; colSpan: number }) {
  if (edit.block !== null || !edit.dirty) return null
  const strong = 'font-semibold text-white'
  // Samma enhet som tabellen: inkl. moms på privatfakturor
  const amount = (n: number, vatRate: number) => formatInvoiceAmount(edit.inclVat ? n * (1 + vatRate / 100) : n)
  const c = edit.commission
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 pb-3 pt-1">
        <div className="border border-slate-700 rounded-lg p-3 space-y-2.5 text-sm text-slate-300">
          <div className={`text-sm ${strong}`}>Ändringen går igenom överallt där det gamla priset stod</div>
          <ul className="space-y-1.5">
            <Check>
              <b className={strong}>Ärendets prisrader</b>, som fakturan byggs ur.
              {edit.changedRows.map(r => (
                <span key={r.item.id}>
                  {' '}{edit.changedRows.length > 1 ? `${r.item.article_name}: raden` : 'Raden'} får {amount(r.newTotal, Number(r.item.vat_rate))} i stället för {amount(r.oldTotal, Number(r.item.vat_rate))}.
                </span>
              ))}
            </Check>
            {/* Ärendets prisfält ändras bara när det står på den gamla summan, och
                teknikerstatistiken läser just det fältet (useCaseInvoicePriceEdit.casePrisChanges) */}
            {edit.casePrisChanges === true && (
              <Check><b className={strong}>Ärendets pris</b>, som visas i ärendet och i kundkortets ärendehistorik.</Check>
            )}
            <Check>
              <b className={strong}>Statistiken</b>: intäkten i ekonomiöversikten{edit.casePrisChanges === true ? ' och i teknikerstatistiken' : ''}.
            </Check>
            {c?.plan === 'locked' ? (
              <Warning>Provisionen räknas inte om. En del av ärendets provision är redan på väg till utbetalning.</Warning>
            ) : c?.plan === 'recalc' && c.belowThreshold != null ? (
              <Warning>
                Nya beloppet är under provisionsgränsen {formatInvoiceAmount(c.belowThreshold)} exkl. moms. Provisionen räknas inte om och behåller sitt gamla belopp.
              </Warning>
            ) : c?.plan === 'none' ? (
              <Check><b className={strong}>Provisionsunderlaget</b>: ärendet har ingen provision att räkna om.</Check>
            ) : (
              <Check><b className={strong}>Provisionsunderlaget</b> för teknikerna på ärendet, och besökets intäkt som provisionen fördelas efter.</Check>
            )}
            <Check><b className={strong}>Anpassat pris</b> på ärendet, om ett sådant är satt.</Check>
          </ul>
          <div className="pt-2.5 border-t border-slate-700/50 space-y-1.5">
            <div className="text-xs font-semibold text-slate-400">Ändras inte</div>
            <Locked>Fakturor som redan gått till Fortnox: utkast, bokförda, skickade och betalda.</Locked>
            <Locked>Provision som redan är på väg till utbetalning eller utbetald.</Locked>
          </div>
          {edit.hasInvalid && (
            <p className="text-xs text-red-400">Skriv ett belopp i kronor, till exempel 1 590.</p>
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
              onClick={() => { void edit.save() }}
              disabled={edit.saving || edit.hasInvalid}
              className="flex items-center gap-2 px-3 py-1.5 bg-[#20c58f] hover:bg-[#1bb07e] text-sm font-semibold text-[#fff] rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Icon name={edit.saving ? 'allman.laddar' : 'allman.bock'} size={16} className={edit.saving ? 'animate-spin' : undefined} />
              {edit.saving ? 'Sparar...' : 'Spara nytt pris'}
            </button>
          </div>
        </div>
      </td>
    </tr>
  )
}
