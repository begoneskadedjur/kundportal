// api/_lib/scbIndexSync.ts
// Hämtningen av Arbetskostnadsindex (AKI) från SCB:s öppna API till tabellen
// index_values. Delas av cron-jobbet api/cron/sync-scb-index (dagligen) och
// api/index/sync-now (knappen "Hämta från SCB nu" för admin och koordinator).
//
// Hämtar alla månader för varje serie i INDEX_SERIES (src/shared/indexSeries),
// en serie i taget med en kort paus emellan (SCB begränsar anropstakten).
// Upsert på (series, period), så reviderade tal och nya definitiva värden
// skriver över tidigare rader. Fel i en serie stoppar inte nästa; körningen
// får då status 'partial'.

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  INDEX_SERIES,
  buildScbQuery,
  parseScbResponse,
  parseScbText,
  scbTableUrl,
  type IndexValueRow,
  type ScbIndexSeriesDef,
} from '../../src/shared/indexSeries'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = SupabaseClient<any, any, any>

const FETCH_TIMEOUT_MS = 20000
const PAUSE_BETWEEN_SERIES_MS = 1500
const UPSERT_CHUNK = 500

type SeriesResult = {
  series: string
  rows: number
  latest_period: string | null
  latest: IndexValueRow[]
  written: number
  error?: string
}

export type ScbSyncSummary = {
  dry: boolean
  series: Array<{
    series: string
    rows: number
    written: number
    latest_period: string | null
    latest?: IndexValueRow[]
    error?: string
  }>
}

export type ScbSyncResult = {
  status: 'success' | 'partial' | 'failed'
  summary: ScbSyncSummary
  errorMessage?: string
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchSeries(def: ScbIndexSeriesDef): Promise<IndexValueRow[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(scbTableUrl(def), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(buildScbQuery(def)),
      signal: controller.signal,
    })
    const text = await response.text()
    if (response.status !== 200) {
      throw new Error(`SCB svarade ${response.status} för ${def.key}: ${text.slice(0, 300)}`)
    }
    return parseScbResponse(parseScbText(text), def)
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`SCB svarade inte inom ${FETCH_TIMEOUT_MS / 1000} s för ${def.key}`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

async function writeRows(db: AnyClient, rows: IndexValueRow[], source: string): Promise<number> {
  const now = new Date().toISOString()
  let written = 0
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
    const chunk = rows.slice(i, i + UPSERT_CHUNK).map((r) => ({
      series: r.series,
      period: r.period,
      value_preliminary: r.value_preliminary,
      value_definitive: r.value_definitive,
      source,
      fetched_at: now,
      updated_at: now,
    }))
    const { error } = await db.from('index_values').upsert(chunk, { onConflict: 'series,period' })
    if (error) throw new Error(`Kunde inte spara ${chunk[0]?.series}: ${error.message}`)
    written += chunk.length
  }
  return written
}

/**
 * Hämtar alla serier från SCB och skriver dem (utom i torrkörning) med
 * klienten, som ska ha service role (index_values saknar skrivpolicy).
 */
export async function runScbIndexSync(db: AnyClient, opts: { dry: boolean }): Promise<ScbSyncResult> {
  const dry = opts.dry
  const results: SeriesResult[] = []
  const defs = Object.values(INDEX_SERIES)

  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]
    if (i > 0) await sleep(PAUSE_BETWEEN_SERIES_MS)
    try {
      const rows = await fetchSeries(def)
      if (rows.length === 0) throw new Error(`SCB gav inga värden för ${def.key}`)
      const written = dry ? 0 : await writeRows(db, rows, def.source)
      results.push({
        series: def.key,
        rows: rows.length,
        latest_period: rows[rows.length - 1]?.period ?? null,
        latest: rows.slice(-3),
        written,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[sync-scb-index] ${def.key}:`, message)
      results.push({ series: def.key, rows: 0, latest_period: null, latest: [], written: 0, error: message })
    }
  }

  const failed = results.filter((r) => r.error)
  const status = failed.length === 0 ? 'success' : failed.length === results.length ? 'failed' : 'partial'
  return {
    status,
    summary: {
      dry,
      series: results.map((r) => ({
        series: r.series,
        rows: r.rows,
        written: r.written,
        latest_period: r.latest_period,
        ...(dry ? { latest: r.latest } : {}),
        ...(r.error ? { error: r.error } : {}),
      })),
    },
    errorMessage: failed.length > 0 ? failed.map((r) => `${r.series}: ${r.error}`).join('; ') : undefined,
  }
}
