// src/components/admin/customers/AvetableringKonsekvens.tsx
// Konsekvensen av en uppsägning före bekräftelsen (torrkörningen från
// api/avetablering.ts): sista dag, avetableringar med datum och tekniker,
// ärenden som tas bort, tilläggens avetablering och premien för en enhet.
// Delas av uppsägningsrutorna för avtal, organisation och enhet.

import { useState } from 'react'
import { Icon } from '../../icons/Icon'
import { avetableringTid, type TerminationPlan } from '../../../services/avetableringService'

const kr = (n: number) => `${Math.round(n).toLocaleString('sv-SE')} kr`

function Punkt({ ton }: { ton: 'gron' | 'gul' | 'gra' | 'rod' }) {
  const farg = ton === 'gron' ? 'bg-[#20c58f]' : ton === 'gul' ? 'bg-amber-400' : ton === 'rod' ? 'bg-red-400' : 'bg-slate-500'
  return <span aria-hidden="true" className={`inline-block w-1.5 h-1.5 rounded-full ${farg} shrink-0 mt-1.5`} />
}

export default function AvetableringKonsekvens({ plan, loading, error }: { plan: TerminationPlan | null; loading: boolean; error: string | null }) {
  const [visaArenden, setVisaArenden] = useState(false)
  const [visaKontroller, setVisaKontroller] = useState(false)
  if (loading) {
    return (
      <p className="text-xs text-slate-400 flex items-center gap-2">
        <Icon name="allman.laddar" size={16} className="animate-spin" />
        Räknar fram sista dag och avetablering...
      </p>
    )
  }
  if (error) return <p className="text-xs text-red-400">{error}</p>
  if (!plan) return null

  const flera = plan.targets.length > 1
  const avtalets = plan.decommissions.filter((d) => d.includesContractStations)
  const tillagg = plan.decommissions.filter((d) => !d.includesContractStations)

  return (
    <div className="space-y-3 text-xs">
      {plan.blocked && (
        <p className="flex gap-2 text-amber-300"><Punkt ton="gul" />{plan.blocked}</p>
      )}

      <div>
        <h5 className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Sista giltiga dag</h5>
        {plan.targets.map((t) => (
          <div key={t.contractId ?? t.ownerCustomerId} className="text-slate-200">
            {flera && <span className="text-slate-400">{t.label}: </span>}
            <span className="font-semibold">{t.lastDay}</span>
            {t.lastNoticeDay && (
              <span className="block text-slate-500">
                {t.renewalDue
                  ? `Sista uppsägningsdag ${t.lastNoticeDay} har passerat, så avtalet har förlängts ett år.`
                  : `Uppsägningen hinner före sista uppsägningsdag ${t.lastNoticeDay}.`}
              </span>
            )}
          </div>
        ))}
        <p className="text-slate-500 mt-1">Räknas fram ur bindningstid och uppsägningstid och kan inte ändras. Kunden betalar till och med dagen.</p>
      </div>

      <div>
        <h5 className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Avetablering</h5>
        {avtalets.length === 0 && tillagg.length === 0 && (
          <p className="flex gap-2 text-slate-300"><Punkt ton="gra" />Inga utplacerade stationer. Ingen avetablering bokas.</p>
        )}
        {avtalets.map((d) => (
          <p key={`${d.unitCustomerId}-${d.date}`} className="flex gap-2 text-slate-200">
            <Punkt ton={d.conflictFree && d.technicianId ? 'gron' : 'gul'} />
            <span>
              {plan.decommissions.length > 1 && `${d.unitName}: `}
              {avetableringTid(d.startIso)}, {d.technicianName ?? 'ingen tekniker'}. {d.contractStationCount} avtalsstationer
              {d.addonStations.length > 0 ? ` och ${d.addonStations.length} tilläggsstationer` : ''} hämtas efter en sista kontroll.
              {d.price > 0 ? ` Avgift ${kr(d.price)}.` : ' Ingen avgift.'}
              {!d.conflictFree && ' Ingen ledig tid hittades, flytta ärendet i schemat.'}
            </span>
          </p>
        ))}
        {tillagg.map((d) => (
          <p key={`${d.unitCustomerId}-${d.date}-t`} className="flex gap-2 text-slate-300">
            <Punkt ton="gra" />
            <span>
              {plan.decommissions.length > 1 && `${d.unitName}: `}
              Tilläggen, betalda till och med {d.addonsPaidThrough}: {d.addonStations.length} st hämtas {avetableringTid(d.startIso)}, {d.technicianName ?? 'ingen tekniker'}.
            </span>
          </p>
        ))}
      </div>

      <div>
        <h5 className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Schemat</h5>
        <p className="flex gap-2 text-slate-300">
          <Punkt ton={plan.casesRemoved.length > 0 ? 'gul' : 'gra'} />
          <span>
            {plan.casesRemoved.length === 0
              ? 'Inga bokade besök efter sista dagen.'
              : `${plan.casesRemoved.length} bokade besök efter sista dagen tas bort.`}
            {plan.casesRemoved.length > 0 && (
              <button type="button" onClick={() => setVisaArenden((v) => !v)} className="ml-1 underline text-slate-400 hover:text-slate-200">
                {visaArenden ? 'Dölj' : 'Visa'}
              </button>
            )}
          </span>
        </p>
        {visaArenden && (
          <ul className="ml-4 mt-1 space-y-0.5 text-slate-400">
            {plan.casesRemoved.map((c) => (
              <li key={c.id}>{c.day} {c.case_number}</li>
            ))}
          </ul>
        )}
        {plan.casesKeptForAddons.length > 0 && (
          <p className="flex gap-2 text-slate-300"><Punkt ton="gra" />{plan.casesKeptForAddons.length} kontroller ligger kvar för tilläggsstationerna fram till deras avetablering.</p>
        )}
        {(plan.addonControls ?? []).length > 0 && (
          <>
            <p className="flex gap-2 text-slate-300">
              <Punkt ton="gra" />
              <span>
                {plan.addonControls.length === 1 ? '1 kontroll läggs ut' : `${plan.addonControls.length} kontroller läggs ut`} för tilläggsstationerna med schemats frekvens fram till deras avetablering.
                <button type="button" onClick={() => setVisaKontroller((v) => !v)} className="ml-1 underline text-slate-400 hover:text-slate-200">
                  {visaKontroller ? 'Dölj' : 'Visa'}
                </button>
              </span>
            </p>
            {visaKontroller && (
              <ul className="ml-4 mt-1 space-y-0.5 text-slate-400">
                {plan.addonControls.map((c) => (
                  <li key={`${c.scheduleId}-${c.startIso}`}>
                    {avetableringTid(c.startIso)}, {c.addonStations.length} tillägg{plan.decommissions.length > 1 || new Set(plan.addonControls.map((x) => x.unitCustomerId)).size > 1 ? `, ${c.unitName}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {plan.schedulesPaused.length > 0 && (
          <p className="flex gap-2 text-slate-300"><Punkt ton="gra" />{plan.schedulesPaused.length === 1 ? 'Schemat pausas.' : `${plan.schedulesPaused.length} scheman pausas.`} Bokade besök till och med sista dagen ligger kvar.</p>
        )}
      </div>

      {plan.site && plan.site.allowed && (
        <div>
          <h5 className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Premien</h5>
          <p className="flex gap-2 text-slate-300">
            <Punkt ton={plan.site.premiumChangePerYear === 0 ? 'gra' : 'gul'} />
            {plan.site.premiumChangePerYear === 0
              ? 'Premien påverkas inte.'
              : `${kr(plan.site.premiumBefore ?? 0)} blir ${kr(plan.site.premiumAfter ?? 0)} per år från ${plan.site.effectiveFrom}${plan.site.endsPart ? ', delen avslutas' : ''}.`}
          </p>
          <p className="text-slate-500 mt-1">Tilläggsstationerna på enheten löper vidare tills deras betalda period är slut.</p>
        </div>
      )}

      {plan.warnings.length > 0 && (
        <div className="space-y-0.5">
          {plan.warnings.map((w) => (
            <p key={w} className="flex gap-2 text-amber-300"><Punkt ton="gul" />{w}</p>
          ))}
        </div>
      )}
    </div>
  )
}
