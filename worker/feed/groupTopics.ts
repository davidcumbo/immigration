/**
 * GET /api/feed/group-topics — live group themes for the Home Feed mix.
 *
 * Soft-empty on auth failure paths that already answered 401/429, and on any
 * database miss (RPC not applied yet, or ranking error): the feed must keep
 * drawing without a broken slot.
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const GROUP_TOPICS_FEED_ROUTE = '/api/feed/group-topics';
export const FEED_GROUP_TOPICS_RPC = 'feed_group_topics';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLOR_RE = /^#[0-9a-f]{6}$/i;

export type GroupTopicsJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type GroupTopicsDeps = {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string | null) => Promise<string | null>;
  allowRateLimit: (
    userId: string,
    kind: string,
    windowSeconds: number,
    max: number,
  ) => Promise<boolean>;
  callUserRpc: (
    fn: string,
    args: Record<string, unknown>,
    token: string,
  ) => Promise<{ ok: boolean; status: number; data: unknown }>;
  json: GroupTopicsJson;
};

export type GroupTopicFeedItem = {
  id: string;
  name: string;
  color: string;
  group_id: string;
  group_name: string;
  group_banner_url: string | null;
  group_flag: string;
  expires_at: string;
  created_at: string | null;
  is_member: boolean;
  message_count: number;
  recent_message_count: number;
  viral: boolean;
  participant_avatars: string[];
  participant_count: number;
};

const AVATAR_MAX = 3;

function normalizeParticipantAvatars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const href = entry.trim();
    if (!href || href.length > 2048) continue;
    if (!(href.startsWith('/') || /^https?:\/\//i.test(href))) continue;
    if (href.includes('\\') || href.startsWith('//')) continue;
    if (!out.includes(href)) out.push(href);
    if (out.length >= AVATAR_MAX) break;
  }
  return out;
}

function empty() {
  return { items: [] as GroupTopicFeedItem[] };
}

export function parseGroupTopicsLimit(url: URL): number {
  const raw = Number(url.searchParams.get('limit') || '12');
  return Number.isFinite(raw) ? Math.max(1, Math.min(24, Math.trunc(raw))) : 12;
}

export function normalizeGroupTopicRows(data: unknown, now = Date.now()): GroupTopicFeedItem[] {
  const payload = data && typeof data === 'object' ? (data as { items?: unknown }) : null;
  const rows = Array.isArray(payload?.items) ? payload!.items! : Array.isArray(data) ? data : [];
  const out: GroupTopicFeedItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== 'string' || !UUID_RE.test(r.id) || seen.has(r.id)) continue;
    if (typeof r.group_id !== 'string' || !UUID_RE.test(r.group_id)) continue;
    if (typeof r.name !== 'string' || !r.name.trim()) continue;
    if (typeof r.expires_at === 'string') {
      const expires = Date.parse(r.expires_at);
      if (Number.isFinite(expires) && expires <= now) continue;
    }
    const color = typeof r.color === 'string' && COLOR_RE.test(r.color) ? r.color.toLowerCase() : '#000000';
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
    let groupBannerUrl: string | null = null;
    if (typeof bannerRaw === 'string') {
      const href = bannerRaw.trim();
      if (
        href
        && href.length <= 2048
        && !href.includes('\\')
        && !href.startsWith('//')
        && (href.startsWith('/') || /^https?:\/\//i.test(href))
      ) {
        groupBannerUrl = href;
      }
    }
    const flagRaw = r.group_flag ?? r.groupFlag;
    const groupFlag = typeof flagRaw === 'string' ? flagRaw.trim().slice(0, 32) : '';
    seen.add(r.id);
    out.push({
      id: r.id,
      name: r.name.trim().slice(0, 120),
      color,
      group_id: r.group_id,
      group_name: typeof r.group_name === 'string' ? r.group_name.trim().slice(0, 120) : '',
      group_banner_url: groupBannerUrl,
      group_flag: groupFlag,
      expires_at: typeof r.expires_at === 'string' ? r.expires_at : '',
      created_at: typeof r.created_at === 'string' ? r.created_at : null,
      is_member: r.is_member === true,
      message_count: messageCount,
      recent_message_count: recentMessageCount,
      viral: r.viral === true
        || (r.viral !== false && (messageCount < 30 || recentMessageCount > 0)),
      participant_avatars: participantAvatars,
      participant_count: Math.max(participantCount, participantAvatars.length),
    });
  }
  return out;
}

export async function handleGroupTopicsFeed(
  request: Request,
  url: URL,
  deps: GroupTopicsDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'feed-group-topics', 60, 60))) {
    return deps.json({ error: 'Too many requests. Please slow down.' }, 429, { 'Retry-After': '60' });
  }

  const limit = parseGroupTopicsLimit(url);
  try {
    const result = await deps.callUserRpc(FEED_GROUP_TOPICS_RPC, { p_limit: limit }, token);
    if (!result.ok) {
      return deps.json(empty(), 200, { 'Cache-Control': 'no-store' });
    }
    return deps.json(
      { items: normalizeGroupTopicRows(result.data) },
      200,
      { 'Cache-Control': 'private, max-age=30', Vary: 'Authorization' },
    );
  } catch {
    return deps.json(empty(), 200, { 'Cache-Control': 'no-store' });
  }
}

/** Bind Worker env into the route deps (keeps index.ts thin). */
export function groupTopicsFeedDeps(
  env: SupabaseRpcEnv,
  helpers: Omit<GroupTopicsDeps, 'callUserRpc'>,
): GroupTopicsDeps {
  return {
    ...helpers,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}
