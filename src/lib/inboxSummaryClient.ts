import { supabase } from './supabase';
import { isMissingRpc } from './rpcFallback';
import {
  inboxFromMessages,
  inboxFromRpcRows,
  type InboxEntry,
  type InboxMessageRow,
  type InboxRpcRow,
} from './inboxSummary';

/** See lib/sessionPulseFetch.ts: do not re-ask for a function known to be absent. */
let rpcMissing = false;

/**
 * The viewer's inbox summary: one request when `messages_inbox()` is deployed, the four
 * reads it replaces when it is not. See lib/inboxSummary.ts for what it returns and why.
 *
 * Throws when the inbox could not be read; the caller keeps the list it is already showing.
 */
export async function fetchInboxSummary(viewerId: string): Promise<InboxEntry[]> {
  if (!rpcMissing) {
    // `undefined as never`: see lib/sessionPulse.ts.
    const { data, error } = await supabase.rpc('messages_inbox', undefined as never, { get: true });
    if (!error) return inboxFromRpcRows((data ?? []) as InboxRpcRow[]);
    if (!isMissingRpc(error)) throw error;
    rpcMissing = true;
  }

  const [adminMessages, directMessages, unreadAdmin, unreadDirect] = await Promise.all([
    supabase
      .from('admin_user_messages')
      .select('id, sender_id, receiver_id, message, created_at')
      .or(`sender_id.eq.${viewerId},receiver_id.eq.${viewerId}`)
      .order('created_at', { ascending: false }),
    supabase
      .from('direct_messages')
      .select('id, sender_id, receiver_id, content, created_at, business_id')
      .or(`sender_id.eq.${viewerId},receiver_id.eq.${viewerId}`)
      .order('created_at', { ascending: false }),
    supabase
      .from('admin_user_messages')
      .select('sender_id')
      .eq('receiver_id', viewerId)
      .eq('is_read', false),
    supabase
      .from('direct_messages')
      .select('sender_id')
      .eq('receiver_id', viewerId)
      .eq('is_read', false),
  ]);

  if (adminMessages.error) throw adminMessages.error;
  if (directMessages.error) throw directMessages.error;

  const messages: InboxMessageRow[] = [
    ...(adminMessages.data || []).map((row) => ({
      sender_id: row.sender_id,
      receiver_id: row.receiver_id,
      message: row.message,
      created_at: row.created_at,
      business_id: null,
    })),
    ...(directMessages.data || []).map((row) => ({
      sender_id: row.sender_id,
      receiver_id: row.receiver_id,
      message: row.content,
      created_at: row.created_at,
      business_id: row.business_id,
    })),
  ];
  // A failed unread read costs the dots, not the list — as before.
  const unreadSenders = [
    ...(unreadAdmin.data || []).map((row) => row.sender_id),
    ...(unreadDirect.data || []).map((row) => row.sender_id),
  ];

  return inboxFromMessages(viewerId, messages, unreadSenders);
}
