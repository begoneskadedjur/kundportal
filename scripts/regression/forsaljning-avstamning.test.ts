// Avstämning av sidan Försäljning och marknad mot handavstämningen 2026-12-02 (ekonomi.json).
// Bara läsning: anropar forsaljning_oversikt() med service role mot prod.
//
// Kör från repots rot:
//   AVSTAMNING=1 npx vitest run scripts/regression/forsaljning-avstamning.test.ts
//
// Facit gäller fakturor daterade 2026-10-05 till 2026-12-01 som de såg ut i Fortnox 2026-12-02.
// En kredit eller makulering i Fortnox senare som rör perioden ändrar talen; då ska skillnaden
// gå att peka ut i forsaljning_fakturaklass, inte i reglerna.
//
// Känd och avsiktlig avvikelse: kund 5006 är märkt ramkund i forsaljning_kundmarkning och
// märkningen går före textreglerna. Faktura 1060 (1 554 kr, portalens adhoc på avtalskundens ärende)
// var merförsäljning i handavstämningen och är ramkund här.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const RUN = process.env.AVSTAMNING === '1'

function envFile(path: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

const FLYTT_1060 = 1554

const FACIT = {
  grupper: {
    engang_ny: 489898,
    engang_aterkommande: 193330,
    engang_ramkund: 30544 + FLYTT_1060,
    merforsaljning: 278893 - FLYTT_1060,
    avtal_nytt: 101464,
    avtal_lopande: 1312575,
    ovrigt: 20000,
  } as Record<string, number>,
  totalt: 2426703,
  portal: 1253423,
  fortnox: 1173281,
  sparat_webb: 97313,
  annonskostnad: 144830,
  antal_fakturor: 237,
  antal_krediter: 19,
  unika_kunder: 144,
}

interface Oversikt {
  belopp: number
  antal_fakturor: number
  antal_krediter: number
  unika_kunder: number
  annonskostnad: number
  grupper: Record<string, { belopp: number }>
  kanal: Record<'portal' | 'fortnox', { belopp: number }>
  sparat: { webb: { belopp: number; antal: number } }
  serie_manad: { manad: string; belopp: number }[]
}

describe.skipIf(!RUN)('Försäljning och marknad mot avstämningen 2026-12-02', () => {
  it('forsaljning_oversikt 2026-10-05 till 2026-12-01 ger facit', async () => {
    const env = envFile('.env')
    const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    const { data, error } = await sb.rpc('forsaljning_oversikt', { p_fran: '2026-10-05', p_till: '2026-12-01' })
    if (error) throw error
    const o = data as Oversikt

    for (const [grupp, belopp] of Object.entries(FACIT.grupper)) {
      expect(o.grupper[grupp]?.belopp, grupp).toBe(belopp)
    }
    expect(o.belopp).toBe(FACIT.totalt)
    // Kanalerna avrundas var för sig: 1 253 423 + 1 173 281 = 2 426 704
    expect(o.kanal.portal.belopp).toBe(FACIT.portal)
    expect(o.kanal.fortnox.belopp).toBe(FACIT.fortnox)
    expect(o.sparat.webb.belopp).toBe(FACIT.sparat_webb)
    expect(o.annonskostnad).toBe(FACIT.annonskostnad)
    expect(o.antal_fakturor).toBe(FACIT.antal_fakturor)
    expect(o.antal_krediter).toBe(FACIT.antal_krediter)
    expect(o.unika_kunder).toBe(FACIT.unika_kunder)

    // Månadsserien går utanför perioden (hela året) och oktober är hel månad
    const okt = o.serie_manad.find((m) => m.manad === '2026-10')
    expect(o.serie_manad[0]?.manad).toBe('2026-01')
    expect(okt?.belopp).toBe(1309122)
  })

  it('forsaljning_manader ger handavstämningens månadssummor', async () => {
    const env = envFile('.env')
    const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    const { data, error } = await sb.rpc('forsaljning_manader', { p_fran: '2026-02-01', p_till: '2026-11-30' })
    if (error) throw error
    const manader = data as { manad: string; belopp: number; annonskostnad: number; status: string }[]
    const facit: Record<string, [number, number]> = {
      '2026-02': [805187, 0], '2026-03': [1255830, 0], '2026-04': [1053538, 0], '2026-05': [866043, 0],
      '2026-06': [1308824, 0], '2026-07': [706502, 30299], '2026-08': [950447, 17103], '2026-09': [1045691, 13558],
      '2026-10': [1309122, 82309], '2026-11': [1400847, 60500],
    }
    for (const m of manader) {
      expect([m.manad, m.belopp, m.annonskostnad]).toEqual([m.manad, ...facit[m.manad]])
      expect(m.status).toBe('klar')
    }
  })
})
