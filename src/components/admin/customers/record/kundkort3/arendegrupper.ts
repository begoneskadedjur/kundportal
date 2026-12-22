// src/components/admin/customers/record/kundkort3/arendegrupper.ts
// Ärendeflödets grupper (kundkort 3, etapp 10). Ren funktion med test, så att
// WBAB:s 157 ärenden går att läsa:
//   Öppna                    försenade först (äldst överst), sedan bokade
//                            (närmast överst)
//   Kontroller mot avtalet   utförda kontrollbesök, per månad
//   Avslutade ärenden        utförda extraärenden och etableringar, per månad
// Månaderna räknas i svensk tid (ett besök 00.30 den 1:a hör till månaden
// det utfördes i, inte till föregående månad i UTC).

export type ArendeKategori = 'kontroll' | 'extra' | 'etabl'

export interface GrupperbarRad {
  done: boolean
  /** Ej utfört och datumet har passerat (lateness skild från ontime) */
  late: boolean
  /** Utfört-, bokat- eller skapat-datum (ISO, med eller utan tid) */
  date: string | null
  cat: ArendeKategori
}

export interface Manadsgrupp<T> {
  /** ÅÅÅÅ-MM, eller 'utan-datum' */
  nyckel: string
  /** "december 2026" */
  rubrik: string
  rader: T[]
  kontroller: number
  extra: number
  etableringar: number
}

export interface Arendegrupper<T> {
  forsenade: T[]
  bokade: T[]
  /** Utförda kontrollbesök per månad, senaste månaden först */
  kontroller: Manadsgrupp<T>[]
  /** Utförda extraärenden och etableringar per månad, senaste månaden först */
  avslutade: Manadsgrupp<T>[]
  antal: { oppna: number; kontroller: number; avslutade: number }
}

const MANAD = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']

/** Datumet som ÅÅÅÅ-MM-DD i svensk tid. Rena datum (utan tid) lämnas som de är. */
export function svensktDatum(iso: string | null): string | null {
  if (!iso) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  return new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
}

/** "2026-12" till "december 2026" */
export function manadsRubrik(nyckel: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(nyckel)
  if (!m) return 'Utan datum'
  return `${MANAD[Number(m[2]) - 1]} ${m[1]}`
}

const tid = (r: GrupperbarRad) => {
  const t = r.date ? Date.parse(r.date) : NaN
  return Number.isNaN(t) ? null : t
}

function perManad<T extends GrupperbarRad>(rader: T[]): Manadsgrupp<T>[] {
  const map = new Map<string, T[]>()
  for (const r of rader) {
    const d = svensktDatum(r.date)
    const nyckel = d ? d.slice(0, 7) : 'utan-datum'
    map.set(nyckel, [...(map.get(nyckel) ?? []), r])
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === 'utan-datum' ? 1 : b === 'utan-datum' ? -1 : b.localeCompare(a)))
    .map(([nyckel, lista]) => {
      const sorterad = [...lista].sort((x, y) => (tid(y) ?? -Infinity) - (tid(x) ?? -Infinity))
      return {
        nyckel,
        rubrik: manadsRubrik(nyckel),
        rader: sorterad,
        kontroller: lista.filter((r) => r.cat === 'kontroll').length,
        extra: lista.filter((r) => r.cat === 'extra').length,
        etableringar: lista.filter((r) => r.cat === 'etabl').length,
      }
    })
}

export function grupperaArenden<T extends GrupperbarRad>(rader: T[]): Arendegrupper<T> {
  const oppna = rader.filter((r) => !r.done)
  const forsenade = oppna
    .filter((r) => r.late)
    .sort((a, b) => (tid(a) ?? Infinity) - (tid(b) ?? Infinity))
  const bokade = oppna
    .filter((r) => !r.late)
    .sort((a, b) => (tid(a) ?? Infinity) - (tid(b) ?? Infinity))
  const utforda = rader.filter((r) => r.done)
  const kontroller = perManad(utforda.filter((r) => r.cat === 'kontroll'))
  const avslutade = perManad(utforda.filter((r) => r.cat !== 'kontroll'))
  return {
    forsenade,
    bokade,
    kontroller,
    avslutade,
    antal: {
      oppna: oppna.length,
      kontroller: utforda.filter((r) => r.cat === 'kontroll').length,
      avslutade: utforda.filter((r) => r.cat !== 'kontroll').length,
    },
  }
}

/** Antalstext för en månad: "3 kontroller", "2 extraärenden och 1 etablering" */
export function manadensAntal(g: Pick<Manadsgrupp<unknown>, 'kontroller' | 'extra' | 'etableringar'>): string {
  const delar = [
    g.kontroller ? `${g.kontroller} ${g.kontroller === 1 ? 'kontroll' : 'kontroller'}` : null,
    g.extra ? `${g.extra} ${g.extra === 1 ? 'extraärende' : 'extraärenden'}` : null,
    g.etableringar ? `${g.etableringar} ${g.etableringar === 1 ? 'etablering' : 'etableringar'}` : null,
  ].filter((x): x is string => !!x)
  if (delar.length <= 1) return delar[0] ?? 'inga ärenden'
  return `${delar.slice(0, -1).join(', ')} och ${delar[delar.length - 1]}`
}
