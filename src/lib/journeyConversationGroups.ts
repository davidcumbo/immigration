/**
 * Groups Panfilo conversation summaries for the Muse sidebar history.
 * Buckets use the viewer's local calendar day (Date local getters).
 */

export type ConversationTimeBucket = 'today' | 'yesterday' | 'last7Days' | 'older';

export interface GroupableConversation {
  id: string;
  title: string;
  updatedAt: number;
  kind?: string;
  archived?: boolean;
  messageCount?: number;
}

export interface ConversationGroup {
  bucket: ConversationTimeBucket;
  items: GroupableConversation[];
}

const DAY_MS = 86_400_000;

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function conversationTimeBucket(updatedAt: number, now = Date.now()): ConversationTimeBucket {
  const today = startOfLocalDay(now);
  const day = startOfLocalDay(updatedAt);
  if (day === today) return 'today';
  if (day === today - DAY_MS) return 'yesterday';
  if (day > today - 7 * DAY_MS) return 'last7Days';
  return 'older';
}

const BUCKET_ORDER: readonly ConversationTimeBucket[] = ['today', 'yesterday', 'last7Days', 'older'];

/** Groups conversations newest-first within each bucket; empty buckets omitted. */
export function groupConversationsByTime(
  conversations: readonly GroupableConversation[],
  now = Date.now(),
): ConversationGroup[] {
  const buckets = new Map<ConversationTimeBucket, GroupableConversation[]>();
  for (const bucket of BUCKET_ORDER) buckets.set(bucket, []);

  const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  for (const item of sorted) {
    const bucket = conversationTimeBucket(item.updatedAt, now);
    buckets.get(bucket)!.push(item);
  }

  return BUCKET_ORDER
    .map((bucket) => ({ bucket, items: buckets.get(bucket)! }))
    .filter((group) => group.items.length > 0);
}

/** Sidebar title: stored title, else a short placeholder key consumer translates. */
export function conversationDisplayTitle(title: string, emptyFallback: string): string {
  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed : emptyFallback;
}
