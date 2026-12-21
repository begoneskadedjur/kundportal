// src/components/admin/customers/record/kundkort3/avsnitt/Kunduppgifter.tsx
// Avsnittet Kunduppgifter (etapp 12). Kundens uppgifter mot Fortnox
// (företagsnamn, kundnummer med Fortnox-läge, org.nr, kundgrupp, adress, Er
// referens) och vem vi pratar med (kontakt, säljare, kundansvarig).
// Redigera öppnar samma redigeringsruta som kundlistan (EditCustomerModal)
// här i kortet, och den sparar precis som i kundlistan. Fortnox gäller för
// namn och org.nr: skiljer sig portalen från kundkortet i Fortnox visas
// Fortnox värde under raden.
//
// Raden som visas är samma som huvudet visar: en enhet med eget kundnummer
// (eget Fortnox-kort) visar sina egna uppgifter, annars visas kunden.

import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../../../../../../lib/supabase'
import { CustomerGroupService } from '../../../../../../services/customerGroupService'
import { orgDigits } from '../../../../../../shared/fortnoxCustomerNumbers'
import { customerRowName, type RecordCustomer } from '../../../../../../hooks/useCustomerRecord'
import { Icon } from '../../../../../icons/Icon'
import EditCustomerModal from '../../../EditCustomerModal'
import { KUND_HJALP } from '../../kundkort2/installningarHjalp'
import { SEKTION_LANK } from '../../kundkort2/styles'
import { MedTips, Sektion, StatusPunkt } from '../../kundkort2/ui'
import { useKundkort } from '../KundkortContext'
import { AVSNITT, type AvsnittId, type FaktureringUnder } from '../avsnitt'

const HJALP_KUNDEN =
  'Kundens uppgifter mot Fortnox och på fakturorna. Fortnox gäller för namn och organisationsnummer: företagsnamnet ska vara det juridiska namnet som på kundkortet i Fortnox. Redigera öppnar samma ruta som i kundlistan.'
const HJALP_KONTAKT =
  'Vem hos kunden vi pratar med och vem hos BeGone som säljer och ansvarar för kunden. Kundansvarig på avtalet gäller före den här, när avtalet har en egen.'
const HJALP_KUNDGRUPP = 'Kundgruppen i Fortnox. Den styr vilken nummerserie kundnumret tas ur när kunden läggs upp i Fortnox.'

/** Raden i Fortnox-spegeln för kundnumret */
interface FortnoxKort {
  name: string | null
  organisation_number: string | null
  active: boolean
  missing_since: string | null
}

type Spegel = { lage: 'laddar' } | { lage: 'klar'; kort: FortnoxKort | null } | { lage: 'fel' }

/** Kundkortet i Fortnox-spegeln och kundgruppens namn, bara läsning */
function useFortnoxUppgifter(rad: RecordCustomer) {
  const [spegel, setSpegel] = useState<Spegel>({ lage: 'laddar' })
  const [grupp, setGrupp] = useState<string | null>(null)
  const nummer = rad.customer_number != null ? String(rad.customer_number) : null
  const gruppId = rad.customer_group_id ?? null

  useEffect(() => {
    let avbruten = false
    if (!nummer) {
      setSpegel({ lage: 'klar', kort: null })
      return
    }
    setSpegel({ lage: 'laddar' })
    supabase
      .from('fortnox_customer_numbers')
      .select('name, organisation_number, active, missing_since')
      .eq('customer_number', nummer)
      .maybeSingle()
      .then(({ data, error }) => {
        if (avbruten) return
        if (error) setSpegel({ lage: 'fel' })
        else setSpegel({ lage: 'klar', kort: (data as FortnoxKort | null) ?? null })
      })
    return () => {
      avbruten = true
    }
  }, [nummer])

  useEffect(() => {
    let avbruten = false
    if (!gruppId) {
      setGrupp(null)
      return
    }
    CustomerGroupService.getGroupById(gruppId)
      .then((g) => {
        if (!avbruten) setGrupp(g?.name ?? null)
      })
      .catch(() => {
        if (!avbruten) setGrupp(null)
      })
    return () => {
      avbruten = true
    }
  }, [gruppId])

  return { spegel, grupp }
}

const normNamn = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/** En rad: etikett till vänster, värdet och en liten not under */
function Rad({ etikett, hjalp, children, not }: { etikett: string; hjalp?: string; children: ReactNode; not?: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] sm:grid-cols-[10rem_minmax(0,1fr)] gap-3 py-2.5 border-b border-slate-800/70 text-sm min-w-0">
      <dt className="text-slate-400 min-w-0">
        {hjalp ? (
          <MedTips hjalp={hjalp} etikett={etikett}>
            <span>{etikett}</span>
          </MedTips>
        ) : (
          etikett
        )}
      </dt>
      <dd className="min-w-0 text-slate-100 break-words">
        {children}
        {not ? <div className="text-xs text-slate-500 mt-0.5">{not}</div> : null}
      </dd>
    </div>
  )
}

function Saknas() {
  return <span className="text-slate-500">saknas</span>
}

function varde(v: string | null | undefined): ReactNode {
  const t = (v ?? '').trim()
  return t ? t : <Saknas />
}

function RedigeraLank({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={SEKTION_LANK}>
      <Icon name="rapport.penna" size={16} />
      Redigera
    </button>
  )
}

/** Länkrad till avsnittet där något ändras */
function TillAvsnitt({ text, avsnitt, under }: { text: string; avsnitt: AvsnittId; under?: FaktureringUnder }) {
  const k = useKundkort()
  return (
    <button
      type="button"
      onClick={() => k.openSection(avsnitt, under ? { under } : undefined)}
      className="group flex items-center justify-between gap-3 min-h-[44px] border-b border-slate-800/70 text-sm text-slate-200 hover:text-[#20c58f] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
    >
      <span className="min-w-0">{text}</span>
      <span className="inline-flex items-center gap-1 text-xs text-slate-500 group-hover:text-[#20c58f] shrink-0">
        {AVSNITT[avsnitt].rubrik}
        <Icon name="allman.chevron" size={16} />
      </span>
    </button>
  )
}

export default function Kunduppgifter() {
  const k = useKundkort()
  const { root, customer, units } = k
  // Samma rad som huvudet: en enhet med eget kundnummer har eget Fortnox-kort
  const rad = customer.parent_customer_id && customer.customer_number != null ? customer : root
  const arEnhet = rad.id !== root.id
  const { spegel, grupp } = useFortnoxUppgifter(rad)
  const [redigerar, setRedigerar] = useState(false)

  const kort = spegel.lage === 'klar' ? spegel.kort : null
  const namnSkiljer = !!kort?.name && normNamn(kort.name) !== normNamn(rad.company_name)
  const orgSkiljer = !!kort?.organisation_number && orgDigits(kort.organisation_number) !== orgDigits(rad.organization_number)

  // Kundnumret mot Fortnox: samma läge som huvudet (verifierat eller inte),
  // och spegelns kort när det säger något mer
  let fortnoxLage: ReactNode
  let fortnoxNot: ReactNode = null
  if (rad.customer_number == null) {
    fortnoxLage = <span className="text-slate-400">ges vid första Fortnox-utkastet</span>
  } else {
    fortnoxLage = rad.fortnox_verified_at ? (
      <StatusPunkt ton="gron">stämmer med Fortnox</StatusPunkt>
    ) : (
      <StatusPunkt ton="gul">ej verifierat mot Fortnox</StatusPunkt>
    )
    if (spegel.lage === 'klar' && !kort) fortnoxNot = 'Numret finns inte bland kunderna i Fortnox.'
    else if (kort && !kort.active) fortnoxNot = 'Kundkortet är inaktivt i Fortnox.'
    else fortnoxNot = 'Fakturorna skickas mot numret i Fortnox.'
  }

  const redigera = k.canEdit ? <RedigeraLank onClick={() => setRedigerar(true)} /> : null

  const fakturaAdress = rad.billing_address?.trim() && rad.billing_address.trim() !== (rad.contact_address ?? '').trim() ? rad.billing_address : null

  return (
    <div className="flex flex-col gap-10 min-w-0">
      {arEnhet && (
        <p className="text-sm text-slate-400">
          {customerRowName(rad)} har eget kundnummer och eget kundkort i Fortnox. Uppgifterna nedan gäller {customerRowName(rad)}.
        </p>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-10 min-w-0">
        <Sektion rubrik="Kunden" label="Kunden" hjalp={HJALP_KUNDEN} className="min-w-0" hoger={redigera}>
          <dl>
            <Rad etikett="Företagsnamn" not={namnSkiljer ? <span className="text-amber-500">I Fortnox: {kort?.name}</span> : null}>
              {varde(rad.company_name)}
            </Rad>
            <Rad etikett="Kundnummer" hjalp={KUND_HJALP.kundnummer} not={fortnoxNot}>
              {rad.customer_number != null ? (
                <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="tabular-nums">{rad.customer_number}</span>
                  {fortnoxLage}
                </span>
              ) : (
                <span className="inline-flex flex-wrap items-center gap-x-2.5">
                  <Saknas />
                  {fortnoxLage}
                </span>
              )}
            </Rad>
            <Rad
              etikett="Org.nr"
              hjalp={KUND_HJALP.orgnr}
              not={orgSkiljer ? <span className="text-amber-500 tabular-nums">I Fortnox: {kort?.organisation_number}</span> : null}
            >
              <span className="tabular-nums">{varde(rad.organization_number)}</span>
            </Rad>
            <Rad etikett="Kundgrupp" hjalp={HJALP_KUNDGRUPP}>
              {rad.customer_group_id ? grupp ?? <span className="text-slate-500">hämtas</span> : <Saknas />}
            </Rad>
            <Rad etikett="Adress" not={fakturaAdress ? `Fakturaadress: ${fakturaAdress}` : null}>
              {varde(rad.contact_address)}
            </Rad>
            <Rad etikett="Er referens" hjalp={KUND_HJALP.erReferens} not="Används sist, när enhet och avtal saknar egen.">
              {varde(rad.billing_reference)}
            </Rad>
          </dl>
          {spegel.lage === 'fel' && <p className="text-xs text-slate-500 mt-2">Kunde inte läsa kundkortet i Fortnox-spegeln. Uppgifterna ovan är portalens.</p>}
        </Sektion>

        <Sektion rubrik="Kontakt och ansvar" label="Kontakt och ansvar" hjalp={HJALP_KONTAKT} className="min-w-0" hoger={redigera}>
          <dl>
            <Rad etikett="Kontaktperson">{varde(rad.contact_person)}</Rad>
            <Rad etikett="E-post">{varde(rad.contact_email)}</Rad>
            <Rad etikett="Telefon">
              <span className="tabular-nums">{varde(rad.contact_phone)}</span>
            </Rad>
            <Rad etikett="Säljare">{varde(rad.sales_person)}</Rad>
            <Rad etikett="Kundansvarig" not="Visas när avtalet saknar egen kundansvarig.">
              {varde(rad.assigned_account_manager)}
            </Rad>
          </dl>
        </Sektion>
      </div>

      <Sektion rubrik="Det som inte ändras här" label="Det som inte ändras här">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
          <TillAvsnitt text="Hur och vart fakturorna skickas" avsnitt="fakturering" under="sa" />
          <TillAvsnitt text="Betalningsspärr" avsnitt="fakturering" under="sparr" />
          <TillAvsnitt text={units.length > 0 ? 'Enheternas adresser och koder' : 'Platsens adress'} avsnitt="enheter" />
          <TillAvsnitt text="Vem hos kunden som kan logga in" avsnitt="inloggning" />
        </div>
      </Sektion>

      {redigerar && (
        <EditCustomerModal
          customer={rad}
          isOpen
          onClose={() => setRedigerar(false)}
          onSave={() => {
            void k.handleChanged()
          }}
        />
      )}
    </div>
  )
}
