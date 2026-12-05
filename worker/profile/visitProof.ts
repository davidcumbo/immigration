/**
 * GET /api/profile/visits/proof?id= — lightweight social-proof faces for the
 * profile header (one avatar per visited country).
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const PROFILE_VISITS_PROOF_ROUTE = '/api/profile/visits/proof';
export const PROFILE_VISITS_PROOF_RPC = 'profile_visits_proof';
export const PROFILE_VISITS_SUMMARY_RPC = 'profile_visits_summary';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO2 = /^[A-Za-z]{2}$/;

export type VisitProofJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type VisitProofDeps = {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  allowRateLimit: (userId: string, kind: string, windowSeconds: number, max: number) => Promise<boolean>;
  json: VisitProofJson;
  clientIp?: (request: Request) => string;
};

export type VisitProofFace = {
  country_code: string;
  user_id: string;
  avatar_url: string;
};

function emptyProof() {
  return { faces: [] as VisitProofFace[], country_key: '' };
}

function emptySummary() {
  return { count: 0, country_key: '' };
}

function normalizeAvatar(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const href = raw.trim();
  if (!href || href.length > 2048) return null;
  if (!(href.startsWith('/') || /^https?:\/\//i.test(href))) return null;
  if (href.includes('\\') || href.startsWith('//')) return null;
  return href;
}

export function normalizeVisitProof(data: unknown): { faces: VisitProofFace[]; country_key: string } {
  const payload = data && typeof data === 'object' ? data as Record<string, unknown> : null;
  const countryKey = typeof payload?.country_key === 'string' ? payload.country_key.trim() : '';
  const list = Array.isArray(payload?.faces) ? payload!.faces : [];
  const out: VisitProofFace[] = [];
  const seenCountry = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const codeRaw = typeof row.country_code === 'string' ? row.country_code.trim() : '';
    if (!ISO2.test(codeRaw)) continue;
    const code = codeRaw.toUpperCase();
    if (seenCountry.has(code)) continue;
    if (typeof row.user_id !== 'string' || !UUID.test(row.user_id)) continue;
    const avatar = normalizeAvatar(row.avatar_url);
    if (!avatar) continue;
    seenCountry.add(code);
    out.push({
      country_code: code,
      user_id: row.user_id.toLowerCase(),
      avatar_url: avatar,
    });
    if (out.length >= 12) break;
  }
  return { faces: out, country_key: countryKey };
}

export function normalizeVisitSummary(data: unknown): { count: number; country_key: string } {
  if (typeof data === 'number' && Number.isFinite(data)) {
    return { count: Math.max(0, Math.floor(data)), country_key: '' };
  }
  const payload = data && typeof data === 'object' ? data as Record<string, unknown> : null;
  const countRaw = Number(payload?.count);
  const count = Number.isFinite(countRaw) ? Math.max(0, Math.floor(countRaw)) : 0;
  const countryKey = typeof payload?.country_key === 'string' ? payload.country_key.trim() : '';
  return { count, country_key: countryKey };
}

export async function handleProfileVisitsProof(
  request: Request,
  url: URL,
  env: SupabaseRpcEnv,
  deps: VisitProofDeps,
): Promise<Response> {
  const id = (url.searchParams.get('id') ?? '').trim();
  if (!UUID.test(id)) return deps.json({ error: 'Invalid request.' }, 400);

  const bearer = deps.getBearerToken(request);
  const userId = bearer ? await deps.getUserId(bearer) : null;
  const token = (bearer && userId) ? bearer : env.SUPABASE_ANON_KEY;
  const rateKey = userId ?? `ip:${(deps.clientIp?.(request) ?? 'anon').slice(0, 64)}`;

  if (!(await deps.allowRateLimit(rateKey, 'profile-visits-proof-burst', 60, 40))
    || !(await deps.allowRateLimit(rateKey, 'profile-visits-proof-hour', 3600, 400))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const rawLimit = Number(url.searchParams.get('limit') || '8');
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(12, Math.trunc(rawLimit))) : 8;

  const result = await callUserRpc(
    PROFILE_VISITS_PROOF_RPC,
    { p_user_id: id.toLowerCase(), p_limit: limit },
    token,
    env,
  );
  if (!result.ok) {
    if (result.status === 404) return deps.json(emptyProof());
    return deps.json(emptyProof(), 200);
  }
  return deps.json(normalizeVisitProof(result.data));
}

/** Shared summary read used by the count route (count + country_key). */
export async function loadProfileVisitsSummary(
  profileId: string,
  token: string,
  env: SupabaseRpcEnv,
): Promise<{ count: number; country_key: string }> {
  const result = await callUserRpc(
    PROFILE_VISITS_SUMMARY_RPC,
    { p_user_id: profileId.toLowerCase() },
    token,
    env,
  );
  if (!result.ok) {
    if (result.status === 404) {
      // Fallback while summary migration is not applied yet.
      const legacy = await callUserRpc(
        'profile_visits_count',
        { p_user_id: profileId.toLowerCase() },
        token,
        env,
      );
      if (!legacy.ok) return emptySummary();
      return normalizeVisitSummary(legacy.data);
    }
    return emptySummary();
  }
  return normalizeVisitSummary(result.data);
}
