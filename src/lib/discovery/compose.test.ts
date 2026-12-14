import { describe, expect, it } from 'vitest';
import { composeDiscoveryMix, createShortsPin, createStoryRouter, prepareDiscoveryStream } from './compose';
import { createBlockPlanner } from './blocks';
import { createPostMixer } from './postMix';
import { discoveryBudget, neutralDiscoveryBudget } from './budget';
import { EMPTY_DISCOVERY_INVENTORY, EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE, type DiscoveryBudget } from './types';

const post = (id: string, author = 'stranger') => ({ id, type: 'post', authorUserId: author });
const story = (id: string, author = 'stranger') => ({ id, type: 'turismo_group', authorId: author, posts: [{ user_id: author }] });
const kinds = (items: readonly any[]) => items.map((item) => item.type);
const ids = (items: readonly any[]) => items.map((item) => item.id).join(',');

/** The budget a reader who follows nobody gets: the top of the band. */
const wide = () => discoveryBudget({
  profile: { ...UNKNOWN_DISCOVERY_PROFILE, accompanying: 0, communities: 0, resolved: true },
  inventory: { ...EMPTY_DISCOVERY_INVENTORY, discovery: 20, exhausted: true },
  session: { ...EMPTY_DISCOVERY_SESSION, depth: 50 },
  personalized: true,
});

/** One feed's worth of state: the planners live as long as the feed does. */
function feed(budget: DiscoveryBudget = wide(), seed = 3) {
  // Seed 3 on the wide band opens after a few posts, so order-sensitive story tests stay stable.
  // Seed 0 is covered separately for "first item" openings.
  const planner = createBlockPlanner(budget, seed);
  const mixer = createPostMixer<any>();
  const router = createStoryRouter();
  const prepareWith = (items: readonly any[], classifies = true) => prepareDiscoveryStream(items, {
    budget,
    mixer,
    router,
    isFollowed: (item: any) => ['friend', 'me'].includes(item.authorUserId ?? item.authorId),
    isOwn: (item: any) => (item.authorUserId ?? item.authorId) === 'me',
    classifies,
  });
  const composeWith = (prepared: any, options: Record<string, any> = {}) => composeDiscoveryMix(prepared, {
    budget,
    planner,
    availablePeople: 30,
    availableCommunities: 30,
    availableTopics: 12,
    peoplePerRail: 10,
    communitiesPerRail: 6,
    topicsPerSlot: 1,
    adFor: () => undefined,
    ...options,
  });
  return {
    prepareWith,
    composeWith,
    run: (items: readonly any[], classifies = true, options?: Record<string, any>) =>
      composeWith(prepareWith(items, classifies), options),
  };
}

describe('composing the feed with the discovery mix', () => {
  it('draws every item it was given, with the blocks between them', () => {
    const items = Array.from({ length: 24 }, (_, index) => post(`p${index}`));
    const composed = feed().run(items);
    expect(composed.filter((item) => item.type === 'post').map((item) => item.id)).toEqual(items.map((item) => item.id));
    expect(composed.length).toBeGreaterThan(items.length);
  });

  it('keeps posts between discovery blocks under the aggressive people cadence', () => {
    const composed = feed().run(Array.from({ length: 80 }, (_, index) => post(`p${index}`)));
    const blocks = composed
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.type !== 'post')
      .map(({ index }) => index);
    for (let index = 1; index < blocks.length; index += 1) {
      expect(blocks[index] - blocks[index - 1]).toBeGreaterThanOrEqual(3);
    }
  });

  it('varies spacing when switching discovery kinds — follow is allowed, not mandatory', () => {
    const items = [
      ...Array.from({ length: 10 }, (_, index) => post(`p${index}`)),
      story('s0'), story('s1'), story('s2'),
      ...Array.from({ length: 70 }, (_, index) => post(`q${index}`)),
    ];
    const composed = feed().run(items);
    const discovery = composed
      .map((item, index) => ({ type: item.type, index }))
      .filter(({ type }) => type !== 'post' && type !== 'ad');
    expect(discovery.length).toBeGreaterThan(1);
    for (let index = 1; index < discovery.length; index += 1) {
      // Posts always sit between discovery blocks at least by the mix's normal gap.
      expect(discovery[index].index - discovery[index - 1].index).toBeGreaterThanOrEqual(3);
    }
  });

  it('holds back story rows from strangers and gives them a discovery slot', () => {
    const items = [post('p0'), story('s0'), post('p1'), post('p2'), story('s1'),
      ...Array.from({ length: 80 }, (_, index) => post(`q${index}`))];
    const composed = feed().run(items);
    const stories = composed.filter((item) => item.type === 'turismo_group');
    expect(stories.length).toBeGreaterThanOrEqual(1);
    expect(stories.length).toBeLessThanOrEqual(2);
    expect(composed.indexOf(stories[0])).toBeGreaterThan(2);
  });

  it('leaves a followed friend\'s story row exactly where the timeline had it', () => {
    const items = [post('p0'), story('s-friend', 'friend'), post('p1')];
    const composed = feed().run(items);
    expect(composed.slice(0, 3)).toEqual([items[0], items[1], items[2]]);
  });

  it('never pulls a story row out of the stream once it has been drawn', () => {
    const one = feed();
    const items = [post('p0'), story('s0'), post('p1'), post('p2')];
    // First paint: the follow sets have not arrived, so the row is in the stream.
    const first = one.run(items, false);
    expect(first.some((item) => item.type === 'turismo_group')).toBe(true);
    // They arrive: the row stays where the reader already saw it.
    const second = one.run([...items, ...Array.from({ length: 20 }, (_, index) => post(`q${index}`))], true);
    expect(second.indexOf(items[1])).toBe(1);
  });

  it('does not hoist the reader\'s own old posts above everything newer', () => {
    const items = [post('s1'), post('s2'), post('mine', 'me'), post('f1', 'friend'), post('s3')];
    const composed = feed().run(items);
    // The friend's post is promoted; the reader's own stays where the feed put it.
    expect(ids(composed.filter((item) => item.type === 'post'))).toBe('f1,s1,s2,mine,s3');
  });

  it('composes the feed as it arrived while the follow sets have not resolved', () => {
    const items = [post('p0'), story('s0'), post('p1'), post('p2')];
    const composed = feed().run(items, false);
    expect(composed.filter((item) => item.type === 'post' || item.type === 'turismo_group')).toEqual(items);
    expect(kinds(composed)).toContain('viral_shorts');
  });

  it('puts the Shorts strip in exactly one place, however long the feed is', () => {
    const composed = feed().run(Array.from({ length: 60 }, (_, index) => post(`p${index}`)));
    expect(composed.filter((item) => item.type === 'viral_shorts')).toHaveLength(1);
  });

  it('still offers the strip on a feed too short for a discovery slot', () => {
    const composed = feed(wide(), 3).run([post('p0')]);
    expect(kinds(composed)).toContain('viral_shorts');
    expect(kinds(composed).filter((type) => type === 'viral_shorts')).toHaveLength(1);
  });

  it('can open with a people rail right after the first post for some sessions', () => {
    const composed = feed(wide(), 0).run(Array.from({ length: 12 }, (_, index) => post(`p${index}`)));
    expect(createBlockPlanner(wide(), 0).firstOffset()).toBe(0);
    expect(kinds(composed).slice(0, 3)).toEqual(['post', 'people_suggestions', 'post']);
  });

  it('numbers each rail so it shows the next people, not the same six again', () => {
    const composed = feed().run(Array.from({ length: 60 }, (_, index) => post(`p${index}`)));
    const rails = composed.filter((item) => item.type === 'people_suggestions');
    expect(rails.map((rail) => rail.slot)).toEqual(rails.map((_, index) => index));
  });

  it('places group topic cards between stream posts, never as a stacked block of their own', () => {
    // Force a topics-only inventory so the planner must pick them once people/communities are empty.
    const composed = feed(wide(), 3).run(
      Array.from({ length: 40 }, (_, index) => post(`p${index}`)),
      true,
      { availablePeople: 0, availableCommunities: 0, availableTopics: 8, topicsPerSlot: 1 },
    );
    const types = kinds(composed);
    const topicIndexes = types
      .map((type, index) => (type === 'group_topic' ? index : -1))
      .filter((index) => index >= 0);
    expect(topicIndexes.length).toBeGreaterThan(0);
    for (const index of topicIndexes) {
      // Every topic slot is inserted AFTER a stream item (a post), by composeDiscoveryMix.
      expect(types[index - 1]).toBe('post');
      // And never two topic cards glued together — the planner's minGap sits between blocks.
      expect(types[index + 1]).not.toBe('group_topic');
    }
  });

  it('places Exploradores and Locais as separate slots, never glued', () => {
    const composed = feed(wide(), 3).run(
      Array.from({ length: 50 }, (_, index) => post(`p${index}`)),
      true,
      {
        availablePeople: 0,
        availableCommunities: 0,
        availableTopics: 0,
        availablePlaces: 4,
        availableExplorers: 1,
        placesPerSlot: 1,
        explorersPerSlot: 1,
      },
    );
    const types = kinds(composed);
    expect(types).toContain('places_to_visit');
    expect(types).toContain('viral_explorers');
    for (let index = 0; index < types.length - 1; index += 1) {
      const a = types[index];
      const b = types[index + 1];
      const glued = (a === 'places_to_visit' && b === 'viral_explorers')
        || (a === 'viral_explorers' && b === 'places_to_visit');
      expect(glued).toBe(false);
    }
  });

  it('pulls event carousels out of the chronological stream into discovery slots', () => {
    const eventGroup = {
      id: 'event-group-e0',
      type: 'event_group',
      events: [{ id: 'e0', title: 'Workshop' }],
      timestamp: new Date().toISOString(),
    };
    const items = [eventGroup, ...Array.from({ length: 24 }, (_, index) => post(`p${index}`))];
    const prepared = feed(wide(), 3).prepareWith(items);
    expect(prepared.stream.some((item: any) => item.type === 'event_group')).toBe(false);
    expect(prepared.heldEvents).toHaveLength(1);
    expect(prepared.stream[0]?.type).toBe('post');

    const composed = feed(wide(), 3).run(items, true, {
      availablePeople: 0,
      availableCommunities: 0,
      availableTopics: 0,
      availablePlaces: 0,
      availableExplorers: 0,
    });
    const types = kinds(composed);
    expect(types).toContain('event_group');
    // Never glued under the mode bar above every post — at least one post comes first.
    expect(types.indexOf('event_group')).toBeGreaterThan(types.indexOf('post'));
  });

  it('stops offering a rail once its loaded people are spent', () => {
    const composed = feed().run(
      Array.from({ length: 60 }, (_, index) => post(`p${index}`)),
      true,
      { availablePeople: 6, availableCommunities: 0 },
    );
    expect(composed.filter((item) => item.type === 'people_suggestions')).toHaveLength(1);
  });

  it('keeps the sponsored cards where the ads engine put them, and never glues a rail to one', () => {
    const items = Array.from({ length: 30 }, (_, index) => post(`p${index}`));
    const composed = feed().run(items, true, {
      adFor: (realCount: number) => (realCount % 6 === 0 ? { id: `ad${realCount}` } : undefined),
    });
    expect(composed.filter((item) => item.type === 'ad')).toHaveLength(5);
    composed.forEach((item, index) => {
      if (item.type === 'ad') expect(['post', 'turismo_group']).toContain(composed[index - 1].type);
    });
  });

  it('hands the ads engine the same list the render walks', () => {
    // The stream the ads plan is built over has the held-back story rows removed: planning over
    // the raw feed would put each card against a different post than the one it lands after.
    const prepared = feed().prepareWith([post('p0'), story('s0'), post('p1'), post('p2'), post('p3')]);
    expect(prepared.stream.every((item: any) => item.type === 'post')).toBe(true);
    expect(prepared.held).toHaveLength(1);
    expect(prepared.heldEvents).toHaveLength(0);
  });

  it('does not move anything already drawn when the next page arrives', () => {
    const pin = createShortsPin();
    const one = feed(neutralDiscoveryBudget());
    const first = Array.from({ length: 10 }, (_, index) => post(`p${index}`));
    const drawn = one.run(first, true, { shortsPin: pin });
    const withSecondPage = one.run(
      [...first, ...Array.from({ length: 10 }, (_, index) => post(`q${index}`))],
      true,
      { shortsPin: pin },
    );
    const before = drawn.map((item) => item.id);
    const after = withSecondPage.map((item) => item.id);
    expect(after.slice(0, before.length)).toEqual(before);
  });

  it('keeps the Shorts strip at the same index once it has appeared', () => {
    const pin = createShortsPin();
    const one = feed(neutralDiscoveryBudget());
    const first = Array.from({ length: 4 }, (_, index) => post(`p${index}`));
    const drawn = one.run(first, true, { shortsPin: pin });
    const shortsAt = drawn.findIndex((item) => item.type === 'viral_shorts');
    expect(shortsAt).toBeGreaterThanOrEqual(0);
    const withSecondPage = one.run(
      [...first, ...Array.from({ length: 20 }, (_, index) => post(`q${index}`))],
      true,
      { shortsPin: pin },
    );
    expect(withSecondPage.findIndex((item) => item.type === 'viral_shorts')).toBe(shortsAt);
    expect(withSecondPage.filter((item) => item.type === 'viral_shorts')).toHaveLength(1);
  });

  it('does not stack a second identical Shorts strip when pin and planner both fire', () => {
    // First compose: planner places shorts and locks the pin. Later recomposes re-insert
    // via the pin AND still see the remembered planner decision — without a strips guard
    // that stacked two ViralShortsRow copies of the same posters (2026-12-14).
    const pin = createShortsPin();
    const one = feed(wide(), 3);
    const first = Array.from({ length: 40 }, (_, index) => post(`p${index}`));
    const drawn = one.run(first, true, { shortsPin: pin });
    expect(drawn.filter((item) => item.type === 'viral_shorts')).toHaveLength(1);
    expect(pin.get()).not.toBeNull();
    const again = one.run(
      [...first, ...Array.from({ length: 20 }, (_, index) => post(`q${index}`))],
      true,
      { shortsPin: pin },
    );
    const indexes = again
      .map((item, index) => (item.type === 'viral_shorts' ? index : -1))
      .filter((index) => index >= 0);
    expect(indexes).toHaveLength(1);
  });
});

