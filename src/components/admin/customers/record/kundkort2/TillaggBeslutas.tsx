// src/components/admin/customers/record/kundkort2/TillaggBeslutas.tsx
// "Tilläggsstationer beslutas" i gruppen Innehåll och utrustning (alternativ B,
// Christian 2026-12-17): av kontoret varje gång, eller direkt som tillägg
// utöver avtalet när ärendet stängs. Förvalet: direkt för avtal utan premie
// (t.ex. avropsavtal), annars kontoret (src/shared/addonAutoDecision.ts).
// Ändras bara av faktureringsansvariga; databasen kontrollerar det och loggar
// ändringen i avtalets händelser (contract_set_addon_decision_mode).

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Loader2 } from 'lucide-react'
import type { RecordContract } from '../../../../../hooks/useCustomerRecord'
import { AddonAutoDecisionService } from '../../../../../services/addonAutoDecisionService'
import {
  ADDON_DECISION_LABEL,
  contractHasPremium,
  defaultAddonDecisionMode,
  effectiveAddonDecisionMode,
  explicitAddonDecisionMode,
  type AddonDecisionSetting,
} from '../../../../../shared/addonAutoDecision'
import { FALT } from './styles'
import { Falt } from './ui'
import { AVTAL_HJALP } from './installningarHjalp'

export default function TillaggBeslutas({
  contract,
  canApprove,
  onChanged,
}: {
  contract: RecordContract
  canApprove: boolean
  onChanged?: () => void | Promise<void>
}) {
  const saved = explicitAddonDecisionMode(contract as { addon_decision_mode?: string | null })
  // Visas direkt efter sparningen, innan kundkortet läst om avtalet
  const [explicit, setExplicit] = useState<AddonDecisionSetting | null>(saved)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setExplicit(saved)
  }, [contract.id, saved])

  const premie = { annual_value: contract.annual_value }
  const effective = effectiveAddonDecisionMode({ ...premie, addon_decision_mode: explicit })
  const forval = defaultAddonDecisionMode(premie)
  const id = `tillagg-beslutas-${contract.id}`

  const change = async (next: AddonDecisionSetting) => {
    if (next === effective) return
    setSaving(true)
    try {
      await AddonAutoDecisionService.setMode(contract.id, next)
      setExplicit(next)
      toast.success(`Tilläggsstationer beslutas nu ${next === 'direct' ? 'direkt när ärendet stängs' : 'av kontoret'}`)
      await onChanged?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Inställningen kunde inte sparas')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Falt etikett="Tilläggsstationer beslutas" htmlFor={id} hjalp={AVTAL_HJALP.tillaggBeslutas} kalla={explicit ? 'valt för avtalet' : contractHasPremium(premie) ? 'förval, avtal med premie' : 'förval, avtal utan premie'}>
      <div className="flex items-center gap-2">
        <select
          id={id}
          value={effective}
          onChange={(e) => void change(e.target.value as AddonDecisionSetting)}
          disabled={!canApprove || saving}
          className={`${FALT} disabled:opacity-60`}
        >
          {(['office', 'direct'] as const).map((m) => (
            <option key={m} value={m}>
              {ADDON_DECISION_LABEL[m]}
              {!explicit && m === forval ? ' (förval)' : ''}
            </option>
          ))}
        </select>
        {saving && <Loader2 className="w-4 h-4 animate-spin text-slate-400 shrink-0" aria-label="Sparar" />}
      </div>
      <p className="text-xs text-slate-500 pt-1">
        {effective === 'direct'
          ? 'När ärendet där teknikern satt ut tilläggsstationer stängs blir de tillägg utöver avtalet med priset i prislistan. Fakturan från utsättningsdagen skapas och väntar under Kräver godkännande. Arbetstiden för att hantera tilläggen ändras inte. Saknas pris står stationerna kvar här för beslut.'
          : 'Kontoret beslutar varje gång teknikern satt ut tilläggsstationer, under Att besluta ovan.'}
        {!canApprove && ' Ändras av faktureringsansvariga.'}
      </p>
    </Falt>
  )
}
