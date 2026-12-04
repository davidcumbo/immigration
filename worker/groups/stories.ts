/**
 * GET /api/groups/stories?id=<group>&limit= — light cover queue of live turismo
 * stories by the group's current members (one per member). One database call
 * (`group_stories_page`) as the viewer, or the anon key when nobody is signed in.
 */
import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const GROUP_STORIES_ROUTE = '/api/groups/stories';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 12;
const BURST_MAX = 40;
const HOURLY_MAX = 400;

export interface GroupStoriesDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  allowRateLimit: (userId: string, kind: string, windowSeconds: number, max: number) => Promise<boolean>;
  json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
  clientIp?: (request: Request) => string;
}

export interface GroupStoriesQuery {
  id: string;
  limit: number;
}

/** The page's inputs, or null when one of them is not acceptable (a 400). */
export function parseGroupStoriesQuery(url: URL): GroupStoriesQuery | null {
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

/** True only for the route's own shape: a list of slim story rows. */
export function isGroupStoriesPage(value: unknown): boolean {
  return Array.isArray(value) && value.every(isStoryRow);
}

export async function handleGroupStories(
  request: Request,
  url: URL,
  env: SupabaseRpcEnv,
  deps: GroupStoriesDeps,
): Promise<Response> {
  const input = parseGroupStoriesQuery(url);
  if (!input) return deps.json({ error: 'Invalid request.' }, 400);

  const bearer = deps.getBearerToken(request);
  const userId = bearer ? await deps.getUserId(bearer) : null;
  const token = (bearer && userId) ? bearer : env.SUPABASE_ANON_KEY;
  const rateKey = userId ?? `ip:${(deps.clientIp?.(request) ?? 'anon').slice(0, 64)}`;

  if (!(await deps.allowRateLimit(rateKey, 'group-stories-burst', 60, BURST_MAX))
      || !(await deps.allowRateLimit(rateKey, 'group-stories', 3600, HOURLY_MAX))) {
    return deps.json({ error: 'Too many requests.' }, 429, { 'Retry-After': '60' });
  }

  const unavailable = () => deps.json({ error: 'This page is temporarily unavailable.' }, 503, { 'Retry-After': '10' });
  let result;
  try {
    result = await callUserRpc('group_stories_page', {
      p_group_id: input.id,
      p_limit: input.limit,
    }, token, env);
  } catch {
    return unavailable();
  }
  if (result.status === 401 || result.status === 403) {
    return deps.json({ error: 'Invalid or expired session.' }, 401);
  }
  if (!result.ok || !isGroupStoriesPage(result.data)) return unavailable();
  return deps.json(
    { stories: result.data },
    200,
    {
      // Short private cache for signed-in (blocks differ); a little longer for anon.
      'Cache-Control': userId ? 'private, max-age=45' : 'public, max-age=60',
      Vary: 'Authorization',
    },
  );
}
