// api/_lib/fortnoxFakturaSkapare.ts
// Kundkort 3, etapp 3 (ändrad 2026-12-21): Fortnox-fakturor som skickats direkt i Fortnox för
// kunder i portalen blir vanliga portalfakturor. Regeln är den rena funktionen i
// src/shared/fortnoxFakturaSkapare.ts. Här bor läsningen (spegeln, kunder, avtal, fakturor) och
// skrivningen (invoices + invoice_items, sedan status, saldo och förfallodag från Fortnox med
// samma regel som webhooken, src/shared/fortnoxInvoiceSync.ts).
//
// Används av scripts/fortnox/skapa-portalfakturor.mjs (torrkörning och körning, laddas med jiti)
// och av api/cron/fortnox-skapa-portalfakturor.ts (nattsteg, inte schemalagt förrän Christian sagt ja).
// Bara GET i Fortnox. Inga kundnamn i loggar eller rapporter, bara kundnummer och customer_id.

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  byggAlla,
  skaSkrivas,
  type AvtalIn,
  type Forslag,
  type KundIn,
  type PortalAvtalsfaktura,
  type PortalOriginal,
  type SpegelFaktura,
  type Underlag,
} from '../../src/shared/fortnoxFakturaSkapare'
import {
  decideFortnoxInvoiceSync,
  fortnoxCreditReference,
  fortnoxMirrorFields,
  type FortnoxInvoiceSnapshot,
} from '../../src/shared/fortnoxInvoiceSync'
import type { FortnoxLasare } from './fortnoxFakturaspegel'

const SIDA = 1000

/** Läser alla rader med range() (PostgREST klipper annars tyst vid 1 000). */
async function allaRader<T>(
  hamta: (fran: number, till: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const ut: T[] = []
  for (let fran = 0; ; fran += SIDA) {
    const { data, error } = await hamta(fran, fran + SIDA - 1)
    if (error) throw new Error(error.message)
    ut.push(...(data ?? []))
    if (!data || data.length < SIDA) break
  }
  return ut
}

const tal = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

interface InvoiceRad extends PortalOriginal {
  id: string
  customer_id: string | null
  fortnox_document_number: string | null
  is_historical: boolean | null
}

function tillSpegel(r: Record<string, unknown>): SpegelFaktura {
  const rader = Array.isArray(r.rader) ? (r.rader as Record<string, unknown>[]) : []
  return {
    dokumentnummer: tal(r.dokumentnummer),
    fakturadatum: String(r.fakturadatum),
    kundnummer: String(r.kundnummer),
    netto: tal(r.netto),
    totalt: tal(r.totalt),
    moms: tal(r.moms),
    kredit: r.kredit === true,
    makulerad: r.makulerad === true,
    kreditreferens: r.kreditreferens == null ? null : tal(r.kreditreferens),
    ert_ordernummer: (r.ert_ordernummer as string | null) ?? null,
    anmarkning: (r.anmarkning as string | null) ?? null,
    rader: rader.map((x) => ({
      beskrivning: String(x.beskrivning ?? ''),
      artikelnummer: x.artikelnummer == null ? null : String(x.artikelnummer),
      antal: x.antal == null ? null : tal(x.antal),
      a_pris: x.a_pris == null ? null : tal(x.a_pris),
      totalt: x.totalt == null ? null : tal(x.totalt),
      husarbete: x.husarbete === true,
      konto: x.konto == null ? null : String(x.konto),
    })),
    fakturatyp: (r.fakturatyp as string | null) ?? null,
    avtalsreferens: r.avtalsreferens == null ? null : tal(r.avtalsreferens),
    skattereduktion: (r.skattereduktion as string | null) ?? null,
  }
}

/** Fortnox-nummer som en portalfaktura redan bär: fortnox_document_number, F-nummer eller bara siffror. */
function nummerFor(i: Pick<InvoiceRad, 'fortnox_document_number' | 'invoice_number'>): string[] {
  const ut: string[] = []
  if (i.fortnox_document_number) ut.push(String(i.fortnox_document_number))
  const nr = i.invoice_number ?? ''
  if (nr.startsWith('F-')) ut.push(nr.slice(2))
  else if (/^\d+$/.test(nr)) ut.push(nr)
  return ut
}

export interface Lasresultat {
  underlag: Underlag
  /** Spegelns datum (senaste körning), för rapporten */
  spegelHamtad: string | null
}

/** Läser allt som behövs för förslagen. Bara SELECT. */
export async function lasUnderlag(supabase: SupabaseClient): Promise<Lasresultat> {
  type KundRad = KundIn & {
    oneflow_contract_id: string | null
    annual_value: number | string | null
    contract_start_date: string | null
    contract_end_date: string | null
    effective_end_date: string | null
    terminated_at: string | null
    billing_frequency: string | null
    billing_anchor_month: number | null
  }
  const kunder = await allaRader<KundRad>((a, b) =>
    supabase
      .from('customers')
      .select('id, customer_number, parent_customer_id, company_name, organization_number, billing_email, contact_email, contact_phone, billing_address, contact_address, oneflow_contract_id, annual_value, contract_start_date, contract_end_date, effective_end_date, terminated_at, billing_frequency, billing_anchor_month')
      .not('customer_number', 'is', null)
      .order('id')
      .range(a, b)
  )
  const kundPerNummer = new Map<string, KundIn>()
  for (const k of kunder) kundPerNummer.set(String(k.customer_number), k)

  const spegelRader = await allaRader<Record<string, unknown>>((a, b) =>
    supabase.from('fortnox_fakturor').select('*').order('dokumentnummer').range(a, b)
  )
  const spegel = spegelRader.map(tillSpegel)

  const fakturor = await allaRader<InvoiceRad>((a, b) =>
    supabase
      .from('invoices')
      .select('id, customer_id, invoice_number, status, invoice_type, contract_invoice_kind, contract_id, billing_period_start, billing_period_end, fortnox_document_number, is_historical')
      .order('id')
      .range(a, b)
  )
  const portalPerNummer = new Map<string, PortalOriginal>()
  for (const i of fakturor) for (const n of nummerFor(i)) portalPerNummer.set(n, i)

  const saknade = spegel.filter(
    (f) => !f.makulerad && kundPerNummer.has(f.kundnummer) && !portalPerNummer.has(String(f.dokumentnummer))
  )

  // Avtal: kundens egna och huvudkontorets som täcker enheten
  const kundIds = new Set<string>()
  const foraldrar = new Set<string>()
  for (const f of saknade) {
    const k = kundPerNummer.get(f.kundnummer) as KundIn
    kundIds.add(k.id)
    if (k.parent_customer_id) foraldrar.add(k.parent_customer_id)
  }
  const agare = [...new Set([...kundIds, ...foraldrar])]
  type AvtalRad = AvtalIn & { covers_all_sites: boolean | null; type: string | null }
  const avtal: AvtalRad[] = []
  for (let i = 0; i < agare.length; i += 200) {
    const del = agare.slice(i, i + 200)
    const rader = await allaRader<AvtalRad>((a, b) =>
      supabase
        .from('contracts')
        .select('id, customer_id, status, type, template_id, oneflow_contract_id, contract_start_date, start_date, contract_end_date, effective_end_date, terminated_at, billing_frequency, billing_anchor_month, billing_anchor_mode, annual_value, covers_all_sites')
        .in('customer_id', del)
        .eq('type', 'contract')
        .order('id')
        .range(a, b)
    )
    avtal.push(...rader)
  }
  const enheter = [...kundIds].filter((id) => kunder.find((k) => k.id === id)?.parent_customer_id)
  const omfattning: { contract_id: string; customer_id: string }[] = []
  for (let i = 0; i < enheter.length; i += 200) {
    const rader = await allaRader<{ contract_id: string; customer_id: string }>((a, b) =>
      supabase.from('contract_sites').select('contract_id, customer_id').in('customer_id', enheter.slice(i, i + 200)).order('id').range(a, b)
    )
    omfattning.push(...rader)
  }

  // Avtal som kan bära en faktura (samma statusar som ContractService.getActiveContracts plus avslutade)
  const BARANDE = new Set(['active', 'overdue', 'signed', 'ended'])
  const avtalPerKund = new Map<string, AvtalIn[]>()
  const syntetiska = new Set<string>()
  for (const id of kundIds) {
    const k = kunder.find((x) => x.id === id) as KundRad
    const egna = avtal.filter((c) => c.customer_id === id)
    const viaHk = k.parent_customer_id
      ? avtal.filter(
          (c) =>
            c.customer_id === k.parent_customer_id &&
            (c.covers_all_sites || omfattning.some((o) => o.contract_id === c.id && o.customer_id === id))
        )
      : []
    const lista: AvtalIn[] = [...egna, ...viaHk]
    // Inget bärande avtal i avtalslistan: avtalet på kundraden (som buildSyntheticContract)
    const harAvtalsdata = !!k.oneflow_contract_id || tal(k.annual_value) > 0 || !!k.contract_start_date
    if (!lista.some((c) => BARANDE.has(c.status ?? '')) && harAvtalsdata) {
      lista.push({
        id: `synth-${id}`,
        customer_id: id,
        status: k.terminated_at ? 'ended' : 'active',
        template_id: 'synthetic',
        oneflow_contract_id: k.oneflow_contract_id,
        contract_start_date: k.contract_start_date,
        start_date: k.contract_start_date,
        contract_end_date: k.contract_end_date,
        effective_end_date: k.effective_end_date,
        terminated_at: k.terminated_at,
        billing_frequency: k.billing_frequency,
        billing_anchor_month: k.billing_anchor_month,
        billing_anchor_mode: null,
        annual_value: k.annual_value == null ? null : tal(k.annual_value),
        syntetiskt: true,
      })
      syntetiska.add(id)
    }
    avtalPerKund.set(id, lista)
  }

  const avtalIds = new Set(avtal.map((c) => c.id))
  // Avtalsfakturor utan contract_id hör till kundradens avtal (synth-<kund>)
  const avtalFor = (i: InvoiceRad): string | null =>
    i.contract_id ?? (i.customer_id && syntetiska.has(i.customer_id) ? `synth-${i.customer_id}` : null)
  const avtalsfakturor: PortalAvtalsfaktura[] = fakturor
    .filter((i) => {
      const c = avtalFor(i)
      return i.invoice_type === 'contract' && i.status !== 'cancelled' && !!c && (avtalIds.has(c) || c.startsWith('synth-'))
    })
    .map((i) => ({
      id: i.id,
      invoice_number: i.invoice_number,
      contract_id: avtalFor(i),
      status: i.status,
      billing_period_start: i.billing_period_start,
      billing_period_end: i.billing_period_end,
      is_historical: i.is_historical,
      fortnox_document_number: i.fortnox_document_number,
      contract_invoice_kind: i.contract_invoice_kind,
    }))

  const { data: lage } = await supabase.from('fortnox_fakturaspegel_lage').select('senaste_korning').eq('id', 1).maybeSingle()

  return {
    underlag: {
      saknade,
      spegel: spegel.map((s) => ({ dokumentnummer: s.dokumentnummer, netto: s.netto, kreditreferens: s.kreditreferens, kredit: s.kredit, makulerad: s.makulerad })),
      kundPerNummer,
      avtalPerKund,
      avtalsfakturor,
      portalPerNummer,
    },
    spegelHamtad: (lage?.senaste_korning as string | null) ?? null,
  }
}

/** Läser underlaget och bygger förslagen. Skriver ingenting. */
export async function foreslaPortalfakturor(supabase: SupabaseClient): Promise<{ forslag: Forslag[]; spegelHamtad: string | null }> {
  const { underlag, spegelHamtad } = await lasUnderlag(supabase)
  return { forslag: byggAlla(underlag), spegelHamtad }
}

// ---------------------------------------------------------------------------
// Fortnox-läget (bara GET)
// ---------------------------------------------------------------------------

export interface FortnoxLage {
  referens: string | null
  status: string | null
  balanceDue: number | null
  dueDate: string | null
  beslut: ReturnType<typeof decideFortnoxInvoiceSync>
}

/** Hämtar fakturan i Fortnox och räknar status som webhooken gör. */
export async function hamtaFortnoxLage(lasare: FortnoxLasare, dokumentnummer: number): Promise<FortnoxLage | null> {
  const svar = await lasare.hamta<{ Invoice?: FortnoxInvoiceSnapshot & { YourReference?: string | null } }>(
    `invoices/${encodeURIComponent(String(dokumentnummer))}`
  )
  const inv = svar.Invoice
  if (!inv) return null
  let creditInvoiceTotal: number | null = null
  const ref = fortnoxCreditReference(inv)
  if (ref) {
    try {
      const k = await lasare.hamta<{ Invoice?: { Total?: number | string } }>(`invoices/${encodeURIComponent(ref)}`)
      const t = Number(k.Invoice?.Total)
      creditInvoiceTotal = Number.isFinite(t) ? t : null
    } catch {
      creditInvoiceTotal = null
    }
  }
  const beslut = decideFortnoxInvoiceSync(inv, { creditInvoiceTotal })
  return { referens: inv.YourReference ?? null, status: beslut.status, balanceDue: beslut.balanceDue, dueDate: beslut.dueDate, beslut }
}

// ---------------------------------------------------------------------------
// Skrivning (bara efter Christians ja)
// ---------------------------------------------------------------------------

export interface Skrivresultat {
  dokumentnummer: number
  utfall: 'skapad' | 'finns_redan' | 'hoppad' | 'fel'
  invoice_id?: string
  invoice_number?: string | null
  status?: string | null
  fel?: string
}

/**
 * Skapar portalfakturorna. Bara förslag med åtgärd 'skapa' och utan hög osäkerhet
 * (medOsakra: true tar med dem). Varje faktura: kontroll att numret inte redan finns,
 * Fortnox-läget (märkning, saldo, förfallodag), insert av fakturan som 'sent' och raderna,
 * sedan status som webhooken sätter den (så att triggrarna för betald och makulerad går
 * som för portalens egna fakturor).
 */
export async function skrivPortalfakturor(
  supabase: SupabaseClient,
  forslag: Forslag[],
  opts: { lasare: FortnoxLasare; medOsakra?: boolean; logg?: (rad: string) => void }
): Promise<Skrivresultat[]> {
  const ut: Skrivresultat[] = []
  const nu = new Date().toISOString()
  for (const f of forslag) {
    if (!skaSkrivas(f, { medOsakra: opts.medOsakra }) || !f.invoice) {
      ut.push({ dokumentnummer: f.dokumentnummer, utfall: 'hoppad' })
      continue
    }
    const nr = String(f.dokumentnummer)
    try {
      const { data: finns, error: finnsFel } = await supabase
        .from('invoices')
        .select('id')
        .or(`fortnox_document_number.eq.${nr},invoice_number.eq.F-${nr},invoice_number.eq.${nr}`)
        .limit(1)
      if (finnsFel) throw new Error(finnsFel.message)
      if (finns && finns.length > 0) {
        ut.push({ dokumentnummer: f.dokumentnummer, utfall: 'finns_redan', invoice_id: finns[0].id })
        continue
      }

      const lage = await hamtaFortnoxLage(opts.lasare, f.dokumentnummer)
      const insert: Record<string, unknown> = {
        ...f.invoice,
        invoice_marking: f.invoice.invoice_marking ?? lage?.referens?.trim() ?? null,
        created_from_fortnox_at: nu,
      }
      if (lage) Object.assign(insert, fortnoxMirrorFields(lage.beslut))

      const { data: inv, error } = await supabase.from('invoices').insert(insert).select('id, invoice_number').single()
      if (error || !inv) throw new Error(error?.message ?? 'Ingen rad tillbaka')

      const rader = f.items.map((r) => ({ ...r, invoice_id: inv.id }))
      const { error: radFel } = await supabase.from('invoice_items').insert(rader)
      if (radFel) {
        // Fakturan utan rader är fel: ta bort raden som just skapades
        await supabase.from('invoices').delete().eq('id', inv.id)
        throw new Error(`Rader: ${radFel.message}`)
      }

      // Status som webhooken: bara framåt, skyddslistan som där
      let status: string = f.invoice.status
      const mal = lage?.beslut.status ?? null
      if (lage && mal && mal !== status && !lage.beslut.protectedStatuses.includes(status)) {
        const upd: Record<string, unknown> = { status: mal }
        if (mal === 'paid') upd.paid_at = lage.beslut.timestamp
        else if (mal === 'overdue') upd.overdue_at = lage.beslut.timestamp
        if (lage.beslut.rotRutCustomerPaid) upd.overdue_at = null
        const { error: stFel } = await supabase.from('invoices').update(upd).eq('id', inv.id)
        if (stFel) throw new Error(`Status: ${stFel.message}`)
        status = mal
      }
      ut.push({ dokumentnummer: f.dokumentnummer, utfall: 'skapad', invoice_id: inv.id, invoice_number: inv.invoice_number, status })
      opts.logg?.(`${nr} -> ${inv.invoice_number} (${status})`)
    } catch (err) {
      const fel = err instanceof Error ? err.message : String(err)
      ut.push({ dokumentnummer: f.dokumentnummer, utfall: 'fel', fel })
      opts.logg?.(`${nr}: ${fel}`)
    }
  }
  return ut
}
