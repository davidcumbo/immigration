/**
 * Cache key convention.
 *
 * Every key is built here. Nothing else in the Worker is allowed to concatenate a key by
 * hand, because two rules have to hold for every key in the namespace and they are only
 * checkable if key construction lives in one file:
 *
 *   1. VERSIONED. Bumping NAMESPACE_VERSION orphans every old key at once, which is the
 *      rollback path when a cached payload's shape changes. Orphans expire on their own
 *      TTL, so no flush is required and no deploy has to coordinate with Redis.
 *
 *   2. NO SECRETS, NO PII. Keys travel in Upstash request URLs, dashboards and any future
 *      log line. Never build a key from a JWT, access/refresh token, password, email,
 *      payment credential, private message id or document id. Opaque server-side uuids
 *      (a user id, a business id) are the only identifiers permitted, and only where the
 *      cached value is genuinely scoped to that id.
 */

const NAMESPACE = 'himmi';
// v1 -> v2 (2026-09-10): platform-wide cache flush requested by the owner. This
// is rule 1 above being used for exactly what it is for — every previously
// written key is orphaned the moment this deploys, on both the KV tier and the
// Redis fallback, with no flush command and no coordination between the two.
// The orphans cost nothing: they are unreachable immediately and expire on the
// TTLs they were written with.
const NAMESPACE_VERSION = 'v2';

function key(...parts: string[]): string {
  return [NAMESPACE, NAMESPACE_VERSION, ...parts].join(':');
}

/** The platform lists Panfilo.ai reads (worker/cache/panfiloPlatform.ts). */
export type PanfiloList = 'accommodations' | 'groups' | 'businesses' | 'services' | 'scholarships' | 'articles' | 'products';

/**
 * The shape of one public SEO entity's payload (worker/cache/publicSurface.ts, SEO_ENTITIES).
 * 'v1' is the shape an entity launched with and carries no key segment, so bumping ONE entity
 * orphans that entity's entries and nobody else's.
 */
export type PublicSeoShape = 'v1' | 'v2';

export const cacheKeys = {
  /**
   * Geography reference data (continents + countries).
   *
   * GLOBAL, and provably safe as global: the RLS policy on both tables is
   * `TO authenticated USING (auth.role() = 'authenticated')` — no per-user predicate — so
   * every authenticated caller receives a byte-identical result. The Worker still verifies
   * the caller holds a valid session before serving this from cache; the cache decides
   * *what* the answer is, never *whether* the caller may have it.
   */
  referenceGeo: (): string => key('reference', 'geo'),

  /**
   * Geography served to ANONYMOUS callers via /api/public/reference/geo.
   *
   * Deliberately a separate key from `referenceGeo` above, under an explicit `public:`
   * segment, even though the two payloads currently carry the same fields. They are produced
   * by different sources — this one by the `public_reference_geo()` RPC whose projection is
   * fixed in the database, the other by a PostgREST read under the caller's own session — and
   * conflating them would mean a future change to either contract silently reshaping what
   * unauthenticated callers receive. The `public:` segment also makes "which keys can reach
   * a logged-out visitor?" answerable by prefix scan.
   */
  publicReferenceGeo: (): string => key('public', 'reference', 'geo'),

  /** Identifiers + timestamps for search-engine URLs. Public by construction. */
  publicSitemap: (): string => key('public', 'sitemap'),

  /**
   * The Home feed's right-rail sidebar (recent jobs, active accommodations, active/verified
   * businesses, published blog posts). One global key, deliberately with no user id: every
   * one of the four underlying queries is filtered to the exact subset that is visible to
   * every authenticated caller identically (see worker/cache/homeSidebar.ts for the per-table
   * proof), so there is nothing per-caller to key on. The Worker still requires a valid
   * session before serving either the cached value or a fresh read — the cache decides *what*
   * the answer is, never *whether* the caller may have it.
   */
  homeSidebar: (): string => key('home', 'sidebar'),

  /**
   * The viewer-independent part of GET /api/config/bundle (worker/configBundle.ts): the support
   * contact, `support_contact_id()`. One global key, no user id, because that function has no
   * auth.uid() and no role check, the route verifies the caller's session before reading it, and it
   * accepts the entry only if its keys are EXACTLY the reviewed allow-list. Everything per viewer
   * (rec, paths and Shorts configuration: rollout buckets, preferences, owned pages, roles) is read
   * per request with the caller's token and never stored here.
   */
  configShared: (): string => key('config', 'shared', 'v1'),

  /**
   * One SEO detail page. `entity` is a compile-time constant from a closed set, never caller
   * input; `id` is the opaque row identifier that already appears in the page's public URL.
   * `shape` is the entity's payload version, declared beside its RPC: the specialist became
   * `{ profile, specialist }` on 2026-10-23 (one profile per person) and moved to 'v2', so an
   * entry the old RPC wrote — a bare business row, held for ten minutes — can never be served
   * to the new client; the four other entities keep the keys they launched with.
   *
   * Nothing user-scoped is ever keyed here — these payloads are the same for every visitor,
   * which is exactly what makes them safe to hold in a shared cache and at the shared edge.
   */
  publicSeoDetail: (entity: string, id: string, shape: PublicSeoShape): string =>
    shape === 'v1' ? key('public', entity, id) : key('public', entity, shape, id),

  /**
   * The ad inventory for every placement (HIMMIH Ads delivery v2). One global key with no user
   * component: the RPC behind it applies no targeting at all, so the payload is byte-identical
   * for every visitor — which is what lets it sit in Redis and at the shared edge. Targeting is
   * matched on the client, and re-checked at ingestion where the server can know the answer.
   */
  publicAdInventory: (): string => key('public', 'ad-inventory'),

  /**
   * One page of the main Feed's shared content (posts + turismo + events + help), for an
   * AUTHENTICATED caller. Global per (page, turismoCursor) pair, not per-user: the loader
   * (worker/cache/feed.ts) forces `status=eq.approved` / `status=eq.published` on top of
   * whatever RLS would additionally allow a specific caller (their own pending post, an
   * admin's moderation queue), so the payload behind this key is the same public-safe subset
   * for every caller regardless of which RLS branch would otherwise apply to them. Viewer
   * interaction state (likes/saves/reposts) and feed ads are NEVER part of this key — they
   * stay separate, per-viewer, uncached client queries (see Feed.tsx).
   */
  feedPage: (page: number, turismoCursor: string | null): string =>
    key('feed', 'page', String(page), turismoCursor ?? 'none'),

  /**
   * The "someone else is viewing this profile" payload: profile row, their approved posts,
   * their reposts, community stats, business summary. Keyed by the profile being viewed, not
   * the viewer — safe for the same reason as feedPage above: posts are forced to the
   * approved subset regardless of who warms the
   * cache, so an admin or the profile owner's own request cannot leak their pending content to
   * a later, different viewer. Never used for the OWNER's own view of their own profile — that
   * stays a direct, uncached client read (see worker/cache/profileView.ts header comment).
   *
   * 'v2' (one profile per person, 2026-10-23): `businessProfile` grew from four keys to the
   * specialist summary (categories, address, contacts, rating…) and the view stopped hiding
   * the posts a page had signed. An entry written by the old SQL lives five minutes and lacks
   * those keys, which the new client would render as a specialist without a profession — the
   * segment is this resource's own rollback path, the namespace version above the platform's.
   * 'v3' (2026-11-17): the profile object gained `pinned_topic`. A v2 entry has no card, so a
   * pin would stay hidden for the five minutes that entry lives.
   */
  profileView: (profileId: string): string => key('profile', 'view', 'v3', profileId),

  /**
   * The suggestions rail on one business/specialist page. Keyed by the subject business only:
   * the category that shapes the rail is read from that business's own row inside the loader,
   * never accepted from the caller, so no request can mint arbitrary keys. Safe as one shared
   * entry because get_cached_business_suggestions states every visibility term itself
   * (service_is_listed, business_is_listed) — see worker/cache/businessSuggestions.ts.
   *
   * 'v2' (services & scheduling v2, 2026-10-16): the services it carries changed meaning — an ISO
   * currency instead of a label, a derived duration — and entries live up to ten minutes, so an
   * old entry must never be read by the new client (Intl throws on 'Kwanza'). The segment is
   * this resource's own rollback path, the namespace version above being the platform-wide one.
   */
  businessSuggestions: (businessId: string): string => key('business', 'suggestions', 'v2', businessId),

  /**
   * One UTC ISO week (Monday 00:00Z, `weekStart` 'YYYY-MM-DD') of one service's free booking
   * times (worker/bookings/api.ts). Shared by every viewer: booking_slots_shared reads nothing
   * about the caller — instants, the business's zone, the session length and the horizon — and
   * whether THIS viewer may book is decided by booking_menu and booking_create, never here. The
   * service id is checked as a lowercase uuid and the week computed by the route; no caller text
   * reaches the key.
   */
  bookingSlots: (serviceId: string, weekStart: string): string => key('booking', 'slots', serviceId, weekStart),

  /**
   * A story's public comment thread (worker/cache/storyComments.ts). Keyed by story only,
   * with no viewer in it: the backing RPC (get_story_comments) excludes every per-viewer
   * field — no "did I like this" flag — precisely so this payload is byte-identical for
   * every caller who can see the story at all, which is what makes one shared entry safe.
   * Blocking is applied after this cache answers (see stripBlockedFromComments), the same
   * place feedPage/profileView apply it, never baked into the cached payload itself.
   */
  storyComments: (storyId: string): string => key('story', 'comments', storyId),

  /**
   * Whether a Short / a video story is publicly playable, and its author
   * (worker/cache/playback.ts). Keyed by the video only: the entry holds nothing about the
   * viewer — blocking is applied after the cache answers — and is only ever written for a
   * video every signed-in user may watch, so one shared entry is safe.
   */
  shortPlayback: (shortId: string): string => key('short', 'playback', shortId),
  storyPlayback: (storyId: string): string => key('story', 'playback', storyId),

  /**
   * The Paths hub of one Short (worker/cache/shortHub.ts): its context + semantic neighbours,
   * and the ranked sections. Keyed by the Short only — both RPCs answer only for a public
   * Short and read nothing about the caller; blocking is applied after the cache answers.
   */
  shortHubContext: (shortId: string): string => key('short', 'hub-context', shortId),
  shortHub: (shortId: string): string => key('short', 'hub', shortId),

  /**
   * The lists Panfilo.ai recommends from (worker/cache/panfiloPlatform.ts, where the per-table
   * RLS proof is). GLOBAL: every list is filtered to the rows each signed-in caller sees alike,
   * and what one user may see of it is applied per message after the cache (search_hydrate_v1).
   * `list` is a compile-time constant; `country` is an ISO code and `day` an ISO date, both
   * checked by the loader before a key is built — no caller input reaches a key unchecked.
   */
  panfiloList: (list: PanfiloList): string => key('panfilo', list),
  panfiloJobs: (country: string | null): string => key('panfilo', 'jobs', country ?? 'all'),
  panfiloEvents: (day: string): string => key('panfilo', 'events', day),

  /**
   * The Home aggregator's leaves (worker/feed/). The pools and the ranker settings are
   * GLOBAL: every function behind them is viewer-independent by construction (explicit public
   * filters, no auth.uid() — see supabase/migrations/20261007110000). `pool` is a compile-time
   * constant, never caller input.
   */
  // `n800` busts larger pre-1.0.12 pool KV/colo entries so isolates never re-parse them.
  feedPool: (pool: 'posts' | 'stories' | 'shorts_viral'): string => key('feed', 'pool', 'n800', pool),
  /** Pre-built shared Home lite shell. Same for every viewer; no account id in the key. */
  homeLiteShell: (): string => key('feed', 'home-lite-shell', 'v1'),
  feedRankerSettings: (): string => key('feed', 'ranker-settings'),
  /**
   * One hydrated feed card, by post id. Safe to share: feed_hydrate_posts forces the approved
   * subset regardless of who warms it, exactly like feedPage above.
   */
  feedPost: (postId: string): string => key('feed', 'post', postId),
  /**
   * PER-VIEWER entries, keyed by the verified account id (an opaque uuid, allowed by rule 2):
   * the viewer's own interest vector, and one ranked session (a list of post ids) the viewer
   * pages through. Nothing in either is about anyone else, and nothing reads them under
   * another viewer's id — the Worker builds the key from the token it verified.
   */
  feedViewer: (userId: string): string => key('feed', 'viewer', 's2', userId),
  feedSession: (userId: string, sessionId: string): string => key('feed', 'session', userId, sessionId),

  /**
   * Redis-only structures (worker/cache/redisStructures.ts) — the shapes KV cannot hold: the
   * viewer's own "following" list (a sorted set of post ids, filled on write), the ids already
   * shown to the viewer, and display counters by entity. The per-viewer keys carry the verified
   * account id only (rule 2); `kind` is a compile-time constant the caller checks.
   */
  /**
   * Home / following inbox (fan-out on write). Product brief name `feed:home:{user}`;
   * the live key segment stays `following` so existing lists are not orphaned.
   */
  feedFollowing: (viewerId: string): string => key('feed', 'following', viewerId),
  /** Alias of `feedFollowing` — same bytes, brief-facing name. */
  feedHome: (viewerId: string): string => key('feed', 'following', viewerId),
  /** Suggested / FYP inbox — score = relevance 0..1 (cron-built), member = `post:{uuid}` or `short:{uuid}`. */
  feedFyp: (viewerId: string): string => key('feed', 'fyp', viewerId),
  /** Stories tray for the viewer — TTL 24h on the key. */
  feedStory: (viewerId: string): string => key('feed', 'story', viewerId),
  /** Shorts inbox for the viewer. */
  feedShorts: (viewerId: string): string => key('feed', 'shorts', viewerId),
  /** Ads candidate list (LPUSH) — blending injects; not part of the following ZSET. */
  feedAds: (viewerId: string): string => key('feed', 'ads', viewerId),
  feedSeen: (viewerId: string): string => key('feed', 'seen', viewerId),
  /** Alias of `feedSeen` — brief-facing `user:seen`. */
  userSeen: (viewerId: string): string => key('feed', 'seen', viewerId),
  /** How many times this viewer was delivered one id (fatigue). */
  userSeenCount: (viewerId: string, entityId: string): string => key('feed', 'seen', 'count', viewerId, entityId),
  /** Topics the viewer cares about (SADD). */
  userInterests: (viewerId: string): string => key('user', 'interests', viewerId),
  /** Trust level snapshot (HASH/string JSON) — TTL short; miss → trust_my_snapshot RPC. */
  userTrustLevel: (userId: string): string => key('user', 'level', userId),
  userCanDm: (userId: string): string => key('user', 'can_dm', userId),
  userCanPost: (userId: string): string => key('user', 'can_post', userId),
  userCanComment: (userId: string): string => key('user', 'can_comment', userId),
  userCanCreateService: (userId: string): string => key('user', 'can_create_service', userId),
  userStrikes: (userId: string): string => key('user', 'strikes', userId),
  /** Hourly DM counter for trust caps (INCR); day window uses a separate day key for L0. */
  dmSentHour: (userId: string, hourBucket: string): string => key('dm_sent', userId, 'hour', hourBucket),
  dmSentDay: (userId: string, dayBucket: string): string => key('dm_sent', userId, 'day', dayBucket),
  /** Content reach multiplier for shadowban (1.0 normal, 0.1 restricted). */
  contentReach: (contentId: string): string => key('content', 'reach', contentId),
  /**
   * Hydration HASH for one entity — IDs and display fields only, never media bytes.
   * TTL ~2h; miss falls back to Postgres hydrate RPCs.
   */
  postData: (postId: string): string => key('post', 'data', postId),
  /** Trending ZSET for a place — country and optional city codes (opaque / short codes only). */
  trendingGlobal: (country: string, city?: string): string =>
    city && city.length > 0 ? key('trending', 'global', country, city) : key('trending', 'global', country),
  /** Per-ad daily impression counter for frequency caps. */
  adsSeenDay: (viewerId: string, adId: string, day: string): string => key('ads', 'seen', viewerId, adId, day),
  counter: (kind: string, id: string): string => key('counter', kind, id),
  /** Brief-facing counter aliases — same `counter` namespace, fixed kinds. */
  postLikes: (postId: string): string => key('counter', 'post_likes', postId),
  postViews: (postId: string): string => key('counter', 'post_views', postId),
  postComments: (postId: string): string => key('counter', 'post_comments', postId),
  /** Dirty counter keys waiting for the flush cron (SET of full counter key strings). */
  counterDirty: (): string => key('counter', 'dirty'),
  /** Viewers who opened Home today — FYP cron fans suggested ids to this set. */
  feedActiveDay: (day: string): string => key('feed', 'active', day),
  /**
   * Posts waiting for Level 3 Workers AI classify (LIST of post uuids).
   * Cheap Level 1–2 already ran empty; cron pops a batch, never per-request.
   */
  classifyPending: (): string => key('classify', 'pending'),

  /**
   * The realtime hub (worker/realtime/). `chatRoomPlan` is configuration, not cache: the shard
   * count of one group room, mirrored from its coordinator object, no TTL, only grows.
   * `chatCatchup` is one page of a group's messages up to a head sequence, read as that member
   * (chat_group_messages_after masks anonymous authors and row rules hide a topic the member
   * was removed from). The history route then drops topics that member cannot see, and serves
   * the page only behind a verified ticket that proves membership.
   * `chatSenderName` is a display name every member sees anyway. Opaque uuids only (rule 2).
   */
  chatRoomPlan: (groupId: string): string => key('chat', 'plan', groupId),
  chatCatchup: (groupId: string, untilSeq: number, userId: string): string => key('chat', 'catchup', groupId, String(untilSeq), userId),
  chatSenderName: (userId: string): string => key('chat', 'sender', userId),

  /**
   * The engagement consumer's health flag (worker/events/consumer.ts): present for two minutes
   * after PostgREST refused the batch function for a configuration reason, read by the ingest
   * route to answer PIPELINE_OFF meanwhile. Global; holds a status code and a time, nothing else.
   */
  engagementHealth: (): string => key('engagement', 'health'),

  /**
   * The edge database transport's two switches (worker/db/transport.ts). `edgeDbHealth` is the
   * automatic circuit: written by the Worker for two minutes after a configuration failure or
   * three consecutive transient ones, re-read once a minute per isolate. `edgeDbKill` is the
   * operator's switch, written by hand (`wrangler kv key put … 1`, any value) for a rollback
   * without a deploy — read raw, never through the cache envelope, so a plain value counts.
   * Global; neither holds anything but a failure kind and a time.
   */
  edgeDbHealth: (): string => key('edge-db', 'health'),
  edgeDbKill: (): string => key('edge-db', 'kill'),

  /**
   * How many video-mentoring sessions the cron has materialized on one UTC day
   * (worker/mentoring/provision.ts), the counter MENTORING_DAILY_CAP is checked against. Written
   * only by the five-minute tick, read only by it. Global; holds a number and nothing else.
   */
  mentoringMaterializedDay: (day: string): string => key('mentoring', 'materialized', day),

  /**
   * The last verdict on the video provider the Worker recorded in the database (worker/mentoring/
   * api.ts recordProviderHealth): 'ok', 'auth_error' or 'config_error'. A memory of what was sent,
   * so an unchanged verdict costs no database call; it expires on its own and the database
   * function dedupes anyway. Global; holds a short code and nothing else.
   */
  mentoringProviderHealth: (): string => key('mentoring', 'provider-health'),

  /**
   * The session pulse (worker/session/pulse.ts). PER-VIEWER, keyed by the VERIFIED account id
   * only (rule 2): the route builds the key from the token it verified, and the database's change
   * events (worker/events/pulseEvents.ts) drop it by the same id. `sessionPulse` holds the
   * caller's own three badge flags — never anyone else's, never a message or a notification.
   * `sessionPulseDue` holds only the due times (epoch seconds) of the caller's scheduled
   * notifications that are not visible yet, so the flags entry can expire the moment one falls
   * due instead of up to ten minutes later.
   */
  sessionPulse: (userId: string): string => key('session', 'pulse', userId),
  sessionPulseDue: (userId: string): string => key('session', 'pulse-due', userId),

  /**
   * Per-viewer block check among a candidate id window (worker/cache/blockedAmong.ts).
   * Keyed by the verified account id and a hash of the sorted candidate ids — never by
   * caller-supplied text. The payload is only the blocked subset of that window.
   */
  blockedAmong: (userId: string, idsHash: string): string => key('block', 'among', userId, idsHash),
  /**
   * Viewer-scoped union of blocked + already-checked ids, so overlapping windows only
   * RPC the unknown remainder. Verified account id only.
   */
  blockedViewer: (userId: string): string => key('block', 'viewer', userId),

  /** Anti-stampede lock companion for any key. Never holds a value, only presence. */
  lock: (forKey: string): string => `${forKey}:lock`,
} as const;

/** Exported for tests and for the invalidation helpers. */
export const CACHE_NAMESPACE_PREFIX = `${NAMESPACE}:${NAMESPACE_VERSION}:`;
