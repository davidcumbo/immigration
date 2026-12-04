/**
 * GET /api/rec/suggest — ranked people / community (and other) surfaces.
 *
 * The browser used to call `rec_recommend` directly. Every suggestion rail
 * (Home, Shorts, Stories, Search) now asks this route so the Worker owns the
 * rate limit and the queue — soft-empty on miss so a ranking failure never
 * blanks a surface.
 */

import { callUserRpc, type SupabaseRpcEnv } from './supabaseRpc';

export const REC_SUGGEST_ROUTE = '/api/rec/suggest';
export const REC_RECOMMEND_RPC = 'rec_recommend';

/** Closed list mirroring `RecSurface` / the SQL dispatcher. */
export const REC_SUGGEST_SURFACES = [
  'home_feed',
  'stories',
  'people',
  'specialists',
  'services',
  'communities',
  'jobs',
  'accommodation',
  'events',
  'blog',
] as const;

export type RecSuggestSurface = (typeof REC_SUGGEST_SURFACES)[number];

export type RecSuggestJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type RecSuggestDeps = {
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
  json: RecSuggestJson;
};

function empty(surface: RecSuggestSurface) {
  return { surface, personalized: false, items: [] as unknown[] };
}

export function parseRecSuggestParams(
  url: URL,
): { surface: RecSuggestSurface; limit: number; offset: number } | { error: string; status: number } {
  const surface = (url.searchParams.get('surface') || '').trim() as RecSuggestSurface;
  if (!(REC_SUGGEST_SURFACES as readonly string[]).includes(surface)) {
    return { error: 'A valid recommendation surface is required.', status: 400 };
  }
  const rawLimit = Number(url.searchParams.get('limit') || '12');
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(80, Math.trunc(rawLimit))) : 12;
  const rawOffset = Number(url.searchParams.get('offset') || '0');
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(500, Math.trunc(rawOffset))) : 0;
  return { surface, limit, offset };
}

export async function handleRecSuggest(
  request: Request,
  url: URL,
  deps: RecSuggestDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.' }, 401);

  // One account cannot starve the ranking queue for everyone else.
  if (!(await deps.allowRateLimit(userId, 'rec-suggest', 60, 60))) {
    return deps.json({ error: 'Too many requests. Please slow down.' }, 429, { 'Retry-After': '60' });
  }

  const params = parseRecSuggestParams(url);
  if ('error' in params) return deps.json({ error: params.error }, params.status);

  try {
    const result = await deps.callUserRpc(
      REC_RECOMMEND_RPC,
      {
        p_surface: params.surface,
        p_limit: params.limit,
        p_offset: params.offset,
      },
      token,
    );
    if (!result.ok || !result.data || typeof result.data !== 'object') {
      return deps.json(empty(params.surface), 200, { 'Cache-Control': 'no-store' });
    }
    const payload = result.data as { surface?: unknown; personalized?: unknown; items?: unknown };
    const items = Array.isArray(payload.items) ? payload.items : [];
    return deps.json(
      {
        surface: typeof payload.surface === 'string' ? payload.surface : params.surface,
        personalized: payload.personalized === true,
        items,
      },
      200,
      { 'Cache-Control': 'private, max-age=30', Vary: 'Authorization' },
    );
  } catch {
    return deps.json(empty(params.surface), 200, { 'Cache-Control': 'no-store' });
  }
}

export function recSuggestDeps(
  env: SupabaseRpcEnv,
  helpers: Omit<RecSuggestDeps, 'callUserRpc'>,
): RecSuggestDeps {
  return {
    ...helpers,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}
