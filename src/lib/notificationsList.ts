/**
 * The notifications list, one page at a time.
 *
 * The page used to read every notification the account had ever received (`select('*')`, no
 * limit) each time it opened and again each time a new one arrived, so its cost grew with the
 * age of the account at flat traffic. It now reads the newest NOTIFICATIONS_PAGE_SIZE, older
 * pages as the reader scrolls, and — when something arrives — only the newest page again.
 * Mark-as-read follows the same rule: only the unread ids of the page just loaded, never a
 * full-table `is_read = false` update.
 *
 * Pure: NotificationsPage keeps the Supabase calls; the order, merge and cursor rules live here
 * (notificationsList.test.ts). The order is the index's: created_at DESC, id DESC
 * (20261005334000_notifications_list_index.sql).
 */

export const NOTIFICATIONS_PAGE_SIZE = 30;

/** Unread ids in a loaded page — mark-read never touches the whole table. */
export function unreadIdsInPage(items: readonly NotificationItem[]): string[] {
  return items.filter((item) => !item.is_read).map((item) => item.id);
}

/** Only what a row draws. `select('*')` also carried the e-mail delivery fields (email_params). */
export const NOTIFICATION_COLUMNS_BASE = 'id, title, content, type, created_at, is_read, link_path';
/** Activity tray fields (actor face + content thumb). Needs 20261206070000. */
export const NOTIFICATION_COLUMNS_ACTIVITY =
  `${NOTIFICATION_COLUMNS_BASE}, actor_id, actor_avatar, preview_media`;
/** Prefer activity columns; callers fall back to BASE when the migration is not live. */
export const NOTIFICATION_COLUMNS = NOTIFICATION_COLUMNS_ACTIVITY;

export interface NotificationItem {
  id: string;
  title: string | null;
  content: string | null;
  type: string;
  created_at: string;
  is_read: boolean;
  link_path: string | null;
  actor_id?: string | null;
  actor_avatar?: string | null;
  preview_media?: string | null;
}

/** Social / discovery types drawn like the activity tray (face, action, optional thumb). */
export const ACTIVITY_NOTIFICATION_TYPES = new Set([
  'post_like',
  'short_like',
  'post_comment',
  'people_suggestion',
  'community_suggestion',
  'new_companion',
  'group_topic_created',
  'dating_solo_match',
]);

export function isActivityNotificationType(type: string | null | undefined): boolean {
  return typeof type === 'string' && ACTIVITY_NOTIFICATION_TYPES.has(type);
}

export interface NotificationCursor {
  /** The server's own string, so no sub-millisecond precision is lost between pages. */
  createdAt: string;
  id: string;
}

/** Where the next (older) page starts: after the last row listed. */
export function nextNotificationCursor(items: readonly NotificationItem[]): NotificationCursor | null {
  const last = items[items.length - 1];
  return last ? { createdAt: last.created_at, id: last.id } : null;
}

/** PostgREST `or` filter for "strictly older than the cursor" in (created_at DESC, id DESC) order. */
export function olderThanFilter(cursor: NotificationCursor): string {
  return `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`;
}

/**
 * Whether `row` sorts after `than` in the list's order. Compared as instants, not as strings:
 * the same instant can be spelt with a different number of fractional digits.
 */
function sortsAfter(row: NotificationItem, than: NotificationItem): boolean {
  const a = Date.parse(row.created_at);
  const b = Date.parse(than.created_at);
  if (a !== b) return a < b;
  return row.id < than.id;
}

/** An older page joins the end of the list; nothing already listed is listed twice. */
export function appendNotificationPage(
  current: readonly NotificationItem[],
  page: readonly NotificationItem[],
): NotificationItem[] {
  const listed = new Set(current.map((item) => item.id));
  const older = page.filter((item) => !listed.has(item.id));
  return older.length === 0 ? [...current] : [...current, ...older];
}

/**
 * The newest page, read again (something arrived, or the device came back online), becomes the
 * top of the list. Rows below it are kept as they are. A row the list held within the head's
 * range that the head no longer has was deleted — on another device — and goes.
 *
 * A head shorter than a page is the whole list: the account has nothing older.
 */
export function mergeNotificationHead(
  current: readonly NotificationItem[],
  head: readonly NotificationItem[],
  pageSize: number = NOTIFICATIONS_PAGE_SIZE,
): NotificationItem[] {
  if (head.length < pageSize) return [...head];
  const oldestInHead = head[head.length - 1];
  const inHead = new Set(head.map((item) => item.id));
  const below = current.filter((item) => !inHead.has(item.id) && sortsAfter(item, oldestInHead));
  return [...head, ...below];
}
