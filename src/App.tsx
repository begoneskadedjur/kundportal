// src/App.tsx - SLUTGILTIG VERSION MED KORREKT FORMATERING OCH STRIKT BEHÖRIGHET

import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { MultisiteProvider } from './contexts/MultisiteContext';
import { ImpersonationProvider, useImpersonation } from './contexts/ImpersonationContext';
import { useAuth } from './contexts/AuthContext';
import { ThemedToaster } from './components/shared/ThemedToaster';
import { UpdateWatcher } from './components/shared/UpdateWatcher';

// Auth pages
import Login from './pages/auth/Login';
import SetPassword from './pages/auth/SetPassword';
import ForgotPassword from './pages/auth/ForgotPassword';
import ResetPassword from './pages/auth/ResetPassword';

// Shared pages
import UserProfile from './pages/shared/UserProfile';

// Admin pages
import AdminDashboard from './pages/admin/Dashboard';
import DashboardDemo from './pages/admin/DashboardDemo';
import { AdminLayout } from './components/admin/layout';
import { CoordinatorLayout } from './components/coordinator/layout';
import TechnicianLayout from './components/technician/layout';
import SäljareLayout from './components/saljare/layout/SäljareLayout';
import SäljareDashboard from './pages/saljare/SäljareDashboard';
import Customers from './pages/admin/Customers';
import CustomerDetails from './pages/admin/CustomerDetails';
import CustomerRecordPage from './pages/admin/CustomerRecordPage';
import Economics from './pages/admin/Economics';
import Technicians from './pages/admin/Technicians';
import TechnicianManagement from './pages/admin/TechnicianManagement';
import TechnicianCommissions from './pages/admin/TechnicianCommissions';
import SalesOpportunities from './pages/admin/SalesOpportunities';
import StationTypesPage from './pages/admin/settings/StationTypesPage';
import PreparationsPage from './pages/admin/settings/PreparationsPage';
import ArticlesPage from './pages/admin/settings/ArticlesPage';
import PriceListsPage from './pages/admin/settings/PriceListsPage';
import ServiceCatalogPage from './pages/admin/settings/ServiceCatalogPage';
import CustomerGroupsPage from './pages/admin/settings/CustomerGroupsPage';
import FortnoxPage from './pages/admin/settings/FortnoxPage';
import OneflowTemplatesPage from './pages/admin/settings/OneflowTemplatesPage';
import SmsTemplatesPage from './pages/admin/settings/SmsTemplatesPage';
import PaymentTermsPage from './pages/admin/settings/PaymentTermsPage';
import InspectionStatusLabelsPage from './pages/admin/settings/InspectionStatusLabelsPage';
import InvoicingPage from './pages/admin/invoicing';
import DiscountApprovals from './pages/admin/DiscountApprovals';
import Leads from './pages/admin/Leads';
import WebLeads from './pages/admin/WebLeads';
import ForsaljningMarknad from './pages/admin/ForsaljningMarknad';
import IconReview from './pages/admin/IconReview';
import CustomerAnalytics from './pages/admin/CustomerAnalytics';
import EgenkontrollPage from './pages/admin/EgenkontrollPage';
import { RonderingSchedulePage } from './pages/coordinator/RonderingSchedulePage';
import MonthlyReport from './pages/admin/MonthlyReport';
import ImageBank from './pages/admin/ImageBank';
import TeamChat from './pages/admin/TeamChat';
import IncidentsPage from './pages/admin/IncidentsPage';
import CustomerJourney from './pages/admin/CustomerJourney';
import ClosedCasesFunnel from './pages/admin/ClosedCasesFunnel'
import BugReportsPage from './pages/admin/BugReportsPage';

// Multisite pages
import AdminOrganizationsPage from './pages/admin/multisite/OrganizationsPage';
import CoordinatorOrganizationsPage from './pages/coordinator/multisite/OrganizationsPage';
import TrafficLightOverview from './pages/admin/multisite/TrafficLightOverview';


// ONEFLOW ROUTES
import OneflowContractCreator from './pages/admin/OneflowContractCreator';
import OneflowDiagnostics from './pages/admin/OneflowDiagnostics';
import ContractsOverview from './pages/admin/ContractsOverview';
import WebhookConfig from './pages/admin/WebhookConfig';

// KOORDINATOR IMPORTS
import CoordinatorMainDashboard from './pages/coordinator/Dashboard';
import CoordinatorSchedule from './pages/coordinator/CoordinatorSchedule';
import ScheduleOptimizer from './pages/coordinator/ScheduleOptimizer';
import CaseSearch from './pages/coordinator/CaseSearch';
import CasesPage from './pages/coordinator/CasesPage';
import CasePipeline from './pages/coordinator/CasePipeline';
import OfferFollowUp from './pages/coordinator/OfferFollowUp';
import KontorDokumentsignering from './pages/coordinator/KontorDokumentsignering';
import CoordinatorAnalytics from './pages/coordinator/CoordinatorAnalytics';

// TEKNIKER PAGES
import TechnicianDashboard from './pages/technician/TechnicianDashboard';
import TechnicianCommissionsPage from './pages/technician/TechnicianCommissions';
import TechnicianCases from './pages/technician/TechnicianCases';
import TechnicianSchedule from './pages/technician/TechnicianSchedule';
import StationInspectionModule from './pages/technician/StationInspectionModule';
import TechnicianEquipment from './pages/technician/TechnicianEquipment';
import TechnicianCustomerStationsPage from './pages/technician/TechnicianCustomerStationsPage';
import TechnicianCustomerJourney from './pages/technician/TechnicianCustomerJourney';
// Nya arbetsvyn för tekniker (bara profiles.ny_arbetsvy, växlas i VyVaxel)
import { VyVaxel } from './components/technician/ny/VyVaxel';
import NyIdag from './pages/technician/ny/NyIdag';
import NyKarta from './pages/technician/ny/NyKarta';
import NyMinaArenden from './pages/technician/ny/NyMinaArenden';
import NyRapporter from './pages/technician/ny/NyRapporter';
import NyMer from './pages/technician/ny/NyMer';
import NySchema from './pages/technician/ny/NySchema';
import NyProvision from './pages/technician/ny/NyProvision';
import NyUtrustning from './pages/technician/ny/NyUtrustning';
import NyKundStationer from './pages/technician/ny/NyKundStationer';
import NyDokumentsignering from './pages/technician/ny/NyDokumentsignering';
import NyMinKundresa from './pages/technician/ny/NyMinKundresa';

// Customer pages
import CustomerPortal from './pages/customer/Portal';
import Cases from './pages/customer/Cases';
import Schedule from './pages/customer/Schedule';

// Organisation Portal
import OrganisationPortal from './pages/organisation/Portal'
import RegionalPortal from './pages/organisation/RegionalPortal'

// Shared components
import ProtectedRoute from './components/shared/ProtectedRoute'
import AdminOrKoordinatorRoute from './components/shared/AdminOrKoordinatorRoute';
import MultisiteProtectedRoute from './components/shared/MultisiteProtectedRoute';
import { AppLayout } from './components/shared/AppLayout';

// Upphandlingsportalen: laddas separat, bara för admin och upphandlingsansvariga
import ProcurementLayout from './pages/admin/procurement/ProcurementLayout';
// Följ index (prisjustering, 2026-12-01): lat inladdning, diagrammet drar in Recharts
const AvstamningPage = lazy(() => import('./pages/admin/AvstamningPage'));
const NyaAvtalPage = lazy(() => import('./pages/admin/NyaAvtalPage'));
const IndexPage = lazy(() => import('./pages/admin/IndexPage'));
// Månadens kontroller (2026-12-03): lat inladdning, bara admin och koordinator
const ManadensKontrollerPage = lazy(() => import('./pages/coordinator/ManadensKontrollerPage'));
const ProcurementMarket = lazy(() => import('./pages/admin/procurement/MarketPage'));
const ProcurementWatch = lazy(() => import('./pages/admin/procurement/WatchPage'));
const ProcurementAds = lazy(() => import('./pages/admin/procurement/AdsPage'));
const ProcurementBidsBoard = lazy(() => import('./pages/admin/procurement/BidsBoardPage'));
const ProcurementNoticeDetail = lazy(() => import('./pages/admin/procurement/NoticeDetailPage'));
const ProcurementContractClock = lazy(() => import('./pages/admin/procurement/ContractClockPage'));
const ProcurementSignals = lazy(() => import('./pages/admin/procurement/SignalsPage'));
const ProcurementBuyers = lazy(() => import('./pages/admin/procurement/BuyersPage'));
const ProcurementBuyerProfile = lazy(() => import('./pages/admin/procurement/BuyerProfilePage'));
const ProcurementCompetitors = lazy(() => import('./pages/admin/procurement/CompetitorsPage'));
const ProcurementCompetitorProfile = lazy(() => import('./pages/admin/procurement/CompetitorProfilePage'));
const ProcurementSettings = lazy(() => import('./pages/admin/procurement/SettingsPage'));
const ProcurementAsk = lazy(() => import('./pages/admin/procurement/AskPage'));
const ProcurementToday = lazy(() => import('./pages/admin/procurement/TodayPage'));
const ProcurementForecast = lazy(() => import('./pages/admin/procurement/ForecastPage'));
const ProcurementLessons = lazy(() => import('./pages/admin/procurement/LessonsPage'));
const ProcurementAnswerLibrary = lazy(() => import('./pages/admin/procurement/AnswerLibraryPage'));
import { LegacyNoticeRedirect as ProcurementLegacyNotice, WatchRedirect as ProcurementWatchRedirect } from './pages/procurement/legacyRoutes';
import ProcurementApp from './pages/procurement/ProcurementApp';
import { isProcurementStandalone } from './lib/procurementPortal';

// Tickets (shared page for internal communication)
import InternAdministration from './pages/shared/InternAdministration';

// Intranät (start, policys med läskvittens, handbok, kontakter)
import IntranetPage from './pages/shared/IntranetPage';

// Specialrapporter (tekniker, koordinator och admin via koordinatorns sökväg)
import SpecialReportsPage from './pages/shared/SpecialReportsPage';
import SpecialReportEditorPage from './pages/shared/SpecialReportEditorPage';
// Ordlistan för Snygga till (koordinator och admin)
import GlossaryPage from './pages/shared/GlossaryPage';

// Global styles
import './styles/globals.css';

function ImpersonatedCustomerRoute({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth()
  const { isImpersonating } = useImpersonation()
  if (profile?.role === 'customer') return <>{children}</>
  if (profile?.is_admin && isImpersonating) return <>{children}</>
  return <Navigate to="/login" replace />
}

function App() {
  // Fristående upphandlingsportal på upphandling.begone.se: eget skal, inga
  // andra portaldelar (src/lib/procurementPortal.ts)
  if (isProcurementStandalone()) {
    return (
      <Router>
        <AuthProvider>
          <ThemeProvider>
            <div className="min-h-screen bg-slate-950">
              <ProcurementApp />
              <ThemedToaster />
              <UpdateWatcher />
            </div>
          </ThemeProvider>
        </AuthProvider>
      </Router>
    )
  }

  return (
    <Router>
      <AuthProvider>
        <ThemeProvider>
        <ImpersonationProvider>
        <MultisiteProvider>
          <AppLayout>
          <div className="min-h-screen bg-slate-950">
            <Routes>
            {/* Public routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/set-password" element={<SetPassword />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />

            {/* Admin routes — nasted under AdminLayout med persistent sidebar */}
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<Navigate to="/admin/dashboard" replace />} />
              <Route path="dashboard" element={<ProtectedRoute requiredRole="admin"><AdminDashboard /></ProtectedRoute>} />
              <Route path="dashboard-demo" element={<ProtectedRoute requiredRole="admin"><DashboardDemo /></ProtectedRoute>} />
              <Route path="befintliga-kunder" element={<ProtectedRoute requiredRole="admin"><Customers /></ProtectedRoute>} />
              <Route path="befintliga-kunder/:id" element={<ProtectedRoute requiredRole="admin"><CustomerRecordPage /></ProtectedRoute>} />
              <Route path="egenkontroll" element={<ProtectedRoute requiredRole="admin"><EgenkontrollPage /></ProtectedRoute>} />
              <Route path="rondering-schema" element={<ProtectedRoute requiredRole="admin"><RonderingSchedulePage /></ProtectedRoute>} />
              <Route path="manadens-kontroller" element={<ProtectedRoute requiredRole="admin"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><ManadensKontrollerPage /></Suspense></ProtectedRoute>} />
              <Route path="kundprognos" element={<ProtectedRoute requiredRole="admin"><CustomerAnalytics /></ProtectedRoute>} />
              <Route path="manadsrapport" element={<ProtectedRoute requiredRole="admin"><MonthlyReport /></ProtectedRoute>} />
              <Route path="leads" element={<ProtectedRoute requiredRole={["admin", "koordinator", "technician"] as unknown as "admin"}><Leads /></ProtectedRoute>} />
              <Route path="leads-webb" element={<ProtectedRoute requiredRole="admin"><WebLeads /></ProtectedRoute>} />
              <Route path="forsaljning-marknad" element={<ProtectedRoute requiredRole="admin"><ForsaljningMarknad /></ProtectedRoute>} />
              {/* Sidan Marknad är fliken Annonser i Försäljning och marknad sedan 2026-12-03 */}
              <Route path="leads-webb/marknad" element={<Navigate to="/admin/forsaljning-marknad?flik=annonser" replace />} />
              <Route path="ikoner" element={<ProtectedRoute requiredRole="admin"><IconReview /></ProtectedRoute>} />
              {/* Leadsstatistiken är fliken Statistik på Leads-sidan sedan etapp 6 (2026-10-10) */}
              <Route path="leadsstatistik" element={<Navigate to="/admin/leads?flik=statistik" replace />} />
              <Route path="ekonomi" element={<ProtectedRoute requiredRole="admin"><Economics /></ProtectedRoute>} />
              <Route path="teknikerstatistik" element={<ProtectedRoute requiredRole="admin"><Technicians /></ProtectedRoute>} />
              <Route path="anvandarkonton-personal" element={<ProtectedRoute requiredRole="admin"><TechnicianManagement /></ProtectedRoute>} />
              <Route path="provisioner" element={<ProtectedRoute requiredRole="admin"><TechnicianCommissions /></ProtectedRoute>} />
              <Route path="forsaljningsmojligheter" element={<ProtectedRoute requiredRole="admin"><SalesOpportunities /></ProtectedRoute>} />
              <Route path="bildbank" element={<ProtectedRoute requiredRole="admin"><ImageBank /></ProtectedRoute>} />
              <Route path="ai-assistent" element={<ProtectedRoute requiredRole="admin"><TeamChat /></ProtectedRoute>} />
              <Route path="stationer-fallor" element={<ProtectedRoute requiredRole="admin"><StationTypesPage /></ProtectedRoute>} />
              <Route path="preparat" element={<ProtectedRoute requiredRole="admin"><PreparationsPage /></ProtectedRoute>} />
              <Route path="artiklar" element={<ProtectedRoute requiredRole="admin"><ArticlesPage /></ProtectedRoute>} />
              <Route path="ordlista" element={<ProtectedRoute requiredRole="admin"><GlossaryPage /></ProtectedRoute>} />
              <Route path="prislistor" element={<ProtectedRoute requiredRole="admin"><PriceListsPage /></ProtectedRoute>} />
              <Route path="tjansteutbud" element={<ProtectedRoute requiredRole="admin"><ServiceCatalogPage /></ProtectedRoute>} />
              <Route path="fakturering" element={<ProtectedRoute requiredRole="admin"><InvoicingPage /></ProtectedRoute>} />
              <Route path="fakturering/*" element={<ProtectedRoute requiredRole="admin"><InvoicingPage /></ProtectedRoute>} />
              <Route path="avstamning" element={<ProtectedRoute requiredRole="admin"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><AvstamningPage /></Suspense></ProtectedRoute>} />
              <Route path="nya-avtal" element={<ProtectedRoute requiredRole="admin"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><NyaAvtalPage /></Suspense></ProtectedRoute>} />
              <Route path="folj-index" element={<ProtectedRoute requiredRole="admin"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><IndexPage /></Suspense></ProtectedRoute>} />
              <Route path="godkannanden" element={<ProtectedRoute requiredRole="admin"><DiscountApprovals /></ProtectedRoute>} />
              <Route path="skapa-avtal" element={<ProtectedRoute requiredRole="admin"><OneflowContractCreator /></ProtectedRoute>} />
              <Route path="avtalsdiagnostik" element={<ProtectedRoute requiredRole="admin"><OneflowDiagnostics /></ProtectedRoute>} />
              <Route path="forsaljningspipeline" element={<ProtectedRoute requiredRole="admin"><ContractsOverview /></ProtectedRoute>} />
              <Route path="dokumentsignering" element={<ProtectedRoute requiredRole="admin"><CasePipeline /></ProtectedRoute>} />
              <Route path="offerthantering" element={<Navigate to="/admin/dokumentsignering" replace />} />
              <Route path="kundresa" element={<ProtectedRoute requiredRole="admin"><CustomerJourney /></ProtectedRoute>} />
              <Route path="avslutade-arenden" element={<ProtectedRoute requiredRole="admin"><ClosedCasesFunnel /></ProtectedRoute>} />
              {/* Upphandlingar: inloggad (ProtectedRoute) plus åtkomstkontroll i ProcurementLayout (admin eller upphandlingsansvarig) */}
              <Route path="upphandlingar" element={<ProtectedRoute><ProcurementLayout /></ProtectedRoute>}>
                {/* Samma ordning som upphandling.begone.se (3.63.0), procurementTabs.ts */}
                <Route index element={<ProcurementToday />} />
                <Route path="avtalsklocka" element={<ProcurementContractClock />} />
                <Route path="signaler" element={<ProcurementSignals />} />
                <Route path="prognos" element={<ProcurementForecast />} />
                <Route path="annonser" element={<ProcurementAds />} />
                <Route path="bevakning" element={<ProcurementWatchRedirect />} />
                <Route path="anbud" element={<ProcurementBidsBoard />} />
                <Route path="anbud/lista" element={<ProcurementWatch />} />
                <Route path="anbud/bibliotek" element={<ProcurementAnswerLibrary />} />
                <Route path="upphandling/:noticeId" element={<ProcurementNoticeDetail />} />
                <Route path="upphandling/:noticeId/:steg" element={<ProcurementNoticeDetail />} />
                <Route path="marknad" element={<ProcurementMarket />} />
                <Route path="marknad/lardomar" element={<ProcurementLessons />} />
                <Route path="kopare" element={<ProcurementBuyers />} />
                <Route path="kopare/:buyerId" element={<ProcurementBuyerProfile />} />
                <Route path="konkurrenter" element={<ProcurementCompetitors />} />
                <Route path="konkurrenter/:supplierId" element={<ProcurementCompetitorProfile />} />
                <Route path="fraga" element={<ProcurementAsk />} />
                <Route path="installningar" element={<ProcurementSettings />} />
                <Route path=":noticeId" element={<ProcurementLegacyNotice />} />
              </Route>
              <Route path="webhook-config" element={<ProtectedRoute requiredRole="admin"><WebhookConfig /></ProtectedRoute>} />
              <Route path="kundgrupper" element={<ProtectedRoute requiredRole="admin"><CustomerGroupsPage /></ProtectedRoute>} />
              <Route path="installningar/fortnox" element={<ProtectedRoute requiredRole="admin"><FortnoxPage /></ProtectedRoute>} />
              <Route path="installningar/avtalsmallar" element={<ProtectedRoute requiredRole="admin"><OneflowTemplatesPage /></ProtectedRoute>} />
              <Route path="installningar/betalningsvillkor" element={<ProtectedRoute requiredRole="admin"><PaymentTermsPage /></ProtectedRoute>} />
              <Route path="sms-mallar" element={<ProtectedRoute requiredRole="admin"><SmsTemplatesPage /></ProtectedRoute>} />
              <Route path="inspektionsstatus" element={<ProtectedRoute requiredRole="admin"><InspectionStatusLabelsPage /></ProtectedRoute>} />
              <Route path="oneflow-test" element={<Navigate to="/admin/skapa-avtal" replace />} />
              <Route path="tickets" element={<ProtectedRoute requiredRole="admin"><InternAdministration /></ProtectedRoute>} />
              <Route path="tillbud-avvikelser" element={<ProtectedRoute requiredRole="admin"><IncidentsPage /></ProtectedRoute>} />
              <Route path="bug-reports" element={<ProtectedRoute requiredRole="admin"><BugReportsPage /></ProtectedRoute>} />
              <Route path="guides/case-deletion" element={<Navigate to="/admin/intranat/dokument/guide-avbryta-arenden-kontor" replace />} />
              <Route path="guides/ticket-system" element={<Navigate to="/admin/intranat/dokument/guide-ticket-systemet-kontor" replace />} />
              {/* Användarkonton (Kund) - konsoliderad portalhantering */}
              <Route path="anvandarkonton-kund" element={<AdminOrKoordinatorRoute><AdminOrganizationsPage /></AdminOrKoordinatorRoute>} />
              {/* Behåll gamla routes för bakåtkompatibilitet */}
              <Route path="organisation/organizations" element={<Navigate to="/admin/anvandarkonton-kund" replace />} />
              <Route path="organisation/organizations-manage" element={<Navigate to="/admin/anvandarkonton-kund" replace />} />
              <Route path="organisation/register" element={<Navigate to="/admin/anvandarkonton-kund" replace />} />
              {/* Organisation routes */}
              <Route path="trafikljusoversikt" element={<AdminOrKoordinatorRoute><TrafficLightOverview /></AdminOrKoordinatorRoute>} />

              {/* Intranät - startsida, policys, handbok, kontakter, läskvittenser */}
              <Route path="intranat/*" element={<ProtectedRoute requiredRole="admin"><IntranetPage /></ProtectedRoute>} />
              <Route path="mitt-konto" element={<ProtectedRoute requiredRole="admin"><UserProfile embedded /></ProtectedRoute>} />

              {/* Lärosäte - Internt kunskapscenter för alla interna roller */}
              {/* Gamla Lärosätet ersatt av Intranätets handbok - behåll adresserna som redirects */}
              <Route path="larosate" element={<Navigate to="/admin/intranat/handbok" replace />} />
              <Route path="larosate/guides/ticket-system" element={<Navigate to="/admin/intranat/dokument/guide-ticket-systemet-kontor" replace />} />
              <Route path="larosate/guides/follow-up-case" element={<Navigate to="/admin/intranat/dokument/guide-foljearenden-kontor" replace />} />
              <Route path="larosate/guides/case-deletion" element={<Navigate to="/admin/intranat/dokument/guide-avbryta-arenden-kontor" replace />} />
              <Route path="larosate/guides/equipment-placement" element={<Navigate to="/admin/intranat/dokument/guide-tillaggsstationer-koordinator" replace />} />

              {/* Bakåtkompatibilitet: gamla URL:er redirectar till nya */}
              <Route path="customers" element={<Navigate to="/admin/befintliga-kunder" replace />} />
              <Route path="customers/analytics" element={<Navigate to="/admin/kundprognos" replace />} />
              <Route path="customer-access" element={<Navigate to="/admin/anvandarkonton-kund" replace />} />
              <Route path="contracts-overview" element={<Navigate to="/admin/forsaljningspipeline" replace />} />
              <Route path="leads/analytics" element={<Navigate to="/admin/leads?flik=statistik" replace />} />
              <Route path="technician-management" element={<Navigate to="/admin/anvandarkonton-personal" replace />} />
              <Route path="team-chat" element={<Navigate to="/admin/ai-assistent" replace />} />
              <Route path="image-bank" element={<Navigate to="/admin/bildbank" replace />} />
              <Route path="settings/station-types" element={<Navigate to="/admin/stationer-fallor" replace />} />
              <Route path="economics" element={<Navigate to="/admin/ekonomi" replace />} />
              <Route path="invoicing" element={<Navigate to="/admin/fakturering" replace />} />
              <Route path="commissions" element={<Navigate to="/admin/provisioner" replace />} />
              <Route path="technicians" element={<Navigate to="/admin/teknikerstatistik" replace />} />
              <Route path="sales-opportunities" element={<Navigate to="/admin/forsaljningsmojligheter" replace />} />
              <Route path="oneflow-diagnostics" element={<Navigate to="/admin/avtalsdiagnostik" replace />} />
              <Route path="oneflow-contract-creator" element={<Navigate to="/admin/skapa-avtal" replace />} />
              <Route path="settings/preparations" element={<Navigate to="/admin/preparat" replace />} />
              <Route path="settings/price-lists" element={<Navigate to="/admin/prislistor" replace />} />
              <Route path="settings/articles" element={<Navigate to="/admin/artiklar" replace />} />
              <Route path="organisation/traffic-light" element={<Navigate to="/admin/trafikljusoversikt" replace />} />

            </Route>


            {/* Koordinator routes — nested under CoordinatorLayout med persistent sidebar */}
            <Route path="/koordinator" element={<CoordinatorLayout />}>
              <Route index element={<Navigate to="/koordinator/dashboard" replace />} />
              <Route path="dashboard" element={<ProtectedRoute requiredRole="koordinator"><CoordinatorMainDashboard /></ProtectedRoute>} />

              {/* Kunder & Avtal */}
              <Route path="befintliga-kunder" element={<ProtectedRoute requiredRole="koordinator"><Customers /></ProtectedRoute>} />
              <Route path="befintliga-kunder/:id" element={<ProtectedRoute requiredRole="koordinator"><CustomerRecordPage /></ProtectedRoute>} />
              <Route path="trafikljusoversikt" element={<AdminOrKoordinatorRoute><TrafficLightOverview /></AdminOrKoordinatorRoute>} />
              <Route path="kundprognos" element={<ProtectedRoute requiredRole="koordinator"><CustomerAnalytics /></ProtectedRoute>} />
              <Route path="manadsrapport" element={<ProtectedRoute requiredRole="koordinator"><MonthlyReport /></ProtectedRoute>} />
              <Route path="customer-access" element={<AdminOrKoordinatorRoute><CoordinatorOrganizationsPage /></AdminOrKoordinatorRoute>} />

              {/* Försäljning */}
              <Route path="forsaljningspipeline" element={<ProtectedRoute requiredRole="koordinator"><ContractsOverview /></ProtectedRoute>} />
              <Route path="forsaljningsmojligheter" element={<ProtectedRoute requiredRole="koordinator"><SalesOpportunities /></ProtectedRoute>} />
              <Route path="leads" element={<ProtectedRoute requiredRole="koordinator"><Leads /></ProtectedRoute>} />
              <Route path="leads-webb" element={<ProtectedRoute requiredRole="koordinator"><WebLeads /></ProtectedRoute>} />
              <Route path="forsaljning-marknad" element={<ProtectedRoute requiredRole="koordinator"><ForsaljningMarknad /></ProtectedRoute>} />
              {/* Sidan Marknad är fliken Annonser i Försäljning och marknad sedan 2026-12-03 */}
              <Route path="leads-webb/marknad" element={<Navigate to="/koordinator/forsaljning-marknad?flik=annonser" replace />} />
              <Route path="leadsstatistik" element={<Navigate to="/koordinator/leads?flik=statistik" replace />} />
              <Route path="offertuppfoljning" element={<Navigate to="/koordinator/dokumentsignering" replace />} />

              {/* Fakturering */}
              <Route path="fakturering" element={<ProtectedRoute requiredRole="koordinator"><InvoicingPage /></ProtectedRoute>} />
              <Route path="fakturering/*" element={<ProtectedRoute requiredRole="koordinator"><InvoicingPage /></ProtectedRoute>} />
              <Route path="avstamning" element={<ProtectedRoute requiredRole="koordinator"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><AvstamningPage /></Suspense></ProtectedRoute>} />
              <Route path="nya-avtal" element={<ProtectedRoute requiredRole="koordinator"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><NyaAvtalPage /></Suspense></ProtectedRoute>} />
              <Route path="folj-index" element={<ProtectedRoute requiredRole="koordinator"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><IndexPage /></Suspense></ProtectedRoute>} />

              {/* Organisation */}
              <Route path="tickets" element={<ProtectedRoute requiredRole="koordinator"><InternAdministration /></ProtectedRoute>} />
              <Route path="tillbud-avvikelser" element={<ProtectedRoute requiredRole="koordinator"><IncidentsPage /></ProtectedRoute>} />
              <Route path="intranat/*" element={<ProtectedRoute requiredRole="koordinator"><IntranetPage /></ProtectedRoute>} />
              <Route path="mitt-konto" element={<ProtectedRoute requiredRole="koordinator"><UserProfile embedded /></ProtectedRoute>} />

              {/* Verktyg */}
              <Route path="team-chat" element={<ProtectedRoute requiredRole="koordinator"><TeamChat /></ProtectedRoute>} />
              <Route path="bildbank" element={<ProtectedRoute requiredRole="koordinator"><ImageBank /></ProtectedRoute>} />

              {/* Planering (koordinator-specifik) */}
              <Route path="schema" element={<ProtectedRoute requiredRole="koordinator"><CoordinatorSchedule /></ProtectedRoute>} />
              <Route path="rondering-schema" element={<ProtectedRoute requiredRole="koordinator"><RonderingSchedulePage /></ProtectedRoute>} />
              <Route path="manadens-kontroller" element={<ProtectedRoute requiredRole="koordinator"><Suspense fallback={<div className="p-6 text-sm text-slate-400">Laddar...</div>}><ManadensKontrollerPage /></Suspense></ProtectedRoute>} />
              <Route path="booking-assistant" element={<ProtectedRoute requiredRole="koordinator"><ScheduleOptimizer /></ProtectedRoute>} />

              {/* Ärenden (koordinator-specifik) */}
              <Route path="dokumentsignering" element={<ProtectedRoute requiredRole="koordinator"><KontorDokumentsignering /></ProtectedRoute>} />
              {/* Godkännanden för rabattansvariga (sidan visar spärrvy för övriga) */}
              <Route path="godkannanden" element={<ProtectedRoute requiredRole="koordinator"><DiscountApprovals /></ProtectedRoute>} />
              <Route path="offerthantering" element={<Navigate to="/koordinator/dokumentsignering" replace />} />
              <Route path="sok-arenden" element={<ProtectedRoute requiredRole="koordinator"><CaseSearch /></ProtectedRoute>} />
              <Route path="arenden" element={<ProtectedRoute requiredRole="koordinator"><CasesPage /></ProtectedRoute>} />
              <Route path="specialrapporter" element={<ProtectedRoute requiredRole="koordinator"><SpecialReportsPage /></ProtectedRoute>} />
              <Route path="specialrapporter/:id" element={<ProtectedRoute requiredRole="koordinator"><SpecialReportEditorPage /></ProtectedRoute>} />
              <Route path="ordlista" element={<ProtectedRoute requiredRole="koordinator"><GlossaryPage /></ProtectedRoute>} />
              <Route path="oneflow-contract-creator" element={<ProtectedRoute requiredRole="koordinator"><OneflowContractCreator /></ProtectedRoute>} />
              <Route path="analytics" element={<ProtectedRoute requiredRole="koordinator"><CoordinatorAnalytics /></ProtectedRoute>} />

              {/* Guides & Lärosäte */}
              <Route path="guides/case-deletion" element={<Navigate to="/koordinator/intranat/dokument/guide-avbryta-arenden-kontor" replace />} />
              <Route path="guides/ticket-system" element={<Navigate to="/koordinator/intranat/dokument/guide-ticket-systemet-kontor" replace />} />
              <Route path="guides/follow-up-case" element={<Navigate to="/koordinator/intranat/dokument/guide-foljearenden-kontor" replace />} />
              <Route path="guides/equipment-placement" element={<Navigate to="/koordinator/intranat/dokument/guide-tillaggsstationer-koordinator" replace />} />
              <Route path="larosate" element={<Navigate to="/koordinator/intranat/handbok" replace />} />

              {/* Bakåtkompatibilitet */}
              <Route path="organisation/register" element={<Navigate to="/koordinator/customer-access" replace />} />
              <Route path="organisation/organizations" element={<Navigate to="/koordinator/customer-access" replace />} />
              <Route path="organisation/organizations-manage" element={<Navigate to="/koordinator/customer-access" replace />} />
              <Route path="organisation/traffic-light" element={<Navigate to="/koordinator/trafikljusoversikt" replace />} />
            </Route>

            {/* Redirect gammal engelsk URL */}
            <Route path="/coordinator/leads" element={<Navigate to="/koordinator/leads" replace />} />

            {/* --- SÄLJARE ROUTES — nested under SäljareLayout med persistent sidebar --- */}
            <Route path="/saljare" element={<SäljareLayout />}>
              <Route index element={<Navigate to="/saljare/dashboard" replace />} />
              <Route path="dashboard" element={<ProtectedRoute requiredRole="säljare"><SäljareDashboard /></ProtectedRoute>} />

              {/* Kunder & Avtal */}
              <Route path="befintliga-kunder" element={<ProtectedRoute requiredRole="säljare"><Customers /></ProtectedRoute>} />
              <Route path="befintliga-kunder/:id" element={<ProtectedRoute requiredRole="säljare"><CustomerDetails /></ProtectedRoute>} />
              <Route path="trafikljusoversikt" element={<ProtectedRoute requiredRole="säljare"><TrafficLightOverview /></ProtectedRoute>} />
              <Route path="kundprognos" element={<ProtectedRoute requiredRole="säljare"><CustomerAnalytics /></ProtectedRoute>} />
              <Route path="anvandarkonton-kund" element={<ProtectedRoute requiredRole="säljare"><CoordinatorOrganizationsPage /></ProtectedRoute>} />

              {/* Försäljning */}
              <Route path="forsaljningspipeline" element={<ProtectedRoute requiredRole="säljare"><ContractsOverview /></ProtectedRoute>} />
              <Route path="forsaljningsmojligheter" element={<ProtectedRoute requiredRole="säljare"><SalesOpportunities /></ProtectedRoute>} />
              <Route path="leads" element={<ProtectedRoute requiredRole="säljare"><Leads /></ProtectedRoute>} />
              <Route path="leads-webb" element={<ProtectedRoute requiredRole="säljare"><WebLeads /></ProtectedRoute>} />
              {/* Försäljning och marknad finns bara för admin och koordinator; gamla länkar leder till Leads (Webb) */}
              <Route path="forsaljning-marknad" element={<Navigate to="/saljare/leads-webb" replace />} />
              <Route path="leads-webb/marknad" element={<Navigate to="/saljare/leads-webb" replace />} />
              <Route path="leadsstatistik" element={<Navigate to="/saljare/leads?flik=statistik" replace />} />
              <Route path="dokumentsignering" element={<ProtectedRoute requiredRole="säljare"><OfferFollowUp /></ProtectedRoute>} />
              <Route path="godkannanden" element={<ProtectedRoute requiredRole="säljare"><DiscountApprovals /></ProtectedRoute>} />
              <Route path="offerthantering" element={<Navigate to="/saljare/dokumentsignering" replace />} />
              <Route path="kundresa" element={<ProtectedRoute requiredRole="säljare"><CustomerJourney /></ProtectedRoute>} />
              <Route path="avslutade-arenden" element={<ProtectedRoute requiredRole="säljare"><ClosedCasesFunnel /></ProtectedRoute>} />

              {/* Avtal & Offerter */}
              <Route path="oneflow-contract-creator" element={<ProtectedRoute requiredRole="säljare"><OneflowContractCreator /></ProtectedRoute>} />
              <Route path="offertuppfoljning" element={<Navigate to="/saljare/dokumentsignering" replace />} />

              {/* Verktyg */}
              <Route path="ai-assistent" element={<ProtectedRoute requiredRole="säljare"><TeamChat /></ProtectedRoute>} />
              <Route path="tillbud-avvikelser" element={<ProtectedRoute requiredRole="säljare"><IncidentsPage /></ProtectedRoute>} />

              {/* Intranät + guider (Handbok) */}
              <Route path="intranat/*" element={<ProtectedRoute requiredRole="säljare"><IntranetPage /></ProtectedRoute>} />
              <Route path="mitt-konto" element={<ProtectedRoute requiredRole="säljare"><UserProfile embedded /></ProtectedRoute>} />
              <Route path="larosate" element={<Navigate to="/saljare/intranat/handbok" replace />} />
              <Route path="guides/ticket-system" element={<Navigate to="/saljare/intranat/handbok" replace />} />
              <Route path="guides/follow-up-case" element={<Navigate to="/saljare/intranat/handbok" replace />} />
              <Route path="guides/case-deletion" element={<Navigate to="/saljare/intranat/handbok" replace />} />
              <Route path="guides/equipment-placement" element={<Navigate to="/saljare/intranat/handbok" replace />} />
            </Route>

            {/* --- TEKNIKER ROUTES — nested under TechnicianLayout med persistent sidebar --- */}
            <Route path="/technician" element={<TechnicianLayout />}>
              <Route index element={<Navigate to="/technician/dashboard" replace />} />
              <Route path="dashboard" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyIdag />} gammal={<TechnicianDashboard />} /></ProtectedRoute>} />
              <Route path="commissions" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyProvision />} gammal={<TechnicianCommissionsPage />} /></ProtectedRoute>} />
              <Route path="cases" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyMinaArenden />} gammal={<TechnicianCases />} /></ProtectedRoute>} />
              {/* Bara nya arbetsvyn. Alla andra skickas till översikten som förut. */}
              <Route path="rapporter" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyRapporter />} gammal={<Navigate to="/technician/dashboard" replace />} /></ProtectedRoute>} />
              <Route path="karta" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyKarta />} gammal={<Navigate to="/technician/dashboard" replace />} /></ProtectedRoute>} />
              <Route path="mer" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyMer />} gammal={<Navigate to="/technician/dashboard" replace />} /></ProtectedRoute>} />
              <Route path="schedule" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NySchema />} gammal={<TechnicianSchedule />} /></ProtectedRoute>} />
              <Route path="inspection/:caseId" element={<ProtectedRoute requiredRole="technician"><StationInspectionModule /></ProtectedRoute>} />
              <Route path="specialrapporter" element={<ProtectedRoute requiredRole="technician"><SpecialReportsPage /></ProtectedRoute>} />
              <Route path="specialrapporter/:id" element={<ProtectedRoute requiredRole="technician"><SpecialReportEditorPage /></ProtectedRoute>} />
              <Route path="leads" element={<ProtectedRoute requiredRole="technician"><Leads /></ProtectedRoute>} />
              <Route path="oneflow" element={<ProtectedRoute requiredRole="technician"><OneflowContractCreator /></ProtectedRoute>} />
              <Route path="oneflow-contract-creator" element={<ProtectedRoute requiredRole="technician"><OneflowContractCreator /></ProtectedRoute>} />
              <Route path="dokumentsignering" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyDokumentsignering />} gammal={<OfferFollowUp />} /></ProtectedRoute>} />
              <Route path="offer-follow-up" element={<Navigate to="/technician/dokumentsignering" replace />} />
              <Route path="min-kundresa" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyMinKundresa />} gammal={<TechnicianCustomerJourney />} /></ProtectedRoute>} />
              <Route path="equipment" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyUtrustning />} gammal={<TechnicianEquipment />} /></ProtectedRoute>} />
              <Route path="equipment/customer/:customerId" element={<ProtectedRoute requiredRole="technician"><VyVaxel ny={<NyKundStationer />} gammal={<TechnicianCustomerStationsPage />} /></ProtectedRoute>} />
              <Route path="team-chat" element={<ProtectedRoute requiredRole="technician"><TeamChat /></ProtectedRoute>} />
              <Route path="tillbud-avvikelser" element={<ProtectedRoute requiredRole="technician"><IncidentsPage /></ProtectedRoute>} />
              <Route path="tickets" element={<ProtectedRoute requiredRole="technician"><InternAdministration /></ProtectedRoute>} />
              <Route path="intranat/*" element={<ProtectedRoute requiredRole="technician"><IntranetPage /></ProtectedRoute>} />
              <Route path="mitt-konto" element={<ProtectedRoute requiredRole="technician"><UserProfile embedded /></ProtectedRoute>} />
              <Route path="guides/equipment-placement" element={<Navigate to="/technician/intranat/dokument/guide-placera-stationer" replace />} />
              <Route path="guides/follow-up-case" element={<Navigate to="/technician/intranat/dokument/guide-foljearenden" replace />} />
              <Route path="guides/case-deletion" element={<Navigate to="/technician/intranat/dokument/guide-avbryta-arenden" replace />} />
              <Route path="guides/ticket-system" element={<Navigate to="/technician/intranat/dokument/guide-ticket-systemet" replace />} />
            </Route>

            {/* Shared routes - accessible by all authenticated users */}
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <UserProfile />
                </ProtectedRoute>
              }
            />

            {/* Lärosäte redirects — bakåtkompatibilitet */}
            <Route path="/larosate" element={<Navigate to="/admin/intranat/handbok" replace />} />
            <Route path="/larosate/guides/ticket-system" element={<Navigate to="/admin/intranat/dokument/guide-ticket-systemet-kontor" replace />} />
            <Route path="/larosate/guides/follow-up-case" element={<Navigate to="/admin/intranat/dokument/guide-foljearenden-kontor" replace />} />
            <Route path="/larosate/guides/case-deletion" element={<Navigate to="/admin/intranat/dokument/guide-avbryta-arenden-kontor" replace />} />
            <Route path="/larosate/guides/equipment-placement" element={<Navigate to="/admin/intranat/dokument/guide-tillaggsstationer-koordinator" replace />} />

            {/* Customer routes */}
            <Route
              path="/customer"
              element={
                <ImpersonatedCustomerRoute>
                  <CustomerPortal />
                </ImpersonatedCustomerRoute>
              }
            />
            <Route 
              path="/customer/cases" 
              element={
                <ProtectedRoute requiredRole="customer">
                  <Cases />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/customer/schedule" 
              element={
                <ProtectedRoute requiredRole="customer">
                  <Schedule />
                </ProtectedRoute>
              } 
            />

            {/* Organisation Portal — unified multisite portal */}
            <Route
              path="/organisation"
              element={
                <MultisiteProtectedRoute>
                  <OrganisationPortal />
                </MultisiteProtectedRoute>
              }
            />

            {/* Regional Portal — kartbaserad portal för regionalkunder */}
            <Route
              path="/regional"
              element={
                <MultisiteProtectedRoute>
                  <RegionalPortal />
                </MultisiteProtectedRoute>
              }
            />
            {/* Legacy organisation redirects */}
            <Route path="/organisation/verksamhetschef/*" element={<Navigate to="/organisation" replace />} />
            <Route path="/organisation/regionchef/*" element={<Navigate to="/organisation" replace />} />
            <Route path="/organisation/platsansvarig/*" element={<Navigate to="/organisation" replace />} />
            <Route path="/multisite" element={<Navigate to="/organisation" replace />} />

            {/* Default redirects */}
            <Route path="/" element={<Navigate to="/login" replace />} />

            {/* Legacy portal redirects */}
            <Route path="/portal" element={<Navigate to="/customer" replace />} />
            <Route path="/customer/portal" element={<Navigate to="/customer" replace />} />

            {/* 404 fallback */}
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>

          <ThemedToaster />
          {/* Versionsvakt: "Ny version finns" + omladdning vid nästa sidbyte */}
          <UpdateWatcher />
        </div>
        </AppLayout>
        </MultisiteProvider>
        </ImpersonationProvider>
        </ThemeProvider>
      </AuthProvider>
    </Router>
  );
}

export default App;