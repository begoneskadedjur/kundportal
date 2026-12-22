// src/components/communication/NotificationBell.tsx
// Header-klocka med dropdown för snabb access till notifikationer

import React, { useState, useRef, useEffect } from 'react';
import { arDokumentPaminnelse, dokumentPaminnelseLank } from '../../shared/dokumentNotis';
import { bokningsLank, etableringsLank } from '../../shared/bokningNotis';
import { useNotifications } from '../../hooks/useNotifications';
import { Notification } from '../../types/communication';
import NotificationItem from './NotificationItem';
import NotificationModal from './NotificationModal';
import { workItemLinkForCustomer } from '../../hooks/useContractWorkItems';
import { procurementNotificationSub, procurementPortalUrl } from '../../lib/procurementPortal';
import { leadsSidaFor } from '../admin/leads/leadLogik';
import AddonDecisionNotiser from './AddonDecisionNotiser';
import { useAddonDecisionQueue } from '../../hooks/useAddonDecisionQueue';
import { isAddonDecisionNotification } from '../../shared/addonDecisionQueue';
import { todayIso } from '../../shared/addonEconomics';
import {
  Bell,
  CheckCheck,
  Loader2,
  Inbox,
  ArrowRight,
  X,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface NotificationBellProps {
  onNotificationClick?: (notification: Notification) => void;
  /** Klass för knappen, så klockan passar i varje sidhuvud (ersätter standardklassen) */
  knappKlass?: string;
  /** Egen ikon i stället för lucide Bell (t.ex. nya teknikervyns ikonset) */
  ikon?: React.ReactNode;
}

export default function NotificationBell({
  onNotificationClick,
  knappKlass,
  ikon,
}: NotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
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
  // Tillägg att besluta (3.161.0): egen sektion överst för faktureringsansvariga,
  // ligger kvar tills tilläggen är beslutade. Pricken är gul så länge något väntar.
  const addonQueue = useAddonDecisionQueue();
  const addonRows = addonQueue.canDecide ? addonQueue.rows : [];
  const addonWaiting = addonRows.length > 0;
  const badgeCount = unreadCount > 0 ? unreadCount : addonRows.length;

  // Stäng dropdown vid klick utanför
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Stäng dropdown vid Escape
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, []);

  const handleNotificationClick = (notification: Notification) => {
    setIsOpen(false);
    if (onNotificationClick) {
      onNotificationClick(notification);
    } else {
      // Navigera till Tickets-sidan med ärendet öppet
      const pathname = window.location.pathname;

      // Påminnelse om ett dokument: Dokumentsigneringen med dokumentet öppet
      if (arDokumentPaminnelse(notification)) {
        window.location.href = dokumentPaminnelseLank(notification.case_id, window.location.pathname);
        return;
      }
      // Bokning: teknikerns schema, med ärendet öppet när notisen gäller ett ärende
      if (notification.type?.startsWith('booking_')) {
        window.location.href = bokningsLank(notification);
        return;
      }
      // Ny etablering från en tekniker: koordinatorns ärendelista med ärendet öppet
      if (notification.type === 'establishment_created') {
        window.location.href = etableringsLank(notification);
        return;
      }
      // Buggrapporter: adminsidan Buggrapporter
      if (notification.type === 'bug_report_new' || notification.type === 'bug_report_updated') {
        if (pathname.includes('/admin')) window.location.href = '/admin/bug-reports';
        return;
      }
      // Notis utan ärende att öppna: läst räcker
      if (!notification.case_id) return;

      // Webbförfrågan (Leads (Webb)): sidan med förfrågan öppen
      if (notification.case_type === 'web_inquiry') {
        const base = window.location.pathname.includes('/koordinator') ? '/koordinator' : window.location.pathname.includes('/saljare') ? '/saljare' : '/admin';
        window.location.href = `${base}/leads-webb?id=${notification.case_id}`;
        return;
      }

      // Lead (tipsarens notis om offert och vunnen): leadssidan med leaden öppen
      if (notification.case_type === 'lead') {
        window.location.href = `${leadsSidaFor(window.location.pathname)}?id=${notification.case_id}`;
        return;
      }

      // Upphandlingsnotis: detaljsidan, eller portalens startsida utan id
      if (notification.case_type === 'procurement') {
        window.location.href = procurementPortalUrl(procurementNotificationSub(notification));
        return;
      }

      // Kundnotis (att göra på avtalskartan): rakt in i kundkortets avtalskarta,
      // på kundens första uppgift i arbetslistan
      if (notification.case_type === 'customer') {
        const base = pathname.includes('/koordinator') ? '/koordinator' : '/admin';
        // Betalningsspärr (3.128.0): kundkortets Fakturering och intäkter, Betalningsspärr
        if (notification.title?.startsWith('Betalningsspärr')) {
          window.location.href = `${base}/befintliga-kunder/${notification.case_id}?avsnitt=fakturering&under=sparr`;
          return;
        }
        // Avtal gjort direkt i Oneflow: godkänns under Nya avtal
        if (notification.title?.startsWith('Nytt avtal signerat')) {
          window.location.href = `${base}/nya-avtal?kund=${notification.case_id}`;
          return;
        }
        void workItemLinkForCustomer(base, notification.case_id).then((href) => { window.location.href = href; });
        return;
      }

      // Tickets med tråden vald (source_comment_id kan vara ett svar, sidan hittar tråden)
      const trad = notification.source_comment_id ? `&thread=${notification.source_comment_id}` : '';
      if (pathname.includes('/technician')) {
        // Tekniker: gå till Tickets
        window.location.href = `/technician/tickets?caseId=${notification.case_id}&caseType=${notification.case_type}${trad}`;
      } else if (pathname.includes('/admin')) {
        // Admin: gå till tickets
        window.location.href = `/admin/tickets?caseId=${notification.case_id}&caseType=${notification.case_type}${trad}`;
      } else if (pathname.includes('/koordinator')) {
        // Koordinator: gå till tickets
        window.location.href = `/koordinator/tickets?caseId=${notification.case_id}&caseType=${notification.case_type}${trad}`;
      } else {
        // Fallback till admin
        window.location.href = `/admin/tickets?caseId=${notification.case_id}&caseType=${notification.case_type}${trad}`;
      }
    }
  };

  // Notisen om tillägg att besluta visas i sektionen, inte i listan
  const listNotifications = addonWaiting
    ? notifications.filter((n) => !(isAddonDecisionNotification(n) && !n.is_read))
    : notifications;
  const displayedNotifications = listNotifications.slice(0, 5);

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Klocka */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={knappKlass ? `relative ${knappKlass}` : `
          relative p-2 rounded-lg transition-colors
          ${isOpen
            ? 'bg-slate-700 text-white'
            : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }
        `}
        aria-label={`Notifikationer${unreadCount > 0 ? ` (${unreadCount} olästa)` : ''}${addonWaiting ? `, ${addonRows.length} tillägg att besluta` : ''}`}
      >
        {ikon ?? <Bell className="w-5 h-5" />}

        {/* Badge */}
        {badgeCount > 0 && (
          <span className={`absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 text-xs font-bold rounded-full flex items-center justify-center animate-pulse ${
            addonWaiting ? 'bg-yellow-400 text-slate-900' : 'bg-red-500 text-[#fff]'
          }`}>
            {badgeCount > 9 ? '9+' : badgeCount}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {isOpen && (
        <div className="fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top))] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-slate-800 border border-slate-600 rounded-xl shadow-xl z-50 overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
            <h3 className="font-semibold text-white">Notifikationer</h3>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition-colors"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Läs alla
                </button>
              )}
              <button
                onClick={() => setIsOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Lista */}
          <div className="max-h-[min(70vh,560px)] overflow-y-auto divide-y divide-slate-700/50">
            <AddonDecisionNotiser
              rows={addonRows}
              today={todayIso()}
              onOpen={(href) => {
                setIsOpen(false);
                window.location.href = href;
              }}
            />
            {isLoading ? (
              <div className="p-8 flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
              </div>
            ) : error ? (
              <div className="p-6 text-center">
                <AlertCircle className="w-8 h-8 text-red-500 mx-auto mb-2" />
                <p className="text-red-400 text-sm font-medium">Fel vid laddning</p>
                <p className="text-slate-500 text-xs mt-1 mb-3">
                  {error}
                </p>
                <button
                  onClick={() => refresh()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs rounded-lg transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Försök igen
                </button>
              </div>
            ) : displayedNotifications.length === 0 && addonWaiting ? null : displayedNotifications.length === 0 ? (
              <div className="p-8 text-center">
                <Inbox className="w-10 h-10 text-slate-600 mx-auto mb-2" />
                <p className="text-slate-500">Inga notifikationer</p>
                <p className="text-slate-600 text-xs mt-1">
                  Här samlas notiserna som är på för dig. E-post väljer du under Mitt konto.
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
                  compact
                />
              ))
            )}
          </div>

          {/* Footer */}
          {listNotifications.length > 5 && (
            <div className="px-4 py-3 border-t border-slate-700 bg-slate-800/50">
              <button
                onClick={() => {
                  setIsOpen(false);
                  setIsModalOpen(true);
                }}
                className="w-full text-center text-sm text-slate-400 hover:text-white flex items-center justify-center gap-1 transition-colors"
              >
                Visa alla ({listNotifications.length})
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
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
