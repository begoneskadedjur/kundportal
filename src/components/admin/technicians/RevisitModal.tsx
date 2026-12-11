// src/components/admin/technicians/RevisitModal.tsx
// Modal för att boka återbesök — tvåstegsflöde: välj datum → smarta förslag via bokningsassistenten

import React, { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import {
  X,
  Calendar,
  Bug,
  Clock,
  ChevronDown,
  ChevronUp,
  User,
  AlertCircle,
  Loader2,
  Receipt,
  PenLine,
  MessageSquare
} from 'lucide-react'
import DatePicker from 'react-datepicker'
import { registerLocale } from 'react-datepicker'
import sv from 'date-fns/locale/sv'
import { format, addMinutes } from 'date-fns'
import Button from '../../ui/Button'
import { supabase } from '../../../lib/supabase'
import { apiFetch } from '../../../lib/api'
import { useAuth } from '../../../contexts/AuthContext'
import { toLocalISOStringWithOffset } from '../../../utils/dateHelpers'
import { BookingSuggestionList, SingleSuggestion } from '../../shared/BookingSuggestionCard'
import { InvoiceService } from '../../../services/invoiceService'
import { CaseBillingService } from '../../../services/caseBillingService'
import { CaseCustomerService } from '../../../services/caseCustomerService'
import { VisitService } from '../../../services/visitService'
import toast from 'react-hot-toast'
import { warnIfPaymentBlocked } from '../../../utils/paymentBlockWarning'
import { kundprisFaktor, kundprisEtikett, formateraKundpris } from '../../../utils/kundprisVisning'
import { SmsUtskickVal, skickaArendeSms, type SmsVal } from '../../shared/SmsUtskickVal'
import "react-datepicker/dist/react-datepicker.css"

registerLocale('sv', sv)

interface TechnicianCase {
  id: string
  case_type: 'private' | 'business' | 'contract'
  title: string
  description?: string
  status: string
  case_price?: number
  kontaktperson?: string
  telefon_kontaktperson?: string
  e_post_kontaktperson?: string
  skadedjur?: string
  adress?: any
  start_date?: string | null
  due_date?: string | null
  rapport?: string
  parent_case_id?: string | null
  primary_assignee_id?: string | null
  primary_assignee_name?: string | null
  secondary_assignee_id?: string | null
  secondary_assignee_name?: string | null
  tertiary_assignee_id?: string | null
  tertiary_assignee_name?: string | null
  // Kundinfo för delfakturering
  company_name?: string
  personnummer?: string
  org_nr?: string
  markning_faktura?: string
}

interface RevisitHistoryEntry {
  id: string
  update_type: string
  previous_value: string
  new_value: string
  updated_by_name: string
  created_at: string
}

interface RevisitModalProps {
  caseData: TechnicianCase
  onSuccess: (updatedCase: TechnicianCase) => void
  onClose: () => void
}

const formatAddress = (address: any): string => {
  if (!address) return ''
  if (typeof address === 'object' && address.formatted_address) return address.formatted_address
  if (typeof address === 'string') {
    try {
      const p = JSON.parse(address)
      return p.formatted_address || address
    } catch (e) {
      return address
    }
  }
  return ''
}

export default function RevisitModal({ caseData, onSuccess, onClose }: RevisitModalProps) {
  const { profile } = useAuth()
  const [loading, setLoading] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [loadingSlots, setLoadingSlots] = useState(false)

  // Alla tekniker på ärendet
  const allTechnicianIds = [
    caseData.primary_assignee_id,
    caseData.secondary_assignee_id,
    caseData.tertiary_assignee_id,
  ].filter(Boolean) as string[]

  const allTechnicianNames: { id: string; name: string }[] = [
    caseData.primary_assignee_id && caseData.primary_assignee_name ? { id: caseData.primary_assignee_id, name: caseData.primary_assignee_name } : null,
    caseData.secondary_assignee_id && caseData.secondary_assignee_name ? { id: caseData.secondary_assignee_id, name: caseData.secondary_assignee_name } : null,
    caseData.tertiary_assignee_id && caseData.tertiary_assignee_name ? { id: caseData.tertiary_assignee_id, name: caseData.tertiary_assignee_name } : null,
  ].filter(Boolean) as { id: string; name: string }[]

  // Steg 1: välj datum
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [durationMinutes, setDurationMinutes] = useState(60)
  const [selectedTechIds, setSelectedTechIds] = useState<string[]>(allTechnicianIds)

  // Steg 2: smarta förslag
  const [suggestions, setSuggestions] = useState<SingleSuggestion[]>([])
  const [selectedSuggestion, setSelectedSuggestion] = useState<SingleSuggestion | null>(null)
  const [step, setStep] = useState<1 | 2>(1)
  const [noSuggestionsReason, setNoSuggestionsReason] = useState<string | null>(null)

  // Manuell tid
  const [manualMode, setManualMode] = useState(false)
  const [manualStart, setManualStart] = useState<Date | null>(null)

  // Anteckning
  const [revisitNote, setRevisitNote] = useState('')

  // SMS till kunden (förvalt Nej)
  const [smsVal, setSmsVal] = useState<SmsVal>('nej')

  // Delfaktura
  const [createPartialInvoice, setCreatePartialInvoice] = useState(false)
  const [pendingBillingItems, setPendingBillingItems] = useState<any[]>([])
  const [loadingBillingItems, setLoadingBillingItems] = useState(false)
  // Anpassat pris för hela ärendet (case_billing_overrides, exkl. moms). Finns
  // ett sådant spärras delfakturan: priset faktureras när ärendet avslutas.
  const [hasCaseCustomPrice, setHasCaseCustomPrice] = useState(false)

  // Historik
  const [revisitHistory, setRevisitHistory] = useState<RevisitHistoryEntry[]>([])
  const [showFullHistory, setShowFullHistory] = useState(false)

  useEffect(() => {
    const fetchHistory = async () => {
      try {
        const { data } = await supabase
          .from('case_updates_log')
          .select('*')
          .eq('case_id', caseData.id)
          .eq('update_type', 'revisit_scheduled')
          .order('created_at', { ascending: false })
        setRevisitHistory(data || [])
      } catch (e) {
        console.error('Error fetching revisit history:', e)
      } finally {
        setLoadingHistory(false)
      }
    }
    fetchHistory()
  }, [caseData.id])

  // Hämta billing items när vi går till steg 2 (för delfaktura-preview)
  useEffect(() => {
    if (step !== 2 || caseData.case_type === 'contract') return
    const fetchBillingItems = async () => {
      setLoadingBillingItems(true)
      try {
        const caseType = caseData.case_type === 'private' ? 'private' : 'business'
        const [items, customPrice] = await Promise.all([
          CaseBillingService.getCaseBillingItems(caseData.id, caseType),
          CaseBillingService.getCustomPrice(caseData.id, caseType)
        ])
        const hasCustom = customPrice != null && customPrice > 0
        setHasCaseCustomPrice(hasCustom)
        if (hasCustom) setCreatePartialInvoice(false)
        const serviceItems = items.filter((i: any) => i.item_type === 'service' && i.status === 'pending')
        setPendingBillingItems(serviceItems.length > 0 ? serviceItems : items.filter((i: any) => i.status === 'pending'))
      } catch (e) {
        console.error('Error fetching billing items:', e)
      } finally {
        setLoadingBillingItems(false)
      }
    }
    fetchBillingItems()
  }, [step, caseData.id, caseData.case_type])

  const handleDateConfirm = useCallback(async () => {
    if (!selectedDate) return

    const address = formatAddress(caseData.adress)

    if (!address || selectedTechIds.length === 0) {
      setNoSuggestionsReason(
        !address
          ? 'Ärendet saknar adress — kan inte hämta smarta förslag.'
          : 'Ingen tekniker vald — välj minst en tekniker.'
      )
      setSuggestions([])
      setSelectedSuggestion(null)
      setStep(2)
      return
    }

    setLoadingSlots(true)
    setNoSuggestionsReason(null)
    try {
      const response = await apiFetch('/api/ruttplanerare/revisit-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newCaseAddress: address,
          pestType: caseData.skadedjur || '',
          timeSlotDuration: durationMinutes,
          searchStartDate: `${selectedDate.getFullYear()}-${String(selectedDate.getMonth()+1).padStart(2,'0')}-${String(selectedDate.getDate()).padStart(2,'0')}`,
          selectedTechnicianIds: selectedTechIds,
          excludeCaseId: caseData.id
        })
      })

      if (!response.ok) throw new Error(`API-fel: ${response.status}`)
      const data = await response.json()
      const fetched: SingleSuggestion[] = Array.isArray(data) ? data : (data.suggestions || [])

      if (fetched.length === 0) {
        setNoSuggestionsReason('Inga lediga tider hittades från detta datum. Prova ett annat datum.')
      }

      setSuggestions(fetched)
      setSelectedSuggestion(null)
      setStep(2)
    } catch (e: any) {
      console.error('Error fetching suggestions:', e)
      toast.error('Kunde inte hämta schemaförslag')
    } finally {
      setLoadingSlots(false)
    }
  }, [selectedDate, durationMinutes, caseData])

  const handleScheduleRevisit = async () => {
    if (!selectedSuggestion || !profile) return
    setLoading(true)
    try {
      const tableName = caseData.case_type === 'private'
        ? 'private_cases'
        : caseData.case_type === 'business'
          ? 'business_cases'
          : 'cases'
      const billingCaseType = caseData.case_type === 'private' ? 'private' : 'business'

      // Betalningsspärr (3.128.0): återbesök varnar men stoppas inte
      await warnIfPaymentBlocked(
        caseData.case_type === 'contract'
          ? { customerId: (caseData as { customer_id?: string | null }).customer_id ?? null, context: 'Återbesöket bokas ändå.' }
          : { identity: caseData.case_type === 'private' ? caseData.personnummer : caseData.org_nr, context: 'Återbesöket bokas ändå.' }
      )

      const newStartDate = toLocalISOStringWithOffset(new Date(selectedSuggestion.start_time))
      const newDueDate = toLocalISOStringWithOffset(new Date(selectedSuggestion.end_time))

      // 1. Besökssnapshot av det utförda besöket INNAN ärendet får nya tider.
      // RPC:n äger numreringen och stämplar ärendets ostämplade fakturarader
      // med besöket, så delfakturan nedan hamnar på rätt besök.
      const snapshotCaseType = caseData.case_type === 'contract' ? 'contract' : billingCaseType
      const visit = await VisitService.createVisitSnapshot({
        caseId: caseData.id,
        caseType: snapshotCaseType,
        source: 'revisit',
        isFinal: false,
        visitDate: caseData.start_date ?? new Date().toISOString(),
        technicianId: caseData.primary_assignee_id ?? null,
        technicianName: caseData.primary_assignee_name ?? null,
        // Hela besökets bemanning, inte bara primärteknikern
        technicians: [
          { id: caseData.primary_assignee_id ?? null, name: caseData.primary_assignee_name ?? '', role: 'primary' as const },
          { id: caseData.secondary_assignee_id ?? null, name: caseData.secondary_assignee_name ?? '', role: 'secondary' as const },
          { id: caseData.tertiary_assignee_id ?? null, name: caseData.tertiary_assignee_name ?? '', role: 'tertiary' as const },
        ].filter(t => t.name.trim().length > 0),
        workPerformed: caseData.rapport,
        // Besökets egen tid (klockan stoppades innan dialogen öppnades)
        timeSpentMinutes: await VisitService.besoketsMinuter(caseData.id, (caseData as { time_spent_minutes?: number | null }).time_spent_minutes),
      })
      if (!visit) {
        toast.error('Besökshistoriken kunde inte sparas. Bokningen fortsätter, men kontakta admin.', { duration: 10000 })
      }

      // 1b. Uppdatera ärendet med nya tider och status. RPC:n markerar
      // uppdateringen som återbesök, så att historiken i Kommunikation skriver
      // "Återbesök bokat av" även när ärendet redan har status Återbesök.
      const { data: updatedRow, error } = await supabase.rpc('boka_aterbesok_tid', {
        p_tabell: tableName,
        p_id: caseData.id,
        p_start: newStartDate,
        p_slut: newDueDate,
      })

      if (error) throw error
      const updatedCase = (updatedRow ?? {}) as Partial<TechnicianCase>

      // 2. Delfaktura om ikryssad
      let partialInvoiceNumber: string | null = null
      let partialSkippedZero = false
      let partialCheckFailed = false
      if (createPartialInvoice && !hasCaseCustomPrice && caseData.case_type !== 'contract' && pendingBillingItems.length > 0) {
        try {
          // 0 kr-regeln: summerar de ofakturerade raderna till 0 kr blir det
          // ingen delfaktura och ingen kundrad. Raderna ligger kvar ofakturerade
          // och följer med slutfakturan (eller markeras hanterade vid avslut).
          const hasAmount = await CaseBillingService.caseHasBillableAmount(caseData.id, billingCaseType)
          if (!hasAmount) partialSkippedZero = true
        } catch (checkError: unknown) {
          console.error('[RevisitModal] Kunde inte kontrollera underlaget:', checkError)
          toast.error(`Delfaktura: ${checkError instanceof Error ? checkError.message : String(checkError)}`)
          partialCheckFailed = true
        }
      }
      if (createPartialInvoice && !hasCaseCustomPrice && !partialSkippedZero && !partialCheckFailed && caseData.case_type !== 'contract' && pendingBillingItems.length > 0) {
        try {
          const customerName = caseData.case_type === 'business'
            ? (caseData.company_name || caseData.kontaktperson || 'Okänd kund')
            : (caseData.kontaktperson || 'Okänd kund')

          // Säkerställ kundrad (Fortnox-numret allokeras vid Till Fortnox)
          const caseCustomer = await CaseCustomerService.getOrCreateCaseCustomer({
            caseType: billingCaseType,
            name: customerName,
            personnummer: billingCaseType === 'private' ? caseData.personnummer : null,
            organization_number: billingCaseType === 'business' ? caseData.org_nr : null,
            email: caseData.e_post_kontaktperson,
            phone: caseData.telefon_kontaktperson,
            address: formatAddress(caseData.adress),
            customerGroupId: billingCaseType === 'business' ? ((caseData as any).customer_group_id ?? undefined) : undefined,
          })

          const invoice = await InvoiceService.createInvoiceFromCase(
            caseData.id,
            billingCaseType,
            {
              name: customerName,
              email: caseData.e_post_kontaktperson,
              phone: caseData.telefon_kontaktperson,
              address: formatAddress(caseData.adress),
              organization_number: billingCaseType === 'business' ? caseData.org_nr : caseData.personnummer,
              invoice_marking: caseData.markning_faktura,
              customer_id: caseCustomer.customerId,
            },
            'partial'
          )
          // null = 0 kr (spärren i InvoiceService), ingen delfaktura
          if (!invoice) {
            partialSkippedZero = true
          } else {
            partialInvoiceNumber = invoice.invoice_number

            // Logga delfakturan
            await supabase.from('case_updates_log').insert({
              case_id: caseData.id,
              case_table: tableName,
              case_type: caseData.case_type,
              update_type: 'partial_invoice_created',
              updated_by: profile.id,
              updated_by_id: profile.id,
              updated_by_name: profile.full_name || profile.display_name || 'Okänd',
              user_role: (profile as any).role || 'koordinator',
              user_name: profile.full_name || profile.display_name || 'Okänd',
              field_changes: { invoice_number: { old: null, new: invoice.invoice_number } },
              previous_value: null,
              new_value: JSON.stringify({
                invoice_number: invoice.invoice_number,
                amount: invoice.total_amount,
                items: pendingBillingItems.map((i: any) => ({ name: i.service_name || i.article_name, amount: i.total_price }))
              }),
            })
          }
        } catch (invoiceError: any) {
          console.error('[RevisitModal] Delfaktura misslyckades:', invoiceError)
          toast.error(`Delfaktura: ${invoiceError.message}`)
          // Fortsätt ändå — återbesöket är redan bokat
        }
      }

      // 3. Logga återbesöket
      const { error: logError } = await supabase
        .from('case_updates_log')
        .insert({
          case_id: caseData.id,
          case_table: tableName,
          case_type: caseData.case_type,
          update_type: 'revisit_scheduled',
          updated_by: profile.id,
          updated_by_id: profile.id,
          updated_by_name: profile.full_name || profile.display_name || 'Okänd',
          user_role: (profile as any).role || 'koordinator',
          user_name: profile.full_name || profile.display_name || 'Okänd',
          field_changes: {
            start_date: { old: caseData.start_date, new: newStartDate },
            due_date: { old: caseData.due_date, new: newDueDate },
            status: { old: caseData.status, new: 'Återbesök' }
          },
          previous_value: JSON.stringify({ start_date: caseData.start_date, due_date: caseData.due_date }),
          new_value: JSON.stringify({ start_date: newStartDate, due_date: newDueDate, note: revisitNote }),
        })
      if (logError) console.error('[RevisitModal] Failed to log revisit:', logError)

      // 4. SMS till kunden, först när återbesöket är sparat
      if (smsVal !== 'nej') {
        await skickaArendeSms({
          caseId: caseData.id,
          caseKalla: tableName,
          templateSlug: 'revisit_booked',
          tidslage: smsVal,
        })
      }

      if (partialInvoiceNumber) {
        toast.success(`Återbesök bokat och delfaktura ${partialInvoiceNumber} skapad!`)
      } else if (partialSkippedZero) {
        toast.success('Återbesök bokat. Underlaget är 0 kr, ingen delfaktura skapad.')
      } else {
        toast.success('Återbesök bokat!')
      }
      onSuccess({ ...caseData, ...updatedCase, case_type: caseData.case_type })
    } catch (error: any) {
      console.error('Error scheduling revisit:', error)
      toast.error(`Kunde inte boka återbesök: ${error.message}`)
    } finally {
      setLoading(false)
    }
  }

  const modalContent = (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99999] flex flex-col justify-end sm:justify-center sm:items-center sm:p-4 pointer-events-auto">
      <div className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-slate-900 border-t border-slate-700 sm:border sm:rounded-xl shadow-2xl rounded-t-2xl">

        {/* Header */}
        <div className="sticky top-0 z-10 bg-slate-900 border-b border-slate-700 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-teal-500/20 rounded-lg flex items-center justify-center">
              <Calendar className="w-5 h-5 text-teal-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Boka återbesök</h2>
              <p className="text-sm text-slate-400">
                {step === 1 ? 'Välj datum och längd' : `Förslag — ${selectedDate ? format(selectedDate, 'EEEE d MMMM', { locale: sv }) : ''}`}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">

          {/* Ärendeinfo */}
          <div className="bg-slate-800/50 border border-slate-700/50 rounded-lg p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-white font-medium truncate">{caseData.title}</p>
                {caseData.skadedjur && (
                  <p className="text-slate-400 text-sm flex items-center gap-1.5">
                    <Bug className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    {caseData.skadedjur}
                  </p>
                )}
                {caseData.adress && (
                  <p className="text-slate-400 text-sm truncate">{formatAddress(caseData.adress)}</p>
                )}
              </div>
              {(() => {
                const names = [
                  caseData.primary_assignee_name,
                  caseData.secondary_assignee_name,
                  caseData.tertiary_assignee_name,
                ].filter(Boolean)
                return names.length > 0 ? (
                  <div className="flex items-start gap-1.5 text-sm text-slate-400 shrink-0">
                    <User className="w-3.5 h-3.5 mt-0.5" />
                    <span>{names.join(', ')}</span>
                  </div>
                ) : null
              })()}
            </div>
          </div>

          {/* Steg-indikatorer */}
          <div className="flex items-center gap-3">
            <div className={`flex items-center gap-2 text-sm font-medium ${step === 1 ? 'text-teal-400' : 'text-slate-500'}`}>
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step === 1 ? 'bg-teal-500 text-[#fff]' : 'bg-slate-700 text-slate-400'}`}>1</span>
              Välj datum
            </div>
            <div className="flex-1 h-px bg-slate-700" />
            <div className={`flex items-center gap-2 text-sm font-medium ${step === 2 ? 'text-teal-400' : 'text-slate-500'}`}>
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step === 2 ? 'bg-teal-500 text-[#fff]' : 'bg-slate-700 text-slate-400'}`}>2</span>
              Välj tid
            </div>
          </div>

          {/* STEG 1: Datum + längd + tekniker */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">Datum för återbesök *</label>
                  <DatePicker
                    selected={selectedDate}
                    onChange={(date) => setSelectedDate(date)}
                    dateFormat="EEEE d MMM yyyy"
                    locale="sv"
                    minDate={new Date()}
                    filterDate={(date) => date.getDay() !== 0 && date.getDay() !== 6}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-lg text-white focus:outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20"
                    placeholderText="Välj datum"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">Besökslängd</label>
                  <div className="flex gap-2 flex-wrap">
                    {[30, 60, 90, 120].map(min => (
                      <button
                        key={min}
                        type="button"
                        onClick={() => setDurationMinutes(min)}
                        className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                          durationMinutes === min
                            ? 'bg-teal-500 text-[#fff]'
                            : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                        }`}
                      >
                        {min < 60 ? `${min} min` : `${min / 60} tim`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Tekniker-väljare (bara om ärendet har > 1 tekniker) */}
              {allTechnicianNames.length > 1 && (
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">Tekniker för återbesök</label>
                  <div className="space-y-2">
                    {allTechnicianNames.map(tech => (
                      <label key={tech.id} className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={selectedTechIds.includes(tech.id)}
                          onChange={() => {
                            setSelectedTechIds(prev =>
                              prev.includes(tech.id)
                                ? prev.filter(id => id !== tech.id)
                                : [...prev, tech.id]
                            )
                          }}
                          className="w-4 h-4 rounded border-slate-600 text-[#20c58f] focus:ring-[#20c58f] bg-slate-800"
                        />
                        <span className="text-sm text-slate-300 flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-500" />
                          {tech.name}
                        </span>
                      </label>
                    ))}
                  </div>
                  {selectedTechIds.length > 1 && (
                    <p className="text-xs text-slate-500 mt-2">Visar tider där alla valda tekniker är lediga samtidigt.</p>
                  )}
                  {selectedTechIds.length === 0 && (
                    <p className="text-xs text-amber-400 mt-2">Välj minst en tekniker.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEG 2: Smarta förslag */}
          {step === 2 && (
            <div className="space-y-3">
              {/* Toggle: smarta förslag / manuell tid */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => { setManualMode(false); setManualStart(null); setSelectedSuggestion(null) }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    !manualMode ? 'bg-teal-500 text-[#fff]' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Smarta förslag
                </button>
                <button
                  type="button"
                  onClick={() => { setManualMode(true); setSelectedSuggestion(null) }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    manualMode ? 'bg-teal-500 text-[#fff]' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                  }`}
                >
                  <PenLine className="w-3.5 h-3.5" />
                  Ange tid manuellt
                </button>
              </div>

              {manualMode ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-2">Välj starttid *</label>
                    <DatePicker
                      selected={manualStart}
                      onChange={(date) => {
                        setManualStart(date)
                        if (date) {
                          const techName = selectedTechIds.length === 1
                            ? (allTechnicianNames.find(t => t.id === selectedTechIds[0])?.name || 'Tekniker')
                            : selectedTechIds.map(id => allTechnicianNames.find(t => t.id === id)?.name || id).join(', ')
                          setSelectedSuggestion({
                            technician_id: selectedTechIds[0] || '',
                            technician_name: techName,
                            start_time: date.toISOString(),
                            end_time: addMinutes(date, durationMinutes).toISOString(),
                            travel_time_minutes: 0,
                            efficiency_score: 0,
                            origin_description: 'Manuellt inlagd tid',
                            is_first_job: false,
                          })
                        } else {
                          setSelectedSuggestion(null)
                        }
                      }}
                      showTimeSelect
                      timeIntervals={15}
                      dateFormat="EEEE d MMM yyyy HH:mm"
                      locale="sv"
                      minDate={new Date()}
                      filterDate={(date) => date.getDay() !== 0 && date.getDay() !== 6}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-600 rounded-lg text-white focus:outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20"
                      placeholderText="Välj datum och tid"
                    />
                  </div>
                  {manualStart && (
                    <div className="bg-teal-500/10 border border-teal-500/30 rounded-lg p-3 text-sm text-teal-300">
                      Vald tid: {format(manualStart, 'EEEE d MMM HH:mm', { locale: sv })} – {format(addMinutes(manualStart, durationMinutes), 'HH:mm', { locale: sv })}
                    </div>
                  )}
                </div>
              ) : loadingSlots ? (
                <div className="flex flex-col items-center justify-center py-12 gap-3">
                  <Loader2 className="w-7 h-7 text-teal-400 animate-spin" />
                  <p className="text-sm text-slate-400">Hämtar schemaförslag...</p>
                </div>
              ) : noSuggestionsReason ? (
                <div className="text-center py-8 text-slate-400">
                  <AlertCircle className="w-8 h-8 mx-auto mb-2 text-amber-400" />
                  <p>{noSuggestionsReason}</p>
                  <button
                    type="button"
                    onClick={() => setManualMode(true)}
                    className="mt-3 text-sm text-teal-400 hover:text-teal-300 underline"
                  >
                    Ange tid manuellt istället
                  </button>
                </div>
              ) : (
                <BookingSuggestionList
                  suggestions={suggestions}
                  onSelect={(s) => setSelectedSuggestion(s)}
                  selectedSuggestionId={selectedSuggestion ? `${selectedSuggestion.technician_id}-${selectedSuggestion.start_time}` : null}
                />
              )}

              {!manualMode && selectedSuggestion && (
                <div className="bg-teal-500/10 border border-teal-500/30 rounded-lg p-3 text-sm text-teal-300">
                  Vald tid: {format(new Date(selectedSuggestion.start_time), 'EEEE d MMM HH:mm', { locale: sv })} – {format(new Date(selectedSuggestion.end_time), 'HH:mm', { locale: sv })}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">Anteckning (valfritt)</label>
                <textarea
                  value={revisitNote}
                  onChange={(e) => setRevisitNote(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-1.5 bg-slate-800 border border-slate-600 rounded-lg text-white focus:outline-none focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20 resize-none"
                  placeholder="T.ex. kontrollera betesintag"
                />
              </div>

              {/* Delfaktura-sektion (bara för private/business med pending billing items) */}
              {caseData.case_type !== 'contract' && (
                <div className="bg-slate-800/50 border border-slate-700/50 rounded-lg p-3">
                  {loadingBillingItems ? (
                    <div className="flex items-center gap-2 text-sm text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Hämtar tjänster...
                    </div>
                  ) : pendingBillingItems.length > 0 && hasCaseCustomPrice ? (
                    <div className="space-y-1.5 opacity-60">
                      <label className="flex items-center gap-2.5 cursor-not-allowed select-none">
                        <input
                          type="checkbox"
                          checked={false}
                          disabled
                          aria-describedby="partial-invoice-blocked"
                          className="w-4 h-4 rounded border-slate-600 bg-slate-800 cursor-not-allowed"
                        />
                        <span className="text-sm font-medium text-slate-400 flex items-center gap-1.5">
                          <Receipt className="w-4 h-4 text-slate-500" />
                          Skapa delfaktura för nuvarande tjänster
                        </span>
                      </label>
                      <p id="partial-invoice-blocked" className="ml-6 text-xs text-slate-400">
                        Ärendet har ett anpassat pris för hela jobbet. Det faktureras när ärendet avslutas.
                      </p>
                    </div>
                  ) : pendingBillingItems.length > 0 ? (
                    <div className="space-y-2">
                      <label className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={createPartialInvoice}
                          onChange={(e) => setCreatePartialInvoice(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-600 text-[#20c58f] focus:ring-[#20c58f] bg-slate-800"
                        />
                        <span className="text-sm font-medium text-slate-200 flex items-center gap-1.5">
                          <Receipt className="w-4 h-4 text-[#20c58f]" />
                          Skapa delfaktura för nuvarande tjänster
                        </span>
                      </label>
                      {createPartialInvoice && (
                        <div className="ml-6 mt-1 space-y-1">
                          {pendingBillingItems.map((item: any) => (
                            <div key={item.id} className="flex items-center justify-between text-xs text-slate-400">
                              <span>{item.service_name || item.article_name}</span>
                              <span className="text-white font-medium">{formateraKundpris(Number(item.total_price) * kundprisFaktor(caseData.case_type))}</span>
                            </div>
                          ))}
                          {/* Samma visning som Pris och fakturering: inkl. moms för privat, exkl. för företag */}
                          <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-700/50">
                            <span className="text-slate-400">Totalt ({kundprisEtikett(caseData.case_type).toLowerCase()})</span>
                            <span className="text-[#20c58f] font-semibold">
                              {formateraKundpris(pendingBillingItems.reduce((sum: number, i: any) => sum + Number(i.total_price), 0) * kundprisFaktor(caseData.case_type))}
                            </span>
                          </div>
                          <p className="text-xs text-amber-400/80 mt-1">Tjänsterna markeras som fakturerade och tas bort från ärendet.</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 flex items-center gap-1.5">
                      <Receipt className="w-3.5 h-3.5" />
                      Inga ofakturerade tjänster på ärendet
                    </p>
                  )}
                </div>
              )}

              {/* Utskick */}
              <div className="bg-slate-800/50 border border-slate-700/50 rounded-lg p-3 space-y-2">
                <h4 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <MessageSquare className="w-4 h-4 text-[#20c58f]" />
                  Utskick
                </h4>
                <SmsUtskickVal
                  rubrik="Skicka SMS till kunden?"
                  fotnot="Skickas när du trycker Boka återbesök."
                  val={smsVal}
                  onChange={setSmsVal}
                  caseId={caseData.id}
                  caseKalla={caseData.case_type === 'private' ? 'private_cases' : caseData.case_type === 'business' ? 'business_cases' : 'cases'}
                  templateSlug="revisit_booked"
                  start={selectedSuggestion?.start_time ?? null}
                  slut={selectedSuggestion?.end_time ?? null}
                  kontaktnamn={caseData.kontaktperson ?? (caseData as { contact_person?: string | null }).contact_person ?? ''}
                  telefon={caseData.telefon_kontaktperson || (caseData as { contact_phone?: string | null }).contact_phone || ''}
                  namn="revisit-sms"
                  disabled={loading}
                />
                {smsVal !== 'nej' && !selectedSuggestion && (
                  <p className="text-xs text-slate-500">Välj en tid för att se meddelandet.</p>
                )}
              </div>
            </div>
          )}

          {/* Historik */}
          {!loadingHistory && revisitHistory.length > 0 && (
            <div className="bg-slate-800/50 border border-slate-700/50 rounded-lg p-4">
              <button
                onClick={() => setShowFullHistory(!showFullHistory)}
                className="w-full flex items-center justify-between text-sm font-semibold text-slate-300 uppercase tracking-wider"
              >
                <span className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-500" />
                  Tidigare återbesök ({revisitHistory.length})
                </span>
                {showFullHistory ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>
              {showFullHistory && (
                <div className="mt-3 space-y-2">
                  {revisitHistory.map((entry) => {
                    let newValue: any = {}
                    try { newValue = JSON.parse(entry.new_value) } catch (e) {}
                    return (
                      <div key={entry.id} className="p-3 bg-slate-800/50 rounded-lg border border-slate-700/30">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-slate-400 text-xs">{format(new Date(entry.created_at), 'd MMM yyyy HH:mm', { locale: sv })}</span>
                          <span className="text-slate-500 text-xs">av {entry.updated_by_name}</span>
                        </div>
                        {newValue.start_date && (
                          <p className="text-sm text-white">Bokat till: {format(new Date(newValue.start_date), 'd MMM yyyy HH:mm', { locale: sv })}</p>
                        )}
                        {newValue.note && <p className="text-sm text-slate-400 mt-1 italic">"{newValue.note}"</p>}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-slate-900 border-t border-slate-700 px-6 py-4 flex items-center justify-between gap-3">
          <div>
            {step === 2 && (
              <button
                type="button"
                onClick={() => { setStep(1); setSelectedSuggestion(null); setSuggestions([]); setManualMode(false); setManualStart(null) }}
                className="text-sm text-slate-400 hover:text-white transition-colors"
              >
                ← Byt datum
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button variant="secondary" onClick={onClose} disabled={loading}>Avbryt</Button>
            {step === 1 ? (
              <Button
                variant="primary"
                onClick={handleDateConfirm}
                loading={loadingSlots}
                disabled={!selectedDate || loadingSlots}
                className="bg-teal-600 hover:bg-teal-500"
              >
                Visa förslag →
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={handleScheduleRevisit}
                loading={loading}
                disabled={!selectedSuggestion || loading}
                className="bg-teal-600 hover:bg-teal-500"
              >
                <Calendar className="w-4 h-4 mr-2" />
                Boka återbesök
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  const portalRoot = document.getElementById('modal-root') || document.body
  return createPortal(modalContent, portalRoot)
}
