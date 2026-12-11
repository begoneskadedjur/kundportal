// src/components/admin/notiser/NotisInstallningar.tsx
// Adminfliken Notiser på Användarkonton (Personal): vilka notistyper som är
// aktiva per roll, med undantag per person (migration 20261211_notisinstallningar.sql).

import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Icon } from '../../icons/Icon'
import { useAuth } from '../../../contexts/AuthContext'
import { NotisInstallningService } from '../../../services/notisInstallningService'
import {
  NOTIS_ROLLER,
  NOTIS_ROLL_NAMN,
  type NotisPerson,
  type NotisRoll,
  type NotisTyp,
  type NotisUndantagsval,
} from '../../../types/notiser'
import NotisUndantagPanel from './NotisUndantagPanel'
import NotisVaxlare from './NotisVaxlare'

const rollNyckel = (typ: string, roll: NotisRoll) => `${typ}|${roll}`
const undantagNyckel = (typ: string, person: string) => `${typ}|${person}`

export default function NotisInstallningar() {
  const { profile } = useAuth()
  const [typer, setTyper] = useState<NotisTyp[]>([])
  const [personal, setPersonal] = useState<NotisPerson[]>([])
  const [rollval, setRollval] = useState<Record<string, boolean>>({})
  const [undantag, setUndantag] = useState<Record<string, boolean>>({})
  const [laddar, setLaddar] = useState(true)
  const [fel, setFel] = useState<string | null>(null)
  const [oppenTyp, setOppenTyp] = useState<string | null>(null)

  const hamta = useCallback(async () => {
    setLaddar(true)
    setFel(null)
    try {
      const [t, r, u, p] = await Promise.all([
        NotisInstallningService.hamtaTyper(),
        NotisInstallningService.hamtaRollval(),
        NotisInstallningService.hamtaUndantag(),
        NotisInstallningService.hamtaPersonal(),
      ])
      setTyper(t)
      setRollval(Object.fromEntries(r.map(x => [rollNyckel(x.type_key, x.role), x.enabled])))
      setUndantag(Object.fromEntries(u.map(x => [undantagNyckel(x.type_key, x.user_id), x.enabled])))
      setPersonal(p)
    } catch (e) {
      console.error('Kunde inte hämta notisinställningarna:', e)
      setFel('Kunde inte hämta notisinställningarna.')
    } finally {
      setLaddar(false)
    }
  }, [])

  useEffect(() => {
    hamta()
  }, [hamta])

  const kategorier = useMemo(() => {
    const grupper: { kategori: string; typer: NotisTyp[] }[] = []
    for (const t of typer) {
      let g = grupper.find(x => x.kategori === t.kategori)
      if (!g) {
        g = { kategori: t.kategori, typer: [] }
        grupper.push(g)
      }
      g.typer.push(t)
    }
    return grupper
  }, [typer])

  const antalUndantag = useMemo(() => {
    const antal: Record<string, number> = {}
    const aktivaPersoner = new Set(personal.map(p => p.id))
    for (const nyckel of Object.keys(undantag)) {
      const [typ, person] = nyckel.split('|')
      if (!aktivaPersoner.has(person)) continue
      antal[typ] = (antal[typ] ?? 0) + 1
    }
    return antal
  }, [undantag, personal])

  const vaxlaRoll = async (typ: string, roll: NotisRoll) => {
    const nyckel = rollNyckel(typ, roll)
    const fore = rollval[nyckel] ?? false
    setRollval(prev => ({ ...prev, [nyckel]: !fore }))
    try {
      await NotisInstallningService.sattRollval(typ, roll, !fore, profile?.id ?? null)
    } catch (e) {
      console.error('Kunde inte spara rollvalet:', e)
      setRollval(prev => ({ ...prev, [nyckel]: fore }))
      toast.error('Kunde inte spara. Försök igen.')
    }
  }

  const sattUndantag = async (typ: string, personId: string, val: NotisUndantagsval) => {
    const nyckel = undantagNyckel(typ, personId)
    const harFore = nyckel in undantag
    const fore = undantag[nyckel]
    const nytt = val === 'folj' ? null : val === 'pa'

    setUndantag(prev => {
      const kopia = { ...prev }
      if (nytt === null) delete kopia[nyckel]
      else kopia[nyckel] = nytt
      return kopia
    })
    try {
      await NotisInstallningService.sattUndantag(typ, personId, nytt, profile?.id ?? null)
    } catch (e) {
      console.error('Kunde inte spara undantaget:', e)
      setUndantag(prev => {
        const kopia = { ...prev }
        if (harFore) kopia[nyckel] = fore
        else delete kopia[nyckel]
        return kopia
      })
      toast.error('Kunde inte spara undantaget. Försök igen.')
    }
  }

  if (laddar) {
    return (
      <div className="flex items-center gap-2 py-10 justify-center text-[15px] text-slate-400" role="status">
        <Icon name="allman.laddar" size={20} className="animate-spin" />
        Hämtar notisinställningarna...
      </div>
    )
  }

  if (fel) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-[15px] text-slate-400">
        <p>{fel}</p>
        <button
          type="button"
          onClick={hamta}
          className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-white hover:border-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
        >
          Försök igen
        </button>
      </div>
    )
  }

  const typForPanel = typer.find(t => t.key === oppenTyp) ?? null

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex items-start gap-2.5 p-3 bg-slate-800/30 border border-slate-700 rounded-xl text-sm text-slate-300">
        <Icon name="allman.info" size={20} className="text-[#20c58f] flex-shrink-0" />
        <p>
          En aktiv notis visas alltid i klockan för den som berörs. Var och en väljer själv på Mitt konto om de också vill ha e-post.
        </p>
      </div>

      {kategorier.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-400">Det finns inga notistyper.</p>
      )}

      {kategorier.map(({ kategori, typer: typerIKategori }) => (
        <section key={kategori} aria-label={kategori} className="space-y-2">
          <h2 className="text-base font-semibold text-white">{kategori}</h2>

          {/* Dator: tabell */}
          <div className="hidden md:block overflow-hidden bg-slate-800/30 border border-slate-700 rounded-xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-700 text-left text-xs font-medium text-slate-400">
                  <th scope="col" className="px-4 py-2.5">Notis</th>
                  {NOTIS_ROLLER.map(r => (
                    <th key={r} scope="col" className="px-3 py-2.5 text-center w-28">{NOTIS_ROLL_NAMN[r]}</th>
                  ))}
                  <th scope="col" className="px-3 py-2.5 text-right w-36">Undantag</th>
                </tr>
              </thead>
              <tbody>
                {typerIKategori.map(t => (
                  <tr key={t.key} className="border-b border-slate-700/50 last:border-b-0 align-middle">
                    <td className="px-4 py-3">
                      <TypText typ={t} />
                    </td>
                    {NOTIS_ROLLER.map(r => (
                      <td key={r} className="px-3 py-3 text-center">
                        <NotisVaxlare
                          pa={rollval[rollNyckel(t.key, r)] ?? false}
                          onChange={() => vaxlaRoll(t.key, r)}
                          etikett={`${t.etikett} för ${NOTIS_ROLL_NAMN[r]}`}
                        />
                      </td>
                    ))}
                    <td className="px-3 py-3 text-right">
                      <UndantagKnapp antal={antalUndantag[t.key] ?? 0} etikett={t.etikett} onClick={() => setOppenTyp(t.key)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobil: ett kort per typ */}
          <div className="md:hidden space-y-2">
            {typerIKategori.map(t => (
              <div key={t.key} className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl space-y-3">
                <TypText typ={t} />
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {NOTIS_ROLLER.map(r => (
                    <label key={r} className="flex items-center justify-between gap-2 min-h-[44px] text-sm text-slate-300">
                      {NOTIS_ROLL_NAMN[r]}
                      <NotisVaxlare
                        pa={rollval[rollNyckel(t.key, r)] ?? false}
                        onChange={() => vaxlaRoll(t.key, r)}
                        etikett={`${t.etikett} för ${NOTIS_ROLL_NAMN[r]}`}
                      />
                    </label>
                  ))}
                </div>
                <div className="pt-2 border-t border-slate-700/50 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">Undantag</span>
                  <UndantagKnapp antal={antalUndantag[t.key] ?? 0} etikett={t.etikett} onClick={() => setOppenTyp(t.key)} />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      {typForPanel && (
        <NotisUndantagPanel
          typ={typForPanel}
          personal={personal}
          rollval={Object.fromEntries(NOTIS_ROLLER.map(r => [r, rollval[rollNyckel(typForPanel.key, r)] ?? false])) as Record<NotisRoll, boolean>}
          undantag={Object.fromEntries(
            personal
              .filter(p => undantagNyckel(typForPanel.key, p.id) in undantag)
              .map(p => [p.id, undantag[undantagNyckel(typForPanel.key, p.id)]]),
          )}
          onVal={(personId, val) => sattUndantag(typForPanel.key, personId, val)}
          onClose={() => setOppenTyp(null)}
        />
      )}
    </div>
  )
}

function TypText({ typ }: { typ: NotisTyp }) {
  return (
    <div className="min-w-0">
      <p className="font-medium text-white">{typ.etikett}</p>
      {typ.beskrivning && <p className="text-sm text-slate-400 mt-0.5">{typ.beskrivning}</p>}
      {typ.mottagare_text && (
        <p className="text-xs text-slate-500 mt-1">Går till: {typ.mottagare_text}</p>
      )}
    </div>
  )
}

function UndantagKnapp({ antal, etikett, onClick }: { antal: number; etikett: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Undantag för ${etikett}: ${antal}`}
      className="inline-flex items-center gap-1 min-h-[44px] px-2 -mr-2 rounded-lg text-sm text-slate-300 hover:text-white hover:bg-slate-700/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
    >
      {antal > 0 ? (
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden />
          {antal} {antal === 1 ? 'person' : 'personer'}
        </span>
      ) : (
        <span className="text-slate-500">Inga</span>
      )}
      <Icon name="allman.chevron" size={16} className="text-slate-500" />
    </button>
  )
}
