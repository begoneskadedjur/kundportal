// src/components/admin/customers/record/kundkort3/avsnitt/Loptid.tsx
// Avsnittet Löptid och uppsägning (etapp 4: befintliga paneler flyttade hit).
// Säg upp avtalet och Ångra uppsägningen (knappen som förut låg ovanför
// flikarna, samma rutor), löptidsstapeln, avtalets grupp Löptid (start,
// slut, uppsägningstid, förlängning, option, påminnelser, Radera avtalet) och
// avetableringsavgiften. Uppsägning av en enhet görs i enhetens
// inställningar under Enheter och regioner. Byggs om i etapp 7.

import { Icon } from '../../../../../icons/Icon'
import AvtalsTidslinje from '../../kundkort2/AvtalsTidslinje'
import { AvetableringsAvgift } from '../../kundkort2/SettingsTab'
import { Sektion } from '../../kundkort2/ui'
import { isTerminatedButRunning } from '../../../../../../utils/contractLifecycle'
import { useKundkort } from '../KundkortContext'
import { AvtalsGrupperFor, FinnsUnder, Mangder, MedAvtal } from '../delar'
import { AVSNITTETS_MANGDER } from '../avsnitt'

function UppsagningKnapp() {
  const k = useKundkort()
  const lage = k.uppsagningLage
  if (!lage) return null
  const sagUpp = lage.kind === 'sag-upp'
  return (
    <Sektion rubrik={sagUpp ? 'Säg upp hela avtalet' : 'Avtalet är uppsagt'} label="Uppsägning">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400 min-w-0">
          {sagUpp
            ? 'Används när kunden lämnar oss eller avtalet ska ersättas. Inget händer förrän du bekräftar i rutan.'
            : 'Avtalet löper till sista dagen. Ångra uppsägningen om kunden stannar.'}
        </p>
        <button
          type="button"
          onClick={() => k.setUppsagningOppen(true)}
          disabled={k.uppsagningBusy}
          className={`min-h-[44px] inline-flex items-center gap-2 px-3 rounded-lg border text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] disabled:opacity-50 ${
            sagUpp ? 'border-red-400/45 bg-red-900/25 text-red-200 hover:bg-red-900/40' : 'border-slate-600 text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Icon name={sagUpp ? 'avtalskarta.sagupp' : 'avtalskarta.angrauppsagning'} size={20} />
          {sagUpp ? 'Säg upp avtalet' : 'Ångra uppsägningen'}
        </button>
      </div>
    </Sektion>
  )
}

export default function Loptid() {
  const k = useKundkort()
  const enhetVald = k.selection.kind === 'enhet' && !!k.selUnit
  return (
    <Mangder mangder={AVSNITTETS_MANGDER.loptid} visaVidFel>
      {() => (
        <div className="flex flex-col gap-10 min-w-0">
          <MedAvtal>
            {(tc) => (
              <div className="flex flex-col gap-10 min-w-0">
                {!tc.contract.fromCustomerRow && (
                  <AvtalsTidslinje
                    contract={tc.contract}
                    onAngra={
                      k.isOffice && k.onDataChanged && isTerminatedButRunning(tc.contract) ? () => k.setAngraFranTidslinje(tc.contract) : undefined
                    }
                  />
                )}
                <AvtalsGrupperFor tc={tc} grupper={['loptid']} rubrik="Löptid" utanUppsagning={!!k.uppsagningLage} />
                {!tc.contract.fromCustomerRow && k.onDataChanged && <AvetableringsAvgift tc={tc} />}
              </div>
            )}
          </MedAvtal>
          <UppsagningKnapp />
          <FinnsUnder
            text={
              enhetVald
                ? `Säg upp ${k.urvalsNamn} medan avtalet löper: längst ned i enhetens inställningar under Enheter och regioner.`
                : 'Säg upp en enhet medan avtalet löper: välj enheten i Du tittar på, sedan Enheter och regioner. Avsluta täckning finns också i Omfattning.'
            }
            avsnitt="enheter"
          />
        </div>
      )}
    </Mangder>
  )
}
