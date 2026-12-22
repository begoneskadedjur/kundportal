// api/_lib/avtalsavstamning.ts
// Läser underlaget till avstämningen av avtalsfaktureringen och kör reglerna i
// src/shared/avtalsavstamning.ts. Bara läsning. Används av mejlet
// (api/cron/avtalsavstamning.ts) och sidan Avstämning (api/avtalsavstamning.ts).
import type { SupabaseClient } from '@supabase/supabase-js'
import { BEVAKADE_JOBB, stamAvAvtal, type AvstamningAvtal, type AvstamningFaktura, type AvstamningFortnox, type AvstamningJobb, type AvstamningKund, type Avvikelse } from '../../src/shared/avtalsavstamning'
import type { PremiumStep } from '../../src/shared/contractPlanner'
import type { Beslut } from '../../src/shared/nyaAvtal'

export interface Avstamning {
  avvikelser: Avvikelse[]
  /** Markerade som klara av en människa, med kommentaren */
  hanterade: Array<Avvikelse & { av: string | null; nar: string; kommentar: string | null }>
  avtal: number
  aldrePerioder: number
  fortnoxLast: string | null
}

const svenskDag = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

// Supabase svarar med högst 1 000 rader: alltid i sidor, alltid sorterat
async function alla<T>(namn: string, sida: (fran: number, till: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const ut: T[] = []
  for (let fran = 0; ; fran += 1000) {
    const { data, error } = await sida(fran, fran + 999)
    if (error) throw new Error(`Kunde inte läsa ${namn}: ${error.message}`)
    const rader = (data ?? []) as T[]
    ut.push(...rader)
    if (rader.length < 1000) return ut
  }
}

type FakturaRad = Omit<AvstamningFaktura, 'radAvtal' | 'datum' | 'subtotal'> & { subtotal: number | string; created_at: string; invoice_items: Array<{ contract_id: string | null }> | null }
type HandelseRad = { contract_id: string; occurred_at: string; created_by_name: string | null; metadata: { nya_avtal?: Beslut; avstamning_klar?: string; avstamning_oppen?: string; kommentar?: string } | null }

export async function lasAvstamning(db: SupabaseClient, nu = new Date()): Promise<Avstamning> {
  const jobbFran = new Date(nu.getTime() - 4 * 86400000).toISOString()
  const [avtal, kunder, steg, fakturor, fortnox, lage, jobb, handelser] = await Promise.all([
    alla<AvstamningAvtal>('avtalen', (a, b) => db.from('contracts').select('id, type, status, customer_id, company_name, organization_number, template_id, oneflow_contract_id, terminated_at, effective_end_date, signed_at, created_at, contract_start_date, start_date, contract_end_date, contract_length, notice_period_months, billing_frequency, billing_active, billing_anchor_month, billing_anchor_mode, annual_value, total_value, index_mode, renewal_mode, contract_type, label, price_list_id').eq('type', 'contract').in('status', ['signed', 'active']).order('id').range(a, b)),
    alla<AvstamningKund>('kunderna', (a, b) => db.from('customers').select('id, company_name, site_name, organization_number, customer_number, parent_customer_id').order('id').range(a, b)),
    alla<PremiumStep & { contract_id: string }>('priserna', (a, b) => db.from('contract_premium_events').select('contract_id, effective_from, annual_value, event_type, created_at').order('effective_from').order('id').range(a, b)),
    alla<FakturaRad>('fakturorna', (a, b) => db.from('invoices').select('id, invoice_number, invoice_type, status, customer_id, customer_name, contract_id, contract_invoice_kind, is_consolidated, is_historical, billing_period_start, billing_period_end, subtotal, total_amount, rot_rut_fortnox_amount, created_at, sent_at, fortnox_document_number, invoice_items(contract_id)').neq('status', 'cancelled').order('id').range(a, b)),
    alla<AvstamningFortnox>('Fortnox-spegeln', (a, b) => db.from('fortnox_fakturor').select('dokumentnummer, fakturadatum, kundnummer, netto, totalt, makulerad, kredit').order('dokumentnummer').range(a, b)),
    db.from('fortnox_fakturaspegel_lage').select('vattenstampel').eq('id', 1).maybeSingle(),
    alla<AvstamningJobb>('nattjobben', (a, b) => db.from('cron_runs').select('id, job_name, status, started_at, finished_at, error_message').in('job_name', Object.keys(BEVAKADE_JOBB)).gte('started_at', jobbFran).order('started_at').order('id').range(a, b)),
    alla<HandelseRad>('besluten', (a, b) => db.from('contract_events').select('id, contract_id, occurred_at, created_by_name, metadata').or('metadata->>nya_avtal.not.is.null,metadata->>avstamning_klar.not.is.null,metadata->>avstamning_oppen.not.is.null').order('occurred_at').order('id').range(a, b)),
  ])
  if (lage.error) throw new Error(`Kunde inte läsa Fortnox-spegelns läge: ${lage.error.message}`)
  const fortnoxLast = (lage.data as { vattenstampel?: string | null } | null)?.vattenstampel ?? null

  const beslut = new Map<string, Beslut>()
  const klara = new Map<string, HandelseRad>()
  for (const h of handelser) {
    if (h.metadata?.nya_avtal) beslut.set(h.contract_id, h.metadata.nya_avtal)
    if (h.metadata?.avstamning_klar) klara.set(h.metadata.avstamning_klar, h)
    if (h.metadata?.avstamning_oppen) klara.delete(h.metadata.avstamning_oppen)
  }

  const r = stamAvAvtal({
    idag: svenskDag(nu),
    nu,
    avtal,
    kunder,
    steg,
    fakturor: fakturor.map(({ invoice_items, created_at, subtotal, ...f }) => ({
      ...f,
      subtotal: Number(subtotal) || 0,
      total_amount: Number(f.total_amount) || 0,
      datum: svenskDag(new Date(created_at)),
      radAvtal: [...new Set((invoice_items ?? []).map((x) => x.contract_id).filter((v): v is string => !!v))],
    })),
    fortnox: fortnox.map((f) => ({ ...f, netto: Number(f.netto) || 0, totalt: Number(f.totalt) || 0 })),
    fortnoxLast,
    jobb,
    beslut,
  })
  return {
    avvikelser: r.avvikelser.filter((a) => !klara.has(a.nyckel)),
    hanterade: r.avvikelser.filter((a) => klara.has(a.nyckel)).map((a) => {
      const h = klara.get(a.nyckel)!
      return { ...a, av: h.created_by_name, nar: svenskDag(new Date(h.occurred_at)), kommentar: h.metadata?.kommentar ?? null }
    }),
    avtal: r.avtal,
    aldrePerioder: r.aldrePerioder,
    fortnoxLast,
  }
}
