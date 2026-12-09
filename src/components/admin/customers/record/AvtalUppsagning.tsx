// src/components/admin/customers/record/AvtalUppsagning.tsx
// Säg upp avtalet och Ångra uppsägningen, gemensamt för gamla avtalskartan
// (kugghjulet vid Löptid) och nya kundkortets knapp vid flikraden
// (docs/avetablering/PLAN.md).
//
//  - SagUppAvtaletModal: torrkörningen före bekräftelsen (sista dag låst,
//    avetablering, borttagna besök). Har kunden flera avtal väljs avtalet i rutan.
//  - AngraUppsagningModal: bekräftelse före ångra. Har avetableringen redan
//    börjat (kontrollbesöket pågår eller stationer är upphämtade) varnar rutan
//    att de upphämtade stationerna inte läggs tillbaka automatiskt.
//  - sagUppAvtalet / angraUppsagningen: serverns väg (api/avetablering.ts via
//    ContractScopeService) med samma meddelanden från båda ställena.
// Bara admin och koordinator (servern kontrollerar rollen).

import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../../ui/Modal'
import AvetableringKonsekvens from '../AvetableringKonsekvens'
import { useAvetableringPlan } from '../../../../hooks/useAvetableringPlan'
import { AvetableringService, type UndoCheck } from '../../../../services/avetableringService'
import { ContractScopeService } from '../../../../services/contractScopeService'
import { contractDisplayName, formatDateSv, type RecordContract } from '../../../../hooks/useCustomerRecord'
import { contractLastValidDay } from '../../../../utils/contractLifecycle'

/** Dagens datum i svensk tid (ÅÅÅÅ-MM-DD) */
const idagSv = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })

const KNAPP_AVBRYT = 'min-h-[44px] text-sm font-semibold text-slate-300 px-4 rounded-lg hover:bg-slate-800'
const KNAPP_SAG_UPP = 'min-h-[44px] text-sm font-semibold text-white bg-red-600 px-4 rounded-lg hover:bg-red-500 disabled:opacity-40'
const KNAPP_ANGRA = 'min-h-[44px] text-sm font-semibold text-white bg-slate-700 px-4 rounded-lg hover:bg-slate-600 disabled:opacity-40'

/** Säg upp avtalet. Returnerar true när uppsägningen gick igenom. */
export async function sagUppAvtalet(contract: RecordContract, reason: string | null): Promise<boolean> {
  try {
    const result = await ContractScopeService.terminateContract(contract.id, reason)
    const endDate = result.plan.lastDay
    const avetablering = result.createdDecommissions.length > 0
      ? ` Avetablering bokad ${result.createdDecommissions.map((d) => formatDateSv(d.date)).join(', ')}.`
      : ''
    toast.success(
      endDate < idagSv()
        ? `${contractDisplayName(contract)} är avslutat (gällde t.o.m. ${formatDateSv(endDate)}).`
        : `${contractDisplayName(contract)} uppsagt, löper till och med ${formatDateSv(endDate)}.${avetablering}`
    )
    for (const w of result.warnings) toast(w, { duration: 8000 })
    return true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Kunde inte säga upp avtalet')
    return false
  }
}

/** Ångra uppsägningen. Returnerar true när avtalet är aktivt igen. */
export async function angraUppsagningen(contract: RecordContract): Promise<boolean> {
  try {
    await ContractScopeService.reactivateContract(contract.id)
    toast.success(
      `${contractDisplayName(contract)} är aktivt igen. Scheman återupptagna, borttagna besök återställda och avetableringen borttagen.`
    )
    return true
  } catch (err) {
    toast.error(err instanceof Error ? err.message : 'Kunde inte återaktivera avtalet')
    return false
  }
}

// ---------------------------------------------------------------------------
// Säg upp avtalet
// ---------------------------------------------------------------------------

export function SagUppAvtaletModal({
  contracts,
  initialId,
  busy,
  onClose,
  onConfirm,
}: {
  /** Avtalen som kan sägas upp. Fler än ett: rutan låter användaren välja. */
  contracts: RecordContract[]
  initialId?: string | null
  busy: boolean
  onClose: () => void
  onConfirm: (contract: RecordContract, reason: string | null) => void
}) {
  // Sista dagen räknas fram på servern ur bindningstid och uppsägningstid och
  // kan inte ändras (docs/avetablering/PLAN.md, beslut 11). Rutan visar
  // konsekvensen före bekräftelsen: sista dag, avetablering, borttagna besök.
  const [valtId, setValtId] = useState<string | null>(
    initialId && contracts.some((c) => c.id === initialId) ? initialId : contracts.length === 1 ? contracts[0].id : null
  )
  const contract = contracts.find((c) => c.id === valtId) ?? null
  const scope = useMemo(() => (valtId ? { kind: 'contract' as const, contractId: valtId } : null), [valtId])
  const { plan, error, loading } = useAvetableringPlan(scope)
  const [reason, setReason] = useState('')

  const footer = (
    <div className="flex justify-end gap-2 px-4 py-3">
      <button type="button" onClick={onClose} className={KNAPP_AVBRYT}>
        Avbryt
      </button>
      <button
        type="button"
        onClick={() => contract && onConfirm(contract, reason.trim() || null)}
        disabled={busy || loading || !contract || !plan || !!plan.blocked}
        title={plan?.blocked ?? undefined}
        className={KNAPP_SAG_UPP}
      >
        Säg upp avtalet
      </button>
    </div>
  )

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={contract ? `Säg upp ${contractDisplayName(contract)}` : 'Säg upp avtalet'}
      size="md"
      footer={footer}
      zIndex={140}
      usePortal
    >
      <div className="p-4 space-y-3">
        {contracts.length > 1 && (
          <fieldset>
            <legend className="block text-xs font-medium text-slate-400 mb-1">Vilket avtal?</legend>
            <div className="space-y-1">
              {contracts.map((c) => (
                <label key={c.id} className="flex items-center gap-3 min-h-[44px] px-3 rounded-lg border border-slate-700 hover:bg-slate-800/60 cursor-pointer">
                  <input
                    type="radio"
                    name="avtal-att-saga-upp"
                    checked={valtId === c.id}
                    onChange={() => setValtId(c.id)}
                    className="accent-[#20c58f]"
                  />
                  <span className="text-sm text-slate-200">{contractDisplayName(c)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <p className="text-xs text-slate-400">
          Avtalet bevaras som historik med all fakturering och alla ärenden. Bara detta avtal
          påverkas, kundens övriga avtal löper vidare.
        </p>

        {valtId ? (
          <AvetableringKonsekvens plan={plan} loading={loading} error={error} />
        ) : (
          <p className="text-sm text-slate-400">Välj avtalet för att se sista dagen och vad som händer.</p>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-400 mb-1">Anledning (valfritt)</label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="t.ex. Ersatt av nytt avtal"
            className="w-full bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#20c58f]"
          />
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Ångra uppsägningen
// ---------------------------------------------------------------------------

export function AngraUppsagningModal({
  contract,
  busy,
  onClose,
  onConfirm,
}: {
  contract: RecordContract
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const [check, setCheck] = useState<UndoCheck | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)

  useEffect(() => {
    let avbruten = false
    setCheck(null)
    setCheckError(null)
    AvetableringService.undoCheck({ contractId: contract.id })
      .then((c) => { if (!avbruten) setCheck(c) })
      .catch((e) => { if (!avbruten) setCheckError(e instanceof Error ? e.message : 'Kunde inte läsa avetableringen') })
    return () => { avbruten = true }
  }, [contract.id])

  const paborjad = check?.started ?? []
  const upphamtade = paborjad.reduce((s, x) => s + x.pickedUp, 0)
  const pagar = paborjad.some((x) => x.sessionInProgress)
  const laddar = !check && !checkError
  const sistaDag = contractLastValidDay(contract)

  const footer = (
    <div className="flex justify-end gap-2 px-4 py-3">
      <button type="button" onClick={onClose} className={KNAPP_AVBRYT}>
        Avbryt
      </button>
      <button type="button" onClick={onConfirm} disabled={busy || laddar} className={KNAPP_ANGRA}>
        {paborjad.length > 0 ? 'Ångra ändå' : 'Ångra uppsägningen'}
      </button>
    </div>
  )

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Ångra uppsägningen"
      subtitle={contractDisplayName(contract)}
      size="md"
      footer={footer}
      zIndex={140}
      usePortal
    >
      <div className="p-4 space-y-3">
        <p className="text-sm text-slate-300">
          Avtalet blir aktivt igen{sistaDag ? `, i stället för att upphöra efter ${formatDateSv(sistaDag)}` : ''}.
          Scheman återupptas, besök som togs bort vid uppsägningen bokas igen och avetableringen tas bort.
        </p>
        <p className="text-xs text-slate-400">
          Planerade fakturor skapas inte om av sig själva. Kör fakturagenereringen från faktureringsvyn.
        </p>

        {laddar && <p className="text-sm text-slate-400">Kontrollerar avetableringen...</p>}
        {checkError && (
          <p className="text-sm text-amber-300">Kunde inte kontrollera om avetableringen har börjat ({checkError}). Du kan ångra ändå.</p>
        )}

        {paborjad.length > 0 && (
          <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 space-y-1">
            <p className="text-sm font-semibold text-red-200">Avetableringen är redan påbörjad</p>
            <p className="text-sm text-red-100/90">
              {pagar ? 'Teknikerns kontrollbesök pågår. ' : ''}
              {upphamtade > 0
                ? `${upphamtade} ${upphamtade === 1 ? 'station är upphämtad eller markerad som saknad' : 'stationer är upphämtade eller markerade som saknade'}. `
                : ''}
              Upphämtade stationer återställs inte automatiskt. De måste placeras ut igen och läggas tillbaka i utrustningen för hand.
            </p>
          </div>
        )}
        {check && check.completed > 0 && (
          <p className="text-sm text-amber-300">
            {check.completed === 1 ? 'En avetablering är redan avslutad och ligger kvar.' : `${check.completed} avetableringar är redan avslutade och ligger kvar.`}
          </p>
        )}
      </div>
    </Modal>
  )
}
