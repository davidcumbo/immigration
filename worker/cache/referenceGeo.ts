/**
 * Cached geography reference data (continents + countries).
 *
 * WHY THIS RESOURCE IS SAFE TO CACHE UNDER ONE GLOBAL KEY
 * -------------------------------------------------------
 * Redis does not understand Row Level Security, so a global key is only defensible when the
 * underlying policy has no per-caller predicate. Both tables qualify. This was verified
 * against the live database rather than read off a migration file — the migrations are
 * misleading here, because 20260515000000_restrict_all_to_authenticated.sql's
 * `TO authenticated USING (auth.role() = 'authenticated')` policies were later replaced.
 * The state actually in production is:
 *
 *   pg_policies:  countries_select_all / continents_select_all  SELECT  USING (true)
 *   grants:       authenticated -> SELECT;  anon -> no grant of any kind
 *
 * `USING (true)` has no auth.uid(), no ownership join, no country/blocklist/membership
 * predicate, so every caller who is allowed to read these tables receives a byte-identical
 * result set. The gate that keeps logged-out visitors out is the missing GRANT, which
 * PostgREST checks before RLS is even evaluated (20260827104755 revoked all anon access).
 *
 * Both halves matter. The `USING (true)` half is why one cached copy is correct for every
 * caller; the GRANT half is why "every caller" means "every authenticated caller". Caching
 * this therefore discloses nothing the caller could not already read for themselves.
 *
 * The authorization decision is NOT cached. The route re-verifies the caller's session
 * against Supabase Auth on every single request before this module is reached. The cache
 * answers "what is the data", never "may this caller have it" — and since 20260827104755
 * revoked all anon access, an unauthenticated caller is refused outright rather than served
 * a cached copy.
 *
 * The load path also uses the caller's own JWT rather than a service-role key, so if the
 * policy above is ever tightened the query starts returning less for everyone, instead of a
 * privileged snapshot leaking through the cache. That is the difference between a cache that
 * degrades safely and one that becomes a privilege-escalation vector.
 */

import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { TTL } from './ttl';
import type { RedisEnv } from './redis';

/** Rows are passed through exactly as PostgREST returns them so this is a drop-in for the
 *  direct `supabase.from('countries')` query the client used to run. */
export interface GeoRow {
  id: string | number;
  name: string;
  continent_id?: string | number | null;
}

export interface ReferenceGeo {
  continents: GeoRow[];
  countries: GeoRow[];
}

interface GeoEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

function isGeoRow(value: unknown): value is GeoRow {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  const idOk = typeof row.id === 'string' || typeof row.id === 'number';
  return idOk && typeof row.name === 'string';
}

/**
 * Payload validator — the guard against a cached value written by an older deploy, a
 * truncated write, or anything else that is no longer the shape this code expects. A
 * failure is treated as a miss and the key is dropped (see cacheGet).
 *
 * The non-empty check matters: an empty array is exactly what a *failed* PostgREST read
 * degrades into, and caching that for 45 minutes would blank out every country dropdown on
 * the platform. Refusing to cache it means a transient Supabase error stays transient.
 */
export function isReferenceGeo(value: unknown): value is ReferenceGeo {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  if (!Array.isArray(payload.continents) || !Array.isArray(payload.countries)) return false;
  if (payload.continents.length === 0 || payload.countries.length === 0) return false;
  return payload.continents.every(isGeoRow) && payload.countries.every(isGeoRow);
}

async function selectAll(
  env: GeoEnv,
  token: string,
  table: 'continents' | 'countries',
  select: string,
): Promise<GeoRow[]> {
  const params = new URLSearchParams({ select, order: 'name.asc' });
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      // The caller's session, not a service role. RLS is evaluated for this user exactly as
      // it would have been for the browser's own query.
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`reference_geo_${table}_${response.status}`);
  const rows = (await response.json()) as unknown;
  return Array.isArray(rows) ? (rows as GeoRow[]) : [];
}

/**
 * Returns the full geography reference set, from Redis when warm and from Postgres
 * otherwise. Throws only if Postgres itself fails — a Redis outage produces a slower
 * answer, never an error.
 */
export function loadReferenceGeo(env: GeoEnv, token: string): Promise<ReferenceGeo> {
  return cacheGetOrSet<ReferenceGeo>(env, {
    key: cacheKeys.referenceGeo(),
    ttlSeconds: TTL.REFERENCE_GEO,
    resource: 'reference_geo',
    validate: isReferenceGeo,
    load: async () => {
      // One payload for the whole platform instead of the per-continent round trip each
      // page used to make. ~250 country rows of two small columns — a few tens of KB, well
      // inside both the Upstash value limit and a sensible response size.
      const [continents, countries] = await Promise.all([
        selectAll(env, token, 'continents', 'id,name'),
        selectAll(env, token, 'countries', 'id,name,continent_id'),
      ]);
      return { continents, countries };
    },
  });
}
