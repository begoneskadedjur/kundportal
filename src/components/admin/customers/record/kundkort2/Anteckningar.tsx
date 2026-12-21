// src/components/admin/customers/record/kundkort2/Anteckningar.tsx
// Anteckningar i kundkortet (3.148.0, avsnitt sedan kundkort 3): interna
// anteckningar för admin och koordinator, filtrerade på urvalet i Du tittar
// på. Ny anteckning överst, sedan Viktigt, Uppföljning (på datum, förfallna
// markerade) och Övrigt med kundkortets sektionsrubriker, klara bakom "Visa
// klara". Datum skrivs ÅÅÅÅ-MM-DD med react-datepicker (svensk locale, måndag
// först), aldrig webbläsarens date-fält. AnteckningarKort är den kompakta
// rutan i Översikt.

import { useId, useState, type ReactNode } from 'react'
import DatePicker, { registerLocale } from 'react-datepicker'
import { sv } from 'date-fns/locale'
import '../../../../../styles/DatePickerDarkTheme.css'
import toast from 'react-hot-toast'
import { Icon } from '../../../../icons/Icon'
import { CustomerNoteService } from '../../../../../services/customerNoteService'
import {
  NOTE_KIND_TEXT,
  type CustomerNote,
  type CustomerNoteInput,
  type CustomerNoteKind,
  type CustomerNoteTarget,
} from '../../../../../types/customerNotes'
import { IKONKNAPP } from '../../../../technician/ny/utrustning/utrustningUi'
import { isoDate } from './agreement'
import { dateFromKey, groupNotes, isOverdue, keyFromDate, plusDate } from './notes'
import { KNAPP_PRIMAR, KNAPP_TYST, KORT, SEKTION_LANK } from './styles'
import { SektionsRubrik, StatusPunkt } from './ui'

registerLocale('sv', sv)

const PUNKT: Record<CustomerNoteKind, string> = { viktigt: 'bg-amber-500', uppfoljning: 'bg-sky-500', ovrigt: 'bg-slate-500' }
const KINDS: CustomerNoteKind[] = ['viktigt', 'uppfoljning', 'ovrigt']

const SNABBDATUM: { text: string; n: number; unit: 'dagar' | 'manader' }[] = [
  { text: 'Om en vecka', n: 7, unit: 'dagar' },
  { text: 'Om två veckor', n: 14, unit: 'dagar' },
  { text: 'Om en månad', n: 1, unit: 'manader' },
]

/** Valknapp 52 px som rymmer sin text (Sort och snabbdatum) */
const valKnapp = (on: boolean) =>
  `h-[52px] px-4 inline-flex items-center justify-center gap-2 rounded-xl border text-[15px] font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
    on ? 'border-[#20c58f] bg-slate-800 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white'
  }`

function Datumfalt({ value, onChange, labelId }: { value: string; onChange: (v: string) => void; labelId: string }) {
  return (
    <div className="relative flex-1 sm:flex-none sm:w-48">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-10" aria-hidden="true">
        <Icon name="allman.kalender" size={16} />
      </span>
      <DatePicker
        selected={dateFromKey(value)}
        onChange={(d: Date | null) => onChange(keyFromDate(d))}
        locale="sv"
        dateFormat="yyyy-MM-dd"
        calendarStartDay={1}
        placeholderText="ÅÅÅÅ-MM-DD"
        showPopperArrow={false}
        portalId="datefield-portal"
        wrapperClassName="w-full"
        className="datefield-input h-[52px] text-[15px] tabular-nums"
        ariaLabelledBy={labelId}
      />
    </div>
  )
}

function NoteForm({
  initial,
  saving,
  today,
  heading,
  onSave,
  onCancel,
}: {
  initial: CustomerNoteInput
  saving: boolean
  today: string
  heading?: string
  onSave: (v: CustomerNoteInput) => void
  onCancel: () => void
}) {
  const id = useId()
  const [kind, setKind] = useState<CustomerNoteKind>(initial.kind)
  const [text, setText] = useState(initial.text)
  const [date, setDate] = useState(initial.follow_up_date ?? '')
  const needsDate = kind === 'uppfoljning' && !date
  const ok = text.trim().length > 0 && !needsDate
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ok && !saving) onSave({ kind, text, follow_up_date: date || null })
      }}
    >
      {heading && <p className="text-[15px] font-semibold text-slate-100">{heading}</p>}
      <div className="flex flex-col gap-2">
        <span id={`${id}-sort`} className="text-sm font-medium text-slate-300">Sort</span>
        <div role="radiogroup" aria-labelledby={`${id}-sort`} className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          {KINDS.map((k) => {
            const on = kind === k
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setKind(k)}
                className={`${valKnapp(on)} sm:min-w-[9.5rem]`}
              >
                <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${PUNKT[k]}`} />
                {NOTE_KIND_TEXT[k]}
              </button>
            )
          })}
        </div>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        autoFocus
        aria-label="Anteckning"
        placeholder="Skriv vad som gäller och varför"
        className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-[15px] leading-relaxed placeholder:text-slate-500 focus:outline-none focus:border-[#20c58f] resize-y"
      />
      <div className="flex flex-col gap-2">
        <span id={`${id}-datum`} className="text-sm font-medium text-slate-300">
          Följ upp {kind === 'uppfoljning' ? '' : '(valfritt)'}
        </span>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
          {SNABBDATUM.map((s) => {
            const d = plusDate(today, s.n, s.unit)
            return (
              <button key={s.text} type="button" onClick={() => setDate(d)} aria-pressed={date === d} className={valKnapp(date === d)}>
                {s.text}
              </button>
            )
          })}
          <div className="col-span-2 flex items-center gap-2">
            <Datumfalt value={date} onChange={setDate} labelId={`${id}-datum`} />
            {date && (
              <button type="button" onClick={() => setDate('')} className={IKONKNAPP} aria-label="Ta bort datum" title="Ta bort datum">
                <Icon name="allman.stang" size={20} />
              </button>
            )}
          </div>
        </div>
        {needsDate && <span className="text-xs text-slate-400">En uppföljning behöver ett datum.</span>}
      </div>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <button type="button" onClick={onCancel} className={`${KNAPP_TYST} sm:min-w-[8rem]`}>
          Avbryt
        </button>
        <button type="submit" disabled={!ok || saving} className={`${KNAPP_PRIMAR} sm:min-w-[8rem] disabled:opacity-50`}>
          {saving ? 'Sparar' : 'Spara'}
        </button>
      </div>
    </form>
  )
}

function FoljUpp({ n, today }: { n: CustomerNote; today: string }) {
  if (!n.follow_up_date || n.done_at) return null
  if (isOverdue(n, today)) {
    const idag = n.follow_up_date === today
    return (
      <StatusPunkt ton={idag ? 'gul' : 'rod'}>
        Följ upp {n.follow_up_date}, {idag ? 'i dag' : 'förfallen'}
      </StatusPunkt>
    )
  }
  return <span className="text-[13px] text-slate-300 tabular-nums">Följ upp {n.follow_up_date}</span>
}

function NoteRow({
  n,
  where,
  today,
  busy,
  onEdit,
  onDone,
}: {
  n: CustomerNote
  where: string | null
  today: string
  busy: boolean
  onEdit: () => void
  onDone: (done: boolean) => void
}) {
  const done = !!n.done_at
  const changed = n.updated_at && isoDate(n.updated_at) !== isoDate(n.created_at) && !done
  return (
    <div
      id={`anteckning-${n.id}`}
      tabIndex={-1}
      className="flex items-start gap-3 py-3 border-b border-slate-800/70 last:border-b-0 rounded-lg scroll-mt-24 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
    >
      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
        {(where || (n.follow_up_date && !done)) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {where && <span className="text-[13px] font-semibold text-slate-200">{where}</span>}
            <FoljUpp n={n} today={today} />
          </div>
        )}
        <p className={`text-[15px] leading-relaxed whitespace-pre-wrap break-words ${done ? 'text-slate-400' : 'text-slate-100'}`}>{n.text}</p>
        <p className="text-xs text-slate-400 tabular-nums">
          {n.created_by_name ?? 'Okänd'}, <span className="whitespace-nowrap">{isoDate(n.created_at)}</span>
          {changed && (
            <>
              , ändrad <span className="whitespace-nowrap">{isoDate(n.updated_at)}</span>
            </>
          )}
          {done && (
            <>
              . Klar <span className="whitespace-nowrap">{isoDate(n.done_at)}</span>
              {n.done_by_name ? `, ${n.done_by_name}` : ''}
            </>
          )}
        </p>
      </div>
      <div className="flex items-center -mr-2 -mt-1">
        {!done && (
          <button type="button" onClick={onEdit} disabled={busy} className={IKONKNAPP} aria-label="Redigera" title="Redigera">
            <Icon name="rapport.penna" size={20} />
          </button>
        )}
        <button
          type="button"
          onClick={() => onDone(!done)}
          disabled={busy}
          className={IKONKNAPP}
          aria-label={done ? 'Öppna igen' : 'Markera klar'}
          title={done ? 'Öppna igen' : 'Markera klar'}
        >
          <Icon name={done ? 'allman.aterstall' : 'allman.bock'} size={20} />
        </button>
      </div>
    </div>
  )
}

interface Props {
  /** Anteckningarna i urvalet, även klara. null = hämtas. */
  notes: CustomerNote[] | null
  /** Var en ny anteckning hamnar, null = ingen ny anteckning här */
  target: CustomerNoteTarget | null
  /** Namnet på det som är valt i trädet ("Anteckningen hamnar på ...") */
  targetLabel: string
  /** "Visar allt för kunden." och liknande, som övriga flikar */
  scopeText: string
  /** Var anteckningen sitter när den är mer precis än urvalet */
  where: (n: CustomerNote) => string | null
  today: string
  userId: string | null
  actorName: string
  onChanged: () => void
}

export default function Anteckningar({ notes, target, targetLabel, scopeText, where, today, userId, actorName, onChanged }: Props) {
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const g = groupNotes(notes ?? [])
  const openCount = g.viktigt.length + g.uppfoljning.length + g.ovrigt.length

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(ok)
      onChanged()
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Något gick fel')
      return false
    } finally {
      setBusy(false)
    }
  }

  const renderNote = (n: CustomerNote) =>
    editingId === n.id ? (
      <div key={n.id} className="py-4 border-b border-slate-800/70 last:border-b-0">
        <NoteForm
          initial={{ kind: n.kind, text: n.text, follow_up_date: n.follow_up_date }}
          saving={busy}
          today={today}
          onCancel={() => setEditingId(null)}
          onSave={async (v) => {
            if (await run(() => CustomerNoteService.update(n.id, v), 'Anteckningen sparad')) setEditingId(null)
          }}
        />
      </div>
    ) : (
      <NoteRow
        key={n.id}
        n={n}
        where={where(n)}
        today={today}
        busy={busy}
        onEdit={() => {
          setAdding(false)
          setEditingId(n.id)
        }}
        onDone={(d) =>
          void run(() => CustomerNoteService.setDone(n.id, d, userId, actorName), d ? 'Markerad som klar' : 'Öppnad igen')
        }
      />
    )

  // Kundkortets sektionsstil: versal rubrik med antal och linje under, inga kort
  const rubrik = (kind: CustomerNoteKind, antal: number) => (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className={`w-2 h-2 rounded-full ${PUNKT[kind]}`} />
      {NOTE_KIND_TEXT[kind]} <span className="tabular-nums">({antal})</span>
    </span>
  )
  const klaraLank =
    g.klara.length > 0 ? (
      <button type="button" onClick={() => setShowDone((v) => !v)} className={SEKTION_LANK} aria-expanded={showDone}>
        {showDone ? 'Dölj klara' : `Visa klara (${g.klara.length})`}
      </button>
    ) : null

  const grupp = (kind: CustomerNoteKind, list: CustomerNote[], opts?: { not?: string; hoger?: ReactNode; alltid?: boolean; tomText?: string }) =>
    (list.length > 0 || opts?.alltid) && (
      <section aria-label={NOTE_KIND_TEXT[kind]} className="min-w-0">
        <SektionsRubrik rubrik={rubrik(kind, list.length)}>{opts?.hoger}</SektionsRubrik>
        {opts?.not && <p className="-mt-2 mb-2 text-xs text-slate-500">{opts.not}</p>}
        {list.length > 0 ? <div>{list.map(renderNote)}</div> : <p className="text-sm text-slate-500 py-2">{opts?.tomText}</p>}
      </section>
    )

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {scopeText} Interna anteckningar för kontoret, kunden ser dem aldrig.
        </p>
        {target && !adding && (
          <button
            type="button"
            onClick={() => {
              setEditingId(null)
              setAdding(true)
            }}
            className={`${KNAPP_PRIMAR} w-full sm:w-auto`}
          >
            <Icon name="allman.plus" size={20} />
            Ny anteckning
          </button>
        )}
      </div>

      {adding && target && (
        <div className={`${KORT} p-5`}>
          <NoteForm
            heading={`Ny anteckning på ${targetLabel}`}
            initial={{ kind: 'ovrigt', text: '', follow_up_date: null }}
            saving={busy}
            today={today}
            onCancel={() => setAdding(false)}
            onSave={async (v) => {
              if (await run(() => CustomerNoteService.create(target, v, actorName), 'Anteckningen sparad')) setAdding(false)
            }}
          />
        </div>
      )}

      {notes == null && <p className="text-sm text-slate-500">Hämtar anteckningar.</p>}
      {notes != null && openCount === 0 && !adding && (
        <div className={`${KORT} px-5 py-6 text-sm text-slate-400`}>
          {target
            ? 'Inga öppna anteckningar. Skriv det som koordinator och admin behöver veta eller följa upp.'
            : 'Inga öppna anteckningar. Välj avtalet eller en enhet i trädet för att skriva en.'}
        </div>
      )}

      {grupp('viktigt', g.viktigt)}
      {grupp('uppfoljning', g.uppfoljning, { not: 'En uppföljning som passerat sitt datum syns också under Att göra.' })}
      {(openCount > 0 || g.klara.length > 0) && grupp('ovrigt', g.ovrigt, { hoger: klaraLank, alltid: true, tomText: 'Inga övriga anteckningar.' })}

      {showDone && g.klara.length > 0 && (
        <section aria-label="Klara" className="min-w-0">
          <SektionsRubrik rubrik={<span className="tabular-nums">Klara ({g.klara.length})</span>} />
          <div>{g.klara.map(renderNote)}</div>
        </section>
      )}
    </div>
  )
}

/**
 * Kompakt ruta i Översikt under Att göra: öppna viktiga anteckningar och en
 * länk till fliken. Förfallna uppföljningar står som rader i Att göra.
 */
export function AnteckningarKort({
  notes,
  where,
  onOpen,
}: {
  notes: CustomerNote[] | null
  where: (n: CustomerNote) => string | null
  onOpen: (noteId?: string) => void
}) {
  const g = groupNotes(notes ?? [])
  const open = g.viktigt.length + g.uppfoljning.length + g.ovrigt.length
  const visa = g.viktigt.slice(0, 3)
  return (
    <aside aria-label="Anteckningar" className="flex flex-col min-w-0">
      <SektionsRubrik rubrik="Anteckningar">
        <button type="button" onClick={() => onOpen()} className={`${SEKTION_LANK} tabular-nums`}>
          {open > 0 ? `Visa alla (${open})` : 'Öppna'}
        </button>
      </SektionsRubrik>
      {notes != null && visa.length === 0 && (
        <span className="text-sm text-slate-500">{open > 0 ? 'Inga viktiga anteckningar.' : 'Inga öppna anteckningar.'}</span>
      )}
      {visa.map((n) => {
        const plats = where(n)
        return (
          <button
            key={n.id}
            type="button"
            onClick={() => onOpen(n.id)}
            className="flex items-start gap-2.5 min-h-[44px] py-2 px-2 -mx-2 rounded-lg text-left hover:bg-slate-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
          >
            <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-500 flex-shrink-0 mt-1.5" />
            <span className="flex flex-col min-w-0">
              <span className="text-sm text-slate-100 line-clamp-2 break-words">{n.text}</span>
              <span className="text-xs text-slate-400">
                {plats ? `${plats}, ` : ''}
                {n.created_by_name ?? 'Okänd'}, <span className="whitespace-nowrap">{isoDate(n.created_at)}</span>
              </span>
            </span>
          </button>
        )
      })}
      {g.viktigt.length > visa.length && (
        <span className="text-xs text-slate-400">och {g.viktigt.length - visa.length} viktiga till</span>
      )}
    </aside>
  )
}

