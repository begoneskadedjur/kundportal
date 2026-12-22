// src/components/admin/layout/adminNavConfig.ts
// Navigeringskonfiguration för admin CRM-layout

import {
  Home,
  Users,
  Target,
  Receipt,
  TrendingUp,
  BarChart3,
  DollarSign,
  Wallet,
  UserCheck,
  Building2,
  Settings,
  Activity,
  KeyRound,
  Sparkles,
  Image as ImageIcon,
  MessageSquareText,
  Beaker,
  Package,
  Wrench,
  AlertCircle,
  ClipboardList,
  FileText,
  AlertTriangle,
  GitBranch,
  Trash2,
  Bug,
  Calendar,
  Map,
  CalendarRange,
  BadgeCheck,
  Gavel,
  Inbox,
  BookCheck,
  LineChart,
  ClipboardCheck,
  FileCheck,
} from 'lucide-react'
import { PROCUREMENT_PORTAL_URL } from '../../../lib/procurementPortal'

export interface NavItem {
  label: string
  icon: React.ElementType
  path: string
  /** Nyckel för dynamisk räknarbadge i sidomenyn (t.ex. ohanterade incidenter) */
  badgeKey?: 'incidents' | 'intranet' | 'tickets' | 'addons' | 'procurement' | 'webLeads' | 'nyaAvtal'
  /** Posten visas bara för den som har åtkomsten: upphandling (useProcurementAccess)
   *  eller rabattansvarig (profiles.can_approve_discounts) */
  requires?: 'procurement' | 'discounts'
  /** Extern adress: posten öppnas i ny flik (upphandlingsportalen på egen subdomän) */
  externalUrl?: string
}

export interface NavGroup {
  label: string
  icon: React.ElementType
  items: NavItem[]
  pinned?: boolean
}

export const topLevelItems: NavItem[] = [
  { label: 'Översikt', icon: Home, path: '/admin/dashboard' },
]

export const navGroups: NavGroup[] = [
  {
    label: 'Kunder & Avtal',
    icon: Users,
    items: [
      { label: 'Befintliga kunder', icon: Users, path: '/admin/befintliga-kunder', badgeKey: 'addons' },
      { label: 'Nya avtal', icon: FileCheck, path: '/admin/nya-avtal', badgeKey: 'nyaAvtal' },
      { label: 'Egenkontroller', icon: Map, path: '/admin/egenkontroll' },
      { label: 'Rondering & Schema', icon: CalendarRange, path: '/admin/rondering-schema' },
      { label: 'Månadens kontroller', icon: ClipboardCheck, path: '/admin/manadens-kontroller' },
      { label: 'Trafikljusöversikt', icon: Activity, path: '/admin/trafikljusoversikt' },
      { label: 'Kundprognos', icon: BarChart3, path: '/admin/kundprognos' },
      { label: 'Användarkonton (Kund)', icon: KeyRound, path: '/admin/anvandarkonton-kund' },
    ]
  },
  {
    label: 'Försäljning',
    icon: TrendingUp,
    items: [
      { label: 'Försäljningspipeline', icon: Receipt, path: '/admin/forsaljningspipeline' },
      { label: 'Försäljningsmöjligheter', icon: TrendingUp, path: '/admin/forsaljningsmojligheter' },
      { label: 'Leads (B2B)', icon: Target, path: '/admin/leads' },
      { label: 'Leads (Webb)', icon: Inbox, path: '/admin/leads-webb', badgeKey: 'webLeads' },
      { label: 'Försäljning och marknad', icon: BarChart3, path: '/admin/forsaljning-marknad' },
      { label: 'Dokumentsignering', icon: ClipboardList, path: '/admin/dokumentsignering' },
      { label: 'Kundresa', icon: GitBranch, path: '/admin/kundresa' },
      { label: 'Upphandlingar', icon: Gavel, path: '/admin/upphandlingar', badgeKey: 'procurement', requires: 'procurement', externalUrl: PROCUREMENT_PORTAL_URL },
      { label: 'Avslutade ärenden', icon: Trash2, path: '/admin/avslutade-arenden' },
    ]
  },
  {
    label: 'Ekonomi & Fakturering',
    icon: DollarSign,
    items: [
      { label: 'Ekonomisk översikt', icon: DollarSign, path: '/admin/ekonomi' },
      { label: 'Fakturering', icon: Receipt, path: '/admin/fakturering' },
      { label: 'Avstämning', icon: ClipboardCheck, path: '/admin/avstamning' },
      { label: 'Följ index', icon: LineChart, path: '/admin/folj-index' },
      { label: 'Godkännanden', icon: BadgeCheck, path: '/admin/godkannanden', requires: 'discounts' },
      { label: 'Provisioner', icon: Wallet, path: '/admin/provisioner' },
    ]
  },
  {
    label: 'Organisation',
    icon: Building2,
    items: [
      { label: 'Teknikerstatistik', icon: BarChart3, path: '/admin/teknikerstatistik' },
      { label: 'Användarkonton (Personal)', icon: UserCheck, path: '/admin/anvandarkonton-personal' },
      { label: 'Tickets', icon: MessageSquareText, path: '/admin/tickets', badgeKey: 'tickets' },
      { label: 'Tillbud & Avvikelser', icon: AlertTriangle, path: '/admin/tillbud-avvikelser', badgeKey: 'incidents' },
      { label: 'Buggrapporter', icon: Bug, path: '/admin/bug-reports' },
    ]
  },
  {
    label: 'Verktyg',
    icon: Sparkles,
    items: [
      { label: 'AI Assistent', icon: Sparkles, path: '/admin/ai-assistent' },
      { label: 'Gemensam bildbank', icon: ImageIcon, path: '/admin/bildbank' },
    ]
  },
  {
    label: 'Produkter & Priser',
    icon: Package,
    items: [
      { label: 'Tjänsteutbud', icon: Bug, path: '/admin/tjansteutbud' },
      { label: 'Artiklar (Inköp)', icon: Package, path: '/admin/artiklar' },
      { label: 'Prislistor', icon: Receipt, path: '/admin/prislistor' },
      { label: 'Stationer & Fällor', icon: Target, path: '/admin/stationer-fallor' },
      { label: 'Preparat', icon: Beaker, path: '/admin/preparat' },
      { label: 'Ordlistan', icon: BookCheck, path: '/admin/ordlista' },
    ]
  },
  {
    label: 'Systeminställningar',
    icon: Settings,
    items: [
      { label: 'Kundgrupper', icon: Users, path: '/admin/kundgrupper' },
      { label: 'Fortnox', icon: Building2, path: '/admin/installningar/fortnox' },
      { label: 'Avtalsmallar', icon: FileText, path: '/admin/installningar/avtalsmallar' },
      { label: 'Betalningsvillkor', icon: Calendar, path: '/admin/installningar/betalningsvillkor' },
      { label: 'SMS Mallar', icon: MessageSquareText, path: '/admin/sms-mallar' },
      { label: 'Inspektionsstatus', icon: Activity, path: '/admin/inspektionsstatus' },
      { label: 'Webhook-config', icon: Wrench, path: '/admin/webhook-config' },
      { label: 'Avtalsdiagnostik', icon: AlertCircle, path: '/admin/avtalsdiagnostik' },
    ]
  },
]

export const favoriteItems: NavItem[] = [
  { label: 'Ekonomisk översikt', icon: DollarSign, path: '/admin/ekonomi' },
  { label: 'Fakturering', icon: Receipt, path: '/admin/fakturering' },
  { label: 'AI Assistent', icon: Sparkles, path: '/admin/ai-assistent' },
]

export const mobileBottomItems: NavItem[] = [
  { label: 'Översikt', icon: Home, path: '/admin/dashboard' },
  { label: 'Befintliga kunder', icon: Users, path: '/admin/befintliga-kunder', badgeKey: 'addons' },
  { label: 'Leads (B2B)', icon: Target, path: '/admin/leads' },
  { label: 'Ekonomi', icon: DollarSign, path: '/admin/ekonomi' },
]

// Breadcrumb-mappning: path -> svenskt namn
export const breadcrumbMap: Record<string, string> = {
  '/admin/dashboard': 'Översikt',
  '/admin/befintliga-kunder': 'Befintliga kunder',
  '/admin/egenkontroll': 'Egenkontroller',
  '/admin/rondering-schema': 'Rondering & Schema',
  '/admin/manadens-kontroller': 'Månadens kontroller',
  '/admin/nya-avtal': 'Nya avtal',
  '/admin/avstamning': 'Avstämning',
  '/admin/leads': 'Leads (B2B)',
  '/admin/leads-webb': 'Leads (Webb)',
  '/admin/forsaljning-marknad': 'Försäljning och marknad',
  '/admin/ekonomi': 'Ekonomisk översikt',
  '/admin/fakturering': 'Fakturering',
  '/admin/folj-index': 'Följ index',
  '/admin/godkannanden': 'Godkännanden',
  '/admin/provisioner': 'Provisioner',
  '/admin/teknikerstatistik': 'Teknikerstatistik',
  '/admin/anvandarkonton-personal': 'Användarkonton (Personal)',
  '/admin/forsaljningspipeline': 'Försäljningspipeline',
  '/admin/forsaljningsmojligheter': 'Försäljningsmöjligheter',
  '/admin/kundprognos': 'Kundprognos',
  '/admin/anvandarkonton-kund': 'Användarkonton (Kund)',
  '/admin/trafikljusoversikt': 'Trafikljusöversikt',
  '/admin/dokumentsignering': 'Dokumentsignering',
  '/admin/kundresa': 'Kundresa',
  '/admin/avslutade-arenden': 'Avslutade ärenden',
  '/admin/upphandlingar': 'Upphandlingar',

  '/admin/ai-assistent': 'AI Assistent',
  '/admin/bildbank': 'Gemensam bildbank',
  '/admin/tickets': 'Tickets',
  '/admin/skapa-avtal': 'Skapa avtal',
  '/admin/avtalsdiagnostik': 'Avtalsdiagnostik',
  '/admin/webhook-config': 'Webhook-config',
  '/admin/tjansteutbud': 'Tjänsteutbud',
  '/admin/stationer-fallor': 'Stationer & Fällor',
  '/admin/preparat': 'Preparat',
  '/admin/artiklar': 'Artiklar (Inköp)',
  '/admin/ordlista': 'Ordlistan',
  '/admin/prislistor': 'Prislistor',
  '/admin/kundgrupper': 'Kundgrupper',
  '/admin/installningar/fortnox': 'Fortnox',
  '/admin/installningar/avtalsmallar': 'Avtalsmallar',
  '/admin/installningar/betalningsvillkor': 'Betalningsvillkor',
  '/admin/tillbud-avvikelser': 'Tillbud & Avvikelser',
  '/admin/intranat': 'Intranät',
  '/admin/mitt-konto': 'Mitt konto',
  '/admin/bug-reports': 'Buggrapporter',
  '/admin/inspektionsstatus': 'Inspektionsstatus',
}
