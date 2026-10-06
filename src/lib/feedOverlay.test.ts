import { describe, expect, it } from 'vitest';
import {
  EMPTY_FEED_OVERLAY_ANSWER,
  mergeFeedOverlay,
  parseFeedOverlay,
  rankingForGeneration,
  uncoveredFeedIds,
  type FeedOverlayAnswer,
} from './feedOverlay';
import { mergeFeedInteractions } from './feedInteractionMutations';

const answer = (over: Partial<FeedOverlayAnswer> = {}): FeedOverlayAnswer => ({ ...EMPTY_FEED_OVERLAY_ANSWER, ...over });

describe('parseFeedOverlay', () => {
  it('reads every field, story ranking included', () => {
    expect(parseFeedOverlay({
      stamped: ['p1'], reposted: ['p2'], saved: ['p3'], blocked: ['u1'], order: ['p2', 'p1'], story_order: ['s1'],
    })).toEqual({ stamped: ['p1'], reposted: ['p2'], saved: ['p3'], blocked: ['u1'], order: ['p2', 'p1'], storyOrder: ['s1'] });
  });

  it('a ranking that was not asked for is null, not an empty ranking', () => {
    expect(parseFeedOverlay({ stamped: [], reposted: [], saved: [], blocked: [], order: null, story_order: null }))
      .toMatchObject({ order: null, storyOrder: null });
  });

  it('drops anything that is not a non-empty string', () => {
    expect(parseFeedOverlay({ stamped: ['p1', 7, null, ''], reposted: 'p2', saved: [], blocked: [] }).stamped).toEqual(['p1']);
  });

  it('refuses a payload that is not the expected object — it must not silently clear the viewer\'s likes', () => {
    expect(() => parseFeedOverlay(null)).toThrow();
    expect(() => parseFeedOverlay([])).toThrow();
  });
});

describe('mergeFeedOverlay', () => {
  it('a first answer becomes the overlay', () => {
    const overlay = mergeFeedOverlay(undefined, answer({ stamped: ['p1'], blocked: ['u9'] }), {
      postIds: ['p1', 'p2'], authorIds: ['u1', 'u9'], generation: 100, authoritative: true,
    });
    expect([...overlay.stamped]).toEqual(['p1']);
    expect([...overlay.blocked]).toEqual(['u9']);
    expect([...overlay.coveredPostIds]).toEqual(['p1', 'p2']);
    expect([...overlay.coveredAuthorIds]).toEqual(['u1', 'u9']);
  });

  it('a later page adds to what is known and keeps the rest', () => {
    const first = mergeFeedOverlay(undefined, answer({ stamped: ['p1'] }), {
      postIds: ['p1'], authorIds: [], generation: 100, authoritative: true,
    });
    const next = mergeFeedOverlay(first, answer({ stamped: ['p5'] }), {
      postIds: ['p5'], authorIds: [], generation: 100, authoritative: false,
    });
    expect([...next.stamped].sort()).toEqual(['p1', 'p5']);
  });

  it('an authoritative answer about an id overrides what was known (a like undone elsewhere goes out)', () => {
    const first = mergeFeedOverlay(undefined, answer({ stamped: ['p1', 'p2'] }), {
      postIds: ['p1', 'p2'], authorIds: [], generation: 100, authoritative: true,
    });
    const refreshed = mergeFeedOverlay(first, answer({ stamped: ['p2'] }), {
      postIds: ['p1', 'p2'], authorIds: [], generation: 200, authoritative: true,
    });
    expect([...refreshed.stamped]).toEqual(['p2']);
  });

  it('keeps each generation\'s ranking, the last three only', () => {
    let overlay = undefined as ReturnType<typeof mergeFeedOverlay> | undefined;
    for (const generation of [100, 200, 300, 400]) {
      overlay = mergeFeedOverlay(overlay, answer({ order: ['p' + generation], storyOrder: null }), {
        postIds: [], authorIds: [], generation, authoritative: true,
      });
    }
    expect(Object.keys(overlay!.rankings).sort()).toEqual(['200', '300', '400']);
    expect(rankingForGeneration(overlay, 300)).toEqual({ order: ['p300'], storyOrder: null });
    expect(rankingForGeneration(overlay, 100)).toBeNull();
  });

  it('an answer with no ranking leaves the rankings alone', () => {
    const ranked = mergeFeedOverlay(undefined, answer({ order: ['p1'] }), {
      postIds: [], authorIds: [], generation: 100, authoritative: true,
    });
    const later = mergeFeedOverlay(ranked, answer({ stamped: ['p9'] }), {
      postIds: ['p9'], authorIds: [], generation: 100, authoritative: false,
    });
    expect(rankingForGeneration(later, 100)).toEqual({ order: ['p1'], storyOrder: null });
  });

  it('keeps the shape the optimistic like/save mutations write through', () => {
    const overlay = mergeFeedOverlay(undefined, answer({ stamped: ['p1'], saved: ['p2'] }), {
      postIds: ['p1', 'p2'], authorIds: [], generation: 1, authoritative: true,
    });
    const merged = mergeFeedInteractions([
      { id: 'p1', type: 'post', isStamped: false, isReposted: false, isSaved: false },
      { id: 'p2', type: 'post', isStamped: false, isReposted: false, isSaved: false },
    ], overlay);
    expect(merged.map((item: any) => [item.isStamped, item.isSaved])).toEqual([[true, false], [false, true]]);
  });
});

describe('uncoveredFeedIds', () => {
  it('asks only about what no earlier answer covered', () => {
    const overlay = mergeFeedOverlay(undefined, answer(), { postIds: ['p1'], authorIds: ['u1'], generation: 1, authoritative: true });
    expect(uncoveredFeedIds(overlay, ['p1', 'p2'], ['u1', 'u2'])).toEqual({ postIds: ['p2'], authorIds: ['u2'] });
    expect(uncoveredFeedIds(undefined, ['p1'], ['u1'])).toEqual({ postIds: ['p1'], authorIds: ['u1'] });
  });
});
