import { describe, expect, it, vi } from 'vitest';
import { appendInOrder, createSenderNameCache, isUsableRealtimeRow } from './groupChatRealtime';
import { GENERAL_TOPIC_KEY, topicCountsFromAggregates, topicCountsFromMessages } from './groupTopicCounts';

const ANA = 'aaaaaaaa-0000-4000-8000-000000000001';
const BEN = 'bbbbbbbb-0000-4000-8000-000000000002';

describe('createSenderNameCache', () => {
  it('a sender whose messages are already on screen costs no request', async () => {
    const lookup = vi.fn(async () => 'never');
    const cache = createSenderNameCache(lookup);
    cache.remember(ANA, 'Ana');
    expect(await cache.resolve(ANA)).toBe('Ana');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('a first-time speaker costs one request, however many messages arrive at once', async () => {
    const lookup = vi.fn(async () => 'Ben');
    const cache = createSenderNameCache(lookup);
    const names = await Promise.all([cache.resolve(BEN), cache.resolve(BEN), cache.resolve(BEN)]);
    expect(names).toEqual(['Ben', 'Ben', 'Ben']);
    expect(lookup).toHaveBeenCalledTimes(1);
    await cache.resolve(BEN);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('a sender known to have no name is not asked about again', async () => {
    const lookup = vi.fn(async () => null);
    const cache = createSenderNameCache(lookup);
    expect(await cache.resolve(BEN)).toBeNull();
    expect(await cache.resolve(BEN)).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('a failed lookup is not remembered: the next message asks again', async () => {
    const lookup = vi.fn<(id: string) => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('Ben');
    const cache = createSenderNameCache(lookup);
    expect(await cache.resolve(BEN)).toBeNull();
    expect(await cache.resolve(BEN)).toBe('Ben');
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('a name already known is not overwritten by a row whose join came back empty', () => {
    const cache = createSenderNameCache(async () => null);
    cache.remember(ANA, 'Ana');
    cache.remember(ANA, null);
    expect(cache.peek(ANA)).toBe('Ana');
    cache.remember(BEN, undefined);
    expect(cache.peek(BEN)).toBeNull();
    expect(cache.peek('nobody')).toBeUndefined();
  });
});

describe('isUsableRealtimeRow', () => {
  it('accepts a whole row and rejects a stripped one', () => {
    expect(isUsableRealtimeRow({ id: 'm1', sender_id: ANA, created_at: '2026-01-01T00:00:00Z', type: 'text', text: 'hi' })).toBe(true);
    expect(isUsableRealtimeRow({ id: 'm1', sender_id: ANA, created_at: '2026-01-01T00:00:00Z', type: 'text', text: null })).toBe(true);
    expect(isUsableRealtimeRow({ id: 'm1', sender_id: ANA, created_at: '2026-01-01T00:00:00Z', type: 'text' })).toBe(false);
    expect(isUsableRealtimeRow({ id: 'm1', sender_id: ANA, created_at: null, type: 'text', text: 'hi' })).toBe(false);
    expect(isUsableRealtimeRow(null)).toBe(false);
    expect(isUsableRealtimeRow('m1')).toBe(false);
  });
});

describe('appendInOrder', () => {
  const m = (id: string, created_at: string | null) => ({ id, created_at });

  it('appends in arrival order and ignores a duplicate', () => {
    const list = appendInOrder([m('a', '2026-01-01T00:00:01Z')], m('b', '2026-01-01T00:00:02Z'));
    expect(list.map((x) => x.id)).toEqual(['a', 'b']);
    expect(appendInOrder(list, m('b', '2026-01-01T00:00:02Z'))).toBe(list);
  });

  it('puts a late arrival (the earlier message waited on a name lookup) in its place', () => {
    const list = appendInOrder([m('a', '2026-01-01T00:00:01Z'), m('c', '2026-01-01T00:00:03Z')], m('b', '2026-01-01T00:00:02Z'));
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('a row with no timestamp keeps its place', () => {
    const list = appendInOrder([m('a', '2026-01-01T00:00:01Z'), m('x', null)], m('b', '2026-01-01T00:00:02Z'));
    expect(list.map((x) => x.id)).toEqual(['a', 'x', 'b']);
  });
});

describe('topic counts', () => {
  it('from the function rows: one per topic, the general channel under its own key', () => {
    expect(topicCountsFromAggregates([
      { topic_id: null, message_count: 2 },
      { topic_id: 't1', message_count: '3' },
      { topic_id: 't2', message_count: 0 },
    ])).toEqual({ [GENERAL_TOPIC_KEY]: 2, t1: 3 });
  });

  it('from the fallback rows: the same answer', () => {
    expect(topicCountsFromMessages([
      { topic_id: null }, { topic_id: null }, { topic_id: 't1' }, { topic_id: 't1' }, { topic_id: 't1' },
    ])).toEqual({ [GENERAL_TOPIC_KEY]: 2, t1: 3 });
  });
});
