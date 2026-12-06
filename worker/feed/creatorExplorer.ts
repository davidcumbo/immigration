/**
 * GET /api/feed/creator-explorer — specialists with most bookings + top viewed content.
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const CREATOR_EXPLORER_ROUTE = '/api/feed/creator-explorer';
export const CREATOR_EXPLORER_RPC = 'creator_explorer';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CreatorExplorerJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type CreatorExplorerDeps = {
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
  json: CreatorExplorerJson;
};

export type CreatorExplorerCreator = {
  id: string;
  business_id: string;
  full_name: string;
  username: string;
  avatar_url: string | null;
  is_verified: boolean;
  booking_count: number;
  companion_count: number;
  content_views: number;
};

export type CreatorExplorerContent = {
  id: string;
  kind: 'post' | 'short' | 'article' | 'video';
  title: string;
  content: string | null;
  image_url: string | null;
  video_url: string | null;
  background_id: string | null;
  text_align: string | null;
  vertical_align: string | null;
  poster_path: string | null;
  thumbnail_path: string | null;
  slug: string | null;
  recommend_yes_count: number;
  engagement_score: number;
  views_count: number;
  author_id: string;
  author_name: string;
  author_username: string;
  author_avatar: string | null;
};

function empty() {
  return { creators: [] as CreatorExplorerCreator[], content: [] as CreatorExplorerContent[] };
}

export function parseCreatorExplorerLimit(url: URL): number {
  const raw = Number(url.searchParams.get('limit') || '12');
  return Number.isFinite(raw) ? Math.max(1, Math.min(24, Math.trunc(raw))) : 12;
}

function nonNegInt(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

export function normalizeCreatorExplorer(data: unknown): {
  creators: CreatorExplorerCreator[];
  content: CreatorExplorerContent[];
} {
  const payload = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const creatorsRaw = Array.isArray(payload?.creators) ? payload!.creators : [];
  const contentRaw = Array.isArray(payload?.content) ? payload!.content : [];

  const creators: CreatorExplorerCreator[] = [];
  const seenCreators = new Set<string>();
  for (const entry of creatorsRaw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id) || seenCreators.has(row.id.toLowerCase())) continue;
    const businessId = typeof row.business_id === 'string' && UUID.test(row.business_id)
      ? row.business_id.toLowerCase()
      : '';
    if (!businessId) continue;
    const avatar = typeof row.avatar_url === 'string' ? row.avatar_url.trim() : '';
    seenCreators.add(row.id.toLowerCase());
    creators.push({
      id: row.id.toLowerCase(),
      business_id: businessId,
      full_name: typeof row.full_name === 'string' ? row.full_name.trim().slice(0, 120) : '—',
      username: typeof row.username === 'string' ? row.username.trim().slice(0, 64) : '',
      avatar_url: avatar && avatar.length <= 2048 ? avatar : null,
      is_verified: row.is_verified === true,
      booking_count: nonNegInt(row.booking_count),
      companion_count: nonNegInt(row.companion_count),
      content_views: nonNegInt(row.content_views),
    });
  }

  const content: CreatorExplorerContent[] = [];
  const seenContent = new Set<string>();
  for (const entry of contentRaw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id)) continue;
    const kind = row.kind === 'short' ? 'short'
      : row.kind === 'post' ? 'post'
      : row.kind === 'article' ? 'article'
      : row.kind === 'video' ? 'video'
      : null;
    if (!kind) continue;
    const key = `${kind}:${row.id.toLowerCase()}`;
    if (seenContent.has(key)) continue;
    if (typeof row.author_id !== 'string' || !UUID.test(row.author_id)) continue;
    const image = typeof row.image_url === 'string' ? row.image_url.trim() : '';
    const video = typeof row.video_url === 'string' ? row.video_url.trim() : '';
    const avatar = typeof row.author_avatar === 'string' ? row.author_avatar.trim() : '';
    const contentText = typeof row.content === 'string' ? row.content.trim().slice(0, 180) : '';
    const background = typeof row.background_id === 'string' ? row.background_id.trim().slice(0, 120) : '';
    const poster = typeof row.poster_path === 'string' ? row.poster_path.trim().slice(0, 512) : '';
    const thumb = typeof row.thumbnail_path === 'string' ? row.thumbnail_path.trim().slice(0, 512) : '';
    const textAlign = typeof row.text_align === 'string' ? row.text_align.trim().slice(0, 16) : '';
    const verticalAlign = typeof row.vertical_align === 'string' ? row.vertical_align.trim().slice(0, 16) : '';
    const slug = typeof row.slug === 'string' ? row.slug.trim().slice(0, 160) : '';
    // Articles need a slug to open /blog/:slug — drop incomplete rows.
    if (kind === 'article' && !slug) continue;
    seenContent.add(key);
    content.push({
      id: row.id.toLowerCase(),
      kind,
      title: typeof row.title === 'string' ? row.title.trim().slice(0, 120) : '—',
      content: contentText || null,
      image_url: image && image.length <= 2048 ? image : null,
      video_url: video && video.length <= 2048 ? video : null,
      background_id: background || null,
      text_align: textAlign || null,
      vertical_align: verticalAlign || null,
      poster_path: poster || null,
      thumbnail_path: thumb || null,
      slug: slug || null,
      recommend_yes_count: nonNegInt(row.recommend_yes_count),
      engagement_score: nonNegInt(row.engagement_score),
      views_count: nonNegInt(row.views_count),
      author_id: row.author_id.toLowerCase(),
      author_name: typeof row.author_name === 'string' ? row.author_name.trim().slice(0, 120) : '—',
      author_username: typeof row.author_username === 'string' ? row.author_username.trim().slice(0, 64) : '',
      author_avatar: avatar && avatar.length <= 2048 ? avatar : null,
    });
  }

  return { creators, content };
}

export function creatorExplorerDeps(
  env: SupabaseRpcEnv,
  base: Omit<CreatorExplorerDeps, 'callUserRpc'>,
): CreatorExplorerDeps {
  return {
    ...base,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}

export async function handleCreatorExplorer(
  request: Request,
  url: URL,
  deps: CreatorExplorerDeps,
): Promise<Response> {
  const bearer = deps.getBearerToken(request);
  if (!bearer) return deps.json(empty(), 200);
  const userId = await deps.getUserId(bearer);
  if (!userId) return deps.json(empty(), 200);

  if (!(await deps.allowRateLimit(userId, 'feed-creator-explorer-burst', 60, 40))
    || !(await deps.allowRateLimit(userId, 'feed-creator-explorer-hour', 3600, 400))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const limit = parseCreatorExplorerLimit(url);
  const result = await deps.callUserRpc(CREATOR_EXPLORER_RPC, { p_limit: limit }, bearer);
  if (!result.ok) return deps.json(empty(), 200);
  return deps.json(normalizeCreatorExplorer(result.data));
}
