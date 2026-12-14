// src/components/coordinator/arenden/BetalstatusText.tsx
// Betalstatus som platt text med statuspunkt (inga piller).

import { BETALSTATUS_INFO, type Betalstatus } from '../../../services/arendeFakturaService'

export default function BetalstatusText({ status }: { status: Betalstatus }) {
  const { text, farg } = BETALSTATUS_INFO[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-300 whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: farg }} />
      {text}
    </span>
  )
}
