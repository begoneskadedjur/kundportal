// api/_lib/fortnoxFakturaspegel.ts
// Spegel av alla Fortnox-fakturor i tabellen fortnox_fakturor (sidan Försäljning och marknad).
// Används av nattjobbet api/cron/fortnox-fakturaspegel.ts och av engångsskriptet
// scripts/fortnox/backfill-fakturaspegel.mjs (laddas med jiti), så båda kör samma kod.
//
// Bara läsning i Fortnox. Listan (/3/invoices) saknar Net och rader, så detaljerna hämtas en och en,
// men bara för fakturor som är nya eller ändrade (lastmodified) eller som begärts med ?fran.
// Fortnox tillåter 25 anrop per 5 sekunder: minst 220 ms mellan anropen.
// Inga kundnamn eller adresser sparas, bara kundnumret.

import type { SupabaseClient } from '@supabase/supabase-js'

const FORTNOX_API = 'https://api.fortnox.se/3'
const SIDSTORLEK = 500
const MIN_PAUS_MS = 220
const SPARA_I_OMGANGAR = 100

/** Första dagen med fakturor i Fortnox-API:et. Inget före går att hämta. */
export const FORTNOX_HISTORIK_START = '2026-02-02'

export interface FortnoxFakturaILista {
  DocumentNumber: string | number
  InvoiceDate?: string
  Cancelled?: boolean
}

interface FortnoxListsvar {
  Invoices?: FortnoxFakturaILista[]
  MetaInformation?: { '@TotalPages'?: number; '@TotalResources'?: number }
}

export interface FortnoxFakturarad {
  Description?: string | null
  ArticleNumber?: string | null
  DeliveredQuantity?: string | number | null
  Price?: string | number | null
  Total?: string | number | null
  HouseWork?: boolean | null
  AccountNumber?: string | number | null
}

export interface FortnoxFaktura {
  DocumentNumber: string | number
  InvoiceDate: string
  CustomerNumber: string | number
  Net?: string | number | null
  Total?: string | number | null
  TotalVAT?: string | number | null
  Credit?: boolean | string | null
  CreditInvoiceReference?: string | number | null
  Cancelled?: boolean | null
  YourOrderNumber?: string | null
  Remarks?: string | null
  InvoiceRows?: FortnoxFakturarad[] | null
  InvoiceType?: string | null
  ContractReference?: string | number | null
  TaxReductionType?: string | null
}

export interface Spegelrad {
  dokumentnummer: number
  fakturadatum: string
  kundnummer: string
  netto: number
  totalt: number
  moms: number
  kredit: boolean
  makulerad: boolean
  kreditreferens: number | null
  ert_ordernummer: string | null
  anmarkning: string | null
  rader: {
    beskrivning: string
    artikelnummer: string | null
    antal: number | null
    a_pris: number | null
    totalt: number | null
    husarbete: boolean
    konto: string | null
  }[]
  fakturatyp: string | null
  avtalsreferens: number | null
  skattereduktion: string | null
}

export interface Spegelresultat {
  fran: string | null
  sedan: string | null
  listade: number
  hamtade: number
  nya: number
  andrade: number
  oforandrade: number
  anrop: number
  klar: boolean
  /** Satt när tidsgränsen nåddes: fortsätt med ?fran=<nasta_fran>. */
  nasta_fran: string | null
}

const tal = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const referens = (v: unknown): number | null => {
  const n = tal(v)
  return n && n > 0 ? n : null
}

/** Hälsningsfrasen och allt efter den sparas inte (samma klipp som i avstämningen). */
export function klippAnmarkning(remarks: string | null | undefined): string | null {
  const s = String(remarks ?? '').split(/Med v.nlig h.lsning/i)[0]
  return s === '' ? null : s
}

export function tillSpegelrad(f: FortnoxFaktura): Spegelrad {
  return {
    dokumentnummer: Number(f.DocumentNumber),
    fakturadatum: f.InvoiceDate,
    kundnummer: String(f.CustomerNumber),
    netto: tal(f.Net) ?? 0,
    totalt: tal(f.Total) ?? 0,
    moms: tal(f.TotalVAT) ?? 0,
    kredit: f.Credit === true || f.Credit === 'true',
    makulerad: f.Cancelled === true,
    kreditreferens: referens(f.CreditInvoiceReference),
    ert_ordernummer: f.YourOrderNumber ? String(f.YourOrderNumber) : null,
    anmarkning: klippAnmarkning(f.Remarks),
    rader: (f.InvoiceRows ?? []).map((r) => ({
      beskrivning: r.Description ?? '',
      artikelnummer: r.ArticleNumber ? String(r.ArticleNumber) : null,
      antal: tal(r.DeliveredQuantity),
      a_pris: tal(r.Price),
      totalt: tal(r.Total),
      husarbete: r.HouseWork === true,
      konto: r.AccountNumber ? String(r.AccountNumber) : null,
    })),
    fakturatyp: f.InvoiceType ?? null,
    avtalsreferens: referens(f.ContractReference),
    skattereduktion: f.TaxReductionType ?? null,
  }
}

/** Fortnox lastmodified vill ha svensk lokal tid utan sekunder (som formatFortnoxTimestamp i fortnoxCustomerMirror.ts). */
export function fortnoxTid(d: Date): string {
  const delar = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d)
  const del = (t: string) => delar.find((p) => p.type === t)?.value ?? '00'
  return `${del('year')}-${del('month')}-${del('day')} ${del('hour')}:${del('minute')}`
}

const vanta = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Fortnox-läsare med takt (25 anrop per 5 s) och omförsök vid 429. */
export function skapaFortnoxLasare(token: string) {
  let senast = 0
  let anrop = 0
  async function hamta<T>(sokvag: string): Promise<T> {
    for (let forsok = 0; forsok < 6; forsok++) {
      const kvar = senast + MIN_PAUS_MS - Date.now()
      if (kvar > 0) await vanta(kvar)
      senast = Date.now()
      anrop++
      const svar = await fetch(`${FORTNOX_API}/${sokvag}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      if (svar.status === 429) {
        await vanta(5000)
        continue
      }
      if (!svar.ok) {
        const text = await svar.text().catch(() => '')
        throw new Error(`Fortnox ${sokvag} svarade ${svar.status}: ${text.slice(0, 200)}`)
      }
      return (await svar.json()) as T
    }
    throw new Error(`Fortnox ${sokvag}: för många anrop (429) trots omförsök`)
  }
  return { hamta, antalAnrop: () => anrop }
}

export type FortnoxLasare = ReturnType<typeof skapaFortnoxLasare>

/** Fakturalistan, antingen från ett fakturadatum (fromdate) eller ändrade sedan en tidpunkt (lastmodified). */
export async function listaFakturor(
  lasare: FortnoxLasare,
  urval: { fran?: string; sedan?: Date },
): Promise<FortnoxFakturaILista[]> {
  const ut: FortnoxFakturaILista[] = []
  for (let sida = 1; ; sida++) {
    const p = new URLSearchParams({ limit: String(SIDSTORLEK), page: String(sida) })
    if (urval.fran) p.set('fromdate', urval.fran)
    if (urval.sedan) p.set('lastmodified', fortnoxTid(urval.sedan))
    const svar = await lasare.hamta<FortnoxListsvar>(`invoices?${p.toString()}`)
    ut.push(...(svar.Invoices ?? []))
    if (sida >= (svar.MetaInformation?.['@TotalPages'] ?? 1)) break
  }
  return ut
}

/**
 * Hämtar detaljer för listans fakturor och sparar dem via fortnox_fakturor_spara().
 * Ordning: fakturadatum och dokumentnummer stigande, så att nasta_fran pekar rätt om tidsgränsen nås.
 */
export async function speglaFakturor(opts: {
  supabase: SupabaseClient
  token: string
  fran?: string
  sedan?: Date
  tidsgransMs?: number
  logg?: (rad: string) => void
}): Promise<Spegelresultat> {
  const start = Date.now()
  const sedd = new Date().toISOString()
  const lasare = skapaFortnoxLasare(opts.token)
  const lista = await listaFakturor(lasare, { fran: opts.fran, sedan: opts.sedan })
  lista.sort((a, b) =>
    String(a.InvoiceDate ?? '').localeCompare(String(b.InvoiceDate ?? '')) || Number(a.DocumentNumber) - Number(b.DocumentNumber))

  const res: Spegelresultat = {
    fran: opts.fran ?? null,
    sedan: opts.sedan ? opts.sedan.toISOString() : null,
    listade: lista.length,
    hamtade: 0,
    nya: 0,
    andrade: 0,
    oforandrade: 0,
    anrop: 0,
    klar: true,
    nasta_fran: null,
  }

  let buffert: Spegelrad[] = []
  const spara = async () => {
    if (!buffert.length) return
    const { data, error } = await opts.supabase.rpc('fortnox_fakturor_spara', { p_rader: buffert, p_sedd: sedd })
    if (error) throw new Error(`Kunde inte spara fakturor: ${error.message}`)
    const d = (data ?? {}) as { nya?: number; andrade?: number; oforandrade?: number }
    res.nya += d.nya ?? 0
    res.andrade += d.andrade ?? 0
    res.oforandrade += d.oforandrade ?? 0
    buffert = []
  }

  for (const post of lista) {
    if (opts.tidsgransMs && Date.now() - start > opts.tidsgransMs) {
      res.klar = false
      res.nasta_fran = post.InvoiceDate ?? null
      break
    }
    const svar = await lasare.hamta<{ Invoice?: FortnoxFaktura }>(`invoices/${encodeURIComponent(String(post.DocumentNumber))}`)
    if (!svar.Invoice) continue
    buffert.push(tillSpegelrad(svar.Invoice))
    res.hamtade++
    if (buffert.length >= SPARA_I_OMGANGAR) {
      await spara()
      opts.logg?.(`${res.hamtade} av ${lista.length} hämtade`)
    }
  }
  await spara()
  res.anrop = lasare.antalAnrop()
  return res
}
