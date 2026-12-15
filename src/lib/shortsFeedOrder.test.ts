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

describe('freezeViralShortsRail (PROOF B — never collapse or shrink after paint)', () => {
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

  it('never shrinks a painted rail when a thin seed/refetch arrives (10 → 2)', () => {
    const painted = freezeViralShortsRail(cards(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']), null);
    const thinned = freezeViralShortsRail(cards(['a', 'b']), painted.nextFrozen);
    expect(thinned.rail.map((row) => row.id)).toHaveLength(10);
    expect(thinned.rail.map((row) => row.id)).toEqual(painted.rail.map((row) => row.id));
  });

  it('takes a near-full page seed after own viral fill (Home catalogue wins)', () => {
    const painted = freezeViralShortsRail(cards(['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9', 'v10']), null);
    const page = freezeViralShortsRail(cards(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9']), painted.nextFrozen);
    expect(page.rail.map((row) => row.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9']);
  });

  it('grows the freeze when a thin first paint gets a fuller backfill', () => {
    const thin = freezeViralShortsRail(cards(['a', 'b']), null);
    const full = freezeViralShortsRail(cards(['a', 'b', 'c', 'd']), thin.nextFrozen);
    expect(full.rail.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('stays empty before the first paint', () => {
    const empty = freezeViralShortsRail([], null);
    expect(empty.rail).toEqual([]);
    expect(empty.nextFrozen).toBeNull();
  });
});

