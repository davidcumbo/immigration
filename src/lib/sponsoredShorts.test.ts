import { describe, expect, it } from 'vitest';
import { planShortOverlays, planSponsoredShorts } from './sponsoredShorts';
import { shortKeys } from './shortsSuggestions';
import type { ShortFeedItem } from './shortsClient';

const items = Array.from({ length: 20 }, (_, i) => ({ id: 'v' + i } as ShortFeedItem));
const keys = shortKeys(items);
const choice = (id: string) => ({ unit: { id }, placement: 'SHORTS', reasons: [], slotKey: id, preview: false }) as never;
const planWith = (slots: Record<number, string>) => ({ adAt: (n: number) => (slots[n] ? choice(slots[n]) : undefined) });

describe('planSponsoredShorts', () => {
  it('places the engine\'s slots, never behind the viewer', () => {
    const placed = planSponsoredShorts([], items, planWith({ 3: 'behind', 9: 'a', 16: 'b' }), 5, []);
    expect(placed.map((ad) => [ad.afterKey, (ad.choice as { unit: { id: string } }).unit.id])).toEqual([[keys[8], 'a'], [keys[15], 'b']]);
  });
  it('keeps what it placed, and returns the same list when nothing changes', () => {
    const first = planSponsoredShorts([], items, planWith({ 9: 'a' }), 0, []);
    // The engine now says something else for that slot: the card already placed stays.
    const again = planSponsoredShorts(first, items, planWith({ 9: 'other' }), 0, []);
    expect(again).toBe(first);
  });
  it('skips a slot where a suggestion rail is', () => {
    const placed = planSponsoredShorts([], items, planWith({ 9: 'a' }), 0, [{ kind: 'people', afterKey: keys[8], ids: ['p'] }]);
    expect(placed).toEqual([]);
  });
});

describe('planShortOverlays', () => {
  it('attaches IMAGE overlays onto the Short itself, never behind the viewer', () => {
    const placed = planShortOverlays([], items, planWith({ 3: 'behind', 9: 'a', 16: 'b' }), 5, [], []);
    expect(placed.map((ad) => [ad.shortKey, (ad.choice as { unit: { id: string } }).unit.id])).toEqual([[keys[8], 'a'], [keys[15], 'b']]);
  });
  it('skips Shorts that already have a full-screen ad or a suggestion rail', () => {
    const placed = planShortOverlays(
      [],
      items,
      planWith({ 9: 'a', 12: 'b' }),
      0,
      [{ afterKey: keys[8], choice: choice('full') }],
      [{ kind: 'people', afterKey: keys[11], ids: ['p'] }],
    );
    expect(placed).toEqual([]);
  });
  it('keeps what it placed when the engine changes its mind', () => {
    const first = planShortOverlays([], items, planWith({ 9: 'a' }), 0, [], []);
    const again = planShortOverlays(first, items, planWith({ 9: 'other' }), 0, [], []);
    expect(again).toBe(first);
  });
});
