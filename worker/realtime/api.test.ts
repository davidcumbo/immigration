import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HISTORY_PAGE_SIZE, chatHubServes, handleChatHistory, handleChatRevoke, handleChatTicket, resetChatHubMemo, type ChatHubDeps } from './api';
import { handleConnect, type RealtimeEnv } from './index';
import { mintTicket, verifyTicket } from './ticket';
import { resetPublishMemo } from './publish';
import { rolloutBucket } from '../platform/rollout';
import { cacheKeys } from '../cache/keys';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = uuid(2);
const OTHER = uuid(3);
const GROUP = uuid(1);
const SECRET = 'chat-hub-ticket-secret-with-at-least-32-chars';
const NOW = Date.parse('2026-10-07T12:00:00Z');

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

/** The fake database: membership rows and the two catch-up RPCs, counting calls. */
function fakeSupabase(options: { member?: boolean; rows?: Record<string, unknown>[]; visibleTopics?: string[] } = {}) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url.replace('https://db.test/rest/v1/', ''));
    if (url.includes('/rest/v1/group_members')) return Response.json(options.member === false ? [] : [{ group_id: GROUP }]);
    if (url.includes('/rest/v1/group_topics')) {
      const ids = options.visibleTopics ?? [...new Set((options.rows ?? []).map((row) => row.topic_id).filter((id) => typeof id === 'string'))];
      return Response.json(ids.map((id) => ({ id })));
    }
    if (url.includes('/rpc/chat_group_messages_room') || url.includes('/rpc/chat_group_messages_after') || url.includes('/rpc/chat_pair_messages_after')) {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const rows = options.rows ?? Array.from({ length: 3 }, (_u, i) => ({ id: uuid(500 + i), group_id: GROUP, sender_id: OTHER, text: `m${3 - i}`, type: 'text', is_anonymous: false, created_at: 't', sequence: 3 - i, receiver_id: USER, content: `m${3 - i}`, table: 'direct_messages' }));
      return Response.json(rows.filter((row) => body.p_until == null || Number(row.sequence) <= body.p_until));
    }
    if (url.includes('/rpc/is_admin')) return Response.json(false);
    if (url.includes('/rpc/worker_has_permission')) return Response.json(false);
    return new Response('not found', { status: 404 });
  });
  return { calls, fetchMock };
}

function deps(userId: string | null = USER, overrides: Partial<ChatHubDeps> = {}): ChatHubDeps {
  return {
    getBearerToken: (request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
    getUserId: async (token) => (token ? userId : null),
    readBoundedJson: async <T,>(request: Request, maxBytes: number) => {
      const text = await request.text();
      if (text.length > maxBytes) throw new RangeError('too large');
      return JSON.parse(text) as T;
    },
    json: (data, status = 200, extra = {}) => Response.json(data, { status, headers: extra }),
    allowRateLimit: async () => true,
    isStaff: async () => false,
    now: () => NOW,
    ...overrides,
  };
}

function env(overrides: Record<string, unknown> = {}) {
  return {
    CHAT_HUB: 'on', CHAT_HUB_PERCENT: '100', CHAT_HUB_KINDS: 'group,inbox', CHAT_HUB_STAFF_FIRST: 'true', CHAT_HUB_DUAL: 'true', CHAT_HUB_EPOCH: '1',
    CHAT_HUB_TICKET_SECRET: SECRET, CHAT_TICKET_TTL_SECONDS: '900', SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', CACHE_KV: fakeKv() as unknown as KVNamespace,
    ...overrides,
  } as any;
}

const post = (path: string, body: unknown, token: string | null = 'jwt', headers: Record<string, string> = {}) =>
  new Request(`https://immitrip.com${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) });

/** Node's Response refuses status 101; the Workers runtime allows it for an upgrade. */
const RealResponse = globalThis.Response;
class UpgradeFriendlyResponse extends RealResponse {
  constructor(body?: BodyInit | null, init?: ResponseInit) {
    if (init?.status === 101) {
      super(body, { ...init, status: 200 });
      Object.defineProperty(this, 'status', { value: 101 });
    } else {
      super(body, init);
    }
  }
}

beforeEach(() => {
  resetChatHubMemo(); resetPublishMemo();
  vi.stubGlobal('Response', UpgradeFriendlyResponse);
  vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('POST /api/realtime/ticket', () => {
  it('answers 404 HUB_OFF while off, in shadow, without a secret, for a kind not enabled, or outside the cohort', async () => {
    for (const e of [env({ CHAT_HUB: 'off' }), env({ CHAT_HUB: 'shadow' }), env({ CHAT_HUB_TICKET_SECRET: undefined }), env({ CHAT_HUB_KINDS: 'inbox' }), env({ CHAT_HUB_PERCENT: '' }), env({ CHAT_HUB_PERCENT: String(rolloutBucket('chat-hub', USER)) })]) {
      const response = await handleChatTicket(post('/api/realtime/ticket', { channel: `group:${GROUP}` }), e, deps());
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: 'HUB_OFF' });
    }
    expect(chatHubServes(env({ CHAT_HUB_PERCENT: '0' }), USER, 'group', true)).toBe(true); // staff first
    expect(chatHubServes(env({ CHAT_HUB_PERCENT: '0', CHAT_HUB_STAFF_FIRST: 'false' }), USER, 'group', true)).toBe(false);
  });

  it('mints a ticket for a member of the group after ONE membership read, remembered per isolate', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const e = env();
    const response = await handleChatTicket(post('/api/realtime/ticket', { channel: `GROUP:${GROUP}` }), e, deps());
    expect(response.status).toBe(200);
    const body = await response.json() as any;
    expect(body).toMatchObject({ subprotocol: 'himmih.chat.v1', connectPath: '/api/realtime/connect', channel: `group:${GROUP}`, shard: { index: 0, count: 1 }, dual: true, heartbeatMs: 25_000 });
    const claims = await verifyTicket(body.ticket, [SECRET], Math.floor(NOW / 1000), '1');
    expect(claims).toMatchObject({ sub: USER, ch: `group:${GROUP}`, s: 0, n: 1, exp: Math.floor(NOW / 1000) + 900 });
    expect(calls.filter((c) => c.startsWith('group_members'))).toHaveLength(1);
    expect(calls[0]).toBe(`group_members?group_id=eq.${GROUP}&user_id=eq.${USER}&select=group_id&limit=1`);
    await handleChatTicket(post('/api/realtime/ticket', { channel: `group:${GROUP}` }), e, deps());
    expect(calls.filter((c) => c.startsWith('group_members'))).toHaveLength(1); // remembered
  });

  it('refuses a non-member (403, never remembered), somebody else’s mailbox, a bad channel, and a limiter that says no', async () => {
    const { calls, fetchMock } = fakeSupabase({ member: false });
    vi.stubGlobal('fetch', fetchMock);
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: `group:${GROUP}` }), env(), deps())).status).toBe(403);
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: `group:${GROUP}` }), env(), deps())).status).toBe(403);
    expect(calls.filter((c) => c.startsWith('group_members'))).toHaveLength(2); // a refusal is read again every time
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: `user:${OTHER}` }), env(), deps())).status).toBe(403);
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: 'room:everyone' }), env(), deps())).status).toBe(400);
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: `group:${GROUP}` }, null), env(), deps())).status).toBe(401);
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: `user:${USER}` }), env(), deps(USER, { allowRateLimit: async () => false }))).status).toBe(429);
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: `user:${USER}` }), env(), deps(USER, { allowRateLimit: async () => { throw new Error('down'); } }))).status).toBe(429); // fail closed
    // A mailbox needs no database read at all.
    calls.length = 0;
    expect((await handleChatTicket(post('/api/realtime/ticket', { channel: `user:${USER}` }), env(), deps())).status).toBe(200);
    expect(calls).toEqual([]);
  });

  it('uses the room’s plan from KV for the shard index and count', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const e = env();
    (e.CACHE_KV as unknown as ReturnType<typeof fakeKv>).store.set(cacheKeys.chatRoomPlan(GROUP), JSON.stringify({ value: { count: 8, previousCount: 4, changedAt: 0 }, expiresAt: Date.now() + 60_000 }));
    const body = await (await handleChatTicket(post('/api/realtime/ticket', { channel: `group:${GROUP}` }), e, deps())).json() as any;
    expect(body.shard.count).toBe(8);
    expect(body.shard.index).toBeLessThan(8);
  });
});

describe('GET /api/realtime/history', () => {
  async function ticketFor(channel: string, sub = USER) {
    return mintTicket({ v: 1, aud: 'chat-ws', sub, ch: channel, s: 0, n: 1, epoch: '1', iat: Math.floor(NOW / 1000), exp: Math.floor(NOW / 1000) + 900, dual: false }, SECRET);
  }
  const get = (query: string, ticket: string | null, token: string | null = 'jwt') =>
    new Request(`https://immitrip.com/api/realtime/history?${query}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(ticket ? { 'x-chat-ticket': ticket } : {}) } });

  it('needs a session AND a ticket for the same account and channel', async () => {
    const ticket = await ticketFor(`group:${GROUP}`);
    expect((await handleChatHistory(get(`channel=group:${GROUP}&after=0&until=3`, ticket, null), env(), deps())).status).toBe(401);
    expect((await handleChatHistory(get(`channel=group:${GROUP}&after=0&until=3`, null), env(), deps())).status).toBe(401);
    expect((await handleChatHistory(get(`channel=group:${GROUP}&after=0&until=3`, await ticketFor(`group:${GROUP}`, OTHER)), env(), deps())).status).toBe(401);
    expect((await handleChatHistory(get(`channel=group:${uuid(9)}&after=0&until=3`, ticket), env(), deps())).status).toBe(403);
    expect((await handleChatHistory(get(`channel=group:${GROUP}&after=5&until=3`, ticket), env(), deps())).status).toBe(400);
    expect((await handleChatHistory(get(`channel=group:${GROUP}&after=x`, ticket), env(), deps())).status).toBe(400);
  });

  it('a group page up to a head is read once per member; events carry no anonymous author', async () => {
    const { calls, fetchMock } = fakeSupabase({ rows: [
      { id: uuid(501), group_id: GROUP, sender_id: OTHER, user_id: OTHER, text: 'three', type: 'text', is_anonymous: false, created_at: 't', sequence: 3 },
      { id: uuid(502), group_id: GROUP, text: 'two (anon)', type: 'text', is_anonymous: true, created_at: 't', sequence: 2 },
      { id: uuid(503), group_id: GROUP, sender_id: OTHER, user_id: OTHER, text: 'one', type: 'text', is_anonymous: false, created_at: 't', sequence: 1 },
    ] });
    vi.stubGlobal('fetch', fetchMock);
    const e = env();
    const ticket = await ticketFor(`group:${GROUP}`);
    const first = await handleChatHistory(get(`channel=group:${GROUP}&after=1&until=3`, ticket), e, deps());
    expect(first.status).toBe(200);
    const body = await first.json() as any;
    expect(body.events.map((ev: any) => ev.seq)).toEqual([3, 2]); // newest first, strictly after 1
    expect(body.events[1].from).toEqual({ anon: true });
    expect(JSON.stringify(body)).not.toContain('text_search');
    expect(body.complete).toBe(true);
    const [, init] = fetchMock.mock.calls.find((c) => String(c[0]).includes('chat_group_messages_after')) as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ p_group_id: GROUP, p_after: 0, p_until: 3, p_limit: HISTORY_PAGE_SIZE });
    // The same member, same head: served from that member's cache.
    const again = await handleChatHistory(get(`channel=group:${GROUP}&after=0&until=3`, ticket), e, deps());
    expect((await again.json() as any).events).toHaveLength(3);
    expect(calls.filter((c) => c.includes('chat_group_messages_after'))).toHaveLength(1);
    // Another member, same head: a separate read, because the page can differ.
    const second = await handleChatHistory(get(`channel=group:${GROUP}&after=0&until=3`, await ticketFor(`group:${GROUP}`, OTHER)), e, deps(OTHER));
    expect((await second.json() as any).events).toHaveLength(3);
    expect(calls.filter((c) => c.includes('chat_group_messages_after'))).toHaveLength(2);
  });

  it('drops a topic this member cannot see from the history page', async () => {
    const hidden = uuid(77);
    const { calls, fetchMock } = fakeSupabase({ visibleTopics: [], rows: [
      { id: uuid(601), group_id: GROUP, topic_id: hidden, sender_id: OTHER, user_id: OTHER, text: 'secret', type: 'text', is_anonymous: false, created_at: 't', sequence: 2 },
      { id: uuid(602), group_id: GROUP, sender_id: OTHER, user_id: OTHER, text: 'geral', type: 'text', is_anonymous: false, created_at: 't', sequence: 1 },
    ] });
    vi.stubGlobal('fetch', fetchMock);
    const ticket = await ticketFor(`group:${GROUP}`);
    const response = await handleChatHistory(
      get(`channel=group:${GROUP}&after=0&until=2`, ticket),
      env(),
      deps(),
    );
    expect(response.status).toBe(200);
    const body = await response.json() as { events: { seq: number }[] };
    expect(body.events.map((event) => event.seq)).toEqual([1]);
    expect(calls.filter((call) => call.includes('chat_group_messages_after'))).toHaveLength(1);
  });

  it('a mailbox thread is read as the user, uncached, and needs the other party', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const ticket = await ticketFor(`user:${USER}`);
    expect((await handleChatHistory(get(`channel=user:${USER}&after=0&until=3`, ticket), env(), deps())).status).toBe(400);
    const response = await handleChatHistory(get(`channel=user:${USER}&after=0&until=3&other=${OTHER}`, ticket), env(), deps());
    expect(response.status).toBe(200);
    expect((await response.json() as any).events.map((ev: any) => ev.table)).toEqual(['direct_messages', 'direct_messages', 'direct_messages']);
    await handleChatHistory(get(`channel=user:${USER}&after=0&until=3&other=${OTHER}`, ticket), env(), deps());
    expect(calls.filter((c) => c.includes('chat_pair_messages_after'))).toHaveLength(2);
  });
});

describe('POST /api/realtime/revoke', () => {
  it('a member may close their own sockets; closing somebody else’s needs staff', async () => {
    const evicts: string[] = [];
    const shards = { idFromName: (n: string) => n, get: (n: string) => ({ fetch: vi.fn(async () => { evicts.push(n); return Response.json({ closed: 1 }); }) }) };
    const coordinator = { idFromName: (n: string) => n, get: (n: string) => ({ fetch: vi.fn(async () => { evicts.push(n); return Response.json({ shards: 2 }); }) }) };
    const e = env({ CHAT_SHARD: shards, CHAT_COORDINATOR: coordinator });
    expect((await handleChatRevoke(post('/api/realtime/revoke', {}), e, deps())).status).toBe(200);
    expect(evicts).toEqual([`v1:user:${USER}:0`]);
    expect((await handleChatRevoke(post('/api/realtime/revoke', { userId: OTHER }), e, deps())).status).toBe(403);
    evicts.length = 0;
    expect((await handleChatRevoke(post('/api/realtime/revoke', { userId: OTHER, channel: `group:${GROUP}` }), e, deps(USER, { isStaff: async () => true }))).status).toBe(200);
    expect(evicts).toEqual([`v1:coord:group:${GROUP}`]);
  });
});

describe('GET /api/realtime/connect (the realtime Worker)', () => {
  const realtimeEnv = (overrides: Record<string, unknown> = {}) => ({
    CHAT_HUB_TICKET_SECRET: SECRET, CHAT_HUB_EPOCH: '1', CHAT_HUB_JURISDICTION: '',
    CHAT_SHARD: { idFromName: (n: string) => n, get: (n: string) => ({ fetch: vi.fn(async (_url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      return new Response(JSON.stringify({ object: n, user: h['x-chat-user'], channel: h['x-chat-channel'], shard: h['x-chat-shard'], upgrade: h.Upgrade, hub: h['x-chat-hub'] }), { status: 101 });
    }) }) },
    ...overrides,
  }) as unknown as RealtimeEnv;
  const upgrade = (protocols: string | null) => new Request('https://immitrip.com/api/realtime/connect', { headers: { Upgrade: 'websocket', Connection: 'Upgrade', ...(protocols ? { 'Sec-WebSocket-Protocol': protocols } : {}) } });

  it('verifies the ticket from the subprotocol list and forwards the upgrade to the object the ticket names, with the identity in headers', async () => {
    const ticket = await mintTicket({ v: 1, aud: 'chat-ws', sub: USER, ch: `group:${GROUP}`, s: 3, n: 8, epoch: '1', iat: Math.floor(NOW / 1000), exp: Math.floor(NOW / 1000) + 900, dual: false }, SECRET);
    const response = await handleConnect(upgrade(`himmih.chat.v1, t.${ticket}`), realtimeEnv(), () => NOW);
    expect(response.status).toBe(101);
    expect(await response.json()).toEqual({ object: `v1:group:${GROUP}:3`, user: USER, channel: `group:${GROUP}`, shard: '3', upgrade: 'websocket', hub: 'worker' });
  });

  it('refuses a missing upgrade, a missing or bad ticket, and a ticket from another epoch', async () => {
    const ticket = await mintTicket({ v: 1, aud: 'chat-ws', sub: USER, ch: `group:${GROUP}`, s: 0, n: 1, epoch: '1', iat: Math.floor(NOW / 1000), exp: Math.floor(NOW / 1000) + 900, dual: false }, SECRET);
    expect((await handleConnect(new Request('https://immitrip.com/api/realtime/connect'), realtimeEnv(), () => NOW)).status).toBe(426);
    expect((await handleConnect(upgrade(null), realtimeEnv(), () => NOW)).status).toBe(400);
    expect((await handleConnect(upgrade('himmih.chat.v1'), realtimeEnv(), () => NOW)).status).toBe(400);
    expect((await handleConnect(upgrade(`himmih.chat.v1, t.${ticket}x`), realtimeEnv(), () => NOW)).status).toBe(401);
    expect((await handleConnect(upgrade(`himmih.chat.v1, t.${ticket}`), realtimeEnv({ CHAT_HUB_EPOCH: '2' }), () => NOW)).status).toBe(401);
    expect((await handleConnect(upgrade(`himmih.chat.v1, t.${ticket}`), realtimeEnv(), () => NOW + 901_000)).status).toBe(401);
  });
});
