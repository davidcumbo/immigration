import { QUERY_TIMING } from './queryPolicy';

/**
 * Per-domain query option factories.
 *
 * One global policy cannot serve this application: reference geography and a
 * credit balance have opposite correctness requirements, and the previous
 * single default (10-minute staleTime with every refetch trigger disabled) was
 * tuned for the former and silently wrong for everything else — it produced
 * queries that ran once per device and never revalidated.
 *
 * A screen picks the factory matching what its data IS, rather than inventing
 * numbers locally. Each returns a plain options object, so a call site can
 * still override one field without losing the rest:
 *
 *   useQuery({
 *     queryKey: queryKeys.blog.list(),
 *     queryFn: fetchBlogPosts,
 *     ...publicContentQueryOptions(),
 *   });
 *
 * WHERE THIS SITS IN THE CACHE STACK — these options govern the CLIENT tier
 * only. They do not replace, bypass or duplicate any server-side tier:
 *
 *   TanStack Query (this file)  reduces  user -> API/database calls
 *   Browser HTTP cache          reduces  repeat transfers of the same response
 *   Cloudflare Edge + Reserve   reduces  user -> Worker/origin calls
 *   Worker Redis                reduces  API  -> database calls
 *
 * They solve different problems and are all still required. A long staleTime
 * here is not a reason to weaken a Cache-Control header, and an edge-cached
 * endpoint is not a reason to cache it aggressively here — a refetch of an
 * edge-cached response is an edge hit, not a database read.
 */

export interface DomainQueryOptions {
  staleTime: number;
  gcTime: number;
  refetchOnMount: boolean;
  refetchOnReconnect: boolean;
  refetchOnWindowFocus: boolean;
}

/**
 * Reference and static data: countries, continents, categories, public config.
 *
 * Effectively immutable between deploys. Reconnecting does not make it any
 * newer, so it is the one domain where refetchOnReconnect stays false —
 * refetching it on every subway tunnel exit would be pure waste.
 */
export function referenceQueryOptions(): DomainQueryOptions {
  return {
    staleTime: QUERY_TIMING.referenceStaleTime,
    gcTime: QUERY_TIMING.referenceGcTime,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  };
}

/**
 * Public content: blog posts, specialist listings, properties, events.
 *
 * Changes on a human editing cadence, and much of it is already served through
 * the Worker with `s-maxage` + `stale-while-revalidate`, so a refetch here
 * usually costs an edge hit rather than a database read.
 */
export function publicContentQueryOptions(): DomainQueryOptions {
  return {
    staleTime: QUERY_TIMING.publicContentStaleTime,
    gcTime: QUERY_TIMING.defaultGcTime,
    refetchOnMount: true,
    refetchOnReconnect: true,
    refetchOnWindowFocus: false,
  };
}

/**
 * Social content: feed, Shorts metadata, Stories metadata, comments.
 *
 * Freshness matters but the volume is high, so staleTime caps the rate at one
 * request per minute per query rather than relying on refetch triggers being
 * off. Window focus stays disabled: it fires constantly on mobile and would fan
 * out database reads for no user-visible benefit.
 */
export function socialQueryOptions(): DomainQueryOptions {
  return {
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
    gcTime: QUERY_TIMING.defaultGcTime,
    refetchOnMount: true,
    refetchOnReconnect: true,
    refetchOnWindowFocus: false,
  };
}

/**
 * Realtime-backed data: message threads, notifications, unread counters.
 *
 * staleTime 0 because a Realtime channel — not a timer — is what keeps these
 * current. The cache is the render source; the subscription is the update
 * mechanism. Deliberately no refetchInterval: polling here would duplicate what
 * the subscription already delivers and multiply RLS evaluation on the
 * database, which was previously measured as the single largest consumer of
 * database CPU.
 */
export function realtimeQueryOptions(): DomainQueryOptions {
  return {
    staleTime: QUERY_TIMING.realtimeStaleTime,
    gcTime: QUERY_TIMING.defaultGcTime,
    // Initial snapshot + Realtime owns normal freshness. A route remount is
    // not a data-change signal and must not repeat the snapshot request.
    refetchOnMount: false,
    // Reconnect is the one moment a Realtime-backed cache MUST reconcile: the
    // channel was down, so any event during the gap was missed entirely.
    refetchOnReconnect: true,
    refetchOnWindowFocus: false,
  };
}

/**
 * Sensitive personal data: own profile, bookings, saved items, private settings.
 *
 * Short gcTime so it leaves memory quickly, and never persisted — persistence
 * is allowlist-based and these roots are not on it. The logout purge remains
 * the backstop, but viewer-scoped keys (see queryKeys.viewerScoped) mean
 * correctness no longer depends on that purge alone.
 */
export function sensitiveQueryOptions(): DomainQueryOptions {
  return {
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
    gcTime: QUERY_TIMING.sensitiveGcTime,
    refetchOnMount: true,
    refetchOnReconnect: true,
    refetchOnWindowFocus: false,
  };
}

/**
 * Financial and authorization state: credits, payments, permissions, admin.
 *
 * Always stale, so every mount revalidates. This is a correctness boundary, not
 * a performance tradeoff — and the cache is never the authority regardless:
 * the server re-checks permission on every request, and a cached value here can
 * only ever affect what the UI offers, never what the backend allows.
 */
export function financialQueryOptions(): DomainQueryOptions {
  return {
    staleTime: 0,
    gcTime: QUERY_TIMING.sensitiveGcTime,
    refetchOnMount: true,
    refetchOnReconnect: true,
    refetchOnWindowFocus: false,
  };
}

/** Every factory, for tests and for the audit script to reason about. */
export const DOMAIN_QUERY_OPTIONS = Object.freeze({
  reference: referenceQueryOptions,
  publicContent: publicContentQueryOptions,
  social: socialQueryOptions,
  realtime: realtimeQueryOptions,
  sensitive: sensitiveQueryOptions,
  financial: financialQueryOptions,
});

export type QueryDomain = keyof typeof DOMAIN_QUERY_OPTIONS;
