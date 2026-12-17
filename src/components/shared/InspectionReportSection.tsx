// src/components/shared/InspectionReportSection.tsx
// Kontrollrapport direkt i ärendemodalen (EditContractCaseModal, fliken Utförande).
// Visas bara när ärendet har en avslutad inspektionssession (station_inspection_sessions.case_id).
// Nedladdning (PDF/Excel) och e-postutskick återanvänder inspectionReportService - samma
// rapport som kunden hämtar under Kontrollrapporter i kundportalen.
import { useEffect, useState } from 'react'
import { ClipboardCheck, Download, FileSpreadsheet, Send } from 'lucide-react'
import toast from 'react-hot-toast'
import Button from '../ui/Button'
import CaseModalSection from './CaseModalSection'
import { getInspectionSessionByCaseId } from '../../services/inspectionSessionService'
import {
  generateInspectionPDF,
  generateInspectionExcel,
  sendInspectionReportEmail
} from '../../services/inspectionReportService'
import type { InspectionSessionWithRelations } from '../../types/inspectionSession'
import { MottagarFalt, useMottagare } from './rapportMottagare/MottagarFalt'

interface InspectionReportSectionProps {
  caseId: string
  caseNumber?: string
  /** Används om kundkortet saknar kontakt-e-post */
  fallbackEmail?: string
  fallbackContactName?: string
  /** Ändras när sessionen ska läsas om, till exempel efter att kontrollen klarmarkerats (nya arbetsvyn) */
  uppdateraNyckel?: number
}

function formatSessionDate(value: string | null | undefined): string {
  if (!value) return ''
  // Lokal svensk tid, ÅÅÅÅ-MM-DD
  return new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
}

export default function InspectionReportSection({
  caseId,
  caseNumber,
  fallbackEmail,
  fallbackContactName,
  uppdateraNyckel = 0
}: InspectionReportSectionProps) {
  const [session, setSession] = useState<InspectionSessionWithRelations | null>(null)
  const [downloading, setDownloading] = useState<'pdf' | 'excel' | null>(null)
  const [showSendForm, setShowSendForm] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let cancelled = false
    getInspectionSessionByCaseId(caseId).then(result => {
      if (!cancelled) setSession(result)
    })
    return () => { cancelled = true }
  }, [caseId, uppdateraNyckel])

  // Nytt ärende: töm sessionen (en omläsning av samma ärende behåller den som visas)
  useEffect(() => { setSession(null) }, [caseId])

  const customerEmail = session?.customer?.contact_email || fallbackEmail || ''
  const contactName = session?.customer?.contact_person || fallbackContactName || ''

  // Förifyll kundens kontaktadress när sessionen laddats. Fler mottagare kan läggas till,
  // ett mejl går till alla.
  const mottagare = useMottagare(customerEmail ? [customerEmail] : [])
  const { aterstall } = mottagare
  useEffect(() => {
    aterstall(customerEmail ? [customerEmail] : [])
  }, [customerEmail, aterstall])

  if (!session || session.status !== 'completed') return null

  const handleDownload = async (type: 'pdf' | 'excel') => {
    setDownloading(type)
    try {
      if (type === 'pdf') await generateInspectionPDF(session.id)
      else await generateInspectionExcel(session.id)
      toast.success(type === 'pdf' ? 'PDF nedladdad' : 'Excel nedladdad')
    } catch (error) {
      console.error('Kontrollrapport kunde inte skapas:', error)
      toast.error(error instanceof Error && error.message ? error.message : 'Kunde inte skapa rapporten')
    } finally {
      setDownloading(null)
    }
  }

  const lista = mottagare.slutlig
  const recipientValid = lista.length > 0 && !mottagare.utkastFel

  const handleSend = async () => {
    if (!recipientValid) return
    setSending(true)
    try {
      const ensam = lista.length === 1 ? lista[0].toLowerCase() : null
      const { sentTo } = await sendInspectionReportEmail(session.id, {
        to: lista,
        // Hälsningsfrasen används bara när enda mottagaren är kundens egen kontaktadress
        recipientName: customerEmail && ensam === customerEmail.toLowerCase() ? contactName : '',
        caseNumber,
        tillKund: true
      })
      toast.success(`Kontrollrapporten skickad till ${sentTo}`)
      setShowSendForm(false)
      setConfirming(false)
    } catch (error) {
      console.error('Kontrollrapport kunde inte skickas:', error)
      toast.error(error instanceof Error && error.message ? error.message : 'Kunde inte skicka rapporten', { duration: 8000 })
      setConfirming(false)
    } finally {
      setSending(false)
    }
  }

  const busy = downloading !== null || sending
  const completedDate = formatSessionDate(session.completed_at || session.created_at)

  return (
    <CaseModalSection icon={ClipboardCheck} iconClassName="text-[#20c58f]" title="Kontrollrapport">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex items-center gap-1.5 text-sm text-slate-300">
            <span className="w-1.5 h-1.5 rounded-full bg-[#20c58f]" />
            Kontrollrunda avslutad{completedDate ? ` ${completedDate}` : ''}
            {session.technician?.name ? <span className="text-slate-500">· {session.technician.name}</span> : null}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleDownload('pdf')}
              loading={downloading === 'pdf'}
              disabled={busy}
              className="gap-1.5 text-xs px-2.5 py-1"
            >
              {downloading !== 'pdf' && <Download className="w-3.5 h-3.5" />}
              PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleDownload('excel')}
              loading={downloading === 'excel'}
              disabled={busy}
              className="gap-1.5 text-xs px-2.5 py-1"
            >
              {downloading !== 'excel' && <FileSpreadsheet className="w-3.5 h-3.5" />}
              Excel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => { setShowSendForm(v => !v); setConfirming(false) }}
              disabled={busy}
              className="gap-1.5 text-xs px-2.5 py-1"
            >
              <Send className="w-3.5 h-3.5" />
              Skicka till kund
            </Button>
          </div>
        </div>

        {downloading === 'pdf' && (
          <p className="text-xs text-slate-500">PDF:en skapas med karta och planritningar, det kan ta upp till en halv minut.</p>
        )}

        {showSendForm && (
          <div className="p-3 bg-slate-800/20 border border-slate-700/50 rounded-xl space-y-2">
            <p className="text-xs font-medium text-slate-400">
              Mottagare{lista.length > 1 ? `, ett mejl till ${lista.length} adresser` : ''}
            </p>
            {/* Under bekräftelsen är listan låst, så att det som bekräftas är det som skickas */}
            <MottagarFalt
              id="inspection-report-recipient"
              varde={mottagare}
              arende={{ id: caseId, kalla: 'cases' }}
              disabled={sending || confirming}
              storlek="kompakt"
            />
            {!customerEmail && (
              <p className="text-xs text-amber-400">Kunden saknar kontakt-e-post i kundregistret, lägg till mottagare.</p>
            )}
            {!confirming && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setConfirming(true)}
                disabled={!recipientValid || sending}
                className="gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                Skicka
              </Button>
            )}

            {confirming && (
              <div className="pt-2 border-t border-slate-700/50 flex flex-col sm:flex-row sm:items-center gap-2">
                <p className="text-sm text-slate-300 flex-1">
                  Skicka kontrollrapporten som PDF till <span className="font-medium text-white break-all">{lista.join(', ')}</span>?
                </p>
                <div className="flex items-center gap-1.5">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={sending}>
                    Avbryt
                  </Button>
                  <Button type="button" variant="primary" size="sm" onClick={handleSend} loading={sending}>
                    Bekräfta och skicka
                  </Button>
                </div>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Rapporten skickas från noreply@begone.se med svar till info@begone.se. Bilagor över 8 MB skickas inte.
            </p>
          </div>
        )}
      </div>
    </CaseModalSection>
  )
}
