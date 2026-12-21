// src/hooks/useWorkReportGeneration.ts - Hook för saneringsrapport generation och email
import { rapportArende } from '../components/shared/rapportMottagare/mottagarLogik'
import { useState, useEffect } from 'react'
import toast from 'react-hot-toast'
import { supabase, getAuthHeaders } from '../lib/supabase'
import { sanitationReportService, type SanitationReport } from '../services/sanitationReportService'
import { CaseImageService } from '../services/caseImageService'
import { useAuth } from '../contexts/AuthContext'

interface TechnicianCase {
  id: string;
  case_type: 'private' | 'business' | 'contract';
  title: string;
  description?: string;
  status: string;
  case_price?: number;
  kontaktperson?: string;
  telefon_kontaktperson?: string;
  e_post_kontaktperson?: string;
  skadedjur?: string;
  service_id?: string | null;
  org_nr?: string;
  personnummer?: string;
  adress?: any;
  foretag?: string;
  clickup_task_id?: string;
  assignee_name?: string;
  assignee_email?: string;
  // Tekniker-tilldelningar
  primary_assignee_id?: string | null;
  primary_assignee_name?: string | null;
  secondary_assignee_id?: string | null;
  secondary_assignee_name?: string | null;
  tertiary_assignee_id?: string | null;
  tertiary_assignee_name?: string | null;
  created_date: string;
  start_date?: string;
  rapport?: string;
  // 🏷️ Ärendemärkning (kunder med aktiverad ärendemärkning)
  work_order_number?: string | null;
  work_object?: string | null;
  room_number?: string | null;
}

interface CustomerInfo {
  company_name: string;
  org_number: string;
  contact_person: string;
}

interface TaskDetails {
  task_id: string;
  task_info: {
    name: string;
    status: string;
    description: string;
    created: string;
    updated: string;
  };
  assignees: Array<{
    name: string;
    email: string;
  }>;
  custom_fields: Array<{
    id: string;
    name: string;
    type: string;
    value: any;
    has_value: boolean;
    type_config?: {
      options?: Array<{
        id: string;
        name: string;
        color: string;
        orderindex: number;
      }>;
    };
  }>;
}

/**
 * Egen mottagare för sendToTechnician och sendToContact. Nya arbetsvyn skickar
 * Skicka till mig till den inloggade teknikern och Skicka till kund till adressen
 * som teknikern bekräftat. Utelämnad: samma mottagare som förut (gamla vyn oförändrad).
 */
export interface RapportMottagare {
  email: string
  namn?: string | null
  /** Skicka till kund: flera adresser i samma mejl. Har företräde framför email. */
  lista?: string[]
}

export const useWorkReportGeneration = (caseData: TechnicianCase) => {
  const [isGenerating, setIsGenerating] = useState(false)
  const [existingReports, setExistingReports] = useState<SanitationReport[]>([])
  const [reportHistory, setReportHistory] = useState<{
    current: SanitationReport | null
    history: SanitationReport[]
    total_versions: number
  }>({ current: null, history: [], total_versions: 0 })
  const [hasCheckedReports, setHasCheckedReports] = useState(false)
  const { profile } = useAuth()

  // Hämta befintliga rapporter när komponenten laddas
  useEffect(() => {
    const fetchExistingReports = async () => {
      if (caseData.id && !hasCheckedReports) {
        // Hämta rapporthistorik för detta case
        const { data } = await sanitationReportService.getReportHistory(caseData.id)
        
        if (data) {
          setReportHistory(data)
          setExistingReports(data.history)
        }
        
        setHasCheckedReports(true)
      }
    }
    
    fetchExistingReports()
  }, [caseData.id, hasCheckedReports])

  // Skapa rapport-data från befintlig case-data (ingen ClickUp API-anrop)
  const createReportData = async () => {
    // Hämta preparat för detta ärende
    const caseTypeForPrep = caseData.case_type === 'private' ? 'private' : 'business'
    const { data: preparations } = await supabase
      .from('case_preparations')
      .select(`
        quantity, unit, dosage_notes,
        preparation:preparations(name, registration_number, category)
      `)
      .eq('case_id', caseData.id)
      .eq('case_type', caseTypeForPrep)

    // Hämta produkter/tjänster (utan priser – priser ska ej visas i rapport)
    const { data: billingItems } = await supabase
      .from('case_billing_items')
      .select('article_name, quantity, article_code, unit')
      .eq('case_id', caseData.id)
      .eq('case_type', caseTypeForPrep)
      .eq('item_type', 'service')
      .neq('status', 'cancelled')

    // Hämta ärendets bilder (signerade URL:er, 1 h giltighet - räcker för genereringen)
    let images: Array<{ url: string; tags?: string[]; description?: string | null }> = []
    try {
      const caseImages = await CaseImageService.getCaseImages(caseData.id, caseTypeForPrep)
      images = caseImages
        .filter(img => img.url)
        .map(img => ({ url: img.url, tags: img.tags, description: img.description ?? null }))
    } catch (err) {
      console.warn('Kunde inte hämta ärendebilder för rapporten:', err)
    }

    // Hämta tjänstenamn från service_id (undervalet i tjänsteutbud)
    let serviceName = caseData.skadedjur || ''
    if (caseData.service_id) {
      const { data: service } = await supabase
        .from('services')
        .select('name')
        .eq('id', caseData.service_id)
        .single()
      if (service?.name) serviceName = service.name
    }

    // Skapa TaskDetails från befintlig case-data
    const taskDetails: TaskDetails = {
      task_id: caseData.id,
      task_info: {
        name: caseData.title,
        status: caseData.status,
        description: caseData.description || '',
        created: new Date(caseData.created_date).getTime().toString(),
        updated: new Date().getTime().toString()
      },
      assignees: [],
      custom_fields: [
        // Rapport-fält
        {
          id: 'rapport',
          name: 'rapport',
          type: 'text',
          value: caseData.rapport || '',
          has_value: !!(caseData.rapport)
        },
        // Tjänst-fält (service_id-undervalet, annars pest_type/skadedjur som fallback)
        {
          id: 'skadedjur',
          name: 'skadedjur',
          type: 'text',
          value: serviceName,
          has_value: !!(serviceName)
        },
        // Adress-fält - säkerställ att vi passar rätt adressdata
        {
          id: 'adress',
          name: 'adress',
          type: 'address',
          value: caseData.adress || null,
          has_value: !!(caseData.adress)
        },
        // Pris-fält
        {
          id: 'pris',
          name: 'pris',
          type: 'number',
          value: caseData.case_price || 0,
          has_value: !!(caseData.case_price)
        },
        // Start datum-fält
        {
          id: 'start_date',
          name: 'start_date',
          type: 'date',
          value: caseData.start_date || '',
          has_value: !!(caseData.start_date)
        },
        // Telefon-fält
        {
          id: 'telefon_kontaktperson',
          name: 'telefon_kontaktperson',
          type: 'text',
          value: caseData.telefon_kontaktperson || '',
          has_value: !!(caseData.telefon_kontaktperson)
        },
        // Email-fält
        {
          id: 'e_post_kontaktperson',
          name: 'e_post_kontaktperson',
          type: 'email',
          value: caseData.e_post_kontaktperson || '',
          has_value: !!(caseData.e_post_kontaktperson)
        },
        // Case type för att avgöra privatperson vs företag
        {
          id: 'case_type',
          name: 'case_type',
          type: 'text',
          value: caseData.case_type || 'private',
          has_value: !!(caseData.case_type)
        },
        // 🏷️ Ärendemärkning (kunder med aktiverad ärendemärkning)
        {
          id: 'work_order_number',
          name: 'work_order_number',
          type: 'text',
          value: caseData.work_order_number || '',
          has_value: !!(caseData.work_order_number)
        },
        {
          id: 'work_object',
          name: 'work_object',
          type: 'text',
          value: caseData.work_object || '',
          has_value: !!(caseData.work_object)
        },
        {
          id: 'room_number',
          name: 'room_number',
          type: 'text',
          value: caseData.room_number || '',
          has_value: !!(caseData.room_number)
        }
      ]
    }

    // Lägg till alla tekniker (primary, secondary, tertiary)
    if (caseData.primary_assignee_id && caseData.primary_assignee_name) {
      try {
        const { data: technician } = await supabase
          .from('technicians')
          .select('email')
          .eq('id', caseData.primary_assignee_id)
          .single()

        taskDetails.assignees.push({
          name: caseData.primary_assignee_name,
          email: technician?.email || ''
        })
      } catch {
        taskDetails.assignees.push({ name: caseData.primary_assignee_name, email: '' })
      }
    }
    if (caseData.secondary_assignee_id && caseData.secondary_assignee_name) {
      taskDetails.assignees.push({ name: caseData.secondary_assignee_name, email: '' })
    }
    if (caseData.tertiary_assignee_id && caseData.tertiary_assignee_name) {
      taskDetails.assignees.push({ name: caseData.tertiary_assignee_name, email: '' })
    }

    // Skapa customer info från case-data
    let customerInfo: CustomerInfo

    if (caseData.case_type === 'business' && caseData.foretag) {
      // För företagskunder, försök hämta från customers tabellen först
      try {
        const { data: customer, error } = await supabase
          .from('customers')
          .select('company_name, organization_number, contact_person')
          .eq('company_name', caseData.foretag)
          .single()

        if (!error && customer) {
          customerInfo = {
            company_name: customer.company_name,
            org_number: customer.organization_number || '',
            contact_person: customer.contact_person
          }
        } else {
          throw new Error('Customer not found')
        }
      } catch (error) {
        // Fallback till case-data
        customerInfo = {
          company_name: caseData.foretag || 'Företag',
          org_number: caseData.org_nr || '',
          contact_person: caseData.kontaktperson || ''
        }
      }
    } else {
      // För privatpersoner eller fallback
      customerInfo = {
        company_name: caseData.kontaktperson || 'Privatperson',
        org_number: caseData.personnummer || caseData.org_nr || '',
        contact_person: caseData.kontaktperson || ''
      }
    }

    return {
      taskDetails,
      customerInfo,
      preparations: (preparations || []) as any[],
      billingItems: (billingItems || []) as any[],
      images
    }
  }

  // Automatisk sparning av rapport till databas och storage - ENDAST för avtalsärenden
  const saveReportToDatabase = async (pdfBase64: string, filename: string) => {
    try {
      // ENDAST spara rapporter för avtalsärenden (contract cases)
      if (caseData.case_type !== 'contract') {
        console.log('Hoppar över sparning av rapport - inte ett avtalsärende')
        return null
      }

      // För contract cases, hämta customer_id direkt från cases tabellen
      let customerId = null
      
      // Först, försök hämta customer_id från cases tabellen
      const { data: caseRecord } = await supabase
        .from('cases')
        .select('customer_id')
        .eq('id', caseData.id)
        .single()
      
      if (caseRecord?.customer_id) {
        customerId = caseRecord.customer_id
        console.log('Customer ID hittad från cases tabellen:', customerId)
      } else {
        // Fallback: försök hitta kund via contact_email
        if (caseData.e_post_kontaktperson) {
          const { data: customer } = await supabase
            .from('customers')
            .select('id')
            .eq('contact_email', caseData.e_post_kontaktperson)
            .single()
          
          if (customer) {
            customerId = customer.id
            console.log('Customer ID hittad via email:', customerId)
            
            // Uppdatera cases med customer_id för framtida användning
            await supabase
              .from('cases')
              .update({ customer_id: customer.id })
              .eq('id', caseData.id)
          }
        }
      }

      // Hämta tekniker-id om tilldelad
      let technicianId = null
      if (caseData.primary_assignee_id) {
        technicianId = caseData.primary_assignee_id
      }

      // Spara rapport
      const { data: savedReport, error } = await sanitationReportService.saveReport(pdfBase64, {
        case_id: caseData.id,
        case_type: caseData.case_type === 'private' ? 'private_case' : 
                  caseData.case_type === 'business' ? 'business_case' : 'contract',
        customer_id: customerId,
        file_name: filename,
        technician_id: technicianId,
        technician_name: caseData.primary_assignee_name || caseData.assignee_name,
        pest_type: caseData.skadedjur,
        address: typeof caseData.adress === 'string' ? caseData.adress : 
                 caseData.adress?.formatted_address || 
                 caseData.adress?.line_1,
        report_metadata: {
          contact_person: caseData.kontaktperson,
          contact_email: caseData.e_post_kontaktperson,
          contact_phone: caseData.telefon_kontaktperson,
          price: caseData.case_price,
          status: caseData.status,
          description: caseData.description
        },
        created_by: profile?.user_id
      })

      if (error) {
        console.error('Error saving report to database:', error)
        toast.error('Kunde inte spara rapport i systemet')
        return null
      }

      toast.success('Rapport sparad i systemet!')
      return savedReport
    } catch (error) {
      console.error('Error in saveReportToDatabase:', error)
      toast.error('Ett fel uppstod vid sparning av rapport')
      return null
    }
  }

  // Kontrollera om rapport nyligen genererats
  const hasRecentReport = () => {
    if (!reportHistory.current) return false
    
    const fourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000)
    const reportDate = new Date(reportHistory.current.created_at || '')
    
    return reportDate > fourHoursAgo
  }

  // Formatera tid sedan rapport skapades
  const getTimeSinceReport = (report: SanitationReport) => {
    if (!report.created_at) return ''
    
    const created = new Date(report.created_at)
    const now = new Date()
    const diffMs = now.getTime() - created.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMins / 60)
    const diffDays = Math.floor(diffHours / 24)
    
    if (diffDays > 0) return `${diffDays} dag${diffDays > 1 ? 'ar' : ''} sedan`
    if (diffHours > 0) return `${diffHours} tim${diffHours > 1 ? 'mar' : 'me'} sedan`
    if (diffMins > 0) return `${diffMins} minut${diffMins > 1 ? 'er' : ''} sedan`
    return 'Nyss'
  }

  // Ladda ner PDF-rapport med varning för dubletter
  const downloadReport = async (skipWarning = false) => {
    try {
      // Varna om rapport nyligen genererats
      if (!skipWarning && hasRecentReport() && reportHistory.current) {
        const timeSince = getTimeSinceReport(reportHistory.current)
        const confirmMessage = `En rapport genererades för ${timeSince}.\n` +
          `Version ${reportHistory.current.version} av ${reportHistory.total_versions}.\n\n` +
          'Vill du skapa en ny version av rapporten?'
        
        if (!window.confirm(confirmMessage)) {
          return
        }
      }
      
      setIsGenerating(true)

      const { taskDetails, customerInfo, preparations, billingItems, images } = await createReportData()

      // Anropa Puppeteer-baserad PDF-generator
      const response = await fetch('/api/generate-work-report', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          taskDetails,
          customerInfo,
          preparations,
          billingItems,
          images
        })
      })

      if (!response.ok) {
        throw new Error('Kunde inte generera PDF')
      }

      const data = await response.json()
      
      if (!data.success || !data.pdf) {
        throw new Error('Ogiltig respons från PDF-generator')
      }

      const filename = data.filename || `Saneringsrapport_${taskDetails.task_id}_${new Date().toISOString().split('T')[0]}.pdf`

      // Spara automatiskt till databas och storage
      const savedReport = await saveReportToDatabase(data.pdf, filename)
      
      // Uppdatera lokal rapporthistorik
      if (savedReport) {
        const { data: updatedHistory } = await sanitationReportService.getReportHistory(caseData.id)
        if (updatedHistory) {
          setReportHistory(updatedHistory)
          setExistingReports(updatedHistory.history)
        }
      }

      // Konvertera base64 till blob och ladda ner
      const pdfBlob = base64ToBlob(data.pdf, 'application/pdf')
      const url = URL.createObjectURL(pdfBlob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      
      toast.success('Rapport nedladdad!')
    } catch (error) {
      console.error('Error downloading report:', error)
      toast.error('Kunde inte generera rapport')
      throw error
    } finally {
      setIsGenerating(false)
    }
  }

  // Helper function to convert base64 to blob
  const base64ToBlob = (base64: string, contentType: string) => {
    // Check if the data is comma-separated bytes (fallback for server issue)
    if (base64.includes(',') && /^\d+,\d+/.test(base64)) {
      console.warn('Received comma-separated bytes instead of base64, converting...')
      const bytes = base64.split(',').map(b => parseInt(b.trim(), 10))
      const byteArray = new Uint8Array(bytes)
      return new Blob([byteArray], { type: contentType })
    }
    
    // Normal base64 conversion
    const byteCharacters = atob(base64)
    const byteNumbers = new Array(byteCharacters.length)
    
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i)
    }
    
    const byteArray = new Uint8Array(byteNumbers)
    return new Blob([byteArray], { type: contentType })
  }

  // Skicka rapport till ansvarig tekniker med varning för dubletter
  const sendToTechnician = async (skipWarning = false, mottagare?: RapportMottagare) => {
    // Varna om rapport nyligen skickats
    if (!skipWarning && reportHistory.current?.sent_to_technician) {
      const timeSince = reportHistory.current.sent_to_technician_at 
        ? getTimeSinceReport({ ...reportHistory.current, created_at: reportHistory.current.sent_to_technician_at })
        : ''
      
      const confirmMessage = timeSince 
        ? `En rapport skickades till tekniker för ${timeSince}.\nVill du skicka en ny version?`
        : 'En rapport har redan skickats till tekniker.\nVill du skicka en ny version?'
      
      if (!window.confirm(confirmMessage)) {
        return
      }
    }

    // Hämta tekniker-email från primary_assignee_id om assignee_email inte finns
    let technicianEmail = mottagare?.email || caseData.assignee_email
    let technicianName = mottagare ? (mottagare.namn || undefined) : caseData.assignee_name

    if (!technicianEmail && caseData.primary_assignee_id) {
      try {
        const { data: technician, error } = await supabase
          .from('technicians')
          .select('email, name')
          .eq('id', caseData.primary_assignee_id)
          .single()

        if (!error && technician) {
          technicianEmail = technician.email
          technicianName = technician.name
        }
      } catch (error) {
        console.error('Error fetching technician:', error)
      }
    }

    if (!technicianEmail) {
      toast.error('Ingen tekniker tilldelad detta ärende')
      return
    }

    try {
      setIsGenerating(true)
      
      const { taskDetails, customerInfo, preparations, billingItems, images } = await createReportData()

      const response = await fetch('/api/send-work-report', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          taskDetails,
          customerInfo,
          preparations,
          billingItems,
          images,
          recipientType: 'technician',
          recipientEmail: technicianEmail,
          recipientName: technicianName
        })
      })

      if (!response.ok) {
        throw new Error('Kunde inte skicka rapport')
      }

      const data = await response.json()
      
      // Spara automatiskt till databas och storage när rapport skickas
      if (data.pdf) {
        const filename = data.filename || `Saneringsrapport_${taskDetails.task_id}_${new Date().toISOString().split('T')[0]}.pdf`
        const savedReport = await saveReportToDatabase(data.pdf, filename)
        
        // Uppdatera status att rapporten har skickats till tekniker
        if (savedReport?.id) {
          await sanitationReportService.updateReportStatus(savedReport.id, {
            sent_to_technician: true,
            sent_to_technician_at: new Date().toISOString()
          })
        }
      }

      toast.success(`Rapport skickad till ${technicianName || 'tekniker'}!`)
    } catch (error) {
      console.error('Error sending report to technician:', error)
      toast.error('Kunde inte skicka rapport till tekniker')
      throw error
    } finally {
      setIsGenerating(false)
    }
  }

  // Skicka rapport till kontaktperson med varning för dubletter
  const sendToContact = async (skipWarning = false, mottagare?: RapportMottagare) => {
    // Varna om rapport nyligen skickats till kund
    if (!skipWarning && reportHistory.current?.sent_to_customer) {
      const timeSince = reportHistory.current.sent_to_customer_at 
        ? getTimeSinceReport({ ...reportHistory.current, created_at: reportHistory.current.sent_to_customer_at })
        : ''
      
      const confirmMessage = timeSince 
        ? `En rapport skickades till kund för ${timeSince}.\nVill du skicka en ny version?`
        : 'En rapport har redan skickats till kund.\nVill du skicka en ny version?'
      
      if (!window.confirm(confirmMessage)) {
        return
      }
    }

    const kontaktEpost = mottagare?.email || caseData.e_post_kontaktperson
    const kontaktNamn = mottagare ? (mottagare.namn ?? caseData.kontaktperson) : caseData.kontaktperson
    const mottagarLista = mottagare?.lista?.length ? mottagare.lista : (kontaktEpost ? [kontaktEpost] : [])
    if (mottagarLista.length === 0) {
      toast.error('Ingen email-adress för kontaktperson')
      return
    }

    try {
      setIsGenerating(true)
      
      const { taskDetails, customerInfo, preparations, billingItems, images } = await createReportData()

      const response = await fetch('/api/send-work-report', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          taskDetails,
          customerInfo,
          preparations,
          billingItems,
          images,
          recipientType: 'contact',
          recipientEmails: mottagarLista,
          recipientName: mottagarLista.length > 1 ? null : kontaktNamn,
          // Utskicket loggas på ärendet (tidigare mottagare hos kunden och Kommunikation)
          arende: { id: caseData.id, kalla: caseData.case_type === 'private' ? 'private_cases' : caseData.case_type === 'business' ? 'business_cases' : 'cases' }
        })
      })

      if (!response.ok) {
        throw new Error('Kunde inte skicka rapport')
      }

      const data = await response.json()
      
      // Spara automatiskt till databas och storage när rapport skickas
      if (data.pdf) {
        const filename = data.filename || `Saneringsrapport_${taskDetails.task_id}_${new Date().toISOString().split('T')[0]}.pdf`
        const savedReport = await saveReportToDatabase(data.pdf, filename)
        
        // Uppdatera status att rapporten har skickats till kund
        if (savedReport?.id) {
          await sanitationReportService.updateReportStatus(savedReport.id, {
            sent_to_customer: true,
            sent_to_customer_at: new Date().toISOString(),
            status: 'sent'
          })
        }
      }

      toast.success(mottagarLista.length > 1 ? `Rapporten skickad till ${mottagarLista.length} mottagare` : `Rapporten skickad till ${kontaktNamn || mottagarLista[0]}`)
    } catch (error) {
      console.error('Error sending report to contact:', error)
      toast.error('Kunde inte skicka rapport till kontaktperson')
      throw error
    } finally {
      setIsGenerating(false)
    }
  }

  // Kontrollera om rapporten kan genereras
  const canGenerateReport = () => {
    // Kräver ClickUp task ID och grundläggande case data
    return !!(caseData.clickup_task_id || caseData.id) && caseData.title && caseData.title.length > 0
  }

  return {
    downloadReport,
    sendToTechnician,
    sendToContact,
    isGenerating,
    canGenerateReport: canGenerateReport(),
    /** Ärendet för rapportutskicken (tidigare mottagare hos kunden) */
    rapportArende: rapportArende(caseData.id, caseData.case_type),
    hasTechnicianEmail: !!(caseData.assignee_email || caseData.primary_assignee_id),
    hasContactEmail: !!caseData.e_post_kontaktperson,
    technicianName: caseData.assignee_name || caseData.primary_assignee_name,
    contactName: caseData.kontaktperson,
    // Ny rapporthistorik-data
    existingReports,
    reportHistory,
    hasRecentReport: hasRecentReport(),
    totalReports: reportHistory.total_versions,
    currentReport: reportHistory.current,
    getTimeSinceReport
  }
}