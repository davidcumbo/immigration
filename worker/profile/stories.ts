/**
 * GET /api/profile/stories?id=<user>&limit= — that member's live turismo story
 * sequence (newest first). Prefers RPC `profile_stories_page`; if the function
 * is not applied yet, falls back to a PostgREST table read (RLS + expire filter)
 * so the profile sequence still appears.
 */

import { callUserRpc, callUserSelect, type SupabaseRpcEnv } from '../supabaseRpc';

export const PROFILE_STORIES_ROUTE = '/api/profile/stories';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 24;
const BURST_MAX = 40;
const HOURLY_MAX = 400;

export interface ProfileStoriesDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  allowRateLimit: (userId: string, kind: string, windowSeconds: number, max: number) => Promise<boolean>;
  json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
  clientIp?: (request: Request) => string;
}

export interface ProfileStoriesQuery {
  id: string;
  limit: number;
}

export function parseProfileStoriesQuery(url: URL): ProfileStoriesQuery | null {
  const id = (url.searchParams.get('id') ?? '').trim();
  if (!UUID.test(id)) return null;
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null || rawLimit === ''
    ? DEFAULT_LIMIT
    : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return null;
  return { id: id.toLowerCase(), limit };
}

function isStoryRow(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string'
    && typeof row.user_id === 'string'
    && typeof row.media_url === 'string';
}

export function isProfileStoriesPage(value: unknown): boolean {
  return Array.isArray(value) && value.every(isStoryRow);
}

/** True when PostgREST says the RPC is missing (migration not applied yet). */
export function isMissingRpc(result: { ok: boolean; status: number; data: unknown }): boolean {
  if (result.ok) return false;
  if (result.status === 404) return true;
  const code = result.data && typeof result.data === 'object'
    ? String((result.data as { code?: unknown }).code ?? '')
    : '';
  // PGRST202 = function not found in schema cache
  return code === 'PGRST202' || code === '42883';
}

async function viewerIsBlocked(
  viewerId: string,
  profileId: string,
  token: string,
  env: SupabaseRpcEnv,
): Promise<boolean> {
  if (viewerId === profileId) return false;
  try {
    const result = await callUserRpc(
      'users_are_blocked',
      { p_a: viewerId, p_b: profileId },
      token,
      env,
    );
    return result.ok && result.data === true;
  } catch {
    return false;
  }
}

/** Table read when `profile_stories_page` is not live yet. */
export async function loadProfileStoriesViaRest(
  profileId: string,
  limit: number,
  token: string,
  env: SupabaseRpcEnv,
  includeOwnShadowbanned = false,
): Promise<unknown[] | null> {
  const now = new Date().toISOString();
  const query = [
    `turismo_posts?user_id=eq.${encodeURIComponent(profileId)}`,
    includeOwnShadowbanned ? 'status=in.(ready,approved,shadowbanned)' : 'status=in.(ready,approved)',
    `or=(expires_at.is.null,expires_at.gt.${encodeURIComponent(now)})`,
    'select=id,user_id,media_url,media_type,created_at,expires_at,description,status',
    'order=created_at.desc',
    `limit=${limit}`,
  ].join('&');
  const result = await callUserSelect(query, token, env);
  if (!result.ok || !Array.isArray(result.data)) return null;
  return result.data;
}

export async function handleProfileStories(
  request: Request,
  url: URL,
  env: SupabaseRpcEnv,
  deps: ProfileStoriesDeps,
): Promise<Response> {
  const input = parseProfileStoriesQuery(url);
  if (!input) return deps.json({ error: 'Invalid request.' }, 400);

  const bearer = deps.getBearerToken(request);
  const userId = bearer ? await deps.getUserId(bearer) : null;
  const token = (bearer && userId) ? bearer : env.SUPABASE_ANON_KEY;
  const rateKey = userId ?? `ip:${(deps.clientIp?.(request) ?? 'anon').slice(0, 64)}`;

  if (!(await deps.allowRateLimit(rateKey, 'profile-stories-burst', 60, BURST_MAX))
      || !(await deps.allowRateLimit(rateKey, 'profile-stories', 3600, HOURLY_MAX))) {
    return deps.json({ error: 'Too many requests.' }, 429, { 'Retry-After': '60' });
  }

  const unavailable = () => deps.json({ error: 'This page is temporarily unavailable.' }, 503, { 'Retry-After': '10' });
  const okHeaders = {
    'Cache-Control': userId ? 'private, max-age=45' : 'public, max-age=60',
    Vary: 'Authorization',
  };

  let result;
  try {
    result = await callUserRpc('profile_stories_page', {
      p_user_id: input.id,
      p_limit: input.limit,
    }, token, env);
  } catch {
    result = null;
  }

  if (result && (result.status === 401 || result.status === 403)) {
    return deps.json({ error: 'Invalid or expired session.' }, 401);
  }

  if (result?.ok && isProfileStoriesPage(result.data)) {
    return deps.json({ stories: result.data }, 200, okHeaders);
  }

  // Migration not applied (or RPC briefly broken): fall back to the table under RLS.
  if (!result || isMissingRpc(result) || !result.ok) {
    if (userId && await viewerIsBlocked(userId, input.id, token, env)) {
      return deps.json({ stories: [] }, 200, okHeaders);
    }
    try {
      const rows = await loadProfileStoriesViaRest(input.id, input.limit, token, env, userId === input.id);
      if (rows && isProfileStoriesPage(rows)) {
        return deps.json({ stories: rows }, 200, okHeaders);
      }
    } catch {
      /* fall through */
    }
  }

  return unavailable();
}

/**
 * The author's own stories whose reach was limited. Shared story lists stay ready-only;
 * this read runs after those lists and is never stored in a shared cache.
 */
export async function loadOwnShadowbannedStories(
  userId: string,
  token: string,
  env: SupabaseRpcEnv,
): Promise<Record<string, unknown>[]> {
  try {
    const result = await callUserRpc('profile_stories_page', { p_user_id: userId, p_limit: 24 }, token, env);
    if (!result.ok || !Array.isArray(result.data)) return [];
    return result.data.filter((row): row is Record<string, unknown> => (
      !!row && typeof row === 'object' && (row as { status?: unknown }).status === 'shadowbanned'
      && typeof (row as { id?: unknown }).id === 'string'
    ));
  } catch {
    return [];
  }
}

export function mergeOwnShadowbannedStories<T extends { id?: unknown }>(
  shared: readonly T[],
  own: readonly Record<string, unknown>[],
): T[] {
  if (own.length === 0) return shared as T[];
  const seen = new Set(shared.map((row) => row.id));
  const extra = own.filter((row) => !seen.has(row.id)) as unknown as T[];
  return extra.length === 0 ? shared as T[] : [...extra, ...shared];
}
