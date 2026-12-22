// src/components/admin/customers/record/kundkort3/avsnitt.ts
// Kundkortets avsnitt (kundkort 3, etapp 4): id, rubrik, grupp i menyn,
// ikon, kort beskrivning och datamängderna avsnittet bygger på. Menyn
// följer ansvar: Översikt; Avtalet; Löpande arbete; Kunden. Adressens
// avsnitt och alla gamla former finns i src/shared/kundkortUrl.ts.

import type { Datamangd } from '../../../../../hooks/useCustomerRecord'
import type { IconName } from '../../../../icons/Icon'
import { AVSNITT_IDS, type AvsnittId, type FaktureringUnder } from '../../../../../shared/kundkortUrl'

export type { AvsnittId, FaktureringUnder }
export { AVSNITT_IDS }

export interface AvsnittInfo {
  id: AvsnittId
  rubrik: string
  ikon: IconName
  /** Kort text under rubriken i avsnittet */
  beskrivning: string
}

export interface MenyGrupp {
  /** null = ingen gruppetikett (Översikt) */
  grupp: string | null
  avsnitt: AvsnittInfo[]
}

export const AVSNITT: Record<AvsnittId, AvsnittInfo> = {
  oversikt: { id: 'oversikt', rubrik: 'Översikt', ikon: 'allman.hus', beskrivning: 'Läget just nu, det som väntar på dig och genvägar till det vanligaste.' },
  avtal: { id: 'avtal', rubrik: 'Avtal och innehåll', ikon: 'kund.avtal', beskrivning: 'Vad avtalet omfattar, vad som ingår och hur det går.' },
  enheter: { id: 'enheter', rubrik: 'Enheter och regioner', ikon: 'avtalskarta.enhet', beskrivning: 'Kundens platser, delar och regioner.' },
  priser: { id: 'priser', rubrik: 'Priser och prislista', ikon: 'kund.prisjustering', beskrivning: 'Årspremien, prisjusteringen och prislistan.' },
  loptid: { id: 'loptid', rubrik: 'Löptid och uppsägning', ikon: 'allman.klocka', beskrivning: 'Hur länge avtalet gäller, när det senast kan sägas upp och hur.' },
  arenden: { id: 'arenden', rubrik: 'Ärenden och kontroller', ikon: 'allman.kalender', beskrivning: 'Ärenden, kontroller mot avtalet och rumsanalysen.' },
  stationer: { id: 'stationer', rubrik: 'Stationer och tillägg', ikon: 'sok.stationer', beskrivning: 'Stationerna på plats, tilläggen och besluten om dem.' },
  fakturering: { id: 'fakturering', rubrik: 'Fakturering och intäkter', ikon: 'sok.faktura', beskrivning: 'Hur kunden faktureras och varför, vad som kommer, vad som är skickat och vad kunden har betalat.' },
  kund: { id: 'kund', rubrik: 'Kunduppgifter', ikon: 'konto.kort', beskrivning: 'Kundnummer, organisationsnummer och referens.' },
  inloggning: { id: 'inloggning', rubrik: 'Kundens inloggning', ikon: 'allman.las', beskrivning: 'Kundens konton, roller och kontohistorik.' },
  anteckningar: { id: 'anteckningar', rubrik: 'Anteckningar', ikon: 'allman.anteckning', beskrivning: 'Kontorets anteckningar om kunden.' },
}

export const MENY: MenyGrupp[] = [
  { grupp: null, avsnitt: [AVSNITT.oversikt] },
  { grupp: 'Avtalet', avsnitt: [AVSNITT.avtal, AVSNITT.enheter, AVSNITT.priser, AVSNITT.loptid] },
  { grupp: 'Löpande arbete', avsnitt: [AVSNITT.arenden, AVSNITT.stationer, AVSNITT.fakturering] },
  { grupp: 'Kunden', avsnitt: [AVSNITT.kund, AVSNITT.inloggning, AVSNITT.anteckningar] },
]

/**
 * Rubriken för Enheter och regioner efter kundtyp (skissen): en plats ger
 * Plats och adress, en vald enhet ger Enheten, regionskund ger Enheter och
 * regioner, övriga Enheter och delar.
 */
export function enheternasRubrik(opts: { harEnheter: boolean; regionskund: boolean; enhetVald: boolean }): string {
  if (!opts.harEnheter) return 'Plats och adress'
  if (opts.enhetVald) return 'Enheten'
  return opts.regionskund ? 'Enheter och regioner' : 'Enheter och delar'
}

/** Underflikarna i Fakturering och intäkter */
export const FAKTURERING_FLIKAR: { id: FaktureringUnder; rubrik: string }[] = [
  { id: 'sa', rubrik: 'Så faktureras kunden' },
  { id: 'kommande', rubrik: 'Kommande' },
  { id: 'fakturor', rubrik: 'Fakturor' },
  { id: 'intakter', rubrik: 'Intäkter' },
  { id: 'sparr', rubrik: 'Betalningsspärr' },
]

/**
 * Datamängderna varje avsnitt visar (etapp 2). Laddar någon av dem visas en
 * laddrad, har någon felat visas felrutan med Försök igen i stället för en
 * tom lista.
 */
export const AVSNITTETS_MANGDER: Record<AvsnittId | `fakturering.${FaktureringUnder}`, Datamangd[]> = {
  oversikt: ['premie', 'omfattning', 'fakturor', 'arenden', 'kontroller', 'scheman', 'tillagg', 'underlag'],
  avtal: ['premie', 'omfattning', 'arenden', 'kontroller', 'scheman', 'handelser', 'tillagg', 'underlag'],
  enheter: ['omfattning', 'arenden', 'scheman'],
  priser: ['premie', 'omfattning', 'tillagg', 'underlag'],
  loptid: ['premie', 'omfattning', 'handelser'],
  arenden: ['arenden', 'kontroller', 'scheman', 'fakturor', 'omfattning'],
  stationer: ['kontroller'],
  fakturering: [],
  'fakturering.sa': ['premie', 'omfattning'],
  'fakturering.kommande': ['fakturor'],
  'fakturering.fakturor': ['fakturor', 'arenden', 'underlag'],
  'fakturering.intakter': ['fakturor', 'tillagg', 'arenden', 'underlag', 'arbetsrader'],
  'fakturering.sparr': [],
  kund: [],
  inloggning: ['atkomst'],
  anteckningar: [],
}
