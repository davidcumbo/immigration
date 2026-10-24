/**
 * The platform lists Panfilo.ai recommends from (worker/ai/platformContext.ts), cached for every
 * signed-in caller at once.
 *
 * Panfilo looks the platform up only when a message asks for something ("tem empregos?",
 * "preciso de um advogado"). Each list it reads — open jobs, places to stay, groups, specialists
 * and their services, scholarships, upcoming events, article titles — now comes from the cache
 * tier (Workers KV at the edge; Upstash Redis only where KV is not bound, see cache.ts), and
 * Postgres is read once per list per TTL for the whole platform instead of once per message.
 *
 * What is NOT cached is everything about the user: search_hydrate_v1 (blocked authors,
 * unpublished items, closed jobs, the canonical link) still runs for every message, as the user,
 * after this cache answers. The cache says what the platform has, never what THIS user may see —
 * the same split as playback.ts and homeSidebar.ts.
 *
 * WHY EACH LIST IS SAFE UNDER ONE GLOBAL KEY
 * ------------------------------------------
 * Read from the live pg_policies and grants on 2026-10-06, not from the migration files.
 * `authenticated` holds SELECT on every table below; `anon` holds no grant on any of them.
 *
 *   jobs               talent_list_open_jobs(): SECURITY DEFINER, no auth.uid() anywhere — the open
 *                      jobs of active organizations, identical for every caller (homeSidebar.ts).
 *   accommodations     accommodations_select_public USING (status = 'active'); the member branch
 *                      (owner, admin, approvals) only adds rows — the query filters status=eq.active.
 *   business_profiles  business_profiles_select_public USING (status = 'active' OR owner OR admin),
 *                      plus a staff branch — the query filters status=eq.active.
 *   services           services_select_public USING ((service_is_listed(status, paused, archived_at)
 *                      AND business_is_listed(its business)) OR owner of the business OR admin),
 *                      plus a staff branch (migration 20261017130000) — the query states every
 *                      listing term itself: status=eq.active, paused=is.false, archived_at=is.null
 *                      and, through the embedded business, status=eq.active. The last term
 *                      (deactivated_until in the past, or none) compares with now, which a cached
 *                      filter cannot, so a service of a business still deactivated is dropped
 *                      after the read and before caching, with the embedded business row.
 *   community_groups   groups_select_public USING (true).
 *   products           market_browse(): SECURITY DEFINER, on-sale items of active, verified
 *                      organizations, the same rows for every caller; its one per-viewer field,
 *                      is_mine, is dropped before caching (search_products never needs it). With
 *                      HIMMIH BUY closed (business.market.enabled off) it answers enabled=false,
 *                      cached as the empty list.
 *   scholarships       scholarships_public_read USING (true).
 *   events             events_select (authenticated) USING (true).
 *   blog_posts         blog_posts_select USING (is_published OR is_admin()), plus a worker 'blog'
 *                      branch — the query filters is_published=eq.true.
 *   countries          reused from referenceGeo.ts, USING (true).
 *
 * The extra branches can only ADD rows the queries do not ask for, so every caller gets the same
 * rows. Every list is read with the CALLER'S OWN JWT, never a service key: if a policy is ever
 * tightened, the list shrinks for everyone instead of a privileged snapshot leaking through the
 * cache. The route verified the caller's session before any of this is reached.
 */

import { cacheGetOrSet } from './cache';
import { cacheKeys, type PanfiloList } from './keys';
import { loadReferenceGeo } from './referenceGeo';
import type { RedisEnv } from './redis';
import { TTL } from './ttl';

export interface PanfiloPlatformEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

export type PlatformRow = Record<string, unknown>;

/** Every list holds rows with a uuid id. An empty list is a real answer (no jobs yet). */
export function isPlatformRows(value: unknown): value is PlatformRow[] {
  return Array.isArray(value)
    && value.every((row) => typeof row === 'object' && row !== null && typeof (row as PlatformRow).id === 'string');
}

const READ_TIMEOUT_MS = 10_000;

/** How many rows one read takes. A list that comes back this long may have more ("pelo menos"). */
export const PANFILO_READ = {
  jobs: 50, // talent_list_open_jobs caps it there
  accommodations: 50,
  scholarships: 40,
  events: 30,
  /** market_browse caps a page at 48; this many pages, newest first. */
  productPages: 4,
  productPage: 48,
} as const;

/** How much of a service's description is kept: enough to tell what a session is about (search_mentors), no more. */
export const SERVICE_DESCRIPTION_CACHED = 240;

/**
 * business_is_listed's other half (deactivated_until IS NULL OR < now()), applied to the services
 * read: a service whose business is still deactivated is dropped — an unreadable date too, so a
 * doubt hides rather than shows. The embedded business row goes with it, so the cached list keeps
 * the shape and the key every reader knows: {id, title, name, business_id, …}. The description is
 * cut to its first SERVICE_DESCRIPTION_CACHED characters, so the shared entry stays small.
 */
function listedServices(rows: PlatformRow[]): PlatformRow[] {
  const now = Date.now();
  const listed: PlatformRow[] = [];
  for (const { business_profiles: business, ...service } of rows) {
    const until = typeof business === 'object' && business !== null && 'deactivated_until' in business ? business.deactivated_until : undefined;
    if (until !== null && !(typeof until === 'string' && Date.parse(until) < now)) continue;
    if (typeof service.description === 'string' && service.description.length > SERVICE_DESCRIPTION_CACHED) {
      service.description = service.description.slice(0, SERVICE_DESCRIPTION_CACHED);
    }
    listed.push(service);
  }
  return listed;
}

/**
 * What each list reads: the table, the filters that make it the same for every caller and, where a
 * term cannot be a filter, `listed` — what is kept of the rows before they are cached.
 */
/** The lists read straight from a table; `products` is read through market_browse (loadProducts). */
type RestList = Exclude<PanfiloList, 'products'>;

const LISTS: Readonly<Record<RestList, {
  table: string;
  params: Readonly<Record<string, string>>;
  ttl: number;
  listed?: (rows: PlatformRow[]) => PlatformRow[];
}>> = {
  accommodations: {
    table: 'accommodations',
    params: {
      select: 'id,title,location_city,location_country,price,currency,property_type',
      status: 'eq.active',
      order: 'created_at.desc',
      limit: String(PANFILO_READ.accommodations),
    },
    ttl: TTL.PANFILO_LISTINGS,
  },
  groups: {
    table: 'community_groups',
    // origin/host: the ISO links of migration 20261009245000 ("Angolanos em Portugal" → AO in PT), read by search_groups.
    params: { select: 'id,name,country_code,origin_country_code,host_country_code,members_count,member_count', order: 'members_count.desc.nullslast', limit: '1000' },
    ttl: TTL.PANFILO_CATALOG,
  },
  businesses: {
    table: 'business_profiles',
    params: { select: 'id,business_name,category,categories,address,is_verified', status: 'eq.active', limit: '200' },
    ttl: TTL.PANFILO_CATALOG,
  },
  services: {
    table: 'services',
    params: {
      // video_mode, session_minutes, price, currency: what search_mentors reads of a HIMMIH video session;
      // description: what it is about, for the member's case (cut before it is cached, see listedServices).
      select: 'id,title,name,description,business_id,video_mode,session_minutes,price,currency,business_profiles!inner(status,deactivated_until)',
      status: 'eq.active',
      paused: 'is.false',
      archived_at: 'is.null',
      'business_profiles.status': 'eq.active',
      limit: '200',
    },
    ttl: TTL.PANFILO_CATALOG,
    listed: listedServices,
  },
  scholarships: {
    table: 'scholarships',
    params: { select: 'id,title,country,education_level,deadline', order: 'created_at.desc', limit: String(PANFILO_READ.scholarships) },
    ttl: TTL.PANFILO_CATALOG,
  },
  articles: {
    table: 'blog_posts',
    params: { select: 'id,title', is_published: 'eq.true', order: 'created_at.desc', limit: '500' },
    ttl: TTL.PANFILO_CATALOG,
  },
};

async function selectRows(env: PanfiloPlatformEnv, token: string, table: string, params: Readonly<Record<string, string>>): Promise<PlatformRow[]> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${new URLSearchParams(params).toString()}`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      // The caller's own session, never a service role — see the module comment.
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`panfilo_platform_${table}_${response.status}`);
  const rows = (await response.json()) as unknown;
  // A failed or reshaped read is never cached as "nothing": it throws, and the lookup reports
  // that it could not see, not that there is none.
  if (!isPlatformRows(rows)) throw new Error(`panfilo_platform_${table}_shape`);
  return rows;
}

/**
 * HIMMIH BUY's products on sale, newest first, through market_browse (the only read the shop
 * offers): a few pages, each capped by the function itself. Every row is what every caller gets;
 * `is_mine` is the one field the function computes for the caller, and it is dropped here.
 */
async function loadProducts(env: PanfiloPlatformEnv, token: string): Promise<PlatformRow[]> {
  const items: PlatformRow[] = [];
  for (let page = 0; page < PANFILO_READ.productPages; page += 1) {
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/market_browse`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_sort: 'newest', p_offset: page * PANFILO_READ.productPage, p_limit: PANFILO_READ.productPage }),
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`panfilo_platform_products_${response.status}`);
    const payload = (await response.json()) as { enabled?: unknown; items?: unknown } | null;
    if (payload?.enabled === false) return [];
    const rows = Array.isArray(payload?.items) ? payload!.items : null;
    if (!isPlatformRows(rows)) throw new Error('panfilo_platform_products_shape');
    for (const { is_mine: _mine, ...row } of rows) items.push(row);
    if (rows.length < PANFILO_READ.productPage) break;
  }
  return items;
}

/** One of the platform lists Panfilo reads, from the cache when warm. Throws only when Postgres fails. */
export function loadPanfiloList(env: PanfiloPlatformEnv, token: string, list: PanfiloList): Promise<PlatformRow[]> {
  if (list === 'products') {
    return cacheGetOrSet<PlatformRow[]>(env, {
      key: cacheKeys.panfiloList(list),
      ttlSeconds: TTL.PANFILO_LISTINGS,
      resource: 'panfilo_products',
      validate: isPlatformRows,
      load: () => loadProducts(env, token),
    });
  }
  const spec = LISTS[list];
  return cacheGetOrSet<PlatformRow[]>(env, {
    key: cacheKeys.panfiloList(list),
    ttlSeconds: spec.ttl,
    resource: `panfilo_${list}`,
    validate: isPlatformRows,
    load: async () => {
      const rows = await selectRows(env, token, spec.table, spec.params);
      return spec.listed ? spec.listed(rows) : rows;
    },
  });
}

const COUNTRY_CODE = /^[A-Z]{2}$/;

/**
 * The open jobs — everywhere, or in one country. `country` comes from the platform's own place
 * names (worker/ai/platformContext.ts); anything that is not an ISO code reads them all, so no
 * caller can mint a key.
 */
export function loadPanfiloJobs(env: PanfiloPlatformEnv, token: string, country: string | null): Promise<PlatformRow[]> {
  const code = country && COUNTRY_CODE.test(country) ? country : null;
  return cacheGetOrSet<PlatformRow[]>(env, {
    key: cacheKeys.panfiloJobs(code),
    ttlSeconds: TTL.PANFILO_LISTINGS,
    resource: 'panfilo_jobs',
    validate: isPlatformRows,
    load: async () => {
      const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/talent_list_open_jobs`, {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_country: code, p_limit: PANFILO_READ.jobs }),
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`panfilo_platform_jobs_${response.status}`);
      const payload = (await response.json()) as { jobs?: unknown } | null;
      const jobs = Array.isArray(payload?.jobs) ? payload!.jobs : [];
      if (!isPlatformRows(jobs)) throw new Error('panfilo_platform_jobs_shape');
      return jobs;
    },
  });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The events from `day` on, soonest first: one entry per day. */
export function loadPanfiloEvents(env: PanfiloPlatformEnv, token: string, day: string): Promise<PlatformRow[]> {
  if (!DAY.test(day)) return Promise.reject(new Error('panfilo_platform_events_day'));
  return cacheGetOrSet<PlatformRow[]>(env, {
    key: cacheKeys.panfiloEvents(day),
    ttlSeconds: TTL.PANFILO_LISTINGS,
    resource: 'panfilo_events',
    validate: isPlatformRows,
    load: () => selectRows(env, token, 'events', {
      select: 'id,title,city,event_date,country_id',
      event_date: `gte.${day}`,
      order: 'event_date.asc',
      limit: String(PANFILO_READ.events),
    }),
  });
}

/** The countries (id + Portuguese name), from the geography the whole platform already caches. */
export async function loadPanfiloCountries(env: PanfiloPlatformEnv, token: string): Promise<PlatformRow[]> {
  const { countries } = await loadReferenceGeo(env, token);
  // GeoRow is a narrower, closed shape; PlatformRow is an open record. Same objects, wider view.
  return countries.filter((row) => typeof row.id === 'string') as unknown as PlatformRow[];
}
