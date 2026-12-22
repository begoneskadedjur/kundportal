// src/shared/nyaAvtal.ts
// Nya avtal att godkänna (Christian 2026-12-22). Ren modul, inga DB-anrop.
//
// Avtal som signerats direkt i Oneflow eller lagts upp för hand saknar uppgift
// om hur de faktureras. De listas på sidan Nya avtal tills någon stämt av dem
// mot det signerade dokumentet. Godkännandet skapar fakturorna för hela
// bindningstiden, därefter förnyar nattjobbet avtalet ett år i taget.
//
// Beslutet sparas som en händelse på avtalet (contract_events, metadata.nya_avtal):
//   utkast   uppgifterna sparade, inget har ändrats på avtalet
//   godkant  fakturorna skapade
//   ej       inga avtalsfakturor (metadata.skal: per_jobb = avropsavtal | inte_alls)
//   oppnad   ett "ej" som tagits tillbaka
// Senaste händelsen gäller.

import {
  addDaysIso,
  addMonthsIso,
  computePlannedPeriods,
  DEFAULT_INVOICE_LEAD_DAYS,
  DEFAULT_NOTICE_MONTHS,
  lastNoticeDay,
  parseLocalDate,
  toLocalIsoDate,
  type PremiumStep,
} from './contractPlanner'
import { isAvropContractType } from './billingFrequencyDefault'
import type { IndexMode } from './contractIndexation'

/** Avtal signerade före datumet är redan genomgångna (premien bekräftas sedan 2026-10-28). */
export const NYA_AVTAL_SIGNERAT_FRAN = '2026-10-28'
/** Dagen sidan kom: allt som läggs upp därefter visas, oavsett signeringsdatum. */
export const NYA_AVTAL_SKAPAT_FRAN = '2026-12-22'

export type Intervall = 'annual' | 'semi_annual' | 'quarterly' | 'monthly'
export const INTERVALL: ReadonlyArray<{ varde: Intervall; text: string }> = [
  { varde: 'annual', text: 'Årsvis' },
  { varde: 'semi_annual', text: 'Halvårsvis' },
  { varde: 'quarterly', text: 'Kvartalsvis' },
  { varde: 'monthly', text: 'Månadsvis' },
]

export type Beslut = 'utkast' | 'godkant' | 'ej' | 'oppnad'
export type EjSkal = 'per_jobb' | 'inte_alls'

/** Bindningstiden: antal månader, tills vidare eller ett slutdatum som inte är jämnt. */
export type Bindning = number | 'tillsvidare' | 'datum'

/** Avropsavtal: jobben faktureras från ärendena, ingen årspremie och inga avtalsfakturor. */
export type Avtalsform = 'premie' | 'avrop'
export const AVROPSAVTAL = 'Avropsavtal'

export interface AvtalsUppgifter {
  form: Avtalsform
  /** Bara avropsavtal: prislistan jobben prissätts efter */
  prislista: string | null
  /** Bara avropsavtal: hur kundens avslutade ärenden faktureras */
  arendefaktura: 'per_case' | 'monthly_batch'
  kundnamn: string
  start: string
  bindning: Bindning
  /** Bara när bindning är 'datum' */
  slutdatum: string
  uppsagningManader: number
  /** Årspremie exkl. moms */
  pris: number | null
  intervall: Intervall
  /** Fakturadatum för första fakturan; tomt = förslaget */
  forsta: string
  prisjustering: IndexMode | null
  /** Periodstarter som redan börjat och som inte ska få någon faktura här */
  hoppaOver: string[]
}

export interface AvtalsKalla {
  type?: string | null
  status?: string | null
  template_id?: string | null
  oneflow_contract_id?: string | null
  terminated_at?: string | null
  signed_at?: string | null
  created_at?: string | null
  contract_start_date?: string | null
  start_date?: string | null
  contract_end_date?: string | null
  contract_length?: string | null
  notice_period_months?: number | null
  billing_frequency?: string | null
  billing_active?: boolean | null
  annual_value?: number | string | null
  total_value?: number | string | null
  index_mode?: string | null
  renewal_mode?: string | null
  contract_type?: string | null
  label?: string | null
  price_list_id?: string | null
}

const dag = (v: string | null | undefined): string => (v ?? '').slice(0, 10)
export const giltigtDatum = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && toLocalIsoDate(parseLocalDate(v)) === v

/** Hör avtalet hemma på sidan (i någon av listorna)? */
export function arNyttAvtal(c: AvtalsKalla): boolean {
  if (c.type !== 'contract' || !['signed', 'active'].includes(c.status ?? '')) return false
  if (c.terminated_at) return false
  if (c.template_id === 'imported' || (c.oneflow_contract_id ?? '').startsWith('imported-')) return false
  const skapat = dag(c.created_at)
  return (dag(c.signed_at) || skapat) >= NYA_AVTAL_SIGNERAT_FRAN || skapat >= NYA_AVTAL_SKAPAT_FRAN
}

/** Ska avtalet godkännas? Annars ligger det under Klara. */
export function vantarPaGodkannande(input: { harFakturor: boolean; beslut: Beslut | null; pausad: boolean }): boolean {
  if (input.beslut === 'ej' || input.beslut === 'godkant') return false
  if (input.harFakturor) return false
  // Pausad fakturering är ett aktivt val i kundkortet
  return !input.pausad
}

function manaderMellan(start: string, slut: string): number | null {
  const [sy, sm] = start.split('-').map(Number)
  const [ey, em] = slut.split('-').map(Number)
  const n = (ey - sy) * 12 + (em - sm)
  return n > 0 && addMonthsIso(start, n) === slut ? n : null
}

function manaderUrText(text: string | null | undefined): number | null {
  const ar = /(\d+)\s*år/i.exec(text ?? '')
  if (ar) return Number(ar[1]) * 12
  const man = /(\d+)\s*mån/i.exec(text ?? '')
  return man ? Number(man[1]) : null
}

/** Uppgifterna som fylls i från början: det avtalet redan säger, annars standard. */
export function forslag(c: AvtalsKalla, startpris: number | null, kundnamn: string, arendefaktura?: string | null): AvtalsUppgifter {
  const start = dag(c.contract_start_date) || dag(c.start_date)
  const slut = dag(c.contract_end_date)
  let bindning: Bindning = 'tillsvidare'
  let slutdatum = ''
  if (slut && start) {
    const n = manaderMellan(start, slut)
    bindning = n ?? 'datum'
    if (n == null) slutdatum = slut
  } else {
    bindning = manaderUrText(c.contract_length) ?? 'tillsvidare'
  }
  const pris = startpris ?? (Number(c.annual_value) || Number(c.total_value) || null)
  const intervall = INTERVALL.some((i) => i.varde === c.billing_frequency) ? (c.billing_frequency as Intervall) : 'annual'
  return {
    form: !startpris && (isAvropContractType(c.contract_type) || isAvropContractType(c.label)) ? 'avrop' : 'premie',
    prislista: c.price_list_id ?? null,
    arendefaktura: arendefaktura === 'monthly_batch' ? 'monthly_batch' : 'per_case',
    kundnamn,
    start,
    bindning,
    slutdatum,
    uppsagningManader: c.notice_period_months ?? DEFAULT_NOTICE_MONTHS,
    pris,
    intervall,
    forsta: '',
    prisjustering: (c.index_mode as IndexMode | null | undefined) ?? 'aki',
    hoppaOver: [],
  }
}

interface OneflowKolumn { key?: string; label?: string | null; enabled?: boolean }
interface OneflowPris { amount?: { amount?: string | number | null } | null }
interface OneflowGrupp {
  products?: Array<{ price_1?: OneflowPris | null; price_2?: OneflowPris | null; quantity?: { amount?: number | string | null } | null }>
  configuration?: { columns?: OneflowKolumn[] } | null
}

/**
 * Den andra summan i avtalets pristabell, när den inte stämmer med priset som
 * portalen räknat fram. Oneflow-mallarna är olika: "Per enhet" och "Pris totalt"
 * (SI STO 2026-12-22: 3 190 kr per enhet, 12 760 kr totalt) eller "Service" och
 * "Material", och portalen läser bara en kolumn. null = inget att välja mellan.
 */
export function annanSummaIAvtalet(grupper: unknown, pris: number | null): { belopp: number; text: string } | null {
  if (!Array.isArray(grupper)) return null
  let forsta = 0
  let andra = 0
  let etikett = ''
  for (const g of grupper as OneflowGrupp[]) {
    const kol = (k: string) => (g?.configuration?.columns ?? []).find((c) => c.key === k && c.enabled)
    if (!kol('price_1') || !kol('price_2')) return null
    etikett = kol('price_2')?.label?.trim() || 'Pris 2'
    for (const p of g.products ?? []) {
      const antal = Number(p.quantity?.amount ?? 1) || 0
      forsta += (Number(p.price_1?.amount?.amount) || 0) * antal
      andra += (Number(p.price_2?.amount?.amount) || 0) * antal
    }
  }
  if (forsta <= 0 || andra <= 0) return null
  const ar = /total/i.test(etikett)
  const belopp = Math.round(ar ? andra : forsta + andra)
  if (Math.abs(belopp - (pris ?? 0)) < 1) return null
  return { belopp, text: ar ? `"${etikett}"` : 'båda priskolumnerna tillsammans' }
}

/** Avtalets slutdatum enligt uppgifterna; null = tills vidare. */
export function slutdatumFor(u: AvtalsUppgifter): string | null {
  if (u.bindning === 'tillsvidare') return null
  if (u.bindning === 'datum') return u.slutdatum || null
  return addMonthsIso(u.start, u.bindning)
}

export function bindningText(b: Bindning): string {
  if (b === 'tillsvidare') return 'Tills vidare'
  if (b === 'datum') return 'Till ett visst datum'
  return b % 12 === 0 ? `${b / 12} år` : `${b} månader`
}

/** Texten som sparas i contracts.contract_length. */
export function avtalslangd(u: AvtalsUppgifter): string {
  return u.bindning === 'datum' ? `Till ${u.slutdatum}` : bindningText(u.bindning)
}

/** Vad som saknas innan fakturorna kan räknas, eller null. */
export function felIUppgifter(u: AvtalsUppgifter, idag: string): string | null {
  if (!u.kundnamn.trim()) return 'Fyll i kundens namn.'
  if (!giltigtDatum(u.start)) return 'Fyll i dagen avtalet börjar gälla.'
  if (u.bindning === 'datum' && (!giltigtDatum(u.slutdatum) || u.slutdatum <= u.start)) return 'Fyll i ett slutdatum efter startdatumet.'
  if (u.form === 'avrop') return u.prislista ? null : 'Välj prislistan som jobben faktureras efter.'
  if (!u.pris || u.pris <= 0) return 'Fyll i årspremien.'
  if (u.forsta && !giltigtDatum(u.forsta)) return 'Fyll i datumet för första fakturan.'
  if (u.forsta && u.forsta < idag) return 'Första fakturan kan inte ha ett datum som har passerat.'
  return null
}

export interface PlaneradFaktura {
  periodStart: string
  periodSlut: string
  belopp: number
  fakturadatum: string
  forfallodag: string
  /** Periodens startmånad har passerat: kontrolleras mot Fortnox innan den skapas */
  passerad: boolean
  /** Skapas vid godkännandet */
  med: boolean
}

/**
 * Fakturorna som godkännandet skapar. Samma beräkning som Planera fakturor och
 * nattjobbet (computePlannedPeriods, exakt avtalsdag, nuvarande bindningstid).
 * Passerade perioder hoppas annars över av planeraren; här får de dagens datum
 * så att ett avtal som godkänns sent inte tappar sitt första år.
 */
export function planeraFakturor(
  u: AvtalsUppgifter,
  opts: { idag: string; betalningsvillkor: number; ovrigaSteg?: PremiumStep[]; renewalMode?: string | null }
): PlaneradFaktura[] {
  if (u.form === 'avrop' || felIUppgifter(u, opts.idag)) return []
  const perioder = computePlannedPeriods(
    {
      annual_value: u.pris,
      contract_start_date: u.start,
      contract_end_date: slutdatumFor(u),
      terminated_at: null,
      billing_frequency: u.intervall,
      billing_anchor_month: Number(u.start.slice(5, 7)),
      billing_active: true,
      notice_period_months: u.uppsagningManader,
      renewal_mode: opts.renewalMode ?? 'rolling',
      billing_anchor_mode: 'start_day',
    },
    {
      steps: [{ effective_from: u.start, annual_value: u.pris as number, event_type: 'start' }, ...(opts.ovrigaSteg ?? [])],
      paymentTermsDays: opts.betalningsvillkor,
      today: opts.idag,
      window: 'binding',
    }
  )
  let forstaSatt = false
  return perioder.map((p) => {
    const med = !p.isHistorical || !u.hoppaOver.includes(p.periodStart)
    let datum = p.isHistorical || p.invoiceDate < opts.idag ? opts.idag : p.invoiceDate
    if (med && !forstaSatt) {
      forstaSatt = true
      if (u.forsta) datum = u.forsta
    }
    return {
      periodStart: p.periodStart,
      periodSlut: p.periodEnd,
      belopp: p.subtotal,
      fakturadatum: datum,
      forfallodag: addDaysIso(datum, opts.betalningsvillkor),
      passerad: p.isHistorical,
      med,
    }
  })
}

/** Dagen första fakturan normalt går: ledtiden före start, månadsvis på startdagen. */
export function normaltForstaDatum(start: string, intervall: Intervall): string {
  return intervall === 'monthly' ? start : addDaysIso(start, -DEFAULT_INVOICE_LEAD_DAYS)
}

/** Sista dag att säga upp inför bindningstidens slut; null när avtalet löper tills vidare. */
export function sistaUppsagningsdag(u: AvtalsUppgifter): string | null {
  const slut = slutdatumFor(u)
  return slut ? lastNoticeDay(slut, u.uppsagningManader) : null
}
