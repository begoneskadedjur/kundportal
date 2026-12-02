// Topp söktermer (kostnad) för perioden, från google_ads_sokterm_vecka. Veckodata: perioden rundas
// ner till måndagen, så första veckan kan räknas med i sin helhet.
//
// Radåtgärden Föreslå som uteslutande sökord skapar ett förslag i fliken Åtgärder (status väntar,
// skapat manuellt) med söktermen, kampanjen och talen bakom (fm_ads_forslag_fran_sokterm). Ingenting
// ändras i Google Ads: förslaget besvaras i Åtgärder och genomförs därefter av Ads-specialisten.

import { useState } from 'react'
import toast from 'react-hot-toast'
import type { MarknadSoktermer } from '../../../../services/marknadService'
import { adsAtgarderService } from '../../../../services/adsAtgarderService'
import ConfirmModal from '../../../ui/ConfirmModal'
import { Icon } from '../../../icons/Icon'
import { kortDatum, kr, tal } from '../../marknad/marknadFormat'
import { Tomt } from '../Sektion'
import { meddelaForslagAndrat } from '../atgarder/useVantandeForslag'

type Rad = MarknadSoktermer['rader'][number]

export function SoktermTabell({ data, fran, till, kanForesla }: { data: MarknadSoktermer; fran: string; till: string; kanForesla: boolean }) {
  const [vald, setVald] = useState<Rad | null>(null)
  const [sparar, setSparar] = useState(false)
  const [foreslagna, setForeslagna] = useState<Set<string>>(() => new Set())

  if (!data.rader.length) return <Tomt>Inga söktermer med klick under perioden.</Tomt>

  const foresla = async () => {
    if (!vald) return
    setSparar(true)
    try {
      const r = await adsAtgarderService.foreslaUteslutandeSokord(vald.sokterm, fran, till)
      setForeslagna((s) => new Set(s).add(vald.sokterm))
      meddelaForslagAndrat()
      toast.success(`Förslag ${r.nummer} finns nu under Åtgärder. Inget är ändrat i Google Ads.`)
      setVald(null)
    } catch (e) {
      toast.error((e as Error).message || 'Förslaget kunde inte sparas')
    } finally {
      setSparar(false)
    }
  }

  return (
    <div>
      <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
        <table className="w-full text-sm min-w-[620px]">
          <thead className="text-xs text-slate-400 border-b border-slate-700 sticky top-0 bg-slate-800">
            <tr>
              <th scope="col" className="px-2 py-2 text-left font-medium">Sökterm</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Annonskostnad</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Klick</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Konv.</th>
              <th scope="col" className="px-2 py-2 text-left font-medium">Kampanj</th>
              {kanForesla && (
                <th scope="col" className="px-2 py-2">
                  <span className="sr-only">Åtgärd</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-700/60">
            {data.rader.map((r) => {
              const klar = foreslagna.has(r.sokterm)
              return (
                <tr key={r.sokterm}>
                  <td className="px-2 py-1.5 text-white">{r.sokterm}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{kr(r.kostnad)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{tal(r.klick)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{r.konverteringar ? tal(r.konverteringar, r.konverteringar % 1 ? 1 : 0) : '–'}</td>
                  <td className="px-2 py-1.5 text-xs text-slate-400 max-w-[260px] truncate" title={r.kampanjer}>{r.kampanjer}</td>
                  {kanForesla && (
                    <td className="px-1 py-0.5 text-right">
                      {klar ? (
                        <span className="text-xs text-slate-500">Föreslagen</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setVald(r)}
                          className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
                          title="Föreslå som uteslutande sökord"
                          aria-label={`Föreslå ${r.sokterm} som uteslutande sökord`}
                        >
                          <Icon name="allman.uteslut-sokord" size={16} />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {tal(data.antal_termer)} söktermer med klick sedan veckan {kortDatum(data.fran_vecka)}. Visar de {data.rader.length} dyraste.
      </p>

      <ConfirmModal
        isOpen={!!vald}
        onClose={() => !sparar && setVald(null)}
        onConfirm={foresla}
        loading={sparar}
        title="Föreslå som uteslutande sökord"
        message={
          vald
            ? `Ett förslag att utesluta "${vald.sokterm}" läggs under Åtgärder med talen för ${fran} till ${till} (${kr(vald.kostnad)}, ${tal(vald.klick)} klick). Ingenting ändras i Google Ads: förslaget besvaras under Åtgärder och genomförs först efter ett ja.`
            : ''
        }
        confirmLabel="Lägg förslaget"
      />
    </div>
  )
}
