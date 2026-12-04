// src/components/admin/customers/record/kundkort2/PremieKonsekvens.tsx
// Konsekvensen av en ändring av avtalsdelar (Avtalskarta 2): premie före och
// efter, delar som ändras och nästa årsfakturas rader. Samma vy i Ny del och
// i Inställningar (delens pris, enhetens del) innan något sparas.

import type { ReactNode } from 'react'
import type { PartChangePlan } from '../../../../../utils/contractPartPremium'
import { kr } from './agreement'
import { KNAPP_PRIMAR, KNAPP_TYST } from './styles'
import { StatusPunkt } from './ui'

export function Hinder({ items }: { items: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      {items.map((t) => (
        <StatusPunkt key={t} ton="rod">
          {t}
        </StatusPunkt>
      ))}
    </div>
  )
}

export function Knappar({ bak, onBak, fram, onFram, framAv }: { bak: string; onBak: () => void; fram: string; onFram: () => void; framAv: boolean }) {
  return (
    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
      <button type="button" onClick={onBak} className={`${KNAPP_TYST} sm:min-w-[9rem]`}>
        {bak}
      </button>
      <button type="button" onClick={onFram} disabled={framAv} className={`${KNAPP_PRIMAR} sm:min-w-[9rem] disabled:opacity-50 disabled:cursor-not-allowed`}>
        {fram}
      </button>
    </div>
  )
}

export function Konsekvens({
  plan,
  effectiveFrom,
  head,
  excludeId,
  changedText = 'ändras',
}: {
  plan: PartChangePlan
  effectiveFrom: string | null
  /** Första raden, till exempel den nya delens premie */
  head?: ReactNode
  /** Del som inte listas bland de ändrade (den nya delen) */
  excludeId?: string
  changedText?: string
}) {
  const changed = plan.partPremiums.filter((x) => x.id !== excludeId && Math.abs(x.after - x.before) > 0.004)
  return (
    <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 flex flex-col gap-3 text-sm" aria-live="polite">
      {head}
      {changed.map((x) => (
        <div key={x.id} className="flex items-baseline justify-between gap-3">
          <span className="text-amber-400">
            {x.label} {changedText}
          </span>
          <span className="tabular-nums text-slate-300">
            {kr(x.before)} till {kr(x.after)}
          </span>
        </div>
      ))}
      <div className={`flex items-baseline justify-between gap-3 ${head || changed.length > 0 ? 'border-t border-slate-800 pt-3' : ''}`}>
        <span className="text-slate-200">Premie per år</span>
        <span className="font-semibold text-slate-50 tabular-nums">
          {plan.delta === 0 ? `${kr(plan.premiumAfter)}, oförändrad` : `${kr(plan.premiumBefore)} till ${kr(plan.premiumAfter)}`}
        </span>
      </div>
      {plan.delta !== 0 && (
        <p className="text-slate-400">
          Gäller från {effectiveFrom ?? 'nästa period'}. Ett nytt steg läggs i premietrappan; tidigare perioder och fakturor ändras inte.
        </p>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-slate-300">Nästa årsfaktura{effectiveFrom ? ` (period från ${effectiveFrom})` : ''} får raderna</p>
        {plan.rows.length === 0 ? (
          <p className="text-slate-500">Inga premierader.</p>
        ) : (
          plan.rows.map((r) => (
            <div key={r.id} className="flex items-baseline justify-between gap-3">
              <span className="text-slate-200 truncate">{r.label}</span>
              <span className="tabular-nums text-slate-300">{kr(r.amount)}</span>
            </div>
          ))
        )}
      </div>
      <p className="text-xs text-slate-500">Inga befintliga datum ändras. Utkast som inte gått till Fortnox räknas om.</p>
    </div>
  )
}

/**
 * Bekräftelsen i Inställningar: konsekvensen, hindren och knapparna. Misslyckas
 * steg två visas felet och knappen blir Försök igen.
 */
export function PremieAndring({
  rubrik,
  plan,
  effectiveFrom,
  hinder,
  busy,
  stegTvaFel,
  onAvbryt,
  onSpara,
  onForsokIgen,
}: {
  rubrik: string
  plan: PartChangePlan | null
  effectiveFrom: string | null
  hinder: string[]
  busy: boolean
  stegTvaFel: string | null
  onAvbryt: () => void
  onSpara: () => void
  onForsokIgen: () => void
}) {
  return (
    <div className="flex flex-col gap-3 pt-2" role="group" aria-label={rubrik}>
      <p className="text-sm font-semibold text-slate-100">{rubrik}</p>
      {plan && <Konsekvens plan={plan} effectiveFrom={effectiveFrom} />}
      {hinder.length > 0 && !stegTvaFel && <Hinder items={hinder} />}
      {stegTvaFel && <Hinder items={[stegTvaFel]} />}
      <Knappar
        bak="Avbryt"
        onBak={onAvbryt}
        fram={busy ? 'Sparar' : stegTvaFel ? 'Försök igen' : 'Spara ändringen'}
        onFram={stegTvaFel ? onForsokIgen : onSpara}
        framAv={busy || (!stegTvaFel && (hinder.length > 0 || !plan))}
      />
    </div>
  )
}
