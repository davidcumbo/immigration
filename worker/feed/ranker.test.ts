import { describe, expect, it } from 'vitest';
import {
  decodeCursor, encodeCursor, freshness, knob, rankPosts, rankStories, rankViralShorts, topicMatch,
  type PoolPost, type PoolShort, type PoolStory, type RankerSettings, type ViewerVector,
} from './ranker';

const NOW = Date.parse('2026-10-07T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const SETTINGS: RankerSettings = {
  recommendations_enabled: true,
  weights: { home_feed: {}, stories: {} },
  limits: {},
  surfaces: {},
  shorts_enabled: true,
  shorts_ranking: {},
};

function vector(overrides: Partial<ViewerVector> = {}): ViewerVector {
  return {
    userId: uuid(999), personalized: true, cold: false,
    topic: {}, country: {},
    followedBusinesses: [], joinedGroups: [], followedUsers: [],
    suppressedAuthors: [], suppressedCountries: [], suppressedTopics: [], suppressedEntities: [],
    excludedUsers: [], viewerCountry: null,
    seenPosts: [], seenStories: [], shortCategories: [], shortsHidden: [], likedShorts: [], savedShorts: [],
    storyAuthorsEngaged: {},
    ...overrides,
  };
}

function post(n: number, overrides: Partial<PoolPost> = {}): PoolPost {
  return {
    id: uuid(n), author_id: uuid(100 + n), business_id: null, created_at: hoursAgo(n),
    likes_count: 0, comments_count: 0, reposts_count: 0, topics: [], country_id: null, ...overrides,
  };
}

describe('shared pieces', () => {
  it('knob clamps and falls back like paths_knob', () => {
    expect(knob({ w: 5 }, 'w', 1, 0, 3)).toBe(3);
    expect(knob({ w: '2.5' }, 'w', 1, 0, 3)).toBe(2.5);
    expect(knob({ w: 'x' }, 'w', 1, 0, 3)).toBe(1);
    expect(knob(undefined, 'w', 1, 0, 3)).toBe(1);
  });

  it('topicMatch is the mean of matched weights, not the sum', () => {
    const v = vector({ topic: { visa: 1, work: 0.5 } });
    expect(topicMatch(v, ['visa', 'work'])).toBe(0.75);
    expect(topicMatch(v, ['visa', 'work', 'other', 'another'])).toBe(0.375);
    expect(topicMatch(v, [])).toBe(0);
  });

  it('freshness halves per half-life and is 0 for garbage', () => {
    expect(freshness(hoursAgo(0), 30, NOW)).toBeCloseTo(1, 6);
    expect(freshness(hoursAgo(30), 30, NOW)).toBeCloseTo(0.5, 6);
    expect(freshness('nope', 30, NOW)).toBe(0);
    expect(freshness(null, 30, NOW)).toBe(0);
  });
});

describe('rankPosts (rec_feed_posts)', () => {
  it('without personalization ranks high-engagement (viral) posts ahead of fresher quiet ones', () => {
    const ranked = rankPosts([
      post(1, { likes_count: 0 }),
      post(2, { likes_count: 2000, comments_count: 100 }),
      post(3, { likes_count: 5 }),
    ], vector({ personalized: false }), SETTINGS, { nowMs: NOW });
    expect(ranked.map((r) => r.id)).toEqual([uuid(2), uuid(3), uuid(1)]);
    expect(ranked[0]?.reason).toBe('popular');
    expect(ranked.every((r) => r.score === 0)).toBe(true);
  });

  it('keeps older viral posts inside the candidate cut when the pool is larger than candidate_pool', () => {
    const lim = { ...(SETTINGS.limits ?? {}), candidate_pool: 4 };
    const settings = { ...SETTINGS, limits: lim };
    const pool = [
      post(1, { likes_count: 0 }),
      post(2, { likes_count: 0 }),
      post(3, { likes_count: 0 }),
      post(4, { likes_count: 0 }),
      post(50, { likes_count: 5000, comments_count: 800, reposts_count: 100 }),
    ];
    const ranked = rankPosts(pool, vector({ personalized: false }), settings, { nowMs: NOW });
    expect(ranked.map((r) => r.id)).toContain(uuid(50));
    expect(ranked[0]?.id).toBe(uuid(50));
  });

  it('a matching topic and country, or a followed author, lifts a post above a fresher stranger', () => {
    const ranked = rankPosts([
      post(1), // freshest, nothing else
      post(5, { author_id: uuid(555) }), // followed user: w_social 3.5
      post(6, { topics: ['visa'], country_id: uuid(777) }), // w_interest 3.0 + w_country 2.0
    ], vector({ followedUsers: [uuid(555)], topic: { visa: 1 }, country: { [uuid(777)]: 1 } }), SETTINGS, { nowMs: NOW });
    // The SQL's default weights: topic + country (5.0) beats a followed author (3.5), and both
    // beat freshness alone (at most 2.5).
    expect(ranked.map((r) => r.id)).toEqual([uuid(6), uuid(5), uuid(1)]);
    expect(ranked.map((r) => r.reason)).toEqual(['country_and_topic', 'social', 'popular']);
  });

  it('lifts a specialist endorsed by article recommendations above a fresher stranger', () => {
    const ranked = rankPosts([
      post(1),
      post(8, { author_id: uuid(888) }),
    ], vector({ endorsedAuthors: [uuid(888)] }), SETTINGS, { nowMs: NOW });
    expect(ranked.map((r) => r.id)).toEqual([uuid(8), uuid(1)]);
    expect(ranked[0]?.reason).toBe('article_recommended');
  });

  it('drops blocked or suppressed content, and penalises what was already seen', () => {
    const ranked = rankPosts([
      post(1, { author_id: uuid(400) }), // blocked author
      post(2, { country_id: uuid(401) }), // suppressed country
      post(3, { topics: ['spam'] }), // suppressed topic
      post(4), // suppressed entity
      post(5), // seen
      post(6),
    ], vector({
      excludedUsers: [uuid(400)], suppressedCountries: [uuid(401)], suppressedTopics: ['spam'],
      suppressedEntities: [uuid(4)], seenPosts: [uuid(5)],
    }), SETTINGS, { nowMs: NOW });
    expect(ranked.map((r) => r.id)).toEqual([uuid(6), uuid(5)]);
  });

  it('puts an unseen post ahead of a seen post no matter how many likes the seen one has', () => {
    const ranked = rankPosts([
      post(1, { likes_count: 10_000 }),
      post(2, { likes_count: 0 }),
    ], vector({ seenPosts: [uuid(1)] }), SETTINGS, { nowMs: NOW });
    expect(ranked.map((r) => r.id)).toEqual([uuid(2), uuid(1)]);
  });

  it('keeps at most max_per_author posts of one author ahead of the rest', () => {
    const sameAuthor = [1, 2, 3, 4].map((n) => post(n, { author_id: uuid(300) }));
    const other = post(10, { author_id: uuid(301) });
    const ranked = rankPosts([...sameAuthor, other], vector(), SETTINGS, { nowMs: NOW });
    // Two of the author's posts may rank first; the third and fourth fall behind the other author.
    const position = ranked.findIndex((r) => r.id === uuid(10));
    expect(position).toBeLessThanOrEqual(2);
    expect(ranked).toHaveLength(5);
  });

  it('is deterministic for the same viewer and pool', () => {
    const pool = [1, 2, 3, 4, 5].map((n) => post(n, { topics: ['a'] }));
    const a = rankPosts(pool, vector(), SETTINGS, { nowMs: NOW });
    const b = rankPosts(pool, vector(), SETTINGS, { nowMs: NOW });
    expect(a).toEqual(b);
  });
});

describe('rankStories (rec_surface_stories)', () => {
  const story = (n: number, overrides: Partial<PoolStory> = {}): PoolStory => ({
    id: uuid(n), user_id: uuid(200 + n), created_at: hoursAgo(n), expires_at: hoursAgo(-24),
    topics: [], country_id: null, recent_views: 0, author_groups: [], ...overrides,
  });

  it('puts the viewer’s own story first, then an accompanied author, then shared groups', () => {
    const v = vector({ userId: uuid(201), followedUsers: [uuid(202)], joinedGroups: [uuid(900)] });
    const ranked = rankStories([
      story(3, { author_groups: [uuid(900)] }),
      story(2),
      story(1, { user_id: uuid(201) }),
      story(4),
    ], v, SETTINGS, { nowMs: NOW });
    expect(ranked.map((r) => r.id)).toEqual([uuid(1), uuid(2), uuid(3), uuid(4)]);
    expect(ranked.map((r) => r.reason)).toEqual(['own', 'followed', 'social', 'popular']);
  });

  it('drops expired and blocked stories', () => {
    const ranked = rankStories([
      story(1, { expires_at: hoursAgo(1) }),
      story(2, { user_id: uuid(400) }),
      story(3),
    ], vector({ excludedUsers: [uuid(400)] }), SETTINGS, { nowMs: NOW });
    expect(ranked.map((r) => r.id)).toEqual([uuid(3)]);
  });
});

describe('rankViralShorts (shorts_viral_feed)', () => {
  const short = (n: number, overrides: Partial<PoolShort> = {}): PoolShort => ({
    id: uuid(n), business_page_id: uuid(500 + n), author_user_id: uuid(600 + n), category: null, country_name: null,
    published_at: hoursAgo(n), created_at: hoursAgo(n), quality_score: 0.2, ranking_score: 0.2, is_sponsored: false, ...overrides,
  });

  it('returns nothing while Shorts are switched off', () => {
    expect(rankViralShorts([short(1)], vector(), { ...SETTINGS, shorts_enabled: false }, { nowMs: NOW, exclude: [], limit: 6 })).toEqual([]);
  });

  it('excludes hidden, session-excluded and blocked-author Shorts and attaches the viewer flags', () => {
    const ranked = rankViralShorts([
      short(1), // excluded by the client this session
      short(2), // hidden (not interested)
      short(3, { author_user_id: uuid(400) }), // blocked author
      short(4, { business_page_id: uuid(700) }),
    ], vector({ excludedUsers: [uuid(400)], shortsHidden: [uuid(2)], likedShorts: [uuid(4)], followedBusinesses: [uuid(700)] }),
    SETTINGS, { nowMs: NOW, exclude: [uuid(1)], limit: 6 });
    expect(ranked.map((r) => r.id)).toEqual([uuid(4)]);
    expect(ranked[0]).toMatchObject({ viewer_liked: true, viewer_saved: false, viewer_following: true });
  });

  // Reposts (2026-10-24): the count from the pool, the viewer's flag from the vector — and a
  // pool or vector cached before reposts existed reads as none.
  it('attaches the repost count and the viewer\'s repost, none for an older pool or vector', () => {
    const [reposted] = rankViralShorts([short(4, { reposts_count: 7 })], vector({ repostedShorts: [uuid(4)] }),
      SETTINGS, { nowMs: NOW, exclude: [], limit: 6 });
    expect(reposted).toMatchObject({ reposts_count: 7, viewer_reposted: true });
    const [older] = rankViralShorts([short(4)], vector(), SETTINGS, { nowMs: NOW, exclude: [], limit: 6 });
    expect(older).toMatchObject({ reposts_count: 0, viewer_reposted: false });
  });

  it('lets one page take at most viral_max_per_page slots before the others', () => {
    const ranked = rankViralShorts([
      short(1, { business_page_id: uuid(700), quality_score: 0.9 }),
      short(2, { business_page_id: uuid(700), quality_score: 0.8 }),
      short(3, { business_page_id: uuid(701), quality_score: 0.1 }),
    ], vector(), SETTINGS, { nowMs: NOW, exclude: [], limit: 6 });
    expect(ranked.map((r) => r.id)).toEqual([uuid(1), uuid(3), uuid(2)]);
  });

  it('puts a Short the viewer has not seen ahead of one they have, whatever the score', () => {
    const ranked = rankViralShorts([
      short(1, { quality_score: 0.9 }),
      short(2, { quality_score: 0.1 }),
    ], vector({ seenShorts: [uuid(1)] }), SETTINGS, { nowMs: NOW, exclude: [], limit: 6 });
    expect(ranked.map((r) => r.id)).toEqual([uuid(2), uuid(1)]);
  });
});

describe('cursor', () => {
  it('round-trips and refuses garbage', () => {
    const cursor = { v: 1 as const, s: uuid(42), o: 40, p: 2, t: '2026-10-01T00:00:00+00:00' };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor('not base64url!')).toBeNull();
    expect(decodeCursor(encodeCursor({ ...cursor, o: -1 }))).toBeNull();
    expect(decodeCursor(encodeCursor({ ...cursor, s: 'x' }))).toBeNull();
    expect(decodeCursor('a'.repeat(600))).toBeNull();
  });

  it('accepts only a PostgREST timestamp as the story cursor', () => {
    const cursor = { v: 1 as const, s: uuid(42), o: 40, p: 2, t: null };
    expect(decodeCursor(encodeCursor({ ...cursor, t: '2026-10-01T00:00:00.123456+00:00' }))?.t).toBe('2026-10-01T00:00:00.123456+00:00');
    expect(decodeCursor(encodeCursor({ ...cursor, t: '2026-10-01 00:00:00Z' }))?.t).toBe('2026-10-01 00:00:00Z');
    expect(decodeCursor(encodeCursor(cursor))?.t).toBeNull();
    // Anything else would become a distinct shared cache key and a database parameter.
    for (const t of ['x', 'now()', '2026-13-45T00:00:00Z', "2026-10-01T00:00:00Z'); drop", '1'.repeat(64)]) {
      expect(decodeCursor(encodeCursor({ ...cursor, t }))).toBeNull();
    }
  });

  it('round-trips an archive cursor and refuses a bad keyset', () => {
    const cursor = { v: 1 as const, s: uuid(42), o: 200, p: 20, t: null, a: 1 as const, bc: '2026-10-01T00:00:00.123456+00:00', bi: uuid(7) };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    expect(decodeCursor(encodeCursor({ ...cursor, bc: null, bi: null }))).toEqual({ ...cursor, bc: null, bi: null });
    expect(decodeCursor(encodeCursor({ ...cursor, bc: 'yesterday' }))).toBeNull();
  });
});
