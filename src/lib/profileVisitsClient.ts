/**
 * Profile Visitas — browser → Worker only (no direct Postgres).
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

export interface ProfileVisit {
  id: string;
  place_name: string;
  country_code: string;
  country_name: string;
  lat: number;
  lon: number;
  visited_at: string;
}

export interface ProfileVisitCountry {
  code: string;
  name: string;
  places: ProfileVisit[];
}

function asVisit(value: unknown): ProfileVisit | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string'
    || typeof row.place_name !== 'string'
    || typeof row.country_code !== 'string'
    || typeof row.country_name !== 'string'
    || typeof row.lat !== 'number'
    || typeof row.lon !== 'number'
    || typeof row.visited_at !== 'string') {
    return null;
  }
  return {
    id: row.id,
    place_name: row.place_name,
    country_code: row.country_code,
    country_name: row.country_name,
    lat: row.lat,
    lon: row.lon,
    visited_at: row.visited_at,
  };
}

function asCountries(value: unknown): ProfileVisitCountry[] {
  if (!value || typeof value !== 'object') return [];
  const countries = (value as { countries?: unknown }).countries;
  if (!Array.isArray(countries)) return [];
  const out: ProfileVisitCountry[] = [];
  for (const entry of countries) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.code !== 'string' || typeof row.name !== 'string' || !Array.isArray(row.places)) continue;
    const places = row.places.map(asVisit).filter((p): p is ProfileVisit => p !== null);
    out.push({ code: row.code, name: row.name, places });
  }
  return out;
}

/** Soft-empty on any refusal — the profile must still open. */
export async function fetchProfileVisits(userId: string): Promise<{
  countries: ProfileVisitCountry[];
  total: number;
}> {
  try {
    const token = await freshAccessToken();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(
      platformUrl(`/api/profile/visits?id=${encodeURIComponent(userId)}`),
      { headers },
    );
    if (!response.ok) return { countries: [], total: 0 };
    const body = await response.json();
    const countries = asCountries(body);
    const total = typeof (body as { total?: unknown }).total === 'number'
      ? Math.max(0, Math.floor((body as { total: number }).total))
      : countries.reduce((n, c) => n + c.places.length, 0);
    return { countries, total };
  } catch {
    return { countries: [], total: 0 };
  }
}

export async function fetchProfileVisitsCount(userId: string): Promise<number> {
  try {
    const token = await freshAccessToken();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(
      platformUrl(`/api/profile/visits/count?id=${encodeURIComponent(userId)}`),
      { headers },
    );
    if (!response.ok) return 0;
    const body = await response.json() as { count?: unknown };
    return typeof body.count === 'number' && Number.isFinite(body.count)
      ? Math.max(0, Math.floor(body.count))
      : 0;
  } catch {
    return 0;
  }
}

/** Prefer this when the country set is needed to gate proof-face fetches. */
export { fetchProfileVisitSummary } from './profileVisitProof';

export type CheckInResult =
  | { ok: true; visit: ProfileVisit }
  | { ok: false; error: string };

/** Failure code, or null when the check-in succeeded. */
export function checkInFailure(result: CheckInResult): string | null {
  // Prefer `in` over `ok` narrowing — project tsc does not treat the boolean discriminant here.
  if ('visit' in result) return null;
  return result.error;
}

/** Owner check-in: only lat/lon leave the device; the Worker names the place. */
export async function checkInProfileVisit(lat: number, lon: number): Promise<CheckInResult> {
  try {
    const token = await freshAccessToken();
    if (!token) return { ok: false, error: 'auth_required' };
    const response = await fetch(platformUrl('/api/profile/visits/check-in'), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ lat, lon }),
    });
    const body = await response.json().catch(() => ({})) as {
      ok?: unknown;
      visit?: unknown;
      error?: unknown;
    };
    if (response.ok && body.ok === true) {
      const visit = asVisit(body.visit);
      if (visit) return { ok: true, visit };
    }
    const error = typeof body.error === 'string' ? body.error : 'failed';
    return { ok: false, error };
  } catch {
    return { ok: false, error: 'network' };
  }
}

export type LocationResolveResult =
  | { ok: true; countryCode: string; countryName: string; placeName: string; lat: number; lon: number }
  | { ok: false; error: string };

/** Failure code, or null when resolve succeeded. */
export function locationResolveFailure(result: LocationResolveResult): string | null {
  if ('countryCode' in result) return null;
  return result.error;
}

/**
 * GPS → Worker reverse-geocode only (no Visitas write).
 * Used to set the profile's current country from the platform country list.
 */
export async function resolveProfileLocation(lat: number, lon: number): Promise<LocationResolveResult> {
  try {
    const token = await freshAccessToken();
    if (!token) return { ok: false, error: 'auth_required' };
    const response = await fetch(platformUrl('/api/profile/location/resolve'), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ lat, lon }),
    });
    const body = await response.json().catch(() => ({})) as {
      ok?: unknown;
      countryCode?: unknown;
      countryName?: unknown;
      placeName?: unknown;
      lat?: unknown;
      lon?: unknown;
      error?: unknown;
    };
    if (
      response.ok
      && body.ok === true
      && typeof body.countryCode === 'string'
      && typeof body.countryName === 'string'
      && typeof body.placeName === 'string'
      && typeof body.lat === 'number'
      && typeof body.lon === 'number'
    ) {
      return {
        ok: true,
        countryCode: body.countryCode.toUpperCase(),
        countryName: body.countryName,
        placeName: body.placeName,
        lat: body.lat,
        lon: body.lon,
      };
    }
    const error = typeof body.error === 'string' ? body.error : 'failed';
    return { ok: false, error };
  } catch {
    return { ok: false, error: 'network' };
  }
}

/**
 * Auto-mark a Visitas check-in when the GPS current country differs from the
 * profile's origin country. Both codes must be present and unequal.
 */
export function shouldAutoMarkVisitFromCurrent(
  originCountryCode: string | null | undefined,
  currentCountryCode: string | null | undefined,
): boolean {
  const origin = String(originCountryCode ?? '').trim().toUpperCase();
  const current = String(currentCountryCode ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(origin) || !/^[A-Z]{2}$/.test(current)) return false;
  return origin !== current;
}
