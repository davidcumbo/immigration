import { describe, expect, it } from 'vitest';
import { SHORTS_FEED_ORDER_BUCKET_MS, freezeViralShortsRail, orderViralShortsRail } from './shortsFeedOrder';

const cards = (ids: string[]) => ids.map((id) => ({ id }));

describe('orderViralShortsRail', () => {
  it('returns a copy for a single card', () => {
    expect(orderViralShortsRail(cards(['a']), 0).map((row) => row.id)).toEqual(['a']);
  });

  it('is stable inside one time bucket', () => {
    const input = cards(['a', 'b', 'c', 'd', 'e']);
    const t0 = SHORTS_FEED_ORDER_BUCKET_MS * 3 + 10;
    const t1 = SHORTS_FEED_ORDER_BUCKET_MS * 3 + SHORTS_FEED_ORDER_BUCKET_MS - 1;
    expect(orderViralShortsRail(input, t0).map((row) => row.id))
      .toEqual(orderViralShortsRail(input, t1).map((row) => row.id));
  });

  it('can rotate which card leads across buckets', () => {
    const input = cards(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    const early = orderViralShortsRail(input, SHORTS_FEED_ORDER_BUCKET_MS * 4).map((row) => row.id);
    const later = orderViralShortsRail(input, SHORTS_FEED_ORDER_BUCKET_MS * 9).map((row) => row.id);
    expect(early).not.toEqual(later);
    expect(new Set(early)).toEqual(new Set(input.map((row) => row.id)));
    expect(new Set(later)).toEqual(new Set(input.map((row) => row.id)));
  });
});

describe('freezeViralShortsRail (PROOF B — never collapse after paint)', () => {
  it('snapshots the first non-empty ordered rail', () => {
    const first = freezeViralShortsRail(cards(['a', 'b']), null);
    expect(first.rail.map((row) => row.id)).toEqual(['a', 'b']);
    expect(first.nextFrozen?.map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('keeps the frozen posters when a late filter empties the live list', () => {
    const painted = freezeViralShortsRail(cards(['a', 'b', 'c']), null);
    const emptied = freezeViralShortsRail([], painted.nextFrozen);
    expect(emptied.rail.map((row) => row.id)).toEqual(['a', 'b', 'c']);
    expect(emptied.nextFrozen?.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('stays empty before the first paint', () => {
    const empty = freezeViralShortsRail([], null);
    expect(empty.rail).toEqual([]);
    expect(empty.nextFrozen).toBeNull();
  });
});
