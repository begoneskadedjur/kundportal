// src/services/communicationService.ts
// Service för kommunikationssystemet - kommentarer, mentions och notifikationer

import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import {
  ROLE_MENTIONS,
  extractMentions,
  truncatePreview,
} from '../types/communication';
import type {
  CaseComment,
  CaseCommentInsert,
  CaseCommentUpdate,
  Notification,
  CaseType,
  AuthorRole,
  CommentAttachment,
  ParsedMention,
  MentionSuggestion,
  SystemEventType,
  CommentStatus,
  Ticket,
  TicketStats,
} from '../types/communication';

// Re-export types for consumers
export type { CommentStatus, CaseType };
// Re-exportera nya Ticket-typer från types/communication.ts
export type { Ticket, TicketStats } from '../types/communication';

// === KOMMENTARER ===

export async function getCommentsByCase(
  caseId: string,
  caseType: CaseType
): Promise<CaseComment[]> {
  const { data, error } = await supabase
    .from('case_comments')
    .select('*')
    .eq('case_id', caseId)
    .eq('case_type', caseType)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return data || [];
}

export async function createComment(
  comment: CaseCommentInsert,
  caseTitle?: string
): Promise<CaseComment> {
  // FÖRENKLAD: Mentions-data skickas nu direkt i comment-objektet
  // från useCaseComments hook istället för att extraheras från text
  const mentionedUserIds = comment.mentioned_user_ids || [];
  const mentionedUserNames = comment.mentioned_user_names || [];
  const mentionedRoles = comment.mentioned_roles || [];
  const mentionsAll = comment.mentions_all || false;

  // Skapa kommentaren
  const { data, error } = await supabase
    .from('case_comments')
    .insert({
      ...comment,
      mentioned_user_ids: mentionedUserIds,
      mentioned_user_names: mentionedUserNames,
      mentioned_roles: mentionedRoles,
      mentions_all: mentionsAll,
    })
    .select()
    .single();

  if (error) throw error;

  // Skapa notifikationer för alla som nämndes
  const recipients = await resolveNotificationRecipients(
    mentionedUserIds,
    mentionedRoles,
    mentionsAll,
    comment.author_id
  );

  if (recipients.length > 0) {
    await createNotificationsForMentions(
      data,
      recipients,
      comment.author_name,
      caseTitle
    );
  }

  // AUTOMATISK ÅTERAKTIVERING (Ticket-nivå):
  // Ett svar i en löst ticket återöppnar ENDAST den ticketen, oavsett vem som svarar.
  // Körs efter att svaret sparats eftersom RPC:n kräver att anroparen skrev svaret.
  // Svaret är redan sparat, så ett fel här kastas inte (då skulle användaren skicka
  // om svaret och skapa en dubblett). Felet visas i stället tydligt.
  if (comment.parent_comment_id) {
    try {
      await reactivateTicketOnReply(data.id);
    } catch (reopenError) {
      toast.error(
        reopenError instanceof Error
          ? reopenError.message
          : 'Svaret sparades men ticketen kunde inte återöppnas'
      );
    }
  }

  return data;
}

export async function updateComment(
  commentId: string,
  update: CaseCommentUpdate
): Promise<CaseComment> {
  const { data, error } = await supabase
    .from('case_comments')
    .update({
      ...update,
      is_edited: true,
      edited_at: new Date().toISOString(),
    })
    .eq('id', commentId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteComment(commentId: string): Promise<void> {
  const { error } = await supabase
    .from('case_comments')
    .delete()
    .eq('id', commentId);

  if (error) throw error;
}

// === SYSTEM-KOMMENTARER ===

export async function createSystemComment(
  caseId: string,
  caseType: CaseType | null,
  eventType: SystemEventType,
  message: string,
  authorId: string,
  authorName: string
): Promise<CaseComment> {
  // case_comments.case_type är NOT NULL med CHECK (private|business|contract).
  // Avtals- och merförsäljningsfakturor bär case_type = null på invoices, så vi
  // faller tillbaka på 'contract' precis som DB-triggern handle_invoice_paid gör.
  // Anroparen bör skicka rätt typ — varningen gör slarv synligt i stället för tyst.
  const safeCaseType: CaseType = caseType ?? 'contract';
  if (!caseType) {
    console.warn('[createSystemComment] case_type saknas, faller tillbaka på contract', { caseId, eventType });
  }

  const { data, error } = await supabase
    .from('case_comments')
    .insert({
      case_id: caseId,
      case_type: safeCaseType,
      author_id: authorId,
      author_name: 'System',
      author_role: 'admin' as AuthorRole, // System använder admin-roll
      content: message,
      is_system_comment: true,
      system_event_type: eventType,
      attachments: [],
      mentioned_user_ids: [],
      mentioned_roles: [],
      mentions_all: false,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

// === NOTIFIKATIONER ===

export async function getNotifications(
  userId: string,
  limit: number = 20,
  offset: number = 0
): Promise<Notification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('recipient_id', userId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) throw error;
  return data || [];
}

export async function getUnreadNotificationCount(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('recipient_id', userId)
    .eq('is_read', false);

  if (error) throw error;
  return count || 0;
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', notificationId);

  if (error) throw error;
}

export async function markAllNotificationsAsRead(userId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('recipient_id', userId)
    .eq('is_read', false);

  if (error) throw error;
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', notificationId);

  if (error) throw error;
}

// === MENTIONS ===

export async function getMentionSuggestions(
  searchQuery: string,
  currentUserId: string
): Promise<MentionSuggestion[]> {
  const suggestions: MentionSuggestion[] = [];
  const query = searchQuery.toLowerCase();

  // Lägg till rollmentions som matchar
  if (query === '' || 'tekniker'.startsWith(query)) {
    const techCount = await getUserCountByRole('technician');
    suggestions.push({
      type: 'role',
      role: 'technician',
      displayName: '@tekniker',
      subtitle: `Alla tekniker (${techCount})`,
    });
  }

  if (query === '' || 'koordinator'.startsWith(query)) {
    const coordCount = await getUserCountByRole('koordinator');
    suggestions.push({
      type: 'role',
      role: 'koordinator',
      displayName: '@koordinator',
      subtitle: `Alla koordinatorer (${coordCount})`,
    });
  }

  if (query === '' || 'admin'.startsWith(query)) {
    const adminCount = await getUserCountByRole('admin');
    suggestions.push({
      type: 'role',
      role: 'admin',
      displayName: '@admin',
      subtitle: `Alla admins (${adminCount})`,
    });
  }

  if (query === '' || 'alla'.startsWith(query)) {
    const totalCount = await getTotalUserCount();
    suggestions.push({
      type: 'all',
      displayName: '@alla',
      subtitle: `Alla användare (${totalCount})`,
    });
  }

  // Sök efter användare - visa alltid (även utan söktext)
  const showAllUsers = query.length === 0;
  const users = await searchUsers(query, currentUserId, showAllUsers);
  for (const user of users) {
    suggestions.push({
      type: 'user',
      id: user.id,
      displayName: user.name,
      subtitle: getRoleDisplayName(user.role),
      avatarUrl: user.avatar_url,
    });
  }

  return suggestions;
}

async function searchUsers(
  query: string,
  excludeUserId: string,
  showAll: boolean = false
): Promise<{ id: string; name: string; role: string; avatar_url?: string }[]> {
  const results: { id: string; name: string; role: string; avatar_url?: string }[] = [];

  // Hämta ENDAST interna användare (admins, koordinatorer och tekniker)
  // Filtrerar bort kunder (role = 'customer')
  const { data: profiles, error } = await supabase
    .from('profiles')
    .select(`
      id,
      user_id,
      display_name,
      role,
      technician_id,
      technicians (
        id,
        name,
        role
      )
    `)
    .eq('is_active', true)
    .in('role', ['admin', 'koordinator', 'technician'])
    .neq('id', excludeUserId)
    .order('display_name');

  if (error) {
    console.error('Fel vid sökning efter användare:', error);
    return results;
  }

  // Lägg till användare
  if (profiles) {
    for (const profile of profiles) {
      // Hämta namn: display_name eller teknikerns namn
      const techData = profile.technicians as { id: string; name: string; role: string } | null;
      const displayName = profile.display_name || techData?.name || 'Okänd användare';

      // Filtrera på namn om query finns
      const queryLower = query.toLowerCase();
      if (query.length === 0 || displayName.toLowerCase().includes(queryLower)) {
        // Mappa tekniker-roll till profile-roll om den saknas
        let userRole = profile.role || 'technician';
        if (!profile.role && techData?.role) {
          if (techData.role === 'Admin') userRole = 'admin';
          else if (techData.role === 'Koordinator') userRole = 'koordinator';
          else userRole = 'technician';
        }

        results.push({
          id: profile.id, // profile.id är auth user id
          name: displayName,
          role: userRole,
        });
      }
    }
  }

  // Sortera efter namn (alfabetiskt) och begränsa antal resultat
  // Filtrera bort "Okänd användare" (admins utan display_name)
  const filteredResults = results.filter(r => r.name !== 'Okänd användare');
  filteredResults.sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  return filteredResults.slice(0, showAll ? 20 : 10);
}

async function getUserCountByRole(role: string): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('*', { count: 'exact', head: true })
    .eq('role', role);

  if (error) return 0;
  return count || 0;
}

async function getTotalUserCount(): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('*', { count: 'exact', head: true });

  if (error) return 0;
  return count || 0;
}

function getRoleDisplayName(role: string): string {
  const roleNames: Record<string, string> = {
    admin: 'Admin',
    koordinator: 'Koordinator',
    technician: 'Tekniker',
  };
  return roleNames[role] || role;
}

// === INTERNA HJÄLPFUNKTIONER ===

async function resolveNotificationRecipients(
  userIds: string[],
  roles: string[],
  mentionsAll: boolean,
  excludeUserId: string
): Promise<string[]> {
  const recipients = new Set<string>(userIds);

  if (mentionsAll) {
    // Hämta alla användare
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .neq('id', excludeUserId);

    data?.forEach(u => recipients.add(u.id));
  } else if (roles.length > 0) {
    // Hämta användare med specifika roller
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .in('role', roles)
      .neq('id', excludeUserId);

    data?.forEach(u => recipients.add(u.id));
  }

  // Ta bort avsändaren från mottagarlistan
  recipients.delete(excludeUserId);

  return [...recipients];
}

async function createNotificationsForMentions(
  comment: CaseComment,
  recipientIds: string[],
  senderName: string,
  caseTitle?: string
): Promise<void> {
  // RPC skapa_notis (typ mention): skapas bara om typen är aktiv för mottagaren,
  // e-post köas för den som valt det på Mitt konto. Avsändare = den inloggade.
  const svar = await Promise.all(recipientIds.map(recipientId =>
    supabase.rpc('skapa_notis', {
      p_type: 'mention',
      p_recipient_id: recipientId,
      p_title: `${senderName} nämnde dig`,
      p_preview: truncatePreview(comment.content),
      p_case_id: comment.case_id,
      p_case_type: comment.case_type,
      p_case_title: caseTitle || null,
      p_source_comment_id: comment.id,
    })
  ));

  const fel = svar.find(r => r.error);
  if (fel) {
    console.error('Fel vid skapande av notifikationer:', fel.error);
  }
}

// === BILAGOR ===

export async function uploadCommentAttachment(
  file: File,
  userId: string
): Promise<CommentAttachment> {
  const fileExt = file.name.split('.').pop();
  const fileName = `${userId}/${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;

  const { error: uploadError } = await supabase.storage
    .from('comment-attachments')
    .upload(fileName, file, {
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadError) throw uploadError;

  const { data: { publicUrl } } = supabase.storage
    .from('comment-attachments')
    .getPublicUrl(fileName);

  return {
    url: publicUrl,
    filename: file.name,
    mimetype: file.type,
    size: file.size,
    uploaded_at: new Date().toISOString(),
  };
}

export async function deleteCommentAttachment(url: string): Promise<void> {
  // Extrahera filnamnet från URL:en
  const urlParts = url.split('/');
  const fileName = urlParts.slice(-2).join('/');

  const { error } = await supabase.storage
    .from('comment-attachments')
    .remove([fileName]);

  if (error) throw error;
}

// === SÖKNING ===

export async function searchComments(
  query: string,
  limit: number = 20
): Promise<{ comments: CaseComment[]; totalCount: number }> {
  // Använd full-text search
  const { data, error, count } = await supabase
    .from('case_comments')
    .select('*', { count: 'exact' })
    .textSearch('content', query, { type: 'websearch', config: 'swedish' })
    .eq('is_system_comment', false)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;

  return {
    comments: data || [],
    totalCount: count || 0,
  };
}

// === REALTIME SUBSCRIPTIONS ===

export function subscribeToComments(
  caseId: string,
  caseType: CaseType,
  onInsert: (comment: CaseComment) => void,
  onUpdate: (comment: CaseComment) => void,
  onDelete: (commentId: string) => void
) {
  const channel = supabase
    .channel(`comments:${caseId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'case_comments',
        filter: `case_id=eq.${caseId}`,
      },
      (payload) => {
        if (payload.new.case_type === caseType) {
          onInsert(payload.new as CaseComment);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'case_comments',
        filter: `case_id=eq.${caseId}`,
      },
      (payload) => {
        if (payload.new.case_type === caseType) {
          onUpdate(payload.new as CaseComment);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'case_comments',
        filter: `case_id=eq.${caseId}`,
      },
      (payload) => {
        onDelete(payload.old.id);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export function subscribeToNotifications(
  userId: string,
  onNewNotification: (notification: Notification) => void,
  onUpdatedNotification?: (notification: Notification) => void
) {
  let channel: ReturnType<typeof supabase.channel> | null = null;
  let avslutad = false;

  // Realtidsanslutningen måste ha användarens token, annars ansluter kanalen
  // som anonym och RLS (recipient_id = auth.uid()) filtrerar bort varje
  // händelse. supabase-js 2.52 sätter inte token när sidan laddas med en
  // sparad inloggning (klicktest 2026-12-11: SUBSCRIBED men inga händelser).
  void (async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      await supabase.realtime.setAuth(data.session.access_token);
    }
    if (avslutad) return;
    channel = skapaNotisKanal(userId, onNewNotification, onUpdatedNotification);
  })();

  return () => {
    avslutad = true;
    if (channel) supabase.removeChannel(channel);
  };
}

function skapaNotisKanal(
  userId: string,
  onNewNotification: (notification: Notification) => void,
  onUpdatedNotification?: (notification: Notification) => void
) {
  // Unikt kanalnamn per prenumeration: klockan kan finnas flera gånger på
  // sidan, och samma namn gjorde att de störde ut varandra
  return supabase
    .channel(`notifications:${userId}:${Math.random().toString(36).slice(2, 10)}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`,
      },
      (payload) => {
        onNewNotification(payload.new as Notification);
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`,
      },
      (payload) => {
        onUpdatedNotification?.(payload.new as Notification);
      }
    )
    .subscribe();
}

// === LÄSBEKRÄFTELSER ===

export async function markCommentAsRead(
  commentId: string,
  userId: string
): Promise<void> {
  const { error } = await supabase
    .from('comment_read_receipts')
    .upsert(
      { comment_id: commentId, user_id: userId },
      { onConflict: 'comment_id,user_id' }
    );

  if (error) {
    console.error('Fel vid markering av kommentar som läst:', error);
  }
}

export async function getReadReceipts(
  commentId: string
): Promise<{ userId: string; userName: string; readAt: string }[]> {
  // Steg 1: Hämta läsbekräftelser
  const { data: receipts, error } = await supabase
    .from('comment_read_receipts')
    .select('user_id, read_at')
    .eq('comment_id', commentId);

  if (error) {
    console.error('Fel vid hämtning av läsbekräftelser:', error);
    return [];
  }

  if (!receipts || receipts.length === 0) {
    return [];
  }

  // Steg 2: Hämta användarnamn från profiles separat
  const userIds = receipts.map(r => r.user_id);
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, display_name, technician_id')
    .in('id', userIds);

  // Skapa en map för snabb lookup
  const profileMap = new Map<string, string>();

  if (profiles) {
    // Hämta technician-namn för de som har technician_id
    const technicianIds = profiles
      .filter(p => p.technician_id)
      .map(p => p.technician_id);

    let technicianMap = new Map<string, string>();
    if (technicianIds.length > 0) {
      const { data: technicians } = await supabase
        .from('technicians')
        .select('id, name')
        .in('id', technicianIds);

      if (technicians) {
        technicians.forEach(t => technicianMap.set(t.id, t.name));
      }
    }

    // Bygg profileMap med bästa tillgängliga namn
    profiles.forEach(p => {
      const techName = p.technician_id ? technicianMap.get(p.technician_id) : null;
      profileMap.set(p.id, p.display_name || techName || 'Okänd');
    });
  }

  return receipts.map((receipt) => ({
    userId: receipt.user_id,
    userName: profileMap.get(receipt.user_id) || 'Okänd',
    readAt: receipt.read_at,
  }));
}

export async function getReadCount(commentId: string): Promise<number> {
  const { count, error } = await supabase
    .from('comment_read_receipts')
    .select('*', { count: 'exact', head: true })
    .eq('comment_id', commentId);

  if (error) {
    console.error('Fel vid räkning av läsbekräftelser:', error);
    return 0;
  }

  return count || 0;
}

// === TICKET-STATUS ===

/**
 * Återaktiverar ticketen (trådens rotkommentar) när ett svar har skapats i den.
 * ENDAST denna ticket påverkas. Går via RPC:n reopen_ticket_on_reply (security definer),
 * eftersom RLS bara låter författaren uppdatera sin egen kommentar. Den som skrev svaret
 * återöppnar ticketen oavsett om hen skrev ticketen eller inte.
 *
 * @param replyId - ID för det nyss skapade svaret
 * @returns true om ticketen var löst och återöppnades
 */
async function reactivateTicketOnReply(replyId: string): Promise<boolean> {
  if (!replyId) return false;

  const { data, error } = await supabase.rpc('reopen_ticket_on_reply', {
    p_reply_id: replyId,
  });

  if (error) {
    console.error('Fel vid återaktivering av ticket:', error);
    throw new Error(
      `Svaret sparades men ticketen kunde inte återöppnas: ${error.message}`
    );
  }

  return data === true;
}

/**
 * Ändrar status på en kommentar/ticket via RPC:n set_case_comment_status.
 * Behörigheten prövas i databasen: författaren, den som är nämnd i ticketen (personligen,
 * via grupp eller @alla) samt admin och koordinator. resolved_at/resolved_by sätts av servern.
 * Kastar fel om ändringen nekades eller ingen rad ändrades, så att UI:t inte visar
 * en status som inte sparats.
 *
 * @param _resolvedBy - ignoreras, servern sätter resolved_by = inloggad användare
 */
export async function updateCommentStatus(
  commentId: string,
  status: 'open' | 'resolved',
  _resolvedBy?: string
): Promise<CaseComment> {
  void _resolvedBy; // behålls för anroparnas signatur, servern bestämmer resolved_by
  const { data, error } = await supabase.rpc('set_case_comment_status', {
    p_comment_id: commentId,
    p_status: status,
  });

  if (error) {
    console.error('Fel vid uppdatering av kommentarsstatus:', error);
    throw new Error(error.message || 'Kunde inte ändra status');
  }

  const row = data as CaseComment | null;
  if (!row || row.id !== commentId || row.status !== status) {
    throw new Error('Statusen sparades inte. Ladda om sidan och försök igen.');
  }

  return row;
}

// === LEGACY TICKETS (GAMMAL MODELL - BEHÅLLS FÖR BAKÅTKOMPATIBILITET) ===
// OBS: Använd nya Ticket-typen från types/communication.ts för ny kod

export interface LegacyTicket {
  comment: CaseComment;
  case_id: string;
  case_type: CaseType;
  case_title: string;
  kontaktperson: string | null;
  adress: string | null;
  skadedjur: string | null;
}

// Hjälpfunktion för att formatera adress från JSON eller sträng
function formatAddress(adress: any): string | null {
  if (!adress) return null;

  // Om det är en sträng, försök parsa JSON
  if (typeof adress === 'string') {
    try {
      const parsed = JSON.parse(adress);
      if (parsed.formatted_address) return parsed.formatted_address;
      if (parsed.address) return parsed.address;
      // Om det inte är JSON, returnera strängen direkt
      return adress;
    } catch {
      // Inte JSON, returnera direkt
      return adress;
    }
  }

  // Om det är ett objekt
  if (typeof adress === 'object') {
    if (adress.formatted_address) return adress.formatted_address;
    if (adress.address) return adress.address;
    // Försök bygga adress från komponenter
    const parts = [];
    if (adress.street) parts.push(adress.street);
    if (adress.city) parts.push(adress.city);
    if (adress.postal_code) parts.push(adress.postal_code);
    if (parts.length > 0) return parts.join(', ');
  }

  return null;
}

export type TicketDirection = 'incoming' | 'outgoing' | 'all';

export interface TicketFilter {
  status?: ('open' | 'resolved')[];
  searchQuery?: string;
  dateFrom?: string;
  dateTo?: string;
  technicianId?: string; // För tekniker: filtrera på deras ärenden
  direction?: TicketDirection; // incoming = nämnda mig, outgoing = jag nämnde
  currentUserId?: string; // För direction-filtrering
}

export interface LegacyTicketStats {
  open: number;
  resolved: number;
}

// =============================================================================
// PER-MENTION SPÅRNING - Hjälpfunktioner
// =============================================================================

interface MentionQuestion {
  commentId: string;
  caseId: string;
  caseType: string;
  askerId: string;        // Vem som ställde frågan
  mentionedUserId: string; // Vem som blev nämnd
  mentionedUserName: string; // Namn på den nämnda personen
  askedAt: string;        // När frågan ställdes
  isAnswered: boolean;    // Har den nämnda personen svarat?
}

/**
 * Analyserar kommentarer och bygger en lista av "frågor" (mentions) och om de är besvarade.
 *
 * En fråga anses besvarad när den nämnda personen skriver en kommentar
 * EFTER mention-kommentaren i samma ärende.
 */
function analyzeMentionQuestions(comments: any[]): MentionQuestion[] {
  const questions: MentionQuestion[] = [];

  // Sortera kommentarer efter tid (äldst först) för att kunna spåra svar
  const sortedComments = [...comments].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  // Bygg en map av vilka kommentarer varje användare har skrivit per ärende
  // Key: `${caseId}:${caseType}:${userId}`, Value: array av timestamps
  const userCommentsPerCase = new Map<string, string[]>();

  for (const comment of sortedComments) {
    const key = `${comment.case_id}:${comment.case_type}:${comment.author_id}`;
    const existing = userCommentsPerCase.get(key) || [];
    existing.push(comment.created_at);
    userCommentsPerCase.set(key, existing);
  }

  // Gå igenom alla kommentarer och skapa "frågor" för varje mention
  for (const comment of sortedComments) {
    const mentionedUserIds = comment.mentioned_user_ids || [];
    const mentionedUserNames = comment.mentioned_user_names || [];

    for (let i = 0; i < mentionedUserIds.length; i++) {
      const mentionedUserId = mentionedUserIds[i];
      // Hämta namn från mentioned_user_names array (samma index)
      const mentionedUserName = mentionedUserNames[i] || 'Okänd';

      // Skippa om man nämner sig själv
      if (mentionedUserId === comment.author_id) continue;

      // Kolla om den nämnda personen har skrivit en kommentar EFTER denna
      const mentionedUserKey = `${comment.case_id}:${comment.case_type}:${mentionedUserId}`;
      const mentionedUserComments = userCommentsPerCase.get(mentionedUserKey) || [];

      const isAnswered = mentionedUserComments.some(
        timestamp => new Date(timestamp) > new Date(comment.created_at)
      );

      questions.push({
        commentId: comment.id,
        caseId: comment.case_id,
        caseType: comment.case_type,
        askerId: comment.author_id,
        mentionedUserId,
        mentionedUserName,
        askedAt: comment.created_at,
        isAnswered,
      });
    }
  }

  return questions;
}

/**
 * Hitta obesvarade frågor riktade till en specifik användare (incoming)
 */
function getUnansweredQuestionsForUser(questions: MentionQuestion[], userId: string): MentionQuestion[] {
  return questions.filter(q => q.mentionedUserId === userId && !q.isAnswered);
}

/**
 * Hitta obesvarade frågor som en användare har ställt (outgoing)
 */
function getUnansweredQuestionsFromUser(questions: MentionQuestion[], userId: string): MentionQuestion[] {
  return questions.filter(q => q.askerId === userId && !q.isAnswered);
}

// =============================================================================
// getTickets - Med per-mention spårning
// =============================================================================

export async function getTickets(
  filter: TicketFilter,
  limit: number = 50,
  offset: number = 0
): Promise<{ tickets: LegacyTicket[]; totalCount: number }> {
  // PER-MENTION LOGIK:
  // - Incoming: Obesvarade frågor riktade till MIG (jag är nämnd och har inte svarat)
  // - Outgoing: Obesvarade frågor JAG har ställt (jag nämnde någon som inte svarat)
  // - All: Alla ärenden där jag är involverad (nämnd eller författare)

  // Om vi har currentUserId måste vi alltid filtrera på klient-sidan
  // (för att filtrera baserat på mentioned_user_ids array)
  const needsClientSideFilter = !!filter.currentUserId;

  // Bygg grundquery för kommentarer
  let query = supabase
    .from('case_comments')
    .select('*', { count: 'exact' })
    .eq('is_system_comment', false);

  // Filtrera på status
  if (filter.status && filter.status.length > 0) {
    query = query.in('status', filter.status);
  }

  // Sök i innehåll
  if (filter.searchQuery && filter.searchQuery.trim()) {
    query = query.ilike('content', `%${filter.searchQuery.trim()}%`);
  }

  // Datumfilter
  if (filter.dateFrom) {
    query = query.gte('created_at', filter.dateFrom);
  }
  if (filter.dateTo) {
    query = query.lte('created_at', filter.dateTo);
  }

  // Om vi behöver klient-filtrering, hämta alla först
  // Annars paginera direkt i SQL
  if (needsClientSideFilter) {
    query = query.order('created_at', { ascending: false });
  } else {
    query = query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);
  }

  const { data: comments, error, count } = await query;

  if (error) {
    // PGRST103 = "Requested range not satisfiable" - detta händer när offset > antal rader
    // Returnera tom lista istället för att kasta fel
    if (error.code === 'PGRST103') {
      console.log('Offset beyond available rows, returning empty list');
      return { tickets: [], totalCount: count || 0 };
    }
    console.error('Fel vid hämtning av tickets:', error);
    throw error;
  }

  if (!comments || comments.length === 0) {
    return { tickets: [], totalCount: count || 0 };
  }

  let filteredComments = comments;
  let actualTotalCount = count || 0; // Startvärde från Supabase

  // Applicera klient-side filtrering om vi har currentUserId
  if (needsClientSideFilter && filter.currentUserId) {
    const userId = filter.currentUserId;

    // Analysera alla mentions och vilka som är besvarade
    const questions = analyzeMentionQuestions(comments);

    if (filter.direction === 'incoming') {
      // Incoming: Visa kommentarer där JAG är nämnd och INTE har svarat
      const unansweredForMe = getUnansweredQuestionsForUser(questions, userId);
      const incomingCommentIds = new Set(unansweredForMe.map(q => q.commentId));

      // Filtrera till dessa kommentarer, ta den senaste per ärende
      const seenCases = new Set<string>();
      filteredComments = comments.filter(comment => {
        if (!incomingCommentIds.has(comment.id)) return false;
        const caseKey = `${comment.case_id}:${comment.case_type}`;
        if (seenCases.has(caseKey)) return false;
        seenCases.add(caseKey);
        return true;
      });

    } else if (filter.direction === 'outgoing') {
      // Outgoing: Visa kommentarer där JAG nämnde någon som INTE har svarat
      const unansweredFromMe = getUnansweredQuestionsFromUser(questions, userId);
      const outgoingCommentIds = new Set(unansweredFromMe.map(q => q.commentId));

      // Filtrera till dessa kommentarer, ta den senaste per ärende
      const seenCases = new Set<string>();
      filteredComments = comments.filter(comment => {
        if (!outgoingCommentIds.has(comment.id)) return false;
        const caseKey = `${comment.case_id}:${comment.case_type}`;
        if (seenCases.has(caseKey)) return false;
        seenCases.add(caseKey);
        return true;
      });

    } else {
      // "all" direction: Visa alla ärenden där användaren är involverad
      // (nämnd i mentioned_user_ids ELLER är author_id)
      // Deduplicera per ärende - visa den senaste kommentaren per ärende
      const seenCases = new Set<string>();
      filteredComments = comments.filter(comment => {
        // Kolla om användaren är involverad i denna kommentar
        const isMentioned = comment.mentioned_user_ids?.includes(userId);
        const isAuthor = comment.author_id === userId;

        if (!isMentioned && !isAuthor) return false;

        // Visa bara en ticket per ärende (den senaste)
        const caseKey = `${comment.case_id}:${comment.case_type}`;
        if (seenCases.has(caseKey)) return false;
        seenCases.add(caseKey);

        return true;
      });
    }

    // Spara det faktiska antalet EFTER direction-filtrering men FÖRE paginering
    actualTotalCount = filteredComments.length;

    // Applicera paginering efter filtrering
    filteredComments = filteredComments.slice(offset, offset + limit);
  }

  // Hämta ärendeinformation för varje kommentar
  const caseIds = [...new Set(filteredComments.map(c => c.case_id))];
  const tickets: LegacyTicket[] = [];

  // Hämta private cases
  const { data: privateCases } = await supabase
    .from('private_cases')
    .select('id, title, kontaktperson, adress, skadedjur')
    .in('id', caseIds);

  // Hämta business cases
  const { data: businessCases } = await supabase
    .from('business_cases')
    .select('id, title, kontaktperson, adress, skadedjur')
    .in('id', caseIds);

  // Skapa lookup maps
  const privateCaseMap = new Map(privateCases?.map(c => [c.id, c]) || []);
  const businessCaseMap = new Map(businessCases?.map(c => [c.id, c]) || []);

  // Bygg tickets från filtrerade kommentarer
  for (const comment of filteredComments) {
    let caseData: { title: string; kontaktperson: string | null; adress: any; skadedjur: string | null } | null = null;

    if (comment.case_type === 'private') {
      caseData = privateCaseMap.get(comment.case_id) || null;
    } else if (comment.case_type === 'business') {
      caseData = businessCaseMap.get(comment.case_id) || null;
    }

    tickets.push({
      comment: comment as CaseComment,
      case_id: comment.case_id,
      case_type: comment.case_type as CaseType,
      case_title: caseData?.title || 'Okänt ärende',
      kontaktperson: caseData?.kontaktperson || null,
      adress: formatAddress(caseData?.adress),
      skadedjur: caseData?.skadedjur || null,
    });
  }

  return {
    tickets,
    totalCount: actualTotalCount,
  };
}

export async function getTicketStats(userId?: string): Promise<LegacyTicketStats> {
  // Om ingen userId, räkna ALLA tickets (för admin/koordinator-översikt)
  if (!userId) {
    const buildQuery = (status: string) => {
      return supabase
        .from('case_comments')
        .select('*', { count: 'exact', head: true })
        .eq('is_system_comment', false)
        .eq('status', status);
    };

    const [openRes, resolvedRes] = await Promise.all([
      buildQuery('open'),
      buildQuery('resolved')
        .gte('resolved_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
    ]);

    return {
      open: openRes.count || 0,
      resolved: resolvedRes.count || 0,
    };
  }

  // Med userId: räkna endast UNIKA ÄRENDEN där användaren är involverad
  // (nämnd i mentioned_user_ids ELLER är author_id)
  // Deduplicera per ärende - ett ärende räknas bara en gång oavsett antal kommentarer
  const { data: allComments } = await supabase
    .from('case_comments')
    .select('id, case_id, case_type, status, author_id, mentioned_user_ids, resolved_at, created_at')
    .eq('is_system_comment', false)
    .order('created_at', { ascending: false });

  if (!allComments || allComments.length === 0) {
    return { open: 0, resolved: 0 };
  }

  // Filtrera till kommentarer där användaren är involverad
  const userComments = allComments.filter(comment => {
    const isMentioned = comment.mentioned_user_ids?.includes(userId);
    const isAuthor = comment.author_id === userId;
    return isMentioned || isAuthor;
  });

  // Gruppera per ärende och ta den senaste kommentarens status
  // Ett ärende kan bara ha EN status (baserat på senaste kommentaren)
  const caseStatusMap = new Map<string, { status: string; resolved_at: string | null }>();

  for (const comment of userComments) {
    const caseKey = `${comment.case_id}:${comment.case_type}`;

    // Eftersom kommentarer är sorterade med senaste först,
    // tar vi bara den första (senaste) för varje ärende
    if (!caseStatusMap.has(caseKey)) {
      caseStatusMap.set(caseKey, {
        status: comment.status,
        resolved_at: comment.resolved_at
      });
    }
  }

  // Räkna unika ärenden per status
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const stats = {
    open: 0,
    resolved: 0,
  };

  for (const [, caseData] of caseStatusMap) {
    switch (caseData.status) {
      case 'open':
        stats.open++;
        break;
      case 'resolved':
        // Resolved räknas bara om den är från senaste 30 dagarna
        if (caseData.resolved_at && new Date(caseData.resolved_at) >= thirtyDaysAgo) {
          stats.resolved++;
        }
        break;
    }
  }

  return stats;
}

// Direction-baserad statistik med per-mention spårning
export interface DirectionStats {
  incoming: number;  // Antal obesvarade frågor riktade till mig
  outgoing: number;  // Antal obesvarade frågor jag har ställt
  all: number;       // Totalt antal aktiva ärenden
}

export async function getDirectionStats(userId: string): Promise<DirectionStats> {
  // PER-MENTION LOGIK:
  // - Incoming: Antal ÄRENDEN där jag har obesvarade frågor riktade till mig
  // - Outgoing: Antal ÄRENDEN där jag har obesvarade frågor jag ställt

  // Hämta alla icke-resolved kommentarer
  const { data: allComments } = await supabase
    .from('case_comments')
    .select('id, case_id, case_type, author_id, mentioned_user_ids, created_at')
    .eq('is_system_comment', false)
    .neq('status', 'resolved')
    .order('created_at', { ascending: false });

  if (!allComments || allComments.length === 0) {
    return { incoming: 0, outgoing: 0, all: 0 };
  }

  // Analysera alla mentions
  const questions = analyzeMentionQuestions(allComments);

  // Incoming: Unika ärenden där jag har obesvarade frågor riktade till mig
  const unansweredForMe = getUnansweredQuestionsForUser(questions, userId);
  const incomingCases = new Set(unansweredForMe.map(q => `${q.caseId}:${q.caseType}`));

  // Outgoing: Unika ärenden där jag har obesvarade frågor jag ställt
  const unansweredFromMe = getUnansweredQuestionsFromUser(questions, userId);
  const outgoingCases = new Set(unansweredFromMe.map(q => `${q.caseId}:${q.caseType}`));

  // Totalt antal aktiva ärenden (unika ärenden med icke-resolved kommentarer)
  const allCases = new Set(allComments.map(c => `${c.case_id}:${c.case_type}`));

  return {
    incoming: incomingCases.size,
    outgoing: outgoingCases.size,
    all: allCases.size,
  };
}

// =============================================================================
// HÄNDELSE-BASERAD MODELL (Case Events)
// =============================================================================

export type CaseEventType = 'mention' | 'reply' | 'comment' | 'status_change' | 'assignment';

export interface CaseEvent {
  id: string;
  case_id: string;
  case_type: CaseType;
  actor_id: string;
  actor_name: string;
  event_type: CaseEventType;
  source_comment_id: string | null;
  parent_comment_id: string | null;
  target_user_ids: string[];
  preview: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CaseWithEvents {
  case_id: string;
  case_type: CaseType;
  case_title: string;
  kontaktperson: string | null;
  adress: string | null;
  skadedjur: string | null;
  status: CommentStatus;
  events: CaseEvent[];
  unread_count: number;
  latest_event_at: string;
  // Kategoriserade händelser
  unanswered_mentions: number;  // Obesvarade frågor till mig
  replies_to_my_questions: number;  // Antal besvarade frågor jag ställt
  new_comments: number;  // Nya kommentarer
  // Multi-mention tracking - för att visa "X av Y har svarat"
  outgoing_questions_total: number;  // Totalt antal personer jag har frågat
  outgoing_questions_answered: number;  // Antal som har svarat
  outgoing_questions_pending_names: string[];  // Namn på de som inte svarat ännu
}

export interface CaseEventsFilter {
  userId: string;
  eventTypes?: CaseEventType[];
  unreadOnly?: boolean;
  caseId?: string;
  caseType?: CaseType;
}

/**
 * Hämtar ärenden grupperade med händelser för en användare
 * Ersätter getTickets med ärende-centrerad vy
 *
 * @param includeArchived - Om true, visa ENDAST arkiverade (resolved) ärenden
 *                          Om false (default), visa endast aktiva ärenden
 */
export async function getCasesWithEvents(
  userId: string,
  limit: number = 50,
  offset: number = 0,
  includeArchived: boolean = false
): Promise<{ cases: CaseWithEvents[]; totalCount: number }> {
  // Hämta alla kommentarer där användaren är involverad
  const { data: allComments } = await supabase
    .from('case_comments')
    .select(`
      id, case_id, case_type, content, status, author_id, author_name,
      mentioned_user_ids, mentioned_user_names, parent_comment_id,
      created_at, resolved_at
    `)
    .eq('is_system_comment', false)
    .order('created_at', { ascending: false });

  if (!allComments || allComments.length === 0) {
    return { cases: [], totalCount: 0 };
  }

  // Hämta alla läskvitton för användaren (för att avgöra vad som är "nytt")
  const { data: readReceipts } = await supabase
    .from('comment_read_receipts')
    .select('comment_id')
    .eq('user_id', userId);

  const readCommentIds = new Set(readReceipts?.map(r => r.comment_id) || []);

  // Filtrera till kommentarer där användaren är involverad
  const userComments = allComments.filter(comment => {
    const isMentioned = comment.mentioned_user_ids?.includes(userId);
    const isAuthor = comment.author_id === userId;
    return isMentioned || isAuthor;
  });

  if (userComments.length === 0) {
    return { cases: [], totalCount: 0 };
  }

  // Gruppera kommentarer per ärende
  const caseMap = new Map<string, {
    comments: typeof userComments;
    latestAt: string;
  }>();

  for (const comment of userComments) {
    const caseKey = `${comment.case_id}:${comment.case_type}`;
    const existing = caseMap.get(caseKey);

    if (existing) {
      existing.comments.push(comment);
      if (comment.created_at > existing.latestAt) {
        existing.latestAt = comment.created_at;
      }
    } else {
      caseMap.set(caseKey, {
        comments: [comment],
        latestAt: comment.created_at
      });
    }
  }

  // Sortera ärenden efter senaste aktivitet
  const sortedCases = Array.from(caseMap.entries())
    .sort((a, b) => new Date(b[1].latestAt).getTime() - new Date(a[1].latestAt).getTime());

  // Filtrera baserat på archived-status
  // Ett ärende anses "resolved" om den senaste kommentaren (från ALLA kommentarer) har status 'resolved'
  const filteredCases = sortedCases.filter(([caseKey]) => {
    const [caseId, caseType] = caseKey.split(':');

    // Hitta den senaste kommentaren i ärendet (från alla kommentarer, inte bara användarens)
    const latestCommentInCase = allComments
      .filter(c => c.case_id === caseId && c.case_type === caseType)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

    const isResolved = latestCommentInCase?.status === 'resolved';

    // includeArchived=true → visa ENDAST resolved
    // includeArchived=false → visa ENDAST aktiva (ej resolved)
    return includeArchived ? isResolved : !isResolved;
  });

  const totalCount = filteredCases.length;

  // Applicera paginering
  const paginatedCases = filteredCases.slice(offset, offset + limit);

  // Hämta ärendeinfo från alla tre ärendetabeller
  const caseIds = paginatedCases.map(([key]) => key.split(':')[0]);

  const [privateCasesResult, businessCasesResult, contractCasesResult] = await Promise.all([
    supabase
      .from('private_cases')
      .select('id, title, kontaktperson, adress, skadedjur')
      .in('id', caseIds),
    supabase
      .from('business_cases')
      .select('id, title, kontaktperson, adress, skadedjur')
      .in('id', caseIds),
    // Avtalskunder lagras i 'cases'-tabellen med annan kolumnstruktur
    supabase
      .from('cases')
      .select('id, title, contact_person, address, pest_type')
      .in('id', caseIds)
  ]);

  const privateCaseMap = new Map(privateCasesResult.data?.map(c => [c.id, c]) || []);
  const businessCaseMap = new Map(businessCasesResult.data?.map(c => [c.id, c]) || []);
  // Mappa contract cases till samma format som private/business
  const contractCaseMap = new Map(contractCasesResult.data?.map(c => [c.id, {
    id: c.id,
    title: c.title,
    kontaktperson: c.contact_person,
    adress: c.address, // Detta är JSONB, formatAddress hanterar det
    skadedjur: c.pest_type
  }]) || []);

  // Analysera mentions för att hitta obesvarade frågor
  const questions = analyzeMentionQuestions(allComments);
  const unansweredForMe = getUnansweredQuestionsForUser(questions, userId);
  // Alla frågor jag ställt (för multi-mention tracking)
  const allQuestionsFromMe = questions.filter(q => q.askerId === userId);

  // Bygg CaseWithEvents - filtrera bort ärenden som inte finns längre (raderade)
  const cases: CaseWithEvents[] = paginatedCases
    .map(([caseKey, caseData]) => {
      const [caseId, caseType] = caseKey.split(':') as [string, CaseType];

      // Hämta ärendeinfo från rätt tabell baserat på case_type
      let caseInfo;
      if (caseType === 'private') {
        caseInfo = privateCaseMap.get(caseId);
      } else if (caseType === 'business') {
        caseInfo = businessCaseMap.get(caseId);
      } else if (caseType === 'contract') {
        caseInfo = contractCaseMap.get(caseId);
      }

      // Om ärendet inte finns (raderat), returnera null så vi kan filtrera bort det
      if (!caseInfo) {
        return null;
      }

    // Räkna händelser
    const unansweredMentionsForCase = unansweredForMe.filter(
      q => q.caseId === caseId && q.caseType === caseType
    ).length;

    // Multi-mention tracking: Alla frågor jag ställt i detta ärende
    const myQuestionsInCase = allQuestionsFromMe.filter(
      q => q.caseId === caseId && q.caseType === caseType
    );
    const totalMentioned = myQuestionsInCase.length;
    const answeredCount = myQuestionsInCase.filter(q => q.isAnswered).length;
    const pendingNames = myQuestionsInCase
      .filter(q => !q.isAnswered)
      .map(q => q.mentionedUserName);

    // replies_to_my_questions = antal besvarade (för bakåtkompatibilitet)
    const repliesForCase = answeredCount;

    // FÖRBÄTTRING B3: Hämta ALLA kommentarer i ärendet (inte bara användarens)
    // för att visa fullständig historik i "Senaste händelser"
    const allCommentsInCase = allComments.filter(
      c => c.case_id === caseId && c.case_type === caseType
    ).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    // NY LOGIK: Nya kommentarer = kommentarer som jag inte har läst ännu
    // Använder comment_read_receipts för att avgöra vad som är läst
    const newCommentsCount = allCommentsInCase.filter(c => {
      // Inte skriven av mig (egna kommentarer är aldrig "nya")
      if (c.author_id === userId) return false;

      // Inte redan läst av mig
      if (readCommentIds.has(c.id)) return false;

      return true;
    }).length;

    // Senaste kommentarens status (från alla kommentarer i ärendet)
    const latestComment = allCommentsInCase[0];

    // Konvertera kommentarer till events - nu med ALLA kommentarer i ärendet
    const events: CaseEvent[] = allCommentsInCase.slice(0, 5).map(comment => ({
      id: comment.id,
      case_id: comment.case_id,
      case_type: comment.case_type as CaseType,
      actor_id: comment.author_id,
      actor_name: comment.author_name,
      event_type: determineEventType(comment, userId),
      source_comment_id: comment.id,
      parent_comment_id: comment.parent_comment_id,
      target_user_ids: comment.mentioned_user_ids || [],
      preview: truncatePreview(comment.content, 100),
      metadata: {},
      created_at: comment.created_at
    }));

      return {
        case_id: caseId,
        case_type: caseType,
        case_title: caseInfo.title || 'Namnlöst ärende',
        kontaktperson: caseInfo.kontaktperson || null,
        adress: formatAddress(caseInfo.adress),
        skadedjur: caseInfo.skadedjur || null,
        status: (latestComment?.status || 'open') as CommentStatus,
        events,
        unread_count: allCommentsInCase.length,
        latest_event_at: caseData.latestAt,
        unanswered_mentions: unansweredMentionsForCase,
        replies_to_my_questions: repliesForCase,
        new_comments: newCommentsCount,
        // Multi-mention tracking
        outgoing_questions_total: totalMentioned,
        outgoing_questions_answered: answeredCount,
        outgoing_questions_pending_names: pendingNames
      };
    })
    .filter((c): c is CaseWithEvents => c !== null); // Filtrera bort raderade ärenden

  // Justera totalCount för att exkludera raderade ärenden
  const actualCount = totalCount - (paginatedCases.length - cases.length);
  return { cases, totalCount: actualCount };
}

// =============================================================================
// TICKET-CENTRERAD MODELL
// =============================================================================

/**
 * Hämtar tickets (root-kommentarer) med svar för en användare
 * En ticket = en root-kommentar (parent_comment_id IS NULL)
 *
 * SKILLNAD MOT getCasesWithEvents:
 * - getCasesWithEvents grupperar på ärende (case_id) - ett kort per ärende
 * - getTicketsWithEvents grupperar på root-kommentar - ett kort per ticket
 *
 * @param includeArchived - Om true, visa ENDAST arkiverade (resolved) tickets
 *                          Om false (default), visa endast aktiva tickets
 */
export async function getTicketsWithEvents(
  userId: string,
  limit: number = 50,
  offset: number = 0,
  includeArchived: boolean = false,
  /** Rollerna användaren hör till, så att gruppnämningar räknas in (3.89.0) */
  roles: string[] = []
): Promise<{ tickets: Ticket[]; totalCount: number }> {
  // ÄLDRE: sidan Tickets använder getInboxThreads, som filtrerar i frågan.
  // Hämta ALLA kommentarer (vi behöver både roots och replies)
  const { data: allComments, error: commentsError } = await supabase
    .from('case_comments')
    .select('*')
    .eq('is_system_comment', false)
    .order('created_at', { ascending: false });

  if (commentsError || !allComments || allComments.length === 0) {
    return { tickets: [], totalCount: 0 };
  }

  // Hämta läskvitton för användaren
  const { data: readReceipts } = await supabase
    .from('comment_read_receipts')
    .select('comment_id')
    .eq('user_id', userId);

  const readCommentIds = new Set(readReceipts?.map(r => r.comment_id) || []);

  // Separera root-kommentarer (tickets) och replies
  const rootComments = allComments.filter(c => !c.parent_comment_id);
  const replyComments = allComments.filter(c => c.parent_comment_id);

  // Skapa en map för snabb lookup av kommentarer via id
  const commentsById = new Map<string, typeof allComments[0]>();
  for (const comment of allComments) {
    commentsById.set(comment.id, comment);
  }

  // Hitta root-id för en kommentar genom att följa parent-kedjan uppåt
  // (hanterar nästade svar på godtyckligt djup)
  const findRootId = (commentId: string): string | null => {
    const comment = commentsById.get(commentId);
    if (!comment) return null;
    if (!comment.parent_comment_id) return comment.id; // Detta ÄR root
    return findRootId(comment.parent_comment_id);
  };

  // Bygg en map: root_id -> ALLA replies (inklusive nästade svar)
  const repliesMap = new Map<string, typeof replyComments>();
  for (const reply of replyComments) {
    // Hitta den faktiska root-kommentaren, inte bara direkt parent
    const rootId = findRootId(reply.parent_comment_id!);
    if (!rootId) continue; // Orphan-kommentar, hoppa över

    const existing = repliesMap.get(rootId) || [];
    existing.push(reply);
    repliesMap.set(rootId, existing);
  }

  // Filtrera till tickets där användaren är involverad
  // En användare är involverad om:
  // 1. De är author av root-kommentaren
  // 2. De är nämnda i root-kommentaren
  // 3. De är author av ett reply
  // 4. De är nämnda i ett reply
  // 5. De är nämnda via en grupp de hör till (mentioned_roles) eller via @alla
  const rollSet = new Set(roles);
  const namndViaGrupp = (c: { mentions_all?: boolean | null; mentioned_roles?: string[] | null }) =>
    !!c.mentions_all || (c.mentioned_roles || []).some(r => rollSet.has(r));
  const relevantTickets = rootComments.filter(root => {
    const rootId = root.id;
    const replies = repliesMap.get(rootId) || [];

    // Kolla root
    if (root.author_id === userId) return true;
    if (root.mentioned_user_ids?.includes(userId)) return true;
    if (namndViaGrupp(root)) return true;

    // Kolla replies
    for (const reply of replies) {
      if (reply.author_id === userId) return true;
      if (reply.mentioned_user_ids?.includes(userId)) return true;
      if (namndViaGrupp(reply)) return true;
    }

    return false;
  });

  if (relevantTickets.length === 0) {
    return { tickets: [], totalCount: 0 };
  }

  // Filtrera baserat på archived-status (root.status)
  const filteredTickets = relevantTickets.filter(root => {
    const isResolved = root.status === 'resolved';
    return includeArchived ? isResolved : !isResolved;
  });

  // Sortera efter senaste aktivitet (root eller reply)
  const sortedTickets = filteredTickets.sort((a, b) => {
    const repliesA = repliesMap.get(a.id) || [];
    const repliesB = repliesMap.get(b.id) || [];

    const latestA = repliesA.length > 0
      ? Math.max(new Date(a.created_at).getTime(), ...repliesA.map(r => new Date(r.created_at).getTime()))
      : new Date(a.created_at).getTime();
    const latestB = repliesB.length > 0
      ? Math.max(new Date(b.created_at).getTime(), ...repliesB.map(r => new Date(r.created_at).getTime()))
      : new Date(b.created_at).getTime();

    return latestB - latestA; // Nyaste först
  });

  const totalCount = sortedTickets.length;

  // Applicera paginering
  const paginatedTickets = sortedTickets.slice(offset, offset + limit);

  // Hämta ärendeinfo för alla relevanta ärenden
  const caseIds = [...new Set(paginatedTickets.map(t => t.case_id))];

  const [privateCasesResult, businessCasesResult, contractCasesResult] = await Promise.all([
    supabase
      .from('private_cases')
      .select('id, title, kontaktperson, adress, skadedjur')
      .in('id', caseIds),
    supabase
      .from('business_cases')
      .select('id, title, kontaktperson, adress, skadedjur')
      .in('id', caseIds),
    supabase
      .from('cases')
      .select('id, title, contact_person, address, pest_type')
      .in('id', caseIds)
  ]);

  const privateCaseMap = new Map(privateCasesResult.data?.map(c => [c.id, c]) || []);
  const businessCaseMap = new Map(businessCasesResult.data?.map(c => [c.id, c]) || []);
  const contractCaseMap = new Map(contractCasesResult.data?.map(c => [c.id, {
    id: c.id,
    title: c.title,
    kontaktperson: c.contact_person,
    adress: c.address,
    skadedjur: c.pest_type
  }]) || []);

  // Bygg tickets
  const tickets: Ticket[] = paginatedTickets
    .map(root => {
      const caseType = root.case_type as CaseType;
      const caseId = root.case_id;

      // Hämta ärendeinfo
      let caseInfo;
      if (caseType === 'private') {
        caseInfo = privateCaseMap.get(caseId);
      } else if (caseType === 'business') {
        caseInfo = businessCaseMap.get(caseId);
      } else if (caseType === 'contract') {
        caseInfo = contractCaseMap.get(caseId);
      }

      // Om ärendet inte finns (raderat), returnera null
      if (!caseInfo) {
        return null;
      }

      const replies = repliesMap.get(root.id) || [];
      const sortedReplies = replies.sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );

      // Beräkna senaste aktivitet
      const latestActivityAt = sortedReplies.length > 0
        ? sortedReplies[sortedReplies.length - 1].created_at
        : root.created_at;

      // Analysera mentions PER TICKET
      // En fråga är besvarad om den nämnda personen har skrivit ETT svar
      const allTicketComments = [root, ...sortedReplies];

      // Obesvarade mentions TILL mig i denna ticket
      const unansweredMentionsToMe = countUnansweredMentionsInTicket(
        root,
        sortedReplies,
        userId
      );

      // Frågor JAG ställt i denna ticket
      const { total, answered, pendingNames } = countOutgoingQuestionsInTicket(
        root,
        sortedReplies,
        userId
      );

      // Olästa kommentarer (inte skrivna av mig, inte lästa)
      const unreadCount = allTicketComments.filter(c => {
        if (c.author_id === userId) return false;
        if (readCommentIds.has(c.id)) return false;
        return true;
      }).length;

      // Räkna olästa svar på MINA kommentarer (utan @mention till mig)
      // Detta fångar svar-på-svar som inte explicit nämner användaren
      const repliesToMyComments = sortedReplies.filter(reply => {
        // Skippa om jag skrev svaret själv
        if (reply.author_id === userId) return false;
        // Skippa om jag redan läst det
        if (readCommentIds.has(reply.id)) return false;
        // Skippa om jag är @nämnd (räknas redan i unanswered_mentions)
        if (reply.mentioned_user_ids?.includes(userId)) return false;

        // Kolla om detta är ett svar på MIN kommentar
        const parentComment = commentsById.get(reply.parent_comment_id || '');
        if (!parentComment) return false;

        return parentComment.author_id === userId;
      }).length;

      // Konvertera root till CaseComment-typ
      const rootComment: CaseComment = {
        ...root,
        case_type: caseType,
        author_role: root.author_role as AuthorRole,
        attachments: root.attachments || [],
        mentioned_user_ids: root.mentioned_user_ids || [],
        mentioned_user_names: root.mentioned_user_names || [],
        mentioned_roles: root.mentioned_roles || [],
        mentions_all: root.mentions_all || false,
        is_system_comment: root.is_system_comment || false,
        system_event_type: root.system_event_type || null,
        is_edited: root.is_edited || false,
        edited_at: root.edited_at || null,
        parent_comment_id: root.parent_comment_id || null,
        depth: root.depth || 0,
        reply_count: sortedReplies.length,
        status: root.status as CommentStatus,
        resolved_at: root.resolved_at || null,
        resolved_by: root.resolved_by || null
      };

      // Konvertera replies
      const repliesAsComments: CaseComment[] = sortedReplies.map(r => ({
        ...r,
        case_type: r.case_type as CaseType,
        author_role: r.author_role as AuthorRole,
        attachments: r.attachments || [],
        mentioned_user_ids: r.mentioned_user_ids || [],
        mentioned_user_names: r.mentioned_user_names || [],
        mentioned_roles: r.mentioned_roles || [],
        mentions_all: r.mentions_all || false,
        is_system_comment: r.is_system_comment || false,
        system_event_type: r.system_event_type || null,
        is_edited: r.is_edited || false,
        edited_at: r.edited_at || null,
        parent_comment_id: r.parent_comment_id || null,
        depth: r.depth || 1,
        reply_count: 0,
        status: r.status as CommentStatus,
        resolved_at: r.resolved_at || null,
        resolved_by: r.resolved_by || null
      }));

      const ticket: Ticket = {
        id: root.id,
        root_comment: rootComment,
        replies: repliesAsComments,
        case_id: caseId,
        case_type: caseType,
        case_title: caseInfo.title || 'Namnlöst ärende',
        kontaktperson: caseInfo.kontaktperson || null,
        adress: formatAddress(caseInfo.adress),
        skadedjur: caseInfo.skadedjur || null,
        status: root.status as CommentStatus,
        created_at: root.created_at,
        latest_activity_at: latestActivityAt,
        reply_count: sortedReplies.length,
        unanswered_mentions: unansweredMentionsToMe,
        outgoing_questions_total: total,
        outgoing_questions_answered: answered,
        outgoing_questions_pending_names: pendingNames,
        replies_to_my_comments: repliesToMyComments,
        unread_count: unreadCount
      };

      return ticket;
    })
    .filter((t): t is Ticket => t !== null);

  const actualCount = totalCount - (paginatedTickets.length - tickets.length);
  return { tickets, totalCount: actualCount };
}

/**
 * Räknar obesvarade mentions TILL en specifik användare inom en ticket
 */
function countUnansweredMentionsInTicket(
  root: any,
  replies: any[],
  userId: string
): number {
  let unanswered = 0;

  // Kolla om jag är nämnd i root-kommentaren
  if (root.mentioned_user_ids?.includes(userId) && root.author_id !== userId) {
    // Har jag svarat på denna ticket?
    const myReplies = replies.filter(r => r.author_id === userId);
    if (myReplies.length === 0) {
      unanswered++;
    }
  }

  // Kolla om jag är nämnd i något reply (där jag inte redan svarat efter)
  for (const reply of replies) {
    if (reply.mentioned_user_ids?.includes(userId) && reply.author_id !== userId) {
      // Har jag svarat EFTER denna reply?
      const myRepliesAfter = replies.filter(
        r => r.author_id === userId &&
        new Date(r.created_at).getTime() > new Date(reply.created_at).getTime()
      );
      if (myRepliesAfter.length === 0) {
        unanswered++;
      }
    }
  }

  return unanswered;
}

/**
 * Räknar utgående frågor (mentions JAG gjort) inom en ticket
 */
function countOutgoingQuestionsInTicket(
  root: any,
  replies: any[],
  userId: string
): { total: number; answered: number; pendingNames: string[] } {
  const questions: { mentionedUserId: string; mentionedUserName: string; isAnswered: boolean }[] = [];

  // Kolla root-kommentar om JAG skrev den
  if (root.author_id === userId && root.mentioned_user_ids?.length > 0) {
    for (let i = 0; i < root.mentioned_user_ids.length; i++) {
      const mentionedId = root.mentioned_user_ids[i];
      const mentionedName = root.mentioned_user_names?.[i] || 'Okänd';

      // Har denna person svarat?
      const theirReplies = replies.filter(r => r.author_id === mentionedId);
      questions.push({
        mentionedUserId: mentionedId,
        mentionedUserName: mentionedName,
        isAnswered: theirReplies.length > 0
      });
    }
  }

  // Kolla replies som JAG skrev
  for (const reply of replies) {
    if (reply.author_id === userId && reply.mentioned_user_ids?.length > 0) {
      for (let i = 0; i < reply.mentioned_user_ids.length; i++) {
        const mentionedId = reply.mentioned_user_ids[i];
        const mentionedName = reply.mentioned_user_names?.[i] || 'Okänd';

        // Har denna person svarat EFTER min reply?
        const theirRepliesAfter = replies.filter(
          r => r.author_id === mentionedId &&
          new Date(r.created_at).getTime() > new Date(reply.created_at).getTime()
        );
        questions.push({
          mentionedUserId: mentionedId,
          mentionedUserName: mentionedName,
          isAnswered: theirRepliesAfter.length > 0
        });
      }
    }
  }

  const total = questions.length;
  const answered = questions.filter(q => q.isAnswered).length;
  const pendingNames = questions
    .filter(q => !q.isAnswered)
    .map(q => q.mentionedUserName);

  return { total, answered, pendingNames };
}

/**
 * Bestäm händelsetyp baserat på kommentar
 */
function determineEventType(
  comment: { author_id: string; mentioned_user_ids: string[] | null; parent_comment_id: string | null },
  userId: string
): CaseEventType {
  if (comment.mentioned_user_ids?.includes(userId)) {
    return 'mention';
  }
  if (comment.parent_comment_id) {
    return 'reply';
  }
  return 'comment';
}

/**
 * Skapa automatisk följning för en användare på ett ärende
 */
export async function followCase(
  caseId: string,
  caseType: CaseType,
  userId: string,
  reason: 'assigned' | 'mentioned' | 'replied' | 'commented' | 'created'
): Promise<void> {
  const { error } = await supabase
    .from('case_followers')
    .upsert({
      case_id: caseId,
      case_type: caseType,
      user_id: userId,
      follow_reason: reason,
      followed_at: new Date().toISOString()
    }, {
      onConflict: 'case_id,case_type,user_id'
    });

  if (error) {
    console.error('Error following case:', error);
  }
}

/**
 * Hämta ärende-baserad statistik för notifikationsbadge
 */
export async function getCaseBasedStats(userId: string): Promise<{
  totalCases: number;
  unansweredMentions: number;
  waitingForReplies: number;
  newActivity: number;
  archivedCases: number;
}> {
  // Hämta aktiva ärenden
  const { cases: activeCases } = await getCasesWithEvents(userId, 1000, 0, false);
  // Hämta arkiverade ärenden
  const { cases: archivedCases } = await getCasesWithEvents(userId, 1000, 0, true);

  let unansweredMentions = 0;
  let waitingForReplies = 0;
  let newActivity = 0;

  for (const c of activeCases) {
    // Räkna ärenden med obesvarade frågor till mig
    if (c.unanswered_mentions > 0) {
      unansweredMentions++;
    }
    // Räkna ärenden där jag väntar på andras svar (inte alla har svarat ännu)
    if (c.outgoing_questions_total > 0 &&
        c.outgoing_questions_answered < c.outgoing_questions_total) {
      waitingForReplies++;
    }
    // Räkna ärenden med ny aktivitet
    if (c.new_comments > 0) {
      newActivity++;
    }
  }

  return {
    totalCases: activeCases.length,
    unansweredMentions,
    waitingForReplies,
    newActivity,
    archivedCases: archivedCases.length
  };
}

/**
 * Hämta TICKET-baserad statistik (för nya ticket-vyn)
 * Räknar individuella tickets istället för ärenden
 */
export async function getTicketBasedStats(userId: string): Promise<TicketStats> {
  // Hämta aktiva tickets
  const { tickets: activeTickets } = await getTicketsWithEvents(userId, 1000, 0, false);
  // Hämta arkiverade tickets
  const { tickets: resolvedTickets } = await getTicketsWithEvents(userId, 1000, 0, true);

  let unansweredMentions = 0;
  let repliesToMe = 0;
  let waitingForReplies = 0;
  let newActivity = 0;

  for (const ticket of activeTickets) {
    // Räkna tickets med obesvarade frågor till mig
    if (ticket.unanswered_mentions > 0) {
      unansweredMentions++;
    }
    // Räkna tickets med olästa svar på MINA kommentarer (utan @mention)
    if (ticket.replies_to_my_comments > 0) {
      repliesToMe++;
    }
    // Räkna tickets där jag väntar på andras svar (inte alla har svarat ännu)
    if (ticket.outgoing_questions_total > 0 &&
        ticket.outgoing_questions_answered < ticket.outgoing_questions_total) {
      waitingForReplies++;
    }
    // Räkna tickets med olästa kommentarer
    if (ticket.unread_count > 0) {
      newActivity++;
    }
  }

  return {
    openTickets: activeTickets.length,
    resolvedTickets: resolvedTickets.length,
    unansweredMentions,
    repliesToMe,
    waitingForReplies,
    newActivity
  };
}

// =============================================================================
// FRÅGOR OCH UPPDRAG (sidan /<roll>/tickets, 3.89.0)
// =============================================================================
// En tråd är fortfarande en rotkommentar i case_comments med sina svar. Sidan hämtar
// EN gång per vy, med filtret i frågan:
//   * 'mine': bara kommentarer där användaren är författare, nämnd personligen,
//     nämnd via en grupp hen hör till (mentioned_roles) eller via @alla. Sedan hela
//     trådarna i just de ärendena, så att svar i flera led kan följas till roten.
//   * 'all' (bara admin och koordinator): alla öppna rotkommentarer och de senast
//     klara, sidvis. Sedan trådarna i de ärendena.
// Klara trådar sidas med klaraGrans. Gruppering och statustext görs i
// src/components/fragor/fragorLogik.ts, inte här.

export interface InkorgArende {
  id: string;
  typ: CaseType;
  nummer: string | null;
  kund: string;
  titel: string;
  adress: string | null;
  skadedjur: string | null;
  /** Bokad start som ISO-sträng */
  bokad: string | null;
  tekniker: string | null;
  status: string | null;
  serviceType: string | null;
}

export interface InkorgKvitto {
  commentId: string;
  userId: string;
  userName: string;
  readAt: string;
}

export interface InkorgData {
  /** Alla kommentarer (rot och svar) i de trådar som hör till vyn */
  kommentarer: CaseComment[];
  /** Id på rotkommentarerna som hör till vyn */
  rotIds: string[];
  arenden: Map<string, InkorgArende>;
  kvitton: InkorgKvitto[];
  /** Antal klara trådar totalt i vyn (för Visa fler) */
  klaraTotalt: number;
}

export interface InkorgOptions {
  userId: string;
  /** Rollerna användaren hör till: 'admin' | 'koordinator' | 'technician' */
  roller: string[];
  lage: 'mine' | 'all';
  /** Hur många klara trådar som hämtas (nyast klara först). 0 = inga. */
  klaraGrans: number;
}

const IN_CHUNK = 150;

function chunka<T>(lista: T[], storlek = IN_CHUNK): T[][] {
  const ut: T[][] = [];
  for (let i = 0; i < lista.length; i += storlek) ut.push(lista.slice(i, i + storlek));
  return ut;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normaliseraKommentar(c: any): CaseComment {
  return {
    ...c,
    case_type: c.case_type as CaseType,
    author_role: c.author_role as AuthorRole,
    attachments: c.attachments || [],
    mentioned_user_ids: c.mentioned_user_ids || [],
    mentioned_user_names: c.mentioned_user_names || [],
    mentioned_roles: c.mentioned_roles || [],
    mentions_all: c.mentions_all || false,
    is_system_comment: c.is_system_comment || false,
    system_event_type: c.system_event_type || null,
    is_edited: c.is_edited || false,
    edited_at: c.edited_at || null,
    parent_comment_id: c.parent_comment_id || null,
    depth: c.depth || 0,
    reply_count: c.reply_count || 0,
    status: (c.status || 'open') as CommentStatus,
    resolved_at: c.resolved_at || null,
    resolved_by: c.resolved_by || null,
  };
}

/** Rotens id för varje kommentar, genom att följa parent-kedjan */
export function rotIdFor(kommentarer: { id: string; parent_comment_id: string | null }[]): Map<string, string> {
  const perId = new Map(kommentarer.map(k => [k.id, k]));
  const rot = new Map<string, string>();
  const hitta = (id: string, varv = 0): string | null => {
    const kand = rot.get(id);
    if (kand) return kand;
    const k = perId.get(id);
    if (!k) return null;
    if (!k.parent_comment_id) return k.id;
    if (varv > 50) return null;
    return hitta(k.parent_comment_id, varv + 1);
  };
  for (const k of kommentarer) {
    const r = hitta(k.id);
    if (r) rot.set(k.id, r);
  }
  return rot;
}

async function hamtaKommentarerForArenden(caseIds: string[]): Promise<CaseComment[]> {
  if (caseIds.length === 0) return [];
  const delar = await Promise.all(
    chunka(caseIds).map(ids =>
      supabase
        .from('case_comments')
        .select('*')
        .eq('is_system_comment', false)
        .in('case_id', ids)
    )
  );
  const ut: CaseComment[] = [];
  for (const d of delar) {
    if (d.error) throw d.error;
    for (const c of d.data || []) ut.push(normaliseraKommentar(c));
  }
  return ut;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function hamtaInkorgArenden(
  par: { id: string; typ: CaseType }[]
): Promise<Map<string, InkorgArende>> {
  const karta = new Map<string, InkorgArende>();
  const privat = [...new Set(par.filter(p => p.typ === 'private').map(p => p.id))];
  const foretag = [...new Set(par.filter(p => p.typ === 'business').map(p => p.id))];
  const avtal = [...new Set(par.filter(p => p.typ === 'contract').map(p => p.id))];

  const fraga = async (tabell: string, falt: string, ids: string[], arkivfilter: boolean): Promise<any[]> => {
    if (ids.length === 0) return [];
    const svar = await Promise.all(chunka(ids).map(del => {
      let q = supabase.from(tabell).select(falt).in('id', del);
      // ClickUp-ärenden före 2026-05-01 är arkiverade och visas inte i arbetsvyer
      if (arkivfilter) q = q.is('legacy_archived_at', null);
      return q;
    }));
    const rader: any[] = [];
    for (const s of svar) {
      if (s.error) throw s.error;
      rader.push(...((s.data as any[]) || []));
    }
    return rader;
  };

  const [p, b, c] = await Promise.all([
    fraga('private_cases', 'id, title, case_number, kontaktperson, adress, skadedjur, start_date, primary_assignee_name, status', privat, true),
    fraga('business_cases', 'id, title, case_number, kontaktperson, adress, skadedjur, start_date, primary_assignee_name, status, bestallare, company_name', foretag, true),
    fraga('cases', 'id, title, case_number, address, pest_type, scheduled_start, primary_technician_name, status, service_type, customer:customers(company_name, contact_address)', avtal, false),
  ]);

  for (const r of p) {
    karta.set(`private:${r.id}`, {
      id: r.id, typ: 'private', nummer: r.case_number || null,
      kund: r.kontaktperson || r.title || 'Privatperson', titel: r.title || '',
      adress: formatAddress(r.adress), skadedjur: r.skadedjur || null,
      bokad: r.start_date || null, tekniker: r.primary_assignee_name || null,
      status: r.status || null, serviceType: null,
    });
  }
  for (const r of b) {
    karta.set(`business:${r.id}`, {
      id: r.id, typ: 'business', nummer: r.case_number || null,
      kund: r.company_name || r.bestallare || r.kontaktperson || r.title || 'Företag', titel: r.title || '',
      adress: formatAddress(r.adress), skadedjur: r.skadedjur || null,
      bokad: r.start_date || null, tekniker: r.primary_assignee_name || null,
      status: r.status || null, serviceType: null,
    });
  }
  for (const r of c) {
    const kund = Array.isArray(r.customer) ? r.customer[0] : r.customer;
    karta.set(`contract:${r.id}`, {
      id: r.id, typ: 'contract', nummer: r.case_number || null,
      kund: kund?.company_name || r.title || 'Avtalskund', titel: r.title || '',
      adress: formatAddress(r.address) || kund?.contact_address || null, skadedjur: r.pest_type || null,
      bokad: r.scheduled_start || null, tekniker: r.primary_technician_name || null,
      status: r.status || null, serviceType: r.service_type || null,
    });
  }
  return karta;
}

/** Läskvitton med namn för en mängd kommentarer, i en fråga plus en för namnen */
export async function getReadReceiptsForComments(commentIds: string[]): Promise<InkorgKvitto[]> {
  if (commentIds.length === 0) return [];
  const delar = await Promise.all(
    chunka(commentIds).map(ids =>
      supabase.from('comment_read_receipts').select('comment_id, user_id, read_at').in('comment_id', ids)
    )
  );
  const rader: { comment_id: string; user_id: string; read_at: string }[] = [];
  for (const d of delar) {
    if (d.error) {
      console.error('Fel vid hämtning av läskvitton:', d.error);
      continue;
    }
    rader.push(...((d.data as any[]) || []));
  }
  const userIds = [...new Set(rader.map(r => r.user_id))];
  const namn = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiler } = await supabase
      .from('profiles')
      .select('id, display_name, technicians(name)')
      .in('id', userIds);
    for (const pr of (profiler as any[]) || []) {
      const tek = Array.isArray(pr.technicians) ? pr.technicians[0] : pr.technicians;
      namn.set(pr.id, pr.display_name || tek?.name || 'Okänd');
    }
  }
  return rader.map(r => ({
    commentId: r.comment_id,
    userId: r.user_id,
    userName: namn.get(r.user_id) || 'Okänd',
    readAt: r.read_at,
  }));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Hämtar trådarna för sidan Tickets (och räknaren i menyn).
 * Se kommentaren ovanför InkorgArende för vad som hämtas i vilket läge.
 */
export async function getInboxThreads(opts: InkorgOptions): Promise<InkorgData> {
  const { userId, roller, lage, klaraGrans } = opts;
  let rotKandidater: Set<string> | null = null;
  let traffIds: Set<string> = new Set();
  let caseIds: string[] = [];
  let klaraTotalt = 0;

  if (lage === 'all') {
    const oppnaFraga = supabase
      .from('case_comments')
      .select('id, case_id')
      .eq('is_system_comment', false)
      .is('parent_comment_id', null)
      .eq('status', 'open');
    const klaraFraga = supabase
      .from('case_comments')
      .select('id, case_id', { count: 'exact' })
      .eq('is_system_comment', false)
      .is('parent_comment_id', null)
      .eq('status', 'resolved')
      .order('resolved_at', { ascending: false, nullsFirst: false })
      .range(0, Math.max(klaraGrans, 1) - 1);
    const [oppna, klara] = await Promise.all([oppnaFraga, klaraFraga]);
    if (oppna.error) throw oppna.error;
    if (klara.error) throw klara.error;
    klaraTotalt = klara.count || 0;
    const klaraRader = klaraGrans > 0 ? (klara.data || []) : [];
    const rader = [...(oppna.data || []), ...klaraRader];
    rotKandidater = new Set(rader.map(r => r.id));
    caseIds = [...new Set(rader.map(r => r.case_id))];
  } else {
    const villkor = [
      `author_id.eq.${userId}`,
      `mentioned_user_ids.cs.{${userId}}`,
      'mentions_all.eq.true',
    ];
    const giltiga = roller.filter(r => ['admin', 'koordinator', 'technician'].includes(r));
    if (giltiga.length > 0) villkor.push(`mentioned_roles.ov.{${giltiga.join(',')}}`);
    const { data, error } = await supabase
      .from('case_comments')
      .select('id, case_id')
      .eq('is_system_comment', false)
      .or(villkor.join(','));
    if (error) throw error;
    traffIds = new Set((data || []).map(r => r.id));
    caseIds = [...new Set((data || []).map(r => r.case_id))];
  }

  if (caseIds.length === 0) {
    return { kommentarer: [], rotIds: [], arenden: new Map(), kvitton: [], klaraTotalt };
  }

  const allaIArendena = await hamtaKommentarerForArenden(caseIds);
  const rotAv = rotIdFor(allaIArendena);

  // Vilka rötter hör till vyn
  const rotSet = new Set<string>();
  if (rotKandidater) {
    for (const id of rotKandidater) rotSet.add(id);
  } else {
    for (const id of traffIds) {
      const r = rotAv.get(id);
      if (r) rotSet.add(r);
    }
  }

  let kommentarer = allaIArendena.filter(k => {
    const r = rotAv.get(k.id);
    return !!r && rotSet.has(r);
  });

  // Klara i 'mine' sidas här, nyast klara först
  if (lage === 'mine') {
    const klaraRotter = kommentarer
      .filter(k => !k.parent_comment_id && k.status === 'resolved')
      .sort((a, b) => (b.resolved_at || b.updated_at || '').localeCompare(a.resolved_at || a.updated_at || ''));
    klaraTotalt = klaraRotter.length;
    const behall = new Set(klaraRotter.slice(0, klaraGrans).map(k => k.id));
    const bort = new Set(klaraRotter.filter(k => !behall.has(k.id)).map(k => k.id));
    if (bort.size > 0) {
      kommentarer = kommentarer.filter(k => !bort.has(rotAv.get(k.id) || ''));
    }
  }

  const rotter = kommentarer.filter(k => !k.parent_comment_id);
  const [arenden, kvitton] = await Promise.all([
    hamtaInkorgArenden(rotter.map(r => ({ id: r.case_id, typ: r.case_type }))),
    getReadReceiptsForComments(kommentarer.map(k => k.id)),
  ]);

  // Trådar vars ärende är borttaget eller arkiverat visas inte
  const synligaRotter = new Set(
    rotter.filter(r => arenden.has(`${r.case_type}:${r.case_id}`)).map(r => r.id)
  );
  kommentarer = kommentarer.filter(k => synligaRotter.has(rotAv.get(k.id) || ''));

  return {
    kommentarer,
    rotIds: [...synligaRotter],
    arenden,
    kvitton,
    klaraTotalt,
  };
}
