// Fliken Åtgärder: texterna och statuspunkterna för förslagen och uppföljningen av genomförda ändringar.
// Rena funktioner utan React, testade i atgarderVisning.test.ts.

import type { AdsAndring, AdsForslag, Uppfoljning, Utlatande } from '../../../../services/adsAtgarderService'
import type { StatusTon } from '../Sektion'
import { kr, tal } from '../../marknad/marknadFormat'

/** Kampanjnamnet utan kontots prefix: "Christian | Sök | Råttor" blir "Råttor". */
export function kortKampanj(namn: string | null | undefined): string {
  if (!namn) return 'Hela kontot'
  const delar = namn.split(' | ')
  return delar[delar.length - 1]!.trim() || namn
}

/** Typen med stor bokstav: "budget och uppföljning" blir "Budget och uppföljning". */
export function typText(typ: string | null | undefined): string {
  if (!typ) return 'Förslag'
  return typ.charAt(0).toUpperCase() + typ.slice(1)
}

/** Förslagets läge innan det besvarats. */
export function forslagLage(f: Pick<AdsForslag, 'rekommendation' | 'skapad_av' | 'aterkom_at'>): { text: string; ton: StatusTon } {
  if (f.rekommendation && /^vänta/i.test(f.rekommendation)) return { text: 'Ads-specialisten föreslår Vänta', ton: 'neutral' }
  if (f.aterkom_at) return { text: 'Tillbaka efter Vänta, med nya tal', ton: 'varning' }
  if (f.skapad_av === 'regel') return { text: 'Nytt, från regel', ton: 'varning' }
  return { text: 'Nytt', ton: 'varning' }
}

/** Tidpunkt som ÅÅÅÅ-MM-DD TT:MM i svensk tid. */
export function svTidpunkt(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Svaret med vem och när, eller null när förslaget inte är besvarat. */
export function svarText(f: Pick<AdsForslag, 'status' | 'svar_av_namn' | 'svar_at' | 'motivering' | 'vanta_till' | 'vanta_villkor' | 'andring'>): { text: string; ton: StatusTon } | null {
  const vem = [f.svar_av_namn, svTidpunkt(f.svar_at)].filter(Boolean).join(' ')
  const av = vem ? ` av ${vem}` : ''
  switch (f.status) {
    case 'godkand':
      return { text: `Godkänd${av}. Väntar på genomförande; inget är ändrat i Google Ads än.`, ton: 'ok' }
    case 'genomford':
      return { text: `Godkänd${av}. Genomförd${f.andring ? ` som ändring ${f.andring.nummer} ${f.andring.datum}` : ''}.`, ton: 'ok' }
    case 'avslagen':
      return { text: `Avslagen${av}.${f.motivering ? ` Skäl: ${f.motivering}` : ''}`, ton: 'fel' }
    case 'vanta': {
      const pa = [f.vanta_till ? `till ${f.vanta_till}` : null, f.vanta_villkor ? `tills ${f.vanta_villkor}` : null].filter(Boolean).join(', ')
      return { text: `Vänta ${pa}${av ? `, beslutat${av}` : ''}. Kommer tillbaka med nya tal.`, ton: 'varning' }
    }
    default:
      return null
  }
}

/** Utlåtandet som visas: dag 28 när det finns, annars dag 14, annars För tidigt. */
export function utlatandeFor(a: Pick<AdsAndring, 'utfall' | 'dag14' | 'dag28'>): Utlatande {
  return a.utfall ?? a.dag28?.utlatande ?? a.dag14?.utlatande ?? 'För tidigt'
}

export function utlatandeTon(u: Utlatande): StatusTon {
  switch (u) {
    case 'Bättre':
      return 'ok'
    case 'Sämre':
      return 'fel'
    case 'Ingen säker skillnad':
      return 'neutral'
    default:
      return 'neutral'
  }
}

/** En rad om uppföljningen: förfrågningar och kostnad per förfrågan före och efter, eller när den blir klar. */
export function uppfoljningText(u: Uppfoljning | null | undefined): string {
  if (!u) return 'Ingen uppföljning än'
  if (u.utlatande === 'För tidigt') return u.klar_dag ? `För tidigt, klar ${u.klar_dag}` : 'För tidigt'
  const fore = u.fore
  const efter = u.efter
  if (!fore || !efter) return u.utlatande
  const delar = [`${u.utlatande}: förfrågningar ${tal(fore.forfragningar)} till ${tal(efter.forfragningar)}`]
  if (fore.kostnad_per_forfragan != null && efter.kostnad_per_forfragan != null) {
    delar.push(`kostnad per förfrågan ${kr(fore.kostnad_per_forfragan)} till ${kr(efter.kostnad_per_forfragan)}`)
  }
  return delar.join(', ')
}

/** Kan förslaget besvaras? Bara de som väntar på svar eller på ett datum eller villkor. */
export const kanBesvaras = (f: Pick<AdsForslag, 'status'>) => f.status === 'vantar' || f.status === 'vanta'
