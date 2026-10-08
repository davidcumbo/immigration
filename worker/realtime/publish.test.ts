import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatEventFromRow, channelsFor, isChatRetryMessageV1, publishChatEvent, resetPublishMemo, roomPlan, senderDisplayName } from './publish';
import { consumeChatRetryBatch } from './retry';
import { cacheKeys } from '../cache/keys';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const GROUP = uuid(1);
const A = uuid(2);
const B = uuid(3);

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

/** A shard namespace whose objects record publishes; named shards can be made to fail. */
function fakeShards(failing: Set<string> = new Set(), connections = 1) {
  const published: Array<{ name: string; events: unknown[] }> = [];
  const namespace = {
    idFromName: (name: string) => name,
    get: (name: string) => ({
      fetch: vi.fn(async (_url: string, init: RequestInit) => {
        if (failing.has(name)) return new Response('boom', { status: 500 });
        const body = JSON.parse(String(init.body)) as { events: unknown[] };
        published.push({ name, events: body.events });
        return Response.json({ delivered: body.events.length, connections, rate: 0 });
      }),
    }),
  };
  return { published, namespace: namespace as unknown as DurableObjectNamespace };
}

const row = {
  id: uuid(100), group_id: GROUP, sender_id: A, user_id: A, text: 'olá', type: 'text', is_anonymous: false, topic_id: null, media_url: null, reply_to: null,
  created_at: '2026-10-07T12:00:00+00:00', sequence: 7,
};

beforeEach(() => { resetPublishMemo(); vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe('chatEventFromRow', () => {
  it('builds a group event from the inserted row, truncating long bodies and masking anonymous authors', () => {
    const event = chatEventFromRow('messages', row, { senderName: 'Ana' })!;
    expect(event).toMatchObject({ t: 'msg', conv: `group:${GROUP}`, table: 'messages', seq: 7, id: uuid(100), from: { id: A, name: 'Ana' }, kind: 'text', body: 'olá', to: null });
    const long = chatEventFromRow('messages', { ...row, text: 'x'.repeat(2_500) })!;
    expect(long.body).toHaveLength(2_000);
    expect(long.trunc).toBe(true);
    const anon = chatEventFromRow('messages', { ...row, is_anonymous: true }, { senderName: 'Ana' })!;
    expect(anon.from).toEqual({ anon: true });
    expect(JSON.stringify(anon)).not.toContain(A);
    // A topic message whose row carries no group id takes the route's group.
    expect(chatEventFromRow('messages', { ...row, group_id: null, topic_id: uuid(9) }, { groupId: GROUP })!.conv).toBe(`group:${GROUP}`);
    expect(chatEventFromRow('messages', { ...row, group_id: null, topic_id: uuid(9) })).toBeNull();
    expect(chatEventFromRow('messages', { ...row, sequence: null })).toBeNull(); // no sequence: nothing to publish
  });

  it('builds pair events for both tables with one shared conversation key', () => {
    const direct = chatEventFromRow('direct_messages', { id: uuid(101), sender_id: B, receiver_id: A, content: 'hi', created_at: 't', sequence: 1, business_id: uuid(50), story_id: null })!;
    const admin = chatEventFromRow('admin_user_messages', { id: uuid(102), sender_id: A, receiver_id: B, message: 'support', image_url: 'https://x/y.webp', reply_to_id: uuid(101), created_at: 't', sequence: 2 })!;
    expect(direct.conv).toBe(admin.conv);
    expect(direct).toMatchObject({ table: 'direct_messages', to: A, kind: 'text', body: 'hi', biz: uuid(50) });
    expect(admin).toMatchObject({ table: 'admin_user_messages', to: B, kind: 'image', media: 'https://x/y.webp', reply: uuid(101) });
    expect(channelsFor(direct).sort()).toEqual([`user:${A}`, `user:${B}`]);
    expect(channelsFor(chatEventFromRow('messages', row)!)).toEqual([`group:${GROUP}`]);
  });
});

describe('publishChatEvent', () => {
  it('does nothing while the hub is off', async () => {
    const { published, namespace } = fakeShards();
    const outcome = await publishChatEvent({ CHAT_HUB: 'off', CHAT_SHARD: namespace, SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' }, chatEventFromRow('messages', row)!);
    expect(outcome.status).toBe('off');
    expect(published).toHaveLength(0);
  });

  it('fans a group event out to every shard of the room (the KV plan), and a pair to both mailboxes', async () => {
    const kv = fakeKv();
    kv.store.set(cacheKeys.chatRoomPlan(GROUP), JSON.stringify({ value: { count: 4, previousCount: 2, changedAt: 0 }, expiresAt: Date.now() + 60_000 }));
    const { published, namespace } = fakeShards();
    const env = { CHAT_HUB: 'shadow', CHAT_SHARD: namespace, CACHE_KV: kv as unknown as KVNamespace, SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' };
    const outcome = await publishChatEvent(env, chatEventFromRow('messages', row)!);
    expect(outcome).toMatchObject({ status: 'published', targets: 4, failed: 0, queued: false });
    expect(published.map((p) => p.name).sort()).toEqual([0, 1, 2, 3].map((i) => `v1:group:${GROUP}:${i}`));
    published.length = 0;
    await publishChatEvent(env, chatEventFromRow('direct_messages', { id: uuid(101), sender_id: B, receiver_id: A, content: 'hi', created_at: 't', sequence: 1 })!);
    expect(published.map((p) => p.name).sort()).toEqual([`v1:user:${A}:0`, `v1:user:${B}:0`]);
    expect(await roomPlan(env, `user:${A}`)).toEqual({ count: 1, previousCount: 1, changedAt: 0 });
  });

  it('queues the shards it could not reach for retry, and the retry consumer re-publishes to those only', async () => {
    const failing = new Set([`v1:group:${GROUP}:0`]);
    const { published, namespace } = fakeShards(failing);
    const queue = { send: vi.fn(async () => undefined) };
    const env = { CHAT_HUB: 'on', CHAT_SHARD: namespace, CHAT_HUB_RETRY: queue as unknown as Queue<never>, SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' };
    const outcome = await publishChatEvent(env, chatEventFromRow('messages', row)!);
    expect(outcome).toMatchObject({ status: 'unavailable', targets: 1, failed: 1, queued: true });
    const [message] = queue.send.mock.calls[0] as unknown as [unknown];
    expect(isChatRetryMessageV1(message)).toBe(true);
    expect((message as { targets: unknown[] }).targets).toEqual([{ channel: `group:${GROUP}`, index: 0 }]);

    failing.clear();
    const retryMessage = { body: message, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    const poison = { body: { v: 1, kind: 'other' }, attempts: 1, ack: vi.fn(), retry: vi.fn() };
    const summary = await consumeChatRetryBatch({ queue: 'himmih-chat-hub', messages: [retryMessage, poison] } as unknown as MessageBatch<unknown>, env);
    expect(summary).toEqual({ received: 2, poison: 1, done: 1, retried: 0 });
    expect(retryMessage.ack).toHaveBeenCalled();
    expect(published).toHaveLength(1);

    failing.add(`v1:group:${GROUP}:0`);
    const again = { body: message, attempts: 2, ack: vi.fn(), retry: vi.fn() };
    await consumeChatRetryBatch({ queue: 'himmih-chat-hub', messages: [again] } as unknown as MessageBatch<unknown>, env, { random: () => 0.5 });
    expect(again.retry).toHaveBeenCalledWith({ delaySeconds: expect.any(Number) });
  });

  it('asks the coordinator to grow when a shard reports more sockets than the target — once per ten seconds', async () => {
    const { namespace } = fakeShards(new Set(), 5_000);
    const coordinatorFetch = vi.fn(async () => Response.json({ plan: { count: 2, previousCount: 1, changedAt: 1 }, grown: true }));
    const coordinator = { idFromName: (n: string) => n, get: () => ({ fetch: coordinatorFetch }) } as unknown as DurableObjectNamespace;
    const env = { CHAT_HUB: 'on', CHAT_SHARD: namespace, CHAT_COORDINATOR: coordinator, CHAT_HUB_SHARD_TARGET: '2000', SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' };
    const event = chatEventFromRow('messages', row)!;
    await publishChatEvent(env, event, 1_000);
    await publishChatEvent(env, event, 2_000);
    expect(coordinatorFetch).toHaveBeenCalledTimes(1);
    const [url, init] = coordinatorFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/grow');
    expect(JSON.parse(String(init.body))).toEqual({ observedConnections: 5_000 });
    await publishChatEvent(env, event, 20_000);
    expect(coordinatorFetch).toHaveBeenCalledTimes(2);
  });
});

describe('senderDisplayName', () => {
  it('reads the name once as the sender and caches it; a failed read is not cached', async () => {
    const kv = fakeKv();
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { calls += 1; return Response.json([{ full_name: 'Ana Silva' }]); }));
    const env = { CACHE_KV: kv as unknown as KVNamespace, SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' };
    expect(await senderDisplayName(env, 'jwt', A)).toBe('Ana Silva');
    expect(await senderDisplayName(env, 'jwt', A)).toBe('Ana Silva');
    expect(calls).toBe(1);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    expect(await senderDisplayName(env, 'jwt', B)).toBeNull();
    expect(kv.store.has(cacheKeys.chatSenderName(B))).toBe(false);
    vi.unstubAllGlobals();
  });
});
