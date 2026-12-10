// src/hooks/useRapportUtkast.ts
// 3.153.0: rapporttexten i ärendemodalerna sparas som lokalt utkast i
// webbläsaren medan teknikern skriver. Stängs modalen, fliken eller dör
// telefonen finns texten kvar och läggs tillbaka nästa gång ärendet öppnas.
// Utkastet ligger bara lokalt (aldrig i databasen), eftersom work_report visas
// för kunden och på fakturaunderlaget så fort det sparas.

import { useCallback, useEffect, useRef, useState } from 'react'

interface Utkast {
  text: string
  /** ISO-tidsstämpel när utkastet senast skrevs */
  tid: string
}

const PREFIX = 'rapportutkast:'
/** Utkast äldre än så här slängs när ärendet öppnas */
const MAX_ALDER_MS = 30 * 24 * 60 * 60 * 1000

const nyckel = (caseId: string) => `${PREFIX}${caseId}`

function las(caseId: string): Utkast | null {
  try {
    const radata = window.localStorage.getItem(nyckel(caseId))
    if (!radata) return null
    const u = JSON.parse(radata) as Partial<Utkast>
    if (typeof u.text !== 'string' || typeof u.tid !== 'string') return null
    return { text: u.text, tid: u.tid }
  } catch {
    return null
  }
}

function skriv(caseId: string, text: string): void {
  try {
    window.localStorage.setItem(nyckel(caseId), JSON.stringify({ text, tid: new Date().toISOString() }))
  } catch { /* privat läge eller fullt, utkastet är bara en säkerhet */ }
}

function taBort(caseId: string): void {
  try { window.localStorage.removeItem(nyckel(caseId)) } catch { /* ignoreras */ }
}

const lika = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim() === (b ?? '').trim()

/**
 * Lokalt utkast för ett ärendes rapporttext.
 *
 * - franDatabasen(dbText) anropas där modalen läser rapporten från databasen
 *   (laddning och omhämtning). Den returnerar texten formuläret ska visa:
 *   utkastet om det finns och skiljer sig, annars databasens text. Först
 *   därefter börjar hooken skriva utkast för ärendet.
 * - sparat(text) anropas när ärendet sparats. Utkastet tas bort.
 * - slang() tar bort utkastet och returnerar databasens text att lägga tillbaka.
 * - aterstalltTid är satt när ett utkast lagts tillbaka vid öppning (för notisen).
 */
export function useRapportUtkast(caseId: string | null | undefined, oppen: boolean, text: string | null | undefined) {
  // Senast kända text i databasen
  const bas = useRef('')
  // Ärendet vars utkast är inläst. Skrivningar sker bara för det ärendet.
  const inlast = useRef<string | null>(null)
  // Sant efter att modalen stängts: nästa inläsning visar notisen igen
  const nyOppning = useRef(true)
  const [aterstalltTid, setAterstalltTid] = useState<string | null>(null)

  const franDatabasen = useCallback((dbText: string | null | undefined): string => {
    bas.current = dbText ?? ''
    if (!caseId) return bas.current
    const forstaGangen = inlast.current !== caseId || nyOppning.current
    inlast.current = caseId
    nyOppning.current = false
    const u = las(caseId)
    if (u && !lika(u.text, bas.current) && Date.now() - new Date(u.tid).getTime() < MAX_ALDER_MS) {
      if (forstaGangen) setAterstalltTid(u.tid)
      return u.text
    }
    if (u) taBort(caseId)
    if (forstaGangen) setAterstalltTid(null)
    return bas.current
  }, [caseId])

  const sparat = useCallback((sparadText: string | null | undefined) => {
    bas.current = sparadText ?? ''
    if (caseId) taBort(caseId)
    setAterstalltTid(null)
  }, [caseId])

  const slang = useCallback((): string => {
    if (caseId) taBort(caseId)
    setAterstalltTid(null)
    return bas.current
  }, [caseId])

  // Skriv utkastet vid varje ändring. Synkront, så inget hinner tappas om
  // fliken stängs direkt efter sista tangenttrycket.
  useEffect(() => {
    if (!oppen || !caseId || inlast.current !== caseId) return
    if (lika(text, bas.current)) taBort(caseId)
    else skriv(caseId, text ?? '')
  }, [text, oppen, caseId])

  // Stängd modal: notisen göms och visas igen om utkastet läses in vid nästa öppning
  useEffect(() => {
    if (!oppen) {
      nyOppning.current = true
      setAterstalltTid(null)
    }
  }, [oppen])

  return { franDatabasen, sparat, slang, aterstalltTid }
}
