// src/components/admin/customers/record/AccessAccountsSection.tsx
//
// Kundens inloggning (kundkort 3, etapp 12): vilka hos kunden som kan logga
// in i kundportalen, vad de ser och om de använder den.
//
// Sektioner:
//   Personer med inloggning  personlistan: roll, vad personen ser, senast
//                            inne med rytm och läge. En rad fälls ut med
//                            inloggningar per månad och personens historik.
//   Roller                   vad rollerna betyder (bara kund med enheter)
//   Täckning                 enheter utan ansvarig och ansvariga som är tysta
//   Kontohistorik            inbjudningar, lösenordsutskick och rolländringar
//
// Ingen hantering här (inga formulär). Konton skapas och ändras under
// Användarkonton (Kund), /admin/anvandarkonton-kund.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  customerRowName,
  type RecordAccessData,
  type RecordAccountEvent,
  type RecordCustomer,
  type RecordLoginStats,
} from '../../../../hooks/useCustomerRecord'
import { datum } from '../../../../shared/kundkortTal'
import { Icon } from '../../../icons/Icon'
import { RAD_SEKUNDAR, SEKTION_LANK, TABELL, TABELL_HUVUD } from './kundkort2/styles'
import { Sektion, StatusPunkt } from './kundkort2/ui'

/** aktiv = inne senaste 30 dagarna, tyst = 31 till 89 dagar, kall = tyst 90+, aldrig = har aldrig loggat in */
type PersonStatus = 'active' | 'idle' | 'cold' | 'never'

interface AccessPerson {
  key: string
  userId: string | null
  name: string
  email: string | null
  roleLabel: string
  /** Vad personen ser: "Alla enheter", enhetsnamn, eller null = hela kunden */
  scope: string | null
  /** Alla enhetsnamn när scope är förkortat till ett antal */
  scopeFull: string | null
  status: PersonStatus
  lastLogin: string | null
  daysSince: number | null
  loginCount: number
  activeMonths: number
  /** Inloggningar per månad sedan första inloggningen */
  perManad: number | null
  /** En stapel per månad från kontots första spår till idag */
  band: { month: string; count: number }[]
  /** Antal lösenordsutskick, säger något först när personen aldrig loggat in */
  passwordSends: number
  accountCreated: string | null
  /** Inbjudan som inte besvarats: väntar eller har gått ut */
  inbjudan: 'vantar' | 'utgangen' | null
}

const ROLE_LABEL: Record<string, string> = {
  verksamhetschef: 'Verksamhetschef',
  regionchef: 'Regionchef',
  platsansvarig: 'Platsansvarig',
}

const DAY = 86_400_000

function daysBetween(iso: string | null): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  return Math.floor((Date.now() - t) / DAY)
}

function statusFromDays(days: number | null): PersonStatus {
  if (days === null) return 'never'
  if (days <= 30) return 'active'
  if (days < 90) return 'idle'
  return 'cold'
}

/**
 * Bygger ett band från kontots första månad till innevarande, så tomma
 * månader före kontot fanns aldrig ritas. Utan spår alls: tolv tomma.
 */
function buildBand(stats: RecordLoginStats | undefined, accountCreated: string | null): { month: string; count: number }[] {
  const byMonth = new Map<string, number>()
  for (const m of stats?.monthly ?? []) {
    byMonth.set(String(m.month).slice(0, 7), m.count)
  }

  const now = new Date()
  const end = new Date(now.getFullYear(), now.getMonth(), 1)

  const firstSeen = stats?.first_login ?? accountCreated
  let start = firstSeen ? new Date(firstSeen) : null
  if (start && !Number.isNaN(start.getTime())) {
    start = new Date(start.getFullYear(), start.getMonth(), 1)
  } else {
    start = null
  }

  // Håll bandet läsbart: minst 6, som mest 18 månader.
  const maxMonths = 18
  if (!start) {
    start = new Date(end.getFullYear(), end.getMonth() - 11, 1)
  }
  let span = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1
  if (span > maxMonths) {
    start = new Date(end.getFullYear(), end.getMonth() - (maxMonths - 1), 1)
    span = maxMonths
  }
  if (span < 6) {
    start = new Date(end.getFullYear(), end.getMonth() - 5, 1)
    span = 6
  }

  const out: { month: string; count: number }[] = []
  for (let i = 0; i < span; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    out.push({ month: key, count: byMonth.get(key) ?? 0 })
  }
  return out
}

/** Inloggningar per månad sedan första inloggningen (null utan inloggningar) */
function inloggningarPerManad(stats: RecordLoginStats | undefined): number | null {
  if (!stats || stats.login_count <= 0) return null
  const forsta = stats.first_login ? new Date(stats.first_login).getTime() : NaN
  const manader = Number.isNaN(forsta) ? Math.max(1, stats.active_months) : Math.max(1, (Date.now() - forsta) / (30.4 * DAY))
  return stats.login_count / manader
}

/** Vad personen ser: ett eller två namn skrivs ut, fler blir ett antal */
function scopeFor(names: string[], antal: number): { scope: string; scopeFull: string | null } {
  if (names.length === 0) return { scope: `${antal} ${antal === 1 ? 'enhet' : 'enheter'}`, scopeFull: null }
  if (names.length <= 2) return { scope: names.join(', '), scopeFull: null }
  return { scope: `${names.length} enheter`, scopeFull: names.join(', ') }
}

/** Personlistan: multisite-roller först, sedan kundportal-konton, sist öppna inbjudningar */
export function buildAccessPersons(access: RecordAccessData, customerById?: Map<string, RecordCustomer>): AccessPerson[] {
  const persons: AccessPerson[] = []
  const seenEmails = new Set<string>()
  const now = Date.now()

  const eventsByUser = new Map<string, RecordAccountEvent[]>()
  for (const e of access.accountEvents ?? []) {
    const list = eventsByUser.get(e.user_id) ?? []
    list.push(e)
    eventsByUser.set(e.user_id, list)
  }
  // Senaste obesvarade inbjudan per e-post (konto som aldrig loggat in)
  const inbjudanByEmail = new Map<string, 'vantar' | 'utgangen'>()
  for (const inv of access.invitations) {
    const email = inv.email?.toLowerCase()
    if (!email || inv.accepted_at) continue
    const expired = !!inv.expires_at && new Date(inv.expires_at).getTime() < now
    if (!inbjudanByEmail.has(email) || !expired) inbjudanByEmail.set(email, expired ? 'utgangen' : 'vantar')
  }

  const build = (
    key: string,
    userId: string,
    name: string,
    email: string | null,
    roleLabel: string,
    scope: string | null,
    scopeFull: string | null
  ): AccessPerson => {
    const stats = access.loginStats?.get(userId)
    const events = eventsByUser.get(userId) ?? []
    const invited = events.filter((e) => e.event_type === 'invited')
    const lastLogin = stats?.last_login ?? null
    const days = daysBetween(lastLogin)
    // Kontots startpunkt: inbjudan är sannast, annars första inloggningen.
    const created = invited.length > 0 ? invited[invited.length - 1].created_at : (stats?.first_login ?? null)
    const status = statusFromDays(days)

    return {
      key,
      userId,
      name,
      email,
      roleLabel,
      scope,
      scopeFull,
      status,
      lastLogin,
      daysSince: days,
      loginCount: stats?.login_count ?? 0,
      activeMonths: stats?.active_months ?? 0,
      perManad: inloggningarPerManad(stats),
      band: buildBand(stats, created),
      passwordSends: events.filter((e) => e.event_type === 'password_sent').length,
      accountCreated: created,
      inbjudan: status === 'never' && email ? (inbjudanByEmail.get(email.toLowerCase()) ?? null) : null,
    }
  }

  for (const u of access.multisiteUsers) {
    if (u.email) seenEmails.add(u.email.toLowerCase())

    let scope: string | null = null
    let scopeFull: string | null = null
    if (u.role_type === 'verksamhetschef') {
      scope = 'Alla enheter'
    } else if (u.site_ids && u.site_ids.length > 0) {
      const names = u.site_ids
        .map((id) => {
          const c = customerById?.get(id)
          return c ? customerRowName(c) : null
        })
        .filter((n): n is string => !!n)
      ;({ scope, scopeFull } = scopeFor(names, u.site_ids.length))
    }

    persons.push(build(`roll-${u.id}`, u.user_id, u.display_name || u.email || 'Okänd användare', u.email, ROLE_LABEL[u.role_type] ?? u.role_type, scope, scopeFull))
  }

  for (const p of access.profiles) {
    if (p.email) seenEmails.add(p.email.toLowerCase())
    const row = p.customer_id ? customerById?.get(p.customer_id) : undefined
    persons.push(
      build(
        `profil-${p.user_id}`,
        p.user_id,
        p.display_name || p.email || 'Okänd användare',
        p.email,
        'Kundportal',
        row?.parent_customer_id ? customerRowName(row) : null,
        null
      )
    )
  }

  // Öppna inbjudningar utan matchande konto. Dessa har inget user_id och alltså
  // varken band eller historik, de väntar bara på svar.
  for (const inv of access.invitations) {
    const email = inv.email?.toLowerCase()
    if (!email || seenEmails.has(email)) continue
    if (inv.accepted_at) continue
    seenEmails.add(email)

    const expired = !!inv.expires_at && new Date(inv.expires_at).getTime() < now
    const row = customerById?.get(inv.customer_id)
    persons.push({
      key: `inbjudan-${inv.id}`,
      userId: null,
      name: inv.email,
      email: null,
      roleLabel: 'Kundportal',
      scope: row?.parent_customer_id ? customerRowName(row) : null,
      scopeFull: null,
      status: 'never',
      lastLogin: null,
      daysSince: null,
      loginCount: 0,
      activeMonths: 0,
      perManad: null,
      band: [],
      passwordSends: 0,
      accountCreated: inv.created_at,
      inbjudan: expired ? 'utgangen' : 'vantar',
    })
  }

  // Vakna först, tystaste sist: den som behöver åtgärd hamnar längst ned där
  // ögat landar efter att ha läst sammanfattningen.
  const order: Record<PersonStatus, number> = { active: 0, idle: 1, cold: 2, never: 3 }
  return persons.sort((a, b) => {
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status]
    return b.loginCount - a.loginCount
  })
}

/** Antal personer i avsnittet */
export function countAccessPersons(access: RecordAccessData): number {
  return buildAccessPersons(access).length
}

/** "Loggar in varje vecka", "varje månad" eller "sällan" */
function rytm(p: AccessPerson): string | null {
  // Tyst i 90 dagar: rytmen bakåt säger inget om i dag, läget säger det
  if (p.perManad == null || p.status === 'cold') return null
  if (p.perManad >= 3) return 'Loggar in varje vecka'
  if (p.perManad >= 0.8) return 'Loggar in varje månad'
  return 'Loggar in sällan'
}

/** Läget som platt text med punkt */
function Lage({ p }: { p: AccessPerson }) {
  if (p.status === 'never') {
    if (p.inbjudan === 'utgangen') return <StatusPunkt ton="rod">Inbjudan har gått ut</StatusPunkt>
    if (p.inbjudan === 'vantar') return <StatusPunkt ton="gra">Inbjuden</StatusPunkt>
    return <StatusPunkt ton="gul">Aldrig inloggad</StatusPunkt>
  }
  if (p.status === 'active') return <StatusPunkt ton="gron">Aktiv</StatusPunkt>
  if (p.status === 'idle') return <StatusPunkt ton="gul">Tyst över 30 dagar</StatusPunkt>
  return <StatusPunkt ton="rod">Tyst över 90 dagar</StatusPunkt>
}

interface Props {
  access: RecordAccessData
  /** Kundrader i familjen, för enhetsnamn på roller och konton */
  customerById: Map<string, RecordCustomer>
  /** Enheterna under kunden, driver täckningen */
  units: RecordCustomer[]
  /** Visa i enhetstabellen (avsnittet Enheter och regioner) */
  onVisaEnheter?: () => void
}

const KOLUMNER = 'sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_20px]'

export default function AccessAccountsSection({ access, customerById, units, onVisaEnheter }: Props) {
  const persons = useMemo(() => buildAccessPersons(access, customerById), [access, customerById])
  const [openPerson, setOpenPerson] = useState<string | null>(null)
  const [visaHistorik, setVisaHistorik] = useState(false)

  const eventsByUser = useMemo(() => {
    const m = new Map<string, RecordAccountEvent[]>()
    for (const e of access.accountEvents ?? []) {
      const list = m.get(e.user_id) ?? []
      list.push(e)
      m.set(e.user_id, list)
    }
    return m
  }, [access.accountEvents])

  const anvanda = persons.filter((p) => p.loginCount > 0).length
  const aldrig = persons.filter((p) => p.status === 'never').length
  const kalla = persons.filter((p) => p.status === 'cold').length
  // Regioner är inte enheter (kundkortTal.raknaEnheter)
  const enheter = units.filter((u) => !u.is_regional)
  const flerEnheter = enheter.length > 0

  const hantera = (
    <Link to="/admin/anvandarkonton-kund" className={SEKTION_LANK}>
      <Icon name="kund.portal" size={16} />
      Bjud in eller ändra konton
    </Link>
  )

  return (
    <div className="flex flex-col gap-10 min-w-0">
      <Sektion rubrik="Personer med inloggning" label="Personer med inloggning" hoger={hantera}>
        <p className="text-sm text-slate-400 max-w-[74ch]">Konton skapas och ändras i Användarkonton (Kund). Bjud in eller ändra konton öppnar den sidan.</p>
        {persons.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-700 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-200">Ingen hos kunden har inloggning ännu</p>
            <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
              Bjud in kunden så ser de sina ärenden, stationer och rapporter i kundportalen. Kontot syns sedan här med roll och inloggningar.
            </p>
            <Link to="/admin/anvandarkonton-kund" className={`${RAD_SEKUNDAR} mt-4`}>
              <Icon name="kund.portal" size={20} />
              Bjud in eller ändra konton
            </Link>
          </div>
        ) : (
          <>
            <p className="text-sm text-slate-300 mt-3 mb-3 tabular-nums">
              {anvanda} av {persons.length} {persons.length === 1 ? 'konto har' : 'konton har'} använts.
              {aldrig > 0 && ` ${aldrig} har aldrig loggat in.`}
              {kalla > 0 && ` ${kalla} ${kalla === 1 ? 'har varit tyst' : 'har varit tysta'} i 90 dagar eller mer.`}
            </p>
            <div className={TABELL}>
              <div className={`hidden sm:grid ${KOLUMNER} ${TABELL_HUVUD}`}>
                <span>Person</span>
                <span>Roll</span>
                <span>Ser</span>
                <span>Senast inne</span>
                <span>Läge</span>
                <span />
              </div>
              {persons.map((p) => {
                const events = p.userId ? (eventsByUser.get(p.userId) ?? []) : []
                const kanFallas = events.length > 0 || p.loginCount > 0
                const isOpen = openPerson === p.key
                const r = rytm(p)
                return (
                  <div key={p.key} className="border-t border-slate-800/70 first:border-t-0">
                    <button
                      type="button"
                      onClick={() => setOpenPerson(isOpen ? null : p.key)}
                      disabled={!kanFallas}
                      aria-expanded={kanFallas ? isOpen : undefined}
                      className={`group grid w-full grid-cols-1 ${KOLUMNER} gap-x-3 gap-y-1 px-4 py-2.5 min-h-[44px] text-left text-sm transition-colors hover:bg-slate-800/40 disabled:cursor-default disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f]`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-slate-100">{p.name}</span>
                        {p.email && p.email !== p.name && <span className="block truncate text-xs text-slate-500">{p.email}</span>}
                      </span>
                      <span className="min-w-0 text-slate-300">{p.roleLabel}</span>
                      <span className="min-w-0 text-slate-300 truncate" title={p.scopeFull ?? p.scope ?? undefined}>
                        {p.scope ?? 'Hela kunden'}
                      </span>
                      <span className="min-w-0">
                        {p.lastLogin ? (
                          <>
                            <span className="block tabular-nums text-slate-100">{datum(p.lastLogin)}</span>
                            {r && <span className="block text-xs text-slate-500">{r}</span>}
                          </>
                        ) : (
                          <>
                            <span className="block text-slate-500">Har aldrig loggat in</span>
                            {p.passwordSends > 0 && (
                              <span className="block text-xs text-amber-500">
                                {p.passwordSends} {p.passwordSends === 1 ? 'lösenord skickat' : 'lösenord skickade'}
                              </span>
                            )}
                          </>
                        )}
                      </span>
                      <span className="min-w-0">
                        <Lage p={p} />
                      </span>
                      <span className="hidden sm:flex items-center justify-end">
                        {kanFallas && (
                          <span className={`transition-transform ${isOpen ? 'rotate-90 text-[#20c58f]' : 'text-slate-600 group-hover:text-[#20c58f]'}`}>
                            <Icon name="allman.chevron" size={16} />
                          </span>
                        )}
                      </span>
                    </button>
                    {isOpen && kanFallas && <PersonDetalj p={p} events={events} />}
                  </div>
                )
              })}
            </div>
          </>
        )}
      </Sektion>

      {flerEnheter && (
        <Sektion rubrik="Roller hos en kund med flera enheter" label="Roller">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-3 text-sm">
            <div>
              <p className="font-medium text-slate-100">Verksamhetschef</p>
              <p className="text-slate-400">Ser alla enheter hos kunden.</p>
            </div>
            <div>
              <p className="font-medium text-slate-100">Regionchef</p>
              <p className="text-slate-400">Ser enheterna i sin region.</p>
            </div>
            <div>
              <p className="font-medium text-slate-100">Platsansvarig</p>
              <p className="text-slate-400">Ser en eller några enheter och får rapporterna för dem.</p>
            </div>
          </div>
        </Sektion>
      )}

      {flerEnheter && <Tackning units={enheter} persons={persons} access={access} onVisaEnheter={onVisaEnheter} />}

      <Kontohistorik events={access.accountEvents ?? []} persons={persons} oppen={visaHistorik} onToggle={() => setVisaHistorik((v) => !v)} />
    </div>
  )
}

// ---------------------------------------------------------------------------

/** Utfälld rad: inloggningar per månad och personens historik */
function PersonDetalj({ p, events }: { p: AccessPerson; events: RecordAccountEvent[] }) {
  return (
    <div className="border-t border-slate-800/70 bg-slate-900/60 px-4 py-3 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
      <div className="min-w-0">
        <p className="mb-2 text-[10.5px] uppercase tracking-[.1em] text-slate-500">Inloggningar per månad</p>
        <LoginBand band={p.band} />
        <p className="mt-2 text-xs text-slate-400 tabular-nums">
          {p.loginCount === 0
            ? 'Inga inloggningar.'
            : `${p.loginCount} ${p.loginCount === 1 ? 'inloggning' : 'inloggningar'} under ${p.activeMonths} ${p.activeMonths === 1 ? 'månad' : 'månader'}.`}
          {p.accountCreated ? ` Konto sedan ${datum(p.accountCreated)}.` : ''}
        </p>
      </div>
      <div className="min-w-0">
        <p className="mb-2 text-[10.5px] uppercase tracking-[.1em] text-slate-500">Kontohistorik</p>
        {events.length === 0 ? <p className="text-xs text-slate-500">Inga händelser.</p> : <Handelser events={events} />}
      </div>
    </div>
  )
}

/** Livstidsband: en stapel per månad, höjden skalad mot personens toppmånad. */
function LoginBand({ band }: { band: { month: string; count: number }[] }) {
  if (band.length === 0) return <span className="text-xs text-slate-500">Inga inloggningar</span>
  const max = Math.max(...band.map((b) => b.count), 1)
  return (
    <div>
      <span className="flex h-6 items-end gap-[3px]" aria-hidden>
        {band.map((b) =>
          b.count === 0 ? (
            <span key={b.month} className="block w-[6px] shrink-0 rounded-[1px] bg-slate-700" style={{ height: 2 }} title={`${b.month}: inga inloggningar`} />
          ) : (
            <span
              key={b.month}
              className="block w-[6px] shrink-0 rounded-[1px] bg-[#20c58f]"
              style={{ height: Math.max(4, Math.round((b.count / max) * 24)) }}
              title={`${b.month}: ${b.count} ${b.count === 1 ? 'inloggning' : 'inloggningar'}`}
            />
          )
        )}
      </span>
      <span className="mt-1 block text-[11px] text-slate-500 tabular-nums">
        {band[0]?.month} till {band[band.length - 1]?.month}
      </span>
    </div>
  )
}

const EVENT_LABEL: Record<RecordAccountEvent['event_type'], string> = {
  invited: 'Inbjudan skickad',
  password_sent: 'Nytt lösenord skickat',
  email_changed: 'E-postadress ändrad',
  role_changed: 'Roll ändrad',
  deactivated: 'Åtkomst avstängd',
  reactivated: 'Åtkomst återöppnad',
}

const EVENT_PUNKT: Record<RecordAccountEvent['event_type'], string> = {
  invited: 'bg-[#20c58f]',
  password_sent: 'bg-amber-500',
  email_changed: 'bg-slate-500',
  role_changed: 'bg-slate-500',
  deactivated: 'bg-red-500',
  reactivated: 'bg-[#20c58f]',
}

/** Händelserna som en lista, nyast först */
function Handelser({ events, namnFor }: { events: RecordAccountEvent[]; namnFor?: (e: RecordAccountEvent) => string | null }) {
  const ordnade = [...events].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  return (
    <ul className="text-sm">
      {ordnade.map((e) => {
        const namn = namnFor?.(e) ?? null
        return (
          <li key={e.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 py-1.5 border-b border-slate-800/70 last:border-b-0">
            <span className="text-xs tabular-nums text-slate-500 pt-0.5">{datum(e.created_at)}</span>
            <span className="min-w-0">
              <span className="inline-flex items-center gap-1.5 text-slate-200">
                <span aria-hidden className={`w-2 h-2 rounded-full shrink-0 ${EVENT_PUNKT[e.event_type]}`} />
                {EVENT_LABEL[e.event_type]}
                {namn && <span className="text-slate-400">, {namn}</span>}
              </span>
              {e.note && <span className="block text-xs text-slate-500">{e.note}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Alla händelser för kundens konton bakom en länk */
function Kontohistorik({
  events,
  persons,
  oppen,
  onToggle,
}: {
  events: RecordAccountEvent[]
  persons: AccessPerson[]
  oppen: boolean
  onToggle: () => void
}) {
  const namnByUser = useMemo(() => new Map(persons.filter((p) => p.userId).map((p) => [p.userId as string, p.name])), [persons])
  return (
    <Sektion rubrik="Kontohistorik" label="Kontohistorik">
      {events.length === 0 ? (
        <p className="text-sm text-slate-500">Inga inbjudningar, lösenordsutskick eller rolländringar ännu.</p>
      ) : (
        <>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={oppen}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-sm text-[#20c58f] hover:underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded"
          >
            Inbjudningar, lösenordsutskick och rolländringar ({events.length})
            <span className={`transition-transform ${oppen ? 'rotate-90' : ''}`}>
              <Icon name="allman.chevron" size={16} />
            </span>
          </button>
          {oppen && (
            <div className="mt-2">
              <Handelser events={events} namnFor={(e) => namnByUser.get(e.user_id) ?? e.target_name ?? e.target_email ?? null} />
            </div>
          )}
        </>
      )}
    </Sektion>
  )
}

/**
 * Täckning: enheter utan platsansvarig eller regionchef, och enheter vars
 * ansvariga varit tysta i 90 dagar eller mer. Verksamhetschefer räknas inte
 * som ansvar för en enskild enhet, de ser allt.
 */
function Tackning({
  units,
  persons,
  access,
  onVisaEnheter,
}: {
  units: RecordCustomer[]
  persons: AccessPerson[]
  access: RecordAccessData
  onVisaEnheter?: () => void
}) {
  const { utan, tysta } = useMemo(() => {
    const personByUserId = new Map(persons.filter((p) => p.userId).map((p) => [p.userId as string, p]))
    const utan: RecordCustomer[] = []
    const tysta: RecordCustomer[] = []
    for (const unit of units) {
      const owners = access.multisiteUsers
        .filter((u) => {
          if (u.role_type === 'verksamhetschef') return false
          const ids = u.site_ids ?? []
          return ids.includes(unit.id) || (!!unit.region_customer_id && ids.includes(unit.region_customer_id))
        })
        .map((u) => personByUserId.get(u.user_id))
        .filter((p): p is AccessPerson => !!p)
      if (owners.length === 0) utan.push(unit)
      else if (!owners.some((p) => p.status === 'active' || p.status === 'idle')) tysta.push(unit)
    }
    return { utan, tysta }
  }, [units, persons, access.multisiteUsers])

  const harVerksamhetschef = access.multisiteUsers.some((u) => u.role_type === 'verksamhetschef')
  const namn = (list: RecordCustomer[]) => {
    const visa = list.slice(0, 6).map(customerRowName)
    return list.length > visa.length ? `${visa.join(', ')} och ${list.length - visa.length} till.` : `${visa.join(', ')}.`
  }
  const visaLank = onVisaEnheter ? (
    <button type="button" onClick={onVisaEnheter} className={SEKTION_LANK}>
      Visa i enhetstabellen
      <Icon name="allman.chevron" size={16} />
    </button>
  ) : null

  if (utan.length === 0 && tysta.length === 0) {
    return (
      <Sektion rubrik="Täckning" label="Täckning">
        <p className="text-sm text-slate-300">Alla {units.length} enheter har en ansvarig som loggar in.</p>
      </Sektion>
    )
  }

  return (
    <div className="flex flex-col gap-10">
      {utan.length > 0 && (
        <Sektion rubrik={`Täckning: enheter utan ansvarig (${utan.length})`} label="Enheter utan ansvarig" hoger={visaLank}>
          <p className="text-sm text-slate-200">{namn(utan)}</p>
          <p className="text-xs text-slate-500 mt-1">
            {harVerksamhetschef
              ? 'Ingen platsansvarig eller regionchef har de här enheterna. Verksamhetschefen ser dem.'
              : 'Ingen hos kunden har de här enheterna som platsansvarig eller regionchef.'}
          </p>
        </Sektion>
      )}
      {tysta.length > 0 && (
        <Sektion rubrik={`Ansvarig har varit tyst i 90 dagar (${tysta.length})`} label="Tysta ansvariga" hoger={utan.length === 0 ? visaLank : null}>
          <p className="text-sm text-slate-200">{namn(tysta)}</p>
          <p className="text-xs text-slate-500 mt-1">Enheterna har en ansvarig, men ingen av dem har loggat in på 90 dagar eller mer.</p>
        </Sektion>
      )}
    </div>
  )
}
