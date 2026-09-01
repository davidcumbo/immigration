/**
 * Cached "you might also like" block on a business/specialist page: other specialists in the
 * same category, a few communities, and a sample of those specialists' services.
 *
 * WHAT IS DELIBERATELY NOT HERE: the page's reviews. They are mutable by any viewer — a
 * visitor writes one and must see it immediately — and a five-minute cache in front of that
 * is a bug, not an optimisation. Reviews stay a direct client read. Same for everything the
 * owner edits (services, menus) and everything per-viewer (bookings, saved items).
 *
 * WHY THIS IS SAFE TO CACHE UNDER ONE (businessId) KEY
 * ----------------------------------------------------
 * Live RLS, read from pg_policies rather than a migration file (2026-09-01):
 *
 *   business_profiles  status='active' OR owner_id=auth.uid() OR is_admin()      + staff policy
 *   services           status='active' OR viewer owns the business OR is_admin() + staff policy
 *   community_groups   true
 *
 * Two of the three are viewer-dependent, and the staff policies (worker_has_permission) widen
 * them further. Cached naively, the first caller to warm a key would decide what everyone else
 * sees for the rest of the TTL — an owner or an admin browsing a specialist page would publish
 * their own inactive businesses and unapproved services into every other visitor's sidebar.
 * So `status=eq.active` is forced on both tables here regardless of who is asking, exactly as
 * in worker/cache/homeSidebar.ts and worker/cache/feed.ts.
 *
 * That forcing is also a correctness fix in its own right: the client's suggestions query had
 * no status filter at all (BusinessPage.tsx, `fetchSuggestions`), so an owner/admin/staff
 * member genuinely was being shown inactive businesses among the suggestions.
 *
 * The category that shapes the suggestions is read from the subject business's own row inside
 * this loader rather than accepted from the caller. That keeps the cache key a pure function
 * of the business id: caller-supplied key material would let anyone mint unlimited distinct
 * keys and fill the namespace with junk.
 *
 * Loads with the CALLER'S OWN JWT, never a service role; the route re-verifies the session
 * before this module is reached. See worker/cache/cache.ts for the tier and its measurements.
 */

import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { TTL } from './ttl';
import type { RedisEnv } from './redis';

const SUGGESTED_SPECIALISTS = 4;
const SUGGESTED_COMMUNITIES = 4;
/** Businesses whose services are sampled for the suggestions strip. Matches the client. */
const SERVICE_SOURCE_BUSINESSES = 3;

export interface BusinessSuggestions {
  specialists: Record<string, unknown>[];
  communities: Record<string, unknown>[];
  services: Record<string, unknown>[];
}

interface BusinessEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

/**
 * Structural only. Every list may legitimately be empty — a young catalogue has no other
 * specialists to suggest — so emptiness is cacheable here; what is rejected is a payload that
 * is not the right shape, which is what a truncated write or an older deploy would look like.
 */
export function isBusinessSuggestions(value: unknown): value is BusinessSuggestions {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return isRecordArray(payload.specialists)
    && isRecordArray(payload.communities)
    && isRecordArray(payload.services);
}

async function selectRest(
  env: BusinessEnv,
  token: string,
  path: string,
  params: Record<string, string>,
  resource: string,
): Promise<Record<string, unknown>[]> {
  const query = new URLSearchParams(params).toString();
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}?${query}`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      // The caller's own session, not a service role — see the module comment above.
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`business_suggestions_${resource}_${response.status}`);
  const rows = (await response.json()) as unknown;
  return isRecordArray(rows) ? rows : [];
}

export function loadBusinessSuggestions(
  env: BusinessEnv,
  token: string,
  businessId: string,
): Promise<BusinessSuggestions> {
  return cacheGetOrSet<BusinessSuggestions>(env, {
    key: cacheKeys.businessSuggestions(businessId),
    ttlSeconds: TTL.BUSINESS_SUGGESTIONS,
    resource: 'business_suggestions',
    validate: isBusinessSuggestions,
    load: async () => {
      // The subject business, purely to learn its first category (see the module comment on
      // why this is not taken from the caller).
      const subject = await selectRest(env, token, 'business_profiles', {
        select: 'id,categories',
        id: `eq.${businessId}`,
        status: 'eq.active',
        limit: '1',
      }, 'subject');
      const categories = subject[0]?.categories;
      const category = Array.isArray(categories) && typeof categories[0] === 'string'
        ? categories[0]
        : null;

      const specialistParams: Record<string, string> = {
        select: 'id,business_name,logo_url,categories,is_verified,public_id,bio',
        id: `neq.${businessId}`,
        // Forced regardless of who is asking — see the module comment above.
        status: 'eq.active',
        limit: String(SUGGESTED_SPECIALISTS),
      };
      if (category) specialistParams.categories = `cs.{"${category.replace(/"/g, '')}"}`;

      const [categorySpecialists, communities] = await Promise.all([
        selectRest(env, token, 'business_profiles', specialistParams, 'specialists'),
        selectRest(env, token, 'community_groups', {
          select: '*',
          limit: String(SUGGESTED_COMMUNITIES),
        }, 'communities'),
      ]);

      // Same top-up the client did: if the category is too narrow to fill the strip, widen to
      // any active business rather than showing a nearly empty rail.
      let specialists = categorySpecialists;
      if (specialists.length < 3) {
        const fallback = await selectRest(env, token, 'business_profiles', {
          select: 'id,business_name,logo_url,categories,is_verified,public_id,bio',
          id: `neq.${businessId}`,
          status: 'eq.active',
          limit: String(SUGGESTED_SPECIALISTS),
        }, 'specialists_fallback');
        const seen = new Set(specialists.map((row) => row.id));
        for (const row of fallback) {
          if (specialists.length >= SUGGESTED_SPECIALISTS) break;
          if (!seen.has(row.id)) {
            seen.add(row.id);
            specialists = [...specialists, row];
          }
        }
      }

      const sourceIds = specialists
        .slice(0, SERVICE_SOURCE_BUSINESSES)
        .map((row) => row.id)
        .filter((id): id is string => typeof id === 'string');

      const services = sourceIds.length === 0 ? [] : await selectRest(env, token, 'services', {
        select: 'id,business_id,title,price,currency,duration,description',
        business_id: `in.(${sourceIds.join(',')})`,
        // Already filtered client-side; kept explicit here for the same reason as above.
        status: 'eq.active',
      }, 'services');

      return { specialists, communities, services };
    },
  });
}
