// src/shared/kundkortUrl.ts
// Kundkortets adress (kundkort 3, etapp 4, BYGGPLAN 3.2). Ren modul utan
// databas och utan React.
//
// Ny form: ?avsnitt=<id>&urval=<urval>&under=<underflik>
//   avsnitt  ett av avsnitten i menyn (AVSNITT_IDS)
//   urval    samma format som förut: enhet:<id>[:<avtal>], del:<id>, avrop:<avtal>, avtal:<id>
//   under    underfliken i Fakturering och intäkter (sa, kommande, fakturor, intakter, sparr)
//   avtal    läses som urval=avtal:<id> när urval saknas
// Uppgifter som öppnas ovanpå avsnittet: ?todo=<uppgift>&contract=<id>&unit=<id>.
//
// Alla gamla former läses för alltid (notiser i databasen, mejl, bokmärken):
// ?tab= (oversikt, avtalskarta, avtal, anteckningar, arenden, utrustning,
// fakturering, intakter, installningar, enheter, atkomst), ?panel= och ?todo=.

import { UPPGIFTENS_AVSNITT, isWorkItemKind, type WorkItemKind } from './contractWorkItems'

export { UPPGIFTENS_AVSNITT }

/** Avsnitten i kundkortets meny, i menyns ordning */
export const AVSNITT_IDS = [
  'oversikt',
  'avtal',
  'enheter',
  'priser',
  'loptid',
  'arenden',
  'stationer',
  'fakturering',
  'kund',
  'inloggning',
  'anteckningar',
] as const

export type AvsnittId = (typeof AVSNITT_IDS)[number]

/** Underflikarna i Fakturering och intäkter */
export const FAKTURERING_UNDER = ['sa', 'kommande', 'fakturor', 'intakter', 'sparr'] as const
export type FaktureringUnder = (typeof FAKTURERING_UNDER)[number]

/** Avtalets inställningsgrupper (samma namn som SettingsGroup i contractCompleteness.ts) */
export const INSTALLNINGSGRUPPER = ['avtalet', 'omfattning', 'prislista', 'uppfoljning', 'innehall', 'fakturering', 'referenser', 'loptid'] as const
export type Installningsgrupp = (typeof INSTALLNINGSGRUPPER)[number]


/** Flikarna i kundkortet före 4.0.0 */
export const GAMLA_FLIKAR = ['oversikt', 'anteckningar', 'arenden', 'utrustning', 'fakturering', 'intakter', 'installningar', 'atkomst'] as const
export type GammalFlik = (typeof GAMLA_FLIKAR)[number]

export const isAvsnitt = (v: string | null | undefined): v is AvsnittId => !!v && (AVSNITT_IDS as readonly string[]).includes(v)
export const isFaktureringUnder = (v: string | null | undefined): v is FaktureringUnder =>
  !!v && (FAKTURERING_UNDER as readonly string[]).includes(v)
export const isInstallningsgrupp = (v: string | null | undefined): v is Installningsgrupp =>
  !!v && (INSTALLNINGSGRUPPER as readonly string[]).includes(v)

/**
 * Avsnittet där en inställningsgrupp ligger. Gruppen Fakturering (avtalets
 * faktureringsregler: rytm, ankarmånad, avtalsår och tilläggsregler) ligger
 * sedan etapp 11 under Fakturering och intäkter, Så faktureras kunden.
 * Premien ligger under Priser och prislista; funktioner och länkar som gäller
 * premien anger avsnittet priser själva.
 */
export const GRUPPENS_AVSNITT: Record<Installningsgrupp, { avsnitt: AvsnittId; under: FaktureringUnder | null }> = {
  avtalet: { avsnitt: 'avtal', under: null },
  omfattning: { avsnitt: 'avtal', under: null },
  innehall: { avsnitt: 'avtal', under: null },
  uppfoljning: { avsnitt: 'avtal', under: null },
  prislista: { avsnitt: 'priser', under: null },
  fakturering: { avsnitt: 'fakturering', under: 'sa' },
  referenser: { avsnitt: 'fakturering', under: 'sa' },
  loptid: { avsnitt: 'loptid', under: null },
}


/** Gammal flik till avsnitt (utan panel och uppgift) */
export function gammalFlikTillAvsnitt(tab: string | null, urval: string | null): { avsnitt: AvsnittId; under: FaktureringUnder | null } {
  switch (tab) {
    case 'anteckningar':
      return { avsnitt: 'anteckningar', under: null }
    case 'arenden':
      return { avsnitt: 'arenden', under: null }
    case 'utrustning':
      return { avsnitt: 'stationer', under: null }
    case 'fakturering':
      return { avsnitt: 'fakturering', under: 'fakturor' }
    case 'intakter':
      return { avsnitt: 'fakturering', under: 'intakter' }
    case 'atkomst':
      return { avsnitt: 'inloggning', under: null }
    case 'enheter':
      return { avsnitt: 'enheter', under: null }
    case 'installningar': {
      // Inställningar visade kundens inställningar med kunden vald, avtalets
      // med ett avtal valt och enhetens eller delens med en enhet eller del vald
      const kind = urval ? urval.split(':')[0] : 'kund'
      if (kind === 'enhet' || kind === 'del' || kind === 'avrop') return { avsnitt: 'enheter', under: null }
      if (kind === 'avtal') return { avsnitt: 'avtal', under: null }
      return { avsnitt: 'kund', under: null }
    }
    default:
      // oversikt, avtal, avtalskarta och okända
      return { avsnitt: 'oversikt', under: null }
  }
}

export interface KundkortVy {
  avsnitt: AvsnittId
  /** Underflik i Fakturering och intäkter, null = avsnittets första */
  under: FaktureringUnder | null
  /** Urvalet ur URL:en, råtext (läses mot trädet när det finns) */
  urval: string | null
  /**
   * Öppna Besluta tillägg (arbetslistans, notisens och kundlistans länkar).
   * contractId/unitId null = första avtalet med tillägg.
   */
  addonDecide: { contractId: string | null; unitId: string | null } | null
  /**
   * Arbetslistans uppgift (?todo=) som öppnas som ruta: Makulerad faktura,
   * Dubbel täckning och Station utan ärende, Faktura att skapa som
   * Kontrollera fakturorna.
   */
  workItem: { kind: WorkItemKind; contractId: string | null; unitId: string | null } | null
  /**
   * Avtalets inställningsgrupp som öppnas i sitt avsnitt (?panel=).
   * contractId null = kundens första avtal. focusAnchor = Avtalsdag att
   * kontrollera (kontrollformuläret öppet direkt under Fakturering).
   */
  settings: { contractId: string | null; group: Installningsgrupp; focusAnchor: boolean } | null
}

/**
 * Läser kundkortets adress, ny form och alla gamla. Gamla avtalskartan
 * öppnas aldrig (3.159.0); varje länk leder till rätt avsnitt:
 * - Tillägg att besluta (?todo=addon_decide, gamla ?tab=avtalskarta&panel=innehall
 *   utan avtal): Stationer och tillägg med beslutsrutan öppen.
 * - Avtalsdag att kontrollera (?todo=anchor_verify): Fakturering och
 *   intäkter, Så faktureras kunden, med gruppen Fakturering och
 *   kontrollformuläret öppet. ?panel=fakturering utan uppgiften: samma
 *   plats (avtalets faktureringsregler), ?avsnitt=priser&panel=fakturering: Premien.
 * - Övriga uppgifter: rutan öppnas ovanpå avsnittet uppgiften hör till.
 * - ?panel=<grupp>: gruppens avsnitt med gruppen öppen.
 * - ?tab=<gammal flik>: se gammalFlikTillAvsnitt.
 */
export function readKundkortVy(search: string): KundkortVy {
  const q = new URLSearchParams(search)
  const tab = q.get('tab')
  const avsnittParam = q.get('avsnitt')
  const underParam = q.get('under')
  const todo = q.get('todo')
  const contract = q.get('contract') || null
  const unit = q.get('unit') || null
  const panel = q.get('panel')
  const avtal = q.get('avtal') || null
  const urval = q.get('urval') || (avtal ? `avtal:${avtal}` : null)
  const onContract = urval ?? (contract ? `avtal:${contract}` : null)
  const none = { addonDecide: null, workItem: null, settings: null }
  const egetAvsnitt = isAvsnitt(avsnittParam) ? avsnittParam : null
  const egenUnder = isFaktureringUnder(underParam) ? underParam : null
  /** Ny form vinner över uppgiftens eller gruppens avsnitt när den finns */
  const plats = (std: { avsnitt: AvsnittId; under: FaktureringUnder | null }) =>
    egetAvsnitt ? { avsnitt: egetAvsnitt, under: egetAvsnitt === 'fakturering' ? egenUnder ?? std.under : null } : std

  const addonLink = todo === 'addon_decide' || (tab === 'avtalskarta' && panel === 'innehall' && !todo && !contract && !unit)
  if (addonLink) {
    return { ...none, ...plats(UPPGIFTENS_AVSNITT.addon_decide), urval: onContract, addonDecide: { contractId: contract, unitId: unit } }
  }
  if (todo === 'anchor_verify') {
    return {
      ...none,
      ...plats(UPPGIFTENS_AVSNITT.anchor_verify),
      urval: onContract,
      settings: { contractId: contract ?? avtal, group: 'fakturering', focusAnchor: true },
    }
  }
  if (isWorkItemKind(todo)) {
    return { ...none, ...plats(UPPGIFTENS_AVSNITT[todo]), urval: onContract, workItem: { kind: todo, contractId: contract, unitId: unit } }
  }
  if (isInstallningsgrupp(panel) && (tab === 'avtalskarta' || tab === 'installningar' || egetAvsnitt)) {
    return { ...none, ...plats(GRUPPENS_AVSNITT[panel]), urval: onContract, settings: { contractId: contract ?? avtal, group: panel, focusAnchor: false } }
  }
  if (egetAvsnitt) {
    return { ...none, avsnitt: egetAvsnitt, under: egetAvsnitt === 'fakturering' ? egenUnder : null, urval }
  }
  if (tab === 'avtalskarta') return { ...none, avsnitt: 'oversikt', under: null, urval: onContract }
  return { ...none, ...gammalFlikTillAvsnitt(tab, urval), urval }
}

/** Parametrar som bara gäller när sidan öppnas och tas bort ur adressen efteråt */
const ENGANGS = ['tab', 'panel', 'todo', 'contract', 'unit', 'avtal'] as const

/**
 * Kundkortets querysträng för avsnitt, urval och underflik. Övriga parametrar
 * i search behålls; gamla former och engångsparametrar tas bort.
 */
export function kundkortSok(search: string, vy: { avsnitt: AvsnittId; urval: string | null; under: FaktureringUnder | null }): string {
  const q = new URLSearchParams(search)
  for (const k of ENGANGS) q.delete(k)
  q.set('avsnitt', vy.avsnitt)
  if (vy.urval && vy.urval !== 'kund') q.set('urval', vy.urval)
  else q.delete('urval')
  if (vy.avsnitt === 'fakturering' && vy.under) q.set('under', vy.under)
  else q.delete('under')
  return q.toString()
}

/**
 * Länk till kundkortet i ny form. base = '/admin' eller '/koordinator'.
 * extra = uppgiftens parametrar (todo, contract, unit).
 */
export function kundkortLank(
  base: string,
  customerId: string,
  vy: { avsnitt: AvsnittId; under?: FaktureringUnder | null; urval?: string | null },
  extra?: Record<string, string | null | undefined>
): string {
  const q = new URLSearchParams()
  q.set('avsnitt', vy.avsnitt)
  if (vy.avsnitt === 'fakturering' && vy.under) q.set('under', vy.under)
  if (vy.urval) q.set('urval', vy.urval)
  for (const [k, v] of Object.entries(extra ?? {})) if (v) q.set(k, v)
  return `${base}/befintliga-kunder/${customerId}?${q.toString()}`
}

/** Sökväg till kundkortet när basePath redan slutar på /befintliga-kunder */
export function kundkortSokvag(basePath: string, customerId: string, vy: { avsnitt: AvsnittId; under?: FaktureringUnder | null }): string {
  const q = new URLSearchParams()
  q.set('avsnitt', vy.avsnitt)
  if (vy.avsnitt === 'fakturering' && vy.under) q.set('under', vy.under)
  return `${basePath}/${customerId}?${q.toString()}`
}
