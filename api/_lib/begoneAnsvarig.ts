// api/_lib/begoneAnsvarig.ts
// "Ansvarig från BeGone" (contracts.begone_employee_name / begone_employee_email)
// skrivs enhetligt: namnet som i personalregistret (technicians), e-post i gemener.
//
// Används när dokumentet skapas (api/oneflow/create-contract.ts) och när värdet
// kommer tillbaka från Oneflows datafält (webhook.ts, cron/sync-oneflow.ts,
// sync-offers.ts, import-contracts.ts). Ändrar bara stavningen av värdet som
// redan skrivs, aldrig när eller om det skrivs.
//
// Ordning när ett värde kommer tillbaka från Oneflow:
//   1. trimma, byt plats på namn och e-post om de är omkastade, e-post i gemener
//   2. namnet matchar exakt en person i registret: registrets namn och e-post
//      (namnet går före e-posten: det finns rader med rätt namn men någon annans e-post)
//   3. e-posten matchar en person: registrets namn och e-post
//   4. annars det inkomna namnet formaterat ("Förnamn Efternamn"), e-posten i gemener
// Sammansatta värden ("A / B") lämnas som de är, bara trimmade.
// Kastar aldrig: vid fel i uppslagningen används steg 4.

import type { SupabaseClient } from '@supabase/supabase-js'
import { formatPersonnamn } from '../../src/shared/kontaktFormat'

export interface Personal {
  name: string | null
  email: string | null
}

export interface Ansvarig {
  name: string | null
  email: string | null
}

const trimma = (s: string | null | undefined): string => (s ?? '').trim()

/** Namn utan skiftläge, accenter och extra mellanslag, för jämförelse. */
export function namnNyckel(s: string | null | undefined): string {
  return trimma(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('sv-SE')
}

const epostNyckel = (s: string | null | undefined): string => trimma(s).toLowerCase()

const arSammansatt = (s: string): boolean => s.includes('/')

/** Person i registret med e-posten (skiftlägesokänsligt), eller null. */
export function personMedEpost(personal: Personal[], epost: string | null | undefined): Personal | null {
  const nyckel = epostNyckel(epost)
  if (!nyckel) return null
  return personal.find(p => epostNyckel(p.email) === nyckel) ?? null
}

/** Person i registret med namnet, bara om exakt en matchar. */
export function personMedNamn(personal: Personal[], namn: string | null | undefined): Personal | null {
  const nyckel = namnNyckel(namn)
  if (!nyckel) return null
  const traffar = personal.filter(p => namnNyckel(p.name) === nyckel)
  return traffar.length === 1 ? traffar[0] : null
}

function franRegistret(p: Personal, reservEpost: string): Ansvarig {
  const name = formatPersonnamn(p.name) || null
  const email = epostNyckel(p.email) || reservEpost || null
  return { name, email }
}

/**
 * Normaliserar ett inkommet namn och e-post mot personalregistret.
 * personal = null betyder att registret inte kunde läsas.
 */
export function normaliseraAnsvarig(
  namnIn: string | null | undefined,
  epostIn: string | null | undefined,
  personal: Personal[] | null
): Ansvarig {
  let namn = trimma(namnIn)
  let epost = trimma(epostIn)

  if (arSammansatt(namn) || arSammansatt(epost)) {
    return { name: namn || null, email: epost || null }
  }

  if (namn.includes('@') && !epost.includes('@')) {
    const tmp = namn
    namn = epost
    epost = tmp
  }
  epost = epost.toLowerCase()

  if (personal && personal.length > 0) {
    const viaNamn = personMedNamn(personal, namn)
    if (viaNamn) return franRegistret(viaNamn, epost)
    const viaEpost = personMedEpost(personal, epost)
    if (viaEpost) return franRegistret(viaEpost, epost)
  }

  return { name: formatPersonnamn(namn) || null, email: epost || null }
}

/**
 * Läser personalregistret en gång (lat, cachat i minnet för den här körningen).
 * Skapa en ny per anrop eller körning, aldrig på modulnivå: registret ändras.
 * Returnerar null om registret inte kunde läsas.
 */
export function skapaPersonalLasare(db: SupabaseClient): () => Promise<Personal[] | null> {
  let lasning: Promise<Personal[] | null> | null = null
  return () => {
    if (!lasning) {
      lasning = (async () => {
        try {
          const { data, error } = await db.from('technicians').select('name, email').range(0, 999)
          if (error) {
            console.warn('[begoneAnsvarig] Personalregistret kunde inte läsas:', error.message)
            return null
          }
          return (data ?? []) as Personal[]
        } catch (err) {
          console.warn('[begoneAnsvarig] Personalregistret kunde inte läsas:', err)
          return null
        }
      })()
    }
    return lasning
  }
}

/**
 * Uppslag för synk och webhook: (namn, e-post) → enhetligt namn och e-post.
 * Registret läses högst en gång per uppslag-instans. Kastar aldrig.
 */
export function skapaAnsvarigUppslag(db: SupabaseClient) {
  const lasPersonal = skapaPersonalLasare(db)
  return async (namn: string | null | undefined, epost: string | null | undefined): Promise<Ansvarig> => {
    try {
      // Inget att normalisera: läs inte registret i onödan
      if (!trimma(namn) && !trimma(epost)) return { name: null, email: null }
      return normaliseraAnsvarig(namn, epost, await lasPersonal())
    } catch (err) {
      console.warn('[begoneAnsvarig] Normaliseringen misslyckades:', err)
      return normaliseraAnsvarig(namn, epost, null)
    }
  }
}
