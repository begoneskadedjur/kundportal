// src/shared/serviceUnit.ts
// Enhet per tjänsterad: styck ('st') är standard överallt. Bara tjänsterader
// som uttryckligen satts till "Per timme" i kundens prislista
// (price_list_items.unit = 'timme') får timmar. services.unit används ALDRIG
// som fallback (beslut Christian 2026-12-21), inte heller för tjänst 135.
//
// Ren modul utan DB: används av ärendets tjänsteväljare, fakturakedjan,
// fakturavyerna, Fortnox-raderna och PDF:erna.

export type ServiceUnit = 'st' | 'timme'

/**
 * Fortnox enhetskod för timme på fakturaraden (Unit). Skickas BARA på rader
 * med enheten 'timme'; övriga rader skickas utan Unit precis som förut.
 * Enhetsregistret i Fortnox kan inte läsas med portalens OAuth-scope
 * (kräver "settings"), så koden är satt här. Ändra på ett ställe om
 * registret använder en annan kod.
 */
export const FORTNOX_TIMME_ENHET = 'tim'

/** Effektiv enhet: prislistans värde om det är 'timme', annars alltid 'st'. */
export function effectiveServiceUnit(unit: string | null | undefined): ServiceUnit {
  return unit === 'timme' ? 'timme' : 'st'
}

export function isHourUnit(unit: string | null | undefined): boolean {
  return unit === 'timme'
}

/**
 * Enheten som sparas på en rad (case_billing_items/contract_billing_items/
 * invoice_items): 'timme' eller null (= st). Null håller styckrader exakt
 * som de alltid sett ut i databasen.
 */
export function storedUnit(unit: string | null | undefined): 'timme' | null {
  return unit === 'timme' ? 'timme' : null
}

/** Svenskt tal utan avrundning av timmarna: 1,75 / 2 / 0,5 */
export function formatQuantitySv(quantity: number): string {
  const q = Number(quantity) || 0
  return q.toLocaleString('sv-SE', { maximumFractionDigits: 4 })
}

/** "2 timmar", "1 timme", "1,75 timmar", "3 st" */
export function formatQuantityWithUnit(quantity: number, unit: string | null | undefined): string {
  const q = Number(quantity) || 0
  if (isHourUnit(unit)) return `${formatQuantitySv(q)} ${q === 1 ? 'timme' : 'timmar'}`
  return `${formatQuantitySv(q)} st`
}

/** Kort enhetsetikett efter ett antal: "timmar"/"timme" eller "st". */
export function unitLabel(unit: string | null | undefined, quantity = 2): string {
  if (isHourUnit(unit)) return Number(quantity) === 1 ? 'timme' : 'timmar'
  return 'st'
}

/** Etikett efter à-priset: "kr/timme" eller "kr/st". */
export function pricePerUnitLabel(unit: string | null | undefined): string {
  return isHourUnit(unit) ? 'kr/timme' : 'kr/st'
}

/**
 * Tolkar ett antal som skrivits in. Timrader: decimaler med komma eller punkt,
 * större än 0, ingen avrundning. Styckrader: heltal, minst 1 (som idag).
 * null = ogiltigt värde.
 */
export function parseQuantityInput(raw: string | number, unit: string | null | undefined): number | null {
  const text = String(raw).trim().replace(/\s/g, '').replace(',', '.')
  if (text === '') return null
  const n = Number(text)
  if (!Number.isFinite(n)) return null
  if (isHourUnit(unit)) return n > 0 ? n : null
  const i = Math.floor(n)
  return i >= 1 ? i : null
}

/** Radens belopp exkl. moms, avrundat till öre: 1,75 × 557 = 974,75 */
export function lineAmount(quantity: number, unitPrice: number, discountPercent = 0): number {
  const q = Number(quantity) || 0
  const p = Number(unitPrice) || 0
  const d = Number(discountPercent) || 0
  return Math.round(q * p * (1 - d / 100) * 100) / 100
}

/** "Sanering Geting · 2 timmar × 557 kr" (timrader), styckrader "… · 3 st × 557 kr" */
export function lineSummary(name: string, quantity: number, unit: string | null | undefined, unitPrice: number): string {
  const pris = (Number(unitPrice) || 0).toLocaleString('sv-SE', { maximumFractionDigits: 2 })
  return `${name} · ${formatQuantityWithUnit(quantity, unit)} × ${pris} kr`
}

/**
 * Enheten som följer en ärenderad till faktura-/merförsäljningsraden:
 * bara tjänsterader kan vara timrader, artikelrader är alltid styck (null).
 */
export function invoiceItemUnit(item: { item_type?: string | null; unit?: string | null }): 'timme' | null {
  return item.item_type === 'service' ? storedUnit(item.unit) : null
}
