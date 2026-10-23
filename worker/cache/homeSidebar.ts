/**
 * Cached Home feed sidebar: recent jobs, active accommodations, active/verified businesses,
 * published blog posts. This is deliberately NOT the feed itself — the personalized post
 * stream stays a direct, uncached, per-caller Supabase read (see src/components/Feed.tsx).
 * Only this secondary, non-personalized rail is cacheable.
 *
 * WHY THIS RESOURCE IS SAFE TO CACHE UNDER ONE GLOBAL KEY
 * -------------------------------------------------------
 * Redis does not understand Row Level Security, so a global key is only defensible when every
 * query behind it is filtered down to the subset that is visible to every authenticated caller
 * identically — verified against the live `pg_policies`, not read off a migration file:
 *
 *   jobs:               HIMMIH Talent's talent_list_open_jobs() RPC — open jobs of active organizations
 *                       only, identical for every signed-in caller (no per-caller column), empty while
 *                       business.talent.enabled is off. Replaces the retired public.jobs board.
 *   accommodations:     accommodations_select_public       SELECT USING (status = 'active')  — query filters status=eq.active
 *   blog_posts:         blog_posts_select                  SELECT USING (is_published OR is_admin()) — query filters is_published=eq.true
 *   business_profiles:  business_profiles_select_public     SELECT USING (status = 'active' OR owner_id = uid OR is_admin()) — query filters status=eq.active
 *
 * Each table also carries an additional permissive policy that admits MORE rows to a specific
 * caller (an owner's own pending listing, an admin's full view, a worker permission). None of
 * that matters here, because every query below explicitly filters to the same subset the public
 * branch already allows — the extra branches can only add rows the query doesn't ask for, never
 * change what a caller sees among the rows it does ask for. That is what makes the result
 * byte-identical for every authenticated caller regardless of which policy branch would apply to
 * them individually.
 *
 * (`business_profiles` is the one table whose direct client-side query historically had no
 * `status` filter at all — meaning an admin or a business owner could see a different set of up
 * to 3 rows than everyone else. The filter added here is both what makes this table safe to
 * cache globally and a correctness fix in its own right: the Home sidebar should show the same
 * "active businesses" preview to everyone, not an admin's own moderation queue.)
 *
 * The load path uses the CALLER'S OWN JWT, never a service-role key — if any of the four
 * policies above is ever tightened, this query starts returning less for everyone instead of a
 * privileged snapshot leaking through the cache (same reasoning as worker/cache/referenceGeo.ts).
 * The authorization decision itself is never cached: the route re-verifies the caller's session
 * against Supabase Auth on every request before this module is reached.
 */

import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { TTL } from './ttl';
import type { RedisEnv } from './redis';

/** One open HIMMIH Talent job, as talent_list_open_jobs() returns it (the fields the rail shows). */
export interface SidebarJob {
  id: string;
  title: string;
  city: string | null;
  country_code: string;
  workplace: string;
  organization: { name: string; verified: boolean };
}

export interface SidebarAccommodation {
  id: string;
  title: string;
  price: number;
  currency: string | null;
  location_city: string | null;
  location_country: string | null;
  property_type: string | null;
  images: string[] | null;
}

export interface SidebarSpecialist {
  id: string;
  /**
   * The person behind the page. A specialist's page is their profile (one profile per person,
   * 2026-10-23), so the rail links to /profile/<owner_id>; the query keeps a page without an
   * owner out, since it has no profile to open.
   */
  owner_id: string;
  business_name: string | null;
  categories: string[] | null;
  logo_url: string | null;
  is_verified: boolean | null;
}

export interface SidebarBlogPost {
  id: string;
  title: string;
  slug: string;
  category: string | null;
  cover_image: string | null;
  read_time: number | null;
  is_news: boolean | null;
  /**
   * Preview fields, added so the Home rail can show a news item in a modal without a
   * second round-trip for content the reader may not even open.
   *
   * All optional: an entry cached before these were selected still validates (the shape
   * check only asserts the arrays exist) and simply arrives without them, so consumers
   * must tolerate their absence until the TTL rolls over.
   */
  summary?: string | null;
  urgency?: string | null;
  author_name?: string | null;
  created_at?: string | null;
}

export interface HomeSidebarData {
  jobs: SidebarJob[];
  accommodations: SidebarAccommodation[];
  specialists: SidebarSpecialist[];
  /** Guides and articles — everything that is NOT news. */
  blog: SidebarBlogPost[];
  /**
   * News, fetched as its own query rather than filtered out of `blog`.
   *
   * These used to share one "newest 8 posts" list that the client split by is_news, which
   * meant whichever type had the more recent timestamps starved the other. It did: the
   * seeded SEO articles carry future publication dates, so all eight slots were articles
   * and a news item published today never reached the payload at all — the rail showed
   * "Nenhuma notícia disponível" while the News Centre had a live post. Separate queries
   * make that impossible regardless of dates or publishing volume.
   */
  blogNews: SidebarBlogPost[];
}

interface HomeSidebarEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

/**
 * Structural only — every list is allowed to be empty (a young platform may genuinely have no
 * jobs yet; the client already has its own per-section fallback content for that case). What
 * is rejected is a payload that isn't even the right shape, which is what a truncated write or
 * an older deploy's cache entry would look like.
 */
export function isHomeSidebarData(value: unknown): value is HomeSidebarData {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return (
    isRecordArray(payload.jobs) &&
    // Legacy public.jobs rows (author, location) are never served from an older cache entry.
    payload.jobs.every((job) => typeof job.organization === 'object' && job.organization !== null) &&
    isRecordArray(payload.accommodations) &&
    isRecordArray(payload.specialists) &&
    isRecordArray(payload.blog) &&
    // Requiring blogNews is also how entries cached by the previous deploy are evicted:
    // they lack the key, fail this check, and are reloaded rather than served stale.
    isRecordArray(payload.blogNews)
  );
}

/** HIMMIH Talent's open jobs, read with the caller's own token like every other list here. */
async function openTalentJobs(env: HomeSidebarEnv, token: string, limit: number): Promise<SidebarJob[]> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/talent_list_open_jobs`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_limit: limit }),
    signal: AbortSignal.timeout(10_000),
  });
  // Before the Talent migration is applied the function does not exist: the rail is simply empty.
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`home_sidebar_talent_${response.status}`);
  const payload = (await response.json()) as { jobs?: unknown } | null;
  const jobs = Array.isArray(payload?.jobs) ? payload!.jobs : [];
  return jobs.filter((row): row is SidebarJob => typeof row === 'object' && row !== null
    && typeof (row as SidebarJob).id === 'string' && typeof (row as SidebarJob).title === 'string'
    && typeof (row as SidebarJob).organization?.name === 'string');
}

async function selectRest<T>(
  env: HomeSidebarEnv,
  token: string,
  path: string,
  params: Record<string, string>,
): Promise<T[]> {
  const query = new URLSearchParams(params).toString();
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}?${query}`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      // The caller's own session, not a service role — see the module comment above.
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`home_sidebar_${path}_${response.status}`);
  const rows = (await response.json()) as unknown;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/**
 * Returns the Home sidebar payload, from Redis when warm and from Postgres otherwise. Throws
 * only if Postgres itself fails — a Redis outage produces a slower answer, never an error.
 */
export function loadHomeSidebar(env: HomeSidebarEnv, token: string): Promise<HomeSidebarData> {
  return cacheGetOrSet<HomeSidebarData>(env, {
    key: cacheKeys.homeSidebar(),
    ttlSeconds: TTL.HOME_SIDEBAR,
    resource: 'home_sidebar',
    validate: isHomeSidebarData,
    load: async () => {
      const [jobs, accommodations, specialists, blog, blogNews] = await Promise.all([
        openTalentJobs(env, token, 3),
        selectRest<SidebarAccommodation>(env, token, 'accommodations', {
          select: 'id,title,price,currency,location_city,location_country,property_type,images',
          status: 'eq.active',
          order: 'created_at.desc',
          limit: '3',
        }),
        selectRest<SidebarSpecialist>(env, token, 'business_profiles', {
          select: 'id,owner_id,business_name,categories,logo_url,is_verified',
          status: 'eq.active',
          owner_id: 'not.is.null',
          limit: '3',
        }),
        // Articles. `is_news` is NOT NULL DEFAULT false, so `eq.false` is exact and total —
        // and it matches the predicate of idx_blog_posts_published_articles_created, which
        // is what lets the LIMIT stop the index walk instead of filtering after the fact.
        selectRest<SidebarBlogPost>(env, token, 'blog_posts', {
          // summary/urgency/author_name/created_at feed the Home news preview modal.
          // Every one of these is a public field on an is_published row, so they do not
          // widen what this globally-cached payload exposes.
          select: 'id,title,slug,category,cover_image,read_time,is_news,summary,urgency,author_name,created_at',
          is_published: 'eq.true',
          is_news: 'eq.false',
          order: 'created_at.desc',
          limit: '4',
        }),
        // News, with its own budget so articles can never crowd it out.
        selectRest<SidebarBlogPost>(env, token, 'blog_posts', {
          select: 'id,title,slug,category,cover_image,read_time,is_news,summary,urgency,author_name,created_at',
          is_published: 'eq.true',
          is_news: 'eq.true',
          order: 'created_at.desc',
          limit: '4',
        }),
      ]);
      return { jobs, accommodations, specialists, blog, blogNews };
    },
  });
}
