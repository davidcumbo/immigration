import { beforeEach, describe, expect, it } from 'vitest';
import { buildFeedAdPlan, type FeedAdPlan } from './feedPlan';
import { deliverySession, resetDeliverySession, slotPositions } from './delivery';
import { testInventory, testUnit, testViewer } from './testFixtures';

const adForFeedSlot = (plan: FeedAdPlan, count: number) => plan.adAt(count);

/**
 * Where Feed ads go and which one each slot gets: spacing from the delivery settings, never on top,
 * the context of a slot taken from the posts around it, nothing without an inventory or a reader.
 */

const NOW = Date.parse('2026-10-04T10:00:00Z');
const SEED = 1234;

function posts(count: number, text = 'Uma publicação qualquer'): Array<{ type: string; id: string; content: string }> {
  return Array.from({ length: count }, (_, i) => ({ type: 'post', id: `post-${i}`, content: text }));
}

beforeEach(() => {
  resetDeliverySession();
  deliverySession('viewer-1', NOW, SEED);
});

describe('buildFeedAdPlan', () => {
  it('places ads exactly at the planned positions and nowhere else', () => {
    const inventory = testInventory([testUnit(), testUnit()], { feedSpacingMin: 8, feedSpacingMax: 12, maxAdsPerSession: 100 });
    const items = posts(60);
    const plan = buildFeedAdPlan(inventory, testViewer(), items, NOW);
    const expected = slotPositions(8, 12, SEED, items.length);
    const placed = items.map((_, i) => i + 1).filter((count) => adForFeedSlot(plan, count));
    expect(placed).toEqual(expected);
    expect(placed[0]).toBeGreaterThanOrEqual(8);
  });

  it('answers the same ad for the same slot every time it is asked', () => {
    const inventory = testInventory([testUnit(), testUnit(), testUnit()]);
    const items = posts(30);
    const plan = buildFeedAdPlan(inventory, testViewer(), items, NOW);
    const slot = slotPositions(8, 12, SEED, items.length)[0];
    const id = adForFeedSlot(plan, slot)?.unit.id;
    expect(id).toBeDefined();
    expect(adForFeedSlot(plan, slot)?.unit.id).toBe(id);
    // A new plan for more loaded items keeps the decided slot on the same ad.
    const longer = buildFeedAdPlan(inventory, testViewer(), posts(45), NOW + 1000);
    expect(adForFeedSlot(longer, slot)?.unit.id).toBe(id);
  });

  it('takes a slot context from the posts around it', () => {
    const flights = testUnit({ targeting: { destinations: [], viewerCountries: [], languages: [], contexts: ['FLIGHTS'] } });
    const inventory = testInventory([flights]);
    const slot = slotPositions(8, 12, SEED, 40)[0];

    const unrelated = buildFeedAdPlan(inventory, testViewer(), posts(40), NOW);
    expect(adForFeedSlot(unrelated, slot)).toBeUndefined();

    resetDeliverySession();
    deliverySession('viewer-1', NOW, SEED);
    const items = posts(40);
    items[slot - 1] = { type: 'post', id: 'near', content: 'Encontrei voos baratos para Luanda!' };
    const related = buildFeedAdPlan(inventory, testViewer(), items, NOW);
    const choice = adForFeedSlot(related, slot);
    expect(choice?.unit.id).toBe(flights.id);
    expect(choice?.reasons).toEqual([{ kind: 'context', context: 'FLIGHTS' }]);
    expect(choice?.placement).toBe('FEED');
  });

  it('shows nothing without an inventory, a reader, items, or units', () => {
    const inventory = testInventory([testUnit()]);
    const slot = slotPositions(8, 12, SEED, 30)[0];
    expect(adForFeedSlot(buildFeedAdPlan(null, testViewer(), posts(30), NOW), slot)).toBeUndefined();
    expect(adForFeedSlot(buildFeedAdPlan(inventory, null, posts(30), NOW), slot)).toBeUndefined();
    expect(adForFeedSlot(buildFeedAdPlan(inventory, testViewer(), [], NOW), slot)).toBeUndefined();
    expect(adForFeedSlot(buildFeedAdPlan(testInventory([]), testViewer(), posts(30), NOW), slot)).toBeUndefined();
  });

  it('only ever uses units served on the Feed', () => {
    const storiesOnly = testUnit({ placements: ['STORIES'] });
    const plan = buildFeedAdPlan(testInventory([storiesOnly]), testViewer(), posts(40), NOW);
    expect(posts(40).map((_, i) => adForFeedSlot(plan, i + 1)).filter(Boolean)).toHaveLength(0);
  });
});
