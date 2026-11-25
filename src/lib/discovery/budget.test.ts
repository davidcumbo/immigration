import { describe, expect, it } from 'vitest';
import {
  DISCOVERY_SHARE_BASE,
  DISCOVERY_SHARE_MAX,
  DISCOVERY_SHARE_MIN,
  DISCOVERY_SHARE_NEUTRAL,
  discoveryBudget,
  measureInventory,
} from './budget';
import { EMPTY_DISCOVERY_INVENTORY, EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE, type DiscoveryProfile } from './types';

const resolved = (overrides: Partial<DiscoveryProfile> = {}): DiscoveryProfile => ({
  ...UNKNOWN_DISCOVERY_PROFILE,
  accompanying: 30,
  communities: 5,
  addedToday: 0,
  joinedToday: 0,
  positives: null,
  negatives: null,
  exposures: null,
  resolved: true,
  ...overrides,
});

const budgetFor = (overrides: Parameters<typeof discoveryBudget>[0]) => discoveryBudget(overrides);

describe('discovery budget', () => {
  it('starts aggressive for a reader with an ordinary network (people push on)', () => {
    const budget = budgetFor({
      profile: resolved(),
      inventory: { followed: 4, discovery: 6, exhausted: false },
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    expect(budget.targetShare).toBe(round3(DISCOVERY_SHARE_BASE + 0.06));
    expect(budget.reasons).toEqual(['people_push']);
    expect(budget.caps.people).toBeGreaterThanOrEqual(budget.caps.stories + budget.caps.communities);
    expect(budget.minGap).toBeLessThanOrEqual(3);
  });

  it('is fixed and behaviour-free when personalization is off', () => {
    const budget = budgetFor({
      profile: resolved({ negatives: 20 }),
      inventory: { followed: 0, discovery: 40, exhausted: true },
      session: { depth: 90, dismissals: 5, engagements: 0 },
      personalized: false,
    });
    expect(budget.targetShare).toBe(DISCOVERY_SHARE_NEUTRAL);
    expect(budget.reasons).toEqual(['neutral']);
  });

  it('fills the feed for a reader who follows nobody and has nothing of their own to read', () => {
    const budget = budgetFor({
      profile: resolved({ accompanying: 0, communities: 0 }),
      inventory: { followed: 0, discovery: 20, exhausted: true },
      session: { depth: 50, dismissals: 0, engagements: 0 },
      personalized: true,
    });
    expect(budget.reasons).toContain('network_empty');
    expect(budget.reasons).toContain('inventory_empty');
    expect(budget.reasons).toContain('inventory_exhausted');
    expect(budget.reasons).toContain('long_session');
    expect(budget.targetShare).toBe(DISCOVERY_SHARE_MAX);
    expect(budget.caps.shorts).toBe(2);
  });

  it('steps back when the feed is already full of followed accounts', () => {
    const budget = budgetFor({
      profile: resolved({ accompanying: 80, communities: 4 }),
      inventory: { followed: 18, discovery: 2, exhausted: false },
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    expect(budget.reasons).toEqual(['people_push', 'network_large', 'inventory_rich']);
    // Still aggressive, but below the people_push baseline for an ordinary network.
    expect(budget.targetShare).toBeLessThan(round3(DISCOVERY_SHARE_BASE + 0.06));
  });

  it('learns from the week: clicks raise the cadence, dismissals lower it', () => {
    const engaged = budgetFor({
      profile: resolved({ exposures: 100, positives: 20 }),
      inventory: EMPTY_DISCOVERY_INVENTORY,
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    const ignored = budgetFor({
      profile: resolved({ exposures: 100, positives: 1, negatives: 9 }),
      inventory: EMPTY_DISCOVERY_INVENTORY,
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    expect(engaged.reasons).toContain('discovery_engaged');
    expect(ignored.reasons).toContain('discovery_ignored');
    expect(ignored.reasons).toContain('negative_feedback_strong');
    expect(engaged.targetShare).toBeGreaterThan(DISCOVERY_SHARE_BASE);
    expect(ignored.targetShare).toBeLessThan(engaged.targetShare);
    // A cautious cadence waits longer before showing a rail again.
    expect(ignored.cooldownMinutes).toBeGreaterThanOrEqual(engaged.cooldownMinutes);
  });

  it('reacts to a dismissal in this visit, bounded so one X does not switch discovery off', () => {
    const once = budgetFor({
      profile: resolved(),
      inventory: EMPTY_DISCOVERY_INVENTORY,
      session: { depth: 5, dismissals: 1, engagements: 0 },
      personalized: true,
    });
    const many = budgetFor({
      profile: resolved(),
      inventory: EMPTY_DISCOVERY_INVENTORY,
      session: { depth: 5, dismissals: 6, engagements: 0 },
      personalized: true,
    });
    expect(once.targetShare).toBeCloseTo(DISCOVERY_SHARE_BASE + 0.06 - 0.03, 3);
    expect(many.targetShare).toBeLessThan(once.targetShare);
    expect(many.reasons).toContain('dismissed_now');
  });

  it('never reads an unresolved profile as an empty network', () => {
    const unknown = budgetFor({
      profile: UNKNOWN_DISCOVERY_PROFILE,
      inventory: EMPTY_DISCOVERY_INVENTORY,
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    expect(unknown.targetShare).toBe(round3(DISCOVERY_SHARE_BASE + 0.06));
    expect(unknown.reasons).toEqual(['people_push']);
  });

  it('eases off only after many accompanies and joins today', () => {
    const stillHot = budgetFor({
      profile: resolved({ addedToday: 4, joinedToday: 2 }),
      inventory: EMPTY_DISCOVERY_INVENTORY,
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    expect(stillHot.reasons).not.toContain('acted_today');
    const eased = budgetFor({
      profile: resolved({ addedToday: 8, joinedToday: 4 }),
      inventory: EMPTY_DISCOVERY_INVENTORY,
      session: EMPTY_DISCOVERY_SESSION,
      personalized: true,
    });
    expect(eased.reasons).toContain('acted_today');
  });

  it('stays inside the band however the terms pile up', () => {
    for (const negatives of [0, 3, 8, 40]) {
      for (const depth of [0, 20, 45, 500]) {
        const budget = budgetFor({
          profile: resolved({ accompanying: 0, communities: 0, negatives, exposures: 100, positives: 50 }),
          inventory: { followed: 0, discovery: 30, exhausted: true },
          session: { depth, dismissals: negatives, engagements: depth > 0 ? 3 : 0 },
          personalized: true,
        });
        expect(budget.targetShare).toBeGreaterThanOrEqual(DISCOVERY_SHARE_MIN);
        expect(budget.targetShare).toBeLessThanOrEqual(DISCOVERY_SHARE_MAX);
        expect(budget.minGap).toBeGreaterThanOrEqual(2);
        expect(budget.maxBlocks).toBeLessThanOrEqual(16);
        expect(budget.caps.people).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

const round3 = (value: number) => Math.round(value * 1000) / 1000;

describe('inventory measurement', () => {
  interface Entry { id: string; type: string; followed: boolean }
  const item = (id: string, followed: boolean): Entry => ({ id, type: 'post', followed });
  const isFollowed = (entry: Entry) => entry.followed;
  const countable = (_entry: Entry) => true;

  it('counts both halves and ignores items nobody owns', () => {
    const inventory = measureInventory(
      [item('a', true), { id: 'e', type: 'event_group', followed: false }, item('b', false)],
      isFollowed,
      (entry) => entry.type === 'post',
    );
    expect(inventory).toEqual({ followed: 1, discovery: 1, exhausted: false });
  });

  it('calls the followed inventory exhausted only after a full tail without it', () => {
    const tail = Array.from({ length: 10 }, (_, index) => item(`d${index}`, false));
    expect(measureInventory([item('a', true), ...tail], isFollowed, countable).exhausted).toBe(true);
    expect(measureInventory([...tail.slice(0, 9), item('a', true)], isFollowed, countable).exhausted).toBe(false);
    // Too short to tell: a thin first page is not evidence that the network ran dry.
    expect(measureInventory(tail.slice(0, 4), isFollowed, countable).exhausted).toBe(false);
  });
});
