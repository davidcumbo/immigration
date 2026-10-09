import { describe, expect, it } from 'vitest';
import { composeDiscoveryMix } from './compose';
import { createBlockPlanner } from './blocks';
import { createPostMixer } from './postMix';
import { discoveryBudget, neutralDiscoveryBudget } from './budget';
import { EMPTY_DISCOVERY_INVENTORY, EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE, type DiscoveryBudget } from './types';

const post = (id: string, author = 'stranger') => ({ id, type: 'post', authorUserId: author });
const story = (id: string, author = 'stranger') => ({ id, type: 'turismo_group', authorId: author, posts: [{ user_id: author }] });
const kinds = (items: readonly any[]) => items.map((item) => item.type);

/** The budget a reader who follows nobody gets: the top of the band. */
const wide = () => discoveryBudget({
  profile: { ...UNKNOWN_DISCOVERY_PROFILE, accompanying: 0, communities: 0, resolved: true },
  inventory: { ...EMPTY_DISCOVERY_INVENTORY, discovery: 20, exhausted: true },
  session: { ...EMPTY_DISCOVERY_SESSION, depth: 50 },
  personalized: true,
});

function compose(items: readonly any[], overrides: Partial<Parameters<typeof composeDiscoveryMix>[1]> = {}, budget: DiscoveryBudget = wide()) {
  return composeDiscoveryMix(items, {
    budget,
    planner: createBlockPlanner(budget, 0),
    mixer: createPostMixer<any>(),
    isFollowed: (item: any) => (item.authorUserId ?? item.authorId) === 'friend',
    classifies: true,
    availablePeople: 30,
    availableCommunities: 30,
    peoplePerRail: 6,
    communitiesPerRail: 6,
    adFor: () => undefined,
    ...overrides,
  });
}

describe('composing the feed with the discovery mix', () => {
  it('draws every item it was given, with the blocks between them', () => {
    const items = Array.from({ length: 24 }, (_, index) => post(`p${index}`));
    const composed = compose(items);
    const drawn = composed.filter((item) => item.type === 'post').map((item) => item.id);
    expect(drawn).toEqual(items.map((item) => item.id));
    expect(composed.length).toBeGreaterThan(items.length);
  });

  it('never opens the feed with a block', () => {
    const composed = compose(Array.from({ length: 20 }, (_, index) => post(`p${index}`)));
    expect(composed[0].type).toBe('post');
    expect(composed[1].type).toBe('post');
  });

  it('holds back story rows from strangers and gives them a discovery slot', () => {
    const items = [post('p0'), story('s0'), post('p1'), post('p2'), story('s1'),
      ...Array.from({ length: 24 }, (_, index) => post('q' + index))];
    const composed = compose(items);
    // The rows are no longer where the loader put them…
    expect(composed.indexOf(items[1])).toBeGreaterThan(2);
    // …and both are still in the feed, each in a slot the budget allowed.
    expect(composed.filter((item) => item.type === 'turismo_group')).toHaveLength(2);
  });

  it('keeps a held-back row waiting rather than forcing it in, on a feed with no slot left', () => {
    const items = [post('p0'), story('s0'), post('p1')];
    const composed = compose(items);
    // Two posts cannot carry a discovery slot, so the row waits for the feed to grow. It is
    // never lost: the stories tray above the feed shows every story either way.
    expect(composed.filter((item) => item.type === 'turismo_group')).toHaveLength(0);
    expect(composed.filter((item) => item.type === 'post')).toHaveLength(2);
  });

  it('leaves a followed friend\'s story row exactly where the timeline had it', () => {
    const items = [post('p0'), story('s-friend', 'friend'), post('p1')];
    const composed = compose(items);
    expect(composed.slice(0, 3)).toEqual([items[0], items[1], items[2]]);
  });

  it('composes the feed as it arrived while the follow sets have not resolved', () => {
    const items = [post('p0'), story('s0'), post('p1'), post('p2')];
    const composed = compose(items, { classifies: false });
    // Same items, same order — the blocks are drawn between them, nothing is held back.
    expect(composed.filter((item) => item.type === 'post' || item.type === 'turismo_group')).toEqual(items);
    // The strip is still offered: it is the only way from Home to Shorts.
    expect(kinds(composed)).toContain('viral_shorts');
  });

  it('puts the Shorts strip in exactly one place, however long the feed is', () => {
    const composed = compose(Array.from({ length: 60 }, (_, index) => post(`p${index}`)));
    expect(composed.filter((item) => item.type === 'viral_shorts')).toHaveLength(1);
  });

  it('still offers the strip on a feed too short for a discovery slot', () => {
    const composed = compose([post('p0')]);
    expect(kinds(composed)).toEqual(['post', 'viral_shorts']);
  });

  it('numbers each rail so it shows the next people, not the same six again', () => {
    const composed = compose(Array.from({ length: 60 }, (_, index) => post(`p${index}`)));
    const rails = composed.filter((item) => item.type === 'people_suggestions');
    expect(rails.map((rail) => rail.slot)).toEqual(rails.map((_, index) => index));
  });

  it('stops offering a rail once its loaded people are spent', () => {
    const composed = compose(Array.from({ length: 60 }, (_, index) => post(`p${index}`)), {
      availablePeople: 6,
      availableCommunities: 0,
    });
    expect(composed.filter((item) => item.type === 'people_suggestions')).toHaveLength(1);
  });

  it('keeps the sponsored cards where the ads engine put them, and never glues a rail to one', () => {
    const items = Array.from({ length: 30 }, (_, index) => post(`p${index}`));
    const composed = compose(items, { adFor: (realCount: number) => (realCount % 6 === 0 ? { id: `ad${realCount}` } : undefined) });
    expect(composed.filter((item) => item.type === 'ad')).toHaveLength(5);
    composed.forEach((item, index) => {
      if (item.type === 'ad') expect(['post', 'turismo_group']).toContain(composed[index - 1].type);
    });
  });

  it('does not move anything already drawn when the next page arrives', () => {
    const budget = neutralDiscoveryBudget();
    const planner = createBlockPlanner(budget, 0);
    const mixer = createPostMixer<any>();
    const first = Array.from({ length: 10 }, (_, index) => post(`p${index}`));
    const drawn = composeDiscoveryMix(first, {
      budget,
      planner,
      mixer,
      isFollowed: () => false,
      classifies: true,
      availablePeople: 30,
      availableCommunities: 30,
      peoplePerRail: 6,
      communitiesPerRail: 6,
      adFor: () => undefined,
    });
    const withSecondPage = composeDiscoveryMix([...first, ...Array.from({ length: 10 }, (_, index) => post(`q${index}`))], {
      budget,
      planner,
      mixer,
      isFollowed: () => false,
      classifies: true,
      availablePeople: 30,
      availableCommunities: 30,
      peoplePerRail: 6,
      communitiesPerRail: 6,
      adFor: () => undefined,
    });
    // The strip appended to the short first page is the one exception: it moves into the slot
    // the planner picks once the feed is long enough. Everything else holds its place.
    const before = drawn.filter((item) => item.type !== 'viral_shorts').map((item) => item.id);
    const after = withSecondPage.filter((item) => item.type !== 'viral_shorts').map((item) => item.id);
    expect(after.slice(0, before.length)).toEqual(before);
  });
});
