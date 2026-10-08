import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAN, PLAN_UNION_WINDOW_MS, grownPlan, isShardPlan, shardIndexFor, shardObjectName, targetsFor } from './routing';
import { CONVERSATION_RE, groupConversation, isChatMessageEvent, pairConversation, parseClientFrame, parseSubprotocols } from '../../src/lib/chatHub/protocol';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('shard routing', () => {
  it('spreads members deterministically over a power-of-two count and never past it', () => {
    const channel = `group:${uuid(1)}`;
    const indexes = new Set<number>();
    for (let i = 0; i < 2_000; i += 1) indexes.add(shardIndexFor(channel, uuid(100 + i), 8));
    expect(indexes.size).toBe(8);
    expect(shardIndexFor(channel, uuid(5), 8)).toBe(shardIndexFor(channel.toUpperCase(), uuid(5).toUpperCase(), 8));
    expect(shardIndexFor(channel, uuid(5), 1)).toBe(0);
    expect(shardIndexFor(channel, uuid(5), 6)).toBe(0); // not a power of two: treated as one shard
  });

  it('publishes to the previous shard set too while a change is fresh (make-before-break)', () => {
    const now = 1_000_000;
    expect(targetsFor(DEFAULT_PLAN, now)).toEqual([0]);
    const grown = grownPlan({ count: 2, previousCount: 1, changedAt: 0 }, 256, now)!;
    expect(grown).toEqual({ count: 4, previousCount: 2, changedAt: now });
    expect(targetsFor(grown, now + 1)).toEqual([0, 1, 2, 3]);
    // Shrinking (an operator reset) keeps the larger previous set inside the window only.
    const shrunk = { count: 2, previousCount: 8, changedAt: now };
    expect(targetsFor(shrunk, now + PLAN_UNION_WINDOW_MS - 1)).toHaveLength(8);
    expect(targetsFor(shrunk, now + PLAN_UNION_WINDOW_MS)).toHaveLength(2);
    expect(grownPlan({ count: 256, previousCount: 128, changedAt: 0 }, 256, now)).toBeNull();
  });

  it('validates plans and names objects by version, channel and index', () => {
    expect(isShardPlan({ count: 4, previousCount: 2, changedAt: 5 })).toBe(true);
    expect(isShardPlan({ count: 3, previousCount: 2, changedAt: 5 })).toBe(false);
    expect(isShardPlan({ count: 4, previousCount: 2 })).toBe(false);
    expect(shardObjectName(`GROUP:${uuid(1)}`, 3)).toBe(`v1:group:${uuid(1)}:3`);
  });
});

describe('protocol', () => {
  it('builds conversation keys the trigger agrees with', () => {
    expect(groupConversation(uuid(1).toUpperCase())).toBe(`group:${uuid(1)}`);
    expect(pairConversation(uuid(9), uuid(2))).toBe(`pair:${uuid(2)}:${uuid(9)}`);
    expect(pairConversation(uuid(2), uuid(9))).toBe(pairConversation(uuid(9), uuid(2)));
    expect(CONVERSATION_RE.test(`pair:${uuid(2)}:${uuid(9)}`)).toBe(true);
    expect(CONVERSATION_RE.test('pair:a:b')).toBe(false);
  });

  it('accepts only hello and sync frames, bounded', () => {
    expect(parseClientFrame(JSON.stringify({ t: 'hello', v: 1, since: { [`group:${uuid(1)}`]: 42 } }))).toEqual({ t: 'hello', v: 1, since: { [`group:${uuid(1)}`]: 42 } });
    expect(parseClientFrame(JSON.stringify({ t: 'sync', conv: `group:${uuid(1)}`, after: 7 }))).toEqual({ t: 'sync', conv: `group:${uuid(1)}`, after: 7 });
    expect(parseClientFrame(JSON.stringify({ t: 'hello', v: 1, since: { 'room:x': 1 } }))).toBeNull();
    expect(parseClientFrame(JSON.stringify({ t: 'hello', v: 1, since: { [`group:${uuid(1)}`]: -1 } }))).toBeNull();
    expect(parseClientFrame(JSON.stringify({ t: 'hello', v: 1, since: Object.fromEntries(Array.from({ length: 51 }, (_u, i) => [`group:${uuid(i)}`, 1])) }))).toBeNull();
    expect(parseClientFrame(JSON.stringify({ t: 'send', body: 'hi' }))).toBeNull(); // a socket carries no write authority
    expect(parseClientFrame('{')).toBeNull();
    expect(parseClientFrame('x'.repeat(3_000))).toBeNull();
  });

  it('validates events and reads the subprotocol list (ticket never in the URL)', () => {
    const event = { t: 'msg', v: 1, conv: `group:${uuid(1)}`, table: 'messages', seq: 1, id: uuid(5), at: '2026-10-07T12:00:00Z', from: { anon: true }, to: null, topic: null, kind: 'text', body: 'hi', media: null, reply: null };
    expect(isChatMessageEvent(event)).toBe(true);
    expect(isChatMessageEvent({ ...event, from: { id: 'me', name: null } })).toBe(false);
    expect(isChatMessageEvent({ ...event, seq: 0 })).toBe(false);
    expect(isChatMessageEvent({ ...event, body: 'x'.repeat(2_001) })).toBe(false);
    expect(parseSubprotocols('himmih.chat.v1, t.abc.def, d.' + uuid(3))).toEqual({ hub: true, ticket: 'abc.def', device: uuid(3) });
    expect(parseSubprotocols('t.abc.def')).toEqual({ hub: false, ticket: 'abc.def', device: null });
    expect(parseSubprotocols(null)).toEqual({ hub: false, ticket: null, device: null });
    expect(parseSubprotocols('himmih.chat.v1, d.not-a-uuid').device).toBeNull();
  });
});
