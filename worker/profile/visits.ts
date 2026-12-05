/**
 * Profile Visitas — list / count / GPS check-in.
 * Reverse geocode runs only on the Worker (never trust a client place label).
 * GET  /api/profile/visits?id=
 * GET  /api/profile/visits/count?id=
 * POST /api/profile/visits/check-in  { lat, lon }
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const PROFILE_VISITS_ROUTE = '/api/profile/visits';
export const PROFILE_VISITS_COUNT_ROUTE = '/api/profile/visits/count';
export const PROFILE_VISITS_CHECK_IN_ROUTE = '/api/profile/visits/check-in';
/** GPS → country/place only (no Visitas write). Used to set the profile's current country. */
export const PROFILE_LOCATION_RESOLVE_ROUTE = '/api/profile/location/resolve';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO2 = /^[A-Za-z]{2}$/;

const LIST_DEFAULT = 200;
const LIST_MAX = 500;
const LIST_BURST = 40;
const LIST_HOURLY = 400;
const CHECKIN_BURST = 3;
const CHECKIN_HOURLY = 12;
const CHECKIN_DAILY = 30;
const GEOCODE_TIMEOUT_MS = 8_000;
const PLACE_NAME_MAX = 200;
const COUNTRY_NAME_MAX = 120;

/** Public reverse-geocode host (OpenStreetMap Nominatim). */
const REVERSE_GEOCODE_URL = 'https://nominatim.openstreetmap.org/reverse';
/** Required by the geocoder's usage policy. */
const REVERSE_GEOCODE_UA = 'HIMMIHTRIP/1.0 (profile-visits; https://immitrip.com)';

export interface ProfileVisitsDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  allowRateLimit: (userId: string, kind: string, windowSeconds: number, max: number) => Promise<boolean>;
  json: (body: unknown, status?: number, headers?: Record<string, string>) => Response;
  clientIp?: (request: Request) => string;
  readBoundedJson: <T>(request: Request, maxBytes?: number) => Promise<T>;
  fetch?: typeof fetch;
}

export interface ProfileVisitRow {
  id: string;
  place_name: string;
  country_code: string;
  country_name: string;
  lat: number;
  lon: number;
  visited_at: string;
}

export interface ProfileVisitCountryGroup {
  code: string;
  name: string;
  places: ProfileVisitRow[];
}

export function parseProfileIdQuery(url: URL): { id: string; limit: number } | null {
  const id = (url.searchParams.get('id') ?? '').trim();
  if (!UUID.test(id)) return null;
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null || rawLimit === ''
    ? LIST_DEFAULT
    : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > LIST_MAX) return null;
  return { id: id.toLowerCase(), limit };
}

function isVisitRow(value: unknown): value is ProfileVisitRow {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string'
    && typeof row.place_name === 'string'
    && typeof row.country_code === 'string'
    && typeof row.country_name === 'string'
    && typeof row.lat === 'number'
    && typeof row.lon === 'number'
    && typeof row.visited_at === 'string';
}

export function groupVisitsByCountry(rows: ProfileVisitRow[]): ProfileVisitCountryGroup[] {
  const order: string[] = [];
  const map = new Map<string, ProfileVisitCountryGroup>();
  for (const row of rows) {
    const code = row.country_code.toUpperCase();
    let group = map.get(code);
    if (!group) {
      group = { code, name: row.country_name, places: [] };
      map.set(code, group);
      order.push(code);
    }
    group.places.push(row);
  }
  return order.map((code) => map.get(code)!);
}

function roundCoord(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

export function parseCheckInBody(body: unknown): { lat: number; lon: number } | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const lat = Number((body as { lat?: unknown }).lat);
  const lon = Number((body as { lon?: unknown }).lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat: roundCoord(lat), lon: roundCoord(lon) };
}

/** Pick a human place label from a reverse-geocode address blob. */
export function placeNameFromAddress(address: Record<string, unknown>, displayName: string): string {
  const keys = [
    'attraction', 'tourism', 'amenity', 'building', 'neighbourhood', 'suburb',
    'village', 'town', 'city_district', 'city', 'municipality', 'county', 'state',
  ];
  for (const key of keys) {
    const value = address[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim().slice(0, PLACE_NAME_MAX);
    }
  }
  const first = displayName.split(',')[0]?.trim() ?? '';
  return (first || displayName).slice(0, PLACE_NAME_MAX);
}

export function parseReverseGeocode(payload: unknown): {
  placeName: string;
  countryCode: string;
  countryName: string;
} | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const row = payload as Record<string, unknown>;
  const address = row.address;
  if (typeof address !== 'object' || address === null || Array.isArray(address)) return null;
  const addr = address as Record<string, unknown>;
  const codeRaw = typeof addr.country_code === 'string' ? addr.country_code.trim() : '';
  if (!ISO2.test(codeRaw)) return null;
  const countryName = typeof addr.country === 'string' ? addr.country.trim() : '';
  if (!countryName) return null;
  const display = typeof row.display_name === 'string' ? row.display_name : countryName;
  const placeName = typeof row.name === 'string' && row.name.trim()
    ? row.name.trim().slice(0, PLACE_NAME_MAX)
    : placeNameFromAddress(addr, display);
  if (!placeName) return null;
  return {
    placeName,
    countryCode: codeRaw.toUpperCase(),
    countryName: countryName.slice(0, COUNTRY_NAME_MAX),
  };
}

async function reverseGeocode(
  lat: number,
  lon: number,
  fetchImpl: typeof fetch,
): Promise<ReturnType<typeof parseReverseGeocode>> {
  const url = new URL(REVERSE_GEOCODE_URL);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('zoom', '18');

  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': REVERSE_GEOCODE_UA,
      },
      signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return null;
  }
  return parseReverseGeocode(payload);
}

export async function handleProfileVisitsList(
  request: Request,
  url: URL,
  env: SupabaseRpcEnv,
  deps: ProfileVisitsDeps,
): Promise<Response> {
  const input = parseProfileIdQuery(url);
  if (!input) return deps.json({ error: 'Invalid request.' }, 400);

  const bearer = deps.getBearerToken(request);
  const userId = bearer ? await deps.getUserId(bearer) : null;
  const token = (bearer && userId) ? bearer : env.SUPABASE_ANON_KEY;
  const rateKey = userId ?? `ip:${(deps.clientIp?.(request) ?? 'anon').slice(0, 64)}`;

  if (!(await deps.allowRateLimit(rateKey, 'profile-visits-burst', 60, LIST_BURST))
    || !(await deps.allowRateLimit(rateKey, 'profile-visits-hour', 3600, LIST_HOURLY))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const result = await callUserRpc(
    'profile_visits_list',
    { p_user_id: input.id, p_limit: input.limit },
    token,
    env,
  );
  if (!result.ok) {
    if (result.status === 404) return deps.json({ countries: [], total: 0 });
    return deps.json({ error: 'Unavailable.' }, 503);
  }
  const rows = Array.isArray(result.data) ? result.data.filter(isVisitRow) : [];
  return deps.json({
    countries: groupVisitsByCountry(rows),
    total: rows.length,
  });
}

export async function handleProfileVisitsCount(
  request: Request,
  url: URL,
  env: SupabaseRpcEnv,
  deps: ProfileVisitsDeps,
): Promise<Response> {
  const id = (url.searchParams.get('id') ?? '').trim();
  if (!UUID.test(id)) return deps.json({ error: 'Invalid request.' }, 400);

  const bearer = deps.getBearerToken(request);
  const userId = bearer ? await deps.getUserId(bearer) : null;
  const token = (bearer && userId) ? bearer : env.SUPABASE_ANON_KEY;
  const rateKey = userId ?? `ip:${(deps.clientIp?.(request) ?? 'anon').slice(0, 64)}`;

  if (!(await deps.allowRateLimit(rateKey, 'profile-visits-count-burst', 60, LIST_BURST))
    || !(await deps.allowRateLimit(rateKey, 'profile-visits-count-hour', 3600, LIST_HOURLY))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  const result = await callUserRpc(
    'profile_visits_count',
    { p_user_id: id.toLowerCase() },
    token,
    env,
  );
  if (!result.ok) {
    if (result.status === 404) return deps.json({ count: 0 });
    return deps.json({ error: 'Unavailable.' }, 503);
  }
  const count = typeof result.data === 'number' && Number.isFinite(result.data)
    ? Math.max(0, Math.floor(result.data))
    : 0;
  return deps.json({ count });
}

export async function handleProfileVisitsCheckIn(
  request: Request,
  env: SupabaseRpcEnv,
  deps: ProfileVisitsDeps,
): Promise<Response> {
  const bearer = deps.getBearerToken(request);
  if (!bearer) return deps.json({ error: 'Sign in required.' }, 401);
  const userId = await deps.getUserId(bearer);
  if (!userId) return deps.json({ error: 'Sign in required.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'profile-visits-checkin-burst', 60, CHECKIN_BURST))
    || !(await deps.allowRateLimit(userId, 'profile-visits-checkin-hour', 3600, CHECKIN_HOURLY))
    || !(await deps.allowRateLimit(userId, 'profile-visits-checkin-day', 86400, CHECKIN_DAILY))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  let body: unknown;
  try {
    body = await deps.readBoundedJson(request, 512);
  } catch {
    return deps.json({ error: 'Invalid request.' }, 400);
  }
  const coords = parseCheckInBody(body);
  if (!coords) return deps.json({ error: 'Invalid coordinates.' }, 400);

  const fetchImpl = deps.fetch ?? fetch;
  const geo = await reverseGeocode(coords.lat, coords.lon, fetchImpl);
  if (!geo) return deps.json({ error: 'Location unavailable.' }, 502);

  const result = await callUserRpc(
    'profile_visits_check_in',
    {
      p_place_name: geo.placeName,
      p_country_code: geo.countryCode,
      p_country_name: geo.countryName,
      p_lat: coords.lat,
      p_lon: coords.lon,
    },
    bearer,
    env,
  );

  if (!result.ok) {
    if (result.status === 404) return deps.json({ error: 'Visits off.' }, 404);
    return deps.json({ error: 'Could not save visit.' }, 503);
  }

  const data = result.data;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return deps.json({ error: 'Could not save visit.' }, 503);
  }
  const payload = data as { ok?: unknown; error?: unknown; visit?: unknown };
  if (payload.ok !== true) {
    const code = typeof payload.error === 'string' ? payload.error : 'failed';
    const status = code === 'duplicate' ? 409
      : code === 'limit' ? 403
        : code === 'auth_required' ? 401
          : 400;
    return deps.json({ error: code }, status);
  }
  if (!isVisitRow(payload.visit)) {
    return deps.json({ error: 'Could not save visit.' }, 503);
  }
  return deps.json({ ok: true, visit: payload.visit });
}

/**
 * Resolve the caller's GPS to a place + ISO country without writing a Visitas row.
 * The profile editor uses this for "país atual"; Visitas check-in stays a separate call
 * when current ≠ origin.
 */
export async function handleProfileLocationResolve(
  request: Request,
  deps: ProfileVisitsDeps,
): Promise<Response> {
  const bearer = deps.getBearerToken(request);
  if (!bearer) return deps.json({ error: 'Sign in required.' }, 401);
  const userId = await deps.getUserId(bearer);
  if (!userId) return deps.json({ error: 'Sign in required.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'profile-location-resolve-burst', 60, CHECKIN_BURST))
    || !(await deps.allowRateLimit(userId, 'profile-location-resolve-hour', 3600, CHECKIN_HOURLY))
    || !(await deps.allowRateLimit(userId, 'profile-location-resolve-day', 86400, CHECKIN_DAILY))) {
    return deps.json({ error: 'Too many requests.' }, 429);
  }

  let body: unknown;
  try {
    body = await deps.readBoundedJson(request, 512);
  } catch {
    return deps.json({ error: 'Invalid request.' }, 400);
  }
  const coords = parseCheckInBody(body);
  if (!coords) return deps.json({ error: 'Invalid coordinates.' }, 400);

  const fetchImpl = deps.fetch ?? fetch;
  const geo = await reverseGeocode(coords.lat, coords.lon, fetchImpl);
  if (!geo) return deps.json({ error: 'Location unavailable.' }, 502);

  return deps.json({
    ok: true,
    countryCode: geo.countryCode,
    countryName: geo.countryName,
    placeName: geo.placeName,
    lat: coords.lat,
    lon: coords.lon,
  });
}
