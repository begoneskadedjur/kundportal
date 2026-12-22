// src/components/admin/customers/record/BillingChainSection.tsx
//
// Fakturering-fliken. Läser INVOICES — det kanoniska intäktsspåret.
//
// Vyn läste tidigare contract_billing_items, som är faktureringsUNDERLAG:
// bara 13 av 73 rader blir fakturor. För HSB Tallen visades därför 19 400 kr
// av 52 976 kr, för Swedish Pelican 100 809 av 398 409.
//
// Fakturorna delas efter VAD kunden betalar för, med samma ord som
// faktureringssidan och avtalskartans § 6:
//   Årspremie            invoice_type contract, kind premium (samlad eller per avtal)
//   Merförsäljning avtal tilläggsstationer (kind equipment) + ärendefakturor (adhoc)
//   Väntar på godkännande utkast som inte nått kunden, räknas inte som fakturerat
// Klassning, läge och summor kommer från src/shared/kundkortTal.ts (samma
// källa som Intäkter och Översikten), beslut 2026-12-21.
// Kundkort 3, etapp 11: underfliken Fakturor i Fakturering och intäkter.
// Kommande fakturor visas under egen underflik (kundkort3/fakturering/
// Kommande.tsx). Visa: Alla, Årspremie, Tillägg, Ärenden eller Obetalda.
// Varje faktura är märkt med var den kommer från, som platt text:
//   Portalen               skapad och skickad av portalen
//   Skapad ur Fortnox      skickad direkt i Fortnox, skapad som portalfaktura
//                          (invoices.created_from_fortnox_at, etapp 3)
//   Importerad ur Fortnox  historik med F-nummer
//   Importerad             historik från tiden före portalen
//
// Fakturor i portalen öppnar hela fakturan. Importerad historik öppnas i en
// läsvy med rader och saldo.

import { lazy, Suspense, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, Circle, Clock, XCircle } from 'lucide-react'
import {
  contractDisplayName,
  customerRowName,
  formatKr,
  formatMonthSv,
  type RecordBillingItem,
  type RecordCase,
  type RecordContract,
  type RecordCustomer,
  type RecordInvoice,
} from '../../../../hooks/useCustomerRecord'
import {
  datum,
  fakturaLage,
  fakturaSlag,
  fakturaUrsprung,
  intakter,
  kvarExMoms,
  type FakturaLage,
} from '../../../../shared/kundkortTal'
import InvoiceSlip, { type SlipVariant } from './InvoiceSlip'
import ImportedInvoicePreviewModal from './ImportedInvoicePreviewModal'

const InvoiceDetailModal = lazy(() => import('../../invoicing/InvoiceDetailModal'))

type AggStatus = 'paid' | 'sent' | 'partial' | 'pending' | 'overdue' | 'cancelled'

const STATUS_META: Record<AggStatus, { label: string; className: string; Icon: typeof CheckCircle2 }> = {
  paid: { label: 'Betald', className: 'text-[#20c58f]', Icon: CheckCircle2 },
  sent: { label: 'Skickad', className: 'text-blue-400', Icon: Clock },
  partial: { label: 'Delbetald', className: 'text-amber-300', Icon: Clock },
  pending: { label: 'Väntar', className: 'text-slate-500', Icon: Circle },
  overdue: { label: 'Förfallen', className: 'text-red-400', Icon: AlertTriangle },
  cancelled: { label: 'Makulerad', className: 'text-slate-600', Icon: XCircle },
}

const STEP_ORDER: AggStatus[] = ['pending', 'sent', 'paid']

/**
 * Fakturans läge (kundkortTal.fakturaLage) som visningsstatus. Förfallen
 * kräver att fakturan är skickad; utkast väntar på godkännande.
 */
const LAGE_TILL_STATUS: Record<FakturaLage, AggStatus> = {
  utkast: 'pending',
  skickad: 'sent',
  delbetald: 'partial',
  betald: 'paid',
  forfallen: 'overdue',
  makulerad: 'cancelled',
}
function invoiceStatus(inv: RecordInvoice): AggStatus {
  return LAGE_TILL_STATUS[fakturaLage(inv)]
}

/** Kvar att betala exkl. moms, om Fortnox-saldot är känt och en del är betald. */
const remainingExVat = (inv: RecordInvoice): number | null => kvarExMoms(inv)

/** Vad fakturan avser: årspremie, tilläggsstationer eller arbete utöver avtalet. */
type InvoiceKind = 'premium' | 'equipment' | 'upsell'
const SLAG_TILL_KIND = { premie: 'premium', tillagg: 'equipment', arbete: 'upsell' } as const
function invoiceKind(inv: RecordInvoice): InvoiceKind {
  return SLAG_TILL_KIND[fakturaSlag(inv)]
}

/** Var fakturan kommer från, platt text på raden */
type Ursprungsmarkning = 'Portalen' | 'Skapad ur Fortnox' | 'Importerad ur Fortnox' | 'Importerad'
function ursprungsmarkning(inv: RecordInvoice & { created_from_fortnox_at?: string | null }): Ursprungsmarkning {
  if (inv.created_from_fortnox_at) return 'Skapad ur Fortnox'
  if (inv.is_historical) return fakturaUrsprung(inv) === 'fortnox_import' ? 'Importerad ur Fortnox' : 'Importerad'
  return 'Portalen'
}

/** Visa: vilka fakturor listan tar med */
type Visa = 'alla' | 'premie' | 'tillagg' | 'arenden' | 'obetalda'
const VISA: { id: Visa; rubrik: string }[] = [
  { id: 'alla', rubrik: 'Alla' },
  { id: 'premie', rubrik: 'Årspremie' },
  { id: 'tillagg', rubrik: 'Tillägg' },
  { id: 'arenden', rubrik: 'Ärenden' },
  { id: 'obetalda', rubrik: 'Obetalda' },
]
function visas(inv: RecordInvoice, visa: Visa): boolean {
  if (visa === 'alla') return true
  if (visa === 'obetalda') {
    const l = fakturaLage(inv)
    return l === 'skickad' || l === 'delbetald' || l === 'forfallen'
  }
  const slag = fakturaSlag(inv)
  return visa === 'premie' ? slag === 'premie' : visa === 'tillagg' ? slag === 'tillagg' : slag === 'arbete'
}

interface Props {
  root: RecordCustomer
  units: RecordCustomer[]
  contracts: RecordContract[]
  invoices: RecordInvoice[]
  /** Utförda ärenden utan faktura — intäkt från tiden före portalen */
  cases: RecordCase[]
  /** Faktureringsunderlag — Fortnox-rader som aldrig blev invoices */
  billingItems: RecordBillingItem[]
}

export default function BillingChainSection({ root, contracts, invoices, cases, billingItems }: Props) {
  const [openInvoiceId, setOpenInvoiceId] = useState<string | null>(null)
  const [openImported, setOpenImported] = useState<RecordInvoice | null>(null)
  const [visa, setVisa] = useState<Visa>('alla')

  const contractNames = useMemo(() => new Map(contracts.map((c) => [c.id, contractDisplayName(c)])), [contracts])
  /** Radens beskrivning: vilket avtal, eller vad tillägget/ärendet avser. */
  const describe = (inv: RecordInvoice): string => {
    const kind = invoiceKind(inv)
    const contractName = inv.contract_id ? contractNames.get(inv.contract_id) : null
    if (kind === 'premium') {
      if (inv.is_consolidated) {
        const n = new Set((inv.items ?? []).map((i) => i.contract_id).filter(Boolean)).size
        return n > 1 ? `Samlad faktura · ${n} avtal` : 'Samlad faktura'
      }
      return contractName ?? 'Årspremie'
    }
    if (kind === 'equipment') {
      const monthly = inv.contract_invoice_kind === 'equipment_monthly'
      const units = new Set((inv.items ?? []).map((i) => i.article_name?.split(' · ')[1]).filter(Boolean))
      const where = contractName ?? (units.size > 0 ? Array.from(units).join(', ') : null)
      return `Tilläggsstationer${monthly ? ' per månad' : ''}${where ? ` · ${where}` : ''}`
    }
    const first = (inv.items ?? []).find((i) => i.article_name)?.article_name
    return first ? `Ärende · ${first}` : 'Ärende'
  }

  const groups = useMemo(() => {
    const byPeriod = (a: RecordInvoice, b: RecordInvoice) =>
      (b.billing_period_start ?? '').localeCompare(a.billing_period_start ?? '')
    // Utkast och fakturor som väntar på godkännande har inte nått kunden och
    // står på egen rad, inte bland det fakturerade.
    const pending = (i: RecordInvoice) => fakturaLage(i) === 'utkast'
    const lista = invoices.filter((i) => visas(i, visa))
    return {
      premium: lista.filter((i) => !pending(i) && invoiceKind(i) === 'premium').sort(byPeriod),
      extra: lista.filter((i) => !pending(i) && invoiceKind(i) !== 'premium').sort(byPeriod),
      pending: lista.filter(pending).sort(byPeriod),
    }
  }, [invoices, visa])

  // Samma summor som Intäkter och Översikten: fakturerat (aldrig utkast),
  // underlag utan faktura och utförda ärenden före portalen med beloppsspärren.
  const totals = useMemo(() => {
    const res = intakter({ invoices, cases, billingItems, fallbackCustomerId: root.id })
    const orphanIds = new Set(res.poster.filter((p) => p.source === 'billing_item').map((p) => p.id))
    const orphanItems = billingItems.filter((b) => orphanIds.has(b.id))
    return {
      all: res.summor.total,
      premium: res.summor.premie,
      equipment: res.summor.tillagg,
      extra: res.summor.merforsaljning,
      // Förfallet = det som faktiskt kvarstår, inte hela fakturan när en del är betald
      overdue: res.fakturor.forfallet,
      historical: res.summor.historik,
      fortnox: res.fakturor.fortnox,
      pending: res.fakturor.vantar,
      pendingCount: res.fakturor.vantarAntal,
      caseRevenue: res.summor.arenden,
      orphanItems,
      orphanRevenue: res.summor.underlag,
    }
  }, [invoices, cases, billingItems, root.id])

  if (invoices.length === 0 && totals.caseRevenue === 0 && totals.orphanItems.length === 0) {
    return <p className="text-sm text-slate-500">Inga fakturor registrerade för kunden.</p>
  }
  const tomtFilter = visa !== 'alla' && groups.pending.length + groups.premium.length + groups.extra.length === 0

  return (
    <div className="space-y-5">
      {/* Sammanfattning: årspremie mot merförsäljning avtal, allt ex moms */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-2xl border border-slate-800 bg-slate-900/60 divide-x divide-y lg:divide-y-0 divide-slate-800 overflow-hidden">
        <SumCell label="Fakturerat totalt" value={totals.all} hint="skickat, ex moms" />
        <SumCell label="Årspremie" value={totals.premium} hint="avtalens premie" tone="brand" />
        <SumCell
          label="Merförsäljning avtal"
          value={totals.extra}
          hint={totals.equipment > 0 ? `varav tillägg ${formatKr(totals.equipment)}` : 'tillägg och arbete utöver avtalet'}
          tone="brand"
        />
        {totals.overdue > 0 ? (
          <SumCell label="Förfallet" value={totals.overdue} hint="obetalt" tone="bad" />
        ) : (
          <SumCell
            label="Varav historik"
            value={totals.historical}
            hint={totals.fortnox > 0 ? `varav Fortnox ${formatKr(totals.fortnox)}` : 'import och tiden före portalen'}
            tone="muted"
          />
        )}
      </div>

      {/* Visa: platt text, den valda understruken (som underflikarna) */}
      <div role="group" aria-label="Visa fakturor" className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="text-sm text-slate-500">Visa</span>
        {VISA.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={visa === v.id}
            onClick={() => setVisa(v.id)}
            className={`min-h-[44px] text-sm border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-sm ${
              visa === v.id ? 'border-[#20c58f] text-slate-50 font-semibold' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {v.rubrik}
          </button>
        ))}
      </div>
      {tomtFilter && <p className="text-sm text-slate-500">Inga fakturor att visa med det valet.</p>}

      {/* Väntar på godkännande: har inte nått kunden och räknas inte som fakturerat */}
      {groups.pending.length > 0 && (
        <InvoiceGroup
          title="Väntar på godkännande"
          subtitle="har inte skickats, räknas inte som fakturerat"
          rows={groups.pending}
          describe={describe}
          onOpen={setOpenInvoiceId}
          onOpenImported={setOpenImported}
        />
      )}

      {groups.premium.length > 0 && (
        <InvoiceGroup
          title="Årspremie"
          subtitle="avtalens premie, per period"
          rows={groups.premium}
          describe={describe}
          onOpen={setOpenInvoiceId}
          onOpenImported={setOpenImported}
        />
      )}

      {groups.extra.length > 0 && (
        <InvoiceGroup
          title="Merförsäljning avtal"
          subtitle="tilläggsstationer och arbete utöver avtalet"
          rows={groups.extra}
          describe={describe}
          onOpen={setOpenInvoiceId}
          onOpenImported={setOpenImported}
        />
      )}

      {/* Fortnox-fakturor som bara finns i faktureringsunderlaget. Läsbara men
          inte klickbara — det finns inget underlag i portalen att öppna. */}
      {visa === 'alla' && totals.orphanItems.length > 0 && (
        <section>
          <div className="flex items-baseline gap-3 pb-1.5 border-b border-slate-800">
            <h3 className="text-sm font-semibold text-slate-100">Importerad historik</h3>
            <span className="text-xs text-slate-500">underlag utan faktura i portalen</span>
            <span className="ml-auto text-xs text-slate-400 tabular-nums shrink-0">
              {formatKr(totals.orphanRevenue)} <span className="text-slate-600">ex moms</span>
            </span>
          </div>
          <ul className="divide-y divide-slate-800/60 mt-1">
            {totals.orphanItems.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-2 py-2 -mx-2 text-sm">
                <InvoiceSlip variant="historical" size={24} aged />
                <span className="text-xs text-slate-400 tabular-nums w-[76px] shrink-0">
                  {formatMonthSv(b.billing_period_start)}
                </span>
                <span className="text-sm text-slate-200 tabular-nums w-24 shrink-0 text-right">
                  {formatKr(Number(b.total_price ?? 0))}
                </span>
                <span className="flex items-center gap-1.5 w-24 shrink-0 text-[#20c58f]/70">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span className="text-xs">{b.status === 'paid' ? 'Betald' : 'Skickad'}</span>
                </span>
                <span className="text-xs text-slate-500 truncate min-w-0 flex-1">
                  {b.invoice_number && <span className="font-mono">{/^\d+$/.test(b.invoice_number) ? `F-${b.invoice_number}` : b.invoice_number}</span>}
                  {b.article_name && <span> · {b.article_name}</span>}
                </span>
                <span className="ml-auto shrink-0 text-[11px] text-slate-500 whitespace-nowrap">
                  {b.invoice_number && /^\d+$/.test(b.invoice_number) ? 'Importerad ur Fortnox' : 'Importerat underlag'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Intäkt från tiden före portalen: utförda ärenden som fakturerats
          utanför systemet. Ingår i totalen ovan men har ingen fakturarad. */}
      {visa === 'alla' && totals.caseRevenue > 0 && (
        <section className="p-3 bg-slate-800/20 border border-slate-700/60 rounded-xl">
          <div className="flex items-baseline gap-2">
            <span className="text-xs uppercase tracking-wide text-slate-500">
              Fakturerat utanför portalen
            </span>
            <span className="ml-auto text-sm text-slate-300 tabular-nums">
              {formatKr(totals.caseRevenue)} <span className="text-slate-600">ex moms</span>
            </span>
          </div>
          <p className="text-[11px] text-slate-600 mt-1">
            Utförda ärenden från tiden före portalen. Ingår i totalen men saknar fakturaunderlag
            här — se Ärenden för detaljerna.
          </p>
        </section>
      )}

      {openInvoiceId && (
        <Suspense fallback={null}>
          <InvoiceDetailModal
            isOpen
            invoiceId={openInvoiceId}
            onClose={() => setOpenInvoiceId(null)}
          />
        </Suspense>
      )}

      {openImported && (
        <ImportedInvoicePreviewModal invoice={openImported} customerName={customerRowName(root)} onClose={() => setOpenImported(null)} />
      )}

    </div>
  )
}

// ---------------------------------------------------------------------------

function SumCell({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: number
  hint: string
  tone?: 'brand' | 'bad' | 'muted'
}) {
  return (
    <div className="px-4 py-3.5 min-w-0">
      <div className="text-[10px] uppercase tracking-[0.14em] text-slate-500 mb-1.5 truncate">{label}</div>
      <div
        className={`text-[19px] font-semibold tabular-nums leading-none ${
          tone === 'bad' ? 'text-red-400' : tone === 'brand' ? 'text-[#20c58f]' : tone === 'muted' ? 'text-slate-400' : 'text-slate-100'
        }`}
      >
        {formatKr(value)}
      </div>
      <div className="text-[11px] text-slate-500 mt-1 truncate">{hint}</div>
    </div>
  )
}

function InvoiceGroup({
  title,
  subtitle,
  rows,
  describe,
  onOpen,
  onOpenImported,
}: {
  title: string
  subtitle: string
  rows: RecordInvoice[]
  describe: (inv: RecordInvoice) => string
  onOpen: (id: string) => void
  onOpenImported: (inv: RecordInvoice) => void
}) {
  const groupTotal = rows
    .filter((r) => (r.status ?? '') !== 'cancelled')
    .reduce((s, r) => s + Number(r.subtotal ?? 0), 0)

  return (
    <section>
      <div className="flex items-baseline gap-3 pb-1.5 border-b border-slate-800">
        <h3 className="text-sm font-semibold text-slate-100 truncate">{title}</h3>
        <span className="text-xs text-slate-500 truncate">{subtitle}</span>
        <span className="ml-auto text-xs text-slate-400 tabular-nums shrink-0">
          {formatKr(groupTotal)} <span className="text-slate-600">ex moms</span>
        </span>
      </div>
      <ul className="divide-y divide-slate-800/60 mt-1">
        {rows.map((inv) => {
          const status = invoiceStatus(inv)
          const meta = STATUS_META[status]
          const historical = !!inv.is_historical
          const variant: SlipVariant = historical ? 'historical' : status === 'partial' ? 'sent' : status
          const reachedIdx = status === 'partial' ? STEP_ORDER.indexOf('sent') : STEP_ORDER.indexOf(status)
          const remaining = remainingExVat(inv)
          const partlyPaid = remaining != null && remaining < Number(inv.subtotal ?? 0)

          const content = (
            <>
              <InvoiceSlip variant={variant} size={24} aged={historical} />
              <span className="text-xs text-slate-400 tabular-nums w-[76px] shrink-0">
                {formatMonthSv(inv.billing_period_start)}
              </span>
              <span className="text-sm text-slate-200 tabular-nums w-24 shrink-0 text-right">
                {formatKr(Number(inv.subtotal ?? 0))}
              </span>
              <span className={`flex items-center gap-1.5 w-24 shrink-0 ${meta.className}`}>
                <meta.Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="text-xs">{meta.label}</span>
              </span>
              {/* Mikrostegare: pending → skickad → betald */}
              {!historical && status !== 'cancelled' && (
                <span className="hidden sm:flex items-center gap-0.5 shrink-0" aria-hidden>
                  {STEP_ORDER.map((step, i) => (
                    <span key={step} className="flex items-center">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          status === 'overdue'
                            ? 'bg-red-400/70'
                            : reachedIdx >= i
                              ? 'bg-[#20c58f]'
                              : 'bg-slate-700'
                        }`}
                      />
                      {i < STEP_ORDER.length - 1 && (
                        <span
                          className={`w-2 h-px ${
                            status === 'overdue'
                              ? 'bg-red-400/40'
                              : reachedIdx > i
                                ? 'bg-[#20c58f]/50'
                                : 'bg-slate-700/60'
                          }`}
                        />
                      )}
                    </span>
                  ))}
                </span>
              )}
              <span className="text-xs text-slate-500 truncate min-w-0 flex-1">
                <span className="text-slate-400">{describe(inv)}</span>
                {inv.invoice_number && <span className="font-mono"> · {inv.invoice_number}</span>}
                {inv.due_date && status === 'overdue' && (
                  <span className="text-red-400"> · förföll {datum(inv.due_date)}</span>
                )}
                {partlyPaid && (status === 'overdue' || status === 'partial') && (
                  <span className={status === 'overdue' ? 'text-red-400' : 'text-amber-300'}>
                    {' '}· {formatKr(remaining)} kvar av {formatKr(Number(inv.subtotal ?? 0))}
                  </span>
                )}
              </span>
            </>
          )

          // Historik ägs av Fortnox eller det gamla systemet: öppnas i en läsvy
          // med rader, betalt och kvar att betala. Etiketten säger var den kommer från.
          if (historical) {
            // Bara F-nummer är hämtade ur Fortnox. Övrig historik skapades av
            // importen som antagande om betalda perioder och får inte se ut
            // som Fortnox-fakta (RBFG-fallet 2026-09-18).
            const fromFortnox = fakturaUrsprung(inv) === 'fortnox_import'
            return (
              <li key={inv.id}>
                <button
                  type="button"
                  onClick={() => onOpenImported(inv)}
                  className="w-full flex items-center gap-3 px-2 py-2 -mx-2 rounded-lg text-left hover:bg-slate-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] transition-colors group"
                  title={fromFortnox ? 'Hämtad från Fortnox, visa rader och saldo' : 'Skapad av importen som antagande om betald period, inte verifierad mot Fortnox'}
                >
                  {content}
                  <span className="ml-auto shrink-0 text-[11px] text-slate-500 whitespace-nowrap">{ursprungsmarkning(inv)}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-700 group-hover:text-[#20c58f] transition-colors shrink-0" />
                </button>
              </li>
            )
          }

          return (
            <li key={inv.id}>
              <button
                type="button"
                onClick={() => onOpen(inv.id)}
                className="w-full flex items-center gap-3 px-2 py-2 -mx-2 rounded-lg text-left hover:bg-slate-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] transition-colors group"
              >
                {content}
                <span className="ml-auto shrink-0 text-[11px] text-slate-500 whitespace-nowrap">{ursprungsmarkning(inv)}</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-700 group-hover:text-[#20c58f] transition-colors shrink-0" />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
