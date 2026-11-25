/**
 * GET /api/rec/similar-to — profiles similar to a just-accompanied seed.
 *
 * Scores against the SEED (companions / groups / city / origin / destination /
 * profession), then excludes people the viewer already accompanies. Soft-empty:
 * any failure answers `{ seed, items: [] }` so the client never shows a broken rail.
 */

import { callUserRpc, type SupabaseRpcEnv } from './supabaseRpc';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SIMILAR_TO_ROUTE = '/api/rec/similar-to';

export type SimilarToJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type SimilarToDeps = {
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
  json: SimilarToJson;
};

export function parseSimilarToParams(url: URL): { seed: string; limit: number } | { error: string; status: number } {
  const seed = (url.searchParams.get('seed') || '').trim();
  if (!UUID_RE.test(seed)) return { error: 'A valid seed profile id is required.', status: 400 };
  const raw = Number(url.searchParams.get('limit') || '12');
  const limit = Number.isFinite(raw) ? Math.max(1, Math.min(24, Math.trunc(raw))) : 12;
  return { seed, limit };
}

function empty(seed: string | null) {
  return { seed, items: [] as unknown[] };
}

export async function handleSimilarTo(
  request: Request,
  url: URL,
  deps: SimilarToDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'rec-similar', 60, 60))) {
    return deps.json({ error: 'Too many requests. Please slow down.' }, 429, { 'Retry-After': '60' });
  }

  const params = parseSimilarToParams(url);
  if ('error' in params) return deps.json({ error: params.error }, params.status);

  try {
    const result = await deps.callUserRpc(
      'rec_similar_to_seed',
      { p_seed: params.seed, p_limit: params.limit },
      token,
    );
    if (!result.ok || !result.data || typeof result.data !== 'object') {
      return deps.json(empty(params.seed), 200, { 'Cache-Control': 'no-store' });
    }
    const payload = result.data as { seed?: unknown; items?: unknown };
    const items = Array.isArray(payload.items) ? payload.items : [];
    return deps.json(
      { seed: typeof payload.seed === 'string' ? payload.seed : params.seed, items },
      200,
      { 'Cache-Control': 'private, max-age=30', Vary: 'Authorization' },
    );
  } catch {
    return deps.json(empty(params.seed), 200, { 'Cache-Control': 'no-store' });
  }
}

/** Bind Worker env into the route deps (keeps index.ts thin). */
export function similarToDeps(
  env: SupabaseRpcEnv,
  helpers: Omit<SimilarToDeps, 'callUserRpc'>,
): SimilarToDeps {
  return {
    ...helpers,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}
