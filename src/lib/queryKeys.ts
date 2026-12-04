import type { BookingScope } from './bookings';

/**
 * Centralised, hierarchical query keys.
 *
 * Keys were previously ad-hoc string literals scattered across 40+ files, which
 * produced three concrete defects this module exists to make impossible:
 *
 *   1. Dead invalidations. `invalidateQueries({ queryKey: ['posts'] })` was
 *      called in two places and matched nothing — no query has ever used a
 *      'posts' root. A key factory makes that a compile error.
 *   2. Unscoped private keys. `['saved-items', id]` and
 *      `['my-in-person-community']` carry viewer-specific data. Nothing leaks
 *      today because sign-out purges the cache, but that puts the guarantee in
 *      runtime cleanup rather than in the key. `viewerScoped` below moves it
 *      into the key.
 *   3. Cache-churning keys. A `nonce` counter was embedded in two Shorts keys
 *      purely to force a refetch, minting a fresh cache entry per bump and
 *      orphaning the previous one for a full gcTime.
 *
 * STRUCTURE — every key is a tuple starting with a domain root, so prefix
 * invalidation stays meaningful:
 *
 *   queryKeys.profiles.all            -> ['profiles']
 *   queryKeys.profiles.detail(id)     -> ['profiles', 'detail', id]
 *   queryKeys.profiles.saved(viewer)  -> ['profiles', 'saved', 'viewer', viewer]
 *
 * Invalidating ['profiles'] clears every profile query; invalidating
 * ['profiles', 'detail', id] clears exactly one.
 *
 * SCOPING RULE — if a response varies by authenticated viewer, the viewer id is
 * in the key. `viewerScoped()` is the only sanctioned way to express that, and
 * scripts/query-audit.mjs checks that private roots use it.
 */

/** A viewer id, or null for an anonymous/not-yet-resolved session. */
export type ViewerId = string | null | undefined;

/**
 * The key part `viewerScoped` writes before the viewer id. The persistence policy
 * (isPersistablePublicQueryKey, queryPolicy.ts) refuses any key that carries it, under
 * whichever root: an answer about one viewer is never written to the device.
 */
export const VIEWER_SCOPE_MARKER = 'viewer';

/**
 * Appends viewer identity to a key.
 *
 * An absent viewer becomes the literal 'anonymous' rather than being omitted,
 * so an anonymous result can never occupy the same cache entry a signed-in one
 * would — which is exactly how one account's data becomes visible to the next.
 */
export function viewerScoped<T extends readonly unknown[]>(key: T, viewerId: ViewerId) {
  return [...key, VIEWER_SCOPE_MARKER, viewerId ?? 'anonymous'] as const;
}

/**
 * Normalises a filter object into a stable, order-independent key part.
 *
 * Two callers building `{ status: 'open', city: 'Lisboa' }` and
 * `{ city: 'Lisboa', status: 'open' }` describe the same query. React Query
 * hashes keys structurally, so without normalisation those are two cache
 * entries and two requests. Undefined and null entries are dropped so an
 * explicitly-absent filter matches an omitted one.
 */
export function normalizeFilters(filters: Record<string, unknown> | undefined | null): string {
  if (!filters) return 'none';
  const entries = Object.entries(filters)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}:${String(value)}`);
  return entries.length ? entries.join('|') : 'none';
}

/**
 * Domain roots.
 *
 * Kept as a separate frozen list so the audit script and the persistence policy
 * can both reason about "is this a known root" without importing the whole
 * factory.
 */
export const QUERY_ROOTS = Object.freeze([
  'feed',
  'feed-interactions',
  'shorts',
  'messages',
  'notifications',
  'profiles',
  'bookings',
  'events',
  'community',
  'community-management',
  'business',
  'home',
  'blog',
  'market',
  'geo',
  'reference',
  'credits',
  'admin',
  'catalog',
  'paths',
  'recommendations',
  'accompany',
  'polls',
  'saved-items',
  'dating',
  'panfilo',
  'account',
] as const);

export type QueryRoot = (typeof QUERY_ROOTS)[number];

export const queryKeys = {
  /**
   * Home feed. The timeline key is NOT built here — it lives in feedQuery.ts,
   * which owns a version suffix bumped whenever the persisted item shape
   * changes. That versioning is incident-driven (a shape change without a bump
   * blanked the feed for every returning visitor) and is deliberately left
   * where its history is documented.
   */
  feed: {
    all: ['feed'] as const,
    /**
     * The Shorts browse grid. Viewer-scoped: shorts_browse_feed leaves out the viewer's
     * blocked and muted authors and answers viewer_liked/viewer_saved/viewer_following per
     * row. The marker is also what keeps it off the device, though its root is persisted.
     */
    shortsGrid: (viewerId: ViewerId) => viewerScoped(['feed', 'shorts-grid'], viewerId),
    /** Live group themes for the discovery mix (Worker /api/feed/group-topics). */
    groupTopics: (viewerId: ViewerId, limit: number) =>
      [...viewerScoped(['feed', 'group-topics'], viewerId), limit] as const,
    /** Authors with a live story — Avatar rings (Worker /api/stories/active-authors). */
    activeStoryAuthors: (viewerId: ViewerId) =>
      viewerScoped(['feed', 'active-story-authors'], viewerId),
  },

  /**
   * Per-viewer interaction state (stamped/reposted/saved) for whichever posts
   * are currently loaded in the feed.
   *
   * Deliberately its OWN root, not `['feed', 'interactions', ...]`. Persistence
   * eligibility (isPersistablePublicQueryKey, queryPolicy.ts) starts from
   * `queryKey[0]`, and 'feed' is on the public allowlist — keeping private state
   * off that root means its privacy never rests on the viewer marker alone.
   * `pageCount` is part of the
   * identity, not a force-refresh nonce: the set of posts this answers for
   * genuinely grows as more feed pages load, the same way a pagination cursor
   * is part of a list query's identity.
   */
  feedInteractions: {
    all: ['feed-interactions'] as const,
    /**
     * Every interaction entry for one viewer, across all page counts.
     *
     * `forViewer` puts the loaded page count in the key, so each new feed page
     * creates a NEW cache entry while the previous ones linger for their
     * gcTime. A mutation must therefore write through this PREFIX rather than
     * to one exact key: liking a post has to be reflected in whichever entries
     * exist, not only the newest, or scrolling back would resurrect the
     * pre-toggle value from an older entry. Scoped to the viewer so it can
     * never touch another account's cached interactions.
     */
    allForViewer: (viewerId: ViewerId) => viewerScoped(['feed-interactions'], viewerId),
    forViewer: (viewerId: ViewerId, pageCount: number) =>
      [...viewerScoped(['feed-interactions'], viewerId), 'pages', pageCount] as const,
    /**
     * The Home Feed's personal layer (lib/feedOverlay.ts): one entry per viewer that every
     * loaded page adds to. Under the same prefix as the entries above, so the optimistic
     * like/repost/save mutations, which write through `allForViewer`, update it too.
     */
    overlay: (viewerId: ViewerId) => [...viewerScoped(['feed-interactions'], viewerId), 'overlay'] as const,
  },

  shorts: {
    all: ['shorts'] as const,
    /** Viewer-scoped: the config names which pages this account may publish to. */
    config: (viewerId: ViewerId) => viewerScoped(['shorts', 'config'], viewerId),
  },

  /** The journeys grid: published journeys and the reader's own drafts, so viewer-scoped. */
  turismo: {
    journeys: (viewerId: ViewerId) => viewerScoped(['turismo', 'journeys'], viewerId),
  },

  messages: {
    all: ['messages'] as const,
    supportContact: () => ['messages', 'support-contact'] as const,
    conversations: (viewerId: ViewerId) => viewerScoped(['messages', 'conversations'], viewerId),
    thread: (viewerId: ViewerId, conversationId: string) =>
      viewerScoped(['messages', 'thread', conversationId], viewerId),
    unread: (viewerId: ViewerId) => viewerScoped(['messages', 'unread'], viewerId),
  },

  notifications: {
    all: ['notifications'] as const,
    list: (viewerId: ViewerId) => viewerScoped(['notifications', 'list'], viewerId),
  },

  profiles: {
    all: ['profiles'] as const,
    detail: (profileId: string) => ['profiles', 'detail', profileId] as const,
    posts: (profileId: string) => ['profiles', 'posts', profileId] as const,
    reposts: (profileId: string) => ['profiles', 'reposts', profileId] as const,
    repostedShorts: (profileId: string) => ['profiles', 'reposted-shorts', profileId] as const,
    journeys: (profileId: string) => ['profiles', 'journeys', profileId] as const,
    /** The upcoming events of a country, by the name a profile stores — a profile's cover slides. */
    coverEvents: (countryName: string) => ['profiles', 'cover-events', countryName] as const,
    /**
     * The viewer's stamps/reposts/saves on a profile's journey cards, and their counters
     * (lib/journeyViewerState.ts). Viewer-scoped — it is a statement about this viewer — with
     * the profile and the ids after the viewer, so a toggle can write through every list this
     * viewer holds by the `journeyStateForViewer` prefix. Never persisted ('profiles' is not on
     * the allowlist).
     */
    journeyStateForViewer: (viewerId: ViewerId) => viewerScoped(['profiles', 'journey-state'], viewerId),
    journeyState: (viewerId: ViewerId, profileId: string, journeyIds: readonly string[]) =>
      [...viewerScoped(['profiles', 'journey-state'], viewerId), profileId, journeyIds.join(',')] as const,
    /** Private to the viewer, never persisted. */
    saved: (viewerId: ViewerId) => viewerScoped(['profiles', 'saved'], viewerId),
    joinedGroups: (viewerId: ViewerId) => viewerScoped(['profiles', 'joined-groups'], viewerId),
    businessSummary: (profileId: string) => ['profiles', 'business-summary', profileId] as const,
    /** Live turismo stories of this member (Worker /api/profile/stories). Limit is the page size asked. */
    stories: (profileId: string, limit?: number) => (
      limit === undefined
        ? (['profiles', 'stories', profileId] as const)
        : (['profiles', 'stories', profileId, limit] as const)
    ),
  },

  /**
   * The booking flow and the schedules built on it. Every key is viewer-scoped: a booking, a
   * menu's owner-only services and a slot read's answer all depend on who asks. The bookings root
   * is private (PRIVATE_QUERY_ROOTS), so nothing here is ever persisted. invalidateScheduling
   * (lib/bookings.ts) invalidates the whole root after a write.
   */
  bookings: {
    all: ['bookings'] as const,
    list: (viewerId: ViewerId, as: 'customer' | 'specialist', scope: BookingScope) =>
      viewerScoped(['bookings', 'list', as, scope], viewerId),
    withCounterpart: (viewerId: ViewerId, counterpartId: string) =>
      viewerScoped(['bookings', 'counterpart', counterpartId], viewerId),
    menu: (viewerId: ViewerId, businessId: string) => viewerScoped(['bookings', 'menu', businessId], viewerId),
    slots: (viewerId: ViewerId, serviceId: string, weekFromIso: string) =>
      viewerScoped(['bookings', 'slots', serviceId, weekFromIso], viewerId),
    myServices: (viewerId: ViewerId) => viewerScoped(['bookings', 'my-services'], viewerId),
    availability: (viewerId: ViewerId) => viewerScoped(['bookings', 'availability'], viewerId),
    /** Modo PANFILO.ai: its readiness follows the schedule, so a scheduling write refreshes it too. */
    panfiloMode: (viewerId: ViewerId) => viewerScoped(['bookings', 'panfilo-mode'], viewerId),
    /** Modo PANFILO.ai, the specialist's inbox of requests: one list per view (new, answered, archive). */
    panfiloInbox: (viewerId: ViewerId, view: string) => viewerScoped(['bookings', 'panfilo-inbox', view], viewerId),
    /** Modo PANFILO.ai, the specialist's free times for a quote: by session length and week. */
    panfiloSlots: (viewerId: ViewerId, minutes: number, from: string) =>
      viewerScoped(['bookings', 'panfilo-slots', String(minutes), from], viewerId),
    /** Modo PANFILO.ai, the member's own requests and the quotes they received. */
    panfiloRequests: (viewerId: ViewerId) => viewerScoped(['bookings', 'panfilo-requests'], viewerId),
    eventReservations: (viewerId: ViewerId) =>
      viewerScoped(['bookings', 'event-reservations'], viewerId),
  },

  events: {
    all: ['events'] as const,
    list: (filters?: Record<string, unknown>) => ['events', 'list', normalizeFilters(filters)] as const,
    detail: (eventId: string) => ['events', 'detail', eventId] as const,
  },

  community: {
    all: ['community'] as const,
    data: () => ['community', 'data'] as const,
    myInPerson: (viewerId: ViewerId) => viewerScoped(['community', 'my-in-person'], viewerId),
    myGroups: (viewerId: ViewerId) => viewerScoped(['community', 'my-groups'], viewerId),
    /** The HIMMIH national leaders of these destination countries (sorted ISO keys). */
    nationalLeaders: (countryKeys: readonly string[]) => ['community', 'national-leaders', countryKeys.join(',')] as const,
  },

  business: {
    all: ['business'] as const,
    profile: (ownerId: string) => ['business', 'profile', ownerId] as const,
    interactiveMenu: (businessId: string) => ['business', 'interactive-menu', businessId] as const,
    activationRequest: (businessId: string) => ['business', 'activation-request', businessId] as const,
    /** The page's verification as its owner sees it (masked tax ID). Never persisted. */
    verification: (businessId: string) => ['business', 'verification', businessId] as const,
    /** The "Avaliações" tab: it carries whether THIS viewer may review, so it is the viewer's. */
    reviews: (viewerId: ViewerId, businessId: string) => viewerScoped(['business', 'reviews', businessId], viewerId),
  },

  /** HIMMIH staff: the specialist verification queue and one request in full. Never persisted. */
  specialistVerification: {
    all: ['specialist-verification'] as const,
    queue: () => ['specialist-verification', 'queue'] as const,
    detail: (verificationId: string) => ['specialist-verification', 'detail', verificationId] as const,
  },

  /**
   * The Home right-hand sidebar (jobs / accommodations / specialists / blog
   * preview). One Redis-backed Worker route serves all of it, and the payload
   * has no per-caller component — every authenticated user gets identical
   * bytes — so this key is deliberately NOT viewer-scoped. It is also not
   * persisted: the route is behind auth, and the Worker's own Redis + HTTP
   * caching is the tier that owns reuse across sessions.
   */
  home: {
    all: ['home'] as const,
    sidebar: () => ['home', 'sidebar'] as const,
  },

  blog: {
    all: ['blog'] as const,
    list: () => ['blog', 'list'] as const,
    bySlug: (slug: string) => ['blog', 'slug', slug] as const,
  },

  /** Public catalogue routes that previously refetched through mount effects. */
  catalog: {
    all: ['catalog'] as const,
    specialists: () => ['catalog', 'specialists'] as const,
    services: () => ['catalog', 'services'] as const,
    scholarships: () => ['catalog', 'scholarships'] as const,
    jobs: () => ['catalog', 'jobs'] as const,
    jobDetail: (jobId: string) => ['catalog', 'job', jobId] as const,
    accommodations: () => ['catalog', 'accommodations'] as const,
    accommodationDetail: (accommodationId: string) =>
      ['catalog', 'accommodation', accommodationId] as const,
    post: (postId: string, viewerId: ViewerId) =>
      viewerScoped(['catalog', 'post', postId], viewerId),
  },

  market: {
    all: ['market'] as const,
    preview: () => ['market', 'preview'] as const,
    list: () => ['market', 'list'] as const,
  },

  geo: {
    all: ['geo'] as const,
    worldPins: () => ['geo', 'world-pins'] as const,
    /** Coordinates are pre-quantised by the caller; see geoPinsClient. */
    nearbyPins: (latitude: number | string, longitude: number | string, radius: number) =>
      ['geo', 'nearby-pins', String(latitude), String(longitude), radius] as const,
  },

  reference: {
    all: ['reference'] as const,
    geo: () => ['reference', 'geo'] as const,
    /** One country of the geography reference (lib/referenceGeo.ts), by `countries.id`. */
    country: (countryId: string) => ['reference', 'country', countryId] as const,
    /** A country's map on its Destinos page (lib/geo/countryMap.ts), by ISO code — a static file. */
    countryMap: (code: string) => ['reference', 'country-map', code] as const,
  },

  credits: {
    all: ['credits'] as const,
    /** Never persisted, never an authorization source. */
    balance: (viewerId: ViewerId) => viewerScoped(['credits', 'balance'], viewerId),
    dashboard: (viewerId: ViewerId) => viewerScoped(['credits', 'dashboard'], viewerId),
    /** The plans, the packs, the allowance and any request waiting — what the chat's buy modal offers. */
    buyOptions: (viewerId: ViewerId) => viewerScoped(['credits', 'buy-options'], viewerId),
  },

  /**
   * Paths — the intent/navigation layer over video content.
   *
   * Every entry is viewer-scoped, including the related-video rail: its ranking blends in
   * the viewer's own intent, so two accounts asking about the SAME post legitimately get
   * different answers, and sharing one cache entry between them would show one person a
   * list shaped by another person's behaviour. The root is on PRIVATE_QUERY_ROOTS below,
   * so none of it is ever written to the persisted cache.
   */
  paths: {
    all: ['paths'] as const,
    config: (viewerId: ViewerId) => viewerScoped(['paths', 'config'], viewerId),
    myState: (viewerId: ViewerId) => viewerScoped(['paths', 'my-state'], viewerId),
    related: (viewerId: ViewerId, postId: string) =>
      viewerScoped(['paths', 'related', postId], viewerId),
    /**
     * The thematic Path for a video. Its CONTENT is the same for everyone, but whether
     * there is an answer at all depends on the viewer's rollout bucket, so the viewer
     * still belongs in the key.
     */
    contextual: (viewerId: ViewerId, postId: string) =>
      viewerScoped(['paths', 'contextual', postId], viewerId),
    // Deliberately a different sub-key ('contextual-short') from the post variant above:
    // shorts and posts share a uuid space via `path_content_tags.target_id`, and while
    // collisions are astronomically improbable, keying them together would let a cached
    // post row satisfy a short query and vice versa. Two keys, no risk.
    contextualShort: (viewerId: ViewerId, shortId: string) =>
      viewerScoped(['paths', 'contextual-short', shortId], viewerId),
    shortHub: (viewerId: ViewerId, shortId: string) =>
      viewerScoped(['paths', 'short-hub', shortId], viewerId),
    detail: (viewerId: ViewerId, slug: string) =>
      viewerScoped(['paths', 'detail', slug], viewerId),
    adminOverview: (viewerId: ViewerId, days: number) =>
      [...viewerScoped(['paths', 'admin-overview'], viewerId), days] as const,
  },

  /**
   * Unified recommendation engine.
   *
   * EVERY key here is viewer-scoped, without exception. A recommendation response is a
   * statement about one person's inferred interests, so two accounts on a shared device
   * must never be able to occupy the same cache entry — and the 'recommendations' root is
   * on PRIVATE_QUERY_ROOTS below, so none of it is ever written to the persisted cache.
   */
  recommendations: {
    all: ['recommendations'] as const,
    config: (viewerId: ViewerId) => viewerScoped(['recommendations', 'config'], viewerId),
    profile: (viewerId: ViewerId) => viewerScoped(['recommendations', 'profile'], viewerId),
    /** The discovery mix's one read (lib/discovery/client.ts). Keyed on the local day, since
     *  "accompanied today" is part of the answer. */
    discoveryProfile: (viewerId: ViewerId, dayStart: string) =>
      [...viewerScoped(['recommendations', 'discovery-profile'], viewerId), dayStart] as const,
    preferences: (viewerId: ViewerId) =>
      viewerScoped(['recommendations', 'preferences'], viewerId),
    /** One surface's ranked candidates. `limit` is in the key: a 5-item rail and a
     *  50-item page are different answers, not the same one truncated. */
    surface: (viewerId: ViewerId, surface: string, limit: number) =>
      [...viewerScoped(['recommendations', 'surface', surface], viewerId), limit] as const,
    /** Which of a batch of already-fetched author ids are blocked with this viewer —
     *  viewer-scoped because the answer is: whether a block exists is specific to who is
     *  asking. `scope` distinguishes call sites (e.g. 'stories') sharing this shape, and
     *  the id batch itself is part of the key since a different batch is a different
     *  question, not the same cached answer truncated. */
    blockedAmong: (viewerId: ViewerId, scope: string, ids: readonly string[]) =>
      [...viewerScoped(['recommendations', 'blocked-among', scope], viewerId), ids] as const,
  },

  /**
   * "Acompanhar" — person-to-person accompany relationships. EVERY entry is viewer-scoped,
   * including the companions/accompanying LISTS for a profile: list_companions/
   * list_accompanying filter out accounts the CALLING viewer has blocked or been blocked
   * by, so two viewers looking at the same profile can legitimately get different lists —
   * caching one viewer's filtered list under a viewer-independent key would risk serving a
   * blocked account to the viewer who blocked them, exactly what §31 forbids.
   */
  accompany: {
    all: ['accompany'] as const,
    /** Every per-profile status below (the prefix of `status`). */
    statuses: ['accompany', 'status'] as const,
    status: (viewerId: ViewerId, userId: string) =>
      viewerScoped(['accompany', 'status', userId], viewerId),
    statusBatch: (viewerId: ViewerId, userIds: string[]) =>
      [...viewerScoped(['accompany', 'status-batch'], viewerId), [...userIds].sort().join(',')] as const,
    companions: (viewerId: ViewerId, profileId: string) =>
      viewerScoped(['accompany', 'companions', profileId], viewerId),
    accompanying: (viewerId: ViewerId, profileId: string) =>
      viewerScoped(['accompany', 'accompanying', profileId], viewerId),
    /** companions_count/accompanying_count — the same number for every viewer, so this one
     *  entry is deliberately NOT viewer-scoped, unlike everything else in this root. */
    counts: (profileId: string) => ['accompany', 'counts', profileId] as const,
  },

  /**
   * Polls ("Sondagem"). Both entries are inherently per-viewer: `myVote` is which
   * option(s) THIS viewer chose (never shared across accounts on a shared device,
   * same reasoning as `accompany`'s "public" lists), and `results` is the
   * creator/admin-only voter breakdown from `get_poll_results` — a non-creator
   * gets a 42501 error, so caching it under a viewer-independent key would either
   * leak the creator's view to someone else or cache one account's error for
   * another. Root is on PRIVATE_QUERY_ROOTS below, never persisted.
   */
  polls: {
    all: ['polls'] as const,
    myVote: (viewerId: ViewerId, pollId: string) => viewerScoped(['polls', 'my-vote', pollId], viewerId),
    results: (viewerId: ViewerId, pollId: string) => viewerScoped(['polls', 'results', pollId], viewerId),
  },

  /**
   * Guardados — what one person bookmarked and the collections they sorted it into. All of it
   * is private to that person, so every key is viewer-scoped, and the viewer sits right after
   * the root (not at the end) so `allForViewer` is a real prefix: one invalidation refreshes
   * the grid, the collections, the mosaics and the "Guardar em" sheet together. Root is on
   * PRIVATE_QUERY_ROOTS below, never persisted.
   */
  savedItems: {
    all: ['saved-items'] as const,
    allForViewer: (viewerId: ViewerId) => viewerScoped(['saved-items'], viewerId),
    collections: (viewerId: ViewerId) => [...viewerScoped(['saved-items'], viewerId), 'collections'] as const,
    summary: (viewerId: ViewerId) => [...viewerScoped(['saved-items'], viewerId), 'summary'] as const,
    /** `scope` is 'all' or a collection id; `filter` is a SavedFilter. */
    list: (viewerId: ViewerId, scope: string, filter: string) =>
      [...viewerScoped(['saved-items'], viewerId), 'list', scope, filter] as const,
    byIds: (viewerId: ViewerId, ids: readonly string[]) =>
      [...viewerScoped(['saved-items'], viewerId), 'by-ids', [...ids].sort().join(',')] as const,
    members: (viewerId: ViewerId, collectionId: string) =>
      [...viewerScoped(['saved-items'], viewerId), 'members', collectionId] as const,
    /** One saved thing, by what it is: its saved_items row and which collections hold it. */
    entry: (viewerId: ViewerId, type: string, targetId: string) =>
      [...viewerScoped(['saved-items'], viewerId), 'entry', type, targetId] as const,
    /** The ids of every market product the viewer saved — the grid's bookmark state in one read. */
    marketIds: (viewerId: ViewerId) => [...viewerScoped(['saved-items'], viewerId), 'market-ids'] as const,
  },

  /**
   * Namoro & Amizade. Whether a person opted into being discoverable is theirs alone, so the
   * key is viewer-scoped; the root is on PRIVATE_QUERY_ROOTS below, never persisted, and the
   * sign-out purge clears it with the rest of the cache.
   */
  dating: {
    participating: (viewerId: ViewerId) => viewerScoped(['dating', 'participating'], viewerId),
  },

  /**
   * Panfilo.ai. What the Home needs to know of the viewer's own conversation (has it begun?) is
   * theirs alone: the key is viewer-scoped, the root is on PRIVATE_QUERY_ROOTS below, never
   * persisted, and the sign-out purge clears it with the rest of the cache.
   */
  panfilo: {
    all: ['panfilo'] as const,
    conversationStarted: (viewerId: ViewerId) => viewerScoped(['panfilo', 'conversation-started'], viewerId),
  },

  /**
   * The member's own account. `exitHold` is what holds it from being deleted or deactivated: a specialist's confirmed services that
   * are still to be performed (account_exit_hold_self through the Worker). It is about one person and changes the moment a booking
   * is confirmed or ends, so the key is viewer-scoped; the root is on PRIVATE_QUERY_ROOTS below, never persisted.
   */
  account: {
    all: ['account'] as const,
    exitHold: (viewerId: ViewerId) => viewerScoped(['account', 'exit-hold'], viewerId),
  },

  admin: {
    all: ['admin'] as const,
    userStats: (viewerId: ViewerId) => viewerScoped(['admin', 'user-stats'], viewerId),
    overview: (viewerId: ViewerId) => viewerScoped(['admin', 'overview'], viewerId),
    /** Every page of the console's people list; the prefix the actions invalidate. */
    peopleLists: (viewerId: ViewerId) => viewerScoped(['admin', 'people'], viewerId),
    people: (viewerId: ViewerId, status: string, search: string, page: number) =>
      [...viewerScoped(['admin', 'people'], viewerId), status, search, page] as const,
    businessLists: (viewerId: ViewerId) => viewerScoped(['admin', 'businesses'], viewerId),
    reportLists: (viewerId: ViewerId) => viewerScoped(['admin', 'reports'], viewerId),
    moderation: (viewerId: ViewerId, queue: string, status: string) =>
      [...viewerScoped(['admin', 'moderation'], viewerId), queue, status] as const,
    reports: (viewerId: ViewerId, status: string, page: number) =>
      [...viewerScoped(['admin', 'reports'], viewerId), status, page] as const,
    businesses: (viewerId: ViewerId, status: string, search: string, page: number) =>
      [...viewerScoped(['admin', 'businesses'], viewerId), status, search, page] as const,
    employeeDashboard: (viewerId: ViewerId) =>
      viewerScoped(['admin', 'employee-dashboard'], viewerId),
    relationships: (viewerId: ViewerId, language: string) =>
      [...viewerScoped(['admin', 'relationships'], viewerId), language] as const,
    page: (viewerId: ViewerId, tab: string) =>
      [...viewerScoped(['admin', 'page'], viewerId), tab] as const,
    /** The console's HIMMIH Business section; the prefix its decisions invalidate. */
    himmihBusiness: (viewerId: ViewerId) => viewerScoped(['admin', 'himmih-business'], viewerId),
    himmihBusinessTransfers: (viewerId: ViewerId) =>
      [...viewerScoped(['admin', 'himmih-business'], viewerId), 'transfers'] as const,
    himmihBusinessReviews: (viewerId: ViewerId) =>
      [...viewerScoped(['admin', 'himmih-business'], viewerId), 'business'] as const,
    himmihAdsReviews: (viewerId: ViewerId) =>
      [...viewerScoped(['admin', 'himmih-business'], viewerId), 'ads'] as const,
    himmihVerificationDetail: (viewerId: ViewerId, verificationId: string) =>
      [...viewerScoped(['admin', 'himmih-business'], viewerId), 'verification', verificationId] as const,
  },
} as const;

/**
 * Roots whose data is viewer-specific and must never be persisted, regardless
 * of what the persistence allowlist says. Consumed by the audit script.
 */
export const PRIVATE_QUERY_ROOTS = Object.freeze([
  'messages',
  'notifications',
  'bookings',
  'credits',
  'admin',
  'feed-interactions',
  // Inferred intent is behavioural data about one person. It stays in memory for the
  // session and is never written to the persisted cache.
  'paths',
  // Same reasoning, one layer up: a recommendation response encodes what the engine
  // believes about this viewer. Persisting it would write an interest profile to
  // localStorage, where it would outlive the session and survive an account switch if the
  // purge ever failed to run.
  'recommendations',
  // Relationship status and viewer-filtered companion lists — see the accompany key
  // factory's own comment for why even the "public" lists are viewer-scoped.
  'accompany',
  // A viewer's own poll vote and the creator-only results breakdown — see the
  // polls key factory's own comment.
  'polls',
  // Bookmarks and collections — see the savedItems key factory's own comment.
  'saved-items',
  // Whether a person is discoverable in Namoro & Amizade — see the dating key factory.
  'dating',
  // Whether the viewer has begun a conversation with Panfilo.ai — see the panfilo key factory.
  'panfilo',
  // What holds the viewer's own account (confirmed services still to perform) — see the account key factory.
  'account',
] as const);
