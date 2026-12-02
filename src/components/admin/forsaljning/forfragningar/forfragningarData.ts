// Fliken Förfrågningar: sammanslagning av samtycke och Google Ads (fm_forfragningar_tillagg) med
// statistikens rader, och raderna i "Vad har förfrågningarna blivit?". Rena funktioner utan React.

import type { StatGran, StatRad } from '../../../../services/webLeadStatistikService'
import type { TillaggRad } from '../../../../services/forsaljningMarknadService'

/** Lägger samtycke och Google Ads på statistikens rader med samma grupp och nyckel. */
export function medTillagg(rader: StatRad[], tillagg: TillaggRad[] | null | undefined): StatRad[] {
  if (!tillagg?.length) return rader
  const m = new Map(tillagg.map((t) => [`${t.g}\u0000${t.k}`, t]))
  return rader.map((r) => {
    if (r.b != null) return r
    const t = m.get(`${r.g}\u0000${r.k}`)
    return t ? { ...r, samtycke: t.samtycke, google_ads: t.google_ads } : r
  })
}

export interface Utfallsrad {
  /** Hinkens första dag ÅÅÅÅ-MM-DD. */
  b: string
  n: number
  /** Fakturerad. */
  vunna: number
  /** Bokad, ingen faktura än och inte förlorad. */
  pagar: number
  /** Bokades men blev aldrig faktura. */
  forlorade: number
  /** Ingen bokning: förlorade utan bokning och de som ännu inte bokats. */
  aldrigBokade: number
  /** Hinken är yngre än mognadstiden: talen kan ändras. */
  omogen: boolean
}

/** Bokade förfrågningar avgörs inom 30 dagar, 90 med offert. En hink yngre än 45 dagar räknas som omogen. */
export const MOGNAD_DAGAR = 45

/**
 * En rad per hink ur statistikens tid_alla. Delarna summerar alltid till n: aldrig bokade är det som
 * blir kvar när vunna, pågående och förlorade efter bokning dragits av.
 */
export function utfallsrader(rader: StatRad[], alla: string[], gran: StatGran, idag: string): Utfallsrad[] {
  const m = new Map(rader.filter((r) => r.g === 'tid_alla' && r.b).map((r) => [r.b as string, r]))
  const grans = minusDagar(idag, MOGNAD_DAGAR)
  return alla.map((b) => {
    const r = m.get(b)
    const n = r?.n ?? 0
    const vunna = r?.vunna ?? 0
    const pagar = r?.pagaende ?? 0
    const forlorade = r?.forl_efter ?? 0
    return {
      b,
      n,
      vunna,
      pagar,
      forlorade,
      aldrigBokade: Math.max(0, n - vunna - pagar - forlorade),
      omogen: slutAv(b, gran) > grans,
    }
  })
}

function minusDagar(s: string, d: number): string {
  const [y, mo, da] = s.split('-').map(Number)
  const t = new Date(y!, mo! - 1, da! - d)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

/** Sista dagen i hinken. */
function slutAv(b: string, gran: StatGran): string {
  const [y, mo, da] = b.split('-').map(Number)
  const t = gran === 'dag' ? new Date(y!, mo! - 1, da!) : gran === 'vecka' ? new Date(y!, mo! - 1, da! + 6) : new Date(y!, mo!, 0)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}
