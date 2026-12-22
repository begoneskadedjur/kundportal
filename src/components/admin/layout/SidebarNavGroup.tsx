// src/components/admin/layout/SidebarNavGroup.tsx
import { useState } from 'react'
import { NavItemLink } from './NavItemLink'
import { ChevronDown } from 'lucide-react'
import type { NavGroup, NavItem } from './adminNavConfig'
import { useIncidentBadge } from '../../../hooks/useIncidentBadge'
import { useIntranetBadge } from '../../../hooks/useIntranetBadge'
import { useTicketsBadge } from '../../../hooks/useTicketsBadge'
import { useContractWorkItemsBadge } from '../../../hooks/useContractWorkItems'
import { useProcurementBadge } from '../../../hooks/useProcurementBadge'
import { useWebLeadsBadge } from '../../../hooks/useWebLeadsBadge'
import { useNyaAvtalBadge } from '../../../hooks/useNyaAvtal'
import { useProcurementAccess } from '../../../hooks/useProcurementAccess'
import { useAuth } from '../../../contexts/AuthContext'

interface SidebarNavGroupProps {
  group: NavGroup
  collapsed: boolean
  currentPath: string
}

function ItemBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-900 text-[10px] font-bold flex items-center justify-center flex-shrink-0">
      {count > 99 ? '99+' : count}
    </span>
  )
}

export function SidebarNavGroup({ group: groupIn, collapsed, currentPath }: SidebarNavGroupProps) {
  const { allowed: procurementAllowed } = useProcurementAccess()
  const { profile } = useAuth()
  // Poster med åtkomstkrav döljs för den som saknar åtkomsten
  const group = { ...groupIn, items: groupIn.items.filter((i) =>
    (i.requires !== 'procurement' || procurementAllowed) && (i.requires !== 'discounts' || !!profile?.can_approve_discounts)) }
  const isAnyActive = group.items.some(item => currentPath.startsWith(item.path))
  const [expanded, setExpanded] = useState(group.pinned || isAnyActive)
  const GroupIcon = group.icon
  const incidentCount = useIncidentBadge()
  const intranetCount = useIntranetBadge()
  const ticketsCount = useTicketsBadge()
  // Kunder med något att göra på avtalskartan (tillägg att besluta och övriga uppgifter)
  const addonCount = useContractWorkItemsBadge()
  const procurementCount = useProcurementBadge()
  const webLeadsCount = useWebLeadsBadge()
  const nyaAvtalCount = useNyaAvtalBadge()

  const badgeCountFor = (item: NavItem) =>
    item.badgeKey === 'incidents' ? incidentCount
      : item.badgeKey === 'intranet' ? intranetCount
      : item.badgeKey === 'tickets' ? ticketsCount
      : item.badgeKey === 'addons' ? addonCount
      : item.badgeKey === 'procurement' ? procurementCount
      : item.badgeKey === 'webLeads' ? webLeadsCount
      : item.badgeKey === 'nyaAvtal' ? nyaAvtalCount
      : 0
  const groupBadgeCount = group.items.reduce((sum, item) => sum + badgeCountFor(item), 0)

  if (collapsed) {
    return (
      <div className="relative group/nav">
        <button
          className={`
            w-full flex items-center justify-center px-3 py-2.5 rounded-xl transition-all duration-200 relative
            ${isAnyActive
              ? 'bg-teal-500/10 text-teal-400'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/30'
            }
          `}
          title={group.label}
          aria-label={group.label}
        >
          <GroupIcon className="w-5 h-5 flex-shrink-0" />
          {groupBadgeCount > 0 && (
            <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-amber-500" />
          )}
        </button>
        <div className="absolute left-full top-0 ml-2 hidden group-hover/nav:block z-50">
          <div className="bg-slate-800 border border-slate-700 rounded-xl shadow-xl p-2 min-w-[200px]">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-3 py-1.5 mb-1">
              {group.label}
            </p>
            {group.items.map(item => {
              const Icon = item.icon
              const isActive = currentPath === item.path || currentPath.startsWith(item.path + '/')
              return (
                <NavItemLink
                  key={item.path}
                  item={item}
                  className={`
                    flex items-center gap-2.5 px-3 py-2 rounded-lg transition-all duration-150 text-sm
                    focus-visible:ring-2 focus-visible:ring-teal-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-800 outline-none
                    ${isActive
                      ? 'bg-teal-500/15 text-teal-400'
                      : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
                    }
                  `}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span>{item.label}</span>
                  <ItemBadge count={badgeCountFor(item)} />
                </NavItemLink>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        className={`
          w-full flex items-center justify-between px-3 py-2 rounded-lg transition-all duration-200
          ${group.pinned ? 'bg-teal-500/5 text-teal-400/70 hover:text-teal-400' : isAnyActive ? 'text-teal-400' : 'text-slate-500 hover:text-slate-300'}
        `}
      >
        <div className="flex items-center gap-2.5">
          <GroupIcon className="w-4 h-4 flex-shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wider">{group.label}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {!expanded && groupBadgeCount > 0 && (
            <span className="w-2 h-2 rounded-full bg-amber-500" />
          )}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
        </div>
      </button>

      <div className={`overflow-hidden transition-all duration-200 ${expanded ? 'max-h-[500px] opacity-100' : 'max-h-0 opacity-0'}`}>
        <div className="ml-2 pl-3 border-l border-slate-700/50 space-y-1 mt-1">
          {group.items.map(item => {
            const Icon = item.icon
            const isActive = currentPath === item.path || currentPath.startsWith(item.path + '/')
            return (
              <NavItemLink
                key={item.path}
                item={item}
                className={`
                  flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-all duration-200 text-sm
                  focus-visible:ring-2 focus-visible:ring-teal-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 outline-none
                  ${isActive
                    ? 'border-l-[3px] border-teal-400 text-white font-medium bg-teal-500/5 -ml-[3px]'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/30'
                  }
                `}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span>{item.label}</span>
                <ItemBadge count={badgeCountFor(item)} />
              </NavItemLink>
            )
          })}
        </div>
      </div>
    </div>
  )
}
