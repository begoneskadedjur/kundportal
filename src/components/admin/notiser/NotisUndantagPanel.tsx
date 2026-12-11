// src/components/admin/notiser/NotisUndantagPanel.tsx
// Undantag per person för en notistyp. Undantag går före rollen:
// "Följ rollen" = ingen rad, "Alltid på"/"Alltid av" = rad med enabled.

import { useMemo, useState } from 'react'
import Modal from '../../ui/Modal'
import { Icon } from '../../icons/Icon'
import {
  NOTIS_ROLL_NAMN,
  type NotisPerson,
  type NotisRoll,
  type NotisTyp,
  type NotisUndantagsval,
} from '../../../types/notiser'

interface Props {
  typ: NotisTyp
  personal: NotisPerson[]
  /** Rollvalet för typen, per roll. */
  rollval: Record<NotisRoll, boolean>
  /** Undantag för typen, per profil-id. */
  undantag: Record<string, boolean>
  onVal: (personId: string, val: NotisUndantagsval) => void
  onClose: () => void
}

const VAL: { v: NotisUndantagsval; text: string }[] = [
  { v: 'folj', text: 'Följ rollen' },
  { v: 'pa', text: 'Alltid på' },
  { v: 'av', text: 'Alltid av' },
]

export default function NotisUndantagPanel({ typ, personal, rollval, undantag, onVal, onClose }: Props) {
  const [sok, setSok] = useState('')

  const rader = useMemo(() => personal.map(p => {
    const rollenGer = p.roller.some(r => rollval[r])
    const harUndantag = p.id in undantag
    const val: NotisUndantagsval = !harUndantag ? 'folj' : undantag[p.id] ? 'pa' : 'av'
    const effektivt = harUndantag ? undantag[p.id] : rollenGer
    return { person: p, rollenGer, val, effektivt }
  }), [personal, rollval, undantag])

  const antalFar = rader.filter(r => r.effektivt).length
  const antalUndantag = rader.filter(r => r.val !== 'folj').length

  const synliga = useMemo(() => {
    const q = sok.trim().toLowerCase()
    if (!q) return rader
    return rader.filter(r =>
      (r.person.display_name ?? '').toLowerCase().includes(q) ||
      (r.person.email ?? '').toLowerCase().includes(q),
    )
  }, [rader, sok])

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Undantag: ${typ.etikett}`}
      subtitle={typ.mottagare_text ? `Går till: ${typ.mottagare_text}` : undefined}
      size="lg"
      mobilHelskarm
    >
      <div className="p-4 space-y-3">
        <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl text-sm text-slate-300 space-y-1">
          <p>
            {typ.mottagare === 'roll'
              ? 'Alla som har notisen påslagen får den.'
              : 'Händelsen avgör vem som berörs. Här styr du bara om notisen är på för personen.'}
            {' '}Ett undantag går före rollen.
          </p>
          <p className="text-slate-400">
            <span className="text-white font-medium">{antalFar}</span> av {rader.length} har notisen på
            {antalUndantag > 0 && <>, {antalUndantag} med undantag</>}.
          </p>
        </div>

        <div className="relative">
          <Icon name="allman.sok" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={sok}
            onChange={e => setSok(e.target.value)}
            placeholder="Sök person"
            aria-label="Sök person"
            className="w-full pl-9 pr-3 py-1.5 min-h-[44px] bg-slate-800/50 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
          />
        </div>

        {synliga.length === 0 ? (
          <div className="py-4 text-center text-sm text-slate-400">
            <Icon name="allman.saknas" size={32} className="mx-auto mb-2 text-slate-500" />
            Ingen personal matchar.
          </div>
        ) : (
          <ul className="space-y-2">
            {synliga.map(({ person, rollenGer, val, effektivt }) => (
              <li
                key={person.id}
                className="px-3 py-2 bg-slate-800/20 border border-slate-700/50 rounded-xl flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-white truncate">{person.display_name || person.email || 'Namnlös'}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {person.roller.length > 0 ? person.roller.map(r => NOTIS_ROLL_NAMN[r]).join(', ') : 'Ingen roll'}
                    <span className="text-slate-600"> · </span>
                    Rollen ger: {rollenGer ? 'på' : 'av'}
                  </p>
                  <p className={`flex items-center gap-1.5 text-xs mt-1 ${effektivt ? 'text-[#20c58f]' : 'text-slate-500'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${effektivt ? 'bg-[#20c58f]' : 'bg-slate-500'}`} aria-hidden />
                    {effektivt ? 'Får notisen' : 'Får inte notisen'}
                  </p>
                </div>

                <div
                  role="radiogroup"
                  aria-label={`Val för ${person.display_name || person.email || 'personen'}`}
                  className="grid grid-cols-3 sm:flex flex-shrink-0 border border-slate-700 rounded-lg overflow-hidden"
                >
                  {VAL.map(o => (
                    <button
                      key={o.v}
                      type="button"
                      role="radio"
                      aria-checked={val === o.v}
                      onClick={() => { if (val !== o.v) onVal(person.id, o.v) }}
                      className={`min-h-[44px] px-3 text-xs font-medium whitespace-nowrap border-l border-slate-700 first:border-l-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#20c58f] ${
                        val === o.v ? 'bg-[#20c58f] text-[#fff]' : 'text-slate-300 hover:bg-slate-700/40 hover:text-white'
                      }`}
                    >
                      {o.text}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
