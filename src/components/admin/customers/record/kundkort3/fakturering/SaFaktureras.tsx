// src/components/admin/customers/record/kundkort3/fakturering/SaFaktureras.tsx
// Underfliken Så faktureras kunden (kundkort 3, etapp 11, skissens
// k_multi_fakt_så): meningen överst, reglerna med Varför och Ändra, och
// Kontrollera fakturorna som knapp.
//
// Reglerna: Årspremie (ändras under Priser och prislista), Perioder och
// Tilläggsstationer per avtal (avtalets faktureringsregler,
// kundkort2/FaktureringsRegler.tsx, öppnas här under listan), Flera avtal
// (samlingsfaktura eller en faktura per avtal), Ärenden utöver avtalet
// (AdhocGroupingRow, det enda stället valet görs), Fakturan skickas
// (InvoiceDeliveryPanel), Märkning på fakturan (avtalets referenser) och
// Kundnummer i Fortnox. Varför visar samma förklaringar som (i)-ikonerna
// (installningarHjalp.ts).

import { useState, type ReactNode } from 'react'
import { contractDisplayName, contractEffectiveAnnualValue, type RecordContract } from '../../../../../../hooks/useCustomerRecord'
import { adhocGroupingOf, ADHOC_GROUPING_LABEL } from '../../../../../../services/customerBillingService'
import { INVOICE_DELIVERY_LABEL, isInvoiceDeliveryMethod } from '../../../../../../shared/invoiceDelivery'
import { Icon } from '../../../../../icons/Icon'
import InvoiceDeliveryPanel from '../../../../invoicing/InvoiceDeliveryPanel'
import AdhocGroupingRow from '../../AdhocGroupingRow'
import { FakturorPerAvtalVal } from '../../kundkort2/KundensAvtalsfakturering'
import { AVTAL_HJALP, GRUPP_HJALP, KUND_HJALP } from '../../kundkort2/installningarHjalp'
import { findContract } from '../../kundkort2/selection'
import type { SettingsGroup } from '../../contractCompleteness'
import { useKundkort } from '../KundkortContext'
import { AvtalsGrupperFor, Mangder } from '../delar'
import { faktureringsMening, krText, periodText } from './regler'

const LANK_LITEN =
  'inline-flex items-center gap-1 min-h-[32px] text-xs text-[#20c58f] hover:underline underline-offset-4 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]'
const KNAPP_PRIMAR =
  'min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#20c58f] text-[#04281c] text-sm font-semibold hover:bg-[#1bb07f] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950'

/** En regel: etikett, värdet, Varför och Ändra (en handling eller en ruta under raden) */
function Regel({
  etikett,
  children,
  not,
  varfor,
  onAndra,
  andra,
}: {
  etikett: string
  children: ReactNode
  not?: ReactNode
  varfor: string
  /** Ändra leder till en annan plats (avtalets regler, Priser) */
  onAndra?: () => void
  /** Ändra öppnar en ruta under raden */
  andra?: ReactNode
}) {
  const [visaVarfor, setVisaVarfor] = useState(false)
  const [visaAndra, setVisaAndra] = useState(false)
  return (
    <div className="px-4 py-2.5 border-t border-slate-800/70 first:border-t-0 min-w-0">
      <div className="grid grid-cols-1 sm:grid-cols-[11rem_minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 items-baseline">
        <dt className="text-sm text-slate-400">{etikett}</dt>
        <dd className="text-sm text-slate-100 min-w-0 break-words">
          {children}
          {not ? <span className="block text-xs text-slate-500">{not}</span> : null}
        </dd>
        <dd className="flex items-center gap-x-4 -ml-0.5 sm:ml-0">
          <button type="button" onClick={() => setVisaVarfor((v) => !v)} aria-expanded={visaVarfor} className={LANK_LITEN}>
            <Icon name="allman.info" size={16} />
            Varför?
          </button>
          {(onAndra || andra) && (
            <button
              type="button"
              onClick={() => (onAndra ? onAndra() : setVisaAndra((v) => !v))}
              aria-expanded={andra ? visaAndra : undefined}
              className={LANK_LITEN}
            >
              {andra && visaAndra ? 'Stäng' : 'Ändra'}
            </button>
          )}
        </dd>
      </div>
      {visaVarfor && (
        <p className="mt-1.5 sm:ml-[12rem] rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm text-slate-300 max-w-[72ch]">{varfor}</p>
      )}
      {andra && visaAndra && <div className="mt-2 sm:ml-[12rem] min-w-0">{andra}</div>}
    </div>
  )
}

function forsta(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export default function SaFaktureras() {
  const k = useKundkort()
  return (
    <Mangder mangder={['premie', 'omfattning']} visaVidFel>
      {() => <Innehall key={k.customer.id} />}
    </Mangder>
  )
}

function Innehall() {
  const k = useKundkort()
  const papers = k.papers
  // Kundkortets avtalsfält utan riktigt avtal: kundraden bär rytmen
  const kundradsAvtal = k.model.contracts.filter((tc) => tc.contract.fromCustomerRow).map((tc) => tc.contract)
  const allaAvtal: RecordContract[] = papers.length > 0 ? papers : kundradsAvtal
  // Ett avtal valt i Du tittar på: reglerna per avtal gäller det avtalet
  const avtalen: RecordContract[] = k.selContract ? [k.selContract.contract] : allaAvtal
  const flera = avtalen.length > 1
  const samlingsfaktura = (k.root as unknown as { contract_invoice_mode?: string | null }).contract_invoice_mode === 'consolidated'
  const adhoc = adhocGroupingOf(k.customer.adhoc_invoice_grouping)
  const vagRaw = k.customer.invoice_delivery_method ?? k.root.invoice_delivery_method ?? null
  const vag = isInvoiceDeliveryMethod(vagRaw) ? vagRaw : null
  const mening = faktureringsMening({ avtal: allaAvtal, samlingsfaktura, arenden: adhoc, fakturavag: vag })

  const arssumma = papers.reduce((s, c) => s + contractEffectiveAnnualValue(c, k.data.premiumEvents.filter((e) => e.contract_id === c.id)), 0)
  const kanAndra = !!k.onDataChanged
  const oppnaGrupp = (contractId: string, grupp: SettingsGroup) => k.setSettingsOpen({ contractId, group: grupp, focusAnchor: false, jump: Date.now() })

  // Avtalets faktureringsregler öppna under listan (Ändra, Att rätta eller Avtalsdag att kontrollera)
  const oppen =
    k.settingsOpen && k.settingsOpen.contractId && (k.settingsOpen.group === 'fakturering' || k.settingsOpen.group === 'referenser')
      ? findContract(k.model, k.settingsOpen.contractId)
      : null

  const mottagare = vag === 'einvoice' ? k.root.organization_number : vag === 'email' ? k.customer.billing_email ?? k.root.billing_email : null

  return (
    <div className="flex flex-col gap-6 min-w-0">
      <p className="text-base text-slate-100 max-w-[80ch] leading-relaxed">{mening}</p>

      <dl className="rounded-2xl border border-slate-700">
        {papers.length > 0 && (
          <Regel
            etikett="Årspremie"
            varfor={AVTAL_HJALP.arspremie}
            not={papers.length > 1 ? `${papers.length} avtal` : undefined}
            onAndra={() => k.openSection('priser')}
          >
            {krText(arssumma)} per år
          </Regel>
        )}
        {avtalen.map((c) => (
          <Regel
            key={`period-${c.id}`}
            etikett="Perioder"
            not={flera ? contractDisplayName(c) : undefined}
            varfor={`${AVTAL_HJALP.frekvens} ${c.billing_anchor_mode === 'start_day' ? AVTAL_HJALP.avtalsar : AVTAL_HJALP.ankarmanad}`}
            onAndra={kanAndra ? () => oppnaGrupp(c.id, 'fakturering') : undefined}
          >
            {periodText(c)}
          </Regel>
        ))}
        {papers.length > 0 && (
          <Regel
            etikett="Flera avtal"
            varfor={KUND_HJALP.arspremierna}
            andra={papers.length > 1 && k.canEdit && k.onDataChanged ? <FakturorPerAvtalVal root={k.root} canEdit={k.canEdit} onChanged={k.handleChanged} /> : undefined}
          >
            {papers.length === 1
              ? 'Kunden har ett avtal'
              : samlingsfaktura
                ? 'Samlingsfaktura, en rad per avtal'
                : 'Enskilda fakturor, varje avtal för sig'}
          </Regel>
        )}
        <Regel
          etikett="Ärenden utöver avtalet"
          varfor={AVTAL_HJALP.arendenFaktureras}
          andra={
            k.canEdit ? (
              <AdhocGroupingRow utanEtikett customerId={k.customer.id} value={k.customer.adhoc_invoice_grouping} canEdit={k.canEdit} onSaved={() => k.onDataChanged?.()} />
            ) : undefined
          }
        >
          {forsta(ADHOC_GROUPING_LABEL[adhoc])}
        </Regel>
        {avtalen
          .filter((c) => !c.fromCustomerRow)
          .map((c) => (
            <Regel
              key={`tillagg-${c.id}`}
              etikett="Tilläggsstationer"
              not={flera ? contractDisplayName(c) : undefined}
              varfor={`${AVTAL_HJALP.tillaggsregler} ${AVTAL_HJALP.faktureringsgrupper}`}
              onAndra={kanAndra ? () => oppnaGrupp(c.id, 'fakturering') : undefined}
            >
              {c.addon_rules === 'v2' ? 'Följer premien' : 'Som tidigare, egen faktura i samband med årsfakturan'}
            </Regel>
          ))}
        <Regel
          etikett="Fakturan skickas"
          varfor={KUND_HJALP.fakturavag}
          andra={
            <InvoiceDeliveryPanel
              variant="sektion"
              customerId={k.customer.id}
              canEdit={k.canEdit}
              actorName={k.profile?.display_name || k.profile?.email || 'Okänd'}
              onSaved={() => k.onDataChanged?.()}
            />
          }
        >
          {vag ? `${INVOICE_DELIVERY_LABEL[vag]}${mottagare ? `: ${mottagare}` : ''}` : 'Fakturavägen är inte satt'}
        </Regel>
        {avtalen
          .filter((c) => !c.fromCustomerRow)
          .map((c) => {
            const tc = findContract(k.model, c.id)
            const utanKod = (tc?.units ?? []).filter((u) => !k.customerById.get(u.unitId)?.billing_reference).length
            const delar = [c.invoice_reference ? `Er referens: ${c.invoice_reference}` : null, c.diary_number ? `diarienummer ${c.diary_number}` : null].filter(Boolean)
            return (
              <Regel
                key={`ref-${c.id}`}
                etikett="Märkning på fakturan"
                not={[flera ? contractDisplayName(c) : null, utanKod > 0 ? `${utanKod} ${utanKod === 1 ? 'enhet saknar' : 'enheter saknar'} egen kod` : null]
                  .filter(Boolean)
                  .join(', ') || undefined}
                varfor={GRUPP_HJALP.referenser}
                onAndra={kanAndra ? () => oppnaGrupp(c.id, 'referenser') : undefined}
              >
                {delar.length > 0 ? delar.join(', ') : 'Ingen egen referens, kundens märkning används'}
              </Regel>
            )
          })}
        <Regel etikett="Kundnummer i Fortnox" varfor={KUND_HJALP.kundnummer}>
          {k.root.customer_number != null ? String(k.root.customer_number) : 'Saknas, fakturor kan inte skickas'}
        </Regel>
      </dl>

      {papers.length > 0 && k.onDataChanged && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-2">
          <button type="button" onClick={() => void k.fakturaKontroll.open()} disabled={k.fakturaKontroll.laddar} className={KNAPP_PRIMAR}>
            {k.fakturaKontroll.laddar && <Icon name="allman.laddar" size={16} className="animate-spin" />}
            Kontrollera fakturorna
          </button>
          <p className="text-xs text-slate-500 max-w-[60ch]">
            Räknar fram fakturaplanen ur avtalen och jämför med fakturorna. Du ser skillnaden och godkänner innan något skapas eller flyttas.
          </p>
        </div>
      )}

      {oppen && (
        <div id="avtalets-faktureringsregler" className="scroll-mt-24 min-w-0">
          <AvtalsGrupperFor tc={oppen} grupper={['fakturering', 'referenser']} rubrik={`Avtalets faktureringsregler${flera ? `, ${contractDisplayName(oppen.contract)}` : ''}`} />
        </div>
      )}
    </div>
  )
}
