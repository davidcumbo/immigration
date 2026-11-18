/**
 * Central React Query policy.
 *
 * Keep query timing and persistence decisions here so new screens inherit the
 * same performance and privacy guarantees instead of inventing local defaults.
 */
import { VIEWER_SCOPE_MARKER } from './queryKeys';

export const QUERY_TIMING = Object.freeze({
  realtimeStaleTime: 0,
  minimumRefetchInterval: 30_000,
  frequentlyChangingStaleTime: 60_000,
  standardStaleTime: 5 * 60_000,
  stableStaleTime: 10 * 60_000,
  defaultGcTime: 30 * 60_000,
  /** Reference data — country lists, categories, geo. Changes on a deploy cadence. */
  referenceStaleTime: 6 * 60 * 60_000,
  referenceGcTime: 24 * 60 * 60_000,
  /** Public content — blog, specialists, properties. Tolerates minutes of staleness. */
  publicContentStaleTime: 15 * 60_000,
  /** Short-lived caches for private/sensitive reads that must not go stale. */
  sensitiveGcTime: 5 * 60_000,
});

/**
 * Page-retention ceilings for infinite queries.
 *
 * No infinite query set `maxPages` before this, so a long scroll retained every
 * page it had ever fetched for a full gcTime — and for the feed, serialised all
 * of them into localStorage on every write. These are the ceilings; a query may
 * set a lower one, never a higher.
 */
export const INFINITE_QUERY_MAX_PAGES = Object.freeze({
  /**
   * The Home feed: 20 pages of 5 posts (plus the cards between them) is what a reader can scroll
   * through before the feed starts another lap of itself (lib/feedLaps.ts; the owner, 2026-10-30:
   * "o feed deve ser infinito"). Held in memory only — ViewportFeedItem unmounts the cards far from
   * the screen — and never more than PERSISTED_FEED_PAGES of it is written to the device.
   */
  feed: 20,
  shorts: 5,
  stories: 5,
  /**
   * Messaging is not a React Query infinite query yet — MessagesPage and
   * ChatGroupPage page manually through lib/messagePagination.ts. This is the
   * ceiling that migration should adopt, recorded here so the number lives with
   * the rest of the policy rather than being reinvented later.
   */
  messages: 6,
  /**
   * The directories (lib/directoryList.ts): 10 pages of 24 is 240 rows held at most —
   * far more than anyone scrolls through a directory before searching it instead.
   */
  directory: 10,
  /**
   * The booking lists (the Agenda, "As minhas marcações"): a page is 30 bookings, so 20 pages hold
   * at most 600 rows. These lists page forward only, so the list ends at the ceiling instead of
   * dropping its first pages (components/booking/useBookings.ts).
   */
  bookings: 20,
  /**
   * A specialist's reviews (components/specialist/SpecialistReviews.tsx): 10 per page, so 10 pages
   * hold at most 100 — "Ver mais" pages forward only and the list ends at the ceiling.
   */
  reviews: 10,
  /**
   * Companheiros / Acompanhando sheets (CompanionsListSheet): 40 rows per page, so 40 pages hold
   * at most 1600 in memory. Further pages keep loading (offset is keyed off the last page, not
   * the sum of held pages) while older ones drop — a 6k graph must not retain every row at once.
   */
  companions: 40,
});

/**
 * Bump on a breaking change to the SHAPE of persisted query data — a field
 * renamed or removed, a page-param shape change, anything a restored
 * snapshot from before the change could no longer be hydrated against
 * safely. Combined into the TanStack `buster` option (queryClient.ts)
 * alongside the build id, so either one changing invalidates every persisted
 * entry: `persistQueryClientRestore` compares the WHOLE buster string against
 * what was persisted and discards the snapshot outright on any mismatch
 * (query-persist-client-core's persist.js) — there is no partial/per-query
 * migration, by design (see the module comment in queryClient.ts).
 *
 * This is the coarse, whole-cache version. A single query root that changes
 * shape on its own (e.g. the feed's page-param shape) should still bump its
 * OWN key suffix first (see FEED_QUERY_KEY in feedQuery.ts) — that fixes the
 * one root without discarding every other visitor's unrelated persisted
 * data. Bump this one when persistence itself is what changed, or when a
 * shared shape (not owned by one query) changed underneath everyone at once.
 */
export const CACHE_SCHEMA_VERSION = 1;

/**
 * Only anonymous/public data may survive a browser restart. This array is
 * frozen at runtime and exposed as readonly so feature code cannot expand the
 * allowlist dynamically.
 *
 * Not `turismo-stories-strip` (the Home stories strip), since 2026-10-16: the
 * Home aggregator seeds it with THIS viewer's list, from which the authors
 * blocked with them are missing — on disk, that absence would tell who they
 * are. Nothing was lost: a held copy is never drawn before a block answer, and
 * block answers are not persisted either.
 */
export const PERSISTED_PUBLIC_QUERY_ROOTS = Object.freeze([
  'feed',
  'blog-posts',
  'turismo-posts',
  'community',
  'profile-market-items-preview',
] as const);

const persistedPublicQueryRoots = new Set<string>(PERSISTED_PUBLIC_QUERY_ROOTS);

/**
 * An allowlisted root AND no viewer marker anywhere in the key. The root alone is not
 * enough: 'community' and 'feed' also hold per-viewer entries (the viewer's own event
 * registrations and contributions, their groups, the Shorts grid), and those carry the
 * viewerScoped() marker precisely because their answer is about one person.
 */
export function isPersistablePublicQueryKey(queryKey: readonly unknown[]): boolean {
  const root = queryKey[0];
  return typeof root === 'string'
    && persistedPublicQueryRoots.has(root)
    && !queryKey.includes(VIEWER_SCOPE_MARKER);
}

/**
 * Query roots that answer with short-lived media authorization: Shorts
 * playback tokens, signed delivery URLs. These must never be persisted —
 * writing one to localStorage is how it outlives the session it was minted
 * for and starts denying media that is otherwise fine, or (worse) keeps
 * working past when it should have expired.
 *
 * Enforced two ways: `scripts/query-audit.mjs` fails the build if any of these
 * ever appears in `PERSISTED_PUBLIC_QUERY_ROOTS`, and
 * `src/lib/sessionIsolation.test.ts` asserts the same at the unit level. The
 * actual token cache (shortsClient.ts) already keeps these in a module-scope
 * Map, never in React Query at all — this list exists so that if a token ever
 * DOES get routed through a query, persisting it stays structurally forbidden.
 */
export const MEDIA_AUTH_QUERY_ROOTS = Object.freeze([
  'shorts-viewer',
  'shorts-config',
  'shorts-one',
  'playback-token',
  'signed-url',
  'business-shorts',
  'business-shorts-live',
] as const);

/** Normalizes nullable or malformed API results without allocating for arrays. */
export function normalizeQueryArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}