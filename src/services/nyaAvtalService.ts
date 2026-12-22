// src/services/nyaAvtalService.ts
// Sidan Nya avtal: listan, sparade uppgifter och godkännandet.
// Reglerna finns i src/shared/nyaAvtal.ts. Fakturorna skapas med samma motor
// som Planera fakturor (ContractInvoiceGenerator), så rader, moms, märkning och
// skyddet mot dubbletter är desamma.
import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../lib/fetchAllRows'
import {
  arNyttAvtal,
  avtalslangd,
  AVROPSAVTAL,
  felIUppgifter,
  forslag,
  NYA_AVTAL_SIGNERAT_FRAN,
  NYA_AVTAL_SKAPAT_FRAN,
  planeraFakturor,
  slutdatumFor,
  vantarPaGodkannande,
  type AvtalsUppgifter,
  type Beslut,
  type EjSkal,
  type PlaneradFaktura,
} from '../shared/nyaAvtal'
import { comparePremiumSteps, todayLocal, toLocalIsoDate, type PremiumStep } from '../shared/contractPlanner'
import { isOurChainContract } from '../shared/contractSigning'
import type { IndexMode } from '../shared/contractIndexation'
import { ContractIndexService } from './contractIndexService'
import { ContractInvoiceGenerator, summarize, type BillingPlanEntry } from './contractInvoiceGenerator'
import { ContractScopeService } from './contractScopeService'
import { adhocGroupingOf, CustomerBillingService } from './customerBillingService'
import { PaymentTermsService } from './paymentTermsService'
import { PremiumReviewService } from './premiumReviewService'

const AVTAL_KOLUMNER =
  'id, type, status, template_id, oneflow_contract_id, customer_id, company_name, label, display_name, contract_type, signed_at, created_at, created_by_email, ' +
  'contract_start_date, start_date, contract_end_date, contract_length, notice_period_months, billing_frequency, billing_active, annual_value, total_value, ' +
  'index_mode, renewal_mode, terminated_at, billing_anchor_mode, selected_products, price_list_id'

interface AvtalsRad {
  id: string
  type: string | null
  status: string | null
  template_id: string | null
  oneflow_contract_id: string | null
  customer_id: string | null
  company_name: string | null
  label: string | null
  display_name: string | null
  contract_type: string | null
  signed_at: string | null
  created_at: string
  created_by_email: string | null
  contract_start_date: string | null
  start_date: string | null
  contract_end_date: string | null
  contract_length: string | null
  notice_period_months: number | null
  billing_frequency: string | null
  billing_active: boolean | null
  annual_value: number | string | null
  total_value: number | string | null
  index_mode: string | null
  renewal_mode: string | null
  terminated_at: string | null
  billing_anchor_mode: string | null
  selected_products: unknown
  price_list_id: string | null
}

interface KundRad {
  id: string
  company_name: string | null
  site_name: string | null
  customer_number: number | null
  parent_customer_id: string | null
  contract_invoice_mode: string | null
  adhoc_invoice_grouping: string | null
}

/** Avtalets fält före valet Avropsavtal, så att Öppna igen kan lägga tillbaka dem */
type Fore = Pick<AvtalsRad, 'contract_type' | 'label' | 'billing_frequency' | 'annual_value' | 'total_value'>

interface BeslutsRad {
  contract_id: string
  occurred_at: string
  created_by_name: string | null
  metadata: { nya_avtal?: Beslut; uppgifter?: AvtalsUppgifter; skal?: EjSkal; pausad?: boolean; antal?: number; fore?: Fore } | null
}

export interface NyttAvtal {
  avtal: AvtalsRad
  kund: KundRad | null
  /** Kundkortet avtalet visas i (huvudkontoret för en enhet) */
  kundkortId: string | null
  namn: string
  typ: string
  /** Gjort i portalens Skapa avtal */
  franSkapaAvtal: boolean
  /** Dokumentets id när det finns i Oneflow, annars null */
  oneflowId: string | null
  steg: Array<PremiumStep & { id: string }>
  /** Startsteget i premietrappan, annars null */
  startpris: number | null
  antalFakturor: number
  vantar: boolean
  beslut: { typ: Beslut; nar: string; av: string | null; skal: EjSkal | null; pausad: boolean; antal: number | null; fore: Fore | null } | null
  sparade: AvtalsUppgifter | null
}

export const idagIso = (): string => toLocalIsoDate(todayLocal())

/** Bakgrunden som godkännandet jämförs mot, räknad i samma ordning som vyn visar. */
export function rakna(rad: NyttAvtal, u: AvtalsUppgifter, betalningsvillkor: number): PlaneradFaktura[] {
  return planeraFakturor(u, {
    idag: idagIso(),
    betalningsvillkor,
    ovrigaSteg: rad.steg.slice(1),
    renewalMode: rad.avtal.renewal_mode,
  })
}

async function bitar<T>(ids: string[], las: (del: string[]) => Promise<T[]>): Promise<T[]> {
  const ut: T[] = []
  for (let i = 0; i < ids.length; i += 100) ut.push(...(await las(ids.slice(i, i + 100))))
  return ut
}

export class NyaAvtalService {
  static async lista(): Promise<NyttAvtal[]> {
    const alla = await fetchAllRows<AvtalsRad>((fran, till) =>
      supabase
        .from('contracts')
        .select(AVTAL_KOLUMNER)
        .eq('type', 'contract')
        .in('status', ['signed', 'active'])
        .is('terminated_at', null)
        .or(`signed_at.gte.${NYA_AVTAL_SIGNERAT_FRAN},created_at.gte.${NYA_AVTAL_SKAPAT_FRAN},and(signed_at.is.null,created_at.gte.${NYA_AVTAL_SIGNERAT_FRAN})`)
        .order('id')
        .range(fran, till) as unknown as PromiseLike<{ data: AvtalsRad[] | null; error: unknown }>
    )
    const avtal = alla.filter(arNyttAvtal)
    if (avtal.length === 0) return []
    const ids = avtal.map((a) => a.id)
    const kundIds = [...new Set(avtal.map((a) => a.customer_id).filter((v): v is string => !!v))]

    const [fakturor, samlade, steg, beslut, kunder] = await Promise.all([
      bitar(ids, (del) =>
        fetchAllRows<{ contract_id: string }>((fran, till) =>
          supabase.from('invoices').select('id, contract_id').in('contract_id', del).eq('invoice_type', 'contract').eq('contract_invoice_kind', 'premium').neq('status', 'cancelled').order('id').range(fran, till) as unknown as PromiseLike<{ data: { contract_id: string }[] | null; error: unknown }>
        )
      ),
      // Samlad faktura: avtalet syns bara på raderna
      bitar(ids, (del) =>
        fetchAllRows<{ contract_id: string }>((fran, till) =>
          supabase.from('invoice_items').select('id, contract_id, invoices!inner(status, is_consolidated)').in('contract_id', del).eq('invoices.is_consolidated', true).neq('invoices.status', 'cancelled').order('id').range(fran, till) as unknown as PromiseLike<{ data: { contract_id: string }[] | null; error: unknown }>
        )
      ),
      bitar(ids, async (del) => {
        const { data, error } = await supabase.from('contract_premium_events').select('id, contract_id, effective_from, annual_value, event_type, created_at').in('contract_id', del)
        if (error) throw new Error(`Kunde inte läsa priserna: ${error.message}`)
        return (data ?? []) as Array<PremiumStep & { id: string; contract_id: string }>
      }),
      bitar(ids, (del) =>
        fetchAllRows<BeslutsRad>((fran, till) =>
          supabase.from('contract_events').select('id, contract_id, occurred_at, created_by_name, metadata').in('contract_id', del).not('metadata->>nya_avtal', 'is', null).order('occurred_at', { ascending: false }).order('id').range(fran, till) as unknown as PromiseLike<{ data: BeslutsRad[] | null; error: unknown }>
        )
      ),
      bitar(kundIds, async (del) => {
        const { data, error } = await supabase.from('customers').select('id, company_name, site_name, customer_number, parent_customer_id, contract_invoice_mode, adhoc_invoice_grouping').in('id', del)
        if (error) throw new Error(`Kunde inte läsa kunderna: ${error.message}`)
        return (data ?? []) as KundRad[]
      }),
    ])

    const antal = new Map<string, number>()
    for (const f of [...fakturor, ...samlade]) antal.set(f.contract_id, (antal.get(f.contract_id) ?? 0) + 1)
    const kundMap = new Map(kunder.map((k) => [k.id, k]))

    return avtal.map((a) => {
      const kund = a.customer_id ? (kundMap.get(a.customer_id) ?? null) : null
      const egna = steg.filter((s) => s.contract_id === a.id).sort(comparePremiumSteps)
      const senaste = beslut.find((b) => b.contract_id === a.id)
      const m = senaste?.metadata
      const antalFakturor = antal.get(a.id) ?? 0
      return {
        avtal: a,
        kund,
        kundkortId: kund?.parent_customer_id ?? kund?.id ?? null,
        namn: kund?.company_name || kund?.site_name || a.company_name || 'Namn saknas',
        typ: a.display_name || a.label || a.contract_type || 'Avtal',
        franSkapaAvtal: isOurChainContract(a),
        oneflowId: /^\d+$/.test(a.oneflow_contract_id ?? '') ? a.oneflow_contract_id : null,
        steg: egna,
        startpris: egna.length > 0 ? Number(egna[0].annual_value) || null : null,
        antalFakturor,
        vantar: vantarPaGodkannande({ harFakturor: antalFakturor > 0, beslut: m?.nya_avtal ?? null, pausad: a.billing_active === false }),
        beslut: senaste && m?.nya_avtal
          ? { typ: m.nya_avtal, nar: toLocalIsoDate(new Date(senaste.occurred_at)), av: senaste.created_by_name, skal: m.skal ?? null, pausad: !!m.pausad, antal: m.antal ?? null, fore: m.fore ?? null }
          : null,
        sparade: m?.nya_avtal === 'utkast' ? (m.uppgifter ?? null) : null,
      }
    })
  }

  /** Uppgifterna formuläret börjar med: det sparade, annars det avtalet redan säger. */
  static uppgifter(r: NyttAvtal): AvtalsUppgifter {
    return { ...forslag(r.avtal, r.startpris, r.namn, r.kund?.adhoc_invoice_grouping), ...(r.sparade ?? {}) }
  }

  /** Beslutet är tillståndet: till skillnad från logEvent kastas felet om det inte sparas. */
  private static async skrivBeslut(contractId: string, av: string | null, titel: string, detalj: string, metadata: NonNullable<BeslutsRad['metadata']>): Promise<void> {
    const { data: auth } = await supabase.auth.getUser()
    const { error } = await supabase.from('contract_events').insert({
      contract_id: contractId,
      event_type: 'billing',
      title: titel,
      detail: detalj,
      metadata,
      created_by: auth?.user?.id ?? null,
      created_by_name: av,
    })
    if (error) throw new Error(`Kunde inte spara: ${error.message}`)
  }

  /** Sparar uppgifterna utan att avtalet ändras. Nattjobbet ser ingenting förrän avtalet godkänts. */
  static async spara(rad: NyttAvtal, u: AvtalsUppgifter, av: string | null): Promise<void> {
    await this.skrivBeslut(rad.avtal.id, av, 'Uppgifter sparade, avtalet är inte godkänt', 'Sparat under Nya avtal. Inget har ändrats på avtalet.', { nya_avtal: 'utkast', uppgifter: u })
  }

  static async faktureraInte(rad: NyttAvtal, av: string | null): Promise<void> {
    const { data, error } = await supabase.from('contracts').update({ billing_active: false }).eq('id', rad.avtal.id).select('id')
    if (error) throw new Error(`Kunde inte stoppa faktureringen: ${error.message}`)
    if (!data?.length) throw new Error('Avtalet kunde inte ändras (saknar behörighet?)')
    await this.skrivBeslut(rad.avtal.id, av, 'Avtalet ska inte faktureras', 'Valt under Nya avtal. Inga avtalsfakturor skapas.', { nya_avtal: 'ej', skal: 'inte_alls', pausad: true })
  }

  /** Kundraden visar avtalstypen när kunden bara har ett avtal. */
  private static async speglaTyp(kundId: string, typ: string | null): Promise<void> {
    const { count, error } = await supabase
      .from('contracts')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', kundId)
      .eq('type', 'contract')
      .in('status', ['signed', 'active'])
    if (error) throw new Error(`Kunde inte läsa kundens avtal: ${error.message}`)
    if (count !== 1) return
    const { error: fel } = await supabase.from('customers').update({ contract_type: typ }).eq('id', kundId)
    if (fel) throw new Error(`Kunde inte spara avtalstypen på kunden: ${fel.message}`)
  }

  /**
   * Godkänner avtalet som avropsavtal: samma form som portalens övriga avrop.
   * Typen Avropsavtal utan årspremie och intervall styr sedan bokning,
   * tilläggsstationer och kundkort, och jobben faktureras från ärendena efter
   * avtalets prislista. Inga avtalsfakturor skapas.
   */
  static async godkannAvrop(rad: NyttAvtal, u: AvtalsUppgifter, av: string | null, prislistor: Array<{ id: string; name: string }>): Promise<void> {
    const fel = felIUppgifter(u, idagIso())
    if (fel) throw new Error(fel)
    const id = rad.avtal.id
    if (!rad.avtal.customer_id || !rad.kund) throw new Error('Avtalet saknar kund')
    const nu = (await this.lista()).find((r) => r.avtal.id === id)
    if (!nu) throw new Error('Avtalet är uppsagt eller borttaget. Ladda om sidan.')
    if (!nu.vantar) throw new Error('Avtalet är redan hanterat. Ladda om sidan.')
    if (nu.steg.length > 0) throw new Error('Avtalet har en årspremie i portalen och kan inte bli ett avropsavtal här.')

    const { data, error } = await supabase
      .from('contracts')
      .update({
        // Allt på avtalet i en skrivning, så att ett avbrott inte lämnar ett halvt avrop
        contract_type: AVROPSAVTAL,
        label: AVROPSAVTAL,
        price_list_id: u.prislista,
        annual_value: null,
        total_value: null,
        billing_frequency: null,
        billing_frequency_needs_check: false,
        billing_active: true,
        contract_start_date: u.start,
        start_date: u.start,
        contract_end_date: slutdatumFor(u),
        contract_length: avtalslangd(u),
        notice_period_months: u.uppsagningManader,
      })
      .eq('id', id)
      .select('id')
    if (error) throw new Error(`Kunde inte spara avtalet: ${error.message}`)
    if (!data?.length) throw new Error('Avtalet kunde inte sparas (saknar behörighet?)')

    // Raden som bar årspremien för den tidigare avtalstypen hör inte hemma på ett avrop
    const { error: radFel } = await supabase
      .from('case_billing_items')
      .update({ status: 'cancelled' })
      .eq('case_id', id)
      .eq('case_type', 'contract')
      .eq('is_premium_carrier', true)
      .neq('status', 'cancelled')
    if (radFel) throw new Error(`Kunde inte ta bort premieraden: ${radFel.message}`)

    if (adhocGroupingOf(nu.kund?.adhoc_invoice_grouping) !== u.arendefaktura) {
      await CustomerBillingService.setAdhocGrouping(rad.avtal.customer_id, u.arendefaktura)
    }
    const namn = u.kundnamn.trim()
    if (!rad.kund.customer_number && namn !== (rad.kund.company_name ?? '')) {
      const { data: k, error: kFel } = await supabase.from('customers').update({ company_name: namn }).eq('id', rad.kund.id).select('id')
      if (kFel || !k?.length) throw new Error(`Kunde inte spara kundens namn: ${kFel?.message ?? 'saknar behörighet?'}`)
    }
    await this.speglaTyp(rad.avtal.customer_id, AVROPSAVTAL)
    await ContractScopeService.resyncCustomerRow(rad.avtal.customer_id)

    const { contract_type, label, billing_frequency, annual_value, total_value } = nu.avtal
    await this.skrivBeslut(
      id,
      av,
      'Avropsavtal godkänt',
      `Ingen årspremie. Jobben faktureras ${u.arendefaktura === 'monthly_batch' ? 'samlat per månad' : 'per ärende'} efter prislistan ${prislistor.find((l) => l.id === u.prislista)?.name ?? 'på avtalet'}.`,
      { nya_avtal: 'ej', skal: 'per_jobb', pausad: false, fore: { contract_type, label, billing_frequency, annual_value, total_value } }
    )
  }

  /** Tar tillbaka "Ska inte faktureras": avtalet hamnar i listan igen. */
  static async oppnaIgen(rad: NyttAvtal, av: string | null): Promise<void> {
    if (rad.beslut?.pausad) {
      const { data, error } = await supabase.from('contracts').update({ billing_active: true }).eq('id', rad.avtal.id).select('id')
      if (error || !data?.length) throw new Error(`Kunde inte öppna avtalet: ${error?.message ?? 'saknar behörighet?'}`)
    }
    if (rad.beslut?.fore) {
      const { data, error } = await supabase.from('contracts').update(rad.beslut.fore).eq('id', rad.avtal.id).select('id')
      if (error || !data?.length) throw new Error(`Kunde inte öppna avtalet: ${error?.message ?? 'saknar behörighet?'}`)
      if (rad.avtal.customer_id) {
        await this.speglaTyp(rad.avtal.customer_id, rad.beslut.fore.contract_type)
        await ContractScopeService.resyncCustomerRow(rad.avtal.customer_id)
      }
    }
    await this.skrivBeslut(rad.avtal.id, av, 'Avtalet väntar på godkännande igen', 'Öppnat igen under Nya avtal.', { nya_avtal: 'oppnad' })
  }

  /**
   * Godkänner avtalet: uppgifterna skrivs på avtalet och fakturorna skapas.
   * Planen räknas om av fakturamotorn efter skrivningen och jämförs med det
   * användaren såg. Skiljer de sig skapas ingenting. Går något fel ligger
   * avtalet kvar i listan och kan godkännas igen, perioder som redan fått en
   * faktura hoppas över.
   */
  static async godkann(
    rad: NyttAvtal,
    u: AvtalsUppgifter,
    visade: PlaneradFaktura[],
    vem: { profilId: string | null; namn: string | null; arAdmin: boolean }
  ): Promise<{ antal: number }> {
    if (u.form !== 'premie') throw new Error('Avtalet är valt som avropsavtal')
    const fel = felIUppgifter(u, idagIso())
    if (fel) throw new Error(fel)
    const id = rad.avtal.id
    if (!rad.avtal.customer_id || !rad.kund) throw new Error('Avtalet saknar kund')
    const pris = Math.round(u.pris as number)
    const slut = slutdatumFor(u)

    // Någon annan kan ha hunnit före
    const nu = (await this.lista()).find((r) => r.avtal.id === id)
    if (!nu) throw new Error('Avtalet är uppsagt eller borttaget. Ladda om sidan.')
    if (!nu.vantar) throw new Error('Avtalet är redan hanterat. Ladda om sidan.')

    if (rad.kund.contract_invoice_mode === 'consolidated') {
      const { count, error } = await supabase
        .from('contracts')
        .select('id', { count: 'exact', head: true })
        .eq('customer_id', rad.avtal.customer_id)
        .eq('type', 'contract')
        .in('status', ['signed', 'active'])
        .neq('id', id)
      if (error) throw new Error(`Kunde inte läsa kundens avtal: ${error.message}`)
      if ((count ?? 0) > 0) throw new Error('Kunden har samlad faktura för flera avtal. Planera fakturorna i kundkortet i stället.')
    }

    const start = nu.steg[0]
    const prisAndrat = !!start && Math.round(Number(start.annual_value)) !== pris
    if (prisAndrat && !vem.arAdmin) throw new Error('Bara administratörer kan ändra ett pris som redan finns på avtalet.')

    // 1. Avtalets uppgifter
    const { data: skriven, error: avtalsFel } = await supabase
      .from('contracts')
      .update({
        contract_start_date: u.start,
        start_date: u.start,
        contract_end_date: slut,
        contract_length: avtalslangd(u),
        notice_period_months: u.uppsagningManader,
        billing_frequency: u.intervall,
        billing_anchor_month: Number(u.start.slice(5, 7)),
        billing_active: true,
        billing_frequency_needs_check: false,
        ...(typeof u.bindning === 'number' ? { total_contract_value: Math.round((pris * u.bindning) / 12) } : {}),
      })
      .eq('id', id)
      .select('id')
    if (avtalsFel) throw new Error(`Kunde inte spara avtalet: ${avtalsFel.message}`)
    if (!skriven?.length) throw new Error('Avtalet kunde inte sparas (saknar behörighet?)')

    // Avtalsåret räknas från startdagen. Ny kontroll när dagen eller läget ändrats.
    if (nu.avtal.billing_anchor_mode !== 'start_day' || nu.avtal.contract_start_date !== u.start) {
      await ContractScopeService.setBillingAnchorMode(id, 'start_day', 'Startdatumet stämt av mot det signerade avtalet under Nya avtal')
    }

    // 2. Priset: startsteget i premietrappan
    if (!start) {
      const { error } = await supabase.from('contract_premium_events').insert({
        contract_id: id, effective_from: u.start, annual_value: pris, event_type: 'start', source: 'karta', note: 'Godkänt under Nya avtal',
      })
      if (error) throw new Error(`Kunde inte spara priset: ${error.message}`)
    } else if (vem.arAdmin && (prisAndrat || start.effective_from !== u.start)) {
      const { data, error } = await supabase.from('contract_premium_events').update({ annual_value: pris, effective_from: u.start }).eq('id', start.id).select('id')
      if (error || !data?.length) throw new Error(`Kunde inte spara priset: ${error?.message ?? 'saknar behörighet?'}`)
    }
    if ((nu.avtal.index_mode ?? null) !== u.prisjustering) {
      await ContractIndexService.saveSettings(id, { index_mode: u.prisjustering as IndexMode | null })
    }

    // 3. Kunden. Har kunden ett kundnummer gäller namnet i Fortnox.
    const namn = u.kundnamn.trim()
    if (!rad.kund.customer_number && namn !== (rad.kund.company_name ?? '')) {
      const { data, error } = await supabase.from('customers').update({ company_name: namn }).eq('id', rad.kund.id).select('id')
      if (error || !data?.length) throw new Error(`Kunde inte spara kundens namn: ${error?.message ?? 'saknar behörighet?'}`)
    }
    await ContractScopeService.resyncCustomerRow(rad.avtal.customer_id)
    await PremiumReviewService.confirmPremium(id, vem.profilId, vem.namn)

    // 4. Fakturorna, ur samma plan som Planera fakturor
    const skapa = visade.filter((f) => f.med)
    const plan = await ContractInvoiceGenerator.planForContract(id)
    const lediga = plan.entries.filter((e) => (e.kind ?? 'premium') === 'premium' && e.planned && (e.action === 'create' || e.action === 'uncovered'))
    const poster: BillingPlanEntry[] = []
    for (const f of skapa) {
      const e = lediga.find((x) => x.planned!.periodStart === f.periodStart && x.planned!.periodEnd === f.periodSlut)
      if (!e || Math.abs(e.planned!.subtotal - f.belopp) >= 0.5) {
        throw new Error(
          `Uppgifterna är sparade men inga fakturor skapades: perioden från ${f.periodStart} blev ${e ? `${e.planned!.subtotal.toLocaleString('sv-SE')} kr` : 'upptagen av en annan faktura'} i stället för ${f.belopp.toLocaleString('sv-SE')} kr. Öppna avtalet igen och kontrollera.`
        )
      }
      poster.push({ ...e, action: 'create', planned: { ...e.planned!, isHistorical: false, invoiceDate: f.fakturadatum, dueDate: f.forfallodag } })
    }
    const nyaPerioder = lediga.filter((e) => e.action === 'create').length
    if (nyaPerioder !== skapa.filter((f) => !f.passerad).length) {
      throw new Error('Uppgifterna är sparade men inga fakturor skapades: antalet perioder stämmer inte med det som visades. Öppna avtalet igen och kontrollera.')
    }
    let antal = 0
    if (poster.length > 0) {
      const r = await ContractInvoiceGenerator.apply({ ...plan, entries: poster, summary: summarize(poster) })
      antal = r.createdIds.length
      if (antal !== poster.length) throw new Error(`Bara ${antal} av ${poster.length} fakturor skapades. Kontrollera under Fakturering.`)
    }

    await this.skrivBeslut(
      id,
      vem.namn,
      'Nytt avtal godkänt',
      antal > 0
        ? `${antal} ${antal === 1 ? 'faktura skapad' : 'fakturor skapade'}, den första ${skapa[0].fakturadatum}. Årspremie ${pris.toLocaleString('sv-SE')} kr.`
        : `Årspremie ${pris.toLocaleString('sv-SE')} kr. Avtalet löper tills vidare, fakturorna skapas automatiskt.`,
      { nya_avtal: 'godkant', antal }
    )
    return { antal }
  }

  static betalningsvillkor(): Promise<number> {
    return PaymentTermsService.getDays('contract')
  }
}
