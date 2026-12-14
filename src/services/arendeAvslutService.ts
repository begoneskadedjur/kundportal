// src/services/arendeAvslutService.ts
// Gemensam avslutskontroll: samlar spärrarna som ärendemodalerna kör innan ett
// ärende får klarmarkeras (status Avslutat). Varje kontroll nedan är en kopia
// av en befintlig spärr, med källan angiven (fil:rad per 2026-10-22). Undantag:
// rapportspärren (2026-10-24) är ny och finns även i modalernas spara (RAPPORT_SAKNAS_FEL),
// och preparatspärren (2026-12-14) likaså (kontrolleraPreparat).
// Ändras en spärr i en modal ska den ändras här också, tills
// modalerna själva anropar kontrolleraAvslut.
//
// Kontrollerna läser databasens sparade läge. Osparade ändringar i en öppen
// modal (t.ex. ett nyvalt datum) syns inte här; värden ansvarar för att spara
// först eller kontrollera det själv.
//
// Kundgruppen (EditCaseModal needsCustomerGroup) kontrolleras inte här: modalen
// väljer den lokalt och sparar den aldrig på ärendet, så en kontroll mot
// databasen gav felaktiga hinder. EditCaseModal lägger själv till hindret.

import { supabase } from '../lib/supabase'
import { CaseBillingService } from './caseBillingService'
import {
  getOutdoorStationsForCustomer,
  getIndoorStationsForCustomer
} from './inspectionSessionService'
import { sluttidForeStart, SLUTTID_FORE_START_FEL } from '../utils/besokstid'

export type ArendeKalla = 'cases' | 'private_cases' | 'business_cases'

export interface AvslutsHinder {
  id: string
  text: string
  steg: 'framme' | 'arbete' | 'foton' | 'rapport' | 'pris' | 'klart'
}

interface ArendeRad {
  start: string | null
  slut: string | null
  /** Rapportens text: work_report på avtalsärenden, rapport på privat/företag */
  rapport: string | null
  serviceType: string | null
}

async function hamtaArende(caseId: string, kalla: ArendeKalla): Promise<ArendeRad | null> {
  if (kalla === 'cases') {
    // Avtalsärenden (EditContractCaseModal/RonderingCaseModal) har scheduled_start/scheduled_end
    const { data, error } = await supabase
      .from('cases')
      .select('scheduled_start, scheduled_end, work_report, service_type')
      .eq('id', caseId)
      .maybeSingle()
    if (error) throw new Error(`Kunde inte läsa ärendet: ${error.message}`)
    if (!data) return null
    return {
      start: data.scheduled_start ?? null,
      slut: data.scheduled_end ?? null,
      rapport: data.work_report ?? null,
      serviceType: data.service_type ?? null
    }
  }
  // Privat-/företagsärenden (EditCaseModal) har start_date/due_date
  const { data, error } = await supabase
    .from(kalla)
    .select('start_date, due_date, rapport')
    .eq('id', caseId)
    .maybeSingle()
  if (error) throw new Error(`Kunde inte läsa ärendet: ${error.message}`)
  if (!data) return null
  const rad = data as unknown as Record<string, string | null | undefined>
  return {
    start: rad.start_date ?? null,
    slut: rad.due_date ?? null,
    rapport: rad.rapport ?? null,
    serviceType: null
  }
}

/**
 * Avtalsärenden som dokumenteras någon annanstans och därför avslutas utan
 * skriven rapport: kontroller (stationerna och Kommentar från tekniker),
 * etableringar (utplaceringen) och egenkontroller (granskningen).
 */
export const UTAN_SKRIVEN_RAPPORT = ['inspection', 'establishment', 'decommission', 'egenkontroll_trafikkontoret']

/** Ärendet kräver en skriven rapport innan det avslutas (2026-10-24) */
export function kraverRapport(kalla: ArendeKalla, serviceType: string | null | undefined): boolean {
  if (kalla !== 'cases') return true
  return !UTAN_SKRIVEN_RAPPORT.includes(serviceType ?? '')
}

export const RAPPORT_SAKNAS_FEL = 'Skriv rapporten innan ärendet avslutas. Beskriv vad du gjorde.'

/**
 * Avtalsärenden där preparaten inte registreras på ärendet: kontroller
 * (preparat per station), etableringar (preparaten kopplas när stationerna
 * sätts ut), avetableringar, rondering och egenkontroll (2026-12-14).
 */
export const UTAN_PREPARATKRAV = ['inspection', 'establishment', 'decommission', 'rondering_trafikkontoret', 'egenkontroll_trafikkontoret']

/**
 * Ärendet kräver en preparatrad eller krysset Inget preparat använt innan det
 * avslutas (2026-12-14): alla privat- och företagsärenden oavsett tjänst och
 * alla avtalsärenden som inte är stationsbaserade (extrabesök m.fl.).
 */
export function kraverPreparat(kalla: ArendeKalla, serviceType: string | null | undefined): boolean {
  if (kalla !== 'cases') return true
  return !UTAN_PREPARATKRAV.includes(serviceType ?? '')
}

export const PREPARAT_SAKNAS_FEL = 'Registrera använt preparat, eller kryssa i Inget preparat använt.'

/** case_preparations.case_type för ärendekällan */
export function preparatTyp(kalla: ArendeKalla): 'private' | 'business' | 'contract' {
  return kalla === 'private_cases' ? 'private' : kalla === 'business_cases' ? 'business' : 'contract'
}

/**
 * Preparatkravet mot databasens sparade läge: minst en rad i case_preparations
 * eller inget_preparat på ärendet. Tom lista om kravet inte gäller eller är uppfyllt.
 * Avtalsärendets egen tjänstetyp går före den som skickas in.
 */
export async function kontrolleraPreparat(args: {
  caseId: string
  kalla: ArendeKalla
  serviceType?: string | null
}): Promise<AvslutsHinder[]> {
  const { caseId, kalla } = args
  const { data: arende, error } = kalla === 'cases'
    ? await supabase.from('cases').select('inget_preparat, service_type').eq('id', caseId).maybeSingle()
    : await supabase.from(kalla).select('inget_preparat').eq('id', caseId).maybeSingle()
  if (error) throw new Error(`Kunde inte läsa ärendet: ${error.message}`)
  if (!arende) return []
  const rad = arende as { inget_preparat?: boolean | null; service_type?: string | null }
  if (!kraverPreparat(kalla, rad.service_type ?? args.serviceType)) return []
  if (rad.inget_preparat) return []
  const { count, error: radFel } = await supabase
    .from('case_preparations')
    .select('id', { count: 'exact', head: true })
    .eq('case_id', caseId)
    .eq('case_type', preparatTyp(kalla))
  if (radFel) throw new Error(`Kunde inte läsa preparaten: ${radFel.message}`)
  if ((count ?? 0) > 0) return []
  return [{ id: 'preparat-saknas', text: PREPARAT_SAKNAS_FEL, steg: 'foton' }]
}

/** Det ur profilen som styr beskedet nedan (AuthContext Profile) */
export interface AvslutsProfil {
  role?: string | null
  is_admin?: boolean | null
}

const TA_BORT_I_STALLET = ' Ska ärendet inte göras tar du bort det i stället.'

/**
 * Spärr för statusen Avslutat (2026-11-23, alla roller sedan 3.132.15).
 * Kontroller och etableringar avslutas bara den riktiga vägen: Klarmarkera
 * kontrollen (StationInspectionPanel/StationInspectionModule, kräver alla
 * stationer och skriver arbetsrapporten) och Färdig med etablering
 * (useEtableringsflode, kräver Kommentar från tekniker och skriver
 * arbetsrapporten). De vägarna skriver status direkt och går inte via
 * modalens spara, så spärren stoppar bara statusväljaren och spara.
 * Ett ärende som inte ska göras tas bort, det avslutas inte.
 * Beskedet hänvisar till det användaren ser i EditContractCaseModal:
 * stegen bara i nya arbetsvyn, Gå till inspektion i sidfoten för tekniker
 * och admin, Gå till utplacering i sidfoten bara för tekniker.
 * Returnerar beskedet som ska visas, eller null om statusen får väljas.
 */
export function statusAvslutSparr(args: {
  serviceType: string | null | undefined
  profil: AvslutsProfil | null | undefined
  nyArbetsvy: boolean
}): string | null {
  const { serviceType, profil, nyArbetsvy } = args
  const tekniker = profil?.role === 'technician'
  if (serviceType === 'inspection') {
    const sidfotKnapp = tekniker || profil?.role === 'admin' || !!profil?.is_admin
    const vag = nyArbetsvy
      ? 'Klarmarkera kontrollen i steget Arbetet.'
      : sidfotKnapp
        ? 'Tryck Gå till inspektion och sedan Klarmarkera kontrollen.'
        : 'Teknikern avslutar den med Klarmarkera kontrollen.'
    return `Kontrollen avslutas inte med statusen. ${vag}${TA_BORT_I_STALLET}`
  }
  if (serviceType === 'establishment') {
    const vag = nyArbetsvy
      ? 'Tryck Gå till utplacering i steget Arbetet och avsluta med Färdig med etablering.'
      : tekniker
        ? 'Tryck Gå till utplacering och avsluta med Färdig med etablering.'
        : 'Teknikern avslutar den med Färdig med etablering i utplaceringen.'
    return `Etableringen avslutas inte med statusen. ${vag}${TA_BORT_I_STALLET}`
  }
  if (serviceType === 'decommission') {
    const vag = nyArbetsvy
      ? 'Hämta upp stationerna och klarmarkera kontrollen i steget Arbetet.'
      : 'Tryck Gå till avetablering, hämta upp stationerna och klarmarkera kontrollen.'
    return `Avetableringen avslutas inte med statusen. ${vag}${TA_BORT_I_STALLET}`
  }
  return null
}

/**
 * Stationskontrollen (delsystem A): alla kundens stationer ska vara
 * kontrollerade i rundan. Samma regel som klarmarkeringsdialogen i
 * StationInspectionPanel.tsx (tidigare StationInspectionModule.tsx:2634):
 * knappen är avstängd när inspected < total, där total synkas mot kundens
 * faktiska stationsantal (StationInspectionModule.tsx:421-438) och inspected
 * är sessionens räknare inspected_outdoor/indoor_stations.
 */
async function kontrolleraStationer(caseId: string): Promise<AvslutsHinder[]> {
  const { data: session, error } = await supabase
    .from('station_inspection_sessions')
    .select('id, customer_id, inspected_outdoor_stations, inspected_indoor_stations')
    .eq('case_id', caseId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`Kunde inte läsa stationskontrollen: ${error.message}`)
  if (!session) return []

  const [ute, inne] = await Promise.all([
    getOutdoorStationsForCustomer(session.customer_id),
    getIndoorStationsForCustomer(session.customer_id)
  ])
  const totalt = ute.length + inne.length
  const kontrollerade = (session.inspected_outdoor_stations ?? 0) + (session.inspected_indoor_stations ?? 0)
  if (kontrollerade >= totalt) return []
  const kvar = totalt - kontrollerade
  return [{
    id: 'stationer-okontrollerade',
    text: `${kvar} av ${totalt} stationer är inte kontrollerade. Kontrollera alla stationer innan ärendet klarmarkeras.`,
    steg: 'arbete'
  }]
}

/**
 * Avetablering: alla stationer i ärendet (cases.decommission_scope) ska vara
 * upphämtade eller saknade innan ärendet klarmarkeras (Färdig med avetablering).
 */
export async function kontrolleraAvetablering(caseId: string): Promise<AvslutsHinder[]> {
  const { data: arende } = await supabase.from('cases').select('customer_id, decommission_scope').eq('id', caseId).maybeSingle()
  const rad = arende as { customer_id: string | null; decommission_scope: { includes_contract_stations?: boolean; addon_station_ids?: { id: string }[] } | null } | null
  if (!rad?.customer_id) return []
  const scope = rad.decommission_scope ?? {}
  const tillagg = new Set((scope.addon_station_ids ?? []).map((a) => a.id))
  const [ute, inne] = await Promise.all([
    getOutdoorStationsForCustomer(rad.customer_id),
    getIndoorStationsForCustomer(rad.customer_id)
  ])
  const kvar = [...ute, ...inne].filter((s) => {
    const st = s as { id: string; status?: string | null; is_addon?: boolean | null }
    if (st.status && st.status !== 'active' && st.status !== 'damaged') return false
    return st.is_addon === true ? tillagg.has(st.id) : scope.includes_contract_stations === true
  }).length
  if (kvar === 0) return []
  return [{
    id: 'avetablering-kvar',
    text: `${kvar} stationer i avetableringen är inte upphämtade. Hämta upp dem eller markera Saknas innan du klarmarkerar.`,
    steg: 'arbete'
  }]
}

export async function kontrolleraAvslut(args: {
  caseId: string
  kalla: ArendeKalla
  serviceType?: string | null
}): Promise<AvslutsHinder[]> {
  const { caseId, kalla, serviceType } = args
  const hinder: AvslutsHinder[] = []

  const arende = await hamtaArende(caseId, kalla)
  if (!arende) {
    return [{ id: 'arende-saknas', text: 'Ärendet hittades inte.', steg: 'klart' }]
  }

  // 1. Sluttid före start.
  // Källa: EditCaseModal.tsx:1065-1068, EditContractCaseModal.tsx:1202-1205,
  // RonderingCaseModal.tsx:612-615 (sluttidForeStart i utils/besokstid.ts)
  if (sluttidForeStart(arende.start, arende.slut)) {
    // Pekar på Framme, där tiden står i Rondering och Egenkontroll. Avtals- och
    // privatmodalen visar tiden i Alla uppgifter och styr dit på hindrets id.
    hinder.push({ id: 'sluttid-fore-start', text: SLUTTID_FORE_START_FEL, steg: 'framme' })
  }

  // 1b. Rapporten ska vara skriven (inte kontroller, etableringar och egenkontroller).
  // Ärendets egen tjänstetyp går före den som skickas in.
  if (kraverRapport(kalla, arende.serviceType ?? serviceType) && !arende.rapport?.trim()) {
    hinder.push({ id: 'rapport-saknas', text: RAPPORT_SAKNAS_FEL, steg: 'rapport' })
  }

  // 1c. Preparat: minst en preparatrad eller krysset Inget preparat använt (2026-12-14)
  hinder.push(...await kontrolleraPreparat({ caseId, kalla, serviceType: arende.serviceType ?? serviceType }))

  // 2. Stationskontroll: alla stationer kontrollerade (bara avtalsärenden med session)
  if (kalla === 'cases' && (serviceType == null || serviceType === 'inspection')) {
    hinder.push(...await kontrolleraStationer(caseId))
  }
  // 2b. Avetablering: allt i ärendet upphämtat eller saknat
  if (kalla === 'cases' && (arende.serviceType ?? serviceType) === 'decommission') {
    hinder.push(...await kontrolleraAvetablering(caseId))
  }

  // 3. ROT utan fastighetsbeteckning (RUT kräver ingen) (bara privatärenden).
  // Källa: EditCaseModal.tsx:1070-1092 (CaseBillingService.getRotRutItemsMissingFastighet)
  if (kalla === 'private_cases') {
    const saknar = await CaseBillingService.getRotRutItemsMissingFastighet(caseId, 'private')
    if (saknar.length > 0) {
      hinder.push({
        id: 'rotrut-fastighet',
        text: `Fastighetsbeteckning krävs för ROT på: ${saknar.join(', ')}.`,
        steg: 'pris'
      })
    }
  }

  // 4. Rabatt utan motivering (avtalstillägg räknas inte som rabatt, exkluderas i servicen).
  // Källa: EditCaseModal.tsx:1094-1107, EditContractCaseModal.tsx:1207-1219,
  // RonderingCaseModal.tsx:616-629
  const omotiverade = await CaseBillingService.getUnmotivatedDiscountItems(caseId)
  if (omotiverade.length > 0) {
    const namn = omotiverade.map(i => `${i.name} (-${i.discount_percent}%)`).join(', ')
    hinder.push({
      id: 'rabatt-motivering',
      text: `Motivera rabatten på ${namn} under Tjänster & fakturarader.`,
      steg: 'pris'
    })
  }

  // 5. Artikel med kundpris utan koppling till tjänst (faktureras annars aldrig).
  // Källa: EditCaseModal.tsx:1108-1117, EditContractCaseModal.tsx:1220-1229,
  // RonderingCaseModal.tsx:630-639
  const omappade = await CaseBillingService.getUnmappedCustomerPricedArticles(caseId)
  if (omappade.length > 0) {
    hinder.push({
      id: 'kundpris-utan-tjanst',
      text: `${omappade.map(u => `${u.quantity} st ${u.name}`).join(', ')} har kundpris men ingen tjänst att faktureras på. Mappa dem mot en tjänst i prisguiden.`,
      steg: 'pris'
    })
  }

  return hinder
}
