/**
 * The inbox, summarised: one entry per person the viewer has exchanged messages with.
 *
 * WHY THIS EXISTS
 * ----------------
 * To draw the conversation list, the page needs four facts per contact — the latest
 * message, when it was sent, which business page the conversation is about, and how many
 * messages are unread. It used to derive them in the browser from the raw material: EVERY
 * message the viewer had ever sent or received, from both message tables, plus every unread
 * row from both again. Four requests whose size grew with the age of the account, repeated
 * each time the inbox opened; and past the API's row cap the oldest conversations simply
 * fell off the list, because the messages that would have listed them were never returned.
 *
 * `messages_inbox()` computes the same summary in the database and returns one row per
 * contact. The derivation below is the previous behaviour, kept as the fallback for a
 * database the function has not been applied to (lib/rpcFallback.ts) — and written as a
 * pure function so the two can be held to the same answers by a test.
 *
 * This file is pure. The Supabase reads are in inboxSummaryClient.ts.
 */

export interface InboxEntry {
  /** The other participant. */
  otherId: string;
  lastMessage: string | null;
  lastMessageAt: string | null;
  /** The business page this conversation is about, if any message in it named one. */
  businessId: string | null;
  /** Messages this contact sent the viewer that are still unread. */
  unreadCount: number;
}

/**
 * How many inbox rows get profile-resolved and mounted on open (and on each
 * scroll page). The RPC may return every contact; the page must not process them
 * all at once — that is what made a long-lived account heavy to open.
 */
export const INBOX_PAGE_SIZE = 10;

/**
 * One window of the summarised inbox for profile hydration. Pass the queue that
 * is still unhydrated; the returned `remaining` is what scroll should keep.
 * `mustIncludeIds` (support, deep-linked contact) are forced into that window
 * so they are never stuck behind the fold.
 */
export function takeInboxPage(
  remaining: readonly InboxEntry[],
  opts: { pageSize?: number; mustIncludeIds?: readonly (string | null | undefined)[] } = {},
): { page: InboxEntry[]; remaining: InboxEntry[] } {
  const pageSize = opts.pageSize ?? INBOX_PAGE_SIZE;
  if (remaining.length === 0) return { page: [], remaining: [] };
  const must = new Set(
    (opts.mustIncludeIds ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const forced = must.size > 0 ? remaining.filter((entry) => must.has(entry.otherId)) : [];
  const rest = must.size > 0 ? remaining.filter((entry) => !must.has(entry.otherId)) : [...remaining];
  const fill = rest.slice(0, Math.max(0, pageSize - forced.length));
  const page = forced.length > 0 ? [...forced, ...fill] : fill;
  const used = new Set(page.map((entry) => entry.otherId));
  return {
    page,
    remaining: remaining.filter((entry) => !used.has(entry.otherId)),
  };
}

/** Unread total across every summarised contact — badge must not depend on hydrated rows. */
export function inboxUnreadTotal(entries: readonly InboxEntry[]): number {
  return entries.reduce((sum, entry) => sum + (entry.unreadCount || 0), 0);
}

/** A row of `messages_inbox()`. */
export interface InboxRpcRow {
  other_id: string | null;
  last_message: string | null;
  last_message_at: string | null;
  business_id: string | null;
  unread_count: number | string | null;
}

export function inboxFromRpcRows(rows: InboxRpcRow[]): InboxEntry[] {
  const entries: InboxEntry[] = [];
  for (const row of rows) {
    if (!row.other_id) continue;
    const unread = Number(row.unread_count);
    entries.push({
      otherId: row.other_id,
      lastMessage: row.last_message ?? null,
      lastMessageAt: row.last_message_at ?? null,
      businessId: row.business_id ?? null,
      unreadCount: Number.isFinite(unread) && unread > 0 ? unread : 0,
    });
  }
  return entries;
}

/** The columns the fallback reads from either message table, under one set of names. */
export interface InboxMessageRow {
  sender_id: string | null;
  receiver_id: string | null;
  /** `message` on admin_user_messages, `content` on direct_messages — normalised by the caller. */
  message: string | null;
  created_at: string | null;
  business_id?: string | null;
}

const instant = (iso: string | null): number => (iso ? new Date(iso).getTime() || 0 : 0);

/**
 * Derives the summary from raw messages — what the page did inline before the RPC existed.
 *
 * `messages` is everything the viewer sent or received (both tables, any order);
 * `unreadSenders` is the sender id of each unread message addressed to the viewer.
 *
 * Two details are deliberate, and `messages_inbox()` matches both:
 *   - the business page of a conversation is the one named by its OLDEST message that
 *     names any — what first set the context of the thread, not whatever was mentioned last;
 *   - a message with no timestamp sorts as the oldest, never as the latest.
 */
export function inboxFromMessages(
  viewerId: string,
  messages: InboxMessageRow[],
  unreadSenders: Array<string | null>,
): InboxEntry[] {
  const newestFirst = [...messages].sort((a, b) => instant(b.created_at) - instant(a.created_at));

  const entries = new Map<string, InboxEntry>();
  for (const row of newestFirst) {
    const otherId = row.sender_id === viewerId ? row.receiver_id : row.sender_id;
    if (!otherId) continue;

    let entry = entries.get(otherId);
    if (!entry) {
      // First sighting while walking newest-first: this row IS the latest message.
      entry = { otherId, lastMessage: row.message ?? null, lastMessageAt: row.created_at ?? null, businessId: null, unreadCount: 0 };
      entries.set(otherId, entry);
    }
    // Overwritten by each older row that names one, so the oldest such row has the last word.
    if (row.business_id) entry.businessId = row.business_id;
  }

  for (const senderId of unreadSenders) {
    if (!senderId) continue;
    const entry = entries.get(senderId);
    if (entry) entry.unreadCount += 1;
  }

  // Map preserves insertion order, which here is newest conversation first.
  return [...entries.values()];
}
