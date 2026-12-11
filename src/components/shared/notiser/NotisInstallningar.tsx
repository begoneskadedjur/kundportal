// src/components/shared/notiser/NotisInstallningar.tsx
// Innehållet i gruppen Notiser och e-post på Mitt konto (UserProfile). Ritas inne i
// gruppens kort. Listar notistyperna som admin har aktiverat för personen
// (RPC mina_notisinstallningar), grupperade per kategori. Notiserna visas alltid i
// klockan, personen väljer bara om de också ska komma som e-post. Ändringen sparas
// direkt (optimistiskt) i notification_user_prefs och rullas tillbaka vid fel.

import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Icon } from '../../icons/Icon'
import { NotisInstallningService } from '../../../services/notisInstallningService'
import type { MinNotisInstallning } from '../../../types/notiser'

function EpostVaxel({ describedBy, etikett, pa, onChange }: {
  describedBy?: string
  etikett: string
  pa: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={pa}
      aria-label={`E-post: ${etikett}`}
      aria-describedby={describedBy}
      onClick={() => onChange(!pa)}
      className="flex-shrink-0 -my-1.5 min-h-[44px] pl-2 pr-1 flex items-center gap-2 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
    >
      <span aria-hidden="true" className="text-sm text-slate-400">E-post</span>
      <span aria-hidden="true" className={`relative block w-12 h-7 rounded-full transition-colors ${pa ? 'bg-[#20c58f]' : 'bg-slate-600'}`}>
        <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-[#fff] shadow transition-all ${pa ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

export default function NotisInstallningar() {
  const [rader, setRader] = useState<MinNotisInstallning[] | null>(null)
  const [fel, setFel] = useState(false)

  useEffect(() => {
    let avbruten = false
    NotisInstallningService.hamtaMina()
      .then(r => { if (!avbruten) setRader(r) })
      .catch(err => {
        console.error('Kunde inte hämta notisinställningar:', err)
        if (!avbruten) setFel(true)
      })
    return () => { avbruten = true }
  }, [])

  // Kategorierna i den ordning deras första typ kommer (raderna är sorterade på ordning)
  const kategorier = useMemo(() => {
    const karta = new Map<string, MinNotisInstallning[]>()
    for (const r of [...(rader ?? [])].sort((a, b) => a.ordning - b.ordning)) {
      const lista = karta.get(r.kategori)
      if (lista) lista.push(r)
      else karta.set(r.kategori, [r])
    }
    return [...karta.entries()]
  }, [rader])

  const satt = (key: string, epost: boolean) =>
    setRader(prev => prev?.map(r => (r.key === key ? { ...r, epost } : r)) ?? prev)

  const andra = async (rad: MinNotisInstallning, epost: boolean) => {
    satt(rad.key, epost)
    try {
      await NotisInstallningService.sparaMittEpostval(rad.key, epost)
    } catch (err) {
      console.error('Kunde inte spara e-postvalet:', err)
      satt(rad.key, !epost)
      toast.error('Kunde inte spara e-postvalet. Försök igen.')
    }
  }

  return (
    <div>
      <p className="flex items-start gap-2 px-3 pt-3 pb-2 text-sm text-slate-400">
        <Icon name="kund.info" size={16} className="mt-0.5 flex-shrink-0" />
        Notiserna nedan visas alltid i klockan. Välj vilka du också vill få som e-post.
      </p>

      {rader === null && !fel && (
        <div className="px-3 py-4 flex items-center gap-2 text-sm text-slate-400" role="status">
          <Icon name="allman.laddar" size={20} className="animate-spin text-[#20c58f]" />
          Hämtar notiserna...
        </div>
      )}

      {fel && (
        <p className="px-3 py-3 text-[15px] text-slate-300">Kunde inte hämta notiserna. Ladda om sidan och försök igen.</p>
      )}

      {rader !== null && rader.length === 0 && (
        <p className="px-3 py-3 text-[15px] text-slate-300">Inga notiser är aktiva för dig.</p>
      )}

      {kategorier.map(([kategori, typer], i) => {
        const rubrikId = `notiskat-${i}`
        return (
          <section key={kategori} aria-labelledby={rubrikId} className="border-t border-slate-700/60">
            <h3 id={rubrikId} className="px-3 pt-3 pb-1 text-sm font-semibold text-slate-300">{kategori}</h3>
            <ul className="divide-y divide-slate-700/60">
              {typer.map(t => {
                const id = `notis-${t.key}`
                return (
                  <li key={t.key} className="flex items-start gap-3 px-3 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium text-white break-words">{t.etikett}</span>
                      {t.beskrivning && (
                        <span id={`${id}-text`} className="block text-sm text-slate-400 mt-0.5 break-words">{t.beskrivning}</span>
                      )}
                    </span>
                    {t.epost_mojlig && (
                      <EpostVaxel describedBy={t.beskrivning ? `${id}-text` : undefined} etikett={t.etikett} pa={t.epost} onChange={v => andra(t, v)} />
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
