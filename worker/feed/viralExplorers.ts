/**
 * GET /api/feed/viral-explorers — Visitas leaderboard for the Home Feed.
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const VIRAL_EXPLORERS_FEED_ROUTE = '/api/feed/viral-explorers';
export const FEED_VIRAL_EXPLORERS_RPC = 'feed_viral_explorers';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO2 = /^[A-Za-z]{2}$/;

export type ViralExplorersJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type ViralExplorersDeps = {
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
  json: ViralExplorersJson;
};

export type ViralExplorerRow = {
  id: string;
  full_name: string;
  username: string;
  avatar_url: string | null;
  visit_count: number;
  country_code: string | null;
  country_name: string;
};

function empty() {
  return { items: [] as ViralExplorerRow[] };
}

export function parseViralExplorersLimit(url: URL): number {
  const raw = Number(url.searchParams.get('limit') || '8');
  return Number.isFinite(raw) ? Math.max(1, Math.min(12, Math.trunc(raw))) : 8;
}

export function normalizeViralExplorerRows(data: unknown): ViralExplorerRow[] {
  const payload = data && typeof data === 'object' ? (data as { items?: unknown }) : null;
  const list = Array.isArray(payload?.items)
    ? payload!.items
    : Array.isArray(data)
      ? data
      : [];
  const out: ViralExplorerRow[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id) || seen.has(row.id.toLowerCase())) continue;
    const visitCount = typeof row.visit_count === 'number' && Number.isFinite(row.visit_count)
      ? Math.max(0, Math.floor(row.visit_count))
      : 0;
    if (visitCount < 1) continue;
    const codeRaw = typeof row.country_code === 'string' ? row.country_code.trim() : '';
    const countryCode = ISO2.test(codeRaw) ? codeRaw.toUpperCase() : null;
    const avatar = typeof row.avatar_url === 'string' ? row.avatar_url.trim() : '';
    seen.add(row.id.toLowerCase());
    out.push({
      id: row.id.toLowerCase(),
      full_name: typeof row.full_name === 'string' ? row.full_name.trim().slice(0, 120) : '—',
      username: typeof row.username === 'string' ? row.username.trim().slice(0, 64) : '',
      avatar_url: avatar && avatar.length <= 2048 ? avatar : null,
      visit_count: visitCount,
      country_code: countryCode,
      country_name: typeof row.country_name === 'string' ? row.country_name.trim().slice(0, 120) : '',
    });
  }
  return out;
}

export function viralExplorersFeedDeps(
  env: SupabaseRpcEnv,
  base: Omit<ViralExplorersDeps, 'callUserRpc'>,
): ViralExplorersDeps {
  return {
    ...base,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}

export async function handleViralExplorersFeed(
  request: Request,
  url: URL,
  deps: ViralExplorersDeps,
): Promise<Response> {
  const bearer = deps.getBearerToken(request);
  if (!bearer) return deps.json(empty(), 200);
  const userId = await deps.getUserId(bearer);
  if (!userId) return deps.json(empty(), 200);

  if (!(await deps.allowRateLimit(userId, 'feed-viral-explorers-burst', 60, 40))
    || !(await deps.allowRateLimit(userId, 'feed-viral-explorers-hour', 3600, 400))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const limit = parseViralExplorersLimit(url);
  const result = await deps.callUserRpc(FEED_VIRAL_EXPLORERS_RPC, { p_limit: limit }, bearer);
  if (!result.ok) {
    if (result.status === 404) return deps.json(empty(), 200);
    return deps.json(empty(), 200);
  }
  return deps.json({ items: normalizeViralExplorerRows(result.data) });
}
