// src/components/admin/customers/record/kundkort3/priser/priser.ts
// Rena hjälpare för avsnittet Priser och prislista (kundkort 3, etapp 9).
// Ingen beräkning av pris eller premie görs här: trappans rader och
// prislistans steg byggs ur det som redan finns (premietrappan, avtalets,
// delens och enhetens prislista) i samma ordning som prisuppslaget
// (PriceListService.getEffectiveServicePrice): avtalets lista, delens lista,
// enhetens (eller kundens) egen lista, standardprislistan och sist prisguiden.

import { changePercent, formatIndexPercent } from '../../../../../../shared/contractIndexation'
import type { AvropService } from '../../ContractPriceListSection'

// ---------------------------------------------------------------------------
// Premietrappan som tabell

/** Stegets typ som text (samma ord som premietrappan på pappret) */
export const STEG_TEXT: Record<string, string> = {
  start: 'Start',
  step_up: 'Upptrappning',
  indexation: 'Indexering',
  addition: 'Tillägg',
  adjustment: 'Justering',
  termination: 'Avslut',
}

export interface TrappSteg {
  id: string
  event_type: string
  effective_from: string
  annual_value: number | string
  percent?: number | string | null
  note?: string | null
}

export interface TrappRad {
  id: string
  datum: string
  vad: string
  /** Pris per år, null när det räknas ut först när indexet finns */
  pris: number | null
  /** Steget gäller i dag */
  gallerNu: boolean
  /** Steget ligger framåt i tiden */
  kommande: boolean
  not: string | null
}

/** Nästa AKI-indexering som ännu inte är ett steg i trappan */
export interface KommandeIndexering {
  datum: string
  /** Nytt pris när indexet finns, annars null */
  pris: number | null
  procent: number | null
  /** "räknas ut när AKI för december 2026 finns" */
  vantarText: string | null
}

const pct = (p: number) => `${p > 0 ? '+' : ''}${formatIndexPercent(p)} %`

/**
 * Trappans rader i tidsordning med den som gäller i dag markerad. Indexering
 * visar procenten: stegets egen, annars mot steget före (som pappret).
 */
export function trappRader(steg: ReadonlyArray<TrappSteg>, idag: string, kommande: KommandeIndexering | null = null): TrappRad[] {
  const sorterade = [...steg].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  const rader: TrappRad[] = sorterade.map((ev, i) => {
    const framtida = ev.effective_from.slice(0, 10) > idag
    const gallerNu = !framtida && (i === sorterade.length - 1 || sorterade[i + 1].effective_from.slice(0, 10) > idag)
    const lagrad = ev.percent == null || ev.percent === '' ? null : Number(ev.percent)
    const procent =
      ev.event_type === 'indexation'
        ? lagrad != null && Number.isFinite(lagrad)
          ? lagrad
          : changePercent(i > 0 ? Number(sorterade[i - 1].annual_value) : null, Number(ev.annual_value))
        : null
    const typ = STEG_TEXT[ev.event_type] ?? ev.event_type
    return {
      id: ev.id,
      datum: ev.effective_from.slice(0, 10),
      vad: procent != null ? `${typ} ${pct(procent)}` : typ,
      pris: Number(ev.annual_value),
      gallerNu,
      kommande: framtida,
      not: ev.note?.trim() || null,
    }
  })
  if (kommande && !sorterade.some((e) => e.effective_from.slice(0, 10) === kommande.datum)) {
    rader.push({
      id: `kommande-${kommande.datum}`,
      datum: kommande.datum,
      vad: kommande.procent != null ? `Indexering ${pct(kommande.procent)}, kommande` : 'Indexering, kommande',
      pris: kommande.pris,
      gallerNu: false,
      kommande: true,
      not: kommande.pris == null ? kommande.vantarText : null,
    })
  }
  return rader
}

/** Raden som gäller i dag (för Gäller sedan), annars null */
export function gallandeRad(rader: ReadonlyArray<TrappRad>): TrappRad | null {
  return rader.find((r) => r.gallerNu) ?? null
}

// ---------------------------------------------------------------------------
// Vilken prislista gäller

export type StegNiva = 'avtal' | 'del' | 'enhet' | 'kund' | 'standard' | 'prisguiden'

export interface PrislistaSteg {
  niva: StegNiva
  etikett: string
  /** Listans namn, "ingen egen", "för tjänster utan pris" */
  text: string
  /** Steget är det som gäller (den första listan från vänster som finns) */
  galler: boolean
  /** Steget har en lista men en lista före den går före */
  anvandsInte: boolean
  listaId: string | null
}

export interface PrislistaStegIndata {
  /** contracts.price_list_id */
  avtal: string | null
  /** Delens lista när en del är vald eller enheten ligger i en del, annars undefined (steget visas inte) */
  del?: string | null
  /** Enhetens egen lista när en enhet är vald, annars undefined */
  enhet?: string | null
  /** Kundens egen lista när ingen enhet är vald, annars undefined */
  kund?: string | null
  /** Standardprislistan (is_default), null när ingen finns */
  standard: string | null
  namn: (id: string) => string | null
}

const ETIKETT: Record<StegNiva, string> = {
  avtal: 'Avtalets prislista',
  del: 'Delens',
  enhet: 'Enhetens',
  kund: 'Kundens prislista',
  standard: 'Standardprislistan',
  prisguiden: 'Prisguiden',
}

/**
 * Stegen i prisuppslagets ordning och listan som gäller. Prisguiden gäller
 * bara när ingen lista finns; den gäller alltid för tjänster som saknas i
 * listan, därför står den sist.
 */
export function prislistaSteg(input: PrislistaStegIndata): { steg: PrislistaSteg[]; gallandeId: string | null; gallandeNiva: StegNiva } {
  const kandidater: [StegNiva, string | null | undefined][] = [
    ['avtal', input.avtal],
    ['del', input.del],
    ['enhet', input.enhet],
    ['kund', input.kund],
  ]
  const steg: PrislistaSteg[] = []
  let gallande: { id: string | null; niva: StegNiva } | null = null
  for (const [niva, id] of kandidater) {
    if (id === undefined) continue
    const finns = !!id
    const galler = finns && !gallande
    if (galler) gallande = { id: id as string, niva }
    steg.push({
      niva,
      etikett: ETIKETT[niva],
      text: finns ? (input.namn(id as string) ?? 'prislista') : 'ingen egen',
      galler,
      anvandsInte: finns && !galler,
      listaId: id ?? null,
    })
  }
  if (input.standard) {
    const galler = !gallande
    if (galler) gallande = { id: input.standard, niva: 'standard' }
    steg.push({
      niva: 'standard',
      etikett: ETIKETT.standard,
      text: input.namn(input.standard) ?? 'standardlistan',
      galler,
      anvandsInte: !galler,
      listaId: input.standard,
    })
  }
  const prisguiden = !gallande
  steg.push({ niva: 'prisguiden', etikett: ETIKETT.prisguiden, text: 'för tjänster utan pris', galler: prisguiden, anvandsInte: false, listaId: null })
  return { steg, gallandeId: gallande?.id ?? null, gallandeNiva: gallande?.niva ?? 'prisguiden' }
}

// ---------------------------------------------------------------------------
// Prislistans tjänster

export interface Tjanstegrupp {
  grupp: string
  tjanster: AvropService[]
}

/** Tjänsterna per grupp i katalogens ordning */
export function perGrupp(tjanster: ReadonlyArray<AvropService>): Tjanstegrupp[] {
  const map = new Map<string, AvropService[]>()
  for (const t of tjanster) {
    const lista = map.get(t.groupName) ?? []
    lista.push(t)
    map.set(t.groupName, lista)
  }
  return [...map.entries()].map(([grupp, lista]) => ({ grupp, tjanster: lista }))
}

/** Exemplen under tabellen: första tjänsten per styck och per timme med pris */
export function debiteringsExempel(tjanster: ReadonlyArray<AvropService>): { styck: AvropService | null; timme: AvropService | null } {
  const medPris = tjanster.filter((t) => (t.price ?? 0) > 0)
  return {
    styck: medPris.find((t) => t.unit !== 'timme') ?? null,
    timme: medPris.find((t) => t.unit === 'timme') ?? null,
  }
}
