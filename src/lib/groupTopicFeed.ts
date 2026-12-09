/**
 * Group themes on the Home Feed — fetched through the Worker, never a direct
 * browser PostgREST call. Opening a card is /chat-group/:groupId?topic=:topicId.
 */

import { freshAccessToken } from './freshAccessToken';
import { topicIsViral } from './groupTopicViral';
import { platformUrl } from './platform';
import { safeHref } from './safeUrl';
import { normalizeUserText } from './textSecurity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLOR = /^#[0-9a-f]{6}$/i;

export const GROUP_TOPIC_FEED_LIMIT = 12;
/** One coloured card per discovery slot. */
export const TOPICS_PER_SLOT = 1;
/**
 * Shared width shell for a ranked theme card on Search and in the Home feed column.
 * Full column width (same as PostCard) — the group avatar sits inside the coloured face,
 * so there is no side/top gutter for an overhang.
 */
export const GROUP_TOPIC_DISCOVERY_GUTTER = 'w-full min-w-0';
/** Search stacks multiple discovery kinds; Home uses {@link GROUP_TOPIC_DISCOVERY_GUTTER} per slot. */
export const GROUP_TOPIC_DISCOVERY_SHELL = `${GROUP_TOPIC_DISCOVERY_GUTTER} flex flex-col gap-3 pb-3`;
/** Mutual-companion faces shown on the card (same stack as people suggestions). */
export const TOPIC_PARTICIPANT_AVATARS_MAX = 3;

export interface GroupTopicFeedCard {
  id: string;
  name: string;
  color: string;
  group_id: string;
  group_name: string;
  /** Group cover/banner when present (same source as community suggestion cards). */
  group_banner_url: string | null;
  /** Group flag emoji — used when there is no banner (flagcdn / glyph fallback). */
  group_flag: string;
  expires_at: string;
  created_at: string | null;
  is_member: boolean;
  /** Messages already in the topic — sparse ones carry the viral boost. */
  message_count: number;
  /** Messages in the recent conversation window (conversation heat). */
  recent_message_count: number;
  /** True while sparse and/or conversation heat still push the topic. */
  viral: boolean;
  /** Mutual companions who wrote in the topic or belong to its group (up to 3). */
  participant_avatars: string[];
  /** How many mutual-companion faces the ranking counted (may exceed the stack). */
  participant_count: number;
}

function normalizeParticipantAvatars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    const href = safeHref(entry, { allowRelative: true });
    if (href && !out.includes(href)) out.push(href);
    if (out.length >= TOPIC_PARTICIPANT_AVATARS_MAX) break;
  }
  return out;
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
    const recentRaw = Number(r.recent_message_count ?? r.recentMessageCount);
    const recentMessageCount = Number.isFinite(recentRaw)
      ? Math.max(0, Math.floor(recentRaw))
      : 0;
    const participantAvatars = normalizeParticipantAvatars(
      r.participant_avatars ?? r.participantAvatars,
    );
    const participantCountRaw = Number(r.participant_count ?? r.participantCount);
    const participantCount = Number.isFinite(participantCountRaw)
      ? Math.max(0, Math.floor(participantCountRaw))
      : participantAvatars.length;
    const bannerRaw = r.group_banner_url ?? r.groupBannerUrl;
    const groupBannerUrl = typeof bannerRaw === 'string'
      ? (safeHref(bannerRaw, { allowRelative: true }) ?? null)
      : null;
    const groupFlag = normalizeUserText(
      typeof (r.group_flag ?? r.groupFlag) === 'string'
        ? String(r.group_flag ?? r.groupFlag)
        : '',
      32,
    ).trim();
    seen.add(r.id);
    out.push({
      id: r.id,
      name,
      color,
      group_id: r.group_id,
      group_name: normalizeUserText(typeof r.group_name === 'string' ? r.group_name : '', 120).trim(),
      group_banner_url: groupBannerUrl,
      group_flag: groupFlag,
      expires_at: typeof r.expires_at === 'string' ? r.expires_at : '',
      created_at: typeof r.created_at === 'string' ? r.created_at : null,
      is_member: r.is_member === true,
      message_count: messageCount,
      recent_message_count: recentMessageCount,
      viral: r.viral === true
        || (r.viral !== false && topicIsViral(messageCount, recentMessageCount)),
      participant_avatars: participantAvatars,
      participant_count: Math.max(participantCount, participantAvatars.length),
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
