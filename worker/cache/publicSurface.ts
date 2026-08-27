/**
 * The platform's anonymous-readable surface.
 *
 * Everything in this file is served to callers with no session at all, so it gets a stricter
 * contract than the rest of the cache layer:
 *
 *   1. DATA SOURCE IS FIXED IN THE DATABASE. Both loaders call a SECURITY DEFINER RPC whose
 *      projection is written out in supabase/migrations/20260827130000_public_surface_rpcs.sql.
 *      Nothing here chooses columns; the database does. A bug in this file cannot widen what
 *      an anonymous caller receives — it can only fail to return what the RPC already allows.
 *
 *   2. NO SERVICE ROLE. These calls carry the anon key and no user token. The Worker holds no
 *      service-role credential at all, which is why the RPC exists in the first place. That
 *      also means a compromised Worker gains nothing here beyond what the RPC already exposes.
 *
 *   3. VALIDATORS REJECT EMPTY. An empty result is what a failed upstream read degrades into.
 *      Caching that would blank every country dropdown, or hand Google an empty sitemap, for
 *      the whole TTL. Both validators below refuse it, so a transient failure stays transient.
 *
 * Adding anything to this file means adding to the platform's public API. Both the RPC and the
 * route are review points; treat them as one change, not two.
 */

import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { TTL } from './ttl';
import type { RedisEnv } from './redis';

interface PublicEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

/** Hard ceiling on the upstream RPC call, matching the Worker's other PostgREST timeouts. */
const RPC_TIMEOUT_MS = 10_000;

/**
 * Calls a public RPC with the anon key and no user token.
 *
 * `anon` holds EXECUTE on exactly two functions (verified in production: zero table grants,
 * zero column grants, two function grants). Anything else this were pointed at would simply
 * return 401/403 — the database, not this helper, is what decides.
 */
async function callPublicRpc<T>(env: PublicEnv, fn: string): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`public_rpc_${fn}_${response.status}`);
  return (await response.json()) as T;
}

// --- Geography for pre-auth screens -------------------------------------------------------

export interface PublicGeoRow {
  id: string;
  name: string;
  continent_id?: string | null;
}

export interface PublicReferenceGeo {
  continents: PublicGeoRow[];
  countries: PublicGeoRow[];
}

function isGeoRow(value: unknown): value is PublicGeoRow {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && typeof row.name === 'string';
}

export function isPublicReferenceGeo(value: unknown): value is PublicReferenceGeo {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  if (!Array.isArray(payload.continents) || !Array.isArray(payload.countries)) return false;
  if (payload.continents.length === 0 || payload.countries.length === 0) return false;
  return payload.continents.every(isGeoRow) && payload.countries.every(isGeoRow);
}

export function loadPublicReferenceGeo(env: PublicEnv): Promise<PublicReferenceGeo> {
  return cacheGetOrSet<PublicReferenceGeo>(env, {
    key: cacheKeys.publicReferenceGeo(),
    ttlSeconds: TTL.PUBLIC_REFERENCE_GEO,
    resource: 'public_reference_geo',
    validate: isPublicReferenceGeo,
    load: () => callPublicRpc<PublicReferenceGeo>(env, 'public_reference_geo'),
  });
}

// --- Sitemap identifiers ------------------------------------------------------------------

export interface SitemapEntry {
  id?: string;
  slug?: string;
  lastmod?: string | null;
}

export interface PublicSitemapData {
  specialists: SitemapEntry[];
  accommodations: SitemapEntry[];
  blog_posts: SitemapEntry[];
  jobs: SitemapEntry[];
}

function isSitemapEntry(value: unknown): value is SitemapEntry {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  // Exactly one of id/slug identifies the entity; a row carrying neither cannot build a URL.
  return typeof row.id === 'string' || typeof row.slug === 'string';
}

/**
 * Unlike geography, an individual entity list is allowed to be empty — a young platform may
 * genuinely have no accommodations. What is rejected is a payload missing its shape, or one
 * where every list is empty at once, which is the signature of a failed read rather than of a
 * quiet catalogue.
 */
export function isPublicSitemapData(value: unknown): value is PublicSitemapData {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  const lists = ['specialists', 'accommodations', 'blog_posts', 'jobs'] as const;
  for (const name of lists) {
    if (!Array.isArray(payload[name])) return false;
    if (!(payload[name] as unknown[]).every(isSitemapEntry)) return false;
  }
  return lists.some((name) => (payload[name] as unknown[]).length > 0);
}

export function loadPublicSitemapData(env: PublicEnv): Promise<PublicSitemapData> {
  return cacheGetOrSet<PublicSitemapData>(env, {
    key: cacheKeys.publicSitemap(),
    ttlSeconds: TTL.PUBLIC_SITEMAP,
    resource: 'public_sitemap',
    validate: isPublicSitemapData,
    load: () => callPublicRpc<PublicSitemapData>(env, 'public_sitemap_data'),
  });
}
