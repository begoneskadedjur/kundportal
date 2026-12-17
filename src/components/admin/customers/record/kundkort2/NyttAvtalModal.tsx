// src/components/admin/customers/record/kundkort2/NyttAvtalModal.tsx
// Skapa avtal i nya kundkortet. Samma tre vägar som gamla avtalskartan:
//   1. Nytt tomt avtal på kundraden (kartans tomma avtalsblad,
//      ContractScopeService.createBlankContract), med enheterna i § 1 direkt
//   2. Riktigt avtal av kundkortets avtalsfält (kartans Skapa avtal,
//      createFromCustomerRow, historiken följer med från en ensam importrest)
//   3. Riktigt avtal av en importrest (createFromImportedContract)
// Avtalstypen väljs bland samma typer som i Skapa avtal eller offert.
// Premie, löptid och resten fylls i under avtalets Inställningar.

import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from '../../../../ui/Modal'
import Button from '../../../../ui/Button'
import {
  contractDisplayName,
  customerRowName,
  isEndedContract,
  isImportedContract,
  type RecordContract,
  type RecordCustomer,
} from '../../../../../hooks/useCustomerRecord'
import { ContractScopeService } from '../../../../../services/contractScopeService'
import { useContractTypeOptions } from '../../../../../hooks/useContractTypeOptions'
import { todayKey } from '../../../../../utils/contractLifecycle'
import { isoDate, kr } from './agreement'

interface Props {
  root: RecordCustomer
  units: RecordCustomer[]
  /** Familjens alla avtal (kundkortsavtal och importrester ingår) */
  contracts: RecordContract[]
  /** Förvald utgångspunkt, t.ex. "kundrad:<id>" eller "import:<id>" */
  initialSource?: string | null
  onClose: () => void
  /** Avtalet är skapat: läs om kundkortet och visa det */
  onCreated: (contractId: string) => void | Promise<void>
}

const KRYSS = 'mt-0.5 w-4 h-4 border-slate-600 bg-slate-700 text-[#20c58f] focus:ring-[#20c58f]'
const RAD = 'flex items-start gap-2 px-3 py-2 rounded-lg hover:bg-slate-800/50 cursor-pointer'
const SELECT =
  'w-full px-3 py-1.5 bg-slate-800 border border-slate-700 text-slate-200 text-sm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#20c58f]'

type Omfattning = 'ingen' | 'alla' | 'valda'

export default function NyttAvtalModal({ root, units, contracts, initialSource, onClose, onCreated }: Props) {
  const { options: contractTypes } = useContractTypeOptions()
  const byId = useMemo(() => new Map([root, ...units].map((c) => [c.id, c])), [root, units])
  const rowContracts = contracts.filter((c) => c.fromCustomerRow && !isEndedContract(c))
  const imported = contracts.filter((c) => !c.fromCustomerRow && isImportedContract(c) && !isEndedContract(c))
  const hasPapers = contracts.some((c) => !c.fromCustomerRow && !isImportedContract(c) && !isEndedContract(c))
  const isSingleSite = units.length === 0

  const [source, setSource] = useState<string>(
    initialSource ?? (!hasPapers && rowContracts.length > 0 ? `kundrad:${rowContracts[0].id}` : 'tomt')
  )
  const [typeName, setTypeName] = useState('')
  const [omfattning, setOmfattning] = useState<Omfattning>(isSingleSite ? 'alla' : 'ingen')
  const [valda, setValda] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState(false)

  const ownerName = (c: RecordContract) => customerRowName(byId.get(c.customer_id ?? '') ?? root)
  const rowLine = (c: RecordContract) =>
    [
      ownerName(c),
      Number(c.annual_value ?? 0) > 0 ? `${kr(Number(c.annual_value))}/år` : null,
      c.contract_start_date ? `${isoDate(c.contract_start_date)}${c.contract_end_date ? ` till ${isoDate(c.contract_end_date)}` : ''}` : null,
    ]
      .filter(Boolean)
      .join(' · ')

  const isImport = source.startsWith('import:')
  const valid = !busy && (source !== 'tomt' || omfattning !== 'valda' || valda.size > 0)

  const create = async () => {
    if (!valid) return
    setBusy(true)
    const type = typeName || undefined
    try {
      let id: string
      if (source === 'tomt') {
        id = await ContractScopeService.createBlankContract(root.id, { label: type ?? null, contractType: type ?? null })
        const today = todayKey()
        const ids = omfattning === 'alla' ? (isSingleSite ? [root.id] : units.map((u) => u.id)) : omfattning === 'valda' ? [...valda] : []
        if (ids.length > 0) await ContractScopeService.coverAll(id, ids, today)
        toast.success(
          `Nytt avtal${type ? ` (${type})` : ''} skapat${ids.length > 0 ? ` med ${ids.length} ${ids.length === 1 ? 'enhet' : 'enheter'} i § 1 från i dag` : ''}. Fyll i årspremie under Fakturering och löptid under Löptid. Avtalsåret följer avtalsdagen.`
        )
      } else if (source.startsWith('kundrad:')) {
        const row = rowContracts.find((c) => `kundrad:${c.id}` === source)
        if (!row) throw new Error('Kundkortets avtal hittades inte')
        const ownerId = row.customer_id ?? root.id
        // Historiken flyttas från kundradens enda importrest, som i kartan
        const ownerLeftovers = imported.filter((c) => c.customer_id === ownerId)
        const replaces = ownerLeftovers.length === 1 ? ownerLeftovers[0].id : null
        id = await ContractScopeService.createFromCustomerRow(ownerId, type ?? row.label ?? row.contract_type ?? undefined, replaces)
        toast.success(
          replaces
            ? `Avtal skapat för ${ownerName(row)}, historiken följde med. Lägg nu in tjänster och kostnader under Innehåll och utrustning.`
            : `Avtal skapat för ${ownerName(row)}. Lägg nu in tjänster och kostnader under Innehåll och utrustning.`
        )
      } else {
        const imp = imported.find((c) => `import:${c.id}` === source)
        if (!imp) throw new Error('Importresten hittades inte')
        id = await ContractScopeService.createFromImportedContract(imp.id)
        toast.success(`Avtal skapat från ${contractDisplayName(imp)}, belopp, datum och historik följde med.`)
      }
      await onCreated(id)
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kunde inte skapa avtalet')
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
      title="Nytt avtal"
      subtitle={customerRowName(root)}
      footer={
        <div className="px-4 py-2.5 flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
            Avbryt
          </Button>
          <Button variant="primary" size="sm" onClick={() => void create()} disabled={!valid} loading={busy}>
            Skapa avtal
          </Button>
        </div>
      }
    >
      <div className="p-4 space-y-3">
        {(rowContracts.length > 0 || imported.length > 0) && (
          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <h3 className="text-sm font-semibold text-slate-200 mb-2">Utgångspunkt</h3>
            <div className="space-y-1" role="radiogroup" aria-label="Utgångspunkt">
              <label className={RAD}>
                <input type="radio" name="nytt-avtal-kalla" checked={source === 'tomt'} onChange={() => setSource('tomt')} className={KRYSS} />
                <span>
                  <span className="block text-sm text-slate-100">Nytt tomt avtal</span>
                  <span className="block text-xs text-slate-400">Premie och löptid fylls i efteråt.</span>
                </span>
              </label>
              {rowContracts.map((c) => (
                <label key={c.id} className={RAD}>
                  <input type="radio" name="nytt-avtal-kalla" checked={source === `kundrad:${c.id}`} onChange={() => setSource(`kundrad:${c.id}`)} className={KRYSS} />
                  <span>
                    <span className="block text-sm text-slate-100">Kundkortets avtal: {contractDisplayName(c)}</span>
                    <span className="block text-xs text-slate-400">{rowLine(c)}</span>
                  </span>
                </label>
              ))}
              {imported.map((c) => (
                <label key={c.id} className={RAD}>
                  <input type="radio" name="nytt-avtal-kalla" checked={source === `import:${c.id}`} onChange={() => setSource(`import:${c.id}`)} className={KRYSS} />
                  <span>
                    <span className="block text-sm text-slate-100">Importerat avtal: {contractDisplayName(c)}</span>
                    <span className="block text-xs text-slate-400">{rowLine(c)}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {!isImport && (
          <div>
            <label htmlFor="nytt-avtal-typ" className="block text-xs font-medium text-slate-400 mb-1">
              Avtalstyp
            </label>
            <select id="nytt-avtal-typ" value={typeName} onChange={(e) => setTypeName(e.target.value)} className={SELECT}>
              <option value="">Sätt typ senare</option>
              {contractTypes.map((t) => (
                <option key={t.serviceId} value={t.value}>
                  {t.value}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">Samma avtalstyper som i Skapa avtal eller offert. Namnet blir avtalets rubrik.</p>
          </div>
        )}

        {source === 'tomt' && (
          <div className="p-3 bg-slate-800/30 border border-slate-700 rounded-xl">
            <h3 className="text-sm font-semibold text-slate-200 mb-2">§ 1 Omfattning</h3>
            {isSingleSite ? (
              <label className={RAD}>
                <input type="checkbox" checked={omfattning === 'alla'} onChange={(e) => setOmfattning(e.target.checked ? 'alla' : 'ingen')} className={`${KRYSS} rounded`} />
                <span className="text-sm text-slate-100">Skriv in {root.company_name} i § 1 från i dag</span>
              </label>
            ) : (
              <div className="space-y-1" role="radiogroup" aria-label="Omfattning">
                <label className={RAD}>
                  <input type="radio" name="nytt-avtal-omf" checked={omfattning === 'ingen'} onChange={() => setOmfattning('ingen')} className={KRYSS} />
                  <span className="text-sm text-slate-100">Inga enheter än, de läggs till under Omfattning</span>
                </label>
                <label className={RAD}>
                  <input type="radio" name="nytt-avtal-omf" checked={omfattning === 'alla'} onChange={() => setOmfattning('alla')} className={KRYSS} />
                  <span className="text-sm text-slate-100">Alla {units.length} enheter från i dag</span>
                </label>
                <label className={RAD}>
                  <input type="radio" name="nytt-avtal-omf" checked={omfattning === 'valda'} onChange={() => setOmfattning('valda')} className={KRYSS} />
                  <span className="text-sm text-slate-100">Valda enheter från i dag</span>
                </label>
                {omfattning === 'valda' && (
                  <div className="ml-6 max-h-56 overflow-y-auto space-y-1">
                    {units.map((u) => (
                      <label key={u.id} className={RAD}>
                        <input
                          type="checkbox"
                          checked={valda.has(u.id)}
                          onChange={(e) => {
                            const next = new Set(valda)
                            if (e.target.checked) next.add(u.id)
                            else next.delete(u.id)
                            setValda(next)
                          }}
                          className={`${KRYSS} rounded`}
                        />
                        <span className="text-sm text-slate-100">{customerRowName(u)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
