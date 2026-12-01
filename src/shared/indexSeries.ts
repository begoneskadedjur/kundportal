// src/shared/indexSeries.ts
// Indexserier som avtalens prisjustering kan räknas mot, och tolkning av
// SCB:s öppna API (PxWeb v1). Ren modul utan supabase och import.meta.env,
// så att den kan importeras både från api/ och src/.
//
// Lägg till en ny serie genom att lägga till en post i INDEX_SERIES. Allt
// SCB-specifikt (tabelladress, variabler, innehållskoder) står i posten.

export const SCB_API_BASE = 'https://api.scb.se/OV0104/v1/doris/sv/ssd'

export type IndexSeriesKey = 'AKI_ARB_N' | 'AKI_TJM_N'

export interface ScbIndexSeriesDef {
  key: IndexSeriesKey
  /** Svensk etikett för visning */
  label: string
  source: 'scb'
  /** Tabellens sökväg under SCB_API_BASE, t.ex. 'AM/AM0301/AM0301A/AKIAM07' */
  tablePath: string
  /** Filter på övriga variabler än Tid, t.ex. { SNI2007: ['N'] } */
  filters: Record<string, string[]>
  /** ContentsCode för preliminärt värde, null om tabellen saknar sådant */
  preliminaryCode: string | null
  /** ContentsCode för definitivt värde, null om tabellen saknar sådant */
  definitiveCode: string | null
  /** Basperiod för indexet, bara som upplysning */
  base: string
}

export const INDEX_SERIES: Record<IndexSeriesKey, ScbIndexSeriesDef> = {
  AKI_ARB_N: {
    key: 'AKI_ARB_N',
    label: 'Arbetskostnadsindex, arbetare, privat sektor, SNI N (uthyrning, fastighetsservice och andra stödtjänster)',
    source: 'scb',
    tablePath: 'AM/AM0301/AM0301A/AKIAM07',
    filters: { SNI2007: ['N'] },
    preliminaryCode: 'AM0301AA',
    definitiveCode: 'AM0301AB',
    base: '2008M01=100',
  },
  AKI_TJM_N: {
    key: 'AKI_TJM_N',
    label: 'Arbetskostnadsindex, tjänstemän, privat sektor, SNI N (uthyrning, fastighetsservice och andra stödtjänster)',
    source: 'scb',
    tablePath: 'AM/AM0301/AM0301A/AKITM07',
    filters: { SNI2007: ['N'] },
    preliminaryCode: 'AM0301AC',
    definitiveCode: 'AM0301AD',
    base: '2008M01=100',
  },
}

export interface IndexValueRow {
  series: string
  /** Första dagen i månaden, 'ÅÅÅÅ-MM-01' */
  period: string
  value_preliminary: number | null
  value_definitive: number | null
}

/** Tabellens fullständiga adress hos SCB. */
export function scbTableUrl(def: ScbIndexSeriesDef): string {
  return `${SCB_API_BASE}/${def.tablePath}`
}

/**
 * Frågan som POST:as mot tabellen. Utan latestMonths hämtas alla månader,
 * med latestMonths bara de senaste.
 */
export function buildScbQuery(def: ScbIndexSeriesDef, latestMonths?: number): object {
  const query: Array<{ code: string; selection: { filter: string; values: string[] } }> = Object.entries(def.filters).map(
    ([code, values]) => ({ code, selection: { filter: 'item', values } }),
  )
  if (latestMonths && latestMonths > 0) {
    query.push({ code: 'Tid', selection: { filter: 'top', values: [String(latestMonths)] } })
  }
  return { query, response: { format: 'json' } }
}

/** Tar bort en inledande BOM och tolkar texten som JSON. */
export function parseScbText(text: string): unknown {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  return JSON.parse(clean)
}

/** '2025M09' blir '2025-09-01', annat ger null. */
export function scbMonthToPeriod(tid: string): string | null {
  const m = /^(\d{4})M(\d{2})$/.exec(tid.trim())
  if (!m) return null
  const month = Number(m[2])
  if (month < 1 || month > 12) return null
  return `${m[1]}-${m[2]}-01`
}

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  // SCB markerar saknat värde med '..' (ibland '.' eller '-')
  if (s === '' || /^[.-]+$/.test(s)) return null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

interface ScbColumn {
  code: string
  type?: string
}

interface ScbDataRow {
  key: string[]
  values: unknown[]
}

/**
 * Tolkar ett svar från SCB (redan JSON-tolkat, eller text med eventuell BOM)
 * till rader för index_values. Kolumnordningen läses ur "columns".
 * Rader där båda värdena saknas tas inte med. Resultatet sorteras på period.
 */
export function parseScbResponse(json: unknown, def: ScbIndexSeriesDef): IndexValueRow[] {
  const parsed = typeof json === 'string' ? parseScbText(json) : json
  if (!parsed || typeof parsed !== 'object') throw new Error('SCB-svaret är inte ett JSON-objekt')
  const { columns, data } = parsed as { columns?: ScbColumn[]; data?: ScbDataRow[] }
  if (!Array.isArray(columns) || !Array.isArray(data)) throw new Error('SCB-svaret saknar columns eller data')

  // Nyckelkolumner (d och t) ligger i key, innehållskolumner (c) i values,
  // var och en i den ordning de står i columns.
  const keyCols = columns.filter((c) => c.type !== 'c').map((c) => c.code)
  const valueCols = columns.filter((c) => c.type === 'c').map((c) => c.code)

  const tidIdx = keyCols.indexOf('Tid')
  if (tidIdx < 0) throw new Error('SCB-svaret saknar kolumnen Tid')
  const prelIdx = def.preliminaryCode ? valueCols.indexOf(def.preliminaryCode) : -1
  const defIdx = def.definitiveCode ? valueCols.indexOf(def.definitiveCode) : -1
  if (prelIdx < 0 && defIdx < 0) {
    throw new Error(`SCB-svaret saknar innehållskolumnerna ${[def.preliminaryCode, def.definitiveCode].filter(Boolean).join(', ')}`)
  }

  // Kontrollera att filtren stämmer, så att en annan grupp inte slinker in
  const filterChecks = Object.entries(def.filters)
    .map(([code, allowed]) => ({ idx: keyCols.indexOf(code), allowed }))
    .filter((f) => f.idx >= 0)

  const byPeriod = new Map<string, IndexValueRow>()
  for (const row of data) {
    if (!row || !Array.isArray(row.key) || !Array.isArray(row.values)) continue
    if (filterChecks.some((f) => !f.allowed.includes(row.key[f.idx]))) continue
    const period = scbMonthToPeriod(String(row.key[tidIdx] ?? ''))
    if (!period) continue
    const value_preliminary = prelIdx >= 0 ? toNumber(row.values[prelIdx]) : null
    const value_definitive = defIdx >= 0 ? toNumber(row.values[defIdx]) : null
    if (value_preliminary === null && value_definitive === null) continue
    byPeriod.set(period, { series: def.key, period, value_preliminary, value_definitive })
  }

  return [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period))
}

/** Definitivt värde om det finns, annars preliminärt. */
export function indexValue(row: Pick<IndexValueRow, 'value_preliminary' | 'value_definitive'> | null | undefined): number | null {
  if (!row) return null
  return row.value_definitive ?? row.value_preliminary ?? null
}

/** Godtar 'ÅÅÅÅ-MM', 'ÅÅÅÅ-MM-DD' och 'ÅÅÅÅMmm', ger 'ÅÅÅÅ-MM-01'. */
function normalizePeriod(p: string): string | null {
  const scb = scbMonthToPeriod(p)
  if (scb) return scb
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(p.trim())
  return m ? `${m[1]}-${m[2]}-01` : null
}

/**
 * Procentuell förändring av indexet mellan två månader, avrundad till en
 * decimal. Varje månad räknas med indexValue (definitivt före preliminärt).
 * Observera att preliminära och definitiva tal kan skilja sig: en förändring
 * som räknas på ett preliminärt värde kan ändras när SCB publicerar det
 * definitiva, och att blanda de två ger en annan siffra än att jämföra
 * definitivt mot definitivt. Ger null om något av värdena saknas.
 */
export function indexChangePercent(rows: IndexValueRow[], fromPeriod: string, toPeriod: string): number | null {
  const from = normalizePeriod(fromPeriod)
  const to = normalizePeriod(toPeriod)
  if (!from || !to) return null
  const a = indexValue(rows.find((r) => r.period.slice(0, 10) === from))
  const b = indexValue(rows.find((r) => r.period.slice(0, 10) === to))
  if (a === null || b === null || a === 0) return null
  return Math.round(((b - a) / a) * 1000) / 10
}
