/**
 * The Home ranker — in the Worker, in memory, for one viewer at a time.
 *
 * A line-by-line port of three database functions, with the same knobs read from the same
 * settings row, so the two can be compared surface by surface while the rollout is partial:
 *
 *   rankPosts        ← rec_feed_posts        (supabase/migrations, the newest definition)
 *   rankStories      ← rec_surface_stories
 *   rankViralShorts  ← shorts_viral_feed
 *
 * WHY HERE. In the database those functions score every candidate for every viewer on every
 * request — work proportional to viewers × candidates, on the one machine that does not scale
 * horizontally. Here the candidates arrive pre-selected and shared (worker/feed/leaves.ts: the
 * pools), the viewer arrives as a small cached vector, and the scoring is a few hundred
 * multiplications in the isolate that already holds the request. The database is asked for
 * nothing. This is the pre-ranked feed the owner described: candidate lists kept in
 * the background, a fast in-memory sort of ids at request time.
 *
 * KNOWN DIFFERENCES FROM THE SQL (documented, not hidden):
 *   - rec_feed_posts also unions the followed businesses' and followed users' posts from the
 *     WHOLE table (100 each). The shared pool mixes newest + highest-engagement posts; a
 *     followed author whose latest post is outside that mix is not a candidate here unless it
 *     arrives through the `extra` candidates — the viewer's own "following" list, filled on write
 *     (worker/events/fanout.ts) and read by the aggregator when FEED_FOLLOWING_LIST is on.
 *   - Exploration jitter uses a different hash (it is randomness either way).
 *   - already_seen reads the viewer's recent exposures (bounded) rather than every exposure.
 *
 * Pure: no I/O, no clock (the caller passes `now`), no randomness beyond the deterministic
 * per-(item, viewer) jitter the SQL also uses.
 */

import { fnv1a32 } from '../worker/platform/rollout';

// ── Inputs ─────────────────────────────────────────────────────────────────────────────────

export interface PoolPost {
  id: string;
  author_id: string | null;
  business_id: string | null;
  created_at: string;
  likes_count: number;
  comments_count: number;
  reposts_count: number;
  topics: string[];
  country_id: string | null;
}

export interface PoolStory {
  id: string;
  user_id: string;
  created_at: string;
  expires_at: string | null;
  topics: string[];
  country_id: string | null;
  recent_views: number;
  author_groups: string[];
  [column: string]: unknown;
}

export interface PoolShort {
  id: string;
  business_page_id: string;
  author_user_id: string | null;
  category: string | null;
  country_name: string | null;
  published_at: string | null;
  created_at: string;
  quality_score: number;
  ranking_score: number;
  is_sponsored: boolean;
  [column: string]: unknown;
}

export interface RankerSettings {
  recommendations_enabled: boolean;
  weights: Record<string, Record<string, unknown> | undefined>;
  limits: Record<string, unknown>;
  surfaces: Record<string, unknown>;
  shorts_enabled: boolean;
  shorts_ranking: Record<string, unknown>;
}

/** feed_viewer_vector(): rec_viewer_profile() plus the viewer's recent history. */
export interface ViewerVector {
  userId: string;
  personalized: boolean;
  cold: boolean;
  topic: Record<string, number>;
  country: Record<string, number>;
  followedBusinesses: string[];
  joinedGroups: string[];
  followedUsers: string[];
  suppressedAuthors: string[];
  suppressedCountries: string[];
  suppressedTopics: string[];
  suppressedEntities: string[];
  excludedUsers: string[];
  viewerCountry: string | null;
  seenPosts: string[];
  seenStories: string[];
  shortCategories: string[];
  shortsHidden: string[];
  /** Shorts this viewer has already been shown or completed. Absent on a vector cached before that. */
  seenShorts?: string[];
  likedShorts: string[];
  savedShorts: string[];
  /** The viewer's reposted Shorts (2026-10-24). Absent from a vector cached before then. */
  repostedShorts?: string[];
  storyAuthorsEngaged: Record<string, number>;
  /**
   * Specialist authors whose articles were recommended (Sim) by people this viewer
   * accompanies or who accompany them. Absent on vectors cached before that migration.
   */
  endorsedAuthors?: string[];
}

export interface RankedItem {
  id: string;
  score: number;
  reason: string;
}

// ── Shared pieces (rec_topic_match, rec_freshness, rec_blocked, rec_reason, paths_knob) ─────

/** paths_knob: a number from a config object, clamped; the default when absent or unreadable. */
export function knob(config: Record<string, unknown> | undefined, key: string, fallback: number, min: number, max: number): number {
  const raw = config?.[key];
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  const chosen = Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, chosen));
}

function weight(map: Record<string, number> | undefined, key: string | null | undefined): number {
  if (!map || key === null || key === undefined) return 0;
  const value = map[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** rec_topic_match: the MEAN of the matched topic weights (a sum would reward broad labelling). */
export function topicMatch(vector: Pick<ViewerVector, 'topic'>, topics: readonly string[] | null | undefined): number {
  if (!topics || topics.length === 0) return 0;
  let total = 0;
  for (const topic of topics) total += weight(vector.topic, topic);
  return total / topics.length;
}

/** rec_freshness: half-life decay in hours; 0 for an unreadable time. */
export function freshness(createdAt: string | null | undefined, halfLifeHours: number, nowMs: number): number {
  if (!createdAt) return 0;
  const at = Date.parse(createdAt);
  if (!Number.isFinite(at)) return 0;
  const ageHours = Math.max(0, (nowMs - at) / 3_600_000);
  return Math.pow(0.5, ageHours / Math.max(1, halfLifeHours));
}

/** rec_blocked: everything the viewer asked not to see, plus accounts blocked either way. */
export function isBlocked(
  vector: ViewerVector,
  entityId: string,
  author: string | null | undefined,
  country: string | null | undefined,
  topics: readonly string[] | null | undefined,
  sets: ViewerSets,
): boolean {
  if (author && (sets.excludedUsers.has(author) || sets.suppressedAuthors.has(author))) return true;
  if (sets.suppressedEntities.has(entityId)) return true;
  if (country && sets.suppressedCountries.has(country)) return true;
  if (topics && topics.some((topic) => sets.suppressedTopics.has(topic))) return true;
  return false;
}

/** rec_reason, as the client reads it (src/lib/recommendations/reasons.ts). */
export function reasonFor(
  vector: ViewerVector,
  sets: ViewerSets,
  topics: readonly string[] | null | undefined,
  country: string | null | undefined,
  author: string | null | undefined,
  business: string | null | undefined,
  isSocial: boolean,
  isExploration: boolean,
  isArticleEndorsed = false,
): string {
  if (isSocial) return 'social';
  if (isArticleEndorsed) return 'article_recommended';
  if (business && sets.followedBusinesses.has(business)) return 'followed';
  if (author && sets.followedUsers.has(author)) return 'followed';
  const countryWeight = weight(vector.country, country);
  const match = topicMatch(vector, topics);
  if (country && countryWeight >= 0.5 && match >= 0.3) return 'country_and_topic';
  if (country && countryWeight >= 0.3) return 'country';
  if (match >= 0.3) return 'topic';
  if (isExploration) return 'discovery';
  return 'popular';
}

/** The vector's lists as sets, built once per request. */
export interface ViewerSets {
  followedBusinesses: Set<string>;
  followedUsers: Set<string>;
  joinedGroups: Set<string>;
  excludedUsers: Set<string>;
  suppressedAuthors: Set<string>;
  suppressedCountries: Set<string>;
  suppressedTopics: Set<string>;
  suppressedEntities: Set<string>;
  seenPosts: Set<string>;
  seenStories: Set<string>;
  shortCategories: Set<string>;
  shortsHidden: Set<string>;
  seenShorts: Set<string>;
  likedShorts: Set<string>;
  savedShorts: Set<string>;
  repostedShorts: Set<string>;
  endorsedAuthors: Set<string>;
}

export function viewerSets(vector: ViewerVector): ViewerSets {
  const set = (list: readonly string[] | undefined) => new Set(Array.isArray(list) ? list : []);
  return {
    followedBusinesses: set(vector.followedBusinesses),
    followedUsers: set(vector.followedUsers),
    joinedGroups: set(vector.joinedGroups),
    excludedUsers: set(vector.excludedUsers),
    suppressedAuthors: set(vector.suppressedAuthors),
    suppressedCountries: set(vector.suppressedCountries),
    suppressedTopics: set(vector.suppressedTopics),
    suppressedEntities: set(vector.suppressedEntities),
    seenPosts: set(vector.seenPosts),
    seenStories: set(vector.seenStories),
    shortCategories: set(vector.shortCategories),
    shortsHidden: set(vector.shortsHidden),
    endorsedAuthors: set(vector.endorsedAuthors),
    seenShorts: set(vector.seenShorts),
    likedShorts: set(vector.likedShorts),
    savedShorts: set(vector.savedShorts),
    repostedShorts: set(vector.repostedShorts),
  };
}

function surfaceOn(settings: RankerSettings, surface: string): boolean {
  const value = settings.surfaces?.[surface];
  return value === undefined || value === true;
}

/** hashtextextended(id || uid, 7) % 1000 / 1000 — any deterministic per-pair jitter will do. */
function exploration(id: string, userId: string): number {
  return (fnv1a32(`${id}${userId}`) % 1000) / 1000;
}

function byDate(a: string, b: string): number {
  return Date.parse(b) - Date.parse(a);
}

// ── Posts: rec_feed_posts ───────────────────────────────────────────────────────────────────

export interface RankContext {
  nowMs: number;
}

function postEngagement(post: PoolPost): number {
  return Math.max(0, (post.likes_count || 0) + 2 * (post.comments_count || 0) + 3 * (post.reposts_count || 0));
}

/**
 * Keep newest half and highest-engagement half so viral capacity posts stay candidates.
 * `feed_pool_posts` already returns engagement-desc, so the viral pass walks the pool
 * in order — one date sort only (not two full copies) under a 20k shared pool.
 */
export function selectPostCandidates(pool: readonly PoolPost[], poolSize: number): PoolPost[] {
  if (pool.length <= poolSize) return pool as PoolPost[];
  const recentN = Math.ceil(poolSize / 2);
  const byFresh = [...pool].sort((a, b) => byDate(a.created_at, b.created_at));
  const selected = new Map<string, PoolPost>();
  for (const post of byFresh.slice(0, recentN)) selected.set(post.id, post);
  for (const post of pool) {
    if (selected.size >= poolSize) break;
    if (!selected.has(post.id)) selected.set(post.id, post);
  }
  for (const post of byFresh) {
    if (selected.size >= poolSize) break;
    if (!selected.has(post.id)) selected.set(post.id, post);
  }
  return [...selected.values()];
}

/**
 * Every pool post the viewer may see, best first. The caller pages the result; nothing here
 * depends on the page. `extra` are the viewer's own candidates (the following list): they join
 * after the pool's recent+viral cut, as the SQL's two follow-based UNION branches do.
 */
export function rankPosts(pool: readonly PoolPost[], vector: ViewerVector, settings: RankerSettings, ctx: RankContext, extra: readonly PoolPost[] = []): RankedItem[] {
  const w = settings.weights?.home_feed ?? {};
  const lim = settings.limits ?? {};
  const halfLife = knob(w, 'freshness_half_life_hours', 30, 1, 100_000);
  const perAuthor = Math.max(1, Math.trunc(knob(lim, 'max_per_author', 2, 1, 1_000)));
  const perTopic = Math.max(1, Math.trunc(knob(lim, 'max_per_topic', 3, 1, 1_000)));
  // Default 2_000: recent+viral cut keeps capacity weight without ranking/sorting 20k per page-0
  // (Worker OOM under multi-k concurrent Home). Knob still allows up to the shared pool size.
  const poolSize = Math.max(50, Math.min(20_000, Math.trunc(knob(lim, 'candidate_pool', 2_000, 50, 20_000))));
  const personalized = vector.personalized === true && surfaceOn(settings, 'home_feed');
  const sets = viewerSets(vector);

  const mixed = selectPostCandidates(pool, poolSize);
  const known = new Set(mixed.map((post) => post.id));
  const candidates = extra.length === 0 ? mixed : [...mixed, ...extra.filter((post) => !known.has(post.id))];

  if (!personalized) {
    return [...candidates]
      .sort((a, b) => postEngagement(b) - postEngagement(a) || byDate(a.created_at, b.created_at))
      .map((post) => ({
        id: post.id,
        score: 0,
        reason: postEngagement(post) >= 100 ? 'popular' : 'recent',
      }));
  }

  const wInterest = knob(w, 'w_interest', 3.0, 0, 20);
  const wCountry = knob(w, 'w_country', 2.0, 0, 20);
  const wSocial = knob(w, 'w_social', 3.5, 0, 20);
  const wQuality = knob(w, 'w_quality', 1.5, 0, 20);
  const wFreshness = knob(w, 'w_freshness', 2.5, 0, 20);
  const wExploration = knob(w, 'w_exploration', 0.8, 0, 20);
  const wArticleRec = knob(w, 'w_article_rec', 2.8, 0, 20);
  const penaltySeen = knob(w, 'penalty_seen', 2.5, 0, 20);

  interface Scored { post: PoolPost; score: number; isFollowed: boolean; isArticleEndorsed: boolean; groupKey: string; topicKey: string }
  const scored: Scored[] = [];
  for (const post of candidates) {
    const topics = Array.isArray(post.topics) ? post.topics : [];
    if (isBlocked(vector, post.id, post.author_id, post.country_id, topics, sets)) continue;
    const isFollowed = (!!post.business_id && sets.followedBusinesses.has(post.business_id))
      || (!!post.author_id && sets.followedUsers.has(post.author_id));
    const isArticleEndorsed = !!post.author_id && sets.endorsedAuthors.has(post.author_id);
    const engagement = postEngagement(post);
    const quality = Math.min(1, Math.log(1 + engagement) / Math.log(100));
    const score = wInterest * topicMatch(vector, topics)
      + wCountry * weight(vector.country, post.country_id)
      + wSocial * (isFollowed ? 1 : 0)
      + wArticleRec * (isArticleEndorsed ? 1 : 0)
      + wQuality * quality
      + wFreshness * freshness(post.created_at, halfLife, ctx.nowMs)
      + wExploration * exploration(post.id, vector.userId)
      - (sets.seenPosts.has(post.id) ? penaltySeen : 0);
    scored.push({
      post, score, isFollowed, isArticleEndorsed,
      groupKey: post.business_id ?? post.author_id ?? post.id,
      topicKey: topics[0] ?? '~none~',
    });
  }

  // row_number() over (partition by author/business order by score desc), same for the topic.
  scored.sort((a, b) => b.score - a.score || byDate(a.post.created_at, b.post.created_at));
  const authorRank = new Map<string, number>();
  const topicRank = new Map<string, number>();
  const diverse = new Map<string, boolean>();
  for (const item of scored) {
    const a = (authorRank.get(item.groupKey) ?? 0) + 1;
    authorRank.set(item.groupKey, a);
    const t = (topicRank.get(item.topicKey) ?? 0) + 1;
    topicRank.set(item.topicKey, t);
    const topics = item.post.topics;
    diverse.set(item.post.id, a <= perAuthor && (!topics || topics.length === 0 || t <= perTopic));
  }
  scored.sort((a, b) => {
    const sa = sets.seenPosts.has(a.post.id) ? 1 : 0;
    const sb = sets.seenPosts.has(b.post.id) ? 1 : 0;
    const da = diverse.get(a.post.id) ? 1 : 0;
    const db = diverse.get(b.post.id) ? 1 : 0;
    // Unseen posts take the head. A seen post keeps its score, but only after every
    // unseen candidate: a penalty of 2.5 was not moving already-shown posts off page 1.
    return sa - sb || db - da || b.score - a.score || byDate(a.post.created_at, b.post.created_at);
  });

  return scored.map((item) => ({
    id: item.post.id,
    score: Math.round(item.score * 10_000) / 10_000,
    reason: reasonFor(
      vector,
      sets,
      item.post.topics,
      item.post.country_id,
      item.post.author_id,
      item.post.business_id,
      item.isFollowed,
      false,
      item.isArticleEndorsed,
    ),
  }));
}

// ── Stories: rec_surface_stories ────────────────────────────────────────────────────────────

export function rankStories(pool: readonly PoolStory[], vector: ViewerVector, settings: RankerSettings, ctx: RankContext): RankedItem[] {
  const w = settings.weights?.stories ?? {};
  const halfLife = knob(w, 'freshness_half_life_hours', 8, 1, 720);
  const personalized = vector.personalized === true && surfaceOn(settings, 'stories');
  const sets = viewerSets(vector);
  const wSocial = knob(w, 'w_social', 6.0, 0, 30);
  const wAccompany = knob(w, 'w_accompany', 8.0, 0, 30);
  const wInterest = knob(w, 'w_interest', 1.5, 0, 20);
  const wCountry = knob(w, 'w_country', 1.0, 0, 20);
  const wFreshness = knob(w, 'w_freshness', 3.0, 0, 20);
  const wVelocity = knob(w, 'w_velocity', 2.5, 0, 20);
  const wArticleRec = knob(w, 'w_article_rec', 2.0, 0, 20);
  const penaltySeen = knob(w, 'penalty_seen', 4.0, 0, 20);
  const engaged = vector.storyAuthorsEngaged ?? {};

  const candidates = [...pool]
    .filter((story) => !story.expires_at || Date.parse(story.expires_at) > ctx.nowMs)
    .sort((a, b) => byDate(a.created_at, b.created_at))
    .slice(0, 400);

  interface Scored { story: PoolStory; score: number; social: boolean; accompanied: boolean }
  const scored: Scored[] = [];
  for (const story of candidates) {
    const topics = Array.isArray(story.topics) ? story.topics : [];
    if (isBlocked(vector, story.id, story.user_id, story.country_id, topics, sets)) continue;
    const own = story.user_id === vector.userId;
    const sharedGroups = (story.author_groups ?? []).filter((group) => sets.joinedGroups.has(group)).length;
    const pastEngagement = weight(engaged, story.user_id);
    const accompanied = sets.followedUsers.has(story.user_id);
    const articleEndorsed = sets.endorsedAuthors.has(story.user_id);
    let score = own ? 1000 : 0;
    if (personalized) {
      score += wSocial * Math.min(1, sharedGroups * 0.4 + pastEngagement * 0.3)
        + wAccompany * (accompanied ? 1 : 0)
        + wArticleRec * (articleEndorsed ? 1 : 0)
        + wInterest * topicMatch(vector, topics)
        + wCountry * weight(vector.country, story.country_id);
    }
    score += wFreshness * freshness(story.created_at, halfLife, ctx.nowMs)
      + wVelocity * Math.min(1, (story.recent_views || 0) / 10)
      - (sets.seenStories.has(story.id) ? penaltySeen : 0);
    scored.push({ story, score, social: sharedGroups > 0 || pastEngagement > 0, accompanied });
  }
  scored.sort((a, b) => b.score - a.score || byDate(a.story.created_at, b.story.created_at));

  return scored.map(({ story, score, social, accompanied }) => ({
    id: story.id,
    score: Math.round(score * 10_000) / 10_000,
    reason: story.user_id === vector.userId ? 'own'
      : personalized && accompanied ? 'followed'
      : personalized && social ? 'social'
      : reasonFor(vector, sets, story.topics, story.country_id, story.user_id, null, false, !personalized),
  }));
}

// ── Viral Shorts: shorts_viral_feed ─────────────────────────────────────────────────────────

export interface RankedShort extends PoolShort {
  viewer_liked: boolean;
  viewer_saved: boolean;
  viewer_following: boolean;
  score: number;
  reposts_count: number;
  viewer_reposted: boolean;
}

export function rankViralShorts(
  pool: readonly PoolShort[],
  vector: ViewerVector,
  settings: RankerSettings,
  ctx: RankContext & { exclude: readonly string[]; limit: number },
): RankedShort[] {
  if (!settings.shorts_enabled) return [];
  const r = settings.shorts_ranking ?? {};
  const halfLife = Math.max(1, knob(r, 'freshness_half_life_hours', 36, 1, 100_000));
  const maxPerPage = Math.max(1, Math.min(5, Math.trunc(knob(r, 'viral_max_per_page', 1, 1, 5))));
  const affFollowing = knob(r, 'affinity_following', 0.45, 0, 10);
  const affCategory = knob(r, 'affinity_category', 0.18, 0, 10);
  const affCountry = knob(r, 'affinity_country', 0.12, 0, 10);
  const affArticleRec = knob(r, 'affinity_article_rec', 0.55, 0, 10);
  const limit = Math.max(1, Math.min(30, ctx.limit));
  const sets = viewerSets(vector);
  const exclude = new Set(ctx.exclude.slice(0, 200));

  interface Scored { short: PoolShort; score: number; publishedMs: number }
  const scored: Scored[] = [];
  for (const short of pool) {
    if (short.is_sponsored) continue;
    if (exclude.has(short.id) || sets.shortsHidden.has(short.id)) continue;
    if (short.author_user_id && sets.excludedUsers.has(short.author_user_id)) continue;
    const publishedAt = short.published_at ?? short.created_at;
    const score = (short.quality_score || 0)
      + 0.5 * freshness(publishedAt, halfLife, ctx.nowMs)
      + (sets.followedBusinesses.has(short.business_page_id) ? affFollowing : 0)
      + (short.category && sets.shortCategories.has(short.category) ? affCategory : 0)
      + (short.country_name && vector.viewerCountry && short.country_name === vector.viewerCountry ? affCountry : 0)
      + (short.author_user_id && sets.endorsedAuthors.has(short.author_user_id) ? affArticleRec : 0);
    scored.push({ short, score, publishedMs: Date.parse(publishedAt) || 0 });
  }
  scored.sort((a, b) => b.score - a.score || b.publishedMs - a.publishedMs);
  const pageRank = new Map<string, number>();
  const tier = new Map<string, number>();
  for (const item of scored) {
    const rank = (pageRank.get(item.short.business_page_id) ?? 0) + 1;
    pageRank.set(item.short.business_page_id, rank);
    tier.set(item.short.id, rank <= maxPerPage ? 0 : 1);
  }
  scored.sort((a, b) => {
    const sa = sets.seenShorts.has(a.short.id) ? 1 : 0;
    const sb = sets.seenShorts.has(b.short.id) ? 1 : 0;
    // A Short the viewer has already been shown waits behind every one they have not.
    // It is not removed: a catalogue they have finished still plays, after the new ones.
    return sa - sb || (tier.get(a.short.id)! - tier.get(b.short.id)!) || b.score - a.score || b.publishedMs - a.publishedMs;
  });

  return scored.slice(0, limit).map(({ short, score }) => ({
    ...short,
    viewer_liked: sets.likedShorts.has(short.id),
    viewer_saved: sets.savedShorts.has(short.id),
    viewer_following: sets.followedBusinesses.has(short.business_page_id),
    score: Math.round(score * 1_000_000) / 1_000_000,
    // A pool cached before reposts existed carries no count: none yet.
    reposts_count: typeof short.reposts_count === 'number' ? short.reposts_count : 0,
    viewer_reposted: sets.repostedShorts.has(short.id),
  }));
}

// ── Cursor ──────────────────────────────────────────────────────────────────────────────────

export interface HomeCursor {
  v: 1;
  /** The ranked session the reader is paging through. */
  s: string;
  /** Offset into the session's ids. */
  o: number;
  /** The shared page (stories/journeys/events/help) that goes with this offset. */
  p: number;
  /** get_cached_feed_page's story cursor (oldest story returned so far), or null. */
  t: string | null;
  /** 1: this page walks older approved posts past the ranked head. */
  a?: 1;
  /** Keyset created_at of the last archive row already returned. Null starts at the newest. */
  bc?: string | null;
  /** Keyset id of that row. */
  bi?: string | null;
}

const CURSOR_MAX_CHARS = 512;

export function encodeCursor(cursor: HomeCursor): string {
  const json = JSON.stringify(cursor);
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** null for anything that is not a cursor this module produced: the caller starts a new session. */
/**
 * The shared page's story cursor is the created_at of the oldest story returned so far, exactly as
 * PostgREST wrote it (ISO 8601, optional fraction and offset). It becomes part of a shared cache key
 * and a database parameter, so any other shape is refused here, before either is touched.
 */
const STORY_CURSOR_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})?$/;

export function isStoryCursor(value: string): boolean {
  return value.length <= 64 && STORY_CURSOR_RE.test(value) && Number.isFinite(Date.parse(value));
}

export function decodeCursor(raw: string | null | undefined): HomeCursor | null {
  if (!raw || raw.length > CURSOR_MAX_CHARS || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (raw.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded)) as Partial<HomeCursor>;
    if (parsed.v !== 1 || typeof parsed.s !== 'string' || !/^[0-9a-f-]{36}$/i.test(parsed.s)) return null;
    if (!Number.isInteger(parsed.o) || (parsed.o as number) < 0 || (parsed.o as number) > 10_000) return null;
    if (!Number.isInteger(parsed.p) || (parsed.p as number) < 0 || (parsed.p as number) > 500) return null;
    const t = parsed.t === null || parsed.t === undefined ? null : typeof parsed.t === 'string' && isStoryCursor(parsed.t) ? parsed.t : null;
    if (parsed.t !== undefined && parsed.t !== null && t === null) return null;
    const cursor: HomeCursor = { v: 1, s: parsed.s.toLowerCase(), o: parsed.o as number, p: parsed.p as number, t };
    if (parsed.a === undefined) return cursor;
    if (parsed.a !== 1) return null;
    const bc = parsed.bc === null || parsed.bc === undefined ? null
      : typeof parsed.bc === 'string' && isStoryCursor(parsed.bc) ? parsed.bc
      : undefined;
    const bi = parsed.bi === null || parsed.bi === undefined ? null
      : typeof parsed.bi === 'string' && /^[0-9a-f-]{36}$/i.test(parsed.bi) ? parsed.bi.toLowerCase()
      : undefined;
    if (bc === undefined || bi === undefined) return null;
    return { ...cursor, a: 1, bc, bi };
  } catch {
    return null;
  }
}
