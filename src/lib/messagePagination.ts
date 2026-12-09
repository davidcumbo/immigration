/**
 * Cursor pagination for one-to-one message history.
 *
 * The problem this solves: opening a conversation used to run
 * `select('*') ... order('created_at')` against BOTH message tables with no
 * limit, so the entire history transferred, parsed, sorted and mounted on every
 * open. Cost grew with the age of the conversation, was re-paid on every switch
 * between conversations, and got worse for existing users at flat traffic.
 *
 * The logic lives here rather than in MessagesPage so it can be asserted
 * without mounting a component (see messagePagination.test.ts) — the same
 * reason feedQuery.ts exists. The page keeps the Supabase I/O; this module owns
 * ordering, merging, cursors and de-duplication, which is where the subtle bugs
 * are.
 *
 * WHY TWO SOURCES ARE STILL MERGED
 * --------------------------------
 * A conversation's `type` ('admin' for the support account, 'user' for everyone
 * else) does determine which table a message is WRITTEN to — handleSendMessage
 * routes on exactly that. It is not safe to conclude the same for READS:
 * `support_contact_id()` resolves a single current support account, so rows in
 * admin_user_messages that belong to a PREVIOUS admin account render as an
 * ordinary 'user' conversation. Reading only direct_messages for those would
 * silently hide history that is on screen today.
 *
 * So both sources are still read — but each is now bounded by the same page
 * size and cursor, which fixes the actual defect (unbounded transfer) without
 * risking disappeared messages. Collapsing to a single table is a safe
 * follow-up once a data audit confirms no cross-table conversations exist.
 */

/** Newest page on open; older history loads as the reader scrolls up. */
export const MESSAGE_PAGE_SIZE = 10;

/**
 * Ceiling on messages held in memory for one conversation while it streams live
 * updates. A user sitting in an active chat would otherwise accumulate rows for
 * as long as the tab is open. Older pages the user explicitly scrolls back
 * through are NOT capped here — that growth is bounded by their own scrolling,
 * and silently dropping what they just scrolled to would be worse than the
 * memory. A hard maxPages policy belongs with the React Query migration of this
 * page; see the roadmap.
 */
export const MAX_RETAINED_MESSAGES = 500;

/** Which table a row came from. Ids are only unique per table. */
export type MessageSource = 'admin' | 'direct';

export interface MessageCursor {
  createdAt: string;
  id: string;
}

/** The minimum shape this module needs; callers carry richer rows through it. */
export interface OrderableMessage {
  id: string;
  created_at: string;
  type: MessageSource;
}

/**
 * Total order over the union of both tables: newest first, with the row id as a
 * deterministic tiebreak.
 *
 * The tiebreak matters. Bulk inserts and seeded data routinely share a
 * created_at to the microsecond; ordering by timestamp alone leaves those rows
 * in an arbitrary order that can differ between two queries, which is how a
 * cursor walks past a row (message lost) or back over one (message duplicated).
 * Comparing ids across two different tables is arbitrary but *stable*, and
 * stability is the only property the cursor needs.
 */
export function compareNewestFirst(a: OrderableMessage, b: OrderableMessage): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/** True when `row` sits strictly older than `cursor` in the total order. */
export function isOlderThanCursor(row: OrderableMessage, cursor: MessageCursor): boolean {
  if (row.created_at !== cursor.createdAt) return row.created_at < cursor.createdAt;
  return row.id < cursor.id;
}

/**
 * The PostgREST filter expressing "strictly older than this cursor".
 *
 * Returned as a string for `.or(...)` rather than applied here so this module
 * stays free of any Supabase import and remains unit-testable in the repo's
 * node test environment.
 */
export function cursorFilter(cursor: MessageCursor): string {
  // PostgREST ANDs repeated top-level filters, so this composes with the
  // existing sender/receiver `.or(...)` rather than replacing it.
  return `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`;
}

export interface MergedPage<T extends OrderableMessage> {
  /** Newest-first, at most `pageSize` rows. */
  items: T[];
  /** Cursor for the next (older) page, or null when the history is exhausted. */
  nextCursor: MessageCursor | null;
  hasMore: boolean;
}

/**
 * Merges per-table result sets into one page of the union.
 *
 * Correctness argument for taking the newest `pageSize` of the merged pool:
 * if a row belongs in the newest N of the union, then at most N-1 rows precede
 * it within its own table, so it is also in that table's newest N. Querying
 * each table for N and keeping the best N of the pool therefore cannot miss a
 * row. Rows dropped from the pool are all strictly older than the returned
 * cursor, so the next page re-reads them rather than skipping them.
 */
export function mergeMessagePage<T extends OrderableMessage>(
  sources: T[][],
  pageSize: number = MESSAGE_PAGE_SIZE
): MergedPage<T> {
  const pool: T[] = [];
  const seen = new Set<string>();

  for (const source of sources) {
    for (const row of source) {
      // Ids are unique per table, not across tables, so the source tag is part
      // of the identity.
      const identity = `${row.type}:${row.id}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      pool.push(row);
    }
  }

  pool.sort(compareNewestFirst);
  const items = pool.slice(0, pageSize);

  // More history exists if the pool overflowed this page, or if any single
  // source filled its own limit (it may have had more rows waiting).
  const anySourceFull = sources.some((source) => source.length >= pageSize);
  const hasMore = pool.length > pageSize || anySourceFull;

  const oldest = items[items.length - 1];
  const nextCursor = oldest && hasMore
    ? { createdAt: oldest.created_at, id: oldest.id }
    : null;

  return { items, nextCursor, hasMore: hasMore && nextCursor !== null };
}

/** Flips a newest-first page into the chronological order the chat renders in. */
export function toChronological<T extends OrderableMessage>(items: T[]): T[] {
  return [...items].sort((a, b) => -compareNewestFirst(a, b));
}

/**
 * Prepends an older page to the chronological list already on screen.
 *
 * De-duplicates on (source, id): a realtime insert can race a page fetch and
 * deliver the same row twice, and the previous implementation's `.some()` check
 * only covered the realtime path.
 */
export function prependOlderMessages<T extends OrderableMessage>(existing: T[], older: T[]): T[] {
  const known = new Set(existing.map((row) => `${row.type}:${row.id}`));
  const additions = older.filter((row) => !known.has(`${row.type}:${row.id}`));
  if (additions.length === 0) return existing;
  return [...toChronological(additions), ...existing];
}

/**
 * Adds one realtime message to the chronological list.
 *
 * Returns the SAME array reference when the message is already present, so a
 * duplicate delivery cannot trigger a React re-render. Trims from the oldest
 * end past MAX_RETAINED_MESSAGES so a long-lived open conversation cannot grow
 * without bound.
 */
export function appendRealtimeMessage<T extends OrderableMessage>(existing: T[], incoming: T): T[] {
  const identity = `${incoming.type}:${incoming.id}`;
  if (existing.some((row) => `${row.type}:${row.id}` === identity)) return existing;

  const next = [...existing, incoming].sort((a, b) => -compareNewestFirst(a, b));
  return next.length > MAX_RETAINED_MESSAGES
    ? next.slice(next.length - MAX_RETAINED_MESSAGES)
    : next;
}
