// api/oneflow/create-contract.ts - KOMPLETT UPPDATERAD VERSION MED DYNAMISK ANVÄNDARE
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { requireAuth } from '../_lib/auth'
import { personMedEpost, skapaPersonalLasare } from '../_lib/begoneAnsvarig'
import { formatPersonnamn } from '../../src/shared/kontaktFormat'
import {
  arUuid, jamforIdNummer, kundensIdNummer, valideraKundOchOmfattning, type KopplingsKund,
} from '../../src/shared/avtalsKundKoppling'
import { identityNumberVariants } from '../../src/shared/contractSigning'
import { delaArbetsrader, mallensAvdrag, rotRutFel, type MallAvdrag } from '../../src/shared/rotRutDokument'
import { getTemplateById } from '../../src/constants/oneflowTemplates'
import {
  avserText, fastighetKravs, fastighetText, oneflowProduktgrupp, oneflowRader, prisText, rotRutBrister, serverTjanstRader,
  sammanstallRotRut, timmarForArbete, type Avdrag, type KontrollArtikel, type OffertTjanstRad, type RotRutSammanstallning,
} from '../../src/shared/rotRutOffert'
// Node.js 18+ har inbyggd fetch

interface ContractRequestBody {
  templateId: string
  contractData: Record<string, string>
  recipient: {
    name: string
    email: string
    company_name?: string
    organization_number?: string
  }
  sendForSigning: boolean
  partyType: 'company' | 'individual'
  documentType: 'offer' | 'contract'
  // Fastighetsbeteckning från ROT/RUT-raden — förifylls i offertmallarna
  fastighetsbeteckning?: string | null
  // NYTT: Dynamisk användare från frontend
  senderEmail?: string
  senderName?: string
  // NYTT: Case ID för koppling
  caseId?: string
  // Leads etapp 5: offert eller avtal från en lead (source_type 'lead', source_id = leads.id)
  leadId?: string | null
  // Prislista-ID för fakturering
  priceListId?: string | null
  // Produkter
  selectedProducts?: Array<{
    product: {
      id: string
      name: string
      description: string
      pricing: {
        company?: { basePrice: number; vatRate?: number; discountPercent?: number }
        individual?: { basePrice: number; taxDeduction?: string; discountPercent?: number }
      }
      quantityType: string
      oneflowCompatible: boolean
    }
    quantity: number
    customPrice?: number
    selectedVariant?: {
      id: string
      name: string
      pricing: {
        company?: { basePrice: number; vatRate?: number; discountPercent?: number }
        individual?: { basePrice: number; taxDeduction?: string; discountPercent?: number }
      }
    }
    notes?: string
  }>
  // Kundgrupp-ID (vid avtal)
  customerGroupId?: string | null
  // Befintlig kund vald i guiden (3.100.0). Kontrolleras här och sparas som
  // contracts.customer_id. Urvalet gäller bara avtal på ett huvudkontor med
  // enheter: siteIds sparas i contracts.site_ids och blir contract_sites vid
  // signering (api/_lib/contractSigning.ts setUpContractMap), coversAllSites
  // sparas som contracts.covers_all_sites.
  customerId?: string | null
  siteIds?: string[] | null
  coversAllSites?: boolean | null
  // Portalens avtalsvillkor — sparas på contracts, skickas ALDRIG till Oneflow
  noticePeriodMonths?: number | null
  billingFrequency?: string | null
  // Draft-items från wizarden (tjänster + interna artiklar) för persistens i case_billing_items
  draftItems?: Array<{
    draft_id?: string | null
    item_type: 'article' | 'service'
    article_id?: string | null
    article_code?: string | null
    article_name?: string | null
    service_id?: string | null
    service_code?: string | null
    service_name?: string | null
    quantity: number
    /** Tjänsteradens enhet ur kundens prislista: 'timme' eller null (= styck) */
    unit?: 'st' | 'timme' | null
    unit_price: number
    discount_percent?: number
    discounted_price?: number
    total_price: number
    vat_rate?: number
    price_source?: string
    /** Kundpris per enhet från prislistan (bara artikelrader) */
    customer_unit_price?: number | null
    notes?: string | null
    rot_rut_type?: 'ROT' | 'RUT' | null
    fastighetsbeteckning?: string | null
    mapped_service_id?: string | null
    /** ROT/RUT-arbetsrad: tjänsteradens draft_id. Pekas om till tjänsteradens nya id vid persistens */
    labor_for_item_id?: string | null
    /** Motivering till rabatten (krävs när discount_percent > 0) */
    discount_motivation?: string | null
    /** Ärendets rad rabatten kommer från: godkännandet ärvs om den är godkänd med samma procent */
    discount_source_item_id?: string | null
    /** ROT/RUT-offert (3.127.0): servern räknar om timmarna själv, värdet ignoreras */
    house_work_hours?: number | null
    /**
     * ROT/RUT-offert (3.131.0): true = rubriken Avser (ärendets tjänst, 0 kr),
     * false = egen prissatt rad utan avdrag (t.ex. Tippavgift). Utelämnad = Avser.
     * Gäller bara rader utan roll; Avser med pris stoppas av rotRutBrister.
     */
    rot_avser?: boolean | null
  }>
  /** ROT/RUT-mall (3.127.0): fastigheten eller bostadsrätten */
  rotRut?: {
    brf?: boolean
    fastighetsbeteckning?: string | null
    brfOrgNr?: string | null
    lagenhetsnummer?: string | null
  } | null
  /**
   * ROT/RUT-mall: de interna kostnaderna och vilken rad de är mappade mot
   * (draft_id). Bara för kontrollen här, sparas inte härifrån.
   */
  rotRutArtiklar?: Array<{
    id: string
    article_id?: string | null
    article_name?: string | null
    mapped_to?: string | null
    rot_rut_type?: 'ROT' | 'RUT' | null
    quantity: number
  }> | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const procentText = (n: number) => n.toLocaleString('sv-SE', { maximumFractionDigits: 2 })

// FÄLTMAPPNING FÖR OLIKA DOKUMENTTYPER
const FIELD_MAPPING = {
  // Avtal → Offert mappning
  contract_to_offer: {
    'anstalld': 'vr-kontaktperson',
    'e-post-anstlld': 'vr-kontakt-mail',
    'Kontaktperson': 'kontaktperson',
    'e-post-kontaktperson': 'kontaktperson-e-post',
    'telefonnummer-kontaktperson': 'tel-nr',
    'utforande-adress': 'utfrande-adress',
    'org-nr': 'per--org-nr',
    'foretag': 'kund',
    'begynnelsedag': 'utfrande-datum',
    'dokument-skapat': 'offert-skapad',
    'stycke-1': 'arbetsbeskrivning',
    'stycke-2': '' // Inte använd i offerter
  }
}

// BYGG DATAFÄLT BASERAT PÅ DOKUMENTTYP
function buildDataFieldsForDocument(
  contractData: Record<string, string>,
  documentType: 'offer' | 'contract',
  caseId?: string,
  fastighetsbeteckning?: string | null
): Array<{ custom_id: string; value: string }> {
  const fields: Array<{ custom_id: string; value: string }> = []
  
  if (documentType === 'contract') {
    // För avtal, använd befintlig struktur
    fields.push(...Object.entries(contractData).map(([custom_id, value]) => ({ custom_id, value })))
  } else {
    // För offerter, mappa fält till offertspecifika namn
    const mapping = FIELD_MAPPING.contract_to_offer
    
    Object.entries(contractData).forEach(([contractField, value]) => {
      const offerField = mapping[contractField as keyof typeof mapping]
      
      if (offerField && offerField !== '' && value) {
        fields.push({ custom_id: offerField, value })
      }
    })
    
    // Lägg till offertspecifika fält med standardvärden
    const currentDate = new Date().toISOString().split('T')[0]
    fields.push(
      { custom_id: 'offert-skapad', value: currentDate },
      // E-post för faktura från wizarden; tomt fält faller tillbaka på kontaktpersonens e-post
      { custom_id: 'epost-faktura', value: contractData['faktura-adress-pdf'] || contractData['e-post-kontaktperson'] || '' }
      // Faktura-referens och märkning lämnas tomma så kunden kan fylla i
    )

    // Kund-fältet: mappningen foretag→kund ger tomt värde för privatpersoner
    // (foretag är tomt då). Fallback: använd kontaktpersonens namn så att det
    // obligatoriska fältet alltid är ifyllt — företagsnamn för företag, personnamn för privat.
    if (!fields.some(f => f.custom_id === 'kund') && contractData['Kontaktperson']) {
      fields.push({ custom_id: 'kund', value: contractData['Kontaktperson'] })
    }

    // Fastighetsbeteckning (ROT) — förifylls så kunden slipper. RUT skickar inget.
    // Fältet finns bara i offertmallarna, därför skickas det aldrig för avtal.
    if (fastighetsbeteckning) {
      fields.push({ custom_id: 'fastighetsbeteckning', value: fastighetsbeteckning })
    }
  }
  
  // case_id fungerar inte i Oneflow-mallen för offerter
  // Vi sparar istället case_id i databasen efter att kontraktet skapats
  // if (caseId) {
  //   fields.push({ custom_id: 'case_id', value: caseId })
  // }
  
  return fields
}


// KONVERTERA PRODUKTER TILL ONEFLOW-FORMAT
//
// Rabatt (3.97.0): base_amount är listpriset per enhet och rabatten skickas som
// discount_percent (sträng, högst tre decimaler). Oneflow räknar själv
// amount = base_amount × (1 − discount_percent / 100) och visar listpris och
// rabatt i produkttabellen. discount_percent och discount_amount är ömsesidigt
// uteslutande i API:t, så discount_amount skickas inte när procenten används.
// Källa: https://developer.oneflow.com/docs/product (Price: base_amount,
// discount_percent, discount_amount, amount) och verifierat med GET
// /v1/contracts/{id} där product_groups[].products[].price_1 har just de fälten.
// Provat med en riktig offert 2026-10-26 (mall 8598798): PDF:en visar listpriset
// överstruket, "Rabatt: 10 %" och priset efter rabatt, så beskrivningen rörs inte.
type OneflowPrice = {
  base_amount: { amount: string }
  discount_amount?: { amount: string }
  discount_percent?: string
}

function convertProductsToOneflow(
  selectedProducts: ContractRequestBody['selectedProducts'],
  partyType: 'company' | 'individual',
  /** Mallen visar priset inkl. moms (prisInklMoms): price_2 inkl., price_1 exkl. */
  prisInklMoms = false
): Array<{
  name: string
  description: string
  price_1: OneflowPrice | null
  price_2: OneflowPrice | null
  quantity: {
    type: string
    amount: number
  }
  counterparty_lock: boolean
}> {
  if (!selectedProducts || selectedProducts.length === 0) {
    return []
  }

  return selectedProducts
    .filter(sp => sp.product.oneflowCompatible)
    .map(selectedProduct => {
      const { product, quantity, customPrice, selectedVariant, hidePrice } = selectedProduct as any

      // Konvertera kvantitetstyp
      let oneflowQuantityType = 'quantity'
      if (product.quantityType === 'single_choice') {
        oneflowQuantityType = 'single_choice'
      } else if (product.quantityType === 'multiple_choice') {
        oneflowQuantityType = 'multiple_choice'
      }

      // Dölj pris för artiklar vid anpassat totalpris
      if (hidePrice) {
        return {
          name: product.name,
          description: product.description,
          price_1: null,
          price_2: null,
          quantity: { type: oneflowQuantityType, amount: quantity },
          counterparty_lock: false
        }
      }

      // Bestäm vilken prissättning som ska användas
      // 1. Anpassat pris (högsta prioritet)
      // 2. Vald variant 
      // 3. Fallback till baspris
      let pricing
      if (selectedVariant) {
        pricing = selectedVariant.pricing[partyType]
      } else {
        pricing = product.pricing[partyType]
      }
      
      // Listpris per enhet (exkl. moms). Avrundat till hela kronor som tidigare:
      // mallarna har price_precision 0.
      const listPrice = Math.round(customPrice || pricing?.basePrice || 0)
      const rawPercent = !customPrice ? Number(pricing?.discountPercent ?? 0) : 0
      const discountPercent = Number.isFinite(rawPercent) && rawPercent > 0
        ? Math.min(100, Math.round(rawPercent * 1000) / 1000)
        : 0

      const prisFor = (lista: number): OneflowPrice => discountPercent > 0
        ? { base_amount: { amount: lista.toString() }, discount_percent: discountPercent.toString() }
        : { base_amount: { amount: lista.toString() }, discount_amount: { amount: '0' } }
      const price = prisFor(listPrice)

      // Mallen Inkl moms (Privatperson) skriver "Pris (inkl moms)" under den
      // synliga kolumnen (price_2). Den får listpriset inkl. moms, rabatten
      // räknas på det. price_1 är dold och förblir exkl. moms: portalens värde
      // (wizardProductsValue) läser den. Offert 16929526 gick ut med 8 000 i
      // stället för 10 000; Sofia rättade 16929058 för hand på samma sätt.
      // vatRate är en andel (0.25); ett procenttal (25) räknas om
      const satsIn = Number(pricing?.vatRate ?? product.pricing?.company?.vatRate ?? 0.25)
      const momssats = !Number.isFinite(satsIn) || satsIn < 0 ? 0.25 : satsIn > 1 ? satsIn / 100 : satsIn
      const price2 = prisInklMoms
        ? prisFor(Math.round(listPrice * (1 + momssats)))
        : { ...price }

      return {
        name: product.name,
        description: product.description,
        price_1: price,
        price_2: price2,
        quantity: {
          type: oneflowQuantityType,
          amount: quantity
        },
        counterparty_lock: false
      }
    })
}

// VALIDERA ANVÄNDARRÄTTIGHETER
async function validateUserPermissions(senderEmail: string) {
  const supabase = createClient(
    process.env.VITE_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )

  try {
    // Kontrollera om användaren finns och har rätt behörigheter
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('*, technicians(*)')
      .eq('email', senderEmail)
      .single()

    if (error || !profile) {
      throw new Error(`Användaren ${senderEmail} har inte behörighet att skapa kontrakt`)
    }

    // Kontrollera att användaren är admin, tekniker eller har OneFlow-behörighet
    const canCreateContracts = profile.is_admin || 
                             profile.technician_id || 
                             profile.role === 'technician'

    if (!canCreateContracts) {
      throw new Error(`Användaren ${senderEmail} har inte behörighet att skapa Oneflow-kontrakt`)
    }

    return {
      profile,
      displayName: profile.display_name || 
                  profile.technicians?.name || 
                  profile.email.split('@')[0],
      isValidated: true
    }
  } catch (validationError: any) {
    console.error('❌ Användarvalidering fel:', validationError)
    throw new Error(`Användarvalidering misslyckades: ${validationError.message}`)
  }
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' })
  }

  // technician tillagd 2026-08-30 (beslut B1, docs/sakerhetsplan-api-auth-vag2.md):
  // tekniker skickar avtalsförslag från /technician/oneflow — attributionslogiken
  // längre upp i filen är byggd för tekniker, men rollen glömdes när guarden infördes
  const auth = await requireAuth(req, res, ['admin', 'koordinator', 'säljare', 'technician'])
  if (!auth) return

  const {
    templateId,
    contractData,
    recipient,
    sendForSigning,
    partyType,
    documentType,
    fastighetsbeteckning,
    senderEmail,
    senderName,
    selectedProducts,
    caseId,
    leadId,
    priceListId,
    customerGroupId,
    noticePeriodMonths,
    billingFrequency,
    draftItems,
    customerId: valdKundId,
    siteIds,
    coversAllSites,
    rotRut,
    rotRutArtiklar,
  } = req.body as ContractRequestBody

  // Validera användaren
  let validatedUser: Awaited<ReturnType<typeof validateUserPermissions>> | undefined
  try {
    if (senderEmail) {
      validatedUser = await validateUserPermissions(senderEmail)
    }
  } catch (validationError: any) {
    console.error('❌ Användarvalidering misslyckades:', validationError.message)
    return res.status(403).json({ 
      error: 'Obehörig', 
      message: validationError.message 
    })
  }

  // Rabattspärren (3.97.0): ett dokument med rabatt får inte skickas till kunden
  // förrän rabatten är godkänd. Wizarden skapar alltid utkast (sendForSigning
  // false) och publicerar via api/oneflow/draft.ts, som spärrar på contracts-
  // radernas requires_approval. Skickas dokumentet direkt måste varje rabattrad
  // komma från en redan godkänd rad (discount_source_item_id, samma procent).
  if (sendForSigning && Array.isArray(draftItems)) {
    const rabattRader = draftItems.filter(i => i && i.item_type === 'service' && Number(i.discount_percent ?? 0) > 0)
    if (rabattRader.length > 0) {
      const kallor = rabattRader
        .map(i => i.discount_source_item_id)
        .filter((id): id is string => typeof id === 'string' && UUID_RE.test(id))
      const godkanda = new Map<string, number>()
      if (kallor.length > 0) {
        const adminDb = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!)
        const { data: kallRader } = await adminDb
          .from('case_billing_items')
          .select('id, discount_percent, requires_approval, discount_approved_at')
          .in('id', kallor)
        for (const r of kallRader ?? []) {
          if (r.requires_approval === false && r.discount_approved_at) godkanda.set(String(r.id), Number(r.discount_percent))
        }
      }
      const ejGodkand = rabattRader.some(i => {
        const kalla = i.discount_source_item_id ? godkanda.get(i.discount_source_item_id) : undefined
        return kalla === undefined || kalla !== Number(i.discount_percent)
      })
      if (ejGodkand) {
        return res.status(409).json({ message: 'Rabatten väntar på godkännande', code: 'discount_pending' })
      }
    }
  }

  // ROT/RUT (3.106.0): samma regler som guiden (src/shared/rotRutDokument.ts), innan
  // något skapas i Oneflow. Ett avdrag, bara på arbetstid, och det avdrag mallen
  // bär (oneflow_templates.deduction_type, ROT-mallen 30 %, RUT-mallen 50 %).
  // Inget i det som skickas till Oneflow ändras här, bara spärren.
  if (Array.isArray(draftItems)) {
    const avdragsRader = draftItems.filter(
      i => i && i.item_type === 'service' && (i.rot_rut_type === 'ROT' || i.rot_rut_type === 'RUT')
    )
    if (avdragsRader.length > 0) {
      const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!)
      const tjanstIds = Array.from(new Set(
        avdragsRader.map(r => r.service_id).filter((id): id is string => typeof id === 'string' && UUID_RE.test(id))
      ))
      const [katalogSvar, mallSvar] = await Promise.all([
        tjanstIds.length > 0
          ? db.from('services').select('id, rot_eligible, rut_eligible').in('id', tjanstIds)
          : Promise.resolve({ data: [] as Array<{ id: string; rot_eligible: boolean | null; rut_eligible: boolean | null }>, error: null }),
        db.from('oneflow_templates').select('name, deduction_type').eq('oneflow_template_id', String(templateId ?? '')).maybeSingle(),
      ])
      if (katalogSvar.error) console.error('[create-contract] ROT/RUT: tjänsterna kunde inte läsas:', katalogSvar.error.message)
      const katalog = new Map(((katalogSvar.data ?? []) as Array<{ id: string; rot_eligible: boolean | null; rut_eligible: boolean | null }>).map(s => [s.id, s]))
      // Mallen: databasen först, annars den hårdkodade listan. Okänd mall = ingen mallkontroll.
      const mallRad = mallSvar.error ? null : (mallSvar.data as { name: string; deduction_type: string | null } | null)
      const kandMall = getTemplateById(String(templateId ?? ''))
      const avdrag: MallAvdrag | undefined = mallRad
        ? (mallRad.deduction_type === 'ROT' || mallRad.deduction_type === 'RUT' ? mallRad.deduction_type : 'none')
        : mallensAvdrag(kandMall)
      const fel = rotRutFel(
        avdragsRader.map(r => ({
          rot_rut_type: r.rot_rut_type,
          service_name: r.service_name,
          service: (r.service_id && katalog.get(r.service_id)) || null,
        })),
        avdrag ? { avdrag, namn: (mallRad?.name ?? kandMall?.name ?? null)?.replace(/\s*[\u2013\u2014]\s*/g, ', ') } : null
      )
      if (fel) {
        return res.status(400).json({ message: fel, detail: fel, code: 'rot_rut' })
      }
    }
  }

  // ROT/RUT-mall (3.127.0): offerten byggs av kundraderna (Arbetskostnad,
  // Material och utrustning, Servicebil, Övriga kostnader) inkl. moms, ärendets
  // tjänst är rubrik på 0 kr. Sedan 3.131.0 blir tillagda tjänster egna rader
  // utan avdrag (draftItems[].rot_avser === false) och omappade interna
  // kostnader stoppar inte. Samma regler som wizarden (src/shared/rotRutOffert.ts).
  // Servern slår upp tjänsternas koder och artiklarnas kategorier själv och
  // räknar om belopp, avdrag och timmar; klientens produkter används inte.
  let rotRutPlan: {
    typ: Avdrag
    sammanstallning: RotRutSammanstallning
    fastighet: { brf: boolean; fastighetsbeteckning: string | null; brfOrgNr: string | null; lagenhetsnummer: string | null }
    /** draft_id → kolumner som servern sätter på raden */
    radFalt: Map<string, { rot_rut_type: Avdrag | null; house_work_hours: number | null; fastighetsbeteckning: string | null; brf_org_number: string | null; apartment_number: string | null }>
    /** draft_id → avdraget på en intern kostnad (mallens typ på Arbetstid som ligger på Arbetskostnad) */
    artikelAvdrag: Map<string, Avdrag | null>
  } | null = null
  {
    const mallDb = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!)
    const { data: mallRad } = await mallDb
      .from('oneflow_templates')
      .select('deduction_type')
      .eq('oneflow_template_id', String(templateId ?? ''))
      .maybeSingle()
    const dbTyp = (mallRad as { deduction_type?: string | null } | null)?.deduction_type
    const mallTyp: Avdrag | null = dbTyp === 'ROT' || dbTyp === 'RUT'
      ? dbTyp
      : mallRad ? null : (getTemplateById(String(templateId ?? ''))?.deduction ?? null)
    if (mallTyp) {
      const tjanstRader = (Array.isArray(draftItems) ? draftItems : []).filter(i => i && i.item_type === 'service')
      const tjanstIds = Array.from(new Set(tjanstRader.map(r => r.service_id).filter((id): id is string => typeof id === 'string' && UUID_RE.test(id))))
      const artiklarIn = Array.isArray(rotRutArtiklar) ? rotRutArtiklar : []
      const artikelIds = Array.from(new Set(artiklarIn.map(a => a.article_id).filter((id): id is string => typeof id === 'string' && UUID_RE.test(id))))
      const [{ data: katalog }, { data: artikelKatalog }] = await Promise.all([
        tjanstIds.length > 0
          ? mallDb.from('services').select('id, code').in('id', tjanstIds)
          : Promise.resolve({ data: [] as Array<{ id: string; code: string }> }),
        artikelIds.length > 0
          ? mallDb.from('articles').select('id, category').in('id', artikelIds)
          : Promise.resolve({ data: [] as Array<{ id: string; category: string }> }),
      ])
      const kodFor = new Map(((katalog ?? []) as Array<{ id: string; code: string }>).map(s => [s.id, s.code]))
      const kategoriFor = new Map(((artikelKatalog ?? []) as Array<{ id: string; category: string }>).map(a => [a.id, a.category]))

      const artiklar: KontrollArtikel[] = artiklarIn.map(a => ({
        id: String(a.id),
        namn: a.article_name || 'Intern kostnad',
        category: a.article_id ? kategoriFor.get(a.article_id) ?? null : null,
        mappadMot: a.mapped_to || null,
        rot_rut_type: a.rot_rut_type === 'ROT' || a.rot_rut_type === 'RUT' ? a.rot_rut_type : null,
        quantity: Number(a.quantity) || 0,
      }))
      const tjanster: OffertTjanstRad[] = serverTjanstRader(tjanstRader, id => kodFor.get(id))
      const arbetsIds = new Set(tjanster.filter(t => t.roll === 'arbete').map(t => t.id))
      const timmar = timmarForArbete(artiklar, arbetsIds)
      const forstaArbete = tjanster.find(t => t.roll === 'arbete')
      if (forstaArbete) forstaArbete.house_work_hours = timmar

      // Fastighet (beteckning eller bostadsrätt) bara för ROT. RUT har ingen
      // fastighet hos Skatteverket, allt som ändå skickas ignoreras (3.127.4).
      const medFastighet = fastighetKravs(mallTyp)
      const fastighet = {
        brf: medFastighet && !!rotRut?.brf,
        fastighetsbeteckning: medFastighet ? rotRut?.fastighetsbeteckning?.trim() || null : null,
        brfOrgNr: medFastighet ? rotRut?.brfOrgNr?.trim() || null : null,
        lagenhetsnummer: medFastighet ? rotRut?.lagenhetsnummer?.trim() || null : null,
      }
      const brister = rotRutBrister({
        mall: mallTyp,
        partTyp: partyType,
        personnummer: recipient?.organization_number || contractData?.['org-nr'] || '',
        fastighet,
        tjanster,
        artiklar,
        fritext: `${contractData?.['stycke-1'] ?? ''}${contractData?.['stycke-2'] ?? ''}`,
      })
      if (brister.length > 0) {
        const fel = `Offerten kan inte skapas: ${brister.map(b => b.text).join('. ')}.`
        return res.status(400).json({ message: fel, detail: fel, code: 'rot_rut', brister })
      }

      const radFalt = new Map<string, { rot_rut_type: Avdrag | null; house_work_hours: number | null; fastighetsbeteckning: string | null; brf_org_number: string | null; apartment_number: string | null }>()
      for (const t of tjanster) {
        const arArbete = t === forstaArbete
        radFalt.set(t.id, {
          rot_rut_type: t.roll === 'arbete' ? mallTyp : null,
          house_work_hours: arArbete ? timmar : null,
          fastighetsbeteckning: t.roll === 'arbete' ? (fastighet.brf ? null : fastighet.fastighetsbeteckning) : null,
          brf_org_number: t.roll === 'arbete' && fastighet.brf ? fastighet.brfOrgNr : null,
          apartment_number: t.roll === 'arbete' && fastighet.brf ? fastighet.lagenhetsnummer : null,
        })
      }
      // Interna kostnader: mallen ger avdraget på Arbetstid som ligger på Arbetskostnad (3.131.0)
      const artikelAvdrag = new Map<string, Avdrag | null>(
        artiklar.map(a => [a.id, a.category === 'Arbetstid' && !!a.mappadMot && arbetsIds.has(a.mappadMot) ? mallTyp : null])
      )
      rotRutPlan = { typ: mallTyp, sammanstallning: sammanstallRotRut(tjanster, mallTyp), fastighet, radFalt, artikelAvdrag }
    }
  }

  // Befintlig kund från guiden: kontrolleras INNAN något skapas i Oneflow, så
  // att ett fel aldrig lämnar ett utkast efter sig. Kunden ska finnas och vara
  // aktiv, enheterna höra till kunden och org.nr stämma med kundkortet (enhet
  // utan eget jämförs mot huvudkontorets).
  let kopplad: { customerId: string; siteIds: string[] | null; coversAllSites: boolean } | null = null
  if (valdKundId !== undefined && valdKundId !== null && valdKundId !== '') {
    if (!arUuid(valdKundId)) {
      return res.status(400).json({ message: 'Ogiltigt kund-id' })
    }
    const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!)
    const { data: kundRad } = await db
      .from('customers')
      .select('id, is_active, parent_customer_id, site_type, organization_number')
      .eq('id', valdKundId)
      .maybeSingle()
    const kund = (kundRad as KopplingsKund | null) ?? null
    const arAvtal = documentType !== 'offer'
    const begartUrval = arAvtal ? (Array.isArray(siteIds) ? siteIds.filter(arUuid) : []) : []
    const [{ data: urvalRader }, { data: enhetRader }, { data: foralder }] = await Promise.all([
      begartUrval.length > 0
        ? db.from('customers').select('id, is_active, parent_customer_id').in('id', begartUrval)
        : Promise.resolve({ data: [] as KopplingsKund[] }),
      db.from('customers').select('id').eq('parent_customer_id', valdKundId).eq('is_active', true).limit(1),
      kund?.parent_customer_id
        ? db.from('customers').select('organization_number').eq('id', kund.parent_customer_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    const svar = valideraKundOchOmfattning(
      kund,
      arAvtal ? { coversAllSites: !!coversAllSites, siteIds: Array.isArray(siteIds) ? siteIds : null } : {},
      (urvalRader ?? []) as KopplingsKund[],
      (enhetRader ?? []).length > 0
    )
    if (!svar.ok) {
      return res.status(400).json({ message: svar.fel, detail: svar.fel })
    }
    const kundensNr = kundensIdNummer(kund!, foralder as { organization_number?: string | null } | null)
    const angivetNr = recipient?.organization_number || contractData?.['org-nr'] || ''
    if (jamforIdNummer(angivetNr, kundensNr) === 'annat') {
      const fel = 'Org.nr stämmer inte med den valda kunden. Koppla bort kunden eller rätta numret.'
      return res.status(400).json({ message: fel, detail: fel })
    }
    kopplad = { customerId: valdKundId, siteIds: svar.siteIds, coversAllSites: svar.coversAllSites }
  }

  const giltigtLeadId = typeof leadId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId) ? leadId : null

  const token = process.env.ONEFLOW_API_TOKEN!
  const workspaceId = process.env.ONEFLOW_WORKSPACE_ID!
  
  // 🔄 CENTRALISERAD AVSÄNDARE - Alltid info@begone.se
  const userEmail = 'info@begone.se' // Alltid skicka från info@begone.se
  const creatorEmail = senderEmail || auth.email || process.env.ONEFLOW_USER_EMAIL! // Spara vem som skapade (sessionen som fallback)
  const creatorName = validatedUser?.displayName || senderName || 'BeGone Medarbetare'
  const creatorRole = validatedUser?.profile?.role || 'admin'

  // Ansvarig från BeGone (3.137.0): guiden skickar den valda personens e-post i
  // datafältet e-post-anstlld. Personen slås upp i personalregistret på e-posten
  // och registrets namn skickas till Oneflow och sparas, så att klientens text
  // aldrig styr stavningen. Admin och koordinator får välja vem som helst i
  // registret, övriga roller bara sig själva. "Skapad av" (created_by_*) är
  // oförändrat. Kan registret inte läsas används guidens värde formaterat.
  const sessionEpost = (auth.email ?? '').trim().toLowerCase()
  const valjerFritt = auth.isAdmin || auth.role === 'koordinator'
  const begardEpost = String(contractData?.['e-post-anstlld'] ?? '').trim().toLowerCase() || sessionEpost
  if (!valjerFritt && begardEpost !== sessionEpost) {
    const fel = 'Du kan bara stå som ansvarig från BeGone själv. Ladda om guiden och försök igen.'
    return res.status(403).json({ message: fel, detail: fel, code: 'ansvarig_ej_egen' })
  }
  let ansvarigNamn: string
  let ansvarigEpost: string
  {
    const personal = await skapaPersonalLasare(createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!))()
    const person = personal ? personMedEpost(personal, begardEpost) : null
    if (person) {
      ansvarigNamn = formatPersonnamn(person.name)
      ansvarigEpost = (person.email ?? begardEpost).trim().toLowerCase()
    } else if (personal && begardEpost !== sessionEpost) {
      const fel = 'Ansvarig från BeGone finns inte i personalregistret. Välj ansvarig i listan i steget BeGone.'
      return res.status(400).json({ message: fel, detail: fel, code: 'ansvarig_okand' })
    } else {
      // Den inloggade själv utan rad i registret, eller registret kunde inte läsas: som förut, men formaterat
      ansvarigNamn = formatPersonnamn(String(contractData?.anstalld ?? '')) || creatorName
      ansvarigEpost = begardEpost
    }
  }
  const ansvarigData: Record<string, string> = {
    ...(contractData ?? {}),
    anstalld: ansvarigNamn,
    'e-post-anstlld': ansvarigEpost,
  }

  if (!token || !userEmail || !workspaceId) {
    console.error('Saknade miljövariabler för Oneflow-integrationen')
    return res.status(500).json({ message: 'Server configuration error.' })
  }

  const documentTypeText = documentType === 'offer' ? 'offert' : 'kontrakt'
  console.log(`Skapar ${documentTypeText} för ${recipient.name} (${recipient.email})`)

  // Supabase-klient (används för ärendenummer-uppslag + metadata-persistens nedan)
  const supabase = createClient(
    process.env.VITE_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!
  )

  // Slå upp ärendenumret (BE-XXXXXXX) för dokumentnamnet
  let caseNumber: string | null = null
  if (caseId) {
    try {
      const caseTable = partyType === 'company' ? 'business_cases' : 'private_cases'
      const { data: caseRow } = await supabase
        .from(caseTable)
        .select('case_number')
        .eq('id', caseId)
        .maybeSingle()
      caseNumber = caseRow?.case_number ?? null
    } catch (err) {
      console.warn('Kunde inte slå upp ärendenummer för dokumentnamn:', err)
    }
  }

  // Dokumentnamn i Oneflow (annars "Namnlös"). Max 130 tecken enligt API:et.
  const counterpartyName = recipient.company_name || recipient.name || ''
  const documentName = [
    documentType === 'offer' ? 'Offert' : 'Avtal',
    counterpartyName,
    caseNumber
  ].filter(Boolean).join(' – ').slice(0, 130)

  const data_fields = buildDataFieldsForDocument(
    ansvarigData,
    documentType,
    caseId,
    // RUT: inget fastighetsfält (3.127.4)
    rotRutPlan ? (fastighetKravs(rotRutPlan.typ) ? fastighetText(rotRutPlan.fastighet) : null) : fastighetsbeteckning
  )
  // ROT/RUT: datafältet "pris" (finns i båda mallarna) med avdrag och att betala
  if (rotRutPlan) {
    data_fields.push({ custom_id: 'pris', value: prisText(rotRutPlan.sammanstallning) })
  }

  // Bygg participant-objekt.
  // Kunden är ALLTID signerande part med rätt att fylla i fält, även när
  // dokumentet skapas som utkast. Sedan 3.40.0 skapar wizarden allt som utkast,
  // visar Oneflows PDF och publicerar först därefter (api/oneflow/draft.ts).
  // Tidigare fick utkast signatory: false, och ett sådant utkast som publicerades
  // senare gick bara att läsa för kunden. Avtal och offerter får nu samma värden
  // som när de skickades direkt före 3.40.0.
  const participantData = {
    name: recipient.name,
    email: recipient.email,
    _permissions: { 'contract:update': true },
    signatory: true,
    delivery_channel: 'email'
  }

  // Bygg parties-struktur baserat på kundtyp
  const parties = partyType === 'individual'
    ? [{
        type: 'individual',
        country_code: 'SE',
        participant: participantData
      }]
    : [{
        type: 'company',
        country_code: 'SE',
        name: recipient.company_name || recipient.name,
        identification_number: recipient.organization_number,
        participants: [participantData]
      }]

  // Förbered produktgrupper om produkter finns
  let productGroups: any[] = []
  // ROT/RUT: rubriken "Avser" som produktgruppens namn. Avvisar Oneflow det
  // försöker vi igen utan, med rubriken först i arbetsbeskrivningen (se nedan).
  const avserRubrik = rotRutPlan ? avserText(rotRutPlan.sammanstallning.avser) : null
  if (rotRutPlan) {
    // Variant D (3.127.5): kundraderna inkl. moms, hela kronor, 1 st, låsta för
    // kunden. Två synliga priskolumner, ingen avdragsrad och ingen rabatt:
    // price_1 "Pris inkl. moms" (fullt pris) och price_2 "Att betala efter
    // ROT/RUT" (arbetsraden minus avdraget, övriga rader samma pris). Avdraget
    // står i arbetsradens beskrivning. Oneflow summerar båda kolumnerna (utkast
    // 16810395/16810396). Avtalets värde (wizardProductsValue) är price_1,
    // totalen före avdrag inkl. moms. Wizardens förhandsvisning läser samma
    // rader (rotRutForhandsvisning), testat i src/shared/rotRutForhandsvisning.test.ts.
    productGroups = [oneflowProduktgrupp(rotRutPlan.sammanstallning)]
  } else if (selectedProducts && selectedProducts.length > 0) {
    const oneflowProducts = convertProductsToOneflow(
      selectedProducts,
      partyType,
      documentType === 'offer' && getTemplateById(String(templateId ?? ''))?.prisInklMoms === true
    )
    if (oneflowProducts.length > 0) {
      // Kolumnerna sätts här och gäller före mallens inställning (3.103.0).
      // Mallarnas price_1-kolumn summeras utan antal i fyra avtalsmallar
      // (8462854, 10331847, 8465556, 9324573): 5 592 x 5 + 1 200 x 4 visades
      // som "Pris: 6 792". price_2 summeras med antal i alla tio mallar
      // (provat med utkast 2026-10-28). Priset står i båda kolumnerna, så
      // bara price_2 visas, med etiketten "Pris". Premien räknas oförändrat
      // (src/shared/oneflowProductValue.ts). Källa:
      // https://developer.oneflow.com/docs/product-group (configuration.columns).
      productGroups = [{
        products: oneflowProducts,
        configuration: {
          hide_price_summation: false,
          columns: [
            { key: 'price_1', enabled: false, label: 'Pris' },
            { key: 'price_2', enabled: true, label: 'Pris' },
          ],
        }
      }]
    }
  }

  const createPayload: any = {
    workspace_id: Number(workspaceId),
    template_id: Number(templateId),
    name: documentName,
    data_fields,
    parties
  }

  if (productGroups.length > 0) {
    createPayload.product_groups = productGroups
  }

  try {
    const doCreate = (payload: any) => fetch(
      'https://api.oneflow.com/v1/contracts/create',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-oneflow-api-token': token,
          'x-oneflow-user-email': userEmail, // ANVÄND DYNAMISK EMAIL
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      }
    )

    let createResponse = await doCreate(createPayload)
    let createdContract = await createResponse.json()

    // ROT/RUT: avvisar Oneflow produktgruppens namn eller låsningen försöker vi
    // en gång till utan dem. Rubriken "Avser" hamnar då först i arbetsbeskrivningen.
    if (!createResponse.ok && rotRutPlan && createPayload.product_groups?.[0]?.configuration) {
      const problem = JSON.stringify(createdContract.parameter_problems || createdContract.detail || '').toLowerCase()
      if (problem.includes('configuration') || problem.includes('name') || problem.includes('counterpart')) {
        console.warn('Oneflow avvisade produktgruppens rubrik eller låsning, försöker igen utan')
        const restConfig = { ...createPayload.product_groups[0].configuration }
        delete restConfig.name
        delete restConfig.counterpart_edit
        createPayload.product_groups = [{ ...createPayload.product_groups[0], configuration: restConfig }]
        if (avserRubrik) {
          const falt = (createPayload.data_fields as Array<{ custom_id: string; value: string }>)
          const arb = falt.find(f => f.custom_id === 'arbetsbeskrivning')
          if (arb) arb.value = `${avserRubrik}\n\n${arb.value}`
          else falt.push({ custom_id: 'arbetsbeskrivning', value: avserRubrik })
        }
        createResponse = await doCreate(createPayload)
        createdContract = await createResponse.json()
      }
    }

    // Fallback: om Oneflow avvisar just fastighetsbeteckning-fältet (t.ex. mall
    // utan fältet), försök en gång till utan det istället för att blockera offerten.
    if (
      !createResponse.ok &&
      fastighetsbeteckning &&
      JSON.stringify(createdContract.parameter_problems || createdContract.detail || '')
        .toLowerCase()
        .includes('fastighetsbeteckning')
    ) {
      console.warn('Oneflow avvisade fastighetsbeteckning-fältet — försöker igen utan det')
      const retryPayload = {
        ...createPayload,
        data_fields: createPayload.data_fields.filter(
          (f: { custom_id: string }) => f.custom_id !== 'fastighetsbeteckning'
        ),
      }
      createResponse = await doCreate(retryPayload)
      createdContract = await createResponse.json()
    }

    if (!createResponse.ok) {
      console.error('Fel vid skapande av kontrakt:', JSON.stringify(createdContract, null, 2))
      // Personnummer och org.nr loggas aldrig: fältet org-nr och partens identifikationsnummer döljs
      const loggbarPayload = {
        ...createPayload,
        data_fields: (createPayload.data_fields ?? []).map((f: { custom_id: string; value?: unknown }) =>
          f.custom_id === 'org-nr' && f.value ? { ...f, value: '[dolt]' } : f
        ),
        parties: (createPayload.parties ?? []).map((p: Record<string, unknown>) =>
          p.identification_number ? { ...p, identification_number: '[dolt]' } : p
        ),
      }
      console.error('Payload som skickades till OneFlow:', JSON.stringify(loggbarPayload, null, 2))
      return res.status(createResponse.status).json({
        message:
          createdContract.message ||
          createdContract.detail ||
          'Fel vid skapande av kontrakt i OneFlow',
        detail:
          createdContract.detail ||
          createdContract.message ||
          'Se Vercel-loggen för fullständiga detaljer',
        oneflow_error: createdContract,
      })
    }

    console.log(`${documentTypeText} skapat:`, createdContract.id)

    if (sendForSigning) {
      // Personaliserat meddelande baserat på dokumenttyp
      const isOffer = documentType === 'offer'
      const publishPayload = {
        subject: `${isOffer ? 'Offert' : 'Avtal'} från BeGone Skadedjur & Sanering AB`,
        message: `Hej ${recipient.name}!\n\nBifogat finner du vår${isOffer ? 't offertförslag' : 't avtal'} för ${isOffer ? 'granskning' : 'signering'}.\n\nMed vänliga hälsningar,\n${creatorName}\nBeGone Skadedjur & Sanering AB`
      }

      const publishResponse = await fetch(
        `https://api.oneflow.com/v1/contracts/${createdContract.id}/publish`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-oneflow-api-token': token,
            'x-oneflow-user-email': userEmail,
            Accept: 'application/json',
          },
          body: JSON.stringify(publishPayload),
        }
      )

      if (!publishResponse.ok) {
        const publishError = await publishResponse.json()
        console.error(`${documentTypeText} skapat men kunde inte publiceras:`, publishError)
        return res.status(200).json({
          contract: createdContract,
          warning: `${documentTypeText} skapat men kunde inte skickas automatiskt`,
          publishError
        })
      }

      console.log(`${documentTypeText} publicerat för ${isOffer ? 'granskning' : 'signering'}`)
    }

    // Spara creator info i databasen
    // Upsert kontrakt-metadata direkt (skapar raden om webhook inte hunnit)
    const upsertData: any = {
      oneflow_contract_id: createdContract.id.toString(),
      // Ärendet går före leaden; en lead-offert flyttar leaden via triggern contracts_lead_automatik
      source_type: caseId ? (partyType === 'company' ? 'business_case' : 'private_case') : giltigtLeadId ? 'lead' : 'manual',
      source_id: caseId || giltigtLeadId || null,
      type: documentType === 'offer' ? 'offer' : 'contract',
      status: sendForSigning ? 'pending' : 'draft',
      template_id: templateId,
      created_by_email: creatorEmail,
      created_by_name: creatorName,
      created_by_role: creatorRole,
      // Ansvarig: personen som valts i guiden, med registrets stavning (ovan)
      begone_employee_email: ansvarigEpost || creatorEmail,
      begone_employee_name: ansvarigNamn || creatorName,
      company_name: recipient.company_name || recipient.name || null,
      contact_person: recipient.name || null,
      contact_email: recipient.email || null,
      price_list_id: priceListId || null,
      customer_group_id: customerGroupId || null,
      // Numret vi skickade: jämförs med kundens värde vid signering (kunden kan
      // ändra fältet i Oneflow). Webhooken skriver aldrig kolumnen.
      sent_organization_number: recipient.organization_number || contractData?.['org-nr'] || null,
    }

    // ROT/RUT: raderna och beloppen som skickades, för webhookens kontroll mot
    // Oneflow (contracts.rot_rut_mismatch). Inga personuppgifter och inga timmar.
    // Båda priskolumnerna per rad (belopp = price_1, efter_avdrag = price_2)
    // så att ett ändrat pris eller avdrag larmar. Värdet är totalen före
    // avdrag, som webhooken.
    if (rotRutPlan) {
      const s = rotRutPlan.sammanstallning
      upsertData.total_value = s.totaltInkl > 0 ? s.totaltInkl : null
      upsertData.rot_rut_expected = {
        typ: s.typ,
        procent: s.procent,
        avser: s.avser,
        rader: oneflowRader(s).map(r => ({ namn: r.namn, belopp: r.belopp, efter_avdrag: r.efterAvdrag })),
        totalt_inkl: s.totaltInkl,
        avdrag: s.avdrag,
        att_betala: s.attBetala,
      }
      upsertData.rot_rut_mismatch = null
    }

    // Vald kund: kopplingen och urvalet sparas direkt. Webhooken skriver aldrig
    // över customer_id (saveOrUpdateContract) och rör inte site_ids eller
    // covers_all_sites. contract_sites skrivs först vid signering, så att ett
    // utkast som tas bort eller ett org.nr som ändras inte lämnar omfattning efter sig.
    if (kopplad) {
      upsertData.customer_id = kopplad.customerId
      if (documentType !== 'offer') {
        upsertData.site_ids = kopplad.siteIds
        upsertData.covers_all_sites = kopplad.coversAllSites
      }
    }

    // Portalens avtalsvillkor (uppsägningstid + faktureringsintervall).
    // Endast för avtal, och de skickas aldrig vidare till Oneflow — de styr
    // uppsägningsbevakning och avtalsfakturering i portalen.
    if (documentType !== 'offer') {
      if (noticePeriodMonths !== undefined && noticePeriodMonths !== null) {
        upsertData.notice_period_months = noticePeriodMonths
      }
      if (billingFrequency) {
        upsertData.billing_frequency = billingFrequency
      }
    }

    const { error: upsertError } = await supabase
      .from('contracts')
      .upsert(upsertData, {
        onConflict: 'oneflow_contract_id',
        ignoreDuplicates: false
      })

    if (upsertError) {
      // Bara kod och meddelande: felets detaljer kan innehålla raden med personnummer eller org.nr
      console.error('Kunde inte spara kontrakt-metadata:', upsertError.code, upsertError.message)
    } else {
      console.log(`✅ Kontrakt-metadata sparad för ${createdContract.id} (source_id: ${caseId || 'ingen'})`)
    }

    // Identifiera och koppla kund. Vald kund i guiden går före och gissas aldrig.
    // Utan vald kund: org.nr (alla skrivsätt, huvudkontor först, sedan äldst) →
    // e-post → företagsnamn. Inget .single(): org.nr, e-post och namn är inte
    // unika (multisite-enheter delar bolag) och .single() gav fel vid flera träffar.
    let customerId: string | null = kopplad?.customerId ?? null
    if (!kopplad && (documentType === 'offer' || documentType === 'contract')) {
      const varianter = identityNumberVariants(recipient.organization_number)
      if (varianter.length > 0) {
        const { data: orgTraffar } = await supabase
          .from('customers')
          .select('id, site_type')
          .in('organization_number', varianter)
          .order('created_at', { ascending: true })
          .limit(10)
        const rader = (orgTraffar ?? []) as Array<{ id: string; site_type: string | null }>
        const vald = rader.find(c => c.site_type === 'huvudkontor') ?? rader[0]
        if (vald) customerId = vald.id
      }

      if (!customerId && recipient.email) {
        const { data: customerByEmail } = await supabase
          .from('customers')
          .select('id')
          .eq('contact_email', recipient.email)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle()
        if (customerByEmail) customerId = customerByEmail.id
      }

      if (!customerId && recipient.company_name) {
        const { data: customerByName } = await supabase
          .from('customers')
          .select('id')
          .eq('company_name', recipient.company_name)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle()
        if (customerByName) customerId = customerByName.id
      }

      // Koppla kund till kontraktet om hittad (vald kund sparades redan i upserten)
      if (customerId) {
        const { error: customerLinkError } = await supabase
          .from('contracts')
          .update({ customer_id: customerId, updated_at: new Date().toISOString() })
          .eq('oneflow_contract_id', createdContract.id.toString())

        if (customerLinkError) {
          console.error('Kunde inte koppla kund:', customerLinkError)
        }
      }
    }

    // Persistera draftItems (tjänster + interna artiklar) till case_billing_items
    // så att de kan visas i offertuppföljningen och andra vyer.
    // Priserna är exkl. moms och samma som Oneflow-produkterna (wizarden bygger
    // båda ur samma rader; priset i Oneflow är exkl. moms även för privatpersoner). Vid
    // signering rättas avtalets rader mot Oneflow-beloppet (api/_lib/contractSigning.ts).
    console.log(
      `[persist] draftItems i body: ${
        Array.isArray(draftItems) ? draftItems.length : 'saknas/ej array'
      }`
    )
    if (Array.isArray(draftItems) && draftItems.length > 0) {
      try {
        const { data: contractRow } = await supabase
          .from('contracts')
          .select('id')
          .eq('oneflow_contract_id', createdContract.id.toString())
          .single()

        if (!contractRow) {
          console.error(
            `[persist] Kunde inte hitta contracts-rad för oneflow_contract_id=${createdContract.id}`
          )
          return res.status(502).json({
            message: 'Kontrakt skapades men kunde inte hittas i DB för artikel-persistens',
            contract: createdContract,
          })
        }

        // Filtrera giltiga rader
        const validItems = draftItems.filter(
          item => item && item.item_type && typeof item.total_price === 'number'
        )

        // Hjälp-funktion för att bygga en insert-rad, med override på mapped_service_id
        // ROT/RUT-mall: servern sätter avdrag, timmar och fastighet på tjänsteraderna
        const rotRadFalt = (item: typeof validItems[number]) => {
          if (!rotRutPlan || !item.draft_id) return null
          if (item.item_type === 'service') return rotRutPlan.radFalt.get(item.draft_id) ?? null
          if (item.item_type === 'article' && rotRutPlan.artikelAvdrag.has(item.draft_id)) {
            return { rot_rut_type: rotRutPlan.artikelAvdrag.get(item.draft_id) ?? null }
          }
          return null
        }
        const buildRow = (item: typeof validItems[number], mappedServiceIdOverride: string | null) => ({
          ...buildRowBase(item, mappedServiceIdOverride),
          ...(rotRadFalt(item) ?? {}),
        })
        const buildRowBase = (item: typeof validItems[number], mappedServiceIdOverride: string | null) => ({
          case_id: contractRow.id,
          case_type: 'contract',
          customer_id: customerId || null,
          item_type: item.item_type,
          service_id: item.service_id || null,
          service_code: item.service_code || null,
          service_name: item.service_name || null,
          article_id: item.article_id || null,
          article_code: item.article_code || null,
          article_name: item.article_name || item.service_name || '',
          quantity: item.quantity,
          unit: item.item_type === 'service' && item.unit === 'timme' ? 'timme' : null,
          unit_price: item.unit_price,
          discount_percent: item.discount_percent ?? 0,
          discounted_price: item.discounted_price ?? item.unit_price,
          total_price: item.total_price,
          vat_rate: item.vat_rate ?? 25,
          price_source: item.price_source || 'standard',
          customer_unit_price: item.item_type === 'article' ? (item.customer_unit_price ?? null) : null,
          status: 'pending',
          // requires_approval sätts av triggern trg_cbi_discount_approval: rabattrad
          // = väntar, utom när discount_source_item_id pekar på en godkänd rad
          // med samma procent (offert ur ett ärende med godkänd rabatt)
          discount_motivation: Number(item.discount_percent ?? 0) > 0 ? (item.discount_motivation?.trim() || null) : null,
          discount_source_item_id:
            typeof item.discount_source_item_id === 'string' && UUID_RE.test(item.discount_source_item_id)
              ? item.discount_source_item_id
              : null,
          notes: item.notes || null,
          rot_rut_type: item.rot_rut_type || null,
          fastighetsbeteckning: item.fastighetsbeteckning || null,
          mapped_service_id: mappedServiceIdOverride,
          // Sätts bara på arbetsraderna i steg 1b (ompekad till tjänstens nya id)
          labor_for_item_id: null as string | null,
        })

        // Steg 1: insert tjänster först (utan mapped_service_id), så vi kan få deras DB-id:n.
        // Draft-items skickar klient-genererade UUID:n i `service_id`-fältet fanns tidigare också
        // men artiklarnas mapped_service_id pekar på TJÄNSTENS draft-item.id, inte service_id.
        // Eftersom API:et inte får draft-items id, behöver frontend skicka det som en tredje
        // nyckel `_draft_id` på både tjänsten och på artikelns `mapped_service_id` — vi använder
        // det värdet här för att bygga mappningen.
        const services = validItems.filter(i => i.item_type === 'service')
        const articles = validItems.filter(i => i.item_type === 'article')

        // Mappa från draft-UUID (det frontend skickar som mapped_service_id) till DB-UUID.
        // Frontend skickar draft-UUID:n som `service_id` för tjänst-rader (se wizardens draftItems).
        const draftToDbId = new Map<string, string>()

        if (services.length > 0) {
          // ROT/RUT v2 (3.106.0): arbetsraderna (labor_for_item_id = tjänsteradens draft_id)
          // sparas efter sina tjänster och pekar på tjänstens nya id. Utan kopplingen blev
          // arbetsraden fristående efter Boka in och syntes som en egen rad på fakturan.
          const { foraldrar, arbetsrader } = delaArbetsrader(services)
          const insertedServices: Array<{ id: string; service_code: string | null; service_name: string | null; discount_percent: number | null; requires_approval: boolean | null; labor_for_item_id: string | null }> = []
          for (const [batch, arArbete] of [[foraldrar, false], [arbetsrader, true]] as const) {
            if (batch.length === 0) continue
            const serviceRows = batch.map(s => {
              const rad = buildRow(s, null)
              if (arArbete && s.labor_for_item_id) rad.labor_for_item_id = draftToDbId.get(s.labor_for_item_id) ?? null
              return rad
            })
            const { data: inserted, error: servicesError } = await supabase
              .from('case_billing_items')
              .insert(serviceRows)
              .select('id, service_code, service_name, discount_percent, requires_approval, labor_for_item_id')

            if (servicesError) {
              console.error('[persist] Insert av services misslyckades:', servicesError)
              return res.status(502).json({
                message: 'Kontrakt skapades men tjänster kunde inte sparas',
                contract: createdContract,
                persist_error: servicesError.message,
              })
            }

            // Mappa insatta tjänster tillbaka till draft-items via index-ordning
            // (Supabase insert returnerar rader i samma ordning som input)
            if (inserted) {
              batch.forEach((draftService, idx) => {
                const dbRow = inserted[idx]
                if (dbRow && draftService.draft_id) {
                  draftToDbId.set(draftService.draft_id, dbRow.id)
                }
              })
              insertedServices.push(...inserted)
            }
          }

          console.log(`[persist] Sparade ${services.length} tjänster, varav ${arbetsrader.length} ROT/RUT-arbetsrader`)

          // Rabatt som väntar: notis till rabattansvariga med länk till dokumentet
          // (case_type null + rubrikprefix, src/shared/dokumentNotis.ts)
          // Arbetsraderna följer sin tjänst (godkänns med den), så de räknas inte upp
          const vantande = insertedServices.filter(r => r.requires_approval && Number(r.discount_percent) > 0 && !r.labor_for_item_id)
          if (vantande.length > 0) {
            try {
              const { data: ansvariga } = await supabase
                .from('profiles')
                .select('user_id')
                .eq('can_approve_discounts', true)
              const mottagare = (ansvariga ?? []).map(p => p.user_id as string | null).filter((id): id is string => !!id)
              if (mottagare.length > 0) {
                const dokument = documentType === 'offer' ? 'offert' : 'avtal'
                const kund = recipient.company_name || recipient.name || 'kunden'
                const rader = vantande
                  .map(r => `${r.service_name || 'Tjänst'} ${procentText(Number(r.discount_percent))} %`)
                  .join(', ')
                // notis_skapa (typ discount_request): bara om typen är aktiv för
                // personen, och köar e-post för den som valt det på Mitt konto
                for (const recipient_id of mottagare) {
                  const { error: notisError } = await supabase.rpc('notis_skapa', {
                    p_type: 'discount_request',
                    p_recipient_id: recipient_id,
                    p_title: `Rabatt att godkänna: ${dokument}, ${kund}`,
                    p_preview: `${creatorName} har gett rabatt på ${rader}. ${documentType === 'offer' ? 'Offerten' : 'Avtalet'} kan inte skickas förrän rabatten är godkänd.`,
                    p_case_id: contractRow.id,
                    p_case_type: null,
                    p_case_title: kund,
                    p_sender_id: validatedUser?.profile?.id ?? null,
                    p_sender_name: creatorName,
                  })
                  if (notisError) console.error('[persist] Rabattnotisen kunde inte skapas:', notisError.code, notisError.message)
                }
              }
            } catch (notisErr) {
              console.error('[persist] Rabattnotisen kunde inte skapas:', notisErr)
            }
          }
        }

        // Steg 2: insert artiklar med mappad mapped_service_id
        if (articles.length > 0) {
          const articleRows = articles.map(a => {
            // Översätt mapped_service_id från draft-UUID → DB-UUID
            const mappedDbId = a.mapped_service_id
              ? draftToDbId.get(a.mapped_service_id) || null
              : null
            return buildRow(a, mappedDbId)
          })

          const { error: articlesError } = await supabase
            .from('case_billing_items')
            .insert(articleRows)

          if (articlesError) {
            console.error('[persist] Insert av articles misslyckades:', articlesError)
            return res.status(502).json({
              message: 'Kontrakt skapades men artiklar kunde inte sparas',
              contract: createdContract,
              persist_error: articlesError.message,
            })
          }

          console.log(`[persist] Sparade ${articleRows.length} artiklar`)
        }
      } catch (persistErr: any) {
        console.error('[persist] Oväntat fel:', persistErr)
        return res.status(502).json({
          message: 'Kontrakt skapades men artiklar kunde inte sparas (internt fel)',
          contract: createdContract,
          persist_error: persistErr?.message || String(persistErr),
        })
      }
    }

    return res.status(200).json({
      contract: createdContract,
      quote_id: createdContract.id, // Use contract ID as quote_id for multisite recipient handling
      sender: {
        name: 'info@begone.se',
        email: 'info@begone.se',
        validated: true
      },
      creator: {
        name: creatorName,
        email: creatorEmail,
        role: creatorRole
      }
    })
    
  } catch (error) {
    console.error('Internt serverfel vid anrop till Oneflow:', error)
    return res.status(500).json({ message: 'Internal server error' })
  }
}