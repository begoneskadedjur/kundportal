// EventBlock.tsx — Enskilt event-block med layered information + lane-stacking
import { useState, useRef, memo } from 'react'
import { createPortal } from 'react-dom'
import { BeGoneCaseRow } from '../../../types/database'
import { eventX, eventWidth, clampToGrid, formatTime, shortAddress } from './scheduleUtils'
import { getStatusStyle, ROW_HEIGHT } from './scheduleConstants'
import { Icon } from '../../icons/Icon'
import { EventHoverCard } from './EventHoverCard'
import type { ViewMode } from './ScheduleHeader'

interface EventBlockProps {
  caseData: BeGoneCaseRow
  onClick: (caseData: BeGoneCaseRow) => void
  viewMode: ViewMode
  weekStart: Date
  lane?: number
  totalLanes?: number
  onDragStart?: (e: React.DragEvent, caseData: BeGoneCaseRow) => void
  /** Teknikerraden kortet ritas på - används för att märka medtekniker-kort */
  rowTechnicianId?: string
}

export const EventBlock = memo(function EventBlock({ caseData, onClick, viewMode, weekStart, lane = 0, totalLanes = 1, onDragStart, rowTechnicianId }: EventBlockProps) {
  const [hovered, setHovered] = useState(false)
  const [dragging, setDragging] = useState(false)
  const blockRef = useRef<HTMLDivElement>(null)

  const startRaw = caseData.start_date || caseData.due_date
  const endRaw = caseData.due_date || caseData.start_date
  if (!startRaw || !endRaw) return null
  const start = new Date(startRaw)
  const end = new Date(endRaw)

  const rawX = eventX(start, viewMode, weekStart)
  const rawW = eventWidth(start, end, viewMode)
  const { x, width } = clampToGrid(rawX, rawW, viewMode)
  if (width <= 0) return null

  // Lane-beräkning
  const totalHeight = ROW_HEIGHT - 10 // 78px tillgängligt
  const eventHeight = totalHeight / totalLanes
  const topOffset = 4 + (lane * eventHeight) // 4px baseline
  const isCompact = eventHeight < 40

  const style = getStatusStyle(caseData.status, caseData.case_type)
  const startStr = formatTime(start)
  const endStr = formatTime(end)
  const isContract = caseData.case_type === 'contract'
  const isEstablishment = caseData.case_type === 'establishment'
  const isDecommissionCase = (caseData as { case_type?: string }).case_type === 'decommission'
  const displayName = caseData.company_name || caseData.bestallare || caseData.kontaktperson || caseData.title || ''
  const caseNum = caseData.case_number
  // Rollen på just den här teknikerraden: samma ärende kan ligga på flera
  // rader. Medteknikerns kort märks och dämpas lätt, och ansvarigs kort
  // får en Ansvarig-badge - men bara när ärendet faktiskt har medtekniker
  // (vanliga enteknikersärenden ska se ut som förut).
  const hasCoTechs = !!((caseData as any).secondary_assignee_id || (caseData as any).tertiary_assignee_id)
  const isCoTechRow = !!rowTechnicianId
    && rowTechnicianId !== caseData.primary_assignee_id
    && (rowTechnicianId === (caseData as any).secondary_assignee_id
      || rowTechnicianId === (caseData as any).tertiary_assignee_id)
  const isPrimaryRowWithTeam = hasCoTechs && !!rowTechnicianId
    && rowTechnicianId === caseData.primary_assignee_id
  const addr = shortAddress(caseData.adress)
  const isWeek = viewMode === 'week'
  const showSecondLine = !isWeek && !isCompact && width > 150

  const handleDragStart = (e: React.DragEvent) => {
    setDragging(true)
    setHovered(false)
    const duration = new Date(caseData.due_date || caseData.start_date!).getTime() -
                     new Date(caseData.start_date || caseData.due_date!).getTime()
    e.dataTransfer.setData('caseId', caseData.id)
    e.dataTransfer.setData('duration', String(Math.abs(duration)))
    e.dataTransfer.setData('case_type', caseData.case_type || 'private')
    e.dataTransfer.effectAllowed = 'move'
    onDragStart?.(e, caseData)
  }

  return (
    <div
      ref={blockRef}
      draggable
      className={`
        absolute cursor-grab rounded-md border-l-4 transition-all duration-150
        hover:brightness-110 hover:shadow-lg hover:z-30
        ${dragging ? 'opacity-40 ring-2 ring-white/30 cursor-grabbing' : ''}
        ${style.bg} ${style.border}
        ${isContract ? 'ring-1 ring-purple-400/20' : ''}
        ${isCoTechRow && !dragging ? 'opacity-80 saturate-[.85]' : ''}
      `}
      style={{
        left: x,
        width,
        top: topOffset,
        height: eventHeight - 2,
      }}
      onClick={() => onClick(caseData)}
      onMouseEnter={() => !dragging && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDragStart={handleDragStart}
      onDragEnd={() => setDragging(false)}
    >
      <div className="px-1.5 py-0.5 h-full flex flex-col justify-center overflow-hidden">
        {/* Rad 1: kundnamn + tidsspan */}
        <div className="flex items-center justify-between gap-0.5 min-w-0">
          <span className={`${isWeek || isCompact ? 'text-[9px]' : 'text-xs'} font-semibold truncate ${style.text}`}>
            {isContract && <span className="text-purple-400 mr-0.5">★</span>}
            {isEstablishment && <span className="text-lime-400 mr-0.5">⬡</span>}
            {isDecommissionCase && <Icon name="bokning.avetablering" size={16} className="inline w-3 h-3 text-fuchsia-300 mr-0.5 align-[-2px]" title="Avetablering" />}
            {displayName}
          </span>
          {isCoTechRow && (
            <span className={`shrink-0 ${isCompact ? 'text-[7px]' : 'text-[8px]'} px-1 py-px rounded border leading-none bg-slate-700/80 border-slate-500/40 text-slate-300`}>
              Medtekniker
            </span>
          )}
          {isPrimaryRowWithTeam && (
            <span className={`shrink-0 ${isCompact ? 'text-[7px]' : 'text-[8px]'} px-1 py-px rounded border leading-none bg-[#20c58f]/20 border-[#20c58f]/40 text-[#20c58f]`}>
              Ansvarig
            </span>
          )}
          {!isWeek && (
            <span className={`${isCompact ? 'text-[8px]' : 'text-[10px]'} font-mono shrink-0 ${style.text} opacity-80`}>
              {startStr}–{endStr}
            </span>
          )}
        </div>

        {/* Rad 2 (om bredd och höjd tillåter): ärendenummer · tjänst/skadedjur · adress */}
        {showSecondLine && (caseNum || caseData.service?.name || caseData.skadedjur || addr) && (
          <p className={`text-[10px] truncate mt-0.5 ${style.text} opacity-60`}>
            {[
              caseNum,
              caseData.visit_number && caseData.visit_number > 1 ? `Besök ${caseData.visit_number}` : null,
              caseData.service?.name || caseData.skadedjur,
              addr
            ].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>

      {/* Hover card via portal — undviker stacking-context-problem med sticky header */}
      {hovered && blockRef.current && createPortal(
        <div
          className="fixed z-[9999] pointer-events-none"
          style={(() => {
            const rect = blockRef.current!.getBoundingClientRect()
            const showBelow = rect.top < 200
            return showBelow
              ? { left: rect.left, top: rect.bottom + 8 }
              : { left: rect.left, top: rect.top - 8, transform: 'translateY(-100%)' }
          })()}
        >
          <EventHoverCard caseData={caseData} />
        </div>,
        document.body
      )}
    </div>
  )
})
