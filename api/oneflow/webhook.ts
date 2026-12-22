// api/oneflow/webhook.ts - Förbättrad Oneflow Webhook Handler med Contracts Integration
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import crypto from 'crypto'
import fetch from 'node-fetch'
import { refreshTemplates, isKnownTemplate, contractTypeOf, getKnownTemplateIds } from '../_lib/oneflowTemplates'
import { processSignedContract } from '../_lib/contractSigning'
import { loggaSignering } from '../_lib/signeringOmkorning'
import { isLiveContract, LIVE_CONTRACT_STATUSES, type ContractLifecycleFields } from '../../src/utils/contractLifecycle'
import { classifyOneflowBillingField } from '../../src/shared/invoiceDelivery'
import { oneflowProductsValue, wizardProductsValue } from '../../src/shared/oneflowProductValue'
import { jamforMedOneflow, type RotRutForvantat } from '../../src/shared/rotRutOffert'
import {
  caseStatusForDocument,
  documentEventText,
  documentKindOf,
  type DocumentKind,
} from '../../src/shared/documentStatus'
import { isSignedContractRow, webhookMayChangeStatus } from '../../src/shared/contractStatusGuard'
import { skapaAnsvarigUppslag } from '../_lib/begoneAnsvarig'

// Miljövariabler
const SUPABASE_URL = process.env.VITE_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!
const ONEFLOW_SIGN_KEY = process.env.ONEFLOW_WEBHOOK_SECRET!
const ONEFLOW_API_TOKEN = process.env.ONEFLOW_API_TOKEN!
const ONEFLOW_USER_EMAIL = 'info@begone.se' // Centraliserad avsändare

// Supabase admin client
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

// Interface för Oneflow webhook payload
interface OneflowWebhookPayload {
  contract: {
    id: number
    name?: string
    state?: string
  }
  callback_id: string
  events: Array<{
    created_time: string
    id: number
    type: string
    contract?: {
      id: number
      state?: string
    }
  }>
  signature: string
}

// Interface för webhook log entry
interface WebhookLogEntry {
  event_type: string
  oneflow_contract_id: string
  status: 'received' | 'verified' | 'processed' | 'error'
  details: any
  error_message?: string
}

// Interface för OneFlow kontrakt från API
interface OneflowContractDetails {
  id: number
  name: string
  state: string
  template?: {
    id: number
    name: string
  }
  // Alternativa platser där OneFlow kan spara template ID
  _private_ownerside?: {
    template_id?: number
    custom_id?: string
    [key: string]: any
  }
  template_id?: number // Direkt på root-objektet
  data_fields: Array<{
    custom_id?: string
    value: string
    _private_ownerside?: {
      custom_id?: string
      [key: string]: any
    }
  }>
  parties: Array<{
    type: 'company' | 'individual'
    name?: string
    country?: string
    identification_number?: string
    participants: Array<{
      name: string
      email: string
      signatory: boolean
      phone_number?: string
    }>
  }>
  product_groups?: Array<{
    name?: string
    products: Array<{
      name: string
      description: string
      price_1: { amount: { amount: string } }
      quantity: { amount: number }
    }>
  }>
  created_time: string
  updated_time: string
}

// Interface för contract insert data
interface ContractInsertData {
  oneflow_contract_id: string
  source_type: 'manual'
  source_id: null
  type: 'contract' | 'offer'
  status: 'pending' | 'signed' | 'declined' | 'active' | 'ended' | 'overdue'
  template_id: string
  begone_employee_name?: string | null
  begone_employee_email?: string | null
  contract_length?: string | null
  start_date?: string | null
  signing_deadline?: string | null
  contact_person?: string | null
  contact_email?: string | null
  contact_phone?: string | null
  contact_address?: string | null
  company_name?: string | null
  organization_number?: string | null
  agreement_text?: string | null
  total_value?: number | null
  /** Wizardens beräkning (price_1 x antal); används i stället för total_value på wizardens avtal. Sparas inte. */
  wizard_total_value?: number | null
  selected_products?: any
  billing_email?: string | null
  billing_address?: string | null
  customer_id?: string | null
}

// Inaktivera Vercels body parser för att hantera raw body
export const config = {
  api: {
    bodyParser: false,
  },
}

// Sätt CORS headers
const setCorsHeaders = (res: VercelResponse) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-oneflow-signature')
}

// Läs raw body från request
const getRawBody = async (req: VercelRequest): Promise<string> => {
  return new Promise((resolve, reject) => {
    let data = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => { data += chunk })
    req.on('end', () => resolve(data))
    req.on('error', (err) => reject(err))
  })
}

// Verifiera Oneflow signatur
const verifySignature = (payload: OneflowWebhookPayload): boolean => {
  if (!ONEFLOW_SIGN_KEY) {
    // Faila stängt: utan secret kan vi inte skilja äkta Oneflow-anrop från förfalskade
    console.error('🚨 ONEFLOW_WEBHOOK_SECRET saknas - webhook avvisas (faila stängt)')
    return false
  }

  const expectedSignature = crypto
    .createHash('sha1')
    .update(payload.callback_id + ONEFLOW_SIGN_KEY)
    .digest('hex')

  const isValid = expectedSignature === payload.signature
  
  if (isValid) {
    console.log('✅ Signatur verifierad framgångsrikt')
  } else {
    console.error('❌ Ogiltig signatur:', {
      expected: expectedSignature,
      received: payload.signature,
      callback_id: payload.callback_id
    })
  }

  return isValid
}

// Logga webhook till databas (utan att stoppa processingen vid fel)
const logWebhookToDatabase = async (logEntry: WebhookLogEntry) => {
  try {
    // Säkerställ att vi har alla required fields
    const safeLogEntry = {
      event_type: logEntry.event_type || 'unknown',
      oneflow_contract_id: logEntry.oneflow_contract_id || 'unknown',
      status: logEntry.status || 'error',
      details: logEntry.details || {},
      error_message: logEntry.error_message || null,
      created_at: new Date().toISOString()
    }
    
    const { error } = await supabase
      .from('oneflow_sync_log')
      .insert(safeLogEntry)

    if (error) {
      console.error('❌ Fel vid loggning till databas:', error.message)
      console.error('❌ Log entry som försöktes sparas:', safeLogEntry)
      console.warn('⚠️ Webhook-loggning misslyckades men fortsätter processering...')
      return // Fortsätt utan att kasta fel
    }

    console.log('💾 Webhook loggad till databas framgångsrikt')
  } catch (error) {
    console.error('❌ Databasfel vid webhook-loggning:', error)
    console.warn('⚠️ Webhook-loggning misslyckades men fortsätter processering...')
    // Kasta INTE error här - låt webhook-processingen fortsätta
  }
}

// Hämta kontrakt-detaljer från OneFlow API (med retry för timing-problem)
const fetchOneflowContractDetails = async (contractId: string, retryCount = 0, skipRetryForMissingTemplate = false): Promise<OneflowContractDetails | null> => {
  try {
    console.log(`🔍 Hämtar kontrakt-detaljer från OneFlow API: ${contractId} (försök ${retryCount + 1}/5)`)

    const response = await fetch(`https://api.oneflow.com/v1/contracts/${contractId}`, {
      method: 'GET',
      headers: {
        'x-oneflow-api-token': ONEFLOW_API_TOKEN,
        'x-oneflow-user-email': 'info@begone.se',
        'Accept': 'application/json'
      }
    })

    console.log(`📡 OneFlow API response status: ${response.status}`)

    if (!response.ok) {
      const errorText = await response.text()
      console.error('❌ OneFlow API-fel:', response.status, response.statusText)
      console.error('❌ Error response:', errorText)
      return null
    }

    const contractDetails = await response.json() as OneflowContractDetails
    
    // Försök hitta template ID från olika platser där OneFlow kan spara den
    let templateId: number | null = null
    let templateName: string = 'Unknown'
    
    if (contractDetails?.template?.id) {
      templateId = contractDetails.template.id
      templateName = contractDetails.template.name || 'Unknown'
      console.log(`✅ Template ID hittad i standard plats: ${templateId}`)
    } else if (contractDetails?._private_ownerside?.template_id) {
      templateId = contractDetails._private_ownerside.template_id
      templateName = 'API Created Template'
      console.log(`✅ Template ID hittad i _private_ownerside: ${templateId}`)
    } else if (contractDetails?.template_id) {
      templateId = contractDetails.template_id
      templateName = 'Direct Template'
      console.log(`✅ Template ID hittad direkt på root: ${templateId}`)
    }
    
    console.log('📦 Raw contract details response:')
    console.log(`- ID: ${contractDetails?.id}`)
    console.log(`- Name: ${contractDetails?.name || 'N/A'}`)
    console.log(`- State: ${contractDetails?.state}`)
    console.log(`- Template ID (standard): ${contractDetails?.template?.id || 'SAKNAS'}`)
    console.log(`- Template ID (_private_ownerside): ${contractDetails?._private_ownerside?.template_id || 'SAKNAS'}`)
    console.log(`- Template ID (root): ${contractDetails?.template_id || 'SAKNAS'}`)
    console.log(`- ✅ SLUTLIG Template ID: ${templateId || 'SAKNAS'}`)
    console.log(`- Template name: ${templateName}`)

    if (!contractDetails) {
      console.error('❌ Kontrakt-detaljer är null eller undefined')
      return null
    }
    
    // Om vi hittade template ID, sätt den i standard-platsen för enklare hantering senare
    if (templateId && !contractDetails.template) {
      contractDetails.template = {
        id: templateId,
        name: templateName
      }
      console.log(`📝 Template info satt i standard plats för vidare processering`)
    }

    // Om template info FORTFARANDE saknas och vi inte ska skippa retry
    if (!templateId && !skipRetryForMissingTemplate && retryCount < 4) {
      const waitTime = (retryCount + 1) * 10000 // 10s, 20s, 30s, 40s
      console.log(`⏰ Template info saknas helt, väntar ${waitTime/1000} sekunder och försöker igen...`)
      await new Promise(resolve => setTimeout(resolve, waitTime))
      return await fetchOneflowContractDetails(contractId, retryCount + 1, skipRetryForMissingTemplate)
    }
    
    console.log('✅ Kontrakt-detaljer hämtade:', contractDetails.name || `ID ${contractDetails.id}`)
    return contractDetails

  } catch (error) {
    console.error('💥 Fel vid hämtning av kontrakt-detaljer:', error)
    return null
  }
}

// Kontrollera om kontrakt ska processas (inte draft eller oanvänd mall)
const shouldProcessContract = (details: OneflowContractDetails): boolean => {
  // Hoppa över draft-kontrakt
  if (details.state === 'draft') {
    console.log(`🚫 Hoppar över draft-kontrakt: ${details.id}`)
    return false
  }
  
  // Hoppa över kontrakt utan template (anställningsavtal etc)
  const templateId = details.template?.id
  if (!templateId) {
    console.log(`🚫 Hoppar över kontrakt utan template: ${details.id}`)
    console.log(`ℹ️ Detta är normalt för contract:publish events`)
    console.log(`ℹ️ Kontraktet processas när contract:content_update kommer`)
    return false
  }
  
  // Hoppa över kontrakt som inte använder våra mallar
  if (!isKnownTemplate(templateId.toString())) {
    console.log(`🚫 Hoppar över kontrakt med oanvänd mall ${templateId}: ${details.id}`)
    console.log(`📌 Mall namn: ${details.template?.name || 'Okänd'}`)
    return false
  }
  
  console.log(`✅ Kontrakt godkänt för processering: ${details.id} (mall: ${templateId})`)
  return true
}

// Template field mapping - definierar ordningen på fält för varje mall
const TEMPLATE_FIELD_ORDER: { [templateId: string]: string[] } = {
  // Skadedjursavtal (8486368)
  '8486368': [
    'begynnelsedag',           // Index 0 - Startdatum
    'kontaktperson',           // Index 1 - Kontaktperson
    'foretag',                 // Index 2 - Företag
    'org-nr',                  // Index 3 - Org nummer
    'e-post-kontaktperson',    // Index 4 - E-post kontaktperson  
    'utforande-adress',        // Index 5 - Utförande adress
    'e-post-anstlld',          // Index 6 - E-post anställd
    'anstalld',                // Index 7 - Anställd
    'vr-kontakt-mail',         // Index 8 - Vår kontakt mail
    'tel-nr',                  // Index 9 - Telefonnummer
    'stycke-1',                // Index 10 - Stycke 1
    'avtalslngd',              // Index 11 - Avtalslängd
    'datum',                   // Index 12 - Datum
    'arbetsbeskrivning',       // Index 13 - Arbetsbeskrivning
    'stycke-2',                // Index 14 - Stycke 2
    'ovrig-info'               // Index 15 - Övrig info
  ],
  // Lägg till fler mallar här när vi vet deras fältordning
  '9324573': [], // Avtal Betesstationer - behöver mappas
  '8465556': [], // Avtal Betongstationer - behöver mappas
  '8462854': [], // Avtal Mekaniska fällor - behöver mappas
  '8732196': []  // Avtal Indikationsfällor - behöver mappas
}

// Extrahera data från OneFlow kontrakt och konvertera till vårt format
const parseContractDetailsToInsertData = (details: OneflowContractDetails): ContractInsertData => {
  // Mappa OneFlow state till våra statusar (draft är borttaget)
  const statusMapping: { [key: string]: ContractInsertData['status'] } = {
    'pending': 'pending',
    'signed': 'signed',
    'declined': 'declined',
    'overdue': 'overdue',
    'published': 'pending',
    'completed': 'active',
    'cancelled': 'declined',
    'canceled': 'declined',
    'expired': 'overdue'
  }

  // Bestäm typ baserat på template ID (mer tillförlitligt än namn)
  const contractType = details.template?.id ? contractTypeOf(details.template.id.toString()) : null
  const contractName = details.name || ''
  const templateName = details.template?.name || ''
  const isOffer = contractType === 'offer' || 
                  contractName.toLowerCase().includes('offert') || 
                  templateName.toLowerCase().includes('offert')
  
  // Extrahera data fields - hantera både custom_id och index-baserad mappning
  let dataFields: { [key: string]: string } = {}
  
  // Kontrollera om vi har custom_ids
  const hasCustomIds = details.data_fields.some(field => 
    field.custom_id || field._private_ownerside?.custom_id
  )
  
  if (hasCustomIds) {
    // Använd custom_id om tillgänglig
    dataFields = Object.fromEntries(
      details.data_fields.map(field => {
        const customId = field.custom_id || field._private_ownerside?.custom_id || 'undefined'
        return [customId, field.value]
      }).filter(([customId]) => customId !== 'undefined')
    )
  } else {
    // Använd index-baserad mappning för API-skapade kontrakt
    const templateId = details.template?.id?.toString()
    const fieldOrder = TEMPLATE_FIELD_ORDER[templateId || '']
    
    if (fieldOrder && fieldOrder.length > 0) {
      console.log(`📝 Använder index-baserad mappning för mall ${templateId}`)
      details.data_fields.forEach((field, index) => {
        if (index < fieldOrder.length) {
          const fieldName = fieldOrder[index]
          dataFields[fieldName] = field.value || ''
          console.log(`  Mappat index ${index} → ${fieldName}: ${field.value || '(tomt)'}`)
        }
      })
    } else {
      console.log(`⚠️ Ingen fältordning definierad för mall ${templateId}`)
      // Fallback: använd index som nyckel
      details.data_fields.forEach((field, index) => {
        dataFields[`field_${index}`] = field.value || ''
      })
    }
  }
  
  // Debug: Logga alla tillgängliga data fields
  console.log('📋 Tillgängliga data fields från OneFlow:')
  Object.entries(dataFields).forEach(([key, value]) => {
    console.log(`  - ${key}: ${value || '(tomt)'}`)
  })
  
  // Specifikt leta efter faktura-email med key eller extern nyckel
  const billingEmailKey = '101d137e-236c-43c9-bf11-d14749ac8f4b'
  const billingEmailExternKey = 'faktura-adress-pdf'
  
  // Hitta faktura-email från data fields
  let billingEmail: string | null = null
  let billingAddress: string | null = null
  
  // Först kolla med den exakta key
  if (dataFields[billingEmailKey]) {
    billingEmail = dataFields[billingEmailKey]
    console.log(`✅ Hittade faktura-email med key: ${billingEmail}`)
  }
  // Sedan kolla med extern nyckel
  else if (dataFields[billingEmailExternKey]) {
    billingEmail = dataFields[billingEmailExternKey]
    console.log(`✅ Hittade faktura-email med extern nyckel: ${billingEmail}`)
  }
  // Kolla också om det finns ett separat faktura-adress fält
  else if (dataFields['faktura-email'] || dataFields['billing-email']) {
    billingEmail = dataFields['faktura-email'] || dataFields['billing-email']
    console.log(`✅ Hittade faktura-email med alternativt namn: ${billingEmail}`)
  }
  
  // Leta efter faktura-adress
  if (dataFields['faktura-adress'] || dataFields['billing-address']) {
    billingAddress = dataFields['faktura-adress'] || dataFields['billing-address']
    console.log(`✅ Hittade faktura-adress: ${billingAddress}`)
  }

  // Kunden kan skriva vad som helst i fakturafältet (Nacka vatten och avfall
  // skrev sin skanningsadress). Bara en giltig e-postadress blir fakturamejl;
  // annan text sparas som fakturaadress för ekonomi att bekräfta
  // (src/shared/invoiceDelivery.ts).
  const billingField = classifyOneflowBillingField(billingEmail)
  billingEmail = billingField.billingEmail
  if (billingField.billingText && !billingAddress) billingAddress = billingField.billingText
  
  console.log('📋 Parties från OneFlow:')
  details.parties?.forEach((party, index) => {
    console.log(`  Party ${index}: ${party.name} (${party.country})`)
    party.participants?.forEach(participant => {
      console.log(`    - ${participant.name} (${participant.email})`)
    })
  })
  
  // Helper-funktion för att hitta datafält med olika varianter av namn
  const findField = (...fieldNames: string[]): string | undefined => {
    for (const fieldName of fieldNames) {
      // Testa olika varianter av fältnamnet
      const variations = [
        fieldName,
        fieldName.toLowerCase(),
        fieldName.replace(/-/g, ''),
        fieldName.replace(/-/g, '_'),
        fieldName.replace(/_/g, '-')
      ]
      
      for (const variant of variations) {
        if (dataFields[variant] !== undefined) {
          console.log(`✅ Hittade fält: ${variant} = ${dataFields[variant]}`)
          return dataFields[variant]
        }
      }
    }
    console.log(`⚠️ Kunde inte hitta fält: ${fieldNames.join(', ')}`)
    return undefined
  }

  // Hämta kontaktinformation — prioritera motparten (inte BeGone)
  const firstParty = details.parties?.[0]
  const firstParticipant = firstParty?.participants?.[0]
  const counterParty = details.parties?.find((p: any) =>
    p.type !== 'owner' && !p.name?.toLowerCase().includes('begone')
  )
  const counterParticipant = counterParty?.participants?.[0]

  // Beräkna totalt värde från produkter (src/shared/oneflowProductValue.ts).
  // Avtal gjorda direkt i Oneflow: den priskolumn som syns, efter rabatt,
  // gånger antal. Wizardens avtal räknas som förut (wizard_total_value),
  // eftersom äldre ROT-offerter har avdraget i den dolda kolumnen. ROT/RUT-
  // offerterna räknas på price_1 (3.127.5, "Pris inkl. moms") och variant B:s
  // avdragsrad (3.127.3) räknas inte: värdet är totalen före avdrag.
  const productValue = oneflowProductsValue(details.product_groups)
  const totalValue = productValue.total
  const wizardTotalValue = wizardProductsValue(details.product_groups)
  console.log('💰 Beräknar produktvärde:')
  for (const r of productValue.rows) {
    console.log(`    - ${r.name}: ${r.unitPrice} kr (${r.priceKey}, lista ${r.listPrice}) x ${r.quantity} = ${r.total} kr`)
  }
  console.log(`  💰 Totalt värde: ${totalValue} kr`)

  // Bygg agreement text från data fields. Detta är "Avtalsobjekt" i mallen:
  // vad som ingår, antal stationer per plats, besöksintervall. Visas under
  // § 1 Omfattning på avtalskartan.
  const agreementParts = [
    dataFields['stycke-1'],
    dataFields['stycke-2'],
    dataFields['arbetsbeskrivning'],
    dataFields['ovrig-info']
  ].filter(Boolean)

  return {
    oneflow_contract_id: details.id.toString(),
    source_type: 'manual',
    source_id: null,
    type: isOffer ? 'offer' : 'contract',
    status: statusMapping[details.state] || 'pending',
    template_id: details.template?.id?.toString() || 'no_template',
    
    // BeGone-information
    begone_employee_name: findField('anstalld', 'anställd', 'vr-kontaktperson', 'vår-kontaktperson') || null,
    begone_employee_email: findField('e-post-anstlld', 'e-post-anstalld', 'e-post-anställd', 'vr-kontakt-mail', 'vår-kontakt-mail') || null,
    contract_length: findField('avtalslngd', 'avtalslängd', 'avtals-längd', 'contract-length') || null,
    start_date: findField('begynnelsedag', 'startdatum', 'start-date', 'utfrande-datum', 'utförande-datum') || null,
    signing_deadline: extractSigningDeadline(details),
    
    // Kontakt-information (använd party/participant som fallback)
    contact_person: findField('Kontaktperson', 'kontaktperson', 'kontakt-person', 'contact-person') || counterParticipant?.name || firstParticipant?.name || null,
    contact_email: findField('e-post-kontaktperson', 'kontaktperson-e-post', 'contact-email', 'e-post') || counterParticipant?.email || firstParticipant?.email || null,
    contact_phone: findField('telefonnummer-kontaktperson', 'tel-nr', 'telefon', 'phone', 'telefonnummer') || counterParticipant?.phone_number || firstParticipant?.phone_number || null,
    // Offertmallarna heter utfrande-adress och per--org-nr (Oneflow tar bort å/ä/ö),
    // samma nycklar som sync-offers och import-contracts mappar
    contact_address: findField('utfrande-adress', 'utforande-adress', 'utförande-adress', 'adress', 'address', 'leveransadress') || null,
    company_name: findField('foretag', 'företag', 'kund', 'company', 'bolag') || counterParty?.name || counterParticipant?.name || null,
    // Aldrig firstParty som reserv: det är BeGone (559378-9208), som då sparades
    // som kundens nummer på privatoffertar där motparten saknar id-nummer
    organization_number: findField('per--org-nr', 'org-nr', 'orgnr', 'per-org-nr', 'organisationsnummer') || counterParty?.identification_number || null,
    
    // Avtal/Offert-detaljer  
    agreement_text: agreementParts.join('\n\n'),
    total_value: totalValue > 0 ? totalValue : null,
    wizard_total_value: wizardTotalValue > 0 ? wizardTotalValue : null,
    selected_products: details.product_groups || null,
    
    // Fakturering
    billing_email: billingEmail || null,
    billing_address: billingAddress || null,
    
    // Kundkoppling sätts senare vid signering
    customer_id: null
  }
}

// Extrahera signeringsdeadline ur Oneflow-kontraktsobjektet.
// Fältnamnet varierar mellan API-versioner — prova kända kandidater och logga
// om inget hittas så vi kan komplettera listan.
const extractSigningDeadline = (details: any): string | null => {
  const raw =
    details?.signing_period_expiry_date ||
    details?._private?.signing_period_expiration?.expire_date ||
    details?._private_ownerside?.signing_period_expiration?.expire_date ||
    details?.signing_period_expiration?.expire_date ||
    null
  if (!raw) return null
  const dateStr = String(raw).substring(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : null
}

// Notiser om dokument (workshop 2026-11-26). Går via public.notis_skapa, som
// bara skapar notisen om typen är aktiv för personen (Notiser på Användarkonton
// personal) och köar e-post för den som valt det (Mitt konto). case_id =
// contracts.id och case_type null: klockan öppnar då Dokumentsigneringen.
const dokumentFor = async (contractId: string) => {
  const { data } = await supabase
    .from('contracts')
    .select('id, type, company_name, contact_person, created_by_email, begone_employee_email')
    .eq('oneflow_contract_id', contractId)
    .maybeSingle()
  return data as {
    id: string; type: string | null; company_name: string | null; contact_person: string | null
    created_by_email: string | null; begone_employee_email: string | null
  } | null
}

// Kunden har signerat: notis till den som skapade dokumentet och ansvarig på BeGone
const notifyDocumentOwners = async (contractId: string, signerName: string): Promise<void> => {
  try {
    const doc = await dokumentFor(contractId)
    if (!doc) return
    const emails = [...new Set([doc.created_by_email, doc.begone_employee_email]
      .filter((e): e is string => !!e)
      .flatMap(e => [e, e.toLowerCase()]))]
    if (emails.length === 0) return
    const { data: profiler } = await supabase.from('profiles').select('id').in('email', emails)
    const namn = doc.company_name || doc.contact_person || 'kunden'
    const slag = documentKindOf(doc.type) === 'offer' ? 'Offert' : 'Avtal'
    for (const recipientId of [...new Set((profiler ?? []).map(p => p.id as string))]) {
      // Webhooken kan komma flera gånger för samma signering
      const { data: finns } = await supabase
        .from('notifications')
        .select('id')
        .eq('recipient_id', recipientId)
        .eq('type', 'document_signed')
        .eq('case_id', doc.id)
        .limit(1)
      if (finns && finns.length > 0) continue
      await supabase.rpc('notis_skapa', {
        p_type: 'document_signed',
        p_recipient_id: recipientId,
        p_title: `${slag} signerat: ${namn}`,
        p_preview: `Signerat av ${signerName}`,
        p_case_id: doc.id,
        p_case_title: namn,
        p_sender_name: 'Oneflow',
      })
    }
  } catch (err) {
    console.error('notifyDocumentOwners fel:', err)
  }
}

// Kunden har kommenterat i Oneflow: notis till alla med typen aktiv (koordinatorer som standard)
const notifyCustomerComment = async (
  contractId: string,
  nya: Array<{ author: string | null; body: string }>
): Promise<void> => {
  try {
    const doc = await dokumentFor(contractId)
    if (!doc) return
    const { data: mottagare } = await supabase.rpc('notis_mottagare', { p_type: 'document_customer_comment' })
    const namn = doc.company_name || doc.contact_person || 'kunden'
    const senaste = nya[nya.length - 1]
    const text = senaste.body.length > 200 ? `${senaste.body.slice(0, 200)}…` : senaste.body
    const preview = `${senaste.author || 'Kunden'}: ${text}${nya.length > 1 ? ` (${nya.length} nya kommentarer)` : ''}`
    for (const recipientId of (mottagare ?? []) as string[]) {
      await supabase.rpc('notis_skapa', {
        p_type: 'document_customer_comment',
        p_recipient_id: recipientId,
        p_title: `Kundkommentar: ${namn}`,
        p_preview: preview,
        p_case_id: doc.id,
        p_case_title: namn,
        p_sender_name: senaste.author || 'Kunden',
      })
    }
  } catch (err) {
    console.error('notifyCustomerComment fel:', err)
  }
}

// Synka Oneflow-kommentarer till oneflow_comments (dokumentchatten).
// Körs vid comment:create-webhook — hämtar hela tråden och upsertar, så även
// historik/svar som skapats innan persistensen fångas ikapp.
const syncOneflowComments = async (contractId: string): Promise<void> => {
  try {
    const response = await fetch(
      `https://api.oneflow.com/v1/contracts/${contractId}/comments`,
      {
        headers: {
          'x-oneflow-api-token': process.env.ONEFLOW_API_TOKEN!,
          'x-oneflow-user-email': process.env.ONEFLOW_USER_EMAIL || 'info@begone.se',
          Accept: 'application/json',
        },
      }
    )
    if (!response.ok) {
      console.error(`💬 Kunde inte hämta kommentarer för ${contractId}: HTTP ${response.status}`)
      return
    }
    const data = await response.json() as {
      data?: Array<{
        id: number
        body?: string
        created_time?: string
        private?: boolean
        parent_id?: number | null
        participants?: { sender?: { participant_name?: string; party_name?: string } }
      }>
    }
    const comments = data.data || []
    if (comments.length === 0) return

    const rows = comments.map(c => {
      const partyName = c.participants?.sender?.party_name || ''
      return {
        oneflow_contract_id: contractId,
        oneflow_comment_id: c.id,
        parent_comment_id: c.parent_id ?? null,
        author_name: c.participants?.sender?.participant_name || null,
        author_email: null,
        // BeGone-part = internt inlägg, allt annat = kund
        author_type: partyName.toLowerCase().includes('begone') ? 'internal' : 'customer',
        is_private: c.private ?? false,
        body: c.body || '',
        commented_at: c.created_time || new Date().toISOString(),
      }
    })

    // Vilka kommentarer är nya? Upserten skriver om hela tråden, så jämför
    // mot det som redan är sparat innan den körs.
    const { data: befintliga } = await supabase
      .from('oneflow_comments')
      .select('oneflow_comment_id')
      .eq('oneflow_contract_id', contractId)
    const kanda = new Set((befintliga ?? []).map(r => Number(r.oneflow_comment_id)))
    const nyaFranKund = rows.filter(r => r.author_type === 'customer' && !r.is_private && !kanda.has(r.oneflow_comment_id))

    const { error } = await supabase
      .from('oneflow_comments')
      .upsert(rows, { onConflict: 'oneflow_comment_id', ignoreDuplicates: false })
    if (error) {
      console.error('💬 Kunde inte spara kommentarer:', error)
    } else {
      console.log(`💬 ${rows.length} kommentarer synkade för kontrakt ${contractId}`)
      if (nyaFranKund.length > 0) {
        await notifyCustomerComment(contractId, nyaFranKund.map(r => ({ author: r.author_name, body: r.body })))
      }
    }
  } catch (err) {
    console.error('💬 syncOneflowComments fel:', err)
  }
}

// Spara eller uppdatera kontrakt i databasen
const saveOrUpdateContract = async (contractData: ContractInsertData, options?: { preserveStatus?: boolean }): Promise<void> => {
  try {
    console.log('💾 Sparar/uppdaterar kontrakt i databas:', contractData.oneflow_contract_id)

    // Ansvarig från BeGone skrivs enhetligt (api/_lib/begoneAnsvarig.ts).
    // Bara stavningen ändras: tomt värde förblir null som förut.
    const ansvarig = await skapaAnsvarigUppslag(supabase)(contractData.begone_employee_name, contractData.begone_employee_email)
    contractData = { ...contractData, begone_employee_name: ansvarig.name, begone_employee_email: ansvarig.email }

    // Kontrollera om kontraktet redan finns
    const { data: existingContract, error: checkError } = await supabase
      .from('contracts')
      .select('id, type, status, source_id, source_type, created_by_email, rot_rut_expected')
      .eq('oneflow_contract_id', contractData.oneflow_contract_id)
      .single()

    if (checkError && checkError.code !== 'PGRST116') {
      throw checkError
    }

    if (existingContract) {
      // Uppdatera befintligt kontrakt - bevara fält som sätts via create-contract API.
      // notice_period_months/billing_frequency är portalens egna villkor och
      // finns inte i Oneflow — de får aldrig nollas av en webhook-uppdatering.
      const {
        price_list_id,
        created_by_email,
        created_by_name,
        created_by_role,
        source_id,
        source_type,
        notice_period_months,
        billing_frequency,
        wizard_total_value,
        ...webhookData
      } = contractData as any

      // Värdet: wizardens avtal räknas som förut, övriga på synlig priskolumn.
      // Ett värde som inte går att räkna ut nollar aldrig det som redan finns.
      if (existingContract.created_by_email) webhookData.total_value = wizard_total_value ?? null
      if (webhookData.total_value == null) delete webhookData.total_value

      // Ansvarig från BeGone (3.137.0) sätts när dokumentet skapas. Saknar Oneflows
      // mall datafältet får det tomma värdet aldrig nolla den som redan står.
      if (webhookData.begone_employee_name == null) delete webhookData.begone_employee_name
      if (webhookData.begone_employee_email == null) delete webhookData.begone_employee_email

      // ROT/RUT-offert (3.127.0): Oneflows produkter ska stämma med raderna
      // portalen skickade. Avvikelse sparas och visas i portalen.
      const forvantat = (existingContract as { rot_rut_expected?: RotRutForvantat | null }).rot_rut_expected
      if (forvantat && Array.isArray(webhookData.selected_products)) {
        // Båda priskolumnerna per rad (3.127.5): fullt pris och att betala efter avdrag
        const synliga = oneflowProductsValue(webhookData.selected_products).rows
          .map(r => ({ name: r.name, total: r.total, pris1: r.total1, pris2: r.total2 }))
        webhookData.rot_rut_mismatch = jamforMedOneflow(forvantat, synliga)
        if (webhookData.rot_rut_mismatch) console.warn('⚠️ ROT/RUT-offerten avviker från Oneflow:', webhookData.rot_rut_mismatch)
      }

      // Kundkopplingen sätts av signeringen och wizarden, aldrig av Oneflow:
      // parsningen ger alltid null och får inte koppla loss avtalet från kunden
      if (webhookData.customer_id == null) delete webhookData.customer_id

      // Skydda livscykel-status från att nedgraderas av content-events
      const LIFECYCLE_STATUSES = ['overdue', 'signed', 'declined', 'ended', 'active', 'trashed']
      if (options?.preserveStatus && LIFECYCLE_STATUSES.includes(existingContract.status)) {
        console.log(`🔒 Bevarar status '${existingContract.status}' — ignorerar inkommande '${webhookData.status}'`)
        delete webhookData.status
      }
      // Efter signering styr portalen statusen: ett signerat eller aktivt avtal
      // behåller sin status oavsett vad Oneflow skickar (även en ny
      // contract:sign på ett aktivt avtal, som annars skrev active → signed)
      if (webhookData.status !== undefined && isSignedContractRow(existingContract)) {
        if (webhookData.status !== existingContract.status) {
          console.log(`🔒 Signerat avtal: behåller '${existingContract.status}', ignorerar inkommande '${webhookData.status}'`)
        }
        delete webhookData.status
      }

      const { error: updateError } = await supabase
        .from('contracts')
        .update({
          ...webhookData,
          ...(existingContract.source_id ? { source_id: existingContract.source_id, source_type: existingContract.source_type } : {}),
          updated_at: new Date().toISOString()
        })
        .eq('oneflow_contract_id', contractData.oneflow_contract_id)

      if (updateError) {
        throw updateError
      }

      console.log('✅ Kontrakt uppdaterat:', existingContract.id)
    } else {
      // Skapa nytt kontrakt
      const { error: insertError } = await supabase
        .from('contracts')
        .insert([(({ wizard_total_value: _w, ...rest }) => rest)(contractData)])

      if (insertError) {
        throw insertError
      }

      console.log('✅ Nytt kontrakt skapat för OneFlow ID:', contractData.oneflow_contract_id)
    }

  } catch (error) {
    console.error('💥 Fel vid sparande av kontrakt:', error)
    throw error
  }
}

/**
 * Ett avtal har upphört: kundrader som pekar på det (customers.oneflow_contract_id,
 * samma urval som tidigare) sätts till terminated och inaktiva, men bara de
 * som inte har något annat levande avtal kvar. Vid läsfel lämnas kunden aktiv.
 */
const deactivateCustomersWithoutLiveContracts = async (oneflowContractId: string): Promise<void> => {
  try {
    const { data: avtal } = await supabase
      .from('contracts')
      .select('id')
      .eq('oneflow_contract_id', oneflowContractId)
      .maybeSingle()
    const avtalId = (avtal as { id?: string } | null)?.id ?? null
    const { data: viaOneflow } = await supabase
      .from('customers')
      .select('id')
      .eq('oneflow_contract_id', oneflowContractId)
    const kundIds = new Set<string>(((viaOneflow ?? []) as Array<{ id: string }>).map(c => c.id))

    for (const kundId of kundIds) {
      let q = supabase
        .from('contracts')
        .select('id, status, terminated_at, effective_end_date, contract_end_date')
        .eq('customer_id', kundId)
        .in('status', [...LIVE_CONTRACT_STATUSES])
      if (avtalId) q = q.neq('id', avtalId)
      const { data: andra, error } = await q
      if (error) {
        console.error('⚠️ Kunde inte kontrollera kundens övriga avtal, kunden lämnas aktiv:', kundId, error.message)
        continue
      }
      const harLevande = ((andra ?? []) as ContractLifecycleFields[]).some(c => isLiveContract(c))
      if (harLevande) {
        console.log(`ℹ️ Kunden ${kundId} har andra levande avtal och lämnas aktiv`)
        continue
      }
      await supabase
        .from('customers')
        .update({
          contract_status: 'terminated',
          is_active: false,
          updated_at: new Date().toISOString()
        })
        .eq('id', kundId)
    }
  } catch (err) {
    console.error('⚠️ Kunde inte uppdatera kundstatus efter avslutat avtal:', err instanceof Error ? err.message : err)
  }
}

/**
 * Oneflow används bara fram till signering. Efter signering styr portalen
 * avtalets status: bara Säga upp, expire-contracts och "ersatt av nytt avtal"
 * avslutar ett avtal (beslut Christian 2026-11-03, regler i
 * src/shared/contractStatusGuard.ts).
 *
 * Returnerar true när raden är ett signerat eller aktivt avtal. Då ändras
 * ingenting: händelsen skrivs i avtalsloggen (contract_events) och, för
 * händelser som annars hade avslutat avtalet, får administratörerna en notis.
 * Returnerar false när raden saknas eller är före signering (eller en
 * offert), och då körs händelsen som förut.
 */
const keepSignedContractStatus = async (
  oneflowContractId: string,
  eventType: string,
  title: string,
  options?: { notify?: boolean }
): Promise<boolean> => {
  const { data, error } = await supabase
    .from('contracts')
    .select('id, type, status, terminated_at, customer_id, company_name, label')
    .eq('oneflow_contract_id', oneflowContractId)
    .maybeSingle()
  if (error) {
    // Kan vi inte läsa raden ändras ingenting: hellre en missad statusändring
    // före signering än ett avslutat avtal
    console.error(`⚠️ Kunde inte läsa avtalet ${oneflowContractId}, statusen lämnas orörd:`, error.message)
    return true
  }
  const row = data as {
    id: string
    type: string | null
    status: string | null
    terminated_at: string | null
    customer_id: string | null
    company_name: string | null
    label: string | null
  } | null
  if (webhookMayChangeStatus(row) || !row) return false

  console.log(`🔒 ${eventType} på signerat avtal ${oneflowContractId} (${row.status}): statusen ändras inte, loggas`)
  const detail = `Oneflow skickade ${eventType}. Avtalet är signerat och styrs i portalen, så statusen (${row.status}) ändrades inte. Ska avtalet avslutas görs det med Säg upp på avtalskartan.`
  try {
    const { error: logErr } = await supabase.from('contract_events').insert({
      contract_id: row.id,
      event_type: 'other',
      title,
      detail,
      metadata: { kind: 'oneflow_event_ignored', oneflow_event: eventType, oneflow_contract_id: oneflowContractId, status: row.status },
      created_by_name: 'Oneflow',
    })
    if (logErr) console.error('⚠️ Kunde inte logga i contract_events:', logErr.message)
  } catch (err) {
    console.error('⚠️ Kunde inte logga i contract_events:', err instanceof Error ? err.message : err)
  }

  if (options?.notify && row.customer_id) {
    try {
      const { data: cust } = await supabase
        .from('customers')
        .select('id, parent_customer_id, company_name')
        .eq('id', row.customer_id)
        .maybeSingle()
      const c = cust as { id: string; parent_customer_id: string | null; company_name: string | null } | null
      const rootId = c?.parent_customer_id ?? row.customer_id
      const companyName = c?.company_name ?? row.company_name ?? 'Avtalskund'
      const { data: admins } = await supabase
        .from('profiles')
        .select('user_id')
        .or('role.eq.admin,is_admin.eq.true')
        .eq('is_active', true)
      const recipients = ((admins ?? []) as Array<{ user_id: string | null }>)
        .map(p => p.user_id)
        .filter((v): v is string => !!v)
      // notis_skapa (typ oneflow_event_ignored): bara om typen är aktiv för
      // personen, och köar e-post för den som valt det på Mitt konto
      for (const id of recipients) {
        const { error: notisErr } = await supabase.rpc('notis_skapa', {
          p_type: 'oneflow_event_ignored',
          p_recipient_id: id,
          p_title: `${title} · ${companyName}`,
          p_preview: detail,
          p_case_id: rootId,
          p_case_type: 'customer',
          p_case_title: companyName,
          p_sender_id: id,
          p_sender_name: 'Systemet',
        })
        if (notisErr) console.error('⚠️ Kunde inte skapa notis:', notisErr.message)
      }
    } catch (err) {
      console.error('⚠️ Kunde inte skapa notis:', err instanceof Error ? err.message : err)
    }
  }
  return true
}

// Kundskapande, avtalsfält, premie, avtalskarta, fakturaplan och notis vid
// signerat AVTAL bor i api/_lib/contractSigning.ts (processSignedContract),
// så att samma behandling kan köras om i efterhand (api/oneflow/reprocess-signed.ts).

// Logga Oneflow-händelse som systemevent i ärendets kommunikationspanel
const logOfferEventToCase = async (
  contractId: string,
  eventMessage: string
): Promise<void> => {
  try {
    // Hämta kontraktet från DB via oneflow_contract_id
    const { data: contract, error: contractError } = await supabase
      .from('contracts')
      .select('id, source_id, source_type, type, begone_employee_email')
      .eq('oneflow_contract_id', contractId)
      .single()

    if (contractError || !contract) {
      console.log('ℹ️ Ingen kontrakt hittad för systemevent-loggning:', contractId)
      return
    }

    // Bara logga om offerten skapades från ett ärende
    if (!contract.source_id) {
      console.log('ℹ️ Offert saknar source_id — inget ärende att logga till')
      return
    }

    // Bestäm case_type — source_type är 'legacy_case' för cases-tabellen
    // Prova cases-tabellen först
    let caseType: string = 'contract'
    const { data: caseRow } = await supabase
      .from('cases')
      .select('id')
      .eq('id', contract.source_id)
      .maybeSingle()

    if (!caseRow) {
      // Prova private_cases
      const { data: privateRow } = await supabase
        .from('private_cases')
        .select('id')
        .eq('id', contract.source_id)
        .maybeSingle()
      if (privateRow) {
        caseType = 'private'
      } else {
        // Prova business_cases
        const { data: businessRow } = await supabase
          .from('business_cases')
          .select('id')
          .eq('id', contract.source_id)
          .maybeSingle()
        if (businessRow) {
          caseType = 'business'
        } else {
          console.log('⚠️ Kunde inte hitta ärende för source_id:', contract.source_id)
          return
        }
      }
    }

    // Slå upp author_id från teknikerns profil
    let authorId: string | null = null
    if (contract.begone_employee_email) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('email', contract.begone_employee_email)
        .single()
      if (profile) authorId = profile.user_id
    }
    // Fallback till admin om teknikerprofil inte hittas
    if (!authorId) {
      const { data: adminProfile } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('role', 'admin')
        .limit(1)
        .single()
      if (adminProfile) authorId = adminProfile.user_id
    }
    if (!authorId) {
      console.error('❌ Ingen author_id hittad för systemkommentar')
      return
    }

    // Skapa systemevent i case_comments
    const { error: commentError } = await supabase
      .from('case_comments')
      .insert({
        case_id: contract.source_id,
        case_type: caseType,
        author_id: authorId,
        content: eventMessage,
        is_system_comment: true,
        system_event_type: 'status_change',
        author_name: 'Oneflow',
        author_role: 'admin',
      })

    if (commentError) {
      console.error('❌ Kunde inte logga systemevent till case_comments:', commentError)
    } else {
      console.log('✅ Oneflow-händelse loggad till kommunikationspanelen:', eventMessage)
    }
  } catch (error) {
    console.error('❌ Fel vid logOfferEventToCase:', error)
    // Inte kritiskt — låt webhook fortsätta
  }
}

// Logga Oneflow-händelse till event_log (system-wide audit för aktivitetsflöde)
const logOfferEventToEventLog = async (
  contractId: string,
  eventType: 'offer_sent' | 'offer_signed' | 'offer_declined' | 'offer_expired' | 'offer_deleted',
  description: string,
  metadata?: Record<string, any>
): Promise<void> => {
  try {
    const { data: contract } = await supabase
      .from('contracts')
      .select('id, type, company_name, contact_person, begone_employee_name, begone_employee_email, source_id')
      .eq('oneflow_contract_id', contractId)
      .single()

    if (!contract) return

    // Slå upp teknikerns user_id (UUID) för performed_by_id
    let performedById: string | null = null
    if (contract.begone_employee_email) {
      const { data: techProfile } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('email', contract.begone_employee_email)
        .single()
      if (techProfile) performedById = techProfile.user_id
    }

    await supabase.from('event_log').insert({
      event_type: eventType,
      description,
      case_id: contract.id,
      case_type: 'contract',
      case_title: contract.company_name || contract.contact_person || 'Okänd',
      metadata: {
        ...metadata,
        oneflow_contract_id: contractId,
        // Händelsetyperna heter offer_* för båda dokumentslagen; etiketten väljs på document_type
        document_type: documentKindOf(contract.type),
        source_id: contract.source_id,
        technician_email: contract.begone_employee_email,
        technician_name: contract.begone_employee_name,
      },
      performed_by_id: performedById,
      performed_by_name: contract.begone_employee_name || 'Oneflow',
      created_at: new Date().toISOString(),
    })
  } catch (err) {
    console.error('logOfferEventToEventLog error:', err)
  }
}

// Uppdatera ärendestatus baserat på source_id-koppling
// Provar cases → private_cases → business_cases (samma mönster som logOfferEventToCase)
const updateCaseStatusViaSourceId = async (
  contractId: string,
  newStatus: string,
  extraFields?: Record<string, any>
): Promise<void> => {
  try {
    const { data: contract } = await supabase
      .from('contracts')
      .select('source_id, source_type')
      .eq('oneflow_contract_id', contractId)
      .single()

    if (!contract?.source_id) return

    const updateData: Record<string, any> = { status: newStatus, ...extraFields }

    // private_cases/business_cases saknar quote_status, quote_sent_at, quote_generated_at
    const { quote_status, quote_sent_at, quote_generated_at, ...caseUpdateData } = updateData

    // Prova cases först (legacy)
    const { data: caseRow } = await supabase
      .from('cases')
      .update(updateData)
      .eq('id', contract.source_id)
      .select('id')
      .maybeSingle()

    if (caseRow) {
      console.log(`✅ Ärendestatus uppdaterad till '${newStatus}' i cases`)
      return
    }

    // Prova private_cases
    const { data: privateRow } = await supabase
      .from('private_cases')
      .update(caseUpdateData)
      .eq('id', contract.source_id)
      .select('id')
      .maybeSingle()

    if (privateRow) {
      console.log(`✅ Ärendestatus uppdaterad till '${newStatus}' i private_cases`)
      return
    }

    // Prova business_cases
    const { data: businessRow } = await supabase
      .from('business_cases')
      .update(caseUpdateData)
      .eq('id', contract.source_id)
      .select('id')
      .maybeSingle()

    if (businessRow) {
      console.log(`✅ Ärendestatus uppdaterad till '${newStatus}' i business_cases`)
      return
    }

    console.log(`⚠️ Kunde inte hitta ärende med source_id: ${contract.source_id}`)
  } catch (error) {
    console.error('❌ Fel vid updateCaseStatusViaSourceId:', error)
  }
}

// Dokumentslaget (offert eller avtal) för ett Oneflow-dokument i vår databas
const documentKindFor = async (contractId: string): Promise<DocumentKind> => {
  const { data } = await supabase.from('contracts').select('type').eq('oneflow_contract_id', contractId).maybeSingle()
  return documentKindOf(data?.type ?? null)
}

// Invalidera offer_statistics cache (tvingar nästa GET att hämta nytt)
const invalidateOfferStatsCache = async () => {
  try {
    const { error } = await supabase
      .from('offer_statistics')
      .update({ last_synced_at: '1970-01-01T00:00:00Z' })
      .eq('period', 'all_time')

    if (error) {
      console.warn('⚠️ Kunde inte invalidera offer_statistics cache:', error.message)
    } else {
      console.log('🔄 offer_statistics cache invaliderad')
    }
  } catch (err) {
    console.warn('⚠️ Fel vid cache-invalidering:', err)
  }
}

// Processera specifika webhook events
const processWebhookEvents = async (payload: OneflowWebhookPayload) => {
  const contractId = payload.contract.id.toString()
  const eventTypes = payload.events.map(e => e.type)
  
  console.log(`🔄 Processar ${payload.events.length} events för kontrakt ${contractId}:`, eventTypes)

  // Bestäm om vi ska hämta kontrakt-detaljer baserat på event-typ
  let contractDetails: OneflowContractDetails | null = null
  const needsFullData = eventTypes.some(type => 
    ['contract:publish', 'contract:content_update', 'contract:sign', 'data_field:update', 
     'product:create', 'product:update', 'product:delete',
     'party:create', 'party:update', 'party:delete'].includes(type)
  )
  
  // För vissa events behöver vi inte template-info (endast create)
  const skipRetryForTemplate = eventTypes.some(type => 
    ['contract:create'].includes(type)
  )
  
  if (needsFullData) {
    console.log('📊 Events kräver full data - hämtar kontrakt-detaljer')
    console.log(`📋 Event types som triggar datahämtning: ${eventTypes.filter(t => needsFullData).join(', ')}`)
    contractDetails = await fetchOneflowContractDetails(contractId, 0, skipRetryForTemplate)
    
    // Kontrollera om vi ska processa detta kontrakt
    if (contractDetails && !shouldProcessContract(contractDetails)) {
      console.log('ℹ️ Kontrakt använder inte godkänd mall - webhook-processering avbruten')
      console.log(`📌 Mall ID: ${contractDetails.template?.id}, Godkända: ${Array.from(getKnownTemplateIds()).join(', ')}`)
      return
    }
  } else {
    console.log('ℹ️ Events kräver inte full data - skippar API-anrop')
    console.log(`📋 Event types som INTE kräver data: ${eventTypes.join(', ')}`)
  }
  
  // Processera varje event
  for (const event of payload.events) {
    console.log(`📋 Processar event: ${event.type}`)
    
    try {
      switch (event.type) {
        // Kontrakt-lifecycle events
        case 'contract:create':
          console.log('📄 Nytt kontrakt skapat')
          console.log('ℹ️ Skippar processering - väntar på contract:content_update för full data')
          // Vi processar INTE contract:create då template info ofta saknas
          break
          
        case 'contract:publish':
          console.log('📧 Kontrakt publicerat (draft → pending)')
          console.log('📝 Processar och sparar kontrakt med status pending')
          
          // Nu när workplace ID är fixat bör all data vara tillgänglig
          if (contractDetails) {
            const contractData = parseContractDetailsToInsertData(contractDetails)
            contractData.status = 'pending' // Kontrakt är skickat men inte signerat
            await saveOrUpdateContract(contractData)
            console.log('✅ Kontrakt sparat med status pending - syns nu i contracts-overview')

            // Invalidera offer-statistik cache vid ny offert
            if (contractData.type === 'offer') {
              await invalidateOfferStatsCache()
            }

            // NYTT: Identifiera och koppla kund för offerten
            if (contractData.type === 'offer' && contractData.company_name) {
              // Kunden som valdes i guiden (create-contract) gäller och gissas aldrig om
              const { data: redanKopplad } = await supabase
                .from('contracts')
                .select('customer_id')
                .eq('oneflow_contract_id', contractId)
                .maybeSingle()
              const forvald: string | null = (redanKopplad as { customer_id?: string | null } | null)?.customer_id ?? null
              let customerId: string | null = forvald
              
              console.log('🔍 Söker efter befintlig kund för:', {
                company: contractData.company_name,
                email: contractData.contact_email,
                org: contractData.organization_number
              })
              
              // Sök efter befintlig kund
              // Org.nr/email/namn är inte unika (multisite-enheter kan dela
              // juridiskt bolag och kontaktperson) — .single() felar tyst vid
              // >1 träff. Välj deterministiskt: huvudkontor först, sedan äldst.
              // 1. Baserat på organisationsnummer
              if (!customerId && contractData.organization_number) {
                const { data: orgMatches } = await supabase
                  .from('customers')
                  .select('id, site_type')
                  .eq('organization_number', contractData.organization_number)
                  .order('created_at', { ascending: true })
                  .limit(10)

                const preferred = (orgMatches ?? []).find(c => c.site_type === 'huvudkontor') ?? orgMatches?.[0]
                if (preferred) {
                  customerId = preferred.id
                  console.log('✅ Kund hittad via org.nr:', customerId)
                }
              }

              // 2. Om inte hittat, sök på email
              if (!customerId && contractData.contact_email) {
                const { data: customerByEmail } = await supabase
                  .from('customers')
                  .select('id')
                  .eq('contact_email', contractData.contact_email)
                  .order('created_at', { ascending: true })
                  .limit(1)
                  .maybeSingle()

                if (customerByEmail) {
                  customerId = customerByEmail.id
                  console.log('✅ Kund hittad via email:', customerId)
                }
              }

              // 3. Om inte hittat, sök på företagsnamn
              if (!customerId && contractData.company_name) {
                const { data: customerByName } = await supabase
                  .from('customers')
                  .select('id')
                  .eq('company_name', contractData.company_name)
                  .order('created_at', { ascending: true })
                  .limit(1)
                  .maybeSingle()

                if (customerByName) {
                  customerId = customerByName.id
                  console.log('✅ Kund hittad via företagsnamn:', customerId)
                }
              }
              
              // Uppdatera kontraktet med customer_id
              if (customerId && customerId !== forvald) {
                const { error: customerLinkError } = await supabase
                  .from('contracts')
                  .update({ 
                    customer_id: customerId,
                    updated_at: new Date().toISOString()
                  })
                  .eq('oneflow_contract_id', contractId)
                
                if (customerLinkError) {
                  console.error('⚠️ Kunde inte koppla kund:', customerLinkError)
                } else {
                  console.log('✅ Offert kopplat till kund:', customerId)
                }
              } else {
                console.log('⚠️ Ingen befintlig kund hittades för:', contractData.company_name)
                // För offerter: Vi skapar INTE ny kund här
                // Kund skapas endast när avtal signeras
              }
            }
            
            // Koppla offert till ärende via source_id (satt vid skapande i create-contract API)
            const { data: contractForLink } = await supabase
              .from('contracts')
              .select('source_id')
              .eq('oneflow_contract_id', contractId)
              .single()

            // Avtal får egen status ("Avtal skickat"), offerter "Offert skickad"
            const kind = documentKindOf(contractData.type)
            const sentStatus = caseStatusForDocument(kind, 'sent')
            if (contractForLink?.source_id) {
              console.log(`🔗 Kopplar offert/kontrakt till ärende via source_id: ${contractForLink.source_id}`)
              // Uppdatera status till "Offert skickad"/"Avtal skickat" på rätt tabell (cases/private_cases/business_cases)
              await updateCaseStatusViaSourceId(contractId, sentStatus, {
                oneflow_contract_id: contractId,
                quote_status: contractData.type === 'offer' ? 'sent' : 'pending',
                quote_sent_at: new Date().toISOString(),
                quote_generated_at: contractDetails.created_time || new Date().toISOString(),
              })
            } else {
              // Fallback: Försök hitta case_id i Oneflow data fields (legacy)
              const caseIdField = contractDetails.data_fields?.find(field =>
                field.custom_id === 'case_id' ||
                field._private_ownerside?.custom_id === 'case_id'
              )
              if (caseIdField?.value) {
                console.log(`🔗 Kopplar offert till ärende via Oneflow data field: ${caseIdField.value}`)
                // Använd updateCaseStatusViaSourceId kan inte användas här (ingen contractId-koppling)
                // Uppdatera alla tre tabeller manuellt
                const fallbackUpdate = {
                  status: sentStatus,
                  oneflow_contract_id: contractId,
                  quote_status: contractData.type === 'offer' ? 'sent' : 'pending',
                  quote_sent_at: new Date().toISOString(),
                }
                const { data: caseRow } = await supabase
                  .from('cases')
                  .update(fallbackUpdate)
                  .eq('id', caseIdField.value)
                  .select('id')
                  .maybeSingle()
                if (!caseRow) {
                  const { data: privateRow } = await supabase
                    .from('private_cases')
                    .update(fallbackUpdate)
                    .eq('id', caseIdField.value)
                    .select('id')
                    .maybeSingle()
                  if (!privateRow) {
                    await supabase
                      .from('business_cases')
                      .update(fallbackUpdate)
                      .eq('id', caseIdField.value)
                  }
                }
              }
            }

            // Logga systemevent till ärendets kommunikationspanel
            const recipientName = contractDetails.parties?.[1]?.participants?.[0]?.name
              || contractData.contact_person || contractData.company_name || 'mottagare'
            await logOfferEventToCase(contractId, `📄 ${documentEventText(kind, 'sent', recipientName)}`)
            await logOfferEventToEventLog(contractId, 'offer_sent', documentEventText(kind, 'sent', recipientName))
          } else {
            console.log('⚠️ Kontraktdetaljer saknas för publish event')
          }
          break

        case 'contract:sign':
          console.log('✍️ Kontrakt signerat - uppdaterar status och skapar kund')
          if (contractDetails) {
            const contractData = parseContractDetailsToInsertData(contractDetails)
            contractData.status = 'signed'
            await saveOrUpdateContract(contractData)

            // Uppdatera offerstatus i cases om koppling finns
            const { error: caseUpdateError } = await supabase
              .from('cases')
              .update({
                quote_status: 'signed',
                quote_signed_at: new Date().toISOString()
              })
              .eq('oneflow_contract_id', contractId)

            if (!caseUpdateError) {
              console.log('✅ Offerstatus uppdaterad till signerad i ärende')
            }

            // Uppdatera contracts-tabellen också (för offerter som blir signerade)
            const { error: contractUpdateError } = await supabase
              .from('contracts')
              .update({
                status: 'signed',
                updated_at: new Date().toISOString()
              })
              .eq('oneflow_contract_id', contractId)
              .eq('type', 'offer') // Endast för offerter

            if (!contractUpdateError) {
              console.log('✅ Offertstatus uppdaterad till signerad i contracts')
            }

            // Invalidera offer-statistik cache vid signering
            await invalidateOfferStatsCache()

            const signedKind = documentKindOf(contractData.type)
            if (signedKind === 'contract') {
              // Signerat AVTAL: avtalsfält och premie, kund, avtalskarta,
              // fakturaplan, källärendet och notis (api/_lib/contractSigning.ts).
              // Status 'signed' OCH 'active' räknas: triggern
              // contract_signed_becomes_active byter direkt till active när
              // startdagen redan passerat. Aldrig kritiskt för webhooken.
              try {
                const counterParty = contractDetails.parties?.find(
                  (p) => (p.type as string) !== 'owner' && !p.name?.toLowerCase().includes('begone')
                )
                const report = await processSignedContract(supabase, { oneflowContractId: contractId }, {
                  oneflowPartyType: counterParty?.type ?? null,
                })
                console.log('✅ Signeringsbehandling klar:', {
                  skipped: report.skipped ?? null,
                  ourChain: report.ourChain,
                  customerId: report.customerId,
                  customerCreated: report.customerCreated,
                  invoicesCreated: report.invoicesCreated,
                  actions: report.actions.length,
                  notes: report.notes.length,
                })
              } catch (signErr) {
                const felText = signErr instanceof Error ? signErr.message : String(signErr)
                console.error('💥 Fel i signeringsbehandlingen:', felText)
                // Loggas på avtalet: cronjobbet signering-omkorning försöker igen inom en timme
                try {
                  const { data: rad } = await supabase.from('contracts').select('id').eq('oneflow_contract_id', contractId).maybeSingle()
                  if (rad?.id) await loggaSignering(supabase, String(rad.id), 'fel', felText)
                } catch (loggErr) {
                  console.error('💥 Signeringsfelet kunde inte loggas:', loggErr)
                }
              }
            } else {
              // Offert: ärendets huvudstatus blir bokningsbar. Spara även
              // oneflow_contract_id direkt på ärendet (Fas 13b) så
              // EditCaseModal/EditBusinessCaseModal kan visa "Visa offert"-knapp
              // utan runtime-lookup.
              await updateCaseStatusViaSourceId(contractId, caseStatusForDocument('offer', 'signed'), {
                start_date: null,
                due_date: null,
                oneflow_contract_id: contractId,
              })
            }

            // Logga systemevent till kommunikationspanelen
            const signerName = contractDetails.parties?.[1]?.participants?.find(p => p.signatory)?.name
              || contractData.contact_person || contractData.company_name || 'mottagare'
            await logOfferEventToCase(contractId, `✅ ${documentEventText(signedKind, 'signed', signerName)}`)
            await logOfferEventToEventLog(contractId, 'offer_signed', documentEventText(signedKind, 'signed', signerName))
            await notifyDocumentOwners(contractId, signerName)
          }
          break

        case 'contract:decline':
          console.log('❌ Kontrakt avvisat - uppdaterar status')
          if (await keepSignedContractStatus(contractId, event.type, 'Avvisat i Oneflow, avtalet gäller', { notify: true })) break
          await supabase
            .from('contracts')
            .update({
              status: 'declined',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)

          // Uppdatera offerstatus i cases om koppling finns
          await supabase
            .from('cases')
            .update({
              quote_status: 'rejected',
              quote_rejected_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)

          // Invalidera offer-statistik cache vid avvisning
          await invalidateOfferStatsCache()

          // Logga systemevent
          {
            const kind = await documentKindFor(contractId)
            await logOfferEventToCase(contractId, `❌ ${documentEventText(kind, 'declined')}`)
            await logOfferEventToEventLog(contractId, 'offer_declined', documentEventText(kind, 'declined'))
          }
          break

        case 'contract:lifecycle_state:start':
          console.log('🚀 Kontrakt aktiverat - uppdaterar kontrakt och kund status')
          // Signerat avtal blir aktivt på startdagen av portalen
          // (contract_signed_becomes_active, activate_started_contracts)
          if (await keepSignedContractStatus(contractId, event.type, 'Oneflow: livscykeln startad')) break
          await supabase
            .from('contracts')
            .update({ 
              status: 'active',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)
          
          // Uppdatera även kund status till active
          await supabase
            .from('customers')
            .update({
              contract_status: 'active',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)
          break

        case 'contract:lifecycle_state:end':
        case 'contract:lifecycle_state:terminate':
        case 'contract:lifecycle_state:cancel':
          console.log('🔚 Kontrakt avslutat/uppsagt - uppdaterar kontrakt och kund status')
          // Ett signerat avtal avslutas bara i portalen (Säg upp). Oneflows
          // livscykel loggas och notifieras men ändrar ingenting.
          if (await keepSignedContractStatus(contractId, event.type, 'Avslutat i Oneflow, avtalet gäller', { notify: true })) break
          await supabase
            .from('contracts')
            .update({ 
              status: 'ended',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)
          
          // Kunden sätts till terminated och inaktiv bara när den inte har något
          // annat levande avtal kvar (samma regel som ContractScopeService.
          // hasRemainingActiveContract). Tidigare inaktiverades kunden direkt via
          // customers.oneflow_contract_id, även med andra avtal som gällde.
          await deactivateCustomersWithoutLiveContracts(contractId)
          break

        case 'contract:signing_period_expire':
          console.log('⏰ Signeringsperiod gått ut - uppdaterar status')
          if (await keepSignedContractStatus(contractId, event.type, 'Oneflow: signeringstiden gick ut')) break
          await supabase
            .from('contracts')
            .update({
              status: 'overdue',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)

          // Uppdatera även kund status till expired
          await supabase
            .from('customers')
            .update({
              contract_status: 'expired',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)

          // Invalidera offer-statistik cache vid utgånget
          await invalidateOfferStatsCache()

          // Logga systemevent
          {
            const kind = await documentKindFor(contractId)
            await logOfferEventToCase(contractId, `⏰ ${documentEventText(kind, 'expired')}`)
            await logOfferEventToEventLog(contractId, 'offer_expired', documentEventText(kind, 'expired'))
          }
          break

        case 'contract:signing_period_revive':
          console.log('🔄 Signeringsperiod återaktiverad')
          if (await keepSignedContractStatus(contractId, event.type, 'Oneflow: signeringstiden förlängd')) break
          await supabase
            .from('contracts')
            .update({ 
              status: 'pending',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)
          break

        case 'contract:content_update':
          console.log('📝 Kontrakt-innehåll uppdaterat - NU processar vi full data!')
          // Detta är den primära event för att skapa/uppdatera kontrakt
          // Här har OneFlow garanterat all data tillgänglig
          if (!contractDetails) {
            console.log('🔄 Hämtar kontrakt-detaljer för content_update event...')
            // Hämta detaljer igen specifikt för detta event med full retry
            contractDetails = await fetchOneflowContractDetails(contractId, 0, false)
          }
          
          if (contractDetails) {
            console.log('✅ Processar kontrakt med fullständig data')
            const contractData = parseContractDetailsToInsertData(contractDetails)
            await saveOrUpdateContract(contractData, { preserveStatus: true })
          } else {
            console.error('❌ Kunde inte hämta kontrakt-detaljer för content_update')
          }
          break

        case 'contract:delete':
          console.log('🗑️ Kontrakt borttaget/papperskorgen')
          // Ett signerat avtal lever vidare i portalen även om dokumentet
          // raderas i Oneflow: loggas och notifieras, statusen rörs inte
          if (await keepSignedContractStatus(contractId, event.type, 'Raderat i Oneflow, avtalet gäller', { notify: true })) break
          await supabase
            .from('contracts')
            .update({
              status: 'trashed',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)
          break

        case 'contract:lifecycle_state:new_period':
          console.log('🔄 Ny avtalsperiod')
          // Inga specifika åtgärder behövs
          break

        // Participant events
        case 'participant:create':
          console.log('👤 Deltagare tillagd')
          break

        case 'participant:sign':
          console.log('✍️ Deltagare signerat')
          // Status uppdateras redan av contract:sign
          break

        case 'participant:decline':
          console.log('❌ Deltagare avvisat')
          break

        case 'participant:first_visit': {
          console.log('👁️ Första besök av deltagare — markerar kunden som "har öppnat"')
          const nowISO = new Date().toISOString()
          // customer_first_viewed_at sätts bara första gången; last_accessed alltid
          const { data: viewRow } = await supabase
            .from('contracts')
            .select('customer_first_viewed_at')
            .eq('oneflow_contract_id', contractId)
            .single()
          await supabase
            .from('contracts')
            .update({
              customer_first_viewed_at: viewRow?.customer_first_viewed_at || nowISO,
              customer_last_accessed_at: nowISO,
            })
            .eq('oneflow_contract_id', contractId)
          break
        }

        // Data field & content events  
        case 'data_field:update':
          console.log('📊 Datafält uppdaterat - synkar data')
          if (contractDetails) {
            const contractData = parseContractDetailsToInsertData(contractDetails)
            await saveOrUpdateContract(contractData, { preserveStatus: true })
          }
          break

        // Product events
        case 'product:create':
        case 'product:update':
        case 'product:delete':
          console.log(`🛍️ Produkt ${event.type.split(':')[1]} - uppdaterar produktdata`)
          if (contractDetails) {
            const contractData = parseContractDetailsToInsertData(contractDetails)
            await saveOrUpdateContract(contractData, { preserveStatus: true })
          }
          break

        // Comment events
        case 'comment:create':
          console.log('💬 Kommentar tillagd — synkar dokumentchatten')
          await syncOneflowComments(contractId)
          break

        // Party events
        case 'party:create':
        case 'party:update':
        case 'party:delete':
          console.log(`🏢 Part ${event.type.split(':')[1]} - uppdaterar partdata`)
          if (contractDetails) {
            const contractData = parseContractDetailsToInsertData(contractDetails)
            await saveOrUpdateContract(contractData, { preserveStatus: true })
          }
          break

        // Participant delivery/delegation events
        case 'participant:delivery_failure':
          console.log('📧 Leveransfel för deltagare — flaggar studsad e-post')
          await supabase
            .from('contracts')
            .update({ email_delivery_failed_at: new Date().toISOString() })
            .eq('oneflow_contract_id', contractId)
          break

        case 'participant:delegate':
          console.log('👥 Deltagare delegerad')
          break

        case 'participant:update':
          console.log('👤 Deltagare uppdaterad')
          break

        case 'participant:delete':
          console.log('🗑️ Deltagare borttagen')
          break

        case 'participant:publish':
          console.log('📢 Deltagare publicerad')
          break

        case 'participant:signature_reset':
        case 'contract:signature_reset':
          console.log('🔄 Signatur återställd')
          if (await keepSignedContractStatus(contractId, event.type, 'Oneflow: signaturen återställd', { notify: true })) break
          await supabase
            .from('contracts')
            .update({ 
              status: 'pending',
              updated_at: new Date().toISOString()
            })
            .eq('oneflow_contract_id', contractId)
          break

        // Fallback för okända events
        default:
          console.log(`🔔 Okänd eller ej implementerad event-typ: ${event.type}`)
          // Spara ändå kontraktdata om vi har den
          if (contractDetails && event.type.startsWith('contract:')) {
            const contractData = parseContractDetailsToInsertData(contractDetails)
            await saveOrUpdateContract(contractData, { preserveStatus: true })
          }
      }

    } catch (eventError) {
      console.error(`❌ Fel vid processering av event ${event.type}:`, eventError)
      // Fortsätt med nästa event även om ett event misslyckas
    }
  }

  console.log('✅ Alla events processade')
}

// Huvudfunktion
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  setCorsHeaders(res)

  // Hantera OPTIONS request för CORS
  if (req.method === 'OPTIONS') {
    return res.status(204).end()
  }

  // Ladda mall-snapshotet (dynamiska mallar; fallback till senast kända vid DB-fel)
  await refreshTemplates()

  // Acceptera endast POST
  if (req.method !== 'POST') {
    console.error('❌ Icke-POST request mottaget:', req.method)
    return res.status(405).json({ 
      success: false,
      error: 'Endast POST-anrop tillåtna' 
    })
  }

  let payload: OneflowWebhookPayload
  let contractId: string = 'unknown'

  try {
    console.log('📨 Oneflow webhook mottaget')

    // 1. Läs raw body
    const rawBody = await getRawBody(req)
    if (!rawBody) {
      throw new Error('Tom request body')
    }

    // 2. Parsa JSON payload
    try {
      payload = JSON.parse(rawBody)
      contractId = payload.contract.id.toString()
      console.log(`📦 Payload parsad för kontrakt ${contractId}, callback_id: ${payload.callback_id}`)
    } catch (parseError) {
      throw new Error('Ogiltig JSON i request body')
    }

    // 3. Verifiera signatur
    if (!verifySignature(payload)) {
      await logWebhookToDatabase({
        event_type: 'signature_verification_failed',
        oneflow_contract_id: contractId,
        status: 'error',
        details: { payload, error: 'Invalid signature' },
        error_message: 'Signaturverifiering misslyckades'
      })
      
      return res.status(401).json({ 
        success: false,
        error: 'Ogiltig signatur' 
      })
    }

    // 4. Logga inkommande webhook (men stoppa inte vid fel)
    try {
      await logWebhookToDatabase({
        event_type: payload.events.map(e => e.type).join(', '),
        oneflow_contract_id: contractId,
        status: 'verified',
        details: payload
      })
    } catch (logError) {
      console.warn('⚠️ Kunde inte logga webhook till databas, men fortsätter processering')
    }

    // 5. Processera events - DETTA ÄR DET VIKTIGA!
    await processWebhookEvents(payload)

    // 6. Logga framgångsrik processering (men stoppa inte vid fel)
    try {
      await logWebhookToDatabase({
        event_type: 'webhook_processed',
        oneflow_contract_id: contractId,
        status: 'processed',
        details: {
          events_processed: payload.events.length,
          callback_id: payload.callback_id
        }
      })
    } catch (logError) {
      console.warn('⚠️ Kunde inte logga framgång till databas, men processering lyckades')
    }

    console.log('✅ Webhook processad framgångsrikt')
    
    return res.status(200).json({
      success: true,
      message: 'Webhook processad framgångsrikt',
      contract_id: contractId,
      events_processed: payload.events.length
    })

  } catch (error: any) {
    console.error('❌ Webhook processing fel:', error)

    // Logga fel till databas
    try {
      await logWebhookToDatabase({
        event_type: 'webhook_error',
        oneflow_contract_id: contractId,
        status: 'error',
        details: { error: error.message, stack: error.stack },
        error_message: error.message
      })
    } catch (logError) {
      console.error('❌ Kunde inte logga fel till databas:', logError)
    }

    // Returnera fel-response
    if (error.message === 'Tom request body') {
      return res.status(400).json({ 
        success: false,
        error: 'Tom request body' 
      })
    }
    
    if (error.message === 'Ogiltig JSON i request body') {
      return res.status(400).json({ 
        success: false,
        error: 'Ogiltig JSON i request body' 
      })
    }
    
    return res.status(500).json({ 
      success: false,
      error: 'Internt serverfel vid webhook-processering',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    })
  }
}