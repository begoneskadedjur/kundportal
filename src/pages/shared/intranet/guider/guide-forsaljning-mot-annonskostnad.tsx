// src/pages/shared/intranet/guider/guide-forsaljning-mot-annonskostnad.tsx
// Guidemodul: Följ försäljningen mot annonskostnaden (Marknadsansvarig, dator).
// Sidan Försäljning och marknad (src/pages/admin/ForsaljningMarknad.tsx): menyn Försäljning ›
// Försäljning och marknad, snabbvalen för perioden (urval.PERIODER), fliken Översikt med Perioden i en
// rad och (i), flikarna (urval.FLIKAR, Åtgärder med antalet väntande förslag) och knappen
// Ladda ned rapport (PDF) i sidhuvudet. Talen är påhittade, ingenting hämtas på riktigt.

import { useState } from 'react'
import { Dator, Markor, OvningRam, type MarkorProps, type OvningSvar } from '../skarmkit'
import { Icon } from '../../../../components/icons/Icon'
import type { GuideModul } from './registry'

const MENY = ['Översikt', 'Ärenden', 'Leads (B2B)', 'Leads (Webb)', 'Försäljning och marknad', 'Dokumentsignering', 'Fakturering']
const PERIODER = ['7 dagar', '30 dagar', '90 dagar', 'Denna månad', '12 månader']
const FLIKAR = ['Översikt', 'Förfrågningar', 'Offerter och avtal', 'Annonser', 'Åtgärder']

type Vy = 'leads' | 'sida' | 'klart'

interface Lage {
  vy: Vy
  period: string
  flik: string
  info: boolean
}

const START: Lage = { vy: 'leads', period: '30 dagar', flik: 'Översikt', info: false }

function Skarm({ lage, tryck, markera, nr }: { lage: Lage; tryck: (id: string) => void; markera?: string; nr: number }) {
  const m = (id: string): MarkorProps | undefined => (markera === id ? { pa: true, nr } : undefined)
  const pa = lage.vy !== 'leads'
  const tal = lage.period === '90 dagar' ? { kostnad: '212 400 kr', ny: '988 300 kr', kvot: '4,65' } : { kostnad: '74 100 kr', ny: '351 900 kr', kvot: '4,75' }
  return (
    <Dator adress={pa ? `admin › forsaljning-marknad${lage.period === '90 dagar' ? '?period=90' : ''}` : 'admin › leads-webb'}>
      <div className="flex min-h-[380px]">
        <nav className="hidden w-40 flex-none border-r border-slate-700 bg-slate-950/40 p-2 sm:block">
          <p className="mb-2 px-2 text-[11px] font-bold text-[#20c58f]">BeGone</p>
          {MENY.map((t) => {
            const aktiv = pa ? t === 'Försäljning och marknad' : t === 'Leads (Webb)'
            return (
              <Markor key={t} block markor={m(`meny:${t}`)}>
                <button type="button" onClick={() => tryck(`meny:${t}`)}
                  className={`block w-full truncate rounded-md px-2 py-1 text-left text-[11.5px] ${aktiv ? 'bg-[#20c58f]/15 font-semibold text-[#20c58f]' : 'text-slate-400'}`}>
                  {t}
                </button>
              </Markor>
            )
          })}
        </nav>
        <div className="min-w-0 flex-1 p-3">
          {!pa ? (
            <>
              <p className="mb-2 text-sm font-semibold text-white">Leads (Webb)</p>
              <p className="text-[12px] text-slate-400">Inkorgen med förfrågningarna från begone.se.</p>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-sm font-semibold text-white">Försäljning och marknad</p>
                <Markor markor={m('rapport')}>
                  <button type="button" onClick={() => tryck('rapport')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-2 py-1 text-[11.5px] text-slate-200">
                    <Icon name="rapport.ladda-pdf" size={16} />
                    Ladda ned rapport (PDF)
                  </button>
                </Markor>
              </div>
              <div className="flex flex-wrap gap-x-4 border-b border-slate-700 text-[12px]">
                {FLIKAR.map((f) => (
                  <Markor key={f} markor={m(`flik:${f}`)}>
                    <button type="button" onClick={() => tryck(`flik:${f}`)}
                      className={`-mb-px border-b-2 py-1.5 ${lage.flik === f ? 'border-[#20c58f] font-semibold text-white' : 'border-transparent text-slate-400'}`}>
                      {f === 'Åtgärder' ? 'Åtgärder 2' : f}
                    </button>
                  </Markor>
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
                {PERIODER.map((p) => (
                  <Markor key={p} markor={m(`period:${p}`)}>
                    <button type="button" onClick={() => tryck(`period:${p}`)}
                      className={`border-b-2 pb-0.5 ${lage.period === p ? 'border-[#20c58f] font-semibold text-white' : 'border-transparent text-slate-400'}`}>
                      {p}
                    </button>
                  </Markor>
                ))}
              </div>
              {lage.flik === 'Åtgärder' ? (
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-2.5 text-[12px]">
                  <p className="font-semibold text-white">Väntar på beslut</p>
                  <p className="mt-1 text-slate-300">Förslag 12: söktermen "gratis råttgift" som uteslutande sökord</p>
                  <p className="text-slate-300">Förslag 13: högre budget för Möss</p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-2.5 text-[12px]">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-white">Perioden i en rad</p>
                    <Markor markor={m('info')}>
                      <button type="button" onClick={() => tryck('info')} aria-label="Om Perioden i en rad"
                        className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-600 text-[11px] text-slate-300">i</button>
                    </Markor>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-slate-200">
                    Annonskostnad <strong>{tal.kostnad}</strong> · Ny försäljning <strong>{tal.ny}</strong> · <strong>{tal.kvot}</strong> kronor per annonskrona
                  </p>
                  {lage.info && (
                    <p className="mt-1.5 text-slate-400">
                      Ny försäljning är de intäktsgrupper som är ikryssade under Intäkter och annonskostnad. Kvoten är ny försäljning delat med annonskostnaden.
                    </p>
                  )}
                </div>
              )}
              {lage.vy === 'klart' && (
                <p className="text-[12px] text-[#20c58f]">Rapporten är nedladdad</p>
              )}
            </div>
          )}
        </div>
      </div>
    </Dator>
  )
}

// ─── Visning ───

const VISNING: Array<{ lage: Lage; markera: string }> = [
  { lage: START, markera: 'meny:Försäljning och marknad' },
  { lage: { ...START, vy: 'sida' }, markera: 'period:90 dagar' },
  { lage: { ...START, vy: 'sida', period: '90 dagar' }, markera: 'info' },
  { lage: { ...START, vy: 'sida', period: '90 dagar', info: true }, markera: 'flik:Åtgärder' },
  { lage: { ...START, vy: 'sida', period: '90 dagar', flik: 'Åtgärder' }, markera: 'rapport' },
]

function Visning({ steg, onNasta }: { steg: number; onNasta: () => void }) {
  const v = VISNING[Math.min(steg, VISNING.length - 1)]!
  return <Skarm lage={v.lage} markera={v.markera} nr={steg + 1} tryck={(id) => { if (id === v.markera) onNasta() }} />
}

// ─── Övning ───

const BORJA: OvningSvar = { typ: 'tips', titel: 'Börja här', text: 'På måndag går ni igenom de senaste 90 dagarna. Ta fram rapporten att visa.' }

function Ovning() {
  const [lage, setLage] = useState<Lage>(START)
  const [svar, setSvar] = useState<OvningSvar>(BORJA)
  const [fel, setFel] = useState(0)
  const miss = (text: string) => { setFel((f) => f + 1); setSvar({ typ: 'fel', titel: 'Inte där', text }) }

  const tryck = (id: string) => {
    if (lage.vy === 'klart') return
    if (lage.vy === 'leads') {
      if (id === 'meny:Försäljning och marknad') {
        setLage({ ...lage, vy: 'sida' })
        setSvar({ typ: 'tips', titel: 'Rätt sida', text: 'Perioden står på 30 dagar. Mötet gäller 90 dagar.' })
      } else miss('Statistiken och annonserna ligger inte längre i Leads (Webb). Leta i menyn under Försäljning.')
      return
    }
    if (id.startsWith('period:')) {
      const p = id.slice(7)
      setLage({ ...lage, period: p })
      if (p === '90 dagar') setSvar({ typ: 'tips', titel: '90 dagar', text: 'Perioden gäller alla flikar och rapporten. Ladda ned rapporten.' })
      else miss(`${p} är en annan period än mötet gäller. Välj 90 dagar.`)
      return
    }
    if (id === 'rapport') {
      if (lage.period !== '90 dagar') { miss('Rapporten tar perioden som är vald. Välj 90 dagar först.'); return }
      setLage({ ...lage, vy: 'klart' })
      setSvar({
        typ: 'ok',
        titel: fel === 0 ? 'Felfritt, du kan det här' : 'Klart',
        text: `Rapporten för de senaste 90 dagarna laddades ned, med perioden i filnamnet.${fel ? ` Du tryckte fel ${fel} ${fel === 1 ? 'gång' : 'gånger'} på vägen, det gör inget.` : ''}`,
      })
      return
    }
    if (id === 'info') { setLage({ ...lage, info: !lage.info }); return }
    if (id.startsWith('flik:')) {
      setLage({ ...lage, flik: id.slice(5) })
      setSvar({ typ: 'tips', titel: 'Bra att titta på', text: 'Flikarna visar samma period. Rapporten tar med allt viktigt från alla flikar, så du behöver inte gå igenom dem först.' })
      return
    }
    if (id.startsWith('meny:')) miss('Du är redan på rätt sida. Välj perioden och ladda ned rapporten.')
  }

  const framsteg = lage.vy === 'leads' ? 0 : lage.vy === 'klart' ? 3 : lage.period === '90 dagar' ? 2 : 1
  return (
    <OvningRam bred framsteg={framsteg} totalt={3} svar={svar} onBorjaOm={() => { setLage(START); setSvar(BORJA); setFel(0) }}>
      <Skarm lage={lage} tryck={tryck} nr={0} />
    </OvningRam>
  )
}

export default { Visning, Ovning } satisfies GuideModul
