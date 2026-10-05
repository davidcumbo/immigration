import { beforeEach, describe, expect, it } from 'vitest';
import { buildListAdPlan } from './listPlan';
import { deliverySession, resetDeliverySession, slotPositions } from './delivery';
import { testInventory, testUnit, testViewer } from './testFixtures';

/** The Explore grid's use of the shared list planner (the Feed's own is in feedPlan.test.ts). */

const NOW = Date.parse('2026-10-05T12:00:00Z');
const SEED = 4321;
const SALT = 0x45585052;

const shorts = (count: number, caption = 'Um passeio em Lisboa') =>
  Array.from({ length: count }, (_, i) => ({ id: `short-${i}`, caption }));

function explorePlan(items: Array<{ caption: string }>, units = [testUnit({ placements: ['EXPLORE'], frequencyCapPerDay: null })]) {
  return buildListAdPlan({
    inventory: testInventory(units, { maxAdsPerSession: 100 }),
    viewer: testViewer(),
    items,
    now: NOW,
    placement: 'EXPLORE',
    surfaceKey: 'EXPLORE',
    spacingMin: 8,
    spacingMax: 12,
    seedSalt: SALT,
    textOf: (item) => item.caption,
  });
}

beforeEach(() => {
  resetDeliverySession();
  deliverySession('viewer-1', NOW, SEED);
});

describe('buildListAdPlan for Explore', () => {
  it('places tiles at the salted positions, so Explore does not mirror the Feed', () => {
    const items = shorts(60);
    const plan = explorePlan(items);
    const placed = items.map((_, i) => i + 1).filter((count) => plan.adAt(count));
    expect(placed).toEqual(slotPositions(8, 12, SEED ^ SALT, items.length));
    expect(placed).not.toEqual(slotPositions(8, 12, SEED, items.length));
    expect(plan.adAt(placed[0])?.placement).toBe('EXPLORE');
  });

  it('only uses units served on Explore, and answers nothing without them', () => {
    const plan = explorePlan(shorts(40), [testUnit({ placements: ['FEED', 'STORIES'], frequencyCapPerDay: null })]);
    expect(shorts(40).map((_, i) => plan.adAt(i + 1)).filter(Boolean)).toHaveLength(0);
  });

  it('reads a slot context from the captions around it', () => {
    const flights = testUnit({ placements: ['EXPLORE'], frequencyCapPerDay: null, targeting: { destinations: [], viewerCountries: [], languages: [], contexts: ['FLIGHTS'] } });
    const first = slotPositions(8, 12, SEED ^ SALT, 40)[0];
    expect(explorePlan(shorts(40), [flights]).adAt(first)).toBeUndefined();

    resetDeliverySession();
    deliverySession('viewer-1', NOW, SEED);
    const items = shorts(40);
    items[first - 1] = { id: 'near', caption: 'Promoção de voos para Maputo' };
    expect(explorePlan(items, [flights]).adAt(first)?.reasons).toEqual([{ kind: 'context', context: 'FLIGHTS' }]);
  });
});
