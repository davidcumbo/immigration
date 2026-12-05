/**
 * GET /api/country/visitors?code=PT&limit=48
 * Visitors who checked in (Visitas) in a country — for the country Turismo tab.
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const COUNTRY_VISITORS_ROUTE = '/api/country/visitors';
export const COUNTRY_PROFILE_VISITORS_RPC = 'country_profile_visitors';

const ISO2 = /^[A-Za-z]{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CountryVisitorsJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type CountryVisitorsDeps = {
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
  json: CountryVisitorsJson;
  clientIp?: (request: Request) => string;
  anonKey: string;
};

export type CountryVisitorItem = {
  id: string;
  full_name: string;
  username: string;
  avatar_url: string | null;
  place_name: string;
  visited_at: string;
};

function empty() {
  return { items: [] as CountryVisitorItem[], total: 0 };
}

export function parseCountryVisitorsQuery(url: URL): { code: string; limit: number } | null {
  const code = (url.searchParams.get('code') ?? '').trim();
  if (!ISO2.test(code)) return null;
  const raw = Number(url.searchParams.get('limit') || '48');
  const limit = Number.isFinite(raw) ? Math.max(1, Math.min(96, Math.trunc(raw))) : 48;
  return { code: code.toUpperCase(), limit };
}

function normalizeAvatar(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const href = raw.trim();
  if (!href || href.length > 2048) return null;
  if (!(href.startsWith('/') || /^https?:\/\//i.test(href))) return null;
  if (href.includes('\\') || href.startsWith('//')) return null;
  return href;
}

export function normalizeCountryVisitorRows(data: unknown): { items: CountryVisitorItem[]; total: number } {
  const payload = data && typeof data === 'object' ? data as { items?: unknown; total?: unknown } : null;
  const list = Array.isArray(payload?.items) ? payload!.items : [];
  const out: CountryVisitorItem[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id) || seen.has(row.id)) continue;
    const placeName = typeof row.place_name === 'string' ? row.place_name.trim().slice(0, 200) : '';
    if (!placeName) continue;
    const visitedAt = typeof row.visited_at === 'string' ? row.visited_at : '';
    if (!visitedAt) continue;
    seen.add(row.id);
    out.push({
      id: row.id.toLowerCase(),
      full_name: typeof row.full_name === 'string' ? row.full_name.trim().slice(0, 120) : '',
      username: typeof row.username === 'string' ? row.username.trim().slice(0, 64) : '',
      avatar_url: normalizeAvatar(row.avatar_url),
      place_name: placeName,
      visited_at: visitedAt,
    });
  }
  const totalRaw = Number(payload?.total);
  const total = Number.isFinite(totalRaw) ? Math.max(out.length, Math.floor(totalRaw)) : out.length;
  return { items: out, total };
}

export function countryVisitorsDeps(
  env: SupabaseRpcEnv,
  base: Omit<CountryVisitorsDeps, 'callUserRpc' | 'anonKey'>,
): CountryVisitorsDeps {
  return {
    ...base,
    anonKey: env.SUPABASE_ANON_KEY,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}

export async function handleCountryVisitors(
  request: Request,
  url: URL,
  deps: CountryVisitorsDeps,
): Promise<Response> {
  const input = parseCountryVisitorsQuery(url);
  if (!input) return deps.json({ error: 'Invalid request.' }, 400);

  const bearer = deps.getBearerToken(request);
  const userId = bearer ? await deps.getUserId(bearer) : null;
  const token = (bearer && userId) ? bearer : deps.anonKey;
  const rateKey = userId ?? `ip:${(deps.clientIp?.(request) ?? 'anon').slice(0, 64)}`;

  if (!(await deps.allowRateLimit(rateKey, 'country-visitors-burst', 60, 40))
    || !(await deps.allowRateLimit(rateKey, 'country-visitors-hour', 3600, 400))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const result = await deps.callUserRpc(
    COUNTRY_PROFILE_VISITORS_RPC,
    { p_country_code: input.code, p_limit: input.limit },
    token,
  );
  if (!result.ok) {
    if (result.status === 404) return deps.json(empty());
    return deps.json(empty(), 503);
  }
  return deps.json(normalizeCountryVisitorRows(result.data));
}
