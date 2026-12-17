// src/components/admin/customers/record/AddonDropPrompt.tsx
// "Besluta tillägg" som popover vid klicket i gamla avtalskartan. Öppnas av
// drag till § 5/§ 6 och av panelens brickflöde. Formulär, uträkning och
// körning finns i AddonDecisionCore; här finns bara ramen och placeringen.
// Nya kundkortet använder samma kärna i AddonDecisionModal.

import { useLayoutEffect, useRef, useState } from 'react'
import AddonDecisionCore, {
  type AddonConfirmBrick,
  type AddonConfirmLabour,
  type AddonDecisionSummary,
  type AddonDropPromptState,
} from './AddonDecisionCore'

export type {
  AddonPromptBrick,
  AddonDecisionMode,
  AddonDropPromptState,
  AddonDecisionSummary,
} from './AddonDecisionCore'

interface Props {
  prompt: AddonDropPromptState
  onClose: () => void
  /** Ett beslut per bricka, i ordning. Kastar den stannar körningen. */
  onConfirmBrick: AddonConfirmBrick
  /** Arbetstiden per enhet, efter stationsbesluten. Kastar den stannar körningen. */
  onConfirmLabour: AddonConfirmLabour
  /** Allt beslutat: en enda toast */
  onAllDone: (summary: AddonDecisionSummary) => void
}

export default function AddonDropPrompt({ prompt, onClose, onConfirmBrick, onConfirmLabour, onAllDone }: Props) {
  // Rutan öppnas vid klicket men får aldrig hamna utanför skärmen. Mät
  // rutan och kläm in den med 12 px marginal.
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: Math.max(12, Math.min(prompt.x, window.innerWidth - 460)),
    top: Math.max(12, Math.min(prompt.y, window.innerHeight - 560)),
  })
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const place = () => {
      const w = el.offsetWidth
      const h = el.offsetHeight
      setPos({
        left: Math.max(12, Math.min(prompt.x, window.innerWidth - w - 12)),
        top: Math.max(12, Math.min(prompt.y, window.innerHeight - h - 12)),
      })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    window.addEventListener('resize', place)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [prompt.x, prompt.y])

  return (
    <AddonDecisionCore
      prompt={prompt}
      onClose={onClose}
      onConfirmBrick={onConfirmBrick}
      onConfirmLabour={onConfirmLabour}
      onAllDone={onAllDone}
    >
      {({ title, subtitle, body, footer }) => (
        <div
          ref={boxRef}
          role="dialog"
          aria-label={title}
          className="fixed z-[130] w-[460px] max-w-[94vw] max-h-[calc(100vh-24px)] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl shadow-black/60"
          style={{ left: pos.left, top: pos.top }}
        >
          <div className="px-4 pt-3.5 pb-2.5 border-b border-slate-700/50">
            <h4 className="text-sm font-semibold text-slate-100">{title}</h4>
            <p className="text-xs text-slate-400 mt-0.5 truncate" title={subtitle}>
              {subtitle}
            </p>
          </div>
          <div className="p-4">{body}</div>
          <div className="px-4 py-2.5 border-t border-slate-700/50 flex items-center justify-end gap-2">{footer}</div>
        </div>
      )}
    </AddonDecisionCore>
  )
}
