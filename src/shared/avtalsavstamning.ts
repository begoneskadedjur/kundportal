// src/shared/avtalsavstamning.ts
// Avstämningen av avtalsfaktureringen (Christian 2026-12-22): avtal mot
// portalens fakturor mot Fortnox, plus nattjobben och signeringarna. Ren modul,
// inga databasanrop. Underlaget läses av api/_lib/avtalsavstamning.ts.
//
// Perioderna räknas fram på nytt ur avtalet med planerarens regler och jämförs
// med fakturorna som finns. Den litar alltså inte på att nattjobbet gjort sitt.
// Inget rättas här: varje avvikelse säger vad som är fel och var det åtgärdas.

import { addDaysIso, computePlannedPeriods, isDueForCreation, type PremiumStep } from './contractPlanner'
import { fortnoxCovers, isCovered, matchModeFor, type ExistingRange } from './contractInvoiceMatch'
import { arNyttAvtal, forslag, normaltForstaDatum, vantarPaGodkannande, type AvtalsKalla, type Beslut } from './nyaAvtal'

/** Fortnox lämnar inte ut något före den här dagen, så äldre perioder går inte att kontrollera. */
export const FORTNOX_FRAN = '2026-02-02'
/** Så länge får en faktura vänta efter sitt datum innan den räknas som bortglömd. */
export const DAGAR_ATT_GODKANNA = 3

export type AvvikelseTyp = 'jobb' | 'signering' | 'period' | 'plan' | 'nytt_avtal' | 'vantar' | 'fortnox'

export const AVVIKELSE_RUBRIK: Record<AvvikelseTyp, string> = {
  jobb: 'Nattjobb som inte gick klart',
  signering: 'Signerade avtal utan kund',
  period: 'Perioder utan faktura',
  plan: 'Avtal som inte kan faktureras automatiskt',
  nytt_avtal: 'Nya avtal som borde ha fakturerats',
  vantar: 'Fakturor som väntar efter sitt datum',
  fortnox: 'Portalen och Fortnox säger olika',
}
export const AVVIKELSE_ORDNING: AvvikelseTyp[] = ['jobb', 'signering', 'period', 'plan', 'nytt_avtal', 'vantar', 'fortnox']

export interface Avvikelse {
  /** Samma avvikelse har samma nyckel från dag till dag */
  nyckel: string
  typ: AvvikelseTyp
  namn: string
  text: string
  /** Exkl. moms, när det går att säga */
  belopp: number | null
  avtalId: string | null
  /** Kundkortet (huvudkontoret för en enhet) */
  kundId: string | null
  fakturaId: string | null
}

export interface AvstamningAvtal extends AvtalsKalla {
  id: string
  customer_id: string | null
  company_name?: string | null
  organization_number?: string | null
  effective_end_date?: string | null
  billing_anchor_month?: number | null
  billing_anchor_mode?: string | null
}
export interface AvstamningKund {
  id: string
  company_name: string | null
  site_name: string | null
  organization_number?: string | null
  customer_number: number | string | null
  parent_customer_id: string | null
}
export interface AvstamningFaktura {
  id: string
  invoice_number: string | null
  invoice_type: string | null
  status: string | null
  customer_id: string | null
  customer_name: string | null
  contract_id: string | null
  /** Avtalen på en samlingsfakturas rader */
  radAvtal: string[]
  contract_invoice_kind: string | null
  is_consolidated: boolean | null
  is_historical: boolean | null
  billing_period_start: string | null
  billing_period_end: string | null
  subtotal: number
  /** Inkl. moms */
  total_amount?: number
  /** Skattereduktionen i Fortnox */
  rot_rut_fortnox_amount?: number | null
  /** Fakturadatum, svensk dag */
  datum: string
  sent_at: string | null
  fortnox_document_number: string | null
}
export interface AvstamningFortnox { dokumentnummer: number; fakturadatum: string; kundnummer: string; netto: number; totalt?: number; makulerad: boolean; kredit: boolean }
export interface AvstamningJobb { job_name: string; status: string; started_at: string; finished_at: string | null; error_message: string | null }

export interface AvstamningUnderlag {
  /** Svensk dag */
  idag: string
  nu: Date
  avtal: AvstamningAvtal[]
  kunder: AvstamningKund[]
  steg: Array<PremiumStep & { contract_id: string }>
  /** Utan makulerade */
  fakturor: AvstamningFaktura[]
  fortnox: AvstamningFortnox[]
  /** När Fortnox-spegeln senast lästes klart, null = okänt */
  fortnoxLast: string | null
  jobb: AvstamningJobb[]
  /** Senaste beslutet under Nya avtal per avtal */
  beslut: Map<string, Beslut>
}

/** Jobben som fakturorna hänger på, med namnet som visas. */
export const BEVAKADE_JOBB: Record<string, string> = {
  'generate-continuing-contracts': 'Skapa avtalsfakturor',
  'signering-omkorning': 'Köra om misslyckade signeringar',
  'sync-oneflow': 'Synka avtal från Oneflow',
  'expire-contracts': 'Avsluta uppsagda avtal',
  'contract-renewal-watch': 'Bevaka förlängningar',
  'reactivate-paused-billing': 'Starta pausad fakturering',
  'addon-auto-decide': 'Besluta tilläggsstationer',
  'fortnox-fakturaspegel': 'Läsa fakturor från Fortnox',
  'fortnox-skapa-portalfakturor': 'Lägga in fakturor skickade direkt i Fortnox',
}
const TIMMAR_JOBB = 27
/** Databasens vanligaste fel på svenska, övriga visas som de är */
const felText = (s: string | null) => !s ? 'okänt fel' : /statement timeout/i.test(s) ? 'databasen svarade inte i tid' : s

const kr = (n: number) => `${n.toLocaleString('sv-SE', { maximumFractionDigits: 0 })} kr`
/** Skillnad på exakt 25 %: samma pris, men inkl. moms på ena stället och exkl. på det andra */
const momsText = (portal: number, fortnox: number) =>
  Math.abs(fortnox - portal * 1.25) <= 5 ? `Skillnaden är momsen: portalen räknar ${kr(fortnox)} som priset inkl. moms, Fortnox som priset exkl. moms.`
  : Math.abs(portal - fortnox * 1.25) <= 5 ? `Skillnaden är momsen: Fortnox räknar ${kr(portal)} som priset inkl. moms, portalen som priset exkl. moms.`
  : 'Kontrollera vilket belopp som gäller.'
const testkund = (namn: string | null | undefined) => /^(demo ab|övning)(\s|$)/i.test((namn ?? '').trim())
const importerat = (c: AvtalsKalla) => c.template_id === 'imported' || (c.oneflow_contract_id ?? '').startsWith('imported-')

/** Org.nr utan bindestreck och sekel, tomt när det inte är ett helt nummer */
const orgnr = (v: string | null | undefined) => { const n = (v ?? '').replace(/\D/g, ''); return n.length >= 10 ? n.slice(-10) : '' }
const namnnyckel = (v: string | null | undefined) => (v ?? '').toLowerCase().replace(/\b(ab|aktiebolag)\b/g, '').replace(/[^a-zåäö0-9]/g, '')

function jobbAvvikelser(u: AvstamningUnderlag): Avvikelse[] {
  const ut: Avvikelse[] = []
  for (const [jobb, namn] of Object.entries(BEVAKADE_JOBB)) {
    const korningar = u.jobb.filter((j) => j.job_name === jobb).sort((a, b) => b.started_at.localeCompare(a.started_at))
    const senaste = korningar[0]
    // Ett jobb som aldrig körts är nyss driftsatt
    if (!senaste) continue
    const timmar = (iso: string) => (u.nu.getTime() - new Date(iso).getTime()) / 3600000
    let text: string | null = null
    if (timmar(senaste.started_at) > TIMMAR_JOBB) text = `Har inte körts sedan ${senaste.started_at.slice(0, 10)}.`
    else if (senaste.status === 'failed') text = `Misslyckades: ${felText(senaste.error_message)}.`
    else if (senaste.status === 'partial') text = `Gick bara delvis klart: ${felText(senaste.error_message)}.`
    else if (senaste.status === 'running' && timmar(senaste.started_at) > 0.5) text = 'Startade men blev aldrig klart.'
    if (text) {
      ut.push({ nyckel: `jobb|${jobb}|${senaste.started_at.slice(0, 10)}`, typ: 'jobb', namn, text: `${text} Jobbet försöker igen vid nästa körning.`, belopp: null, avtalId: null, kundId: null, fakturaId: null })
    }
  }
  return ut
}

/** Alla avvikelser, i den ordning de bör tas om hand. */
export function stamAvAvtal(u: AvstamningUnderlag): { avvikelser: Avvikelse[]; avtal: number; aldrePerioder: number } {
  const ut: Avvikelse[] = jobbAvvikelser(u)
  const kundMap = new Map(u.kunder.map((k) => [k.id, k]))
  const fxMap = new Map(u.fortnox.map((f) => [String(f.dokumentnummer), f]))
  const kopplade = new Set(u.fakturor.map((f) => f.fortnox_document_number).filter(Boolean).map(String))
  const igar = addDaysIso(u.idag, -1)
  let aldrePerioder = 0
  let antalAvtal = 0

  const stegPer = new Map<string, PremiumStep[]>()
  for (const s of u.steg) stegPer.set(s.contract_id, [...(stegPer.get(s.contract_id) ?? []), s])
  const fakturorPer = new Map<string, AvstamningFaktura[]>()
  for (const f of u.fakturor) if (f.customer_id) fakturorPer.set(f.customer_id, [...(fakturorPer.get(f.customer_id) ?? []), f])

  const medAvtal = new Set(u.avtal.map((c) => c.customer_id).filter(Boolean))

  for (const c of u.avtal) {
    if (c.type !== 'contract' || !['signed', 'active'].includes(c.status ?? '')) continue
    const kund = c.customer_id ? kundMap.get(c.customer_id) : undefined
    const namn = kund?.company_name || kund?.site_name || c.company_name || 'Namn saknas'
    if (testkund(namn)) continue
    const kundId = kund?.parent_customer_id ?? kund?.id ?? null
    const bas = { namn, avtalId: c.id, kundId, fakturaId: null }
    antalAvtal++

    if (!kund) {
      const varde = Number(c.annual_value) || Number(c.total_value) || null
      const signerat = `Avtalet signerades ${(c.signed_at ?? c.created_at ?? '').slice(0, 10)}`
      const samma = u.kunder.filter((k) => (!!orgnr(c.organization_number) && orgnr(k.organization_number) === orgnr(c.organization_number)) || (!!namnnyckel(c.company_name) && namnnyckel(k.company_name) === namnnyckel(c.company_name)))
      const aktiv = samma.find((k) => medAvtal.has(k.id))
      const finns = aktiv ?? samma[0]
      const text = aktiv
        ? `${signerat} och är inte kopplat till någon kund. Kunden finns redan${aktiv.customer_number ? ` (${aktiv.customer_number})` : ''} med ett annat aktivt avtal, så det här är troligen en dubblett.`
        : finns
          ? `${signerat} men är inte kopplat till kunden, som är upplagd utan avtal. Avtalet faktureras inte från portalen.`
          : `${signerat} men kunden är inte upplagd. Avtalet faktureras inte från portalen.`
      ut.push({ ...bas, kundId: finns?.parent_customer_id ?? finns?.id ?? null, nyckel: `signering|${c.id}`, typ: 'signering', text, belopp: varde })
      continue
    }
    if (c.billing_active === false) continue

    const steg = stegPer.get(c.id) ?? []
    const mina = fakturorPer.get(kund.id) ?? []
    const premie = mina.filter(
      (f) => (f.contract_invoice_kind ?? 'premium') === 'premium' && !!f.billing_period_start &&
        (f.contract_id === c.id || f.radAvtal.includes(c.id) || (f.contract_id == null && !f.is_consolidated && f.invoice_type === 'contract'))
    )
    const beslut = u.beslut.get(c.id) ?? null

    // Väntar under Nya avtal: tas där, inte som saknade perioder
    if (arNyttAvtal(c) && vantarPaGodkannande({ harFakturor: premie.length > 0, beslut, pausad: false })) {
      const f = forslag(c, steg.length ? Number(steg[0].annual_value) || null : null, namn)
      if (f.form === 'premie' && f.start && normaltForstaDatum(f.start, f.intervall) < u.idag) {
        ut.push({ ...bas, nyckel: `nytt_avtal|${c.id}`, typ: 'nytt_avtal', text: `Första fakturan skulle ha gått ${normaltForstaDatum(f.start, f.intervall)}. Avtalet börjar gälla ${f.start}. Godkänn det under Nya avtal.`, belopp: f.pris })
      }
      continue
    }

    const harPremie = Number(c.annual_value) > 0 || steg.some((s) => Number(s.annual_value) > 0)
    if (!harPremie) continue
    if (c.terminated_at && !c.effective_end_date && !c.contract_end_date) continue

    const saknas = [
      !(c.contract_start_date || c.start_date) && 'startdatum',
      (!c.billing_frequency || c.billing_frequency === 'on_demand') && 'faktureringsintervall',
    ].filter(Boolean)
    if (saknas.length > 0) {
      ut.push({ ...bas, nyckel: `plan|${c.id}|${saknas.join('+')}`, typ: 'plan', text: `Avtalet har en årspremie men saknar ${saknas.join(' och ')}, så inga fakturor skapas.`, belopp: Number(c.annual_value) || null })
      continue
    }

    const mode = matchModeFor(c)
    const finns: ExistingRange[] = premie.map((f) => ({ id: f.id, status: f.status, invoice_number: f.invoice_number, start: f.billing_period_start as string, end: f.billing_period_end ?? (f.billing_period_start as string) }))
    const importer = mina
      .filter((f) => f.is_historical && (f.invoice_number ?? '').startsWith('F-') && f.billing_period_start && f.billing_period_end)
      .map((f) => ({ start: f.billing_period_start as string, end: f.billing_period_end as string }))
    const planerade = computePlannedPeriods(
      {
        annual_value: c.annual_value ?? null, contract_start_date: c.contract_start_date ?? c.start_date ?? null, contract_end_date: c.contract_end_date ?? null,
        terminated_at: c.terminated_at ?? null, effective_end_date: c.effective_end_date ?? null, billing_frequency: c.billing_frequency ?? null,
        billing_anchor_month: c.billing_anchor_month ?? null, billing_active: true, notice_period_months: c.notice_period_months ?? null,
        renewal_mode: c.renewal_mode ?? null, billing_anchor_mode: c.billing_anchor_mode ?? null,
      },
      // Per i går: planeraren lägger aldrig ett fakturadatum före planeringsdagen,
      // så med dagens datum skulle en försenad första faktura aldrig synas
      { steps: steg, window: 'binding', today: igar }
    )
    for (const p of planerade) {
      if (p.amount <= 0) continue
      // Nattjobbet ska ha skapat den senast i går
      if (p.periodStart > u.idag && !isDueForCreation(p, igar)) continue
      if (isCovered({ start: p.periodStart, end: p.periodEnd }, finns, mode) || fortnoxCovers(p, importer, mode)) continue
      if (p.periodStart < FORTNOX_FRAN) { aldrePerioder++; continue }
      const nummer = String(kund.customer_number ?? kundMap.get(kund.parent_customer_id ?? '')?.customer_number ?? '')
      const traff = nummer
        ? u.fortnox.find((f) => f.kundnummer === nummer && !f.makulerad && !kopplade.has(String(f.dokumentnummer)) && Math.abs(f.netto - p.amount) < 1 &&
            f.fakturadatum >= addDaysIso(p.periodStart, -60) && f.fakturadatum <= addDaysIso(p.periodStart, 60))
        : undefined
      const text = traff
        ? `Perioden ${p.periodStart} till ${p.periodEnd} saknar faktura i portalen, men Fortnox-faktura ${traff.dokumentnummer} har samma belopp och är inte kopplad.`
        : `Perioden ${p.periodStart} till ${p.periodEnd} har ingen faktura, varken i portalen eller i Fortnox.${importerat(c) ? ' Avtalet är importerat och förnyas inte av nattjobbet, planera fakturorna i kundkortet.' : ''}`
      ut.push({ ...bas, nyckel: `period|${c.id}|${p.periodStart}`, typ: 'period', text, belopp: Math.round(p.amount) })
    }
  }

  const forSent = addDaysIso(u.idag, -DAGAR_ATT_GODKANNA)
  for (const f of u.fakturor) {
    if (testkund(f.customer_name)) continue
    const kund = f.customer_id ? kundMap.get(f.customer_id) : undefined
    const bas = { namn: f.customer_name || kund?.company_name || 'Namn saknas', avtalId: f.contract_id, kundId: kund?.parent_customer_id ?? kund?.id ?? null, fakturaId: f.id }
    const nr = f.invoice_number ?? 'Fakturan'
    if (['pending_approval', 'ready', 'draft'].includes(f.status ?? '')) {
      if (f.datum <= forSent && !f.fortnox_document_number) {
        ut.push({ ...bas, nyckel: `vantar|${f.id}`, typ: 'vantar', text: `${nr} har fakturadatum ${f.datum} och ${f.status === 'ready' ? 'är godkänd men inte skickad' : 'är inte godkänd'}.`, belopp: f.subtotal })
      }
      continue
    }
    const doc = f.fortnox_document_number
    if (!doc) continue
    const fx = fxMap.get(String(doc))
    if (!fx) {
      // Skickad efter senaste läsningen: kan inte finnas i spegeln än
      const kontrollerbar = !!u.fortnoxLast && f.datum >= FORTNOX_FRAN && (f.sent_at ?? f.datum) < u.fortnoxLast
      if (kontrollerbar) ut.push({ ...bas, nyckel: `fortnox|${f.id}|saknas`, typ: 'fortnox', text: `${nr} pekar på Fortnox-faktura ${doc}, som inte finns i Fortnox.`, belopp: f.subtotal })
    } else if (fx.makulerad) {
      ut.push({ ...bas, nyckel: `fortnox|${f.id}|makulerad`, typ: 'fortnox', text: `${nr} är makulerad i Fortnox (${doc}) men inte i portalen.`, belopp: f.subtotal })
    } else if (Math.abs(fx.netto - f.subtotal) > 1) {
      // ROT/RUT: portalen bär ibland beloppet efter avdraget, Fortnox före. Samma pris.
      const avdrag = Number(f.rot_rut_fortnox_amount) || 0
      if (avdrag > 0 && fx.totalt != null && f.total_amount != null && Math.abs(fx.totalt - avdrag - f.total_amount) <= 2) continue
      ut.push({ ...bas, nyckel: `fortnox|${f.id}|${fx.netto}`, typ: 'fortnox', text: `${nr} är ${kr(f.subtotal)} i portalen men ${kr(fx.netto)} i Fortnox (${doc}). ${momsText(f.subtotal, fx.netto)}`, belopp: Math.round(fx.netto - f.subtotal) })
    }
  }

  const ordning = (a: Avvikelse) => AVVIKELSE_ORDNING.indexOf(a.typ)
  ut.sort((a, b) => ordning(a) - ordning(b) || a.namn.localeCompare(b.namn, 'sv') || a.nyckel.localeCompare(b.nyckel))
  return { avvikelser: ut, avtal: antalAvtal, aldrePerioder }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Mejlet: det nya först, det som redan stått med som en rad. */
export function avstamningsMejl(input: { avvikelser: Avvikelse[]; tidigare: Set<string>; avtal: number; lank: string }): { amne: string; html: string; text: string } {
  const nya = input.avvikelser.filter((a) => !input.tidigare.has(a.nyckel))
  const kvar = input.avvikelser.length - nya.length
  const amne = nya.length > 0
    ? `Avtalsfakturering: ${nya.length} ${nya.length === 1 ? 'ny sak' : 'nya saker'} att titta på`
    : kvar > 0 ? `Avtalsfakturering: inget nytt, ${kvar} kvar sedan tidigare` : 'Avtalsfakturering: allt stämmer'
  const inledning = `${input.avtal} avtal är jämförda med portalens fakturor och Fortnox.`
  const slut = kvar > 0 ? `${nya.length > 0 ? 'Dessutom är' : 'Inget nytt sedan förra mejlet,'} ${kvar} ${kvar === 1 ? 'sak' : 'saker'} kvar sedan tidigare.` : nya.length === 0 ? 'Allt stämmer.' : ''
  const p = (s: string, stil = '') => `<p style="margin: 0 0 14px; font-size: 15px; color: #334155; line-height: 1.5;${stil}">${s}</p>`
  let html = p(esc(inledning))
  let text = `${inledning}\n`
  for (const typ of AVVIKELSE_ORDNING) {
    const rader = nya.filter((a) => a.typ === typ)
    if (rader.length === 0) continue
    html += `<h3 style="margin: 22px 0 8px; font-size: 16px; color: #0f172a;">${esc(AVVIKELSE_RUBRIK[typ])}</h3>`
    text += `\n${AVVIKELSE_RUBRIK[typ]}\n`
    for (const a of rader.slice(0, 15)) {
      const belopp = a.belopp && typ !== 'fortnox' ? `, ${kr(a.belopp)}` : ''
      html += p(`<strong>${esc(a.namn)}${belopp}</strong><br>${esc(a.text)}`)
      text += `${a.namn}${belopp}: ${a.text}\n`
    }
    if (rader.length > 15) { html += p(`och ${rader.length - 15} till.`); text += `och ${rader.length - 15} till.\n` }
  }
  if (slut) { html += p(esc(slut)); text += `\n${slut}\n` }
  html += `<p style="margin: 22px 0 0;"><a href="${esc(input.lank)}" style="display: inline-block; padding: 11px 18px; border-radius: 8px; background: #20c58f; color: #06281d; font-weight: 600; font-size: 15px; text-decoration: none;">Öppna avstämningen</a></p>`
  text += `\nÖppna avstämningen: ${input.lank}\n`
  return { amne, html, text }
}
