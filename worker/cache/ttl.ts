/**
 * Centralized TTL policy.
 *
 * Every cached resource declares its lifetime here so no component ever carries a magic
 * number. Values are deliberately conservative: a short TTL that reduces load by 90% is
 * strictly better than a long one that risks serving stale authorization-adjacent data.
 *
 * Jitter exists so that thousands of keys written during one traffic burst do not all
 * expire in the same second and stampede Postgres together. It is applied at write time
 * (the TTL actually handed to SET), not at read time.
 */

/** TTLs in seconds. Keep this list short — an entry here means a reviewed cache target. */
export const TTL = {
  /**
   * countries + continents. Reference tables that change when an administrator edits the
   * geography seed — effectively never. Identical for every authenticated caller.
   */
  REFERENCE_GEO: 45 * 60,

  /**
   * Same geography, served to anonymous callers. Same volatility, so the same lifetime —
   * but declared separately so the public surface's TTL can be tuned without touching the
   * authenticated one, and vice versa.
   */
  PUBLIC_REFERENCE_GEO: 45 * 60,

  /**
   * Sitemap identifiers. Shorter than geography because a newly published listing should
   * become crawlable quickly, and longer than a normal read because crawlers hit this
   * repeatedly and the underlying query touches four tables.
   */
  PUBLIC_SITEMAP: 10 * 60,

  /**
   * A single SEO detail page (specialist, blog article, job, accommodation, event).
   *
   * Shorter than geography because these are user-authored and do change: an edited business
   * bio or a corrected event time should reach a visitor within minutes, not within an hour.
   * Long enough that a crawler sweeping hundreds of pages is served almost entirely from cache.
   */
  PUBLIC_SEO_DETAIL: 10 * 60,

  /**
   * Home feed sidebar (jobs/accommodations/businesses/blog preview). Short enough that a
   * freshly published listing shows up on Home within a couple of minutes, long enough that
   * this is the one query per page load instead of one per Home visit across every user.
   */
  /** Phase-1 capacity: slightly longer shared sidebar window under concurrent Home opens. */
  HOME_SIDEBAR: 3 * 60,

  /**
   * The ad inventory. Short: a paused, exhausted or removed ad should leave every screen within
   * about five minutes, and this sits UNDER the edge tier (s-maxage 120) and the browser
   * (max-age 30) — the three add up, so each stays small. Still one read every two minutes for
   * the whole visitor population. Billing never waits for any of this: ingestion re-checks the
   * campaign, budget and placement switch on every event.
   */
  PUBLIC_AD_INVENTORY: 2 * 60,

  /**
   * One page of the main Feed's shared content. Short: a newly-approved post should reach the
   * feed within about a minute and a half, not sit behind a long cache window — but long
   * enough that the same page, scrolled past by many different visitors within that window, is
   * one Postgres read instead of one per visitor.
   */
  /** Phase-1 capacity: 90→180s so concurrent Home scrolls share one Postgres page longer. */
  FEED_PAGE: 180,

  /**
   * An other-viewer's profile payload (profile row, approved posts, reposts, published
   * journeys, community stats, business summary). Matches `QUERY_TIMING.standardStaleTime`
   * (src/lib/queryPolicy.ts) — the client already tolerates 5 minutes of staleness on this same
   * data, so the server cache is not adding any staleness the UI doesn't already accept.
   */
  PROFILE_VIEW: 5 * 60,

  /**
   * A business page's suggestions rail. Long-ish: the catalogue of active specialists and
   * communities changes on a human timescale (an approval, a new listing), and this is a
   * secondary rail where a few minutes of staleness is invisible.
   */
  BUSINESS_SUGGESTIONS: 10 * 60,

  /**
   * One service-week of free booking times (worker/bookings/api.ts). The KV minimum: a time
   * booked a moment ago can still be offered for up to a minute, and that is harmless — the
   * exclusion constraint refuses the second booking (409 booking_slot_taken) and the picker
   * never offers that instant again in the same modal. Longer would only widen that window.
   */
  BOOKING_SLOTS: 60,

  /**
   * A story's public comment thread. Short-lived by design AND explicitly invalidated the
   * moment a new comment is written (see handleCommentCreate) — the TTL here only bounds
   * how stale a read can ever be if that invalidation is somehow missed (a Worker isolate
   * killed between the Postgres insert and the invalidation call), not the normal case.
   */
  STORY_COMMENTS: 60,

  /**
   * Negative cache for a public resource that resolved to "not found". Kept very short so
   * a newly created row becomes visible almost immediately.
   */
  NEGATIVE: 30,

  /**
   * "This video is public, and this is its author" — what token minting needs to know.
   * One minute: a takedown stops NEW playback tokens within a minute, against tokens that
   * themselves live thirty minutes or more, so this adds nothing meaningful to how long a
   * removed video can still be watched.
   */
  PLAYBACK_FACT: 60,
  /**
   * "Not publicly playable" — removed, a draft, followers-only. Remembered only briefly, so
   * a video published a moment ago does not stay unknown, while a client asking about a
   * dead id in a loop still cannot reach Postgres every time.
   */
  PLAYBACK_FACT_NEGATIVE: 20,

  /**
   * What a Short is about, and its semantic neighbours from AI Search. One day (owner,
   * 2026-10-06: "pode ser de 1 dia"): a caption does not change after publication, and this
   * bounds AI Search to one call per Short per day.
   */
  SHORT_HUB_CONTEXT: 24 * 60 * 60,
  /**
   * The Short's ranked Paths hub. One day, by the owner's decision (same date): the first
   * viewer to open a Short's panel builds it, everyone else that day reads it. The cost,
   * accepted knowingly: a new listing in the video's country appears in that panel within a
   * day, and a removed listing can stay linked until then. Blocking is NOT affected — it is
   * applied per request, after the cache (handlePathsShortHub).
   */
  SHORT_HUB: 24 * 60 * 60,
  /**
   * How long past that day a hub is still served while the open that finds it stale rebuilds it
   * in the background (owner, 2026-10-17: "se já tem cache, não deve demorar"). With 30 Shorts
   * and a few panel opens a day, every open was the first of its day and paid the full build
   * (19 of 19 measured, 3.6 s average). The day still bounds staleness for whoever opens next:
   * one stale answer at most, then the rebuilt one.
   */
  SHORT_HUB_STALE: 7 * 24 * 60 * 60,
  /** A Short that is not public (or Paths switched off): remembered briefly. */
  SHORT_HUB_NEGATIVE: 60,

  /**
   * What Panfilo.ai recommends that changes with listings: open jobs, places to stay, upcoming
   * events. The Home sidebar's freshness — a new listing reaches Panfilo within two minutes. A
   * job closed or a listing removed meanwhile is never offered: search_hydrate_v1 checks every
   * item per message, after the cache. Only the counts ("9 vagas") can lag by that much.
   */
  PANFILO_LISTINGS: 2 * 60,
  /**
   * Panfilo.ai's slower lists: community groups, specialists and their services, scholarships,
   * article titles — they change on a human timescale, like the business suggestions rail.
   */
  PANFILO_CATALOG: 10 * 60,

  /**
   * The Home aggregator's candidate pools (worker/feed/leaves.ts). Refreshed by the Worker's
   * cron every 5 minutes, so an entry is normally replaced before it expires; the TTL is the
   * bound for a cron that did not run. A new approved post reaches every viewer's candidate
   * list within one cron tick — about the FEED_PAGE freshness the shared page already has.
   */
  FEED_POOL: 10 * 60,
  /** The ranking knobs. An operator's change applies within five minutes. */
  FEED_RANKER_SETTINGS: 5 * 60,

  /**
   * The one viewer-independent configuration entry (worker/configBundle.ts): the support contact,
   * support_contact_id() — the first admin by role update time. Nothing edits it through a path that
   * could bump a version (a role change is a row write), so the TTL is the bound. Four minutes here
   * plus the colo copy in front of it (COLO_TTL_SECONDS, 60 s, put after a KV read): a change reaches
   * every Worker within 300 s. KV's own edge cache (cacheTtl 30) adds nothing on top, because kvGet
   * checks the envelope's absolute expiresAt on every read. Before this route the browser held the
   * answer for its whole session, so five minutes is well inside what it already tolerated.
   */
  CONFIG_SHARED: 4 * 60,
  /**
   * One hydrated feed card. Content changes rarely (an edit, a moderation decision); the
   * counters it carries are display values the client already tolerates minutes of staleness
   * on, and a card removed from the approved set stops being LISTED within a cron tick (it is
   * never listed from this cache — the pool decides what is shown, this only says what it is).
   */
  FEED_POST: 2 * 60 * 60,
  /**
   * The viewer's interest vector. Ten minutes between re-reads of the viewer's own likes,
   * follows, blocks and preferences; the Worker refreshes it at once on the toggles it
   * handles itself (Short like/save, business follow).
   */
  FEED_VIEWER_VECTOR: 10 * 60,
  /** One ranked Home session: the reader pages through a list frozen when they opened Home. */
  FEED_SESSION: 30 * 60,

  /**
   * The realtime hub (worker/realtime/). A group's catch-up page up to a given head sequence
   * is immutable once written — the head only grows — so five minutes only bounds how long a
   * reconnect wave keeps reusing one read. A sender's display name on chat events changes on a
   * human timescale.
   */
  CHAT_CATCHUP: 5 * 60,
  CHAT_SENDER_NAME: 10 * 60,

  /**
   * The caller's own badge flags (worker/session/pulse.ts). NOT the freshness of the badges: the
   * database drops the entry within seconds of any write that can flip a flag (migration
   * 20261015141000 → /api/internal/db-event), and the browser asks past the cache right after its
   * own writes. This is only the safety net for an event that never arrived — a lost event costs at
   * most ten minutes of a stale badge. Capped lower by the next scheduled notification's due time.
   */
  SESSION_PULSE: 10 * 60,
  /**
   * An entry that says "unread messages: yes" lives at most two minutes. Reading a message is the
   * one flip nothing announces (the read UPDATE has no trigger — in an open conversation it would
   * cost a pg_net request per chat message — and the reader's own `?fresh=1` refresh can be lost
   * or race a send's drop), so this bounds how long a badge can stay lit after the last unread
   * message was read. "No" entries keep the full safety TTL: a new message is announced by the
   * send route.
   */
  SESSION_PULSE_UNREAD_MESSAGES: 2 * 60,
  /**
   * Just after a scheduled notification falls due, the flags are re-read every half minute for
   * two minutes, so a clock difference between the Worker and the database (or a transaction that
   * started a moment before the due time) cannot leave the new notification out for ten minutes.
   */
  SESSION_PULSE_SETTLE: 30,
  /** How long a due-time list outlives its last entry. Only a bound on storage, never on freshness. */
  SESSION_PULSE_DUE_MARGIN: 24 * 60 * 60,

  /**
   * Anti-stampede lock. Must be short enough that an abandoned lock (a Worker isolate
   * killed mid-flight) cannot block refreshes for long, and long enough to cover a slow
   * Postgres read.
   */
  STAMPEDE_LOCK: 10,

  /**
   * Per-viewer `rec_blocked_among` answer for one id window (worker/cache/blockedAmong.ts).
   * ~120s: a block made here is applied immediately by the session layer; this only covers
   * another device's block (or an unblock) catching up without a fresh RPC every scroll.
   */
  BLOCKED_AMONG: 120,
  /**
   * Viewer-scoped union of blocked + already-checked ids across overlapping windows.
   * Same lifetime as BLOCKED_AMONG so a window reuse cannot outlive the among entries.
   */
  BLOCKED_VIEWER: 120,

  /**
   * Trust gate snapshot for DM caps (worker/trust/standingCache.ts). Short so a new
   * restriction or level change catches up without a dedicated invalidate on every write.
   */
  TRUST_STANDING: 60,

  /**
   * Shadowban reach mirror. Longer than the standing snapshot: a limited item stays
   * limited until staff restore it, and a miss falls back to the Postgres filter.
   */
  CONTENT_REACH: 24 * 60 * 60,

  /** DM send counters. The hour key covers L1+; the day key covers L0. */
  DM_SENT_HOUR: 2 * 60 * 60,
  DM_SENT_DAY: 2 * 24 * 60 * 60,
} as const;

export type TtlName = keyof typeof TTL;

/** Fraction of the base TTL used as jitter spread. 10% is enough to break up a thundering herd. */
const JITTER_RATIO = 0.1;

/**
 * Returns `base` reduced by up to JITTER_RATIO. Subtractive rather than additive so a TTL
 * can never exceed the reviewed value declared above — only ever come in under it.
 */
export function withJitter(base: number): number {
  if (!Number.isFinite(base) || base <= 1) return base;
  const spread = Math.floor(base * JITTER_RATIO);
  if (spread <= 0) return base;
  return base - Math.floor(Math.random() * (spread + 1));
}
