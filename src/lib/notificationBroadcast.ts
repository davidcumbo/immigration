/**
 * A private Broadcast that a new in-app notification exists.
 *
 * The row stays in public.notifications, which is the history and what a
 * reopened app reads. The socket only carries the row's id, to the one
 * account it belongs to (`user:<id>:notifications`). Title, body, links and
 * email fields are not on the wire. A scheduled row that is not due yet is
 * not announced; the table's own read rule hides it until it is.
 */
import { supabase } from './supabase';
import { patchSessionPulse } from './sessionPulse';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function notificationBroadcastTopic(userId: string): string {
  if (!UUID.test(userId)) throw new Error('notification topic requires the account id');
  return `user:${userId.toLowerCase()}:notifications`;
}

/** The persisted id, and nothing else. A payload without that id is ignored. */
export function notificationIdFromBroadcast(message: { payload?: unknown } | null | undefined): string | null {
  const body = message?.payload;
  if (!body || typeof body !== 'object') return null;
  const id = (body as { id?: unknown }).id;
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;
}

const arrivals = new Set<(id: string) => void>();

/** The notifications screen reads the table when one of these fires. The bell reads the pulse. */
export function subscribeNotificationArrivals(listener: (id: string) => void): () => void {
  arrivals.add(listener);
  return () => { arrivals.delete(listener); };
}

function announce(id: string): void {
  patchSessionPulse({ unreadNotifications: true });
  for (const listener of arrivals) listener(id);
}

/** Joins this account's notification topic. The caller removes the channel on sign-out. */
export async function openNotificationChannel(userId: string) {
  const topic = notificationBroadcastTopic(userId);
  const registered = `realtime:${topic}`;
  for (const channel of supabase.getChannels()) {
    if (channel.topic === registered) await supabase.removeChannel(channel);
  }
  return supabase
    .channel(topic, { config: { private: true } })
    .on('broadcast', { event: 'INSERT' }, (message: { payload?: unknown }) => {
      const id = notificationIdFromBroadcast(message as never);
      if (id) announce(id);
    })
    .subscribe();
}
