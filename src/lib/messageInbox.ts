import { compareNewestFirst, type MessageSource, type OrderableMessage } from './messagePagination';

/**
 * The inbox's live state — which Realtime events it listens for, and what one arriving
 * message does to the conversation list and to an open thread.
 *
 * Kept out of MessagesPage for the same reason messagePagination.ts is: these are the rules
 * where the subtle bugs live, and a component cannot be mounted in this repo's test
 * environment. The page keeps the Supabase I/O; this module is pure.
 *
 * WHY THE SUBSCRIPTIONS LOOK LIKE THIS
 * -------------------------------------
 * Realtime's `postgres_changes` authorises every change against every subscriber. A
 * subscription WITHOUT a filter makes the database run the table's RLS policy for that
 * subscriber on every message anyone sends anywhere on the platform; with a filter, the
 * policy only runs for the handful of subscribers the row is actually for. The inbox used
 * to hold two unfiltered subscriptions per open conversation, re-created on every switch,
 * on top of six more that every signed-in user held on every page.
 *
 * It now holds four, all filtered to the viewer, for exactly as long as the inbox is open:
 * messages TO the viewer (new mail) and messages FROM the viewer (the same account typing
 * on another device), on each of the two message tables. Realtime's filter cannot express
 * "sender OR receiver" in one subscription — which is why there are two per table rather
 * than one, and why there used to be none at all.
 */

export type MessageTable = 'admin_user_messages' | 'direct_messages';

export interface InboxRealtimeBinding {
  table: MessageTable;
  filter: string;
}

export function inboxRealtimeBindings(viewerId: string): InboxRealtimeBinding[] {
  return [
    { table: 'admin_user_messages', filter: `receiver_id=eq.${viewerId}` },
    { table: 'admin_user_messages', filter: `sender_id=eq.${viewerId}` },
    { table: 'direct_messages', filter: `receiver_id=eq.${viewerId}` },
    { table: 'direct_messages', filter: `sender_id=eq.${viewerId}` },
  ];
}

export function messageSourceFor(table: MessageTable): MessageSource {
  return table === 'admin_user_messages' ? 'admin' : 'direct';
}

export interface IncomingMessage extends OrderableMessage {
  sender_id: string;
  receiver_id: string;
  /** The text, under one name: admin rows carry `message`, direct rows carry `content`. */
  message: string | null;
  [column: string]: unknown;
}

/** Tags a raw Realtime row with its source and gives its text one name, as the fetch path does. */
export function normalizeIncomingMessage(table: MessageTable, row: Record<string, any>): IncomingMessage {
  const type = messageSourceFor(table);
  return {
    ...row,
    type,
    message: (type === 'direct' ? row.content : row.message) ?? null,
  } as IncomingMessage;
}

/** The other participant, from the viewer's side. */
export function counterpartOf(message: Pick<IncomingMessage, 'sender_id' | 'receiver_id'>, viewerId: string): string {
  return message.sender_id === viewerId ? message.receiver_id : message.sender_id;
}

export interface InboxConversation {
  id: string;
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount?: number;
  isPinned?: boolean;
}

/** Pinned (the support conversation) first, then newest activity first — the fetch path's order. */
function compareConversations(a: InboxConversation, b: InboxConversation): number {
  if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
  const timeA = a.lastMessageTime ? new Date(a.lastMessageTime).getTime() : 0;
  const timeB = b.lastMessageTime ? new Date(b.lastMessageTime).getTime() : 0;
  return timeB - timeA;
}

export interface IncomingResult<Conversation> {
  conversations: Conversation[];
  /** False when the message is from someone not in the list yet: the caller re-reads the list. */
  known: boolean;
}

/**
 * Applies one arriving message to the conversation list.
 *
 * Returns the SAME array when nothing changes (the counterpart is unknown), so React does
 * not re-render the inbox for a message it cannot place.
 */
export function applyIncomingToConversations<Conversation extends InboxConversation>(
  conversations: Conversation[],
  message: IncomingMessage,
  context: { viewerId: string; openConversationId: string | null },
): IncomingResult<Conversation> {
  const otherId = counterpartOf(message, context.viewerId);
  const index = conversations.findIndex((conversation) => conversation.id === otherId);
  if (index === -1) return { conversations, known: false };

  const existing = conversations[index];
  // A message can be delivered twice (a reconnect replays, two subscriptions overlap on a
  // message to oneself). Only one that is genuinely newer than what the row already shows
  // may move the row or count as unread.
  // Compared as instants, not strings: Realtime and PostgREST do not promise the same
  // spelling of a timestamp.
  const isNewer = !existing.lastMessageTime
    || Date.parse(message.created_at) > Date.parse(existing.lastMessageTime);
  if (!isNewer) return { conversations, known: true };

  // Unread only if it was sent TO the viewer and the viewer is not looking at that thread.
  const countsAsUnread = message.receiver_id === context.viewerId && context.openConversationId !== otherId;
  const updated: Conversation = {
    ...existing,
    lastMessage: message.message || existing.lastMessage || '',
    lastMessageTime: message.created_at,
    unreadCount: countsAsUnread ? (existing.unreadCount || 0) + 1 : existing.unreadCount,
  };

  const next = conversations.slice();
  next[index] = updated;
  next.sort(compareConversations);
  return { conversations: next, known: true };
}

/** Clears one conversation's unread mark. Returns the same array when it was already clear. */
export function markConversationRead<Conversation extends InboxConversation>(
  conversations: Conversation[],
  conversationId: string,
): Conversation[] {
  const index = conversations.findIndex((conversation) => conversation.id === conversationId);
  if (index === -1 || !conversations[index].unreadCount) return conversations;
  const next = conversations.slice();
  next[index] = { ...next[index], unreadCount: 0 };
  return next;
}

interface LocalMessageState {
  pending?: boolean;
  failed?: boolean;
}

export interface ReconciledThread<T> {
  /** Chronological, oldest first — the order the chat renders in. */
  messages: T[];
  /**
   * True when rows older than the fetched page were kept. The caller's pagination cursor
   * then still describes the oldest row on screen and must be left alone.
   */
  keptOlderHistory: boolean;
}

/**
 * Merges the newest page, freshly fetched, into the thread already on screen.
 *
 * `fetched` is the newest page of the conversation in chronological order; `pageHasMore`
 * says whether the server has older history beyond it.
 *
 * Replacing the list outright (what this page did before it reconciled routinely) loses
 * three things the server's newest page cannot contain. Each is kept, and nothing else is:
 *
 *   - a message this tab is still sending, or one whose send failed and is waiting on a
 *     retry — dropping the bubble would drop the only way to retry it;
 *   - a message that arrived over Realtime AFTER the page was read — it is newer than the
 *     page's newest row, so the page not containing it says nothing about it;
 *   - older pages the reader scrolled back through — as long as the server confirms older
 *     history exists, they stay, so a background reconcile does not snap a reader back to
 *     the bottom of a long thread.
 *
 * Anything else on screen that the page does not confirm sits inside the page's own time
 * range, which the server just described completely: it was deleted, and it goes.
 */
export function reconcileThread<T extends OrderableMessage & LocalMessageState>(
  existing: T[],
  fetched: T[],
  pageHasMore: boolean,
): ReconciledThread<T> {
  const identity = (row: OrderableMessage) => `${row.type}:${row.id}`;
  const fetchedIdentities = new Set(fetched.map(identity));
  const oldestFetched = fetched[0];
  const newestFetched = fetched[fetched.length - 1];

  let keptOlderHistory = false;
  const kept = existing.filter((row) => {
    if (fetchedIdentities.has(identity(row))) return false; // the server's copy replaces it
    if (row.pending || row.failed) return true;
    // An empty page means the conversation is empty on the server.
    if (!oldestFetched || !newestFetched) return false;
    // compareNewestFirst sorts newer rows first: a positive result means `row` is OLDER.
    if (compareNewestFirst(row, oldestFetched) > 0) {
      if (pageHasMore) keptOlderHistory = true;
      return pageHasMore;
    }
    return compareNewestFirst(row, newestFetched) < 0;
  });

  if (kept.length === 0) return { messages: fetched, keptOlderHistory: false };
  return {
    messages: [...fetched, ...kept].sort((a, b) => -compareNewestFirst(a, b)),
    keptOlderHistory,
  };
}
