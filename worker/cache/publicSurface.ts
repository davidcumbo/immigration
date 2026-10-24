/**
 * The platform's anonymous-readable surface.
 *
 * Everything in this file is served to callers with no session at all, so it gets a stricter
 * contract than the rest of the cache layer:
 *
 *   1. DATA SOURCE IS FIXED IN THE DATABASE. Every loader calls a SECURITY DEFINER RPC whose
 *      projection is written out in a migration (supabase/migrations/20260827130000_public_surface_rpcs.sql
 *      and 20260827160000_public_seo_detail_rpcs.sql for the first ones; each later entry names
 *      its own). Nothing here chooses columns; the database does. A bug in this file cannot widen
 *      what an anonymous caller receives — it can only fail to return what the RPC already allows.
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
import { cacheKeys, type PublicSeoShape } from './keys';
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
 * `anon` holds no table or column grant in schema `public`; what it may EXECUTE is granted
 * function by function — SECURITY DEFINER, the projection in the body, `revoke all … from
 * public` before the grant — and pinned by the disposable suite
 * (supabase/tests/specialist_profile_identity.sql, section ACL, for the newest). This helper is
 * pointed only at the entries of this file. Audit the live list rather than a count written
 * here (pg_trgm's operator functions show up in it too; they read no table):
 *
 *   select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 *   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute');
 *
 * Anything else this were pointed at would simply return 401/403 — the database, not this
 * helper, is what decides.
 */
async function callPublicRpc<T>(
  env: PublicEnv,
  fn: string,
  args: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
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

// --- SEO detail pages ---------------------------------------------------------------------

/**
 * The five entity pages that stay readable without a session, and the RPC behind each.
 *
 * A closed map, not a caller-supplied function name: the route hands over an entity key from
 * this object and nothing else, so no request can reach an RPC that is not on this list. The
 * `arg` name is fixed here too, so a caller cannot smuggle extra RPC arguments. `shape` is
 * the payload's version in the cache key (worker/cache/keys.ts): bump it with the RPC when
 * the envelope changes, or the old entries are served until their TTL runs out.
 */
const SEO_ENTITIES = {
  // One profile per person (supabase/migrations/20261023102000): `{ profile, specialist }` for
  // a profile id or a legacy page id, email and phone left out. 'v2' orphans the bare business
  // rows the previous RPC cached, so the new client never meets the old shape.
  specialist:    { rpc: 'public_specialist_profile', arg: 'p_id',     shape: 'v2' },
  blog:          { rpc: 'public_blog_post',          arg: 'p_slug',   shape: 'v1' },
  // HIMMIH Talent (supabase/migrations/20261004210000): open jobs of active organizations only.
  job:           { rpc: 'talent_get_public_job',     arg: 'p_job_id', shape: 'v1' },
  accommodation: { rpc: 'public_accommodation',      arg: 'p_id',     shape: 'v1' },
  event:         { rpc: 'public_event',              arg: 'p_id',     shape: 'v1' },
} as const satisfies Record<string, { rpc: string; arg: string; shape: PublicSeoShape }>;

export type SeoEntity = keyof typeof SEO_ENTITIES;

export function isSeoEntity(value: string): value is SeoEntity {
  return Object.prototype.hasOwnProperty.call(SEO_ENTITIES, value);
}

/**
 * Cached envelope rather than a bare row, so that "this id is not public" is itself cacheable.
 *
 * Without this, every crawler hit on a deleted, draft or suspended id would reach Postgres for
 * the whole TTL window — and those are exactly the ids a scraper enumerates. `found: false` is
 * held only briefly (TTL.NEGATIVE) so a newly published row appears almost immediately.
 */
export interface SeoDetailEnvelope {
  found: boolean;
  data: Record<string, unknown> | null;
}

export function isSeoDetailEnvelope(value: unknown): value is SeoDetailEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const envelope = value as Record<string, unknown>;
  if (typeof envelope.found !== 'boolean') return false;
  if (envelope.found) return typeof envelope.data === 'object' && envelope.data !== null;
  return envelope.data === null;
}

/**
 * Loads one public entity. Resolves to `found: false` for anything the database does not
 * consider public — a draft article, a suspended listing, a deactivated business, or an id
 * that never existed. The route renders all of those as an identical 404, so these endpoints
 * cannot be used to distinguish "hidden" from "absent".
 */
export function loadPublicSeoDetail(
  env: PublicEnv,
  entity: SeoEntity,
  id: string,
): Promise<SeoDetailEnvelope> {
  const { rpc, arg, shape } = SEO_ENTITIES[entity];
  return cacheGetOrSet<SeoDetailEnvelope>(env, {
    key: cacheKeys.publicSeoDetail(entity, id, shape),
    ttlSeconds: TTL.PUBLIC_SEO_DETAIL,
    // A negative is cheap to re-check and must not linger; a hit is worth holding.
    ttlForValue: seoDetailTtl,
    resource: `public_seo_${entity}`,
    validate: isSeoDetailEnvelope,
    load: async () => {
      const row = await callPublicRpc<Record<string, unknown> | null>(env, rpc, { [arg]: id });
      return row === null || row === undefined
        ? { found: false, data: null }
        : { found: true, data: row };
    },
  });
}

/** TTL actually applied to a payload — negatives expire far sooner than hits. */
export function seoDetailTtl(envelope: SeoDetailEnvelope): number {
  return envelope.found ? TTL.PUBLIC_SEO_DETAIL : TTL.NEGATIVE;
}

// --- Ad inventory (HIMMIH Ads delivery v2) ---------------------------------------------------

/**
 * The shape `public_ad_inventory()` returns (supabase/migrations/20261003120000). Only the
 * envelope is validated here; the units are rendered by the client through its own parser
 * (src/lib/ads/inventory.ts), which drops anything malformed rather than trusting it.
 */
export interface PublicAdInventory {
  version: number;
  generated_at: string;
  preview: boolean;
  config: Record<string, unknown>;
  units: Array<Record<string, unknown>>;
}

/**
 * DELIBERATE EXCEPTION to rule 3 at the top of this file: an empty `units` list IS a valid
 * answer. For geography and the sitemap an empty array can only mean a failed read; for ads,
 * "no campaign is running right now" is the ordinary state. A genuine upstream failure cannot
 * reach this validator as an empty list — callPublicRpc throws on any non-2xx, so nothing is
 * cached at all in that case. What IS refused is an envelope that is not the v2 shape.
 */
export function isAdInventory(value: unknown): value is PublicAdInventory {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const inventory = value as Record<string, unknown>;
  return inventory.version === 2
    && Array.isArray(inventory.units)
    && inventory.units.every((unit) => typeof unit === 'object' && unit !== null
      && typeof (unit as Record<string, unknown>).id === 'string')
    && typeof inventory.config === 'object' && inventory.config !== null;
}

/**
 * Every ad that may be shown right now, on every placement that is switched on, untargeted.
 *
 * No targeting happens here on purpose: this payload is held in Redis and at the Cloudflare
 * edge as ONE copy for every visitor, so anything per-caller would be served to the wrong
 * person. The client narrows the list to its reader; the server re-checks at ingestion what it
 * can know for itself (the reader's country from Cloudflare, caps, budgets, the flags).
 */
export function loadPublicAdInventory(env: PublicEnv): Promise<PublicAdInventory> {
  return cacheGetOrSet<PublicAdInventory>(env, {
    key: cacheKeys.publicAdInventory(),
    ttlSeconds: TTL.PUBLIC_AD_INVENTORY,
    resource: 'public_ad_inventory',
    validate: isAdInventory,
    load: () => callPublicRpc<PublicAdInventory>(env, 'public_ad_inventory'),
  });
}
