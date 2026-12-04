// src/services/manadensKontrollerService.ts
// Datahämtning för sidan Månadens kontroller (admin och koordinator).
// Räkningen ligger i manadensKontrollerLogik.ts.
//
// Tre frågor mot station_inspection_sessions för vald månad, deduperade på id:
//   1. öppna (scheduled, in_progress) med scheduled_at före månadens slut,
//      så att försenade från tidigare månader kommer med
//   2. scheduled_at i månaden, alla statusar utom cancelled
//   3. utförda med completed_at i månaden
// Månadens gränser är svensk midnatt med uttrycklig offset (svenskMidnatt).
// Alla frågor går via fetchAllRows: det finns över 900 öppna kontroller och
// PostgREST klipper tyst vid 1 000 rader.

import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../lib/fetchAllRows'
import { EquipmentService } from './equipmentService'
import { TechnicianEquipmentService } from './technicianEquipmentService'
import { ortUrAdress, svenskMidnatt } from './teknikerDagService'
import { flyttaManad, tillKontroll, type Kontroll, type KontrollRadata, type TeknikerIn } from './manadensKontrollerLogik'

const SELECT = `
  id, status, technician_id, scheduled_at, scheduled_end, completed_at,
  total_outdoor_stations, total_indoor_stations,
  inspected_outdoor_stations, inspected_indoor_stations,
  customer_id, recurring_schedule_id,
  kund:customers!customer_id(company_name, site_name, contact_address, is_test_customer),
  arende:cases!case_id(id, case_number, status, primary_technician_id, scheduled_start, scheduled_end),
  schema:recurring_schedules!recurring_schedule_id(frequency)
`

type Rad = Omit<KontrollRadata, 'frekvens'> & { schema: { frequency: string | null } | null }

export interface SaknarSchemaKund {
  customerId: string
  kund: string
  ort: string
  stationer: number
}

export class ManadensKontrollerService {
  /** Kontrollerna som hör till månaden ("ÅÅÅÅ-MM"), testkunder kvar (logiken tar bort dem) */
  static async hamtaKontroller(manad: string): Promise<Kontroll[]> {
    const start = svenskMidnatt(`${manad}-01`)
    const slut = svenskMidnatt(`${flyttaManad(manad, 1)}-01`)
    const tabell = () => supabase.from('station_inspection_sessions').select(SELECT)

    const [oppna, planerade, utforda] = await Promise.all([
      fetchAllRows<Rad>((from, to) => tabell()
        .in('status', ['scheduled', 'in_progress'])
        .not('scheduled_at', 'is', null)
        .lt('scheduled_at', slut)
        .order('scheduled_at', { ascending: true }).order('id', { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: Rad[] | null; error: unknown }>),
      fetchAllRows<Rad>((from, to) => tabell()
        .neq('status', 'cancelled')
        .gte('scheduled_at', start)
        .lt('scheduled_at', slut)
        .order('scheduled_at', { ascending: true }).order('id', { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: Rad[] | null; error: unknown }>),
      fetchAllRows<Rad>((from, to) => tabell()
        .eq('status', 'completed')
        .gte('completed_at', start)
        .lt('completed_at', slut)
        .order('completed_at', { ascending: true }).order('id', { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: Rad[] | null; error: unknown }>),
    ])

    const perId = new Map<string, Kontroll>()
    for (const r of [...oppna, ...planerade, ...utforda]) {
      if (perId.has(r.id)) continue
      const { schema, ...rest } = r
      perId.set(r.id, tillKontroll({ ...rest, frekvens: schema?.frequency ?? null }))
    }
    return Array.from(perId.values())
  }

  /** Alla tekniker (även inaktiva, för namnen på gamla kontroller) */
  static async hamtaTekniker(): Promise<TeknikerIn[]> {
    const { data, error } = await supabase.from('technicians').select('id, name, role, is_active').order('name')
    if (error) throw error
    return (data || []).map(t => ({ id: t.id, namn: t.name, roll: t.role, aktiv: !!t.is_active }))
  }

  /**
   * Kunder med stationer men utan aktivt återkommande schema, testkunder
   * borträknade. Samma urval som teknikerns Saknar schema, men för alla kunder.
   */
  static async hamtaSaknarSchema(): Promise<SaknarSchemaKund[]> {
    const [kunder, test] = await Promise.all([
      // scope 'all' räknar kundens alla stationer, tekniker-id:t filtrerar inget
      EquipmentService.getCustomerStationSummaries('', 'all'),
      supabase.from('customers').select('id').eq('is_test_customer', true),
    ])
    if (test.error) throw test.error
    const testIds = new Set((test.data || []).map(c => c.id))
    const aktuella = kunder.filter(k => !testIds.has(k.customer_id))

    // I block, så att adressen till PostgREST inte blir för lång
    const ids = aktuella.map(k => k.customer_id)
    const medSchema = new Set<string>()
    for (let i = 0; i < ids.length; i += 100) {
      const block = await TechnicianEquipmentService.getActiveScheduleCustomerIds(ids.slice(i, i + 100))
      block.forEach(id => medSchema.add(id))
    }

    return aktuella
      .filter(k => !medSchema.has(k.customer_id))
      .map(k => ({
        customerId: k.customer_id,
        kund: k.customer_name,
        ort: k.customer_address ? ortUrAdress(k.customer_address) : '',
        stationer: k.outdoor_count + k.indoor_count,
      }))
      .sort((a, b) => a.kund.localeCompare(b.kund, 'sv'))
  }

  /** Kundens aktiva återkommande schema, för knappen Schema när kontrollen saknar schema-id */
  static async aktivtSchemaFor(customerId: string): Promise<string | null> {
    const { data, error } = await supabase
      .from('recurring_schedules')
      .select('id')
      .eq('customer_id', customerId)
      .eq('status', 'active')
      .order('id', { ascending: true })
      .limit(1)
    if (error) throw error
    return data && data.length > 0 ? data[0].id : null
  }

  /** Ärendet som koordinatorns schema hämtar det, inför modalen */
  static async hamtaArende(caseId: string) {
    const { data, error } = await supabase.from('cases').select(`
      *, customer:customers(
        company_name, contact_address, contact_person, contact_phone,
        contact_email, billing_email, billing_address,
        organization_number, parent_customer_id, site_name, is_multisite
      ),
      contract:contracts!cases_contract_id_fkey(
        id, address_label, contact_address, oneflow_contract_id
      )
    `).eq('id', caseId).single()
    if (error) throw error
    return data
  }
}
