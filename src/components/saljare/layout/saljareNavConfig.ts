// src/components/saljare/layout/saljareNavConfig.ts
// Navigeringskonfiguration för säljare-layout
// Kunder & Avtal + Försäljning + AI Assistent

import {
  Home,
  Target,
  Users,
  Activity,
  BarChart3,
  KeyRound,
  TrendingUp,
  Receipt,
  GitBranch,
  Trash2,
  Sparkles,
  FilePen,
  FileSignature,
  Inbox,
  AlertTriangle,
  BadgeCheck,
} from 'lucide-react'
import type { NavItem, NavGroup } from '../../admin/layout/adminNavConfig'

export const topLevelItems: NavItem[] = [
  { label: 'Översikt', icon: Home, path: '/saljare/dashboard' },
  { label: 'Skapa Avtal & Offerter', icon: FilePen, path: '/saljare/oneflow-contract-creator' },
  { label: 'Dokumentsignering', icon: FileSignature, path: '/saljare/dokumentsignering' },
]

export const navGroups: NavGroup[] = [
  {
    label: 'Kunder & Avtal',
    icon: Users,
    pinned: true,
    items: [
      { label: 'Befintliga kunder', icon: Users, path: '/saljare/befintliga-kunder' },
      { label: 'Trafikljusöversikt', icon: Activity, path: '/saljare/trafikljusoversikt' },
      { label: 'Kundprognos', icon: BarChart3, path: '/saljare/kundprognos' },
      { label: 'Användarkonton (Kund)', icon: KeyRound, path: '/saljare/anvandarkonton-kund' },
    ],
  },
  {
    label: 'Försäljning',
    icon: TrendingUp,
    pinned: true,
    items: [
      { label: 'Försäljningspipeline', icon: Receipt, path: '/saljare/forsaljningspipeline' },
      { label: 'Försäljningsmöjligheter', icon: TrendingUp, path: '/saljare/forsaljningsmojligheter' },
      { label: 'Leads (B2B)', icon: Target, path: '/saljare/leads' },
      { label: 'Leads (Webb)', icon: Inbox, path: '/saljare/leads-webb', badgeKey: 'webLeads' },
      { label: 'Försäljning och marknad', icon: BarChart3, path: '/saljare/forsaljning-marknad' },
      { label: 'Kundresa', icon: GitBranch, path: '/saljare/kundresa' },
      { label: 'Avslutade ärenden', icon: Trash2, path: '/saljare/avslutade-arenden' },
      { label: 'Godkännanden', icon: BadgeCheck, path: '/saljare/godkannanden', requires: 'discounts' },
    ],
  },
  {
    label: 'Verktyg',
    icon: Sparkles,
    items: [
      { label: 'AI Assistent', icon: Sparkles, path: '/saljare/ai-assistent' },
      { label: 'Tillbud & Avvikelser', icon: AlertTriangle, path: '/saljare/tillbud-avvikelser', badgeKey: 'incidents' },
    ],
  },
]

export const mobileBottomItems: NavItem[] = [
  { label: 'Översikt', icon: Home, path: '/saljare/dashboard' },
  { label: 'Leads (B2B)', icon: Target, path: '/saljare/leads' },
  { label: 'Kunder', icon: Users, path: '/saljare/befintliga-kunder' },
  { label: 'Försäljning', icon: TrendingUp, path: '/saljare/forsaljningspipeline' },
]

// Breadcrumb-mappning: path -> svenskt namn
export const breadcrumbMap: Record<string, string> = {
  '/saljare/dashboard': 'Översikt',
  '/saljare/oneflow-contract-creator': 'Skapa Avtal & Offerter',

  // Kunder & Avtal
  '/saljare/befintliga-kunder': 'Befintliga kunder',
  '/saljare/trafikljusoversikt': 'Trafikljusöversikt',
  '/saljare/kundprognos': 'Kundprognos',
  '/saljare/anvandarkonton-kund': 'Användarkonton (Kund)',

  // Försäljning
  '/saljare/forsaljningspipeline': 'Försäljningspipeline',
  '/saljare/forsaljningsmojligheter': 'Försäljningsmöjligheter',
  '/saljare/leads': 'Leads (B2B)',
  '/saljare/leads-webb': 'Leads (Webb)',
  '/saljare/forsaljning-marknad': 'Försäljning och marknad',
  '/saljare/dokumentsignering': 'Dokumentsignering',
  '/saljare/kundresa': 'Kundresa',
  '/saljare/avslutade-arenden': 'Avslutade ärenden',

  // Verktyg
  '/saljare/ai-assistent': 'AI Assistent',
  '/saljare/godkannanden': 'Godkännanden',
  '/saljare/tillbud-avvikelser': 'Tillbud & Avvikelser',
  '/saljare/intranat': 'Intranät',
  '/saljare/larosate': 'Lärosäte',
  '/saljare/mitt-konto': 'Mitt konto',
}
