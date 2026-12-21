// src/components/admin/customers/record/kundkort2/ContractTree.tsx
// Trädet till vänster på kundkortet (Avtalskarta 2, etapp 3a): kunden (ihop
// med avtalet när kunden bara har ett), avtal, delar, enheter och avrop.
// Orange punkt där något ska göras. Sökfält när det finns fler än 15
// enheter. På mobil blir trädet en väljare överst.

import { useMemo, useState } from 'react'
import { Icon, type IconName } from '../../../../icons/Icon'
import { contractDisplayName } from '../../../../../hooks/useCustomerRecord'
import { antal, kr, partLabel } from './agreement'
import { FALT } from './styles'
import {
  UNIT_TODO_TEXT,
  sameSelection,
  type Selection,
  type TreeContract,
  type TreeModel,
  type TreeUnit,
} from './selection'

interface Props {
  model: TreeModel
  customerName: string
  /** Enheter i familjen som inte ligger i något avtal */
  looseUnits: { unitId: string; name: string }[]
  selection: Selection
  onSelect: (sel: Selection) => void
  /** Urvalet har en viktig anteckning eller förfallen uppföljning (Anteckningar) */
  noteFlag?: (sel: Selection) => boolean
  /** Regionskund: "Region" eller "Enhet" per kundrad, null för vanliga kunder */
  unitKind?: (unitId: string) => string | null
}

interface Node {
  key: string
  sel: Selection
  depth: number
  icon: IconName
  name: string
  meta: string
  todo: boolean
  /** Gren som kan fällas ihop */
  branch?: boolean
  open?: boolean
}

function unitMeta(u: TreeUnit): string {
  const st = u.stations == null ? '' : antal(u.stations, 'station', 'stationer')
  const todo = u.todos.length > 0 ? UNIT_TODO_TEXT[u.todos[0]].toLowerCase() : ''
  return [st, todo].filter(Boolean).join(' · ')
}

const NO_FLAG = () => false
const NO_KIND = () => null

export default function ContractTree({ model, customerName, looseUnits, selection, onSelect, noteFlag = NO_FLAG, unitKind = NO_KIND }: Props) {
  const totalUnits = useMemo(() => new Set(model.contracts.flatMap((c) => c.units.map((u) => u.unitId))).size + looseUnits.length, [model, looseUnits])
  const searchable = totalUnits > 15
  const [query, setQuery] = useState('')
  // Fällda grenar. Små kunder visar allt, stora börjar ihopfällda.
  const [toggled, setToggled] = useState<Set<string>>(new Set())
  const defaultOpen = totalUnits <= 15
  const isOpen = (key: string) => (toggled.has(key) ? !defaultOpen : defaultOpen)
  const toggle = (key: string) =>
    setToggled((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const single = model.contracts.length <= 1
  const q = query.trim().toLowerCase()
  const match = (u: { name: string }) => !q || u.name.toLowerCase().includes(q)

  const { nodes, allNodes } = useMemo(() => {
    const build = (forceOpen: boolean): Node[] => {
    const out: Node[] = []
    const unitNode = (u: TreeUnit, depth: number): Node => {
      const sel: Selection = { kind: 'enhet', contractId: u.contractId, unitId: u.unitId }
      return {
        key: `enhet:${u.unitId}:${u.contractId}`,
        sel,
        depth,
        icon: 'avtalskarta.enhet',
        name: u.name,
        meta: [unitKind(u.unitId), unitMeta(u)].filter(Boolean).join(' · '),
        todo: u.todos.length > 0 || noteFlag(sel),
      }
    }
    const addContractChildren = (tc: TreeContract, depth: number) => {
      for (const p of tc.parts) {
        const key = `del:${p.part.id}`
        const visible = p.units.filter(match)
        if (q && visible.length === 0) continue
        const open = forceOpen || !!q || isOpen(key)
        const partSel: Selection = { kind: 'del', contractId: tc.contract.id, partId: p.part.id }
        out.push({
          key,
          sel: partSel,
          depth,
          icon: open ? 'avtalskarta.oppen' : 'avtalskarta.stangd',
          name: partLabel(p.part),
          meta: `${antal(p.units.length, 'enhet', 'enheter')} · ${kr(p.premium)}`,
          todo: p.todo || noteFlag(partSel),
          branch: true,
          open,
        })
        if (open) for (const u of visible) out.push(unitNode(u, depth + 1))
      }
      for (const u of tc.direct.filter(match)) out.push(unitNode(u, depth))
      if (tc.parts.length > 0 && (tc.avrop.length > 0 || !q)) {
        const key = `avrop:${tc.contract.id}`
        const visible = tc.avrop.filter(match)
        if (!(q && visible.length === 0)) {
          const open = forceOpen || !!q || isOpen(key)
          out.push({
            key,
            sel: { kind: 'avrop', contractId: tc.contract.id },
            depth,
            icon: tc.avrop.length > 0 && open ? 'avtalskarta.oppen' : 'avtalskarta.avrop',
            name: 'Avrop',
            meta: antal(tc.avrop.length, 'enhet', 'enheter'),
            todo: tc.avrop.some((u) => u.todos.length > 0) || noteFlag({ kind: 'avrop', contractId: tc.contract.id }),
            branch: tc.avrop.length > 0,
            open,
          })
          if (open) for (const u of visible) out.push(unitNode(u, depth + 1))
        }
      }
    }

    const contractMeta = (tc: TreeContract) =>
      tc.parts.length > 0
        ? `${antal(tc.parts.length, 'del', 'delar')} · ${antal(tc.units.length, 'enhet', 'enheter')}`
        : tc.units.length > 0
          ? antal(tc.units.length, 'enhet', 'enheter')
          : 'avtal'

    if (single) {
      const tc = model.contracts[0]
      out.push({
        key: 'kund',
        sel: { kind: 'kund' },
        depth: 0,
        icon: 'allman.foretag',
        name: tc ? `${customerName} · ${contractDisplayName(tc.contract)}` : customerName,
        meta: tc ? contractMeta(tc) : 'inget avtal',
        todo: model.todo || noteFlag({ kind: 'kund' }),
      })
      if (tc) addContractChildren(tc, 1)
    } else {
      out.push({
        key: 'kund',
        sel: { kind: 'kund' },
        depth: 0,
        icon: 'allman.foretag',
        name: customerName,
        meta: antal(model.contracts.length, 'avtal', 'avtal'),
        todo: model.todo || noteFlag({ kind: 'kund' }),
      })
      for (const tc of model.contracts) {
        out.push({
          key: `avtal:${tc.contract.id}`,
          sel: { kind: 'avtal', contractId: tc.contract.id },
          depth: 1,
          icon: 'kund.avtal',
          name: contractDisplayName(tc.contract),
          meta: contractMeta(tc),
          todo: tc.todo || noteFlag({ kind: 'avtal', contractId: tc.contract.id }),
        })
        addContractChildren(tc, 2)
      }
    }
    const loose = looseUnits.filter(match)
    for (const u of loose) {
      out.push({
        key: `enhet:${u.unitId}:`,
        sel: { kind: 'enhet', contractId: null, unitId: u.unitId },
        depth: 1,
        icon: 'avtalskarta.enhet',
        name: u.name,
        meta: [unitKind(u.unitId), 'utan avtal'].filter(Boolean).join(' · '),
        todo: noteFlag({ kind: 'enhet', contractId: null, unitId: u.unitId }),
      })
    }
    return out
    }
    return { nodes: build(false), allNodes: build(true) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, customerName, looseUnits, q, toggled, single, noteFlag, unitKind])

  const onRow = (n: Node) => {
    if (n.branch && sameSelection(n.sel, selection)) toggle(n.key)
    else onSelect(n.sel)
  }

  return (
    <>
      {/* Mobil: väljare överst */}
      <div className="lg:hidden">
        <label className="block text-xs text-slate-400 mb-1" htmlFor="kundkort-urval">
          Välj vad du tittar på
        </label>
        <select
          id="kundkort-urval"
          className={`${FALT} h-[52px]`}
          value={allNodes.find((n) => sameSelection(n.sel, selection))?.key ?? 'kund'}
          onChange={(e) => {
            const n = allNodes.find((x) => x.key === e.target.value)
            if (n) onSelect(n.sel)
          }}
        >
          {allNodes.map((n) => (
            <option key={n.key} value={n.key}>
              {'   '.repeat(n.depth)}
              {n.name}
              {n.todo ? ' (att göra)' : ''}
            </option>
          ))}
        </select>
      </div>

      {/* Skrivbord: trädet */}
      <nav aria-label="Avtalet" className="hidden lg:flex flex-col gap-0.5 rounded-2xl bg-slate-900 border border-slate-700/60 p-2.5">
        <span className="text-xs text-slate-400 px-2.5 pt-2 pb-1">Välj vad du tittar på</span>
        {searchable && (
          <div className="px-1 pb-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Sök enhet"
              aria-label="Sök enhet"
              className={FALT}
            />
          </div>
        )}
        {nodes.map((n) => {
          const current = sameSelection(n.sel, selection)
          return (
            <button
              key={n.key}
              type="button"
              onClick={() => onRow(n)}
              aria-current={current ? 'true' : undefined}
              aria-expanded={n.branch ? n.open : undefined}
              style={{ paddingLeft: 10 + n.depth * 16 }}
              className={`flex items-center gap-2 min-h-[44px] pr-2.5 py-1.5 rounded-xl text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                current ? 'bg-slate-800 text-slate-50' : 'text-slate-300 hover:bg-slate-800/50'
              }`}
            >
              <span className={current ? 'text-[#20c58f]' : 'text-slate-500'}>
                <Icon name={n.icon} size={16} />
              </span>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className={`text-sm truncate ${current ? 'font-semibold' : ''}`}>{n.name}</span>
                {n.meta && <span className="text-xs text-slate-500 truncate">{n.meta}</span>}
              </span>
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full flex-shrink-0 ${n.todo ? 'bg-amber-500' : 'bg-transparent'}`}
              />
              {n.todo && <span className="sr-only">Något att göra</span>}
            </button>
          )
        })}
        {q && nodes.length <= 1 && <p className="text-sm text-slate-500 px-2.5 py-2">Ingen enhet matchar.</p>}
      </nav>
    </>
  )
}
