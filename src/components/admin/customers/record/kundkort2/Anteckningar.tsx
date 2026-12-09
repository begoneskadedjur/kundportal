// src/components/admin/customers/record/kundkort2/Anteckningar.tsx
// "Anteckningar" under Att göra i kundkortets Översikt (2026-12-09): interna
// anteckningar för admin och koordinator, filtrerade på urvalet i trädet.
// Viktigt överst med orange punkt, uppföljningsdatum, klara bakom "Visa
// klara". Förfallna uppföljningar blir rader i Att göra (notes.ts).

import { useState } from 'react'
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
import type { Ton } from '../../../../technician/ny/besokTyp'
import { isoDate } from './agreement'
import { isOverdue, sortNotes } from './notes'
import { FALT, KNAPP_PRIMAR, KNAPP_TYST, LANK } from './styles'
import { StatusPunkt } from './ui'

const KIND_TON: Record<CustomerNoteKind, Ton> = { viktigt: 'gul', uppfoljning: 'bla', ovrigt: 'gra' }
const KINDS: CustomerNoteKind[] = ['viktigt', 'uppfoljning', 'ovrigt']

interface Props {
  /** Anteckningarna i urvalet, även klara. null = hämtas. */
  notes: CustomerNote[] | null
  /** Var en ny anteckning hamnar, null = ingen ny anteckning här */
  target: CustomerNoteTarget | null
  /** Var anteckningen sitter när den är mer precis än urvalet */
  where: (n: CustomerNote) => string | null
  today: string
  userId: string | null
  actorName: string
  onChanged: () => void
}

function NoteForm({
  initial,
  saving,
  onSave,
  onCancel,
}: {
  initial: CustomerNoteInput
  saving: boolean
  onSave: (v: CustomerNoteInput) => void
  onCancel: () => void
}) {
  const [kind, setKind] = useState<CustomerNoteKind>(initial.kind)
  const [text, setText] = useState(initial.text)
  const [date, setDate] = useState(initial.follow_up_date ?? '')
  const ok = text.trim().length > 0 && (kind !== 'uppfoljning' || !!date)
  return (
    <form
      className="flex flex-col gap-3 py-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (ok && !saving) onSave({ kind, text, follow_up_date: date || null })
      }}
    >
      <div role="radiogroup" aria-label="Sort" className="grid grid-cols-3 gap-1.5">
        {KINDS.map((k) => {
          const on = kind === k
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setKind(k)}
              className={`min-h-[44px] px-2 rounded-xl border text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                on ? 'border-[#20c58f] bg-slate-800 text-slate-50' : 'border-slate-700 text-slate-400 hover:bg-slate-800'
              }`}
            >
              {NOTE_KIND_TEXT[k]}
            </button>
          )
        })}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        autoFocus
        aria-label="Anteckning"
        placeholder="Skriv vad som gäller och varför"
        className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-sm leading-relaxed placeholder:text-slate-600 focus:outline-none focus:border-[#20c58f] resize-y"
      />
      <label className="flex flex-col gap-1">
        <span className="text-xs text-slate-400">
          Följ upp {kind === 'uppfoljning' ? '' : '(valfritt)'}
        </span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={FALT} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancel} className={KNAPP_TYST}>
          Avbryt
        </button>
        <button type="submit" disabled={!ok || saving} className={`${KNAPP_PRIMAR} disabled:opacity-50`}>
          {saving ? 'Sparar' : 'Spara'}
        </button>
      </div>
    </form>
  )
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
  const overdue = isOverdue(n, today)
  const done = !!n.done_at
  return (
    <div id={`anteckning-${n.id}`} tabIndex={-1} className="flex flex-col gap-1.5 py-3 border-b border-slate-800/70 last:border-b-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] rounded-lg">
      <div className="flex items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
          <StatusPunkt ton={done ? 'gra' : KIND_TON[n.kind]}>{NOTE_KIND_TEXT[n.kind]}</StatusPunkt>
          {where && <span className="text-xs text-slate-400 truncate">{where}</span>}
        </span>
        <span className="flex items-center -mr-2">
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
        </span>
      </div>
      <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${done ? 'text-slate-500' : 'text-slate-100'}`}>{n.text}</p>
      <div className="flex flex-col text-xs text-slate-500">
        {n.follow_up_date && !done && (
          <span className={overdue ? 'text-amber-500 font-medium' : 'text-slate-400'}>
            Följ upp {n.follow_up_date}
            {overdue ? (n.follow_up_date < today ? ', förfallen' : ', i dag') : ''}
          </span>
        )}
        <span>
          {n.created_by_name ?? 'Okänd'}, {isoDate(n.created_at)}
          {n.updated_at && isoDate(n.updated_at) !== isoDate(n.created_at) && !done ? `, ändrad ${isoDate(n.updated_at)}` : ''}
        </span>
        {done && (
          <span>
            Klar {isoDate(n.done_at)}
            {n.done_by_name ? `, ${n.done_by_name}` : ''}
          </span>
        )}
      </div>
    </div>
  )
}

export default function Anteckningar({ notes, target, where, today, userId, actorName, onChanged }: Props) {
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const sorted = sortNotes(notes ?? [])
  const open = sorted.filter((n) => !n.done_at)
  const done = sorted.filter((n) => !!n.done_at)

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
      <div key={n.id} className="border-b border-slate-800/70 last:border-b-0">
        <NoteForm
          initial={{ kind: n.kind, text: n.text, follow_up_date: n.follow_up_date }}
          saving={busy}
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

  return (
    <section aria-label="Anteckningar" className="rounded-2xl bg-slate-900 border border-slate-700/60 p-4 flex flex-col self-start">
      <div className="flex items-center justify-between gap-2 pb-1">
        <h3 className="text-[15px] font-semibold text-slate-100">Anteckningar</h3>
        {target && !adding && (
          <button
            type="button"
            onClick={() => {
              setEditingId(null)
              setAdding(true)
            }}
            className={IKONKNAPP}
            aria-label="Ny anteckning"
            title="Ny anteckning"
          >
            <Icon name="allman.plus" size={20} />
          </button>
        )}
      </div>

      {adding && target && (
        <NoteForm
          initial={{ kind: 'ovrigt', text: '', follow_up_date: null }}
          saving={busy}
          onCancel={() => setAdding(false)}
          onSave={async (v) => {
            if (await run(() => CustomerNoteService.create(target, v, actorName), 'Anteckningen sparad')) setAdding(false)
          }}
        />
      )}

      {notes == null && <span className="text-sm text-slate-500 py-2">Hämtar anteckningar.</span>}
      {notes != null && open.length === 0 && !adding && (
        <span className="text-sm text-slate-500 py-2">
          {target ? 'Inga anteckningar. Skriv det som koordinator och admin behöver veta eller följa upp.' : 'Inga anteckningar. Välj avtalet eller en enhet för att skriva en.'}
        </span>
      )}
      {open.map(renderNote)}

      {done.length > 0 && (
        <button type="button" onClick={() => setShowDone((v) => !v)} className={`${LANK} self-start mt-1`} aria-expanded={showDone}>
          {showDone ? 'Dölj klara' : `Visa klara (${done.length})`}
        </button>
      )}
      {showDone && done.map(renderNote)}
    </section>
  )
}
