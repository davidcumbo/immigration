/**
 * GET /api/stories/active-authors — distinct members with a live ready story.
 *
 * One Worker-backed read for the whole app so Avatar rings never call the
 * database per face. Soft-empty on miss. Uses `feed_pool_stories` (already
 * expiry-filtered) and collapses to author id → story ids.
 */

import { callUserRpc, type SupabaseRpcEnv } from './supabaseRpc';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const STORIES_ACTIVE_AUTHORS_ROUTE = '/api/stories/active-authors';
export const FEED_POOL_STORIES_RPC = 'feed_pool_stories';
/** Match feed_pool_stories ceiling so one author's full live set stays in the ring map. */
export const ACTIVE_AUTHORS_POOL_LIMIT = 400;

export type ActiveAuthorsJson = (
  body: unknown,
  status?: number,
  headers?: Record<string, string>,
) => Response;

export type ActiveAuthorsDeps = {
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
  json: ActiveAuthorsJson;
};

export type ActiveAuthorRow = { id: string; storyIds: string[] };

export function collapseActiveAuthors(rows: unknown): ActiveAuthorRow[] {
  if (!Array.isArray(rows)) return [];
  const byAuthor = new Map<string, string[]>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const userId = typeof r.user_id === 'string' ? r.user_id : '';
    const storyId = typeof r.id === 'string' ? r.id : '';
    if (!UUID.test(userId) || !UUID.test(storyId)) continue;
    const list = byAuthor.get(userId);
    if (list) {
      if (!list.includes(storyId)) list.push(storyId);
    } else {
      byAuthor.set(userId, [storyId]);
    }
  }
  return [...byAuthor.entries()].map(([id, storyIds]) => ({ id, storyIds }));
}

export async function handleStoriesActiveAuthors(
  request: Request,
  deps: ActiveAuthorsDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.' }, 401);

  // Shared across every Avatar on the device — one account must not flood the pool.
  if (!(await deps.allowRateLimit(userId, 'stories-active-authors', 60, 30))) {
    return deps.json({ error: 'Too many requests. Please slow down.' }, 429, { 'Retry-After': '60' });
  }

  try {
    const result = await deps.callUserRpc(
      FEED_POOL_STORIES_RPC,
      { p_limit: ACTIVE_AUTHORS_POOL_LIMIT },
      token,
    );
    if (!result.ok) {
      return deps.json({ authors: [] as ActiveAuthorRow[] }, 200, { 'Cache-Control': 'no-store' });
    }
    const authors = collapseActiveAuthors(result.data);
    return deps.json(
      { authors },
      200,
      { 'Cache-Control': 'private, max-age=45', Vary: 'Authorization' },
    );
  } catch {
    return deps.json({ authors: [] as ActiveAuthorRow[] }, 200, { 'Cache-Control': 'no-store' });
  }
}

export function storiesActiveAuthorsDeps(
  env: SupabaseRpcEnv,
  deps: Omit<ActiveAuthorsDeps, 'callUserRpc'>,
): ActiveAuthorsDeps {
  return {
    ...deps,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}
