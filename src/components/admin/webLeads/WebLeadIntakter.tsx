// src/components/admin/webLeads/WebLeadIntakter.tsx
// Leads (Webb): sektionen Ärenden och intäkter i förfrågans fönster. Visar allt som räknas till
// förfrågan (RPC:n web_inquiry_intakter): det först kopplade ärendet, kundens övriga ärenden inom
// 90 dagar, återbesök, ärenden bokade från en offert, offerter och avtal, med fakturorna och summan
// fakturerat exklusive moms. Kopplingarna räknas om varje natt; här kan personalen ta bort en
// felaktig koppling och lägga till ett ärende för hand. Båda räknar om utfallet direkt.
// Modalstandard: inget Card, status som text med statuspunkt, sekundära verktyg som ikonknappar.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import ConfirmModal from '../../ui/ConfirmModal'
import { Icon } from '../../icons/Icon'
import { WebInquiryService } from '../../../services/webInquiryService'
import { getContractStatusText, getContractTypeText } from '../../../services/contractService'
import { INVOICE_STATUS_CONFIG, type InvoiceStatus } from '../../../types/invoice'
import {
  INTAKT_ARENDE_VIA_LABEL,
  INTAKT_DOKUMENT_VIA_LABEL,
  type IntaktFaktura,
  type WebInquiryIntakter,
} from '../../../types/webInquiry'
import { kr } from '../marknad/marknadFormat'

interface Props {
  inquiryId: string
  /** Hämtas om när förfrågans ärende ändras. */
  arendeId: string | null
  /** Länk till ärendet, null när rollen inte öppnar ärenden. */
  arendeLank: (tabell: 'private_cases' | 'business_cases', caseId: string) => string | null
  /** Efter borttagning eller tillägg: förfrågans rad och historik hämtas om. */
  onAndrad: () => void
  /** Sant medan bekräftelsen är öppen, så att Escape inte stänger förfrågan. */
  onBekraftar: (oppen: boolean) => void
}

type AttTaBort = { koppling_id: string; text: string }

const EJ_SKICKAD: string[] = ['draft', 'ready']

/** Kort förklaring till en faktura som inte räknas. */
function ejRaknadText(f: IntaktFaktura): string {
  if (f.status === 'pending_approval') return 'räknas inte, väntar på godkännande'
  if (EJ_SKICKAD.includes(f.status)) return 'räknas inte, utkast'
  return 'räknas inte, före förfrågan'
}

/** Databasens fel är svenska och innehåller inga kunduppgifter. */
function felText(e: unknown, reserv: string): string {
  const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : ''
  return msg && msg.length < 200 ? msg : reserv
}

function Fakturor({ fakturor }: { fakturor: IntaktFaktura[] }) {
  if (fakturor.length === 0) return <p className="text-xs text-slate-500 mt-1">Ingen faktura</p>
  return (
    <ul className="mt-1 space-y-0.5">
      {fakturor.map((f) => {
        const cfg = INVOICE_STATUS_CONFIG[f.status as InvoiceStatus]
        return (
          <li key={f.id} className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs ${f.raknas ? '' : 'opacity-50'}`}>
            <span className="font-mono text-slate-300">{f.nummer || 'Utan nummer'}</span>
            <span className={`flex items-center gap-1.5 ${cfg?.color ?? 'text-slate-400'}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
              {cfg?.label ?? f.status}
            </span>
            {!f.raknas && <span className="text-slate-500">{ejRaknadText(f)}</span>}
            <span className="ml-auto text-white tabular-nums">{kr(f.belopp)}</span>
          </li>
        )
      })}
    </ul>
  )
}

export default function WebLeadIntakter({ inquiryId, arendeId, arendeLank, onAndrad, onBekraftar }: Props) {
  const [data, setData] = useState<WebInquiryIntakter | null>(null)
  const [laddar, setLaddar] = useState(false)
  const [nummer, setNummer] = useState('')
  const [sparar, setSparar] = useState(false)
  const [attTaBort, setAttTaBort] = useState<AttTaBort | null>(null)

  const ladda = useCallback(async () => {
    setLaddar(true)
    try {
      setData(await WebInquiryService.intakter(inquiryId))
    } catch {
      toast.error('Ärenden och intäkter kunde inte hämtas')
    } finally {
      setLaddar(false)
    }
  }, [inquiryId])

  useEffect(() => {
    setData(null)
    setNummer('')
    void ladda()
  }, [ladda, arendeId])

  const visaBekraftelse = (t: AttTaBort | null) => {
    setAttTaBort(t)
    onBekraftar(!!t)
  }

  const taBort = async () => {
    if (!attTaBort) return
    setSparar(true)
    try {
      await WebInquiryService.removeKoppling(attTaBort.koppling_id)
      toast.success('Kopplingen borttagen')
      visaBekraftelse(null)
      await ladda()
      onAndrad()
    } catch (e) {
      toast.error(felText(e, 'Kopplingen kunde inte tas bort'))
    } finally {
      setSparar(false)
    }
  }

  const laggTill = async () => {
    if (!nummer.trim()) return
    setSparar(true)
    try {
      await WebInquiryService.addKopplingArende(inquiryId, nummer)
      toast.success('Ärendet tillagt')
      setNummer('')
      await ladda()
      onAndrad()
    } catch (e) {
      toast.error(felText(e, 'Ärendet kunde inte läggas till'))
    } finally {
      setSparar(false)
    }
  }

  const tom = !!data && data.arenden.length === 0 && data.dokument.length === 0

  const taBortKnapp = (t: AttTaBort) => (
    <button
      type="button"
      disabled={sparar}
      onClick={() => visaBekraftelse(t)}
      className="flex-none w-11 h-11 -my-2 -mr-2 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-400 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
      aria-label="Ta bort kopplingen"
      title="Ta bort kopplingen"
    >
      <Icon name="allman.radera" size={16} className="w-4 h-4" />
    </button>
  )

  return (
    <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
      <h3 className="text-sm font-semibold text-white flex items-center gap-1.5 mb-2">
        <Icon name="sok.faktura" size={16} className="w-4 h-4 text-[#20c58f]" /> Ärenden och intäkter
      </h3>

      {!data && laddar ? (
        <p className="text-sm text-slate-500">Hämtar...</p>
      ) : tom ? (
        <p className="text-sm text-slate-500">Inget ärende är kopplat än.</p>
      ) : data ? (
        <ul className="space-y-2">
          {data.arenden.map((a) => {
            const lank = arendeLank(a.tabell, a.case_id)
            const namn = a.nummer ?? 'Återbesök'
            return (
              <li key={a.koppling_id} className="px-3 py-2 bg-slate-800/20 border border-slate-700/50 rounded-xl text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    {lank ? (
                      <Link to={lank} className={`text-[#20c58f] hover:underline ${a.nummer ? 'font-mono' : ''}`}>{namn}</Link>
                    ) : (
                      <span className={`text-white ${a.nummer ? 'font-mono' : ''}`}>{namn}</span>
                    )}
                    <span className="text-slate-400">{INTAKT_ARENDE_VIA_LABEL[a.via] ?? a.via}</span>
                    {a.status && <span className="text-slate-300">{a.status}</span>}
                  </p>
                  {a.kan_tas_bort && taBortKnapp({ koppling_id: a.koppling_id, text: `Ärende ${namn}` })}
                </div>
                <Fakturor fakturor={a.fakturor} />
              </li>
            )
          })}
          {data.dokument.map((d) => {
            const typ = getContractTypeText(d.typ)
            return (
              <li key={d.koppling_id} className="px-3 py-2 bg-slate-800/20 border border-slate-700/50 rounded-xl text-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="text-white">{typ}</span>
                    <span className="text-slate-400">{INTAKT_DOKUMENT_VIA_LABEL[d.via] ?? d.via}</span>
                    <span className="text-slate-300">{getContractStatusText(d.status as Parameters<typeof getContractStatusText>[0])}</span>
                    {d.varde != null && <span className="text-slate-300 tabular-nums">{kr(d.varde)}</span>}
                  </p>
                  {d.kan_tas_bort && taBortKnapp({ koppling_id: d.koppling_id, text: d.typ === 'offer' ? 'Offerten' : 'Avtalet' })}
                </div>
                {d.typ === 'contract' && <Fakturor fakturor={d.fakturor} />}
              </li>
            )
          })}
        </ul>
      ) : null}

      {data && !tom && (
        <div className="flex items-center justify-between gap-3 mt-2 pt-2 border-t border-slate-700/50 text-sm">
          <span className="text-slate-400">Fakturerat exkl. moms</span>
          <span className="text-white font-semibold tabular-nums">{kr(data.summa)}</span>
        </div>
      )}

      <form
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault()
          void laggTill()
        }}
      >
        <label className="block text-xs font-medium text-slate-400 mb-1" htmlFor={`wi-lagg-till-${inquiryId}`}>Lägg till ärende</label>
        <div className="flex gap-2">
          <input
            id={`wi-lagg-till-${inquiryId}`}
            value={nummer}
            onChange={(e) => setNummer(e.target.value)}
            placeholder="Ärendenummer, till exempel BE-0009012"
            maxLength={40}
            className="flex-1 min-w-0 px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
          />
          <button
            type="submit"
            disabled={sparar || !nummer.trim()}
            className="flex-none w-11 h-11 -my-1.5 flex items-center justify-center rounded-lg text-[#20c58f] hover:bg-slate-700/50 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
            aria-label="Lägg till ärende"
            title="Lägg till ärende"
          >
            <Icon name="allman.plus" size={20} className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-1">Kopplingarna räknas om varje natt. Det du tar bort läggs inte tillbaka.</p>
      </form>

      <ConfirmModal
        isOpen={!!attTaBort}
        onClose={() => {
          if (!sparar) visaBekraftelse(null)
        }}
        onConfirm={() => void taBort()}
        title="Ta bort kopplingen"
        message={`${attTaBort?.text ?? ''} räknas inte längre till förfrågan, och nattjobbet lägger inte tillbaka kopplingen. Summan räknas om direkt.`}
        confirmLabel="Ta bort"
        variant="danger"
        loading={sparar}
      />
    </div>
  )
}
