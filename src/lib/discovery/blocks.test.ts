import { describe, expect, it } from 'vitest';
import {
  createBlockPlanner,
  firstOffsetFor,
  FIRST_OFFSET_EARLY,
  FIRST_OFFSET_LATE,
  mayFollowAtNormalGap,
  SUGGESTION_KIND_GAP,
} from './blocks';
import { discoveryBudget, neutralDiscoveryBudget } from './budget';
import { EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE, type DiscoveryAvailability, type DiscoveryKind } from './types';

const plenty: DiscoveryAvailability = {
  people: 50, communities: 50, stories: 50, shorts: 1, topics: 50, places: 50, explorers: 50, events: 50,
};
const nothing: DiscoveryAvailability = {
  people: 0, communities: 0, stories: 0, shorts: 0, topics: 0, places: 0, explorers: 0, events: 0,
};

/**
 * The top of the band, built through the real function so the gap and the caps under test are
 * the shipped ones: a reader with no followed content left, deep into a long session.
 */
const maxBudget = () => discoveryBudget({
  profile: { ...UNKNOWN_DISCOVERY_PROFILE, resolved: true },
  inventory: { followed: 0, discovery: 20, exhausted: true },
  session: { ...EMPTY_DISCOVERY_SESSION, depth: 50 },
  personalized: true,
});

const place = (planner: ReturnType<typeof createBlockPlanner>, positions: number, available = plenty) => {
  const out: Array<[number, DiscoveryKind]> = [];
  for (let position = 0; position < positions; position += 1) {
    const kind = planner.blockAt(position, { available });
    if (kind) out.push([position, kind]);
  }
  return out;
};

describe('discovery block planner', () => {
  it('picks a session-stable first offset that can be early or deep', () => {
    const early = firstOffsetFor(0, maxBudget());
    const late = firstOffsetFor(0, neutralDiscoveryBudget());
    expect(FIRST_OFFSET_EARLY).toContain(early);
    expect(FIRST_OFFSET_LATE).toContain(late);
    expect(createBlockPlanner(maxBudget(), 0).firstOffset()).toBe(early);
  });

  it('opens early for the people_push baseline (share 0.38), not mid-scroll', () => {
    // people_push alone is BASE+0.06. That used to miss the EARLY band (>= 0.4) and land
    // in MID (first rail after post 15–28) — suggestions looked missing on Home.
    const peoplePush = discoveryBudget({
      profile: { ...UNKNOWN_DISCOVERY_PROFILE, resolved: true },
      inventory: { followed: 0, discovery: 0, exhausted: false },
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    expect(peoplePush.reasons).toContain('people_push');
    expect(peoplePush.targetShare).toBeLessThan(0.4);
    expect(FIRST_OFFSET_EARLY).toContain(firstOffsetFor(0, peoplePush));
    expect(FIRST_OFFSET_EARLY).toContain(firstOffsetFor(7, peoplePush));
  });

  it('never places a block before that session\'s first offset', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    const placed = place(planner, 80);
    expect(placed[0][0]).toBeGreaterThanOrEqual(planner.firstOffset());
  });

  it('can open on the first item for some heavy-discovery sessions', () => {
    const openings = Array.from({ length: 12 }, (_, seed) => createBlockPlanner(maxBudget(), seed).firstOffset());
    expect(openings.some((offset) => offset === 0)).toBe(true);
  });

  it('can wait until deep scroll for quieter sessions', () => {
    const openings = Array.from({ length: 12 }, (_, seed) => (
      createBlockPlanner(neutralDiscoveryBudget(), seed).firstOffset()
    ));
    expect(openings.some((offset) => offset >= 20)).toBe(true);
  });

  it('keeps at least the budget\'s gap between blocks and honours its ceiling', () => {
    const budget = neutralDiscoveryBudget();
    const planner = createBlockPlanner(budget, 3);
    const placed = place(planner, 120);
    expect(placed.length).toBeLessThanOrEqual(budget.maxBlocks);
    for (let index = 1; index < placed.length; index += 1) {
      expect(placed[index][0] - placed[index - 1][0]).toBeGreaterThan(budget.minGap);
    }
  });

  it('spends a bigger budget on more blocks or an earlier first rail', () => {
    const generousPlanner = createBlockPlanner(maxBudget(), 1);
    const cautiousPlanner = createBlockPlanner(neutralDiscoveryBudget(), 1);
    const generous = place(generousPlanner, 120);
    const cautious = place(cautiousPlanner, 120);
    expect(
      generous.length > cautious.length
        || generousPlanner.firstOffset() < cautiousPlanner.firstOffset(),
    ).toBe(true);
  });

  it('answers the same question with the same answer, however often it is asked', () => {
    const planner = createBlockPlanner(maxBudget(), 7);
    const first = place(planner, 60);
    const again = place(planner, 60);
    expect(again).toEqual(first);
    expect(planner.blockAt(first[0][0], { available: plenty })).toBe(first[0][1]);
    expect(planner.placed()).toBe(first.length);
  });

  it('decides a position once even when nothing was loaded yet, so a late rail lands below', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    const opening = planner.firstOffset();
    expect(place(planner, opening + 8, nothing)).toEqual([]);
    const later = place(planner, opening + 40, plenty);
    expect(later.every(([position]) => position >= opening + 8)).toBe(true);
  });

  it('does not lock a miss while rails are still loading, so people can land early', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    const opening = planner.firstOffset();
    for (let position = 0; position < opening + 10; position += 1) {
      expect(planner.blockAt(position, { available: nothing, pending: true })).toBeNull();
    }
    const placed = place(planner, opening + 10, plenty);
    expect(placed.some(([, kind]) => kind === 'people')).toBe(true);
    expect(placed[0][0]).toBeGreaterThanOrEqual(opening);
  });

  it('sometimes lets different kinds follow, sometimes asks for a wider pause', () => {
    const budget = maxBudget();
    const follows = Array.from({ length: 20 }, (_, total) => mayFollowAtNormalGap(3, total, budget));
    expect(follows.some(Boolean)).toBe(true);
    expect(follows.some((ok) => !ok)).toBe(true);

    let closeSwitch = 0;
    let wideSwitch = 0;
    for (let seed = 0; seed < 9; seed += 1) {
      const placed = place(createBlockPlanner(budget, seed), 120);
      for (let index = 1; index < placed.length; index += 1) {
        const [prevPos, prev] = placed[index - 1];
        const [nextPos, next] = placed[index];
        if (prev === next) continue;
        const distance = nextPos - prevPos;
        if (distance <= Math.max(budget.minGap * 2, SUGGESTION_KIND_GAP)) closeSwitch += 1;
        else wideSwitch += 1;
      }
    }
    expect(closeSwitch).toBeGreaterThan(0);
    expect(wideSwitch).toBeGreaterThan(0);
  });

  it('keeps people rails in the mix while still rotating leftover kinds', () => {
    const placed = place(createBlockPlanner(maxBudget(), 2), 120);
    expect(placed.some(([, kind]) => kind === 'people')).toBe(true);
    expect(placed.filter(([, kind]) => kind === 'shorts').length).toBeLessThanOrEqual(1);
    expect(new Set(placed.map((entry) => entry[1])).size).toBeGreaterThan(1);
  });

  it('skips a kind with nothing to show and a kind that has had its share', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    const placed = place(planner, 120, {
      people: 6, communities: 0, stories: 0, shorts: 0, topics: 0, places: 0, explorers: 0, events: 0,
    });
    expect(placed.every(([, kind]) => kind === 'people')).toBe(true);
    expect(placed.length).toBe(planner.placedOf('people'));
    expect(placed.length).toBeLessThanOrEqual(maxBudget().caps.people);
  });

  it('leaves a position that already carries a sponsored card alone', () => {
    const budget = maxBudget();
    const planner = createBlockPlanner(budget, 0);
    const occupied = (position: number) => position % 6 === 0;
    for (let position = 0; position < 80; position += 1) {
      const kind = planner.blockAt(position, { available: plenty, occupied });
      if (kind) expect(occupied(position)).toBe(false);
    }
  });

  it('applies a budget that grew mid-scroll only below what was already decided', () => {
    const planner = createBlockPlanner(neutralDiscoveryBudget(), 0);
    const before = place(planner, 30);
    planner.setBudget(maxBudget());
    const after = place(planner, 80);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.length).toBeGreaterThanOrEqual(before.length);
  });
});
