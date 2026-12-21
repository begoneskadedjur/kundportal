// src/components/admin/customers/record/kundkort2/ContractTree.tsx
// Trädet till vänster på kundkortet (Avtalskarta 2, etapp 3a): kunden (ihop
// med avtalet när kunden bara har ett), avtal, delar, enheter och avrop.
// Orange punkt där något ska göras. Sökfält när det finns fler än 15
// enheter. På mobil blir trädet en väljare överst.
// Avtalets enhetslista grupperas (unitGroups.ts): regionskunder får en rad
// per region med pil som fäller ut enheterna, övriga kunder med fler än fem
// enheter visar de tre med flest stationer och "Visa alla N enheter". Hela
// listan under avtalsraden fälls ihop med pilen på avtalsraden. Utfällt och
// hopfällt sparas per kund i webbläsaren.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../../../icons/Icon'
import { contractDisplayName } from '../../../../../hooks/useCustomerRecord'
import { antal, kr, partLabel } from './agreement'
import { FALT } from './styles'
import {
  UNIT_TODO_TEXT,
  sameSelection,
  serializeSelection,
  type Selection,
  type TreeContract,
  type TreeModel,
  type TreeUnit,
} from './selection'
import { groupKeysToReveal, layoutUnits, type RegionLookup } from './unitGroups'
import { raknaEnheterAvId } from '../../../../../shared/kundkortTal'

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
  /** Regionskundens regioner (enheterna grupperas per region), null för vanliga kunder */
  regions?: RegionLookup | null
  /** Kundens id: utfällt och hopfällt sparas per kund */
  customerId?: string
  /**
   * valjare = väljaren i raden Du tittar på (kundkort 3): bara listan, alltid
   * med sökfält i fokus, på alla skärmar. trad (standard) = gamla trädet.
   */
  variant?: 'trad' | 'valjare'
}

interface Node {
  key: string
  /** null för rader utan urval (rubriker och Visa alla) */
  sel: Selection | null
  depth: number
  icon: IconName
  name: string
  meta: string
  todo: boolean
  /** Gren som kan fällas ihop */
  branch?: boolean
  open?: boolean
  /** Egen pil som fäller ut/ihop (regionen, avtalets enhetslista) */
  toggleKey?: string
  toggleOpen?: boolean
  /** Rad utan urval: rubrik (Utan region, region som inte själv ingår) eller Visa alla */
  kind?: 'rubrik' | 'mer'
}

function unitMeta(u: TreeUnit): string {
  const st = u.stations == null ? '' : antal(u.stations, 'station', 'stationer')
  const todo = u.todos.length > 0 ? UNIT_TODO_TEXT[u.todos[0]].toLowerCase() : ''
  return [st, todo].filter(Boolean).join(' · ')
}

const NO_FLAG = () => false
const NO_KIND = () => null

const STORAGE_PREFIX = 'kundkort-trad:'

function loadToggled(customerId: string | undefined): Set<string> {
  if (!customerId) return new Set()
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + customerId)
    const arr: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function saveToggled(customerId: string | undefined, toggled: Set<string>) {
  if (!customerId) return
  try {
    if (toggled.size === 0) localStorage.removeItem(STORAGE_PREFIX + customerId)
    else localStorage.setItem(STORAGE_PREFIX + customerId, JSON.stringify([...toggled]))
  } catch {
    // Utan lagring fungerar trädet ändå, bara utan minne
  }
}

const listKey = (contractId: string) => `lista:${contractId}`
const groupPrefix = (contractId: string) => `${contractId}:`
const stationText = (n: number | null) => (n == null ? '' : antal(n, 'station', 'stationer'))

export default function ContractTree({
  model,
  customerName,
  looseUnits,
  selection,
  onSelect,
  noteFlag = NO_FLAG,
  unitKind = NO_KIND,
  regions = null,
  customerId,
  variant = 'trad',
}: Props) {
  const valjare = variant === 'valjare'
  const totalUnits = useMemo(() => new Set(model.contracts.flatMap((c) => c.units.map((u) => u.unitId))).size + looseUnits.length, [model, looseUnits])
  const searchable = valjare || totalUnits > 15
  const [query, setQuery] = useState('')
  // Fällda grenar, sparade per kund. En nyckel i mängden betyder "tvärtom mot
  // standard": delar och avrop är öppna hos små kunder och stängda hos stora,
  // avtalets enhetslista är öppen, regioner, Utan region och Visa alla stängda.
  const [treeState, setTreeState] = useState(() => ({ id: customerId, toggled: loadToggled(customerId) }))
  let toggled = treeState.toggled
  if (treeState.id !== customerId) {
    const next = { id: customerId, toggled: loadToggled(customerId) }
    setTreeState(next)
    toggled = next.toggled
  }
  const defaultOpen = totalUnits <= 15
  const defaultFor = (key: string) => (key.startsWith('del:') || key.startsWith('avrop:') ? defaultOpen : key.startsWith('lista:'))
  const isOpen = (key: string) => (toggled.has(key) ? !defaultFor(key) : defaultFor(key))
  const flipKeys = (keys: string[]) => {
    if (keys.length === 0) return
    const next = new Set(toggled)
    for (const key of keys) {
      if (next.has(key)) next.delete(key)
      else next.add(key)
    }
    saveToggled(customerId, next)
    setTreeState({ id: customerId, toggled: next })
  }
  const toggle = (key: string) => flipKeys([key])

  // Den valda raden syns alltid: när en enhet, del eller avrop väljs fälls
  // avtalets lista ut, och för en enhet även dess region (eller Utan region).
  // En gång per urval, så det går att fälla ihop igen efteråt.
  const selKey = serializeSelection(selection)
  const revealed = useRef<string | null>(null)
  useEffect(() => {
    if (revealed.current === selKey) return
    if (selection.kind === 'kund' || selection.kind === 'avtal' || !selection.contractId) {
      revealed.current = selKey
      return
    }
    const tc = model.contracts.find((c) => c.contract.id === selection.contractId)
    if (!tc) return
    const want = tc.units.length > 1 ? [listKey(tc.contract.id)] : []
    if (selection.kind === 'enhet') want.push(...groupKeysToReveal(tc.direct, regions, selection.unitId, groupPrefix(tc.contract.id)))
    revealed.current = selKey
    flipKeys(want.filter((k) => !isOpen(k)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey, model, regions])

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
    // Enheterna direkt under avtalet: per region, eller tre + Visa alla
    const addDirectUnits = (tc: TreeContract, depth: number) => {
      if (q) {
        for (const u of tc.direct.filter(match)) out.push(unitNode(u, depth))
        return
      }
      const prefix = groupPrefix(tc.contract.id)
      const selectedHere =
        selection.kind === 'enhet' && selection.contractId === tc.contract.id ? selection.unitId : null
      const rows = layoutUnits(tc.direct, {
        regions,
        isOpen: (k) => forceOpen || isOpen(k),
        showAll: forceOpen || isOpen(`${prefix}visa-alla`),
        selectedUnitId: selectedHere,
        keyPrefix: prefix,
      })
      for (const r of rows) {
        if (r.type === 'unit') {
          out.push(unitNode(r.unit, depth + (r.indent ? 1 : 0)))
        } else if (r.type === 'region') {
          const g = r.group
          const meta = ['Region', antal(g.units.length, 'enhet', 'enheter'), stationText(g.stations)].filter(Boolean).join(' · ')
          const childTodo = g.units.some((u) => u.todos.length > 0)
          if (g.region) {
            const n = unitNode(g.region, depth)
            out.push({ ...n, meta, todo: n.todo || childTodo, toggleKey: r.key, toggleOpen: r.open })
          } else {
            out.push({
              key: r.key,
              sel: null,
              depth,
              icon: r.open ? 'avtalskarta.oppen' : 'avtalskarta.stangd',
              name: g.name,
              meta,
              todo: childTodo,
              kind: 'rubrik',
              toggleKey: r.key,
              toggleOpen: r.open,
            })
          }
        } else if (r.type === 'utan-region') {
          out.push({
            key: r.key,
            sel: null,
            depth,
            icon: r.open ? 'avtalskarta.oppen' : 'avtalskarta.stangd',
            name: 'Utan region',
            meta: [antal(r.units.length, 'enhet', 'enheter'), stationText(r.stations)].filter(Boolean).join(' · '),
            todo: r.units.some((u) => u.todos.length > 0),
            kind: 'rubrik',
            toggleKey: r.key,
            toggleOpen: r.open,
          })
        } else if (!forceOpen) {
          out.push({
            key: r.key,
            sel: null,
            depth,
            icon: r.showingAll ? 'avtalskarta.oppen' : 'avtalskarta.stangd',
            name: r.showingAll ? 'Visa färre' : `Visa alla ${r.total} enheter`,
            meta: '',
            todo: false,
            kind: 'mer',
            toggleKey: r.key,
            toggleOpen: r.showingAll,
          })
        }
      }
    }
    const addContractChildren = (tc: TreeContract, depth: number) => {
      // Avtalets enhetslista hopfälld: bara avtalsraden syns
      if (!forceOpen && !q && tc.units.length > 1 && !isOpen(listKey(tc.contract.id))) return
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
      addDirectUnits(tc, depth)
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

    // Regioner räknas aldrig som enheter (kundkortTal.raknaEnheter): Lomma
    // har 4 regioner och 5 enheter, inte 9 enheter.
    const unitsText = (tc: TreeContract) => {
      const n = raknaEnheterAvId(tc.units.map((u) => u.unitId), regions?.isRegion)
      const enheter = antal(n.enheter, 'enhet', 'enheter')
      return n.regioner > 0 ? `${antal(n.regioner, 'region', 'regioner')} · ${enheter}` : enheter
    }
    const contractMeta = (tc: TreeContract) =>
      tc.parts.length > 0
        ? `${antal(tc.parts.length, 'del', 'delar')} · ${unitsText(tc)}`
        : tc.units.length > 0
          ? unitsText(tc)
          : 'avtal'

    // Pil på avtalsraden när avtalet har fler än en enhet (sökningen visar allt)
    const listToggle = (tc: TreeContract | undefined): Partial<Node> =>
      tc && tc.units.length > 1 && !q && !forceOpen ? { toggleKey: listKey(tc.contract.id), toggleOpen: isOpen(listKey(tc.contract.id)) } : {}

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
        ...listToggle(tc),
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
          ...listToggle(tc),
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
  }, [model, customerName, looseUnits, q, toggled, single, noteFlag, unitKind, regions, selection])

  const onRow = (n: Node) => {
    if (!n.sel) {
      if (n.toggleKey) toggle(n.toggleKey)
      return
    }
    if (n.branch && sameSelection(n.sel, selection)) toggle(n.key)
    else onSelect(n.sel)
  }
  const selectable = allNodes.filter((n): n is Node & { sel: Selection } => !!n.sel)

  return (
    <>
      {/* Mobil: väljare överst (bara gamla trädet) */}
      {!valjare && (
      <div className="lg:hidden">
        <label className="block text-xs text-slate-400 mb-1" htmlFor="kundkort-urval">
          Välj vad du tittar på
        </label>
        <select
          id="kundkort-urval"
          className={`${FALT} h-[52px]`}
          value={selectable.find((n) => sameSelection(n.sel, selection))?.key ?? 'kund'}
          onChange={(e) => {
            const n = selectable.find((x) => x.key === e.target.value)
            if (n) onSelect(n.sel)
          }}
        >
          {selectable.map((n) => (
            <option key={n.key} value={n.key}>
              {'   '.repeat(n.depth)}
              {n.name}
              {n.todo ? ' (att göra)' : ''}
            </option>
          ))}
        </select>
      </div>
      )}

      {/* Skrivbord: trädet. Väljaren: samma lista på alla skärmar. */}
      <nav
        aria-label={valjare ? 'Välj vad du tittar på' : 'Avtalet'}
        className={valjare ? 'flex flex-col gap-0.5 p-2' : 'hidden lg:flex flex-col gap-0.5 rounded-2xl bg-slate-900 border border-slate-700/60 p-2.5'}
      >
        {!valjare && <span className="text-xs text-slate-400 px-2.5 pt-2 pb-1">Välj vad du tittar på</span>}
        {searchable && (
          <div className="px-1 pb-2">
            <input
              type="search"
              autoFocus={valjare}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={valjare ? 'Sök enhet, del eller region' : 'Sök enhet'}
              aria-label={valjare ? 'Sök enhet, del eller region' : 'Sök enhet'}
              className={FALT}
            />
          </div>
        )}
        {nodes.map((n) => {
          if (!n.sel) {
            // Rubrik (Utan region) eller Visa alla: fäller bara ut och ihop
            return (
              <button
                key={n.key}
                type="button"
                onClick={() => onRow(n)}
                aria-expanded={n.toggleOpen}
                style={{ paddingLeft: 10 + n.depth * 16 }}
                className={`flex items-center gap-2 min-h-[44px] pr-2.5 py-1.5 rounded-xl text-left transition-colors hover:bg-slate-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                  n.kind === 'mer' ? 'text-slate-400 hover:text-slate-200' : 'text-slate-300'
                }`}
              >
                <span className="text-slate-500">
                  <Icon name={n.icon} size={16} />
                </span>
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className="text-sm truncate">{n.name}</span>
                  {n.meta && <span className="text-xs text-slate-500 truncate">{n.meta}</span>}
                </span>
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full flex-shrink-0 ${n.todo ? 'bg-amber-500' : 'bg-transparent'}`}
                />
                {n.todo && <span className="sr-only">Något att göra</span>}
              </button>
            )
          }
          const current = sameSelection(n.sel, selection)
          const row = (
            <button
              key={n.toggleKey ? undefined : n.key}
              type="button"
              onClick={() => onRow(n)}
              aria-current={current ? 'true' : undefined}
              aria-expanded={n.branch ? n.open : undefined}
              style={{ paddingLeft: 10 + n.depth * 16 }}
              className={`flex items-center gap-2 min-h-[44px] pr-2.5 py-1.5 rounded-xl text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f] ${
                n.toggleKey ? 'flex-1 min-w-0' : ''
              } ${current ? 'bg-slate-800 text-slate-50' : 'text-slate-300 hover:bg-slate-800/50'}`}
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
          if (!n.toggleKey) return row
          const toggleKey = n.toggleKey
          return (
            <div key={n.key} className="flex items-stretch gap-0.5">
              {row}
              <button
                type="button"
                onClick={() => toggle(toggleKey)}
                aria-expanded={n.toggleOpen}
                aria-label={`${n.toggleOpen ? 'Fäll ihop' : 'Fäll ut'} ${n.name}`}
                title={n.toggleOpen ? 'Fäll ihop' : 'Fäll ut'}
                className="flex-shrink-0 w-9 min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800/50 hover:text-slate-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#20c58f]"
              >
                <Icon name={n.toggleOpen ? 'avtalskarta.oppen' : 'avtalskarta.stangd'} size={16} />
              </button>
            </div>
          )
        })}
        {q && nodes.length <= 1 && <p className="text-sm text-slate-500 px-2.5 py-2">Ingen enhet matchar.</p>}
      </nav>
    </>
  )
}
