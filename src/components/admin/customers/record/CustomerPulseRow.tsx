// src/components/admin/customers/record/CustomerPulseRow.tsx
//
// Nyckeltalsraden överst på Översikt (sektionen Läget). Kundens hälsa på tre
// sekunder, utan att scrolla en lista.
//
// Samma uttryck som flikarna Ärenden och Utrustning: versal rubrik med linje
// under och stora tunna siffror med lodräta linjer emellan. Alla tal i
// tabular-nums så kolumnerna står stilla vid omhämtning.

import {
  formatDateSv,
  formatKr,
  type RecordCase,
  type RecordContract,
  type RecordInspectionSession,
  type RecordInvoice,
} from '../../../../hooks/useCustomerRecord'
import { contractState } from '../../../../utils/contractLifecycle'
import { sessionLateness } from '../../../../utils/caseCategory'
import { Sektion, Siffra, Siffror, type SiffraTon } from './kundkort2/ui'

interface Props {
  contracts: RecordContract[]
  annualValue: number
  cases: RecordCase[]
  inspections: RecordInspectionSession[]
  invoices: RecordInvoice[]
}

type Tone = 'neutral' | 'warn' | 'bad' | 'good'

interface Stat {
  label: string
  value: string
  hint?: string | null
  tone: Tone
}

const TONE: Record<Tone, SiffraTon> = { neutral: 'neutral', good: 'gron', warn: 'gul', bad: 'rod' }

export default function CustomerPulseRow({
  contracts,
  annualValue,
  cases,
  inspections,
  invoices,
}: Props) {
  const live = contracts.filter((c) => contractState(c) !== 'ended')
  const running = live.filter((c) => contractState(c) === 'terminated-running').length

  const today = new Date().toISOString()
  const nextVisit =
    inspections
      .filter((s) => s.status === 'scheduled' && (s.scheduled_at ?? '') >= today)
      .sort((a, b) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? ''))[0] ?? null
  const lateVisits = inspections.filter(
    (s) => sessionLateness(s.scheduled_at, s.status ?? '') !== 'ontime'
  ).length

  const liveInvoices = invoices.filter((i) => (i.status ?? '') !== 'cancelled')
  const todayKey = today.slice(0, 10)
  // Senaste = den som faktiskt nått kunden eller vars period börjat. Utkast
  // för kommande år ligger med framtida period och är inte "senaste" något.
  const latestInvoice =
    [...liveInvoices]
      .filter((i) => !!i.sent_at || (i.billing_period_start ?? '') <= todayKey)
      .sort((a, b) => (b.billing_period_start ?? '').localeCompare(a.billing_period_start ?? ''))[0] ?? null
  // Bara SKICKADE fakturor kan förfalla — en faktura som väntar på godkännande
  // har aldrig nått kunden, hur gammalt förfallodatumet än är.
  const overdue = liveInvoices.filter(
    (i) =>
      i.due_date &&
      i.due_date < todayKey &&
      ['sent', 'invoiced', 'booked'].includes((i.status ?? '').toLowerCase())
  ).length

  const openCases = cases.filter(
    (c) => !c.completed_date && !['Avslutat', 'Stängt', 'Borttaget'].includes(c.status)
  ).length

  const stats: Stat[] = [
    {
      label: 'Årsvärde',
      value: annualValue > 0 ? formatKr(annualValue) : live.length > 0 ? 'Avrop' : '–',
      // Ett avropsavtal SAKNAR årspremie — allt prissätts per ärende. Noll
      // kronor betyder därför inte "inget avtal", vilket det tidigare påstod.
      hint:
        annualValue > 0
          ? 'ex moms'
          : live.length > 0
            ? 'fasta priser per ärende'
            : 'inget aktivt avtal',
      tone: 'neutral',
    },
    {
      label: 'Aktiva avtal',
      value: String(live.length),
      hint: running > 0 ? `${running} löper ut` : null,
      tone: running > 0 ? 'warn' : 'neutral',
    },
    {
      label: 'Nästa besök',
      value: nextVisit ? formatDateSv(nextVisit.scheduled_at) : '–',
      hint: nextVisit?.technician_name ?? (lateVisits > 0 ? `${lateVisits} försenade` : 'inget bokat'),
      tone: lateVisits > 0 ? 'warn' : nextVisit ? 'neutral' : 'warn',
    },
    {
      label: 'Senaste faktura',
      value: latestInvoice ? formatKr(Number(latestInvoice.subtotal ?? 0)) : '–',
      hint: overdue > 0 ? `${overdue} förfallna` : latestInvoice?.billing_period_start ? formatDateSv(latestInvoice.billing_period_start) : null,
      tone: overdue > 0 ? 'bad' : 'neutral',
    },
    {
      label: 'Öppna ärenden',
      value: String(openCases),
      hint: openCases === 0 ? 'inget pågående' : null,
      tone: 'neutral',
    },
  ]

  return (
    <Sektion rubrik="Läget" label="Läget">
      <Siffror>
        {stats.map((s) => {
          // Tomt värde (–) står nedtonat; varningen följer då med i noten
          const empty = s.value === '–'
          return (
            <Siffra
              key={s.label}
              varde={s.value}
              etikett={s.label}
              not={s.hint}
              ton={empty ? 'tom' : TONE[s.tone]}
              notTon={empty && s.tone !== 'neutral' ? TONE[s.tone] : undefined}
            />
          )
        })}
      </Siffror>
    </Sektion>
  )
}
