/**
 * A private Broadcast that a new in-app notification exists.
 *
 * The row stays in public.notifications (history). The socket carries the id
 * plus display fields for browser OS alerts (title/content/type/link_path) and
 * push_wanted — the same public.notification_wanted(…, 'push') result native
 * FCM uses (push_enabled + muted categories). Email params stay off the wire.
 * A scheduled row that is not due yet is not announced; the table's own read
 * rule hides it until it is.
 */
import { supabase } from './supabase';
import { getUnreadCounts, patchUnreadCounts, refreshUnreadCounts } from './unreadCounts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** After an optimistic +1, re-read the edge counter so the digit matches himmih-unread-counters. */
const EDGE_SYNC_AFTER_ANNOUNCE_MS = 1_500;
let edgeSyncTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleUnreadEdgeSync(): void {
  if (typeof setTimeout === 'undefined') return;
  if (edgeSyncTimer !== null) clearTimeout(edgeSyncTimer);
  edgeSyncTimer = setTimeout(() => {
    edgeSyncTimer = null;
    void refreshUnreadCounts({ force: true });
  }, EDGE_SYNC_AFTER_ANNOUNCE_MS);
}

export function notificationBroadcastTopic(userId: string): string {
  if (!UUID.test(userId)) throw new Error('notification topic requires the account id');
  return `user:${userId.toLowerCase()}:notifications`;
}

/** The persisted id, and nothing else required for list refresh. */
export function notificationIdFromBroadcast(message: { payload?: unknown } | null | undefined): string | null {
  const body = message?.payload;
  if (!body || typeof body !== 'object') return null;
  const id = (body as { id?: unknown }).id;
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;
}

export interface NotificationBroadcastAlert {
  id: string;
  type: string;
  title: string;
  content: string;
  linkPath: string | null;
  /** Same answer as notification_wanted(user, type, 'push') at insert time. */
  pushWanted: boolean;
}

/** Display fields for a browser Notification — whitelist only; never email_params. */
export function notificationAlertFromBroadcast(
  message: { payload?: unknown } | null | undefined,
): NotificationBroadcastAlert | null {
  const body = message?.payload;
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;
  const id = typeof raw.id === 'string' && UUID.test(raw.id) ? raw.id.toLowerCase() : null;
  if (!id) return null;
  // Without the server gate, do not invent a client-side prefs path for popups.
  if (typeof raw.push_wanted !== 'boolean') return null;
  const type = typeof raw.type === 'string' ? raw.type.slice(0, 80) : '';
  const title = typeof raw.title === 'string' ? raw.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  const content = typeof raw.content === 'string' ? raw.content.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  const linkRaw = typeof raw.link_path === 'string' ? raw.link_path.trim().slice(0, 512) : '';
  const linkPath = linkRaw.startsWith('/') && !linkRaw.startsWith('//') ? linkRaw : null;
  return { id, type, title, content, linkPath, pushWanted: raw.push_wanted };
}

type ArrivalListener = (id: string, message?: { payload?: unknown }) => void;

const arrivals = new Set<ArrivalListener>();

/** The notifications screen reads the table when one of these fires. The bell uses unread counts. */
export function subscribeNotificationArrivals(listener: ArrivalListener): () => void {
  arrivals.add(listener);
  return () => { arrivals.delete(listener); };
}

function announce(id: string, message?: { payload?: unknown }): void {
  // Optimistic digit now; the DB trigger also bumps himmih-unread-counters.
  // A short edge GET after this covers missed deltas / multi-device without waiting for the poll.
  patchUnreadCounts({ notifications: getUnreadCounts().notifications + 1 });
  scheduleUnreadEdgeSync();
  for (const listener of arrivals) listener(id, message);
}

/** Joins this account's notification topic. The caller removes the channel on sign-out. */
export async function openNotificationChannel(userId: string) {
  const topic = notificationBroadcastTopic(userId);
  const registered = `realtime:${topic}`;
  for (const channel of supabase.getChannels()) {
    if (channel.topic === registered) await supabase.removeChannel(channel);
  }
  const channel = supabase
    .channel(topic, { config: { private: true } })
    .on('broadcast', { event: 'INSERT' }, (message: { payload?: unknown }) => {
      const id = notificationIdFromBroadcast(message as never);
      if (id) announce(id, message);
    });
  // Private topics only deliver after SUBSCRIBED. Catch up from the edge then so a
  // comment that landed while we were connecting still lights the bell without leave/re-enter.
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') void refreshUnreadCounts({ force: true });
  });
  return channel;
}
