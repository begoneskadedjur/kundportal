// src/components/coordinator/layout/coordinatorNavConfig.ts
// Navigeringskonfiguration för koordinator-layout
// Utvalda admin-grupper + koordinator-specifika grupper (Planering, Ärenden)

import {
  Home,
  CalendarDays,
  CalendarRange,
  Wand2,
  Target,
  FileSignature,
  Users,
  Activity,
  BarChart3,
  KeyRound,
  TrendingUp,
  Receipt,
  MessageSquareText,
  Sparkles,
  Image as ImageIcon,
  FileSearch,
  FilePen,
  ClipboardList,
  AlertTriangle,
  Inbox,
  FileText,
  BookCheck,
  BadgeCheck,
  LineChart,
  ClipboardCheck,
  FileCheck,
} from 'lucide-react'
import type { NavItem, NavGroup } from '../../admin/layout/adminNavConfig'

export const topLevelItems: NavItem[] = [
  { label: 'Översikt', icon: Home, path: '/koordinator/dashboard' },
  { label: 'Skapa Avtal & Offerter', icon: FilePen, path: '/koordinator/oneflow-contract-creator' },
]

export const navGroups: NavGroup[] = [
  {
    label: 'Planering',
    icon: CalendarDays,
    pinned: true,
    items: [
      { label: 'Ärenden', icon: ClipboardList, path: '/koordinator/arenden' },
      { label: 'Specialrapporter', icon: FileText, path: '/koordinator/specialrapporter' },
      { label: 'Ordlistan', icon: BookCheck, path: '/koordinator/ordlista' },
      { label: 'Rondering & Schema', icon: CalendarRange, path: '/koordinator/rondering-schema' },
      { label: 'Månadens kontroller', icon: ClipboardCheck, path: '/koordinator/manadens-kontroller' },
      { label: 'Schemaoptimerare', icon: Wand2, path: '/koordinator/booking-assistant' },
      { label: 'Tickets', icon: MessageSquareText, path: '/koordinator/tickets', badgeKey: 'tickets' },
      { label: 'Tillbud & Avvikelser', icon: AlertTriangle, path: '/koordinator/tillbud-avvikelser', badgeKey: 'incidents' },
    ],
  },
  {
    label: 'Kunder & Avtal',
    icon: Users,
    pinned: true,
    items: [
      { label: 'Befintliga kunder', icon: Users, path: '/koordinator/befintliga-kunder', badgeKey: 'addons' },
      { label: 'Nya avtal', icon: FileCheck, path: '/koordinator/nya-avtal', badgeKey: 'nyaAvtal' },
      { label: 'Trafikljusöversikt', icon: Activity, path: '/koordinator/trafikljusoversikt' },
      { label: 'Kundprognos', icon: BarChart3, path: '/koordinator/kundprognos' },
      { label: 'Användarkonton (Kund)', icon: KeyRound, path: '/koordinator/customer-access' },
    ],
  },
  {
    label: 'Försäljning',
    icon: TrendingUp,
    items: [
      { label: 'Försäljningspipeline', icon: Receipt, path: '/koordinator/forsaljningspipeline' },
      { label: 'Försäljningsmöjligheter', icon: TrendingUp, path: '/koordinator/forsaljningsmojligheter' },
      { label: 'Leads (B2B)', icon: Target, path: '/koordinator/leads' },
      { label: 'Leads (Webb)', icon: Inbox, path: '/koordinator/leads-webb', badgeKey: 'webLeads' },
      { label: 'Försäljning och marknad', icon: BarChart3, path: '/koordinator/forsaljning-marknad' },
      { label: 'Dokumentsignering', icon: FileSignature, path: '/koordinator/dokumentsignering' },
    ],
  },
  {
    label: 'Fakturering',
    icon: Receipt,
    items: [
      { label: 'Fakturering', icon: Receipt, path: '/koordinator/fakturering' },
      { label: 'Avstämning', icon: ClipboardCheck, path: '/koordinator/avstamning' },
      { label: 'Följ index', icon: LineChart, path: '/koordinator/folj-index' },
      { label: 'Godkännanden', icon: BadgeCheck, path: '/koordinator/godkannanden', requires: 'discounts' },
    ],
  },
  {
    label: 'Verktyg',
    icon: Sparkles,
    items: [
      { label: 'AI Assistent', icon: Sparkles, path: '/koordinator/team-chat' },
      { label: 'Gemensam bildbank', icon: ImageIcon, path: '/koordinator/bildbank' },
    ],
  },
  {
    label: 'Ärenden',
    icon: FileSearch,
    items: [
      { label: 'Sök Ärenden', icon: FileSearch, path: '/koordinator/sok-arenden' },
    ],
  },
]

export const mobileBottomItems: NavItem[] = [
  { label: 'Översikt', icon: Home, path: '/koordinator/dashboard' },
  { label: 'Kunder', icon: Users, path: '/koordinator/befintliga-kunder' },
  { label: 'Leads (B2B)', icon: Target, path: '/koordinator/leads' },
  { label: 'Ärenden', icon: FileSearch, path: '/koordinator/sok-arenden' },
]

// Breadcrumb-mappning: path -> svenskt namn
export const breadcrumbMap: Record<string, string> = {
  // Översikt
  '/koordinator/dashboard': 'Översikt',

  // Kunder & Avtal
  '/koordinator/befintliga-kunder': 'Befintliga kunder',
  '/koordinator/trafikljusoversikt': 'Trafikljusöversikt',
  '/koordinator/kundprognos': 'Kundprognos',
  '/koordinator/customer-access': 'Användarkonton (Kund)',

  // Försäljning
  '/koordinator/forsaljningspipeline': 'Försäljningspipeline',
  '/koordinator/forsaljningsmojligheter': 'Försäljningsmöjligheter',
  '/koordinator/leads': 'Leads (B2B)',
  '/koordinator/leads-webb': 'Leads (Webb)',
  '/koordinator/forsaljning-marknad': 'Försäljning och marknad',
  // Fakturering
  '/koordinator/fakturering': 'Fakturering',
  '/koordinator/folj-index': 'Följ index',
  '/koordinator/godkannanden': 'Godkännanden',

  // Organisation
  '/koordinator/tickets': 'Tickets',
  '/koordinator/tillbud-avvikelser': 'Tillbud & Avvikelser',
  '/koordinator/intranat': 'Intranät',
  '/koordinator/mitt-konto': 'Mitt konto',

  // Verktyg
  '/koordinator/team-chat': 'AI Assistent',
  '/koordinator/bildbank': 'Gemensam bildbank',

  // Planering (koordinator-specifik)
  '/koordinator/schema': 'Schema & Planering',
  '/koordinator/rondering-schema': 'Rondering & Schema',
  '/koordinator/manadens-kontroller': 'Månadens kontroller',
  '/koordinator/nya-avtal': 'Nya avtal',
  '/koordinator/avstamning': 'Avstämning',
  '/koordinator/booking-assistant': 'Schemaoptimerare',

  // Ärenden (koordinator-specifik)
  '/koordinator/dokumentsignering': 'Dokumentsignering',
  '/koordinator/sok-arenden': 'Sök Ärenden',
  '/koordinator/arenden': 'Ärenden',
  '/koordinator/specialrapporter': 'Specialrapporter',
  '/koordinator/ordlista': 'Ordlistan',
  '/koordinator/oneflow-contract-creator': 'Avtal & Offerter',
  '/koordinator/analytics': 'Analytics & Insights',

  // Guides
  '/koordinator/guides/case-deletion': 'Ärendehantering',
  '/koordinator/guides/ticket-system': 'Ticket-systemet',

  // Legacy
  '/koordinator/organisation/traffic-light': 'Trafikljusöversikt',

  // Lärosäte
  '/koordinator/larosate': 'Lärosäte',
}
