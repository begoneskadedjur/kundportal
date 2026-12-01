// src/components/admin/index/IndexModeMark.tsx
// Avtalets prisjusteringsläge som platt text med ikon (aldrig piller):
// Följer AKI, Manuellt, Justeras inte, Ej bestämt. Används i faktureringslistan
// (kolumnen Kontroll) och i räknaren på indexsidan.

import { Icon, type IconName } from '../../icons/Icon'
import { INDEX_MODE_LABEL, type IndexModeKey } from '../../../shared/contractIndexation'

const INDEX_MODE_ICON: Record<IndexModeKey, IconName> = {
  aki: 'kund.prisjustering',
  manual: 'allman.hand',
  none: 'allman.las',
  not_set: 'allman.saknas',
}

/** Ikonens färg per läge. Ej bestämt är gult, det ska beslutas. */
const INDEX_MODE_ICON_CLASS: Record<IndexModeKey, string> = {
  aki: 'text-[#20c58f]',
  manual: 'text-slate-400',
  none: 'text-slate-400',
  not_set: 'text-amber-400',
}

const TEXT_CLASS: Record<IndexModeKey, string> = {
  aki: 'text-slate-300',
  manual: 'text-slate-300',
  none: 'text-slate-300',
  not_set: 'text-amber-400',
}

export function IndexModeMark({ mode, suffix, className = '' }: { mode: IndexModeKey; suffix?: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${TEXT_CLASS[mode]} ${className}`}>
      <Icon name={INDEX_MODE_ICON[mode]} size={16} className={`w-[15px] h-[15px] flex-shrink-0 ${INDEX_MODE_ICON_CLASS[mode]}`} />
      <span className="truncate">
        {INDEX_MODE_LABEL[mode]}
        {suffix ? ` ${suffix}` : ''}
      </span>
    </span>
  )
}
