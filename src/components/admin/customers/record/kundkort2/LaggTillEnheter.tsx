// src/components/admin/customers/record/kundkort2/LaggTillEnheter.tsx
// Lägg till enheter i ett avtals § 1 Omfattning från nya kundkortet. Ersätter
// gamla avtalskartans drag och släpp: dra en enhet till pappret (addSite),
// dra en § 1-rad från ett annat avtal (moveSite) och dra Hela verksamheten
// (covers_all_sites, eller alla dagens enheter). Samma anrop som kartan
// (ContractScopeService), inget nytt i databasen.

import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../../../ui/Modal'
import Button from '../../../../ui/Button'
import DateField from '../../../../ui/DateField'
import { Icon } from '../../../../icons/Icon'
import {
  contractDisplayName,
  customerRowName,
  isEndedContract,
  isImportedContract,
  type RecordContract,
  type RecordContractSite,
  type RecordCustomer,
} from '../../../../../hooks/useCustomerRecord'
import { ContractScopeService } from '../../../../../services/contractScopeService'
import { activeScopeByContractOf, contractLocations } from '../contractFollowup'
import { todayKey } from '../../../../../utils/contractLifecycle'
import { isoDate } from './agreement'

interface Props {
  contract: RecordContract
  root: RecordCustomer
  units: RecordCustomer[]
  /** Familjens avtal (för "står i" och flytt) */
  contracts: RecordContract[]
  contractSites: RecordContractSite[]
  onClose: () => void
  /** Skrivet: läs om kundkortet */
  onDone: () => void | Promise<void>
}

const RAD = 'flex items-start gap-2 px-3 py-2 rounded-lg hover:bg-slate-800/50 cursor-pointer'
const KRYSS = 'mt-0.5 w-4 h-4 rounded border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]'

export default function LaggTillEnheter({ contract, root, units, contracts, contractSites, onClose, onDone }: Props) {
  const today = todayKey()
  const isSingleSite = units.length === 0
  const start = contract.contract_start_date ?? contract.start_date ?? null
  const [date, setDate] = useState(today)
  const [coversAll, setCoversAll] = useState(false)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set())
  /** Enheter som flyttas: § 1-raden i det andra avtalet avslutas samma dag */
  const [moves, setMoves] = useState<Map<string, string>>(() => new Map())
  const [busy, setBusy] = useState(false)

  const { candidates, otherRows } = useMemo(() => {
    const scope = activeScopeByContractOf(contractSites, today)
    const inThis = new Set((scope.get(contract.id) ?? []).map((cs) => cs.customer_id))
    // Samma regler som kartans validateDrop
    const list = contractLocations(root, units).filter(
      (l) => !inThis.has(l.id) && !(!isSingleSite && contract.customer_id === l.id)
    )
    const live = contracts.filter((c) => c.id !== contract.id && !c.fromCustomerRow && !isImportedContract(c) && !isEndedContract(c))
    const other = new Map<string, { contract: RecordContract; row: RecordContractSite }[]>()
    for (const c of live) {
      for (const cs of scope.get(c.id) ?? []) {
        if (cs.active_to) continue
        other.set(cs.customer_id, [...(other.get(cs.customer_id) ?? []), { contract: c, row: cs }])
      }
    }
    return { candidates: list, otherRows: other }
  }, [contractSites, today, contract.id, contract.customer_id, root, units, isSingleSite, contracts])

  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    setChosen(next)
    if (!on && moves.has(id)) {
      const m = new Map(moves)
      m.delete(id)
      setMoves(m)
    }
  }
  const toggleMove = (unitId: string, rowId: string, on: boolean) => {
    const m = new Map(moves)
    if (on) m.set(unitId, rowId)
    else m.delete(unitId)
    setMoves(m)
  }

  const name = contractDisplayName(contract)
  const valid = coversAll || (chosen.size > 0 && !!date)

  const save = async () => {
    if (!valid) return
    setBusy(true)
    try {
      if (coversAll) {
        await ContractScopeService.setCoversAllSites(contract.id, true)
        toast.success(`${name} omfattar nu hela verksamheten, alla ${units.length} enheter och enheter som tillkommer senare.`)
      } else {
        let done = 0
        for (const unitId of chosen) {
          const moveRow = moves.get(unitId)
          if (moveRow) await ContractScopeService.moveSite(moveRow, contract.id, unitId, date)
          else await ContractScopeService.addSite(contract.id, unitId, date)
          done++
        }
        const moved = [...chosen].filter((id) => moves.has(id)).length
        toast.success(
          `${done} ${done === 1 ? 'enhet' : 'enheter'} i § 1 Omfattning för ${name} från ${isoDate(date)}.` +
            (moved > 0 ? ` ${moved} flyttade, täckningen i det andra avtalet slutar samma dag.` : '')
        )
      }
      await onDone()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte uppdatera omfattningen')
      await onDone()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      usePortal
      size="md"
      preventClose={busy}
      title="Lägg till enheter"
      subtitle={`§ 1 Omfattning · ${name}`}
      footer={
        <div className="px-4 py-2.5 flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
            Avbryt
          </Button>
          <Button variant="primary" size="sm" onClick={() => void save()} disabled={!valid || busy} loading={busy}>
            {coversAll ? 'Täck hela verksamheten' : chosen.size > 0 ? `Lägg till ${chosen.size}` : 'Lägg till'}
          </Button>
        </div>
      }
    >
      <div className="p-4 space-y-3">
        {contract.covers_all_sites ? (
          <p className="text-sm text-slate-300">Avtalet omfattar redan hela verksamheten, även enheter som tillkommer.</p>
        ) : (
          <>
            {!isSingleSite && (
              <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={coversAll} onChange={(e) => setCoversAll(e.target.checked)} className={KRYSS} />
                  <span>
                    <span className="block text-sm text-slate-100">Hela verksamheten, löpande</span>
                    <span className="block text-xs text-slate-400">
                      Alla {units.length} enheter, och enheter som tillkommer senare täcks automatiskt.
                    </span>
                  </span>
                </label>
              </div>
            )}

            {!coversAll && (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-slate-200 mb-2 flex items-center gap-1.5">
                    <Icon name="avtalskarta.enhet" size={16} className="text-[#20c58f]" />
                    Enheter
                  </h3>
                  {candidates.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">Alla enheter står redan i avtalet.</p>
                  ) : (
                    <div className="max-h-72 overflow-y-auto space-y-1">
                      {candidates.map((u) => {
                        const others = otherRows.get(u.id) ?? []
                        const checked = chosen.has(u.id)
                        return (
                          <div key={u.id}>
                            <label className={RAD}>
                              <input type="checkbox" checked={checked} onChange={(e) => toggle(u.id, e.target.checked)} className={KRYSS} />
                              <span className="min-w-0">
                                <span className="block text-sm text-slate-100">{isSingleSite ? u.company_name : customerRowName(u)}</span>
                                {others.length > 0 && (
                                  <span className="block text-xs text-slate-400">
                                    Står i {others.map((o) => contractDisplayName(o.contract)).join(', ')}
                                  </span>
                                )}
                              </span>
                            </label>
                            {checked &&
                              others.map((o) => (
                                <label key={o.row.id} className="ml-9 flex items-center gap-2 py-1 text-xs text-slate-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={moves.get(u.id) === o.row.id}
                                    onChange={(e) => toggleMove(u.id, o.row.id, e.target.checked)}
                                    className={KRYSS}
                                  />
                                  Flytta från {contractDisplayName(o.contract)}, täckningen där slutar samma dag
                                </label>
                              ))}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1" htmlFor="lagg-till-enheter-datum">
                    Täckning gäller från
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-44">
                      <DateField
                        id="lagg-till-enheter-datum"
                        value={date}
                        onChange={setDate}
                        className="w-full pl-9 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:ring-2 focus:ring-[#20c58f] focus:outline-none"
                      />
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setDate(today)}>
                      I dag
                    </Button>
                    {start && (
                      <Button variant="ghost" size="sm" onClick={() => setDate(start)}>
                        Avtalsstart {isoDate(start)}
                      </Button>
                    )}
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
