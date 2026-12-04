/**
 * Group themes on the Home Feed — fetched through the Worker, never a direct
 * browser PostgREST call. Opening a card is /chat-group/:groupId?topic=:topicId.
 */

import { freshAccessToken } from './freshAccessToken';
import { topicIsViral } from './groupTopicViral';
import { platformUrl } from './platform';
import { normalizeUserText } from './textSecurity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLOR = /^#[0-9a-f]{6}$/i;

export const GROUP_TOPIC_FEED_LIMIT = 12;
/** One coloured card per discovery slot. */
export const TOPICS_PER_SLOT = 1;

export interface GroupTopicFeedCard {
  id: string;
  name: string;
  color: string;
  group_id: string;
  group_name: string;
  expires_at: string;
  created_at: string | null;
  is_member: boolean;
  /** Messages already in the topic — sparse ones carry the viral boost. */
  message_count: number;
  /** True while the sparse-message viral term still applies. */
  viral: boolean;
}

export function groupTopicChatHref(topic: Pick<GroupTopicFeedCard, 'group_id' | 'id'>): string {
  return `/chat-group/${topic.group_id}?topic=${topic.id}`;
}

export function normalizeGroupTopicFeedItems(rows: unknown, now = Date.now()): GroupTopicFeedCard[] {
  const list = Array.isArray(rows) ? rows : [];
  const out: GroupTopicFeedCard[] = [];
  const seen = new Set<string>();
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== 'string' || !UUID.test(r.id) || seen.has(r.id)) continue;
    if (typeof r.group_id !== 'string' || !UUID.test(r.group_id)) continue;
    const name = normalizeUserText(typeof r.name === 'string' ? r.name : '', 120).trim();
    if (!name) continue;
    if (typeof r.expires_at === 'string') {
      const expires = Date.parse(r.expires_at);
      if (Number.isFinite(expires) && expires <= now) continue;
    }
    const color = typeof r.color === 'string' && COLOR.test(r.color) ? r.color.toLowerCase() : '#000000';
    const messageCount = typeof r.message_count === 'number' && Number.isFinite(r.message_count)
      ? Math.max(0, Math.floor(r.message_count))
      : 0;
    seen.add(r.id);
    out.push({
      id: r.id,
      name,
      color,
      group_id: r.group_id,
      group_name: normalizeUserText(typeof r.group_name === 'string' ? r.group_name : '', 120).trim(),
      expires_at: typeof r.expires_at === 'string' ? r.expires_at : '',
      created_at: typeof r.created_at === 'string' ? r.created_at : null,
      is_member: r.is_member === true,
      message_count: messageCount,
      viral: r.viral === true || (r.viral !== false && topicIsViral(messageCount)),
    });
  }
  return out;
}

export async function fetchGroupTopicFeed(
  viewerId: string | undefined,
  limit = GROUP_TOPIC_FEED_LIMIT,
): Promise<GroupTopicFeedCard[]> {
  if (!viewerId) return [];
  try {
    const token = await freshAccessToken(viewerId);
    if (!token) return [];
    const response = await fetch(
      platformUrl(`/api/feed/group-topics?limit=${Math.max(1, Math.min(24, limit))}`),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) return [];
    const payload = await response.json() as { items?: unknown };
    return normalizeGroupTopicFeedItems(payload.items);
  } catch {
    return [];
  }
}

const exposureKey = (viewerId: string) => `group-topic-feed-seen:${viewerId}`;

export function readGroupTopicFeedSeen(viewerId: string | undefined): number {
  if (!viewerId) return 0;
  try {
    const value = Number(sessionStorage.getItem(exposureKey(viewerId)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function markGroupTopicFeedSeen(viewerId: string): void {
  try {
    sessionStorage.setItem(exposureKey(viewerId), String(Date.now()));
  } catch {
    /* Storage is optional. */
  }
}
