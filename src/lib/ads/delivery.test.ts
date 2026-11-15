import { beforeEach, describe, expect, it } from 'vitest';
import {
  chooseAdForSlot,
  createRng,
  deliverySession,
  markSlotViewed,
  releaseUnseenSlots,
  resetDeliverySession,
  slotPositions,
  type SlotRequest,
} from './delivery';
import { testInventory, testUnit, testViewer } from './testFixtures';
import type { AdInventory } from './types';

const NOW = Date.parse('2026-10-04T10:00:00Z');

function request(inventory: AdInventory, slotIndex: number, overrides: Partial<SlotRequest> = {}): SlotRequest {
  return {
    inventory,
    viewer: testViewer(),
    placement: 'FEED',
    surfaceKey: 'FEED',
    slotIndex,
    surface: { contexts: [] },
    hidden: { units: [], advertisers: [] },
    counts: { day: '2026-10-04', total: 0, bySet: {} },
    now: NOW,
    ...overrides,
  };
}

beforeEach(() => resetDeliverySession());

describe('slotPositions', () => {
  it('spaces slots between min and max items, never first, and is reproducible', () => {
    const positions = slotPositions(8, 12, 42, 200);
    expect(positions[0]).toBeGreaterThanOrEqual(8);
    expect(positions[0]).toBeLessThanOrEqual(12);
    for (let i = 1; i < positions.length; i++) {
      const gap = positions[i] - positions[i - 1];
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(gap).toBeLessThanOrEqual(12);
    }
    expect(slotPositions(8, 12, 42, 200)).toEqual(positions);
    // A longer feed extends the same sequence rather than reshuffling it.
    expect(slotPositions(8, 12, 42, 400).slice(0, positions.length)).toEqual(positions);
  });

  it('never puts an ad on top of the list, whatever the settings say', () => {
    expect(slotPositions(0, 1, 7, 50)[0]).toBeGreaterThanOrEqual(2);
  });
});

describe('createRng', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = createRng(5);
    const b = createRng(5);
    for (let i = 0; i < 100; i++) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('chooseAdForSlot', () => {
  it('keeps a decided slot on the same ad across recomputations', () => {
    const inventory = testInventory([testUnit(), testUnit(), testUnit()]);
    const session = deliverySession('viewer-1', NOW, 99);
    const first = chooseAdForSlot(session, request(inventory, 0));
    for (let i = 0; i < 5; i++) expect(chooseAdForSlot(session, request(inventory, 0))?.unit.id).toBe(first?.unit.id);
  });

  it('weights the rotation by bid', () => {
    const cheap = testUnit({ bidCents: 100 });
    const rich = testUnit({ bidCents: 900 });
    const inventory = testInventory([cheap, rich], { maxAdsPerSession: 10_000, maxAdsPerDay: 10_000 });
    const wins: Record<string, number> = { [cheap.id]: 0, [rich.id]: 0 };
    for (let seed = 0; seed < 400; seed++) {
      resetDeliverySession();
      const session = deliverySession('viewer-1', NOW, seed);
      const choice = chooseAdForSlot(session, request(inventory, 0));
      if (choice) wins[choice.unit.id] += 1;
    }
    expect(wins[rich.id]).toBeGreaterThan(wins[cheap.id] * 4);
  });

  it('never shows the same ad, or the same advertiser, twice in a row when there is a choice', () => {
    // No frequency cap here, so every one of the ten slots is filled and the order is what is tested.
    const a = testUnit({ frequencyCapPerDay: null });
    const b = testUnit({ frequencyCapPerDay: null });
    const inventory = testInventory([a, b], { maxAdsPerSession: 100 });
    const session = deliverySession('viewer-1', NOW, 1);
    let previous = chooseAdForSlot(session, request(inventory, 0))?.unit.id;
    expect(previous).toBeDefined();
    for (let slot = 1; slot < 10; slot++) {
      const current = chooseAdForSlot(session, request(inventory, slot))?.unit.id;
      expect(current).toBeDefined();
      expect(current).not.toBe(previous);
      previous = current;
    }
  });

  it('with a single advertiser left, still fills the slot rather than leaving it empty', () => {
    const only = testUnit({ frequencyCapPerDay: null });
    const inventory = testInventory([only], { maxAdsPerSession: 100 });
    const session = deliverySession('viewer-1', NOW, 2);
    expect(chooseAdForSlot(session, request(inventory, 0))?.unit.id).toBe(only.id);
    expect(chooseAdForSlot(session, request(inventory, 1))?.unit.id).toBe(only.id);
  });

  it('stops at the session cap and the daily cap', () => {
    const inventory = testInventory([testUnit({ frequencyCapPerDay: null }), testUnit({ frequencyCapPerDay: null })], {
      maxAdsPerSession: 3,
      maxAdsPerDay: 40,
    });
    const session = deliverySession('viewer-1', NOW, 3);
    const filled = [0, 1, 2, 3, 4].map((slot) => chooseAdForSlot(session, request(inventory, slot)));
    expect(filled.filter(Boolean)).toHaveLength(3);

    resetDeliverySession();
    const daily = testInventory([testUnit({ frequencyCapPerDay: null })], { maxAdsPerDay: 40 });
    const fresh = deliverySession('viewer-1', NOW, 3);
    expect(chooseAdForSlot(fresh, request(daily, 0, { counts: { day: '2026-10-04', total: 40, bySet: {} } }))).toBeNull();
  });

  it('respects the ad set frequency cap, counting ads handed out but not yet seen', () => {
    const unit = testUnit({ frequencyCapPerDay: 2 });
    const inventory = testInventory([unit], { maxAdsPerSession: 100 });
    const session = deliverySession('viewer-1', NOW, 4);
    expect(chooseAdForSlot(session, request(inventory, 0))).not.toBeNull();
    expect(chooseAdForSlot(session, request(inventory, 1))).not.toBeNull();
    expect(chooseAdForSlot(session, request(inventory, 2))).toBeNull();

    // Already seen twice today on this device: nothing more from that set.
    resetDeliverySession();
    const later = deliverySession('viewer-1', NOW, 4);
    const counts = { day: '2026-10-04', total: 2, bySet: { [unit.adSetId]: 2 } };
    expect(chooseAdForSlot(later, request(inventory, 0, { counts }))).toBeNull();
  });

  it('displayOnly keeps showing an active unit even when session and frequency caps are full', () => {
    const feedUnit = testUnit({ placements: ['FEED'], frequencyCapPerDay: null });
    const storiesUnit = testUnit({ placements: ['STORIES'], frequencyCapPerDay: 1 });
    const inventory = testInventory([feedUnit, storiesUnit], { maxAdsPerSession: 1, maxAdsPerDay: 1 });
    const session = deliverySession('viewer-1', NOW, 11);
    expect(chooseAdForSlot(session, request(inventory, 0, { placement: 'FEED', surfaceKey: 'FEED' }))).not.toBeNull();
    expect(chooseAdForSlot(session, request(inventory, 1, { placement: 'FEED', surfaceKey: 'FEED' }))).toBeNull();
    const counts = { day: '2026-10-04', total: 1, bySet: { [storiesUnit.adSetId]: 1 } };
    const strip = chooseAdForSlot(session, request(inventory, 0, {
      placement: 'STORIES',
      surfaceKey: 'STORIES_STRIP',
      counts,
      displayOnly: true,
    }));
    expect(strip?.unit.id).toBe(storiesUnit.id);
    expect(chooseAdForSlot(session, request(inventory, 0, {
      placement: 'STORIES',
      surfaceKey: 'STORIES_STRIP',
      counts,
      displayOnly: true,
    }))?.unit.id).toBe(storiesUnit.id);
  });

  it('moves an ad from "handed out" to "seen" once viewed', () => {
    const unit = testUnit({ frequencyCapPerDay: 1 });
    const inventory = testInventory([unit], { maxAdsPerSession: 100 });
    const session = deliverySession('viewer-1', NOW, 5);
    const choice = chooseAdForSlot(session, request(inventory, 0));
    expect(choice).not.toBeNull();
    markSlotViewed(choice!.slotKey);
    // Seen once (now in today's counts) — the cap of 1 is reached either way.
    const counts = { day: '2026-10-04', total: 1, bySet: { [unit.adSetId]: 1 } };
    expect(chooseAdForSlot(session, request(inventory, 1, { counts }))).toBeNull();
  });

  it('lets go of the slots a surface handed out but nobody saw, once the reader leaves it', () => {
    const unit = testUnit({ frequencyCapPerDay: 2, placements: ['FEED', 'EXPLORE'] });
    const inventory = testInventory([unit], { maxAdsPerSession: 100 });
    const session = deliverySession('viewer-1', NOW, 6);
    const seen = chooseAdForSlot(session, request(inventory, 0))!;
    markSlotViewed(seen.slotKey);
    expect(chooseAdForSlot(session, request(inventory, 1))).not.toBeNull();
    const counts = { day: '2026-10-04', total: 1, bySet: { [unit.adSetId]: 1 } };
    const explore = (slotIndex: number) => request(inventory, slotIndex, { placement: 'EXPLORE', surfaceKey: 'EXPLORE', counts });
    // The Feed's unseen second slot still holds the cap's last place…
    expect(chooseAdForSlot(session, explore(0))).toBeNull();

    // …until the reader leaves the Feed. Another surface's slots and the seen one are untouched.
    releaseUnseenSlots('EXPLORE');
    expect(session.slots.has('FEED#1')).toBe(true);
    releaseUnseenSlots('FEED');
    expect([...session.slots.keys()]).toEqual(['FEED#0']);
    expect(chooseAdForSlot(session, explore(0))?.unit.id).toBe(unit.id);
  });

  it('skips hidden ads and hidden advertisers', () => {
    const a = testUnit();
    const b = testUnit();
    const inventory = testInventory([a, b]);
    const session = deliverySession('viewer-1', NOW, 6);
    expect(chooseAdForSlot(session, request(inventory, 0, { hidden: { units: [a.id], advertisers: [b.advertiser.id!] } }))).toBeNull();
  });

  it('gives a slot nothing during the new-user grace period, except in the staff preview', () => {
    const viewer = testViewer({ accountCreatedAt: '2026-10-03T12:00:00Z' });
    const live = testInventory([testUnit()]);
    expect(chooseAdForSlot(deliverySession('viewer-1', NOW, 7), request(live, 0, { viewer }))).toBeNull();
    resetDeliverySession();
    const preview = testInventory([testUnit()], {}, true);
    const choice = chooseAdForSlot(deliverySession('viewer-1', NOW, 7), request(preview, 0, { viewer }));
    expect(choice?.preview).toBe(true);
  });

  it('re-decides a slot whose ad is no longer allowed there', () => {
    const a = testUnit();
    const b = testUnit();
    const session = deliverySession('viewer-1', NOW, 8);
    const first = chooseAdForSlot(session, request(testInventory([a, b]), 0))!;
    const remaining = first.unit.id === a.id ? b : a;
    const again = chooseAdForSlot(session, request(testInventory([remaining]), 0));
    expect(again?.unit.id).toBe(remaining.id);
  });

  it('starts a new session for another reader or after 30 idle minutes', () => {
    const first = deliverySession('viewer-1', NOW, 1);
    expect(deliverySession('viewer-1', NOW + 10 * 60 * 1000)).toBe(first);
    expect(deliverySession('viewer-2', NOW + 11 * 60 * 1000)).not.toBe(first);
    const second = deliverySession('viewer-2', NOW + 11 * 60 * 1000);
    expect(deliverySession('viewer-2', NOW + 45 * 60 * 1000)).not.toBe(second);
  });
});
