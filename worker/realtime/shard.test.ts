import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * ChatShard against a fake DurableObjectState: an in-memory SQLite stand-in (just the two
 * tables the shard uses), hibernation-style socket bookkeeping, and fake WebSocketPairs whose
 * server side records what it was sent. What is pinned: ownership, identity from headers only,
 * dedupe, durable heads, replay from the ring vs a gap, batching under load, eviction, caps.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const GROUP = `group:${uuid(1)}`;

class FakeSocket {
  sent: string[] = [];
  closed: { code: number; reason: string } | null = null;
  attachment: unknown = null;
  bufferedAmount = 0;
  send(frame: string) { if (this.closed) throw new Error('closed'); this.sent.push(frame); }
  close(code: number, reason: string) { this.closed = { code, reason }; }
  serializeAttachment(value: unknown) { this.attachment = value; }
  deserializeAttachment() { return this.attachment; }
  frames() { return this.sent.map((f) => JSON.parse(f)); }
}

class FakeSql {
  meta = new Map<string, string>();
  heads = new Map<string, { seq: number; message_id: string | null; at: number }>();
  exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
    const q = query.replace(/\s+/g, ' ').trim();
    let rows: unknown[] = [];
    if (q.startsWith('CREATE TABLE')) rows = [];
    else if (q.startsWith("SELECT value FROM meta WHERE key = 'owner'")) rows = this.meta.has('owner') ? [{ value: this.meta.get('owner') }] : [];
    else if (q.startsWith("INSERT OR IGNORE INTO meta (key, value) VALUES ('owner', ?)")) { if (!this.meta.has('owner')) this.meta.set('owner', String(params[0])); }
    else if (q.startsWith('SELECT seq FROM heads WHERE conv = ?')) { const h = this.heads.get(String(params[0])); rows = h ? [{ seq: h.seq }] : []; }
    else if (q.startsWith('SELECT conv, seq FROM heads')) rows = Array.from(this.heads, ([conv, h]) => ({ conv, seq: h.seq }));
    else if (q.startsWith('INSERT INTO heads')) {
      const [conv, seq, id, at] = params as [string, number, string, number];
      const current = this.heads.get(conv);
      this.heads.set(conv, { seq: Math.max(current?.seq ?? 0, seq), message_id: !current || seq > current.seq ? id : current.message_id, at });
    } else if (q.startsWith('SELECT COUNT(*) AS n FROM heads')) rows = [{ n: this.heads.size }];
    else throw new Error(`unexpected sql: ${q}`);
    return { toArray: () => rows as T[] };
  }
}

function fakeState() {
  const sockets: Array<{ ws: FakeSocket; tags: string[] }> = [];
  const sql = new FakeSql();
  const state = {
    storage: { sql },
    setWebSocketAutoResponse: vi.fn(),
    acceptWebSocket: (ws: FakeSocket, tags: string[]) => { sockets.push({ ws, tags }); },
    getWebSockets: (tag?: string) => sockets.filter((s) => !s.ws.closed && (tag === undefined || s.tags.includes(tag))).map((s) => s.ws),
  };
  return { state: state as unknown as DurableObjectState, sql, sockets };
}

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

/** WebSocketPair / WebSocketRequestResponsePair as the Workers runtime provides them. */
beforeEach(() => {
  vi.stubGlobal('Response', UpgradeFriendlyResponse);
  vi.stubGlobal('WebSocketPair', class { 0 = new FakeSocket(); 1 = new FakeSocket(); });
  vi.stubGlobal('WebSocketRequestResponsePair', class { constructor(public request: string, public response: string) {} });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const NOW = Date.parse('2026-10-07T12:00:00Z');
let clock = NOW;

async function shard(env: Record<string, string> = {}) {
  const { ChatShard } = await import('./shard');
  const fake = fakeState();
  const object = new ChatShard(fake.state, env, () => clock);
  return { object, ...fake };
}

const headers = (extra: Record<string, string> = {}, channel = GROUP, index = 0) => ({ 'x-chat-hub': 'worker', 'x-chat-channel': channel, 'x-chat-shard': String(index), ...extra });
const connect = (user: string, extra: Record<string, string> = {}, channel = GROUP, index = 0) =>
  new Request('https://chat-shard.internal/connect', { headers: headers({ Upgrade: 'websocket', 'x-chat-user': user, 'x-chat-exp': String(Math.floor(clock / 1000) + 900), ...extra }, channel, index) });
const publish = (events: unknown[], channel = GROUP, index = 0) =>
  new Request('https://chat-shard.internal/publish', { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }, channel, index), body: JSON.stringify({ events }) });
const event = (seq: number, overrides: Record<string, unknown> = {}) => ({
  t: 'msg', v: 1, conv: GROUP, table: 'messages', seq, id: uuid(1000 + seq), at: '2026-10-07T12:00:00Z', from: { id: uuid(7), name: 'Ana' }, to: null, topic: null, kind: 'text', body: `m${seq}`, media: null, reply: null, ...overrides,
});
/** The server-side socket the last connect accepted. */
const lastServer = (sockets: Array<{ ws: FakeSocket }>) => sockets[sockets.length - 1].ws;

describe('ChatShard', () => {
  beforeEach(() => { clock = NOW; });

  it('refuses anything not from the Worker, and pins itself to the first channel/index it serves', async () => {
    const { object } = await shard();
    expect((await object.fetch(new Request('https://chat-shard.internal/stats'))).status).toBe(403);
    expect((await object.fetch(new Request('https://chat-shard.internal/stats', { headers: headers() }))).status).toBe(200);
    expect((await object.fetch(new Request('https://chat-shard.internal/stats', { headers: headers({}, `group:${uuid(2)}`) }))).status).toBe(403);
    expect((await object.fetch(new Request('https://chat-shard.internal/stats', { headers: headers({}, GROUP, 1) }))).status).toBe(403);
  });

  it('accepts a socket only with the Worker-set identity headers, answers 101 with the subprotocol and a connection count', async () => {
    const { object, state } = await shard();
    const response = await object.fetch(connect(uuid(7)));
    expect(response.status).toBe(101);
    expect(response.headers.get('Sec-WebSocket-Protocol')).toBe('himmih.chat.v1');
    expect(response.headers.get('x-chat-connections')).toBe('1');
    expect((state as unknown as { setWebSocketAutoResponse: ReturnType<typeof vi.fn> }).setWebSocketAutoResponse).toHaveBeenCalled(); // ping → pong without waking
    expect((await object.fetch(new Request('https://chat-shard.internal/connect', { headers: headers({ 'x-chat-user': uuid(7), 'x-chat-exp': '9999999999' }) }))).status).toBe(426);
    expect((await object.fetch(connect('someone'))).status).toBe(403);
    expect((await object.fetch(connect(uuid(7), { 'x-chat-exp': String(Math.floor(clock / 1000) - 1) }))).status).toBe(403);
  });

  it('publishes to every socket, dedupes a retried event, and advances the durable head', async () => {
    const { object, sockets, sql } = await shard();
    await object.fetch(connect(uuid(7)));
    await object.fetch(connect(uuid(8)));
    const first = await object.fetch(publish([event(1), event(2)]));
    expect(await first.json()).toMatchObject({ delivered: 2, connections: 2 });
    const again = await object.fetch(publish([event(2), event(3)]));
    expect(await again.json()).toMatchObject({ delivered: 1 });
    for (const { ws } of sockets) expect(ws.frames().map((f: { seq: number }) => f.seq)).toEqual([1, 2, 3]);
    expect(sql.heads.get(GROUP)).toMatchObject({ seq: 3, message_id: uuid(1003) });
    expect((await (await object.fetch(new Request('https://chat-shard.internal/heads', { headers: headers() }))).json())).toEqual({ heads: { [GROUP]: 3 } });
  });

  it('hello: a client that missed nothing gets heads only; a covered gap is replayed from the ring; an uncovered one is a gap frame', async () => {
    const { object, sockets } = await shard({ CHAT_HUB_RING: '16' });
    await object.fetch(connect(uuid(7)));
    const ws = lastServer(sockets);
    for (let seq = 1; seq <= 5; seq += 1) await object.fetch(publish([event(seq)]));
    ws.sent.length = 0;

    await object.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ t: 'hello', v: 1, since: { [GROUP]: 5 } }));
    expect(ws.frames()).toEqual([expect.objectContaining({ t: 'hello', heads: { [GROUP]: 5 } })]);
    ws.sent.length = 0;

    await object.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ t: 'hello', v: 1, since: { [GROUP]: 2 } }));
    const [, catchup] = ws.frames();
    expect(catchup).toMatchObject({ t: 'catchup', conv: GROUP, from: 2, to: 5, complete: true });
    expect(catchup.events.map((e: { seq: number }) => e.seq)).toEqual([3, 4, 5]);
    ws.sent.length = 0;

    // The ring holds 16 frames: push the head far past it and ask from the very start.
    for (let seq = 6; seq <= 40; seq += 1) await object.fetch(publish([event(seq)]));
    ws.sent.length = 0;
    await object.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ t: 'sync', conv: GROUP, after: 0 }));
    expect(ws.frames()).toEqual([{ t: 'gap', conv: GROUP, from: 0, to: 40 }]);
  });

  it('a sync is rate-limited per socket, and any other frame closes the socket (no write authority)', async () => {
    const { object, sockets } = await shard();
    await object.fetch(connect(uuid(7)));
    const ws = lastServer(sockets);
    await object.fetch(publish([event(1)]));
    ws.sent.length = 0;
    await object.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ t: 'sync', conv: GROUP, after: 0 }));
    await object.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ t: 'sync', conv: GROUP, after: 0 }));
    expect(ws.frames()).toHaveLength(1); // the second, 0 ms later, is ignored
    await object.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ t: 'send', body: 'hi' }));
    expect(ws.closed).toEqual({ code: 1008, reason: 'bad_frame' });
    const { object: object2, sockets: sockets2 } = await shard();
    await object2.fetch(connect(uuid(7)));
    await object2.webSocketMessage(lastServer(sockets2) as unknown as WebSocket, 'x'.repeat(3_000));
    expect(lastServer(sockets2).closed?.code).toBe(1009);
  });

  it('coalesces frames into batches when a room is hot, and delivers them within the window', async () => {
    const { object, sockets } = await shard();
    await object.fetch(connect(uuid(7)));
    const ws = lastServer(sockets);
    // 25 events in the same second: the first 20 go out one by one, the rest are batched.
    for (let seq = 1; seq <= 25; seq += 1) await object.fetch(publish([event(seq)]));
    expect(ws.frames().filter((f: { t: string }) => f.t === 'msg')).toHaveLength(20);
    object.flushNow();
    const batch = ws.frames().find((f: { t: string }) => f.t === 'batch');
    expect(batch.events.map((e: { seq: number }) => e.seq)).toEqual([21, 22, 23, 24, 25]);
  });

  it('closes expired sockets lazily, evicts an account on request, replaces a device and caps sockets per account', async () => {
    const { object, sockets } = await shard();
    await object.fetch(connect(uuid(7), { 'x-chat-exp': String(Math.floor(clock / 1000) + 5) }));
    const expiring = lastServer(sockets);
    clock += 10_000;
    await object.fetch(publish([event(1)]));
    expect(expiring.closed?.code).toBe(4401);
    expect(expiring.sent, 'frames the expiring socket received').toContain(JSON.stringify({ t: 'bye', code: 4401, reason: 'ticket_expired' }));

    await object.fetch(connect(uuid(8), { 'x-chat-device': uuid(500) }));
    const old = lastServer(sockets);
    await object.fetch(connect(uuid(8), { 'x-chat-device': uuid(500) }));
    expect(old.closed?.code).toBe(4409);

    for (let i = 0; i < 5; i += 1) await object.fetch(connect(uuid(9)));
    const mine = sockets.filter((s) => s.tags.includes(`u:${uuid(9)}`));
    expect(mine.filter((s) => !s.ws.closed)).toHaveLength(4);

    expect(mine.filter((s) => s.ws.closed?.code === 4409)).toHaveLength(1); // the oldest, replaced by the fifth

    const evicted = await object.fetch(new Request('https://chat-shard.internal/evict', { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ user: uuid(9) }) }));
    expect(await evicted.json()).toEqual({ closed: 4 });
    expect(mine.filter((s) => s.ws.closed?.code === 4403)).toHaveLength(4);
  });

  it('refuses a socket beyond the hard cap with a retry hint, and tells only moved sockets to rebalance', async () => {
    const { object, sockets } = await shard({ CHAT_HUB_SHARD_HARD_MAX: '10' });
    for (let i = 0; i < 10; i += 1) await object.fetch(connect(uuid(20 + i)));
    const full = await object.fetch(connect(uuid(99)));
    expect(full.status).toBe(503);
    expect(await full.json()).toMatchObject({ error: 'shard_full', retryAfterMs: expect.any(Number) });

    const { shardIndexFor } = await import('./routing');
    const response = await object.fetch(new Request('https://chat-shard.internal/rebalance', { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ count: 4 }) }));
    const moving = Array.from({ length: 10 }, (_u, i) => uuid(20 + i)).filter((u) => shardIndexFor(GROUP, u, 4) !== 0).length;
    expect(await response.json()).toEqual({ moved: moving });
    expect(sockets.filter((s) => s.ws.frames().some((f: { t: string }) => f.t === 'rebalance'))).toHaveLength(moving);
  });
});
