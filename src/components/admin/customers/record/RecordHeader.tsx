// src/components/admin/customers/record/RecordHeader.tsx
// Sidhuvud för kundsidan — inga kort, bara textrader:
//   Namn                                   [Redigera kund]
//   #3558 ✓ Fortnox · Org.nr … · Multisite · 5 enheter · Säljare: …
//   83 628 kr/år över 2 avtal · Nästa: avtalet löper ut 28 feb 2029

import { Fragment } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, CornerLeftUp, ExternalLink } from 'lucide-react'
import {
  customerRowName,
  formatKr,
  type RecordCustomer,
} from '../../../../hooks/useCustomerRecord'
import type { RecordTimelineEvent } from './ContractTimelineList'
import { regionalKindLabel } from '../../../../shared/siteHierarchy'
import { datum, raknaEnheterAvAntal } from '../../../../shared/kundkortTal'
import { Icon } from '../../../icons/Icon'

interface Props {
  /** Raden som visas (org eller enhet) */
  customer: RecordCustomer
  root: RecordCustomer
  unitsCount: number
  /** Regionskund: antal regioner bland enheterna (resten är vanliga enheter) */
  regionsCount?: number
  /** Regionskund: regionen en vanlig enhet ligger i */
  regionName?: string | null
  /** Summa av familjens aktiva avtals annual_value */
  familyAnnualValue: number
  activeContractsCount: number
  /** T.ex. "1 på organisationen, 4 på enheterna" — null för icke-multisite */
  contractDistribution?: string | null
  nextEvent: RecordTimelineEvent | null
  /** T.ex. "/admin/befintliga-kunder" */
  basePath: string
  /**
   * Kundkortet: Redigera kund öppnar avsnittet Kunduppgifter, där samma
   * redigeringsruta som i kundlistan öppnas. Utan den (peek i kundlistan)
   * öppnas rutan i kundlistan som förut.
   */
  onRedigera?: () => void
}

function FortnoxStatus({ customer, root }: { customer: RecordCustomer; root: RecordCustomer }) {
  const isUnit = !!customer.parent_customer_id

  // Enhet utan eget kundnummer → faktureras via huvudkontoret
  if (isUnit && customer.customer_number == null) {
    return (
      <span className="flex items-center gap-1 text-slate-400">
        <CornerLeftUp className="w-3 h-3" />
        faktureras via HK{root.customer_number != null && <span className="font-mono"> #{root.customer_number}</span>}
      </span>
    )
  }

  // Normalläge för nya kunder: numret ges av Fortnox när första fakturan
  // skickas som utkast (allocate-customer), inte i förväg
  if (customer.customer_number == null) {
    return <span className="text-slate-400">Kundnummer ges vid första Fortnox-utkastet</span>
  }

  return (
    <span className="flex items-center gap-2">
      <span className="font-mono text-slate-300">#{customer.customer_number}</span>
      {customer.fortnox_verified_at ? (
        <span className="flex items-center gap-1 text-slate-400">
          <span className="w-1.5 h-1.5 rounded-full bg-[#20c58f]" aria-hidden />
          Fortnox
        </span>
      ) : (
        <span className="flex items-center gap-1 text-amber-400">
          <AlertTriangle className="w-3 h-3" />
          Ej verifierad mot Fortnox
        </span>
      )}
    </span>
  )
}

export default function RecordHeader({
  customer,
  root,
  unitsCount,
  regionsCount = 0,
  regionName = null,
  familyAnnualValue,
  activeContractsCount,
  contractDistribution,
  nextEvent,
  basePath,
  onRedigera,
}: Props) {
  const navigate = useNavigate()
  const isUnit = !!customer.parent_customer_id
  const orgNumber = customer.organization_number ?? root.organization_number
  const isMultisite = root.is_multisite || unitsCount > 0

  const metaSegments: React.ReactNode[] = []
  metaSegments.push(<FortnoxStatus key="fortnox" customer={customer} root={root} />)
  if (orgNumber) metaSegments.push(<span key="orgnr">Org.nr {orgNumber}</span>)
  // Regioner räknas aldrig som enheter (kundkortTal.raknaEnheter)
  const antalEnheter = raknaEnheterAvAntal(!!root.is_regional, unitsCount, regionsCount)
  if (isMultisite && root.is_regional) {
    metaSegments.push(<span key="multisite">Regionskund</span>)
    metaSegments.push(
      <span key="regions" className="tabular-nums">
        {antalEnheter.regioner} {antalEnheter.regioner === 1 ? 'region' : 'regioner'}
      </span>
    )
    metaSegments.push(
      <span key="units" className="tabular-nums">
        {antalEnheter.enheter} {antalEnheter.enheter === 1 ? 'enhet' : 'enheter'}
      </span>
    )
  } else if (isMultisite) {
    metaSegments.push(<span key="multisite">Multisite</span>)
    metaSegments.push(
      <span key="units" className="tabular-nums">
        {antalEnheter.enheter} {antalEnheter.enheter === 1 ? 'enhet' : 'enheter'}
      </span>
    )
  }
  if (isUnit && regionName) metaSegments.push(<span key="region">Ligger i region {regionName}</span>)
  const salesPerson = customer.sales_person ?? root.sales_person
  if (salesPerson) metaSegments.push(<span key="sales">Säljare: {salesPerson}</span>)

  return (
    <header>
      {/* Enhetsvy: länk upp till org-radens sida */}
      {isUnit && (
        <Link
          to={`${basePath}/${root.id}`}
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-[#20c58f] transition-colors mb-1"
        >
          <CornerLeftUp className="w-3 h-3" />
          {root.company_name}
        </Link>
      )}

      <div className="flex items-start justify-between gap-4">
        <h1 className="text-2xl font-semibold text-slate-100 truncate">
          {customerRowName(customer)}
          {isUnit && (
            <span className="text-slate-500 text-lg font-normal ml-2">
              {regionalKindLabel(customer, root)?.toLowerCase() ?? 'enhet'}
            </span>
          )}
        </h1>
        {onRedigera ? (
          <button
            type="button"
            onClick={onRedigera}
            className="flex items-center gap-1.5 shrink-0 mt-1 text-xs text-slate-400 hover:text-[#20c58f] transition-colors"
          >
            <Icon name="rapport.penna" size={16} />
            Redigera kund
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate(`${basePath}?edit=${(root ?? customer).id}`)}
            className="flex items-center gap-1.5 shrink-0 mt-1 text-xs text-slate-400 hover:text-[#20c58f] transition-colors"
          >
            Redigera kund
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Metarad */}
      <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1.5 text-xs text-slate-400">
        {metaSegments.map((segment, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="text-slate-700">·</span>}
            {segment}
          </Fragment>
        ))}
      </div>

      {/* Värde + nästa händelse */}
      <div className="mt-1.5 text-sm text-slate-300 tabular-nums">
        {familyAnnualValue > 0 ? (
          <span>
            {/* "aktiva/aktivt" utskrivet: siffran räknar bara LEVANDE avtal,
                medan fliken "Avtal (n)" även räknar avslutade. Utan ordet ser
                de två siffrorna ut att motsäga varandra. */}
            {formatKr(familyAnnualValue)}/år över {activeContractsCount}{' '}
            {activeContractsCount === 1 ? 'aktivt avtal' : 'aktiva avtal'}
            {contractDistribution ? ` (${contractDistribution})` : ''}
          </span>
        ) : (
          <span className="text-slate-500">
            {activeContractsCount > 0
              ? `${activeContractsCount} avtal utan fast årsvärde${contractDistribution ? ` (${contractDistribution})` : ''}`
              : 'Inga aktiva avtal'}
          </span>
        )}
        {nextEvent && (
          <span className="text-slate-400">
            {' '}· Nästa: {nextEvent.title.toLowerCase()} {datum(nextEvent.date)}
          </span>
        )}
      </div>
    </header>
  )
}
