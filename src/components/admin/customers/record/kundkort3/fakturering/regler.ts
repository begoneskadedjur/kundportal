// src/components/admin/customers/record/kundkort3/fakturering/regler.ts
// Texterna i Fakturering och intäkter (kundkort 3, etapp 11). Rena
// funktioner med tester (regler.test.ts):
// - faktureringsMening: meningen överst ("Kunden faktureras årsvis i
//   november, en faktura per avtal, ärenden per ärende, via e-post.")
// - periodText: regeln Perioder för ett avtal
// - varforKommande och varforDarefter: Varför den här fakturan? för en
//   kommande faktura, byggd ur planerarens period (PlannedPeriod) och
//   avtalets regel. Samma periodregel som planeraren (contractPlanner
//   iterPeriodsPure): ankarmånaden gäller bara årsvis, halvårsvis och
//   kvartalsvis räknas från startmånaden, och avtalsdagen (start_day) räknas
//   från startdagen.
// Ingen egen periodmatematik här: perioderna och datumen kommer från planen.

export const MANADER = [
  'januari',
  'februari',
  'mars',
  'april',
  'maj',
  'juni',
  'juli',
  'augusti',
  'september',
  'oktober',
  'november',
  'december',
] as const

/** Avtalets fält som reglerna läser */
export interface AvtalsRegel {
  billing_frequency?: string | null
  billing_anchor_month?: number | null
  billing_anchor_mode?: string | null
  contract_start_date?: string | null
  addon_rules?: string | null
}

export type Arendefakturering = 'per_case' | 'monthly_batch'
export type Fakturavag = 'email' | 'einvoice' | 'print'

export interface MeningIn {
  /** Kundens levande avtal */
  avtal: AvtalsRegel[]
  /** Kunden har valt samlingsfaktura (gäller bara med flera avtal) */
  samlingsfaktura: boolean
  arenden: Arendefakturering
  fakturavag: Fakturavag | null
}

const FREKVENS_ORD: Record<string, string> = {
  annual: 'årsvis',
  semi_annual: 'halvårsvis',
  quarterly: 'kvartalsvis',
  monthly: 'månadsvis',
  on_demand: 'vid avrop',
}
const FREKVENS_ORDNING = ['annual', 'semi_annual', 'quarterly', 'monthly', 'on_demand']
const PERIODER_PER_AR: Record<string, number> = { annual: 1, semi_annual: 2, quarterly: 4, monthly: 12 }

/** "A", "A och B", "A, B och C" */
export function upprakna(delar: string[]): string {
  if (delar.length <= 1) return delar[0] ?? ''
  return `${delar.slice(0, -1).join(', ')} och ${delar[delar.length - 1]}`
}

function manadAv(iso: string | null | undefined): number | null {
  if (!iso || iso.length < 7) return null
  const m = Number(iso.slice(5, 7))
  return m >= 1 && m <= 12 ? m : null
}

function dagAv(iso: string): number {
  return Number(iso.slice(8, 10))
}

const foljerAvtalsdagen = (a: AvtalsRegel) => a.billing_anchor_mode === 'start_day' && !!a.contract_start_date

/** Avtalsdagen som text: 2026-06-30 ger "30 juni" */
export function avtalsdagText(iso: string): string {
  const m = manadAv(iso)
  return m ? `${dagAv(iso)} ${MANADER[m - 1]}` : iso
}

/**
 * Månaderna (1 till 12) perioderna börjar i, i månadsordning. Tom lista när
 * rytmen saknar fasta månader (månadsvis, vid avrop) eller inte går att avgöra.
 */
export function periodManader(a: AvtalsRegel): number[] {
  const f = a.billing_frequency ?? null
  const startManad = manadAv(a.contract_start_date)
  if (f === 'annual') {
    const m = foljerAvtalsdagen(a)
      ? startManad
      : a.billing_anchor_month && a.billing_anchor_month >= 1 && a.billing_anchor_month <= 12
        ? a.billing_anchor_month
        : startManad
    return m ? [m] : []
  }
  if (f === 'semi_annual' || f === 'quarterly') {
    if (!startManad) return []
    const steg = f === 'semi_annual' ? 6 : 3
    const ut: number[] = []
    for (let i = 0; i < 12 / steg; i++) ut.push(((startManad - 1 + i * steg) % 12) + 1)
    return ut.sort((x, y) => x - y)
  }
  return []
}

/** Rytmen för en uppsättning avtal: "årsvis i november", "årsvis i juni och november och månadsvis" */
export function rytmText(avtal: AvtalsRegel[]): string | null {
  const perFrekvens = new Map<string, Set<number>>()
  for (const a of avtal) {
    const f = a.billing_frequency ?? null
    if (!f || !FREKVENS_ORD[f]) continue
    const set = perFrekvens.get(f) ?? new Set<number>()
    for (const m of periodManader(a)) set.add(m)
    perFrekvens.set(f, set)
  }
  const delar: string[] = []
  for (const f of FREKVENS_ORDNING) {
    const set = perFrekvens.get(f)
    if (!set) continue
    const manader = [...set].sort((x, y) => x - y).map((m) => MANADER[m - 1])
    delar.push(manader.length > 0 ? `${FREKVENS_ORD[f]} i ${upprakna(manader)}` : FREKVENS_ORD[f])
  }
  return delar.length > 0 ? upprakna(delar) : null
}

const VAG_TEXT: Record<Fakturavag, string> = { email: 'via e-post', einvoice: 'via e-faktura', print: 'via brev' }
const ARENDEN_TEXT: Record<Arendefakturering, string> = { per_case: 'per ärende', monthly_batch: 'samlat per månad' }

/** Meningen överst i Fakturering och intäkter */
export function faktureringsMening(input: MeningIn): string {
  const vag = input.fakturavag ? VAG_TEXT[input.fakturavag] : 'fakturavägen är inte satt'
  const arenden = ARENDEN_TEXT[input.arenden]
  const n = input.avtal.length
  if (n === 0) return `Kunden har inget avtal, ärenden faktureras ${arenden}, ${vag}.`
  const rytm = rytmText(input.avtal)
  if (!rytm) return `${n === 1 ? 'Avtalet' : 'Avtalen'} saknar faktureringsrytm, ärenden faktureras ${arenden}, ${vag}.`
  const fakturor = input.samlingsfaktura && n > 1 ? 'en samlingsfaktura för alla avtal' : 'en faktura per avtal'
  return `Kunden faktureras ${rytm}, ${fakturor}, ärenden ${arenden}, ${vag}.`
}

/** Regeln Perioder för ett avtal: "Årsvis, avtalsåret börjar 1 november" */
export function periodText(a: AvtalsRegel): string {
  const f = a.billing_frequency ?? null
  if (!f || !FREKVENS_ORD[f]) return 'Faktureringsrytm saknas'
  const ord = FREKVENS_ORD[f]
  const rubrik = ord.charAt(0).toUpperCase() + ord.slice(1)
  if (f === 'on_demand') return rubrik
  if (foljerAvtalsdagen(a)) return `${rubrik}, följer avtalsdagen (${avtalsdagText(a.contract_start_date as string)})`
  if (f === 'monthly') return `${rubrik}, en period per kalendermånad`
  const manader = periodManader(a).map((m) => MANADER[m - 1])
  if (manader.length === 0) return `${rubrik}, startdatum saknas`
  if (f === 'annual') return `${rubrik}, avtalsåret börjar 1 ${manader[0]}`
  return `${rubrik}, perioderna börjar 1 ${upprakna(manader)}`
}

// ---------------------------------------------------------------------------
// Varför den här fakturan?

/** En kommande faktura ur planen (BillingPlanEntry och dess PlannedPeriod) */
export interface KommandeIn {
  /** premium | equipment | equipment_monthly | equipment_gap */
  kind: string | null | undefined
  periodStart: string
  periodEnd: string
  invoiceDate: string
  /** Dagen nattjobbet skapar utkastet när den skiljer sig från fakturadatumet */
  creationDate?: string | null
  /** Premiedelen för perioden (planned.amount) */
  amount: number
  /** Premie och utrustning (planned.subtotal) */
  subtotal: number
  /** Årsvärdet som gäller vid periodstart */
  annualInForce?: number | null
  /** Ett utkast för perioden finns redan */
  utkastFinns: boolean
  /** Förlängningsperiod (nästa avtalsår) */
  renewal?: boolean
  /** Perioden ligger på kundens samlingsfaktura */
  consolidated?: boolean
  /** Faktureringsgruppens namn för tilläggsrader */
  billingGroupName?: string | null
}

function dagarMellan(fran: string, till: string): number {
  const a = Date.UTC(Number(fran.slice(0, 4)), Number(fran.slice(5, 7)) - 1, Number(fran.slice(8, 10)))
  const b = Date.UTC(Number(till.slice(0, 4)), Number(till.slice(5, 7)) - 1, Number(till.slice(8, 10)))
  return Math.round((b - a) / 86_400_000)
}

/** 74591 ger "74 591 kr" (vanligt mellanslag, samma i alla miljöer) */
export function krText(n: number): string {
  const s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${n < 0 ? '-' : ''}${s} kr`
}

/** Hur avtalets perioder börjar, som bisats: "avtalsåret börjar 1 november" */
function periodRegelBisats(a: AvtalsRegel): string | null {
  const f = a.billing_frequency ?? null
  if (!f || f === 'on_demand') return null
  if (foljerAvtalsdagen(a)) return `perioderna följer avtalsdagen ${avtalsdagText(a.contract_start_date as string)}`
  if (f === 'monthly') return 'varje kalendermånad är en period'
  const manader = periodManader(a).map((m) => MANADER[m - 1])
  if (manader.length === 0) return null
  if (f === 'annual') return `avtalsåret börjar 1 ${manader[0]}`
  return `perioderna börjar 1 ${upprakna(manader)}`
}

/**
 * Varför den här fakturan finns, med det datum och den summa planen räknat
 * fram. avtal = avtalet perioden hör till (null för samlingsfakturan när
 * avtalet inte går att avgöra).
 */
export function varforKommande(e: KommandeIn, avtal: AvtalsRegel | null): string {
  const delar: string[] = []
  const period = `${e.periodStart} till ${e.periodEnd}`
  const kind = e.kind ?? 'premium'
  if (kind === 'premium') {
    const f = avtal?.billing_frequency ?? null
    const regel = avtal ? periodRegelBisats(avtal) : null
    if (f && FREKVENS_ORD[f] && f !== 'on_demand') {
      delar.push(`Avtalet faktureras ${FREKVENS_ORD[f]}${regel ? ` och ${regel}` : ''}.`)
      const n = PERIODER_PER_AR[f]
      if (e.annualInForce && n) {
        delar.push(
          n === 1
            ? `Årspremien ${krText(e.annualInForce)} faktureras för perioden ${period}.`
            : `Årspremien ${krText(e.annualInForce)} delas i ${n} lika delar, ${krText(e.amount)} för perioden ${period}.`
        )
      } else {
        delar.push(`Premien för perioden ${period} är ${krText(e.amount)}.`)
      }
    } else {
      delar.push(`Premien för perioden ${period} är ${krText(e.amount)}.`)
    }
    const tillagg = Math.round(e.subtotal - e.amount)
    if (tillagg > 0) delar.push(`Tilläggsstationer på samma faktura ger ${krText(tillagg)}.`)
  } else if (kind === 'equipment_monthly') {
    delar.push(`Tilläggsstationer som debiteras per styck och månad faktureras varje månad, här perioden ${period}.`)
  } else if (kind === 'equipment_gap') {
    delar.push(`Stationer som satts ut mitt i en period faktureras från utsättningen till periodens slut, här ${period}.`)
  } else {
    delar.push(
      avtal?.addon_rules === 'v2'
        ? `Tilläggsstationerna följer premien: de faktureras med premiens perioder, en faktura per enhetens referenskod, här perioden ${period}.`
        : `Tilläggsstationerna faktureras på egen faktura i samband med årsfakturan, här perioden ${period}.`
    )
  }
  if (e.billingGroupName) delar.push(`Raderna hör till faktureringsgruppen ${e.billingGroupName}.`)
  if (e.consolidated) delar.push('Perioden ligger på kundens samlingsfaktura, en rad per avtal.')
  if (e.renewal) delar.push('Perioden hör till nästa avtalsår och kom med i planen när sista uppsägningsdag passerat.')

  const fore = dagarMellan(e.invoiceDate, e.periodStart)
  delar.push(
    fore > 0
      ? `Fakturan skickas ${e.invoiceDate}, ${fore} ${fore === 1 ? 'dag' : 'dagar'} före periodstart, så kunden betalar i förskott.`
      : `Fakturan skickas ${e.invoiceDate}.`
  )
  if (e.utkastFinns) delar.push('Utkastet finns redan och skickas till Fortnox när det godkänts.')
  else delar.push(`Utkastet skapas ${e.creationDate && e.creationDate !== e.invoiceDate ? e.creationDate : e.invoiceDate} och väntar sedan på godkännande.`)
  return delar.join(' ')
}

/** Perioden efter de planerade: avtalet rullar vidare om det inte sägs upp */
export function varforDarefter(b: { periodStart: string; periodEnd: string; planDate: string; noticeDeadline: string | null }): string {
  return (
    `Avtalet löper vidare. Perioden ${b.periodStart} till ${b.periodEnd} planeras först när sista uppsägningsdag passerat` +
    (b.noticeDeadline ? ` (${b.noticeDeadline})` : '') +
    `, och utkastet skapas ${b.planDate} om avtalet inte sägs upp.`
  )
}
