import { describe, expect, it } from 'vitest';
import {
  EMPTY_FEED_VIEW,
  MAX_SHOWN_PAGES,
  adoptPendingFeed,
  composeHomeFeed,
  reconcileFeedView,
  reorderPostsInPlace,
  samePageItems,
  type FeedViewState,
  type HomeFeedItem,
  type HomeFeedPage,
  type ReconcileContext,
} from './homeFeed';
import type { FeedRanking } from './feedOverlay';

/**
 * The Home Feed's view rules (see lib/homeFeed.ts): one first paint, nothing on screen moves,
 * a newer feed waits for the reader, the view owns what it shows. Each rule is pinned here.
 */

const post = (id: string, author = 'u-' + id, extra: Partial<HomeFeedItem> = {}): HomeFeedItem =>
  ({ id, type: 'post', authorUserId: author, author: { id: author }, likes: 0, ...extra });

function page(fetchedAt: number, items: HomeFeedItem[], over: Partial<HomeFeedPage> = {}): HomeFeedPage {
  return { items, nextPage: undefined, nextTurismoCursor: null, fetchedAt, generation: fetchedAt, ranked: false, shared: true, ...over };
}

const NOW_GENERATION = 1_000;
const RESTORED_GENERATION = 10; // older than this page lifetime

function ctx(over: Partial<ReconcileContext> = {}): ReconcileContext {
  return {
    canAdoptGeneration: (generation) => generation >= NOW_GENERATION,
    readerAtTop: false,
    forceAdopt: false,
    rankingFor: () => null,
    ...over,
  };
}

const ids = (state: FeedViewState) => state.shown.flatMap((p) => p.items.map((item) => item.id));

describe('rule 1 — one first paint', () => {
  it('draws a fresh first page as soon as it exists', () => {
    const first = page(NOW_GENERATION, [post('a'), post('b')]);
    const state = reconcileFeedView(EMPTY_FEED_VIEW, [first], ctx());
    expect(ids(state)).toEqual(['a', 'b']);
    expect(state.generation).toBe(NOW_GENERATION);
  });

  it('keeps a snapshot from the last visit behind the skeleton until it is allowed', () => {
    const restored = page(RESTORED_GENERATION, [post('old')]);
    expect(reconcileFeedView(EMPTY_FEED_VIEW, [restored], ctx())).toBe(EMPTY_FEED_VIEW);
    const allowed = reconcileFeedView(EMPTY_FEED_VIEW, [restored], ctx({ canAdoptGeneration: () => true }));
    expect(ids(allowed)).toEqual(['old']);
  });

  it('captures the ranking of the generation it adopts', () => {
    const ranking: FeedRanking = { order: ['b', 'a'], storyOrder: null };
    const state = reconcileFeedView(EMPTY_FEED_VIEW, [page(NOW_GENERATION, [post('a'), post('b')])], ctx({
      rankingFor: (generation) => (generation === NOW_GENERATION ? ranking : null),
    }));
    expect(state.ranking).toBe(ranking);
  });

  it('a reset in flight (no pages) keeps what is drawn', () => {
    const state = reconcileFeedView(EMPTY_FEED_VIEW, [page(NOW_GENERATION, [post('a')])], ctx());
    expect(reconcileFeedView(state, [], ctx())).toBe(state);
    expect(reconcileFeedView(state, undefined, ctx())).toBe(state);
  });
});

describe('rule 2 — nothing already on screen moves', () => {
  const p0 = page(NOW_GENERATION, [post('a'), post('b')]);
  const shown = reconcileFeedView(EMPTY_FEED_VIEW, [p0], ctx());

  it('appends the next page of the same feed below', () => {
    const p1 = page(NOW_GENERATION + 1, [post('c')], { generation: NOW_GENERATION });
    expect(ids(reconcileFeedView(shown, [p0, p1], ctx()))).toEqual(['a', 'b', 'c']);
  });

  it('drops from an appended page whatever is already shown (offset pages overlap)', () => {
    const p1 = page(NOW_GENERATION + 1, [post('b'), post('c')], { generation: NOW_GENERATION });
    expect(ids(reconcileFeedView(shown, [p0, p1], ctx()))).toEqual(['a', 'b', 'c']);
  });

  it('a page that only repeats what is shown adds nothing, not even an empty page toward the cap', () => {
    const repeat = page(NOW_GENERATION + 1, [post('a'), post('b')], { generation: NOW_GENERATION });
    expect(reconcileFeedView(shown, [p0, repeat], ctx())).toBe(shown);
  });

  it('a later page\'s story row for an author already shown is kept for its new stories, and joins the one row', () => {
    const story = (id: string, created: string) => ({ id, user_id: 'ana', created_at: created });
    const row = (stories: any[]): HomeFeedItem =>
      ({ id: 'turismo-group-ana', type: 'turismo_group', authorId: 'ana', posts: stories, timestamp: stories[0].created_at });
    const first = page(NOW_GENERATION, [post('a'), row([story('s2', '2026-01-02T00:00:00Z')])]);
    const start = reconcileFeedView(EMPTY_FEED_VIEW, [first], ctx());
    const sameStoriesAgain = page(NOW_GENERATION + 1, [row([story('s2', '2026-01-02T00:00:00Z')])], { generation: NOW_GENERATION });
    expect(reconcileFeedView(start, [first, sameStoriesAgain], ctx())).toBe(start);
    const moreStories = page(NOW_GENERATION + 2, [post('b'), row([story('s1', '2026-01-01T00:00:00Z')])], { generation: NOW_GENERATION });
    const next = reconcileFeedView(start, [first, moreStories], ctx());
    const out = composeHomeFeed(next.shown, { ranking: null, blocked: new Set() });
    expect(out.map((item) => item.id)).toEqual(['a', 'turismo-group-ana', 'b']);
    expect(out[1].posts.map((s: { id: string }) => s.id)).toEqual(['s2', 's1']);
  });

  it('takes a newer copy of a shown page when only its counters changed', () => {
    const counted = page(NOW_GENERATION, [post('a', 'u-a', { likes: 7 }), post('b')]);
    const next = reconcileFeedView(shown, [counted], ctx());
    expect(next.shown[0]).toBe(counted);
  });

  it('never takes a copy of a shown page whose items changed', () => {
    const reshuffled = page(NOW_GENERATION, [post('b'), post('a')]);
    expect(reconcileFeedView(shown, [reshuffled], ctx())).toBe(shown);
  });

  it('keeps drawing pages the query let go of (its page cap), so nothing vanishes above the reader', () => {
    const p1 = page(NOW_GENERATION + 1, [post('c')], { generation: NOW_GENERATION });
    const p2 = page(NOW_GENERATION + 2, [post('d')], { generation: NOW_GENERATION });
    const withThree = reconcileFeedView(reconcileFeedView(shown, [p0, p1], ctx()), [p0, p1, p2], ctx());
    // The cache dropped p0; the view still has it.
    const afterDrop = reconcileFeedView(withThree, [p1, p2], ctx());
    expect(ids(afterDrop)).toEqual(['a', 'b', 'c', 'd']);
  });

  it(`stops at ${MAX_SHOWN_PAGES} pages`, () => {
    let state = shown;
    const pages = [p0];
    for (let i = 1; i < MAX_SHOWN_PAGES + 3; i += 1) {
      pages.push(page(NOW_GENERATION + i, [post('x' + i)], { generation: NOW_GENERATION }));
      state = reconcileFeedView(state, [...pages], ctx());
    }
    expect(state.shown).toHaveLength(MAX_SHOWN_PAGES);
  });

  it('returns the same state object when nothing changed', () => {
    expect(reconcileFeedView(shown, [p0], ctx())).toBe(shown);
  });
});

describe('rule 3 — a newer feed waits for the reader', () => {
  const p0 = page(NOW_GENERATION, [post('a'), post('b')]);
  const shown = reconcileFeedView(EMPTY_FEED_VIEW, [p0], ctx());
  const newer = page(NOW_GENERATION + 50, [post('new'), post('a'), post('b')]);

  it('is held, not drawn, when the reader is down the list', () => {
    const held = reconcileFeedView(shown, [newer], ctx());
    expect(ids(held)).toEqual(['a', 'b']);
    expect(held.pending).toEqual([newer]);
  });

  it('is drawn at once for a reader at the top', () => {
    expect(ids(reconcileFeedView(shown, [newer], ctx({ readerAtTop: true })))).toEqual(['new', 'a', 'b']);
  });

  it('is drawn wherever the reader is when they asked for it', () => {
    expect(ids(reconcileFeedView(shown, [newer], ctx({ forceAdopt: true })))).toEqual(['new', 'a', 'b']);
  });

  it('a refresh listing exactly what is shown is taken in place, keeping the order being read', () => {
    const ranked = { ...shown, ranking: { order: ['b', 'a'], storyOrder: null } };
    const same = page(NOW_GENERATION + 60, [post('a', 'u-a', { likes: 3 }), post('b')]);
    const next = reconcileFeedView(ranked, [same], ctx({ rankingFor: () => ({ order: ['a', 'b'], storyOrder: null }) }));
    expect(next.generation).toBe(NOW_GENERATION + 60);
    expect(next.shown[0]).toBe(same);
    expect(next.ranking).toEqual({ order: ['b', 'a'], storyOrder: null });
    expect(next.pending).toBeNull();
  });

  it('pages of the held feed that load further down still appear below the reader', () => {
    const held = reconcileFeedView(shown, [newer], ctx());
    const newerP1 = page(NOW_GENERATION + 51, [post('c')], { generation: NOW_GENERATION + 50 });
    const next = reconcileFeedView(held, [newer, newerP1], ctx());
    expect(ids(next)).toEqual(['a', 'b', 'c']);
    expect(next.pending).toEqual([newer, newerP1]);
  });

  it('the pill adopts the held feed', () => {
    const held = reconcileFeedView(shown, [newer], ctx());
    const adopted = adoptPendingFeed(held, () => null);
    expect(ids(adopted)).toEqual(['new', 'a', 'b']);
    expect(adopted.pending).toBeNull();
    expect(adoptPendingFeed(shown, () => null)).toBe(shown);
  });
});

describe('samePageItems', () => {
  it('compares type and id in order, nothing else', () => {
    expect(samePageItems(page(1, [post('a'), post('b')]), page(2, [post('a', 'u-a', { likes: 9 }), post('b')]))).toBe(true);
    expect(samePageItems(page(1, [post('a'), post('b')]), page(2, [post('b'), post('a')]))).toBe(false);
    expect(samePageItems(page(1, [post('a')]), page(2, [{ id: 'a', type: 'turismo_journey' }]))).toBe(false);
  });
});

describe('reorderPostsInPlace', () => {
  const journey = { id: 'j', type: 'turismo_journey' };
  it('moves posts only within the slots posts occupy', () => {
    const items = [post('a'), journey, post('b'), post('c')];
    expect(reorderPostsInPlace(items, ['c', 'a']).map((item) => item.id)).toEqual(['c', 'j', 'a', 'b']);
  });
  it('returns the same array when the ranking changes nothing, or is absent', () => {
    const items = [post('a'), post('b')];
    expect(reorderPostsInPlace(items, ['a', 'b'])).toBe(items);
    expect(reorderPostsInPlace(items, null)).toBe(items);
    expect(reorderPostsInPlace(items, [])).toBe(items);
  });
});

describe('composeHomeFeed', () => {
  const none = new Set<string>();
  const story = (id: string, user: string, created: string) => ({ id, user_id: user, created_at: created });
  const storyRow = (user: string, stories: any[]): HomeFeedItem =>
    ({ id: `turismo-group-${user}`, type: 'turismo_group', authorId: user, posts: stories, timestamp: stories[0].created_at });

  it('leaves out what a block hides: posts, journeys and stories by blocked accounts', () => {
    const items: HomeFeedItem[] = [
      post('p1', 'blocked'),
      post('p2', 'ok'),
      { id: 'j1', type: 'turismo_journey', author: { id: 'blocked' } },
      storyRow('blocked', [story('s1', 'blocked', '2026-01-02')]),
      { id: 'e', type: 'event_group', events: [{ id: 'e1' }] },
    ];
    const out = composeHomeFeed([page(1, items)], { ranking: null, blocked: new Set(['blocked']) });
    expect(out.map((item) => item.id)).toEqual(['p2', 'e']);
  });

  it('a business post is filtered by the person behind it, not by the page', () => {
    const business = post('p1', 'person', { author: { id: 'business-page' } });
    expect(composeHomeFeed([page(1, [business])], { ranking: null, blocked: new Set(['person']) })).toEqual([]);
    expect(composeHomeFeed([page(1, [business])], { ranking: null, blocked: new Set(['business-page']) })).toHaveLength(1);
  });

  it('never repeats a help request the reader has already been shown', () => {
    const help = (id: string, requestIds: string[]): HomeFeedItem =>
      ({ id, type: 'help_request_group', requests: requestIds.map((r) => ({ id: r })) });
    const out = composeHomeFeed([
      page(1, [post('a'), help('h-1', ['r1', 'r2'])]),
      page(2, [post('b'), help('h-1b', ['r1', 'r2'])]),
      page(3, [post('c'), help('h-3', ['r2', 'r3'])]),
    ], { ranking: null, blocked: none });
    expect(out.map((item) => item.id)).toEqual(['a', 'h-1', 'b', 'c', 'h-3']);
    expect(out[4].requests.map((r: { id: string }) => r.id)).toEqual(['r3']);
  });

  it('an author keeps ONE story row: stories from a later page join it', () => {
    const out = composeHomeFeed([
      page(1, [post('a'), storyRow('ana', [story('s2', 'ana', '2026-01-02T00:00:00Z')])]),
      page(2, [post('b'), storyRow('ana', [story('s1', 'ana', '2026-01-01T00:00:00Z')])]),
    ], { ranking: null, blocked: none });
    expect(out.map((item) => item.id)).toEqual(['a', 'turismo-group-ana', 'b']);
    expect(out[1].posts.map((s: { id: string }) => s.id)).toEqual(['s2', 's1']);
  });

  it('ranks posts within each page only: a later page never pulls a post up', () => {
    const out = composeHomeFeed([
      page(1, [post('a'), post('b')]),
      page(2, [post('c'), post('d')]),
    ], { ranking: { order: ['d', 'b', 'a', 'c'], storyOrder: null }, blocked: none });
    expect(out.map((item) => item.id)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('a page whose posts came pre-ranked from a server session is not reordered', () => {
    const out = composeHomeFeed([page(1, [post('a'), post('b')], { ranked: true })], {
      ranking: { order: ['b', 'a'], storyOrder: null }, blocked: none,
    });
    expect(out.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('keeps item identity where nothing changed', () => {
    const a = post('a');
    const b = post('b');
    const out = composeHomeFeed([page(1, [a, b])], { ranking: null, blocked: none });
    expect(out[0]).toBe(a);
    expect(out[1]).toBe(b);
  });

  it('never places an event carousel next to a community-help carousel', () => {
    const event = { id: 'e', type: 'event_group', events: [{ id: 'e1' }] };
    const help = { id: 'h', type: 'help_request_group', requests: [{ id: 'r1' }] };
    const out = composeHomeFeed([
      page(1, [post('a'), event, help, post('b'), help, event, post('c')]),
    ], { ranking: null, blocked: none });
    // Second help/event copies share ids and are deduped; the first pair must not stay glued.
    for (let index = 1; index < out.length; index += 1) {
      const prev = out[index - 1].type;
      const next = out[index].type;
      const glued = (prev === 'event_group' && next === 'help_request_group')
        || (prev === 'help_request_group' && next === 'event_group');
      expect(glued).toBe(false);
    }
    expect(out.some((item) => item.type === 'event_group')).toBe(true);
    expect(out.some((item) => item.type === 'help_request_group')).toBe(true);
  });
});
