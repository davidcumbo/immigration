import { describe, expect, it } from 'vitest';
import { EVENT_FEED_ORDER_BUCKET_MS, orderEventFeedCards } from './eventFeedOrder';

const cards = (ids: string[]) => ids.map((id) => ({ id, title: id }));

describe('orderEventFeedCards', () => {
  it('keeps a single card as-is', () => {
    expect(orderEventFeedCards(cards(['a']), 0).map((row) => row.id)).toEqual(['a']);
  });

  it('is stable inside the same time bucket', () => {
    const input = cards(['a', 'b', 'c', 'd', 'e']);
    const t0 = EVENT_FEED_ORDER_BUCKET_MS * 10 + 100;
    const t1 = EVENT_FEED_ORDER_BUCKET_MS * 10 + EVENT_FEED_ORDER_BUCKET_MS - 1;
    expect(orderEventFeedCards(input, t0).map((row) => row.id))
      .toEqual(orderEventFeedCards(input, t1).map((row) => row.id));
  });

  it('can change across time buckets (dynamic carousel)', () => {
    const input = cards(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    const early = orderEventFeedCards(input, EVENT_FEED_ORDER_BUCKET_MS * 4).map((row) => row.id);
    const later = orderEventFeedCards(input, EVENT_FEED_ORDER_BUCKET_MS * 9).map((row) => row.id);
    // Same membership, not the same arrival/date order forever.
    expect(early.slice().sort()).toEqual(input.map((row) => row.id).sort());
    expect(later.slice().sort()).toEqual(input.map((row) => row.id).sort());
    expect(early.join(',')).not.toBe(input.map((row) => row.id).join(','));
  });
});
