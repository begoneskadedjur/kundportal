// src/components/communication/NotificationCenter.tsx
// Dashboard-kort för notifikationer

import React, { useState } from 'react';
import { arDokumentPaminnelse, dokumentPaminnelseLank } from '../../shared/dokumentNotis';
import { bokningsLank, etableringsLank } from '../../shared/bokningNotis';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../../hooks/useNotifications';
import { Notification } from '../../types/communication';
import NotificationItem from './NotificationItem';
import NotificationModal from './NotificationModal';
import { procurementNotificationSub, procurementPortalUrl } from '../../lib/procurementPortal';
import { leadsSidaFor } from '../admin/leads/leadLogik';
import {
  Bell,
  CheckCheck,
  Loader2,
  Inbox,
  ArrowRight,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface NotificationCenterProps {
  maxItems?: number;
  showViewAll?: boolean;
  onNotificationClick?: (notification: Notification) => void;
}

export default function NotificationCenter({
  maxItems = 5,
  showViewAll = true,
  onNotificationClick,
}: NotificationCenterProps) {
  const navigate = useNavigate();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const {
    notifications,
    unreadCount,
    isLoading,
    error,
    markAsRead,
    markAllAsRead,
    removeNotification,
    refresh,
  } = useNotifications();

  const displayedNotifications = notifications.slice(0, maxItems);

  const handleNotificationClick = (notification: Notification) => {
    if (onNotificationClick) {
      onNotificationClick(notification);
    } else {
      // Navigera till rätt sida baserat på användarens portal
      const pathname = window.location.pathname;

      // Påminnelse om ett dokument: Dokumentsigneringen med dokumentet öppet
      if (arDokumentPaminnelse(notification)) {
        navigate(dokumentPaminnelseLank(notification.case_id, window.location.pathname));
        return;
      }
      // Bokning: teknikerns schema, med ärendet öppet när notisen gäller ett ärende
      if (notification.type?.startsWith('booking_')) {
        navigate(bokningsLank(notification));
        return;
      }
      // Ny etablering från en tekniker: koordinatorns ärendelista med ärendet öppet
      if (notification.type === 'establishment_created') {
        navigate(etableringsLank(notification));
        return;
      }
      // Webbförfrågan (Leads (Webb)): sidan med förfrågan öppen
      if (notification.case_type === 'web_inquiry') {
        const base = window.location.pathname.includes('/koordinator') ? '/koordinator' : window.location.pathname.includes('/saljare') ? '/saljare' : '/admin';
        navigate(`${base}/leads-webb?id=${notification.case_id}`);
        return;
      }

      // Lead (tipsarens notis om offert och vunnen): leadssidan med leaden öppen
      if (notification.case_type === 'lead') {
        navigate(`${leadsSidaFor(window.location.pathname)}?id=${notification.case_id}`);
        return;
      }

      // Upphandlingsnotis: detaljsidan, eller portalens startsida utan id
      if (notification.case_type === 'procurement') {
        window.location.href = procurementPortalUrl(procurementNotificationSub(notification));
        return;
      }

      if (pathname.includes('/technician')) {
        // Tekniker: gå till schema-sidan och öppna ärendet där
        navigate(`/technician/schedule?openCase=${notification.case_id}&caseType=${notification.case_type}`);
      } else if (pathname.includes('/admin') || pathname.includes('/koordinator') || pathname.includes('/coordinator')) {
        // Admin och koordinator: koordinatorns ärendesökning (admin släpps in). Avtalsärenden
        // finns inte i ärendesökningen och öppnas i stället i ärendeöversikten.
        const target = notification.case_type === 'contract' ? '/koordinator/arenden' : '/koordinator/sok-arenden';
        navigate(`${target}?openCase=${notification.case_id}&caseType=${notification.case_type}`);
      } else {
        // Fallback
        navigate(`/technician/schedule?openCase=${notification.case_id}&caseType=${notification.case_type}`);
      }
    }
  };

  return (
    <div className="bg-slate-800/50 border border-slate-700 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative">
            <Bell className="w-5 h-5 text-purple-400" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-[#fff] text-xs font-bold rounded-full flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </div>
          <h3 className="font-semibold text-white">Notifikationer</h3>
          {unreadCount > 0 && (
            <span className="px-2 py-0.5 bg-red-500/20 text-red-400 text-xs font-medium rounded-full">
              {unreadCount} nya
            </span>
          )}
        </div>

        {/* Markera alla som lästa */}
        {unreadCount > 0 && (
          <button
            onClick={markAllAsRead}
            className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition-colors"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Markera alla som lästa
          </button>
        )}
      </div>

      {/* Lista */}
      <div className="divide-y divide-slate-700/50">
        {isLoading ? (
          <div className="p-8 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
          </div>
        ) : error ? (
          <div className="p-8 text-center">
            <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-2" />
            <p className="text-red-400 font-medium">Kunde inte ladda notifikationer</p>
            <p className="text-slate-500 text-xs mt-1 mb-3">
              {error}
            </p>
            <button
              onClick={() => refresh()}
              className="inline-flex items-center gap-2 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 text-sm rounded-lg transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Försök igen
            </button>
          </div>
        ) : displayedNotifications.length === 0 ? (
          <div className="p-8 text-center">
            <Inbox className="w-10 h-10 text-slate-600 mx-auto mb-2" />
            <p className="text-slate-500">Inga notifikationer</p>
            <p className="text-slate-600 text-xs mt-1">
              Du får notifikationer när någon @nämner dig
            </p>
          </div>
        ) : (
          displayedNotifications.map((notification) => (
            <NotificationItem
              key={notification.id}
              notification={notification}
              onMarkAsRead={markAsRead}
              onDelete={removeNotification}
              onClick={handleNotificationClick}
            />
          ))
        )}
      </div>

      {/* Footer */}
      {showViewAll && notifications.length > maxItems && (
        <div className="px-4 py-3 border-t border-slate-700 bg-slate-800/30">
          <button
            onClick={() => setIsModalOpen(true)}
            className="w-full text-center text-sm text-slate-400 hover:text-white flex items-center justify-center gap-1 transition-colors"
          >
            Visa alla notifikationer
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Fullscreen modal för alla notifikationer */}
      <NotificationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onNotificationClick={onNotificationClick}
      />
    </div>
  );
}
