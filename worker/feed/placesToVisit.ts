/**
 * GET /api/feed/places-to-visit — Visitas suggestions for the Home Feed mix.
 * Soft-empty when auth fails or the RPC is not applied yet.
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const PLACES_TO_VISIT_FEED_ROUTE = '/api/feed/places-to-visit';
export const FEED_PLACES_TO_VISIT_RPC = 'feed_places_to_visit';

const ISO2 = /^[A-Za-z]{2}$/;
const AVATAR_MAX = 3;
const PLACE_NAME_MAX = 200;

export type PlacesToVisitJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type PlacesToVisitDeps = {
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
  json: PlacesToVisitJson;
};

export type PlacesToVisitPlace = {
  place_name: string;
  place_name_norm: string;
  visit_count: number;
  proof_avatars: string[];
  proof_count: number;
  lat: number | null;
  lon: number | null;
};

export type PlacesToVisitCountry = {
  id: string;
  country_code: string;
  country_name: string;
  reason: string;
  place_total: number;
  places: PlacesToVisitPlace[];
};

function empty() {
  return { items: [] as PlacesToVisitCountry[] };
}

export function parsePlacesToVisitLimit(url: URL): number {
  const raw = Number(url.searchParams.get('limit') || '6');
  return Number.isFinite(raw) ? Math.max(1, Math.min(12, Math.trunc(raw))) : 6;
}

function normalizeProofAvatars(raw: unknown): string[] {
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

function normalizePlace(raw: unknown): PlacesToVisitPlace | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const placeName = typeof row.place_name === 'string' ? row.place_name.trim() : '';
  const placeNorm = typeof row.place_name_norm === 'string' ? row.place_name_norm.trim() : '';
  if (!placeName || placeName.length > PLACE_NAME_MAX) return null;
  if (!placeNorm) return null;
  const visitCount = typeof row.visit_count === 'number' && Number.isFinite(row.visit_count)
    ? Math.max(0, Math.floor(row.visit_count))
    : 0;
  const proofAvatars = normalizeProofAvatars(row.proof_avatars ?? row.proofAvatars);
  const proofRaw = Number(row.proof_count ?? row.proofCount);
  const proofCount = Number.isFinite(proofRaw)
    ? Math.max(0, Math.floor(proofRaw))
    : proofAvatars.length;
  const latRaw = Number(row.lat);
  const lonRaw = Number(row.lon);
  const lat = Number.isFinite(latRaw) && latRaw >= -90 && latRaw <= 90 ? latRaw : null;
  const lon = Number.isFinite(lonRaw) && lonRaw >= -180 && lonRaw <= 180 ? lonRaw : null;
  return {
    place_name: placeName.slice(0, PLACE_NAME_MAX),
    place_name_norm: placeNorm.slice(0, PLACE_NAME_MAX),
    visit_count: visitCount,
    proof_avatars: proofAvatars,
    proof_count: Math.max(proofCount, proofAvatars.length),
    lat,
    lon,
  };
}

export function normalizePlacesToVisitRows(data: unknown): PlacesToVisitCountry[] {
  const payload = data && typeof data === 'object' ? (data as { items?: unknown }) : null;
  const list = Array.isArray(payload?.items)
    ? payload!.items
    : Array.isArray(data)
      ? data
      : [];
  const out: PlacesToVisitCountry[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const codeRaw = typeof row.country_code === 'string' ? row.country_code.trim() : '';
    if (!ISO2.test(codeRaw)) continue;
    const countryCode = codeRaw.toUpperCase();
    const id = typeof row.id === 'string' && row.id.trim()
      ? row.id.trim().toLowerCase()
      : countryCode.toLowerCase();
    if (seen.has(id)) continue;
    const countryName = typeof row.country_name === 'string'
      ? row.country_name.trim().slice(0, 120)
      : countryCode;
    const reason = typeof row.reason === 'string' ? row.reason.trim().slice(0, 40) : 'discovery';
    const placesRaw = Array.isArray(row.places) ? row.places : [];
    const places: PlacesToVisitPlace[] = [];
    for (const place of placesRaw) {
      const normalized = normalizePlace(place);
      if (normalized) places.push(normalized);
      if (places.length >= 5) break;
    }
    if (places.length === 0) continue;
    const totalRaw = Number(row.place_total);
    const placeTotal = Number.isFinite(totalRaw)
      ? Math.max(places.length, Math.floor(totalRaw))
      : places.length;
    seen.add(id);
    out.push({
      id,
      country_code: countryCode,
      country_name: countryName || countryCode,
      reason,
      place_total: placeTotal,
      places,
    });
  }
  return out;
}

export function placesToVisitFeedDeps(
  env: SupabaseRpcEnv,
  base: Omit<PlacesToVisitDeps, 'callUserRpc'>,
): PlacesToVisitDeps {
  return {
    ...base,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}

export async function handlePlacesToVisitFeed(
  request: Request,
  url: URL,
  deps: PlacesToVisitDeps,
): Promise<Response> {
  const bearer = deps.getBearerToken(request);
  if (!bearer) return deps.json(empty(), 401);
  const userId = await deps.getUserId(bearer);
  if (!userId) return deps.json(empty(), 401);

  if (!(await deps.allowRateLimit(userId, 'feed-places-to-visit-burst', 60, 30))
    || !(await deps.allowRateLimit(userId, 'feed-places-to-visit-hour', 3600, 200))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const limit = parsePlacesToVisitLimit(url);
  const result = await deps.callUserRpc(FEED_PLACES_TO_VISIT_RPC, { p_limit: limit }, bearer);
  if (!result.ok) {
    if (result.status === 404) return deps.json(empty());
    return deps.json(empty(), 503);
  }
  return deps.json({ items: normalizePlacesToVisitRows(result.data) });
}
