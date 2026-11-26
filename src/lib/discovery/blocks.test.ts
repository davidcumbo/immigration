import { describe, expect, it } from 'vitest';
import { createBlockPlanner, FIRST_BLOCK_POSITION } from './blocks';
import { discoveryBudget, neutralDiscoveryBudget } from './budget';
import { EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE, type DiscoveryAvailability, type DiscoveryKind } from './types';

const plenty: DiscoveryAvailability = { people: 50, communities: 50, stories: 50, shorts: 1 };
const nothing: DiscoveryAvailability = { people: 0, communities: 0, stories: 0, shorts: 0 };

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
  it('never places a block in the first positions of the feed', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    const placed = place(planner, 40);
    expect(placed[0][0]).toBeGreaterThanOrEqual(FIRST_BLOCK_POSITION);
  });

  it('keeps the budget\'s gap between blocks and honours its ceiling', () => {
    const budget = neutralDiscoveryBudget();
    const planner = createBlockPlanner(budget, 3);
    const placed = place(planner, 60);
    expect(placed.length).toBeLessThanOrEqual(budget.maxBlocks);
    for (let index = 1; index < placed.length; index += 1) {
      expect(placed[index][0] - placed[index - 1][0]).toBeGreaterThan(budget.minGap);
    }
  });

  it('spends a bigger budget on more blocks, closer together', () => {
    const generous = place(createBlockPlanner(maxBudget(), 1), 60);
    const cautious = place(createBlockPlanner(neutralDiscoveryBudget(), 1), 60);
    expect(generous.length).toBeGreaterThan(cautious.length);
  });

  it('answers the same question with the same answer, however often it is asked', () => {
    const planner = createBlockPlanner(maxBudget(), 7);
    const first = place(planner, 30);
    const again = place(planner, 30);
    expect(again).toEqual(first);
    // And re-asking a single position does not consume a second slot.
    expect(planner.blockAt(first[0][0], { available: plenty })).toBe(first[0][1]);
    expect(planner.placed()).toBe(first.length);
  });

  it('decides a position once even when nothing was loaded yet, so a late rail lands below', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    expect(place(planner, 10, nothing)).toEqual([]);
    const later = place(planner, 30, plenty);
    expect(later.every(([position]) => position >= 10)).toBe(true);
  });

  it('does not lock a miss while rails are still loading, so people can land on page one', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    for (let position = 0; position < 10; position += 1) {
      expect(planner.blockAt(position, { available: nothing, pending: true })).toBeNull();
    }
    // Undecided — the same positions can still take a people rail once candidates arrive.
    const placed = place(planner, 10, plenty);
    expect(placed.some(([, kind]) => kind === 'people')).toBe(true);
    expect(placed[0][0]).toBeGreaterThanOrEqual(FIRST_BLOCK_POSITION);
  });

  it('prefers people rails, then rotates the leftover kinds', () => {
    const placed = place(createBlockPlanner(maxBudget(), 2), 60);
    const peopleCount = placed.filter(([, kind]) => kind === 'people').length;
    const otherCount = placed.length - peopleCount;
    expect(peopleCount).toBeGreaterThan(otherCount);
    expect(placed.filter(([, kind]) => kind === 'shorts').length).toBeLessThanOrEqual(2);
    // Once the people cap is spent, other kinds still get leftover slots.
    expect(new Set(placed.map((entry) => entry[1])).size).toBeGreaterThan(1);
  });

  it('skips a kind with nothing to show and a kind that has had its share', () => {
    const planner = createBlockPlanner(maxBudget(), 0);
    const placed = place(planner, 60, { people: 6, communities: 0, stories: 0, shorts: 0 });
    expect(placed.every(([, kind]) => kind === 'people')).toBe(true);
    expect(placed.length).toBe(planner.placedOf('people'));
    expect(placed.length).toBeLessThanOrEqual(maxBudget().caps.people);
  });

  it('leaves a position that already carries a sponsored card alone', () => {
    const budget = maxBudget();
    const planner = createBlockPlanner(budget, 0);
    const occupied = (position: number) => position % 6 === 0;
    for (let position = 0; position < 60; position += 1) {
      const kind = planner.blockAt(position, { available: plenty, occupied });
      if (kind) expect(occupied(position)).toBe(false);
    }
  });

  it('applies a budget that grew mid-scroll only below what was already decided', () => {
    const planner = createBlockPlanner(neutralDiscoveryBudget(), 0);
    const before = place(planner, 20);
    planner.setBudget(maxBudget());
    const after = place(planner, 40);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.length).toBeGreaterThan(before.length);
  });
});
