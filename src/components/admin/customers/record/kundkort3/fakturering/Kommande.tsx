// src/components/admin/customers/record/kundkort3/fakturering/Kommande.tsx
// Underfliken Kommande i Fakturering och intäkter (kundkort 3, etapp 11,
// skissens k_multi_fakt_kommande). Planen är kundkortets delade plan
// (useFakturaplan, planCombinedShared): ingen ny hämtning här.
//
// En rad per kommande faktura: fakturadatum, vad, belopp och läge (Utkast
// finns eller Planerad), sedan perioden efter de planerade (Därefter).
// Varje rad har Varför den här fakturan?, byggd ur planerarens period och
// avtalets regel (regler.ts), och Förhandsvisa (utkastet eller fakturan som
// den kommer att se ut). Kan planen inte räknas fram visas felrutan med
// Försök igen, aldrig en snurra utan slut.

import { lazy, Suspense, useMemo, useState } from 'react'
import type { BillingPlanEntry } from '../../../../../../services/contractInvoiceGenerator'
import { contractDisplayName, customerRowName, type RecordContract } from '../../../../../../hooks/useCustomerRecord'
import { Icon } from '../../../../../icons/Icon'
import PlannedInvoicePreviewModal from '../../PlannedInvoicePreviewModal'
import type { BeyondPeriod } from '../../useUpcomingInvoices'
import { StatusPunkt } from '../../kundkort2/ui'
import { Laddar } from '../Felruta'
import { useKundkort } from '../KundkortContext'
import { PlanFelruta } from '../delar'
import { krText, varforDarefter, varforKommande } from './regler'

const InvoiceDetailModal = lazy(() => import('../../../../invoicing/InvoiceDetailModal'))

const SLAG_TEXT: Record<string, string> = {
  premium: 'Årspremie',
  equipment: 'Tilläggsstationer, per år',
  equipment_monthly: 'Tilläggsstationer, per månad',
  equipment_gap: 'Tillägg från utsättning',
}

const LANK_LITEN =
  'inline-flex items-center gap-1 min-h-[32px] text-xs text-[#20c58f] hover:underline underline-offset-4 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'

function Rad({
  datum,
  vad,
  belopp,
  lage,
  varfor,
  onForhandsvisa,
}: {
  datum: string
  vad: string
  belopp: number
  lage: { text: string; ton: 'bla' | 'gra' }
  varfor: string
  onForhandsvisa?: () => void
}) {
  const [oppen, setOppen] = useState(false)
  return (
    <li className="px-4 py-3">
      <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] sm:grid-cols-[6.5rem_minmax(0,1fr)_7rem_8rem] gap-x-4 gap-y-0.5 items-baseline">
        <span className="text-sm text-slate-300 tabular-nums">{datum}</span>
        <span className="text-sm text-slate-100 break-words">{vad}</span>
        <span className="col-start-2 sm:col-start-auto text-sm font-semibold text-slate-100 tabular-nums sm:text-right">{krText(belopp)}</span>
        <span className="col-start-2 sm:col-start-auto">
          <StatusPunkt ton={lage.ton === 'bla' ? 'bla' : 'gra'} className="!font-normal">
            {lage.text}
          </StatusPunkt>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 sm:pl-[7.5rem]">
        <button type="button" onClick={() => setOppen((o) => !o)} aria-expanded={oppen} className={LANK_LITEN}>
          <Icon name="allman.info" size={16} />
          Varför den här fakturan?
        </button>
        {onForhandsvisa && (
          <button type="button" onClick={onForhandsvisa} className={LANK_LITEN}>
            Förhandsvisa
          </button>
        )}
      </div>
      {oppen && <p className="mt-1 sm:ml-[7.5rem] rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm text-slate-300 max-w-[72ch]">{varfor}</p>}
    </li>
  )
}

export default function Kommande() {
  const k = useKundkort()
  const [openPlanned, setOpenPlanned] = useState<BillingPlanEntry | null>(null)
  const [openInvoiceId, setOpenInvoiceId] = useState<string | null>(null)

  const contractById = useMemo(() => new Map(k.data.contracts.map((c) => [c.id, c])), [k.data.contracts])
  const contractNames = useMemo(() => new Map(k.data.contracts.map((c) => [c.id, contractDisplayName(c)])), [k.data.contracts])
  // Ett avtal valt i Du tittar på: bara det avtalets fakturor (samlingsfakturan står kvar)
  const valtAvtal = k.selContract?.contract.id ?? null
  const upcoming = useMemo(
    () => (k.upcoming ?? []).filter((e) => !valtAvtal || e.consolidated || !e.contractId || e.contractId === valtAvtal),
    [k.upcoming, valtAvtal]
  )
  const beyond = useMemo<BeyondPeriod[]>(() => k.beyond.filter((b) => !valtAvtal || b.contract.id === valtAvtal), [k.beyond, valtAvtal])
  const flera = k.papers.length > 1

  if (k.upcomingError) return <PlanFelruta />
  if (k.upcoming === null) return <Laddar text="Räknar fram kommande fakturor ur avtalen" />
  if (k.model.contracts.length === 0) return <p className="text-sm text-slate-500">Kunden har inget avtal, så inga fakturor är planerade.</p>

  const avtalFor = (e: BillingPlanEntry): RecordContract | null =>
    (e.contractId ? contractById.get(e.contractId) : null) ?? (e.consolidated && k.papers.length === 1 ? k.papers[0] : null) ?? null

  const vadText = (e: BillingPlanEntry): string => {
    const p = e.planned!
    const slag = SLAG_TEXT[e.kind ?? 'premium'] ?? 'Årspremie'
    const namn = e.consolidated ? 'samlingsfaktura' : flera ? e.contractLabel ?? (e.contractId ? contractNames.get(e.contractId) : null) : null
    const vad = (e.kind ?? 'premium') === 'premium' ? `${slag} ${p.periodStart} till ${p.periodEnd}` : slag
    return namn ? `${vad}, ${namn}` : vad
  }

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {upcoming.length === 0 && beyond.length === 0 ? (
        <p className="text-sm text-slate-500">Inga kommande perioder: avtalet är uppsagt eller faktureringen pausad.</p>
      ) : (
        <ul className="rounded-2xl border border-slate-700 divide-y divide-slate-800/70">
          {upcoming.map((e, i) => {
            const p = e.planned!
            const finns = e.action !== 'create' && e.action !== 'later' && !!e.existingId
            return (
              <Rad
                key={`${e.contractId ?? 'k'}-${e.kind ?? 'premium'}-${p.periodStart}-${i}`}
                datum={p.invoiceDate}
                vad={vadText(e)}
                belopp={p.subtotal}
                lage={finns ? { text: 'Utkast finns', ton: 'bla' } : { text: 'Planerad', ton: 'gra' }}
                varfor={varforKommande(
                  {
                    kind: e.kind,
                    periodStart: p.periodStart,
                    periodEnd: p.periodEnd,
                    invoiceDate: p.invoiceDate,
                    creationDate: p.creationDate ?? null,
                    amount: p.amount,
                    subtotal: p.subtotal,
                    annualInForce: p.annualInForce,
                    utkastFinns: finns,
                    renewal: p.renewal,
                    consolidated: e.consolidated,
                    billingGroupName: e.billingGroupName ?? null,
                  },
                  avtalFor(e)
                )}
                onForhandsvisa={() => (finns ? setOpenInvoiceId(e.existingId!) : setOpenPlanned(e))}
              />
            )
          })}
          {beyond.map((b) => (
            <Rad
              key={`darefter-${b.contract.id}-${b.periodStart}`}
              datum={b.invoiceDate}
              vad={`Därefter: årspremie ${b.periodStart} till ${b.periodEnd}${flera ? `, ${contractDisplayName(b.contract)}` : ''}`}
              belopp={b.amount}
              lage={{ text: 'Om avtalet löper vidare', ton: 'gra' }}
              varfor={varforDarefter(b)}
            />
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500 max-w-[80ch]">
        Kommande fakturor räknas fram ur avtalen och finns inte i Fortnox förrän de skickas. Datumet är dagen fakturan skickas. Ärenden utöver avtalet
        faktureras när ärendet avslutas och står inte här.
      </p>

      {openInvoiceId && (
        <Suspense fallback={null}>
          <InvoiceDetailModal isOpen invoiceId={openInvoiceId} onClose={() => setOpenInvoiceId(null)} />
        </Suspense>
      )}
      {openPlanned && (
        <PlannedInvoicePreviewModal entry={openPlanned} customerName={customerRowName(k.root)} contractNames={contractNames} onClose={() => setOpenPlanned(null)} />
      )}
    </div>
  )
}
