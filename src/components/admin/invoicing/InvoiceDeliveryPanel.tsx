// src/components/admin/invoicing/InvoiceDeliveryPanel.tsx
// Fakturavägen: hur kunden får sina fakturor och vart. Vägen sätts automatiskt
// ur avtalet (src/shared/invoiceDelivery.ts). Rutan visar vägen, mottagaren,
// varför och vad som stod i avtalet. På kundsidan (Fakturering och intäkter,
// Så faktureras kunden, regeln Fakturan skickas) kan den ändras; ändringen sparas på kunden och Fortnox-kortet
// (InvoiceDeliveryService.saveChoice). I fakturan visas den bara.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Check, Mail, Pencil, RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'
import Input from '../../ui/Input'
import { InvoiceDeliveryService, type CustomerDelivery } from '../../../services/invoiceDeliveryService'
import {
  INVOICE_DELIVERY_LABEL,
  INVOICE_DELIVERY_METHODS,
  INVOICE_DELIVERY_SOURCE_LABEL,
  isInvoiceDeliveryMethod,
  isValidEmail,
  validateDeliveryChoice,
  type DeliveryCustomer,
  type DeliveryEvaluation,
  type InvoiceDeliveryMethod,
  type InvoiceDeliverySource,
} from '../../../shared/invoiceDelivery'
import { Fakta, FaktaLista, Sektion, StatusPunkt } from '../customers/record/kundkort2/ui'
import { SEKTION_LANK } from '../customers/record/kundkort2/styles'
import { KUND_HJALP } from '../customers/record/kundkort2/installningarHjalp'

interface InvoiceDeliveryPanelProps {
  customerId: string | null
  /** Får ändra vägen (kundsidan). I fakturan visas den bara. */
  canEdit: boolean
  /** Namnet som sparas som den som bekräftade */
  actorName: string
  /** Meddelas varje gång bedömningen laddats eller ändrats */
  onEvaluation?: (evaluation: DeliveryEvaluation | null) => void
  /** Laddar om när värdet ändras, t.ex. efter att kundraden skapats vid sändning */
  reloadKey?: number
  /** Efter sparat val, med kundraden som den ser ut nu */
  onSaved?: (owner: DeliveryCustomer) => void
  /** En rad (fakturan): väg och mottagare, varför vid hover. Varning vid saknad väg. */
  compact?: boolean
  /** 'sektion': kundkortets Inställningar, rubrik med linje och korta fakta. Standard är rutan. */
  variant?: 'ruta' | 'sektion'
  className?: string
}

const METHOD_HELP: Record<InvoiceDeliveryMethod, string> = {
  email: 'Fakturan mejlas från Fortnox till fakturamejlet.',
  einvoice: 'Fakturan går som e-faktura (Peppol) på organisationsnumret.',
  print: 'Fakturan skickas som brev till fakturaadressen.',
}

export default function InvoiceDeliveryPanel({
  customerId,
  canEdit,
  actorName,
  onEvaluation,
  reloadKey = 0,
  onSaved,
  compact = false,
  variant = 'ruta',
  className = '',
}: InvoiceDeliveryPanelProps) {
  const [delivery, setDelivery] = useState<CustomerDelivery | null>(null)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [method, setMethod] = useState<InvoiceDeliveryMethod | null>(null)
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [reference, setReference] = useState('')

  const load = useCallback(async () => {
    if (!customerId) {
      setDelivery(null)
      onEvaluation?.(null)
      return
    }
    setLoading(true)
    try {
      const d = await InvoiceDeliveryService.getForCustomer(customerId)
      setDelivery(d)
      onEvaluation?.(d?.evaluation ?? null)
      if (d) {
        const o = d.owner
        setMethod(isInvoiceDeliveryMethod(o.invoice_delivery_method) ? o.invoice_delivery_method : null)
        setEmail(o.billing_email ?? '')
        setAddress(o.billing_address ?? '')
        setReference(o.billing_reference ?? '')
      }
    } catch (err) {
      console.error('Kunde inte läsa fakturavägen:', err)
      onEvaluation?.(null)
    } finally {
      setLoading(false)
    }
    // onEvaluation hålls utanför beroendena: föräldern skickar en ny funktion varje rendering
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId])

  useEffect(() => {
    setEditing(false)
    load()
  }, [load, reloadKey])

  if (!customerId) return null
  if (loading && !delivery) {
    if (variant === 'sektion') {
      return (
        <Sektion rubrik="Fakturaväg" label="Fakturaväg" className={className}>
          <p className="text-sm text-slate-400 flex items-center gap-1.5">
            <RefreshCw className="w-3 h-3 animate-spin" /> Läser fakturavägen
          </p>
        </Sektion>
      )
    }
    return (
      <div className={`text-xs text-slate-500 flex items-center gap-1.5 ${className}`}>
        <RefreshCw className="w-3 h-3 animate-spin" /> Läser fakturavägen
      </div>
    )
  }
  if (!delivery) return null

  const { evaluation, owner, inheritedFromParent, contractBillingText } = delivery
  const showForm = canEdit && (editing || !evaluation.ok)
  const ownerMethod = isInvoiceDeliveryMethod(owner.invoice_delivery_method) ? owner.invoice_delivery_method : null
  const source = owner.invoice_delivery_source as InvoiceDeliverySource | null
  const contactEmail = isValidEmail(owner.contact_email) ? owner.contact_email!.trim() : null
  // Vart fakturan går och varför: sammanhanget för den som läser eller ändrar
  const destination = ownerMethod === 'email'
    ? owner.billing_email?.trim() || null
    : ownerMethod === 'print'
      ? owner.billing_address?.trim() || owner.contact_address?.trim() || null
      : ownerMethod === 'einvoice'
        ? `e-faktura på org.nr ${owner.organization_number ?? 'saknas'}`
        : null
  const why = source === 'ekonomi'
    ? `Ändrad för hand${owner.invoice_delivery_confirmed_by_name ? ` av ${owner.invoice_delivery_confirmed_by_name}` : ''}`
    : owner.invoice_delivery_confirmed_by_name
      ? `Satt automatiskt: ${owner.invoice_delivery_confirmed_by_name}`
      : source ? `Satt från ${INVOICE_DELIVERY_SOURCE_LABEL[source] ?? source}` : 'Satt automatiskt'
  const formError = method
    ? validateDeliveryChoice(
        { method, billingEmail: email, billingAddress: address, billingReference: reference },
        owner.organization_number
      )
    : 'Välj hur kunden ska få fakturan.'

  if (compact && evaluation.ok) {
    return (
      <div
        className={`flex items-center gap-2 min-w-0 text-xs text-slate-400 ${className}`}
        title={`${why}${contractBillingText ? `. I avtalet stod: ${contractBillingText}` : ''}`}
      >
        <Mail className="w-3.5 h-3.5 flex-shrink-0 text-slate-500" />
        <span className="flex-shrink-0">Fakturaväg:</span>
        <span className="font-medium text-slate-200 flex-shrink-0">{ownerMethod ? INVOICE_DELIVERY_LABEL[ownerMethod] : ''}</span>
        {destination && <span className="truncate">till {destination}</span>}
      </div>
    )
  }

  const handleSave = async () => {
    if (!method || formError) return
    setSaving(true)
    try {
      const saved = await InvoiceDeliveryService.saveChoice(owner.id, {
        method,
        billingEmail: email,
        billingAddress: address,
        billingReference: reference,
      }, actorName)
      toast.success(
        owner.customer_number
          ? `Fakturavägen är sparad och Fortnox-kortet ${owner.customer_number} uppdaterat`
          : 'Fakturavägen är sparad. Fortnox-kortet får den när kunden läggs upp.'
      )
      setEditing(false)
      onSaved?.(saved)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte spara fakturavägen')
    } finally {
      setSaving(false)
    }
  }

  const form = showForm ? (
      <div className="mt-3 space-y-3">
        {inheritedFromParent && owner.company_name && (
          <p className="text-[11px] text-slate-400">
            Enheten faktureras på {owner.company_name}s Fortnox-kort. Valet gäller hela kunden.
          </p>
        )}
        <fieldset>
          <legend className="block text-xs font-medium text-slate-400 mb-1">Hur ska kunden få fakturan?</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {INVOICE_DELIVERY_METHODS.map(m => (
              <label key={m} className="flex items-center gap-1.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name={`fakturavag-${owner.id}`}
                  checked={method === m}
                  onChange={() => setMethod(m)}
                  className="accent-[#20c58f]"
                />
                {INVOICE_DELIVERY_LABEL[m]}
              </label>
            ))}
          </div>
          {method && <p className="text-[11px] text-slate-500 mt-1">{METHOD_HELP[method]}</p>}
        </fieldset>

        <Input
          label={method === 'email' ? 'Fakturamejl' : 'Fakturamejl (valfritt)'}
          type="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="faktura@kund.se"
          required={method === 'email'}
        />
        {/* Genväg: kontaktpersonens e-post fylls bara i fältet, aldrig sparad
            av sig själv. Visas när den finns och inte redan står där. */}
        {contactEmail && contactEmail.toLowerCase() !== email.trim().toLowerCase() && (
          <button
            type="button"
            onClick={() => { setEmail(contactEmail); if (!method) setMethod('email') }}
            className="-mt-1.5 text-xs text-[#20c58f] hover:underline text-left break-all"
          >
            Använd kontaktpersonens e-post ({contactEmail})
          </button>
        )}
        <Input
          label={method === 'print' ? 'Fakturaadress' : 'Fakturaadress (valfritt)'}
          value={address}
          onChange={e => setAddress(e.target.value)}
          placeholder="Box 123, 831 90 Östersund"
          helperText="Gata eller box, postnummer och ort. Det kunden skrev i avtalet står här tills du rättar det."
          required={method === 'print'}
        />
        <Input
          label="Er referens (valfritt)"
          value={reference}
          onChange={e => setReference(e.target.value)}
          placeholder="T.ex. Ansvar 28310"
          helperText="Kundens referens eller ansvarskod. Står på alla kundens fakturor."
        />

        {formError && method && <p className="text-xs text-amber-300">{formError}</p>}

        <div className="flex items-center justify-end gap-2">
          {editing && evaluation.ok && (
            <button
              type="button"
              onClick={() => { setEditing(false); load() }}
              className="px-3 py-1.5 text-sm text-slate-300 hover:text-white rounded-lg transition-colors"
            >
              Avbryt
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !!formError}
            className="flex items-center gap-2 px-3 py-1.5 bg-[#20c58f] hover:bg-[#1bb07e] text-sm text-[#fff] rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            {saving ? 'Sparar...' : owner.customer_number ? 'Spara och uppdatera Fortnox' : 'Spara fakturaväg'}
          </button>
        </div>
      </div>
  ) : null

  if (variant === 'sektion') {
    // Kundkortets Inställningar: sektion med rubrik och linje, korta fakta i stället för ruta
    return (
      <Sektion
        rubrik="Fakturaväg"
        label="Fakturaväg"
        hjalp={KUND_HJALP.fakturavag}
        className={className}
        hoger={
          canEdit && evaluation.ok && !editing ? (
            <button type="button" onClick={() => setEditing(true)} className={SEKTION_LANK}>
              Ändra
            </button>
          ) : null
        }
      >
        <FaktaLista>
          <Fakta etikett="Väg" bred hjalp={KUND_HJALP.vag}>
            {evaluation.ok ? (
              ownerMethod ? INVOICE_DELIVERY_LABEL[ownerMethod] : 'saknas'
            ) : (
              <StatusPunkt ton="gul">{evaluation.message}</StatusPunkt>
            )}
          </Fakta>
          {evaluation.ok && !editing && destination && (
            <Fakta etikett="Till" bred>
              {destination}
            </Fakta>
          )}
          {evaluation.ok && !editing && (
            <Fakta etikett="Varför" bred>
              <span className="text-slate-300">
                {why}
                {owner.invoice_delivery_confirmed_at ? ` · ${owner.invoice_delivery_confirmed_at.slice(0, 10)}` : ''}
                {inheritedFromParent && owner.company_name ? ` · gäller via ${owner.company_name}` : ''}
              </span>
            </Fakta>
          )}
          {contractBillingText && (editing || (evaluation.ok && contractBillingText !== destination)) && (
            <Fakta etikett="I avtalet stod" bred>
              <span className="text-slate-300">{contractBillingText}</span>
            </Fakta>
          )}
        </FaktaLista>
        {form && <div className="sm:max-w-xl">{form}</div>}
      </Sektion>
    )
  }

  return (
    <div
      className={`p-3 rounded-xl border ${
        evaluation.ok ? 'bg-slate-800/30 border-slate-700' : 'bg-slate-800/30 border-amber-500/40'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {evaluation.ok
            ? <Mail className="w-4 h-4 text-slate-400 flex-shrink-0" />
            : <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />}
          <span className="text-sm font-semibold text-white">Fakturaväg</span>
          {ownerMethod && (
            <span className="text-sm text-slate-200 truncate">
              {INVOICE_DELIVERY_LABEL[ownerMethod]}
            </span>
          )}
        </div>
        {canEdit && evaluation.ok && !editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="p-1 text-slate-400 hover:text-white rounded transition-colors"
            title="Ändra fakturaväg"
            aria-label="Ändra fakturaväg"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {evaluation.ok && !editing && (
        <div className="mt-1.5 space-y-0.5">
          {destination && (
            <p className="text-xs text-slate-300 break-words">Till: {destination}</p>
          )}
          <p className="text-[11px] text-slate-500">
            {why}
            {owner.invoice_delivery_confirmed_at ? ` · ${owner.invoice_delivery_confirmed_at.slice(0, 10)}` : ''}
            {inheritedFromParent && owner.company_name ? ` · gäller via ${owner.company_name}` : ''}
          </p>
          {contractBillingText && contractBillingText !== destination && (
            <p className="text-[11px] text-slate-500 break-words">I avtalet stod: {contractBillingText}</p>
          )}
        </div>
      )}

      {!evaluation.ok && (
        <p className="text-xs text-amber-300 mt-1">{evaluation.message}</p>
      )}
      {editing && contractBillingText && (
        <p className="text-[11px] text-slate-400 mt-1 break-words">I avtalet stod: {contractBillingText}</p>
      )}

      {form}
    </div>
  )
}
