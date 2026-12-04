// src/services/manadensKontrollerLogik.ts
// Räkningen bakom sidan Månadens kontroller. Ren logik utan Supabase, testad i
// manadensKontrollerLogik.test.ts.
//
// Princip (Christian 2026-12-03): den som har ärendet är den som ska göra
// kontrollen. Ärendet (cases) är facit för VEM och NÄR. Har kontrollen ett
// ärende med starttid gäller ärendets tekniker och tid, annars kontrollens egna.
// När triggern kontrollen_foljer_arendet körs blir de lika och räkningen är
// densamma.
//
// Innevarande månad (samma räkning som teknikerns flik Kontroller):
//   utförd     completed och completed_at inom månaden, oavsett planerad dag
//   försenad   scheduled och sluttiden (eller starttiden) har passerat, även
//              från tidigare månader (arForsenad i technicianEquipmentService)
//   påbörjad   in_progress, aldrig försenad
//   kvar       scheduled, inte försenad, effektiv dag i månaden
// Avslutad månad (utfall för de planerade i månaden):
//   utförd i månaden, utförd senare, påbörjad, inte utförd. Dessutom utförda
//   från tidigare månader (completed_at i månaden, planerad före månaden).
// Kommande månad: de bokade i månaden.
//
// Alla dagar räknas i svensk tid (svenskDag), aldrig i webbläsarens tidszon.
// Testkunder räknas inte.

import { arForsenad } from './technicianEquipmentService'
import { laggTillDagar, svenskDag } from './teknikerDagService'

export type ManadsLage = 'innevarande' | 'avslutad' | 'kommande'

/** Tonen på statuspunkter, staplar och plomber */
export type Ton = 'gron' | 'gronsvag' | 'orange' | 'bla' | 'gra' | 'gul'

/** En kontroll som den kommer från databasen, med sitt ärende */
export interface KontrollRadata {
  id: string
  status: string
  technician_id: string | null
  scheduled_at: string | null
  scheduled_end: string | null
  completed_at: string | null
  total_outdoor_stations: number | null
  total_indoor_stations: number | null
  inspected_outdoor_stations: number | null
  inspected_indoor_stations: number | null
  customer_id: string
  recurring_schedule_id: string | null
  kund: { company_name: string | null; site_name: string | null; contact_address: string | null; is_test_customer: boolean | null } | null
  arende: {
    id: string
    case_number: string | null
    status: string | null
    primary_technician_id: string | null
    scheduled_start: string | null
    scheduled_end: string | null
  } | null
  frekvens: string | null
}

/** Kontrollen med effektiv tekniker och tid */
export interface Kontroll {
  id: string
  status: string
  teknikerId: string | null
  start: string | null
  slut: string | null
  /** Effektiv dag ÅÅÅÅ-MM-DD i svensk tid, null utan tid */
  dag: string | null
  completedAt: string | null
  /** Dag då kontrollen avslutades, svensk tid */
  utfordDag: string | null
  stationer: number
  kontrollerade: number
  kundId: string
  kund: string
  testkund: boolean
  schemaId: string | null
  frekvens: string | null
  arende: { id: string; nummer: string | null; status: string | null } | null
  /** Kontrollen står kvar som öppen fast ärendet är avslutat */
  arendetAvslutat: boolean
  /** Kontrollens egen tekniker eller tid skiljer sig från ärendets */
  foljerInteArendet: boolean
}

function lika(a: string | null, b: string | null): boolean {
  if (!a || !b) return !a && !b
  return new Date(a).getTime() === new Date(b).getTime()
}

export function arOppen(status: string): boolean {
  return status === 'scheduled' || status === 'in_progress'
}

/** Kundnamn som i teknikerns flik Kontroller: "Kund, enhet" när enheten inte redan står i namnet */
export function kundNamn(namn: string, site: string | null): string {
  return site && !namn.includes(site) ? `${namn}, ${site}` : namn
}

/** Räknar fram effektiv tekniker och tid ur kontrollen och dess ärende */
export function tillKontroll(r: KontrollRadata): Kontroll {
  const a = r.arende
  const medArende = !!a && !!a.scheduled_start
  const teknikerId = a ? a.primary_technician_id : r.technician_id
  const start = medArende ? a!.scheduled_start : r.scheduled_at
  const slut = medArende ? a!.scheduled_end : r.scheduled_end
  const oppen = arOppen(r.status)
  const foljerInte = !!a && oppen && (
    (r.technician_id ?? null) !== (a.primary_technician_id ?? null)
    || (medArende && (!lika(r.scheduled_at, a.scheduled_start) || !lika(r.scheduled_end, a.scheduled_end)))
  )
  return {
    id: r.id,
    status: r.status,
    teknikerId: teknikerId ?? null,
    start,
    slut,
    dag: start ? svenskDag(new Date(start)) : null,
    completedAt: r.completed_at,
    utfordDag: r.completed_at ? svenskDag(new Date(r.completed_at)) : null,
    stationer: (r.total_outdoor_stations || 0) + (r.total_indoor_stations || 0),
    kontrollerade: (r.inspected_outdoor_stations || 0) + (r.inspected_indoor_stations || 0),
    kundId: r.customer_id,
    kund: kundNamn(r.kund?.company_name || 'Okänd kund', r.kund?.site_name ?? null),
    testkund: !!r.kund?.is_test_customer,
    schemaId: r.recurring_schedule_id,
    frekvens: r.frekvens,
    arende: a ? { id: a.id, nummer: a.case_number, status: a.status } : null,
    arendetAvslutat: !!a && oppen && a.status === 'Avslutat',
    foljerInteArendet: foljerInte,
  }
}

// ─── Månaden ───

/** Första dagen, sista dagen och alla dagar i en "ÅÅÅÅ-MM" */
export function manadsDagar(manad: string): string[] {
  const [y, m] = manad.split('-').map(Number)
  const antal = new Date(Date.UTC(y, m, 0, 12)).getUTCDate()
  const forsta = `${manad}-01`
  return Array.from({ length: antal }, (_, i) => laggTillDagar(forsta, i))
}

export function flyttaManad(manad: string, steg: number): string {
  const [y, m] = manad.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + steg, 1, 12))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function arGiltigManad(manad: string | null | undefined): manad is string {
  return !!manad && /^\d{4}-(0[1-9]|1[0-2])$/.test(manad)
}

export function manadensLage(manad: string, nu: Date): ManadsLage {
  const denna = svenskDag(nu).slice(0, 7)
  if (manad === denna) return 'innevarande'
  return manad < denna ? 'avslutad' : 'kommande'
}

const MANADSNAMN = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']

/** "december" */
export function manadsNamn(manad: string): string {
  return MANADSNAMN[Number(manad.slice(5, 7)) - 1] || manad
}

// ─── Klassning ───

export type Typ =
  | 'utford'          // utförd i månaden
  | 'utfordSenare'    // avslutad månad: planerad i månaden, utförd efter
  | 'utfordTidigare'  // avslutad månad: utförd i månaden, planerad före
  | 'forsenad'
  | 'pagaende'
  | 'kvar'            // bokad, inte försenad
  | 'inteUtford'      // avslutad månad: står kvar som bokad

export interface Post {
  k: Kontroll
  typ: Typ
  /** Dagen plomben står på i remsan, null när den inte ritas i månaden */
  plombDag: string | null
  /** Innevarande månad: försenad eller påbörjad från en tidigare månad */
  tidigare: boolean
}

/** Klassar en kontroll för månaden, null när den inte hör till månaden */
export function klassa(k: Kontroll, manad: string, lage: ManadsLage, nuMs: number): Post | null {
  if (k.status === 'cancelled' || k.testkund) return null
  const iManaden = !!k.dag && k.dag.slice(0, 7) === manad
  const fore = !!k.dag && k.dag.slice(0, 7) < manad
  const utfordIManaden = k.status === 'completed' && !!k.utfordDag && k.utfordDag.slice(0, 7) === manad

  if (lage === 'innevarande') {
    if (k.status === 'completed') {
      return utfordIManaden ? { k, typ: 'utford', plombDag: k.utfordDag, tidigare: false } : null
    }
    if (k.status === 'in_progress') {
      if (!k.dag || k.dag.slice(0, 7) > manad) return null
      return { k, typ: 'pagaende', plombDag: iManaden ? k.dag : null, tidigare: fore }
    }
    if (k.status === 'scheduled') {
      if (arForsenad(k.status, k.start, k.slut, nuMs)) {
        if (!k.dag || k.dag.slice(0, 7) > manad) return null
        return { k, typ: 'forsenad', plombDag: iManaden ? k.dag : null, tidigare: fore }
      }
      return iManaden ? { k, typ: 'kvar', plombDag: k.dag, tidigare: false } : null
    }
    return null
  }

  if (lage === 'avslutad') {
    if (iManaden) {
      if (k.status === 'completed') {
        if (k.utfordDag && k.utfordDag.slice(0, 7) <= manad) {
          // Utförd före månaden (i förväg) ritas på planerad dag
          return { k, typ: 'utford', plombDag: utfordIManaden ? k.utfordDag : k.dag, tidigare: false }
        }
        return { k, typ: 'utfordSenare', plombDag: k.dag, tidigare: false }
      }
      if (k.status === 'in_progress') return { k, typ: 'pagaende', plombDag: k.dag, tidigare: false }
      if (k.status === 'scheduled') return { k, typ: 'inteUtford', plombDag: k.dag, tidigare: false }
      return null
    }
    if (fore && utfordIManaden) return { k, typ: 'utfordTidigare', plombDag: null, tidigare: true }
    return null
  }

  // Kommande månad
  if (!iManaden) return null
  if (k.status === 'completed') return { k, typ: 'utford', plombDag: k.utfordDag && k.utfordDag.slice(0, 7) === manad ? k.utfordDag : k.dag, tidigare: false }
  if (k.status === 'in_progress') return { k, typ: 'pagaende', plombDag: k.dag, tidigare: false }
  if (k.status === 'scheduled') return { k, typ: 'kvar', plombDag: k.dag, tidigare: false }
  return null
}

// ─── Summering ───

export const TYPER: Typ[] = ['utford', 'utfordSenare', 'utfordTidigare', 'forsenad', 'pagaende', 'kvar', 'inteUtford']

export interface Summa {
  antal: Record<Typ, number>
  stationer: Record<Typ, number>
  /** Alla utom inställda med effektiv dag i månaden */
  planerade: number
  planeradeStationer: number
  forsenadeTidigare: number
  forsenadeIManaden: number
  pagaendeTidigare: number
  /** Stationer i de försenade från tidigare månader (för läget Antal stationer) */
  forsenadeTidigareStationer: number
}

function tomRakning(): Record<Typ, number> {
  return { utford: 0, utfordSenare: 0, utfordTidigare: 0, forsenad: 0, pagaende: 0, kvar: 0, inteUtford: 0 }
}

export function summera(poster: Post[], manad: string): Summa {
  const s: Summa = {
    antal: tomRakning(), stationer: tomRakning(), planerade: 0, planeradeStationer: 0,
    forsenadeTidigare: 0, forsenadeIManaden: 0, pagaendeTidigare: 0, forsenadeTidigareStationer: 0,
  }
  for (const p of poster) {
    s.antal[p.typ]++
    s.stationer[p.typ] += p.k.stationer
    if (p.k.dag && p.k.dag.slice(0, 7) === manad) {
      s.planerade++
      s.planeradeStationer += p.k.stationer
    }
    if (p.typ === 'forsenad') {
      if (p.tidigare) { s.forsenadeTidigare++; s.forsenadeTidigareStationer += p.k.stationer }
      else s.forsenadeIManaden++
    }
    if (p.typ === 'pagaende' && p.tidigare) s.pagaendeTidigare++
  }
  return s
}

/** Teknikerns läge som ton och text */
export function teknikerLage(s: Summa, lage: ManadsLage): { ton: Ton; text: string } {
  const a = s.antal
  const alla = TYPER.reduce((n, t) => n + a[t], 0)
  if (alla === 0) return { ton: 'gra', text: 'Inget planerat' }
  if (lage === 'avslutad') {
    if (a.inteUtford > 0) return { ton: 'orange', text: 'Inte utfört' }
    if (a.pagaende > 0) return { ton: 'bla', text: 'Påbörjade kvar' }
    if (s.planerade === 0) return { ton: 'gra', text: 'Inget planerat' }
    return { ton: 'gron', text: 'Allt utfört' }
  }
  if (lage === 'innevarande' && a.forsenad > 0) return { ton: 'orange', text: 'Ligger efter' }
  return { ton: 'gron', text: 'I fas' }
}

// ─── Hela bilden ───

export interface TeknikerIn {
  id: string
  namn: string
  roll: string | null
  aktiv: boolean
}

export interface TeknikerRad {
  /** null = Utan tekniker */
  id: string | null
  namn: string
  poster: Post[]
  summa: Summa
  lage: { ton: Ton; text: string }
}

export interface AttRedaUt {
  utanTekniker: Post[]
  arendetAvslutat: Post[]
  foljerInte: Post[]
  utanArende: Post[]
}

export interface Manadsbild {
  manad: string
  lage: ManadsLage
  idag: string
  dagar: string[]
  tekniker: TeknikerRad[]
  utanTekniker: TeknikerRad | null
  summa: Summa
  /** Skadedjurstekniker utan kontroller i månaden */
  utanKontroller: string[]
  attRedaUt: AttRedaUt
}

export const ROLL_TEKNIKER = 'Skadedjurstekniker'

export function byggManadsbild(rader: Kontroll[], tekniker: TeknikerIn[], manad: string, nu: Date): Manadsbild {
  const lage = manadensLage(manad, nu)
  const nuMs = nu.getTime()
  const poster: Post[] = []
  const sedda = new Set<string>()
  for (const k of rader) {
    if (sedda.has(k.id)) continue
    sedda.add(k.id)
    const p = klassa(k, manad, lage, nuMs)
    if (p) poster.push(p)
  }

  const perTekniker = new Map<string, Post[]>()
  const utan: Post[] = []
  for (const p of poster) {
    if (!p.k.teknikerId) { utan.push(p); continue }
    const lista = perTekniker.get(p.k.teknikerId) ?? []
    lista.push(p)
    perTekniker.set(p.k.teknikerId, lista)
  }

  const namn = new Map(tekniker.map(t => [t.id, t.namn]))
  const rad = (id: string | null, n: string, ps: Post[]): TeknikerRad => {
    const summa = summera(ps, manad)
    return { id, namn: n, poster: ps, summa, lage: teknikerLage(summa, lage) }
  }

  const teknikerRader = Array.from(perTekniker.entries())
    .map(([id, ps]) => rad(id, namn.get(id) || 'Okänd tekniker', ps))
    .sort((a, b) => a.namn.localeCompare(b.namn, 'sv'))

  const utanKontroller = tekniker
    .filter(t => t.aktiv && t.roll === ROLL_TEKNIKER && !perTekniker.has(t.id))
    .map(t => t.namn)
    .sort((a, b) => a.localeCompare(b, 'sv'))

  const oppna = poster.filter(p => arOppen(p.k.status))
  return {
    manad,
    lage,
    idag: svenskDag(nu),
    dagar: manadsDagar(manad),
    tekniker: teknikerRader,
    utanTekniker: utan.length > 0 ? rad(null, 'Utan tekniker', utan) : null,
    summa: summera(poster, manad),
    utanKontroller,
    attRedaUt: {
      utanTekniker: oppna.filter(p => !p.k.teknikerId),
      arendetAvslutat: oppna.filter(p => p.k.arendetAvslutat),
      foljerInte: oppna.filter(p => p.k.foljerInteArendet),
      utanArende: oppna.filter(p => !p.k.arende),
    },
  }
}

// ─── Sök och sortering ───

export type Sortering = 'fors' | 'kvar' | 'namn'
export type Matt = 'kontroller' | 'stationer'

export function sorteringsVal(lage: ManadsLage): { varde: Sortering; text: string }[] {
  if (lage === 'avslutad') {
    return [
      { varde: 'fors', text: 'Flest inte utförda' },
      { varde: 'kvar', text: 'Flest planerade' },
      { varde: 'namn', text: 'A till Ö' },
    ]
  }
  if (lage === 'kommande') {
    return [
      { varde: 'kvar', text: 'Flest bokade' },
      { varde: 'namn', text: 'A till Ö' },
    ]
  }
  return [
    { varde: 'fors', text: 'Flest försenade' },
    { varde: 'kvar', text: 'Flest kvar' },
    { varde: 'namn', text: 'A till Ö' },
  ]
}

/** Det som sorteras på: försenade (eller inte utförda) och kvar (eller planerade) */
export function sorteringsTal(r: TeknikerRad, lage: ManadsLage, matt: Matt): { fors: number; kvar: number } {
  const v = matt === 'stationer' ? r.summa.stationer : r.summa.antal
  if (lage === 'avslutad') {
    return { fors: v.inteUtford, kvar: matt === 'stationer' ? r.summa.planeradeStationer : r.summa.planerade }
  }
  return { fors: v.forsenad, kvar: v.kvar }
}

export interface Synlig {
  rad: TeknikerRad
  /** Sökningen träffade en kund, inte teknikern: bara de träffade kontrollerna visas */
  kundTraff: boolean
}

/** Filtrerar på tekniker eller kund och sorterar. Utan tekniker ligger alltid överst. */
export function synligaRader(bild: Manadsbild, sok: string, sortering: Sortering, matt: Matt): Synlig[] {
  const q = sok.trim().toLocaleLowerCase('sv-SE')
  const filtrera = (r: TeknikerRad): Synlig | null => {
    if (!q || r.namn.toLocaleLowerCase('sv-SE').includes(q)) return { rad: r, kundTraff: false }
    const poster = r.poster.filter(p => p.k.kund.toLocaleLowerCase('sv-SE').includes(q))
    if (poster.length === 0) return null
    return { rad: { ...r, poster }, kundTraff: true }
  }
  const lista = bild.tekniker.map(filtrera).filter((x): x is Synlig => !!x)
  lista.sort((a, b) => {
    const A = sorteringsTal(a.rad, bild.lage, matt)
    const B = sorteringsTal(b.rad, bild.lage, matt)
    if (sortering === 'fors') return (B.fors - A.fors) || (B.kvar - A.kvar) || a.rad.namn.localeCompare(b.rad.namn, 'sv')
    if (sortering === 'kvar') return (B.kvar - A.kvar) || (B.fors - A.fors) || a.rad.namn.localeCompare(b.rad.namn, 'sv')
    return a.rad.namn.localeCompare(b.rad.namn, 'sv')
  })
  const utan = bild.utanTekniker ? filtrera(bild.utanTekniker) : null
  return utan ? [utan, ...lista] : lista
}
