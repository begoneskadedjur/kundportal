// src/services/etableringService.ts
// Skapar ett etableringsärende (cases, service_type 'establishment', status Bokad).
// Samma kod används av koordinatorns Skapa ärende (CreateCaseModal, grenen
// 'establishment') och av teknikerns Etablering i Skapa-arket, så att de två
// vägarna inte kan glida isär.
//
// Tjänsten Etableringskostnad sparas som ärendets service_id. Fakturaraden
// skapas av tjänsteväljaren (CaseServiceSelector) när ärendet öppnas, med 0 kr
// och "Ingår i avtalet" när ärendet har ett avtal. Inga rader kopieras från
// avtalet (beslut 2026-09-04).

import { supabase } from '../lib/supabase'

/** Tjänstegruppen Övrigt */
export const OVRIGT_SERVICE_GROUP_ID = '43bda891-8b72-4d19-8dcd-5573ba71d84b'
/** Tjänsten Etableringskostnad (förvald på etableringar) */
export const ETABLERINGSKOSTNAD_SERVICE_ID = '6ecc383d-c9e9-41d0-9940-232c841a9ede'

export interface EtableringIn {
  caseNumber: string
  /** Kundraden ärendet skrivs på. Multisite: enheten. */
  customerId: string
  /** Multisite: enheten, annars null */
  siteId: string | null
  /** Sparat avtal (aldrig synth-rader). Null: databasen sätter enhetens enda avtal. */
  contractId: string | null
  /** Avtalsdelen enheten ligger i, bara när den hör till contractId */
  contractPartId?: string | null
  description: string | null
  /** ISO-sträng med svensk offset (toLocalISOStringWithOffset) */
  scheduledStart: string
  scheduledEnd: string
  primaryTechnicianId: string | null
  primaryTechnicianName: string | null
  secondaryTechnicianId: string | null
  tertiaryTechnicianId: string | null
  /** Sparas bara när de skickas med */
  secondaryTechnicianName?: string | null
  tertiaryTechnicianName?: string | null
  createdByTechnicianId?: string | null
  createdByTechnicianName?: string | null
  contactPerson: string | null
  contactEmail: string | null
  contactPhone: string | null
  address: string | null
  serviceId: string | null
  sendBookingConfirmation: boolean
  invoiceMarking: string | null
  workOrderNumber: string | null
  workObject: string | null
  roomNumber: string | null
}

/**
 * Skapar etableringsärendet och returnerar dess id. Databasfel kastas som de
 * är, så att anroparen kan känna igen t.ex. betalningsspärr (isPaymentBlockError).
 */
export async function skapaEtablering(inp: EtableringIn): Promise<{ id: string }> {
  const { data, error } = await supabase.from('cases').insert([{
    customer_id: inp.customerId,
    contract_id: inp.contractId ?? null,
    ...(inp.contractPartId ? { contract_part_id: inp.contractPartId } : {}),
    site_id: inp.siteId,
    title: inp.caseNumber,
    description: inp.description,
    status: 'Bokad',
    service_type: 'establishment' as const,
    scheduled_start: inp.scheduledStart,
    scheduled_end: inp.scheduledEnd,
    primary_technician_id: inp.primaryTechnicianId,
    primary_technician_name: inp.primaryTechnicianName,
    secondary_technician_id: inp.secondaryTechnicianId,
    tertiary_technician_id: inp.tertiaryTechnicianId,
    ...(inp.secondaryTechnicianName !== undefined ? { secondary_technician_name: inp.secondaryTechnicianName } : {}),
    ...(inp.tertiaryTechnicianName !== undefined ? { tertiary_technician_name: inp.tertiaryTechnicianName } : {}),
    ...(inp.createdByTechnicianId !== undefined ? { created_by_technician_id: inp.createdByTechnicianId } : {}),
    ...(inp.createdByTechnicianName !== undefined ? { created_by_technician_name: inp.createdByTechnicianName } : {}),
    contact_person: inp.contactPerson,
    contact_email: inp.contactEmail,
    contact_phone: inp.contactPhone,
    address: inp.address ? { formatted_address: inp.address } : null,
    case_number: inp.caseNumber,
    service_id: inp.serviceId,
    send_booking_confirmation: inp.sendBookingConfirmation,
    invoice_marking: inp.invoiceMarking,
    // Ärendemärkning: etableringar omfattas av samma krav som avtalsärenden
    work_order_number: inp.workOrderNumber,
    work_object: inp.workObject,
    room_number: inp.roomNumber,
  }]).select('id').single()
  if (error) throw error
  return { id: (data as { id: string }).id }
}

/**
 * Enhetens platsansvarig som kontakt, samma källa som koordinatorns Skapa
 * ärende (multisite_user_roles + get_user_metadata). Null när ingen finns
 * eller när uppgifterna inte går att läsa.
 */
export async function hamtaPlatsansvarig(siteId: string): Promise<{ namn: string | null; telefon: string | null; epost: string | null } | null> {
  try {
    const { data: roller, error } = await supabase
      .from('multisite_user_roles')
      .select('user_id')
      .eq('role_type', 'platsansvarig')
      .eq('is_active', true)
      .contains('site_ids', [siteId])
      .limit(1)
    if (error || !roller || roller.length === 0) return null
    const userId = (roller[0] as { user_id: string }).user_id
    const { data: userData, error: rpcError } = await supabase.rpc('get_user_metadata', { user_id: userId })
    if (rpcError || !userData) return null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const u = userData as any
    return {
      namn: u?.raw_user_meta_data?.name || u?.raw_user_meta_data?.display_name || null,
      telefon: u?.raw_user_meta_data?.phone || u?.phone || null,
      epost: u?.email || null,
    }
  } catch {
    return null
  }
}

/**
 * Notis till dem som har "Ny etablering från en tekniker" påslagen (normalt
 * koordinatorerna). Fel stoppar aldrig etableringen.
 */
export async function notifieraNyEtablering(p: {
  caseId: string
  caseNumber: string
  kund: string
  tekniker: string
  start: Date
  slut: Date
  kollegor: string[]
  skapareProfilId: string | null
}): Promise<void> {
  try {
    const { data: mottagare } = await supabase.rpc('notis_mottagare', { p_type: 'establishment_created' })
    const dag = p.start.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Stockholm' })
    const tid = (d: Date) => d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' })
    const med = p.kollegor.length > 0 ? ` · med ${p.kollegor.join(' och ')}` : ''
    const preview = `Skapad av ${p.tekniker} · ${dag} ${tid(p.start)}–${tid(p.slut)}${med}`
    for (const recipientId of ((mottagare ?? []) as string[]).filter(id => id !== p.skapareProfilId)) {
      await supabase.rpc('skapa_notis', {
        p_type: 'establishment_created',
        p_recipient_id: recipientId,
        p_title: `Ny etablering: ${p.kund}`,
        p_preview: preview,
        p_case_id: p.caseId,
        p_case_type: 'contract',
        p_case_title: p.caseNumber,
      })
    }
  } catch (e) {
    console.error('Notis om ny etablering kunde inte skapas:', e)
  }
}
