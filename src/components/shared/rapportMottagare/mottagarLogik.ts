// src/components/shared/rapportMottagare/mottagarLogik.ts
// Mottagarlistan när en rapport (sanering, ärende, kontroll) skickas till kunden.
// Ett mejl går till alla adresser i listan. Servern gör samma kontroll
// (api/_lib/rapportUtskick.ts) och har samma tak.

export const MAX_RAPPORTMOTTAGARE = 10

/** Tabellen ärendet ligger i, för loggen och "Tidigare mottagare hos kunden" */
export type RapportKalla = 'private_cases' | 'business_cases' | 'cases'

export interface RapportArende {
  id: string
  kalla: RapportKalla
}

const EPOST = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/

export function arGiltigMottagare(v: string | null | undefined): boolean {
  return !!v && EPOST.test(v.trim())
}

/** case_type i rapporthookarna till tabell */
export function kallaFranCaseType(caseType: string | null | undefined): RapportKalla {
  if (caseType === 'private') return 'private_cases'
  if (caseType === 'business') return 'business_cases'
  return 'cases'
}

export function rapportArende(id: string | null | undefined, caseType: string | null | undefined): RapportArende | null {
  return id ? { id, kalla: kallaFranCaseType(caseType) } : null
}

/** Finns adressen redan i listan (skiftlägesokänsligt)? */
export function finnsIListan(lista: string[], adress: string): boolean {
  const a = adress.trim().toLowerCase()
  return lista.some(m => m.trim().toLowerCase() === a)
}

/**
 * Lägger till det som skrivits i fältet. Flera adresser kan klistras in på en gång,
 * åtskilda av komma, semikolon, mellanslag eller radbrytning.
 * ogiltiga: delar som inte är e-postadresser (de stannar kvar i fältet).
 */
export function laggTill(lista: string[], text: string): { lista: string[]; ogiltiga: string[]; fullt: boolean } {
  const delar = text.split(/[\s,;]+/).map(d => d.trim()).filter(Boolean)
  const ny = [...lista]
  const ogiltiga: string[] = []
  let fullt = false
  for (const d of delar) {
    if (!arGiltigMottagare(d)) { ogiltiga.push(d); continue }
    if (finnsIListan(ny, d)) continue
    if (ny.length >= MAX_RAPPORTMOTTAGARE) { fullt = true; continue }
    ny.push(d)
  }
  return { lista: ny, ogiltiga, fullt }
}

/** Listan som skickas: trimmad, utan dubbletter, bara giltiga adresser */
export function stadaLista(lista: string[]): string[] {
  const ut: string[] = []
  for (const m of lista) {
    const a = m.trim()
    if (arGiltigMottagare(a) && !finnsIListan(ut, a)) ut.push(a)
  }
  return ut.slice(0, MAX_RAPPORTMOTTAGARE)
}

/** "a@x.se", "a@x.se och b@y.se", "a@x.se och 2 till" */
export function mottagarText(lista: string[]): string {
  if (lista.length === 0) return ''
  if (lista.length === 1) return lista[0]
  if (lista.length === 2) return `${lista[0]} och ${lista[1]}`
  return `${lista[0]} och ${lista.length - 1} till`
}
