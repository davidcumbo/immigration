/**
 * ChatShard — one Durable Object holding the WebSockets of (a slice of) one channel.
 *
 * Addressed as `v1:<channel>:<index>` in the EU jurisdiction (worker/realtime/routing.ts). A
 * group room is spread over 1 … N shards; a person's mailbox (`user:<id>`) is one shard.
 *
 * WHAT IT HOLDS
 *   durable (SQLite)   meta(owner, schema)        the channel/index it was first used for; any
 *                                                 other caller is refused (AiAssistant's pin rule)
 *                      heads(conv, seq, id, at)   the newest sequence seen per conversation — the
 *                                                 one fact that makes a reconnect read-free: a
 *                                                 client whose `since` equals the head missed
 *                                                 nothing, whatever happened while it was away
 *   memory only        ring per conversation      the last CHAT_HUB_RING frames, replayed on
 *                                                 `hello`/`sync` when they cover the gap; lost on
 *                                                 hibernation (then the client reads the gap
 *                                                 from /api/realtime/history — one cached read
 *                                                 per room, not one per member)
 *                      recent ids                 dedupe for a retried publish
 *   never              message bodies at rest, the Supabase JWT, anything about who may write
 *
 * HIBERNATION. Sockets are accepted with the Hibernation API; `ping` is answered by the runtime
 * (setWebSocketAutoResponse) without waking the object; there are no alarms and no timers in the
 * idle path, so a shard with quiet sockets costs nothing. The only timer is the 100 ms batching
 * window while a hot room publishes faster than BATCH_ABOVE_EVENTS_PER_S.
 *
 * TRUST. Every request must come from one of the two Workers (header x-chat-hub: worker; the
 * objects are reachable only through their bindings). Identity arrives in headers the Worker set
 * after verifying the ticket (x-chat-user, x-chat-exp); the shard adds nothing to it and reads no
 * database. Sockets whose ticket expired are closed lazily (4401) on the next fan-out or frame.
 */

import {
  CHAT_HUB_SUBPROTOCOL, CLOSE, CONVERSATION_RE, CLIENT_FRAME_MAX_BYTES, SYNC_MIN_INTERVAL_MS, isChatMessageEvent, parseClientFrame,
  type ByeFrame, type CatchupFrame, type ChatMessageEvent, type GapFrame, type HelloFrame, type RebalanceFrame, type ServerFrame,
} from '../../src/lib/chatHub/protocol';
import { shardIndexFor } from './routing';
import { readBoundedJson } from './body';

export interface ShardEnv {
  /** Sockets a shard refuses beyond (1013 + retryAfterMs). */
  CHAT_HUB_SHARD_HARD_MAX?: string;
  /** Frames kept in memory per conversation. */
  CHAT_HUB_RING?: string;
}

export const SHARD_HARD_MAX_DEFAULT = 6_000;
export const RING_DEFAULT = 512;
/** Sockets one account may hold on one shard; the oldest is closed beyond it. */
export const SOCKETS_PER_USER = 4;
/** Above this many events per second in a room the shard coalesces frames into batches. */
export const BATCH_ABOVE_EVENTS_PER_S = 20;
export const BATCH_WINDOW_MS = 100;
/** A socket that cannot drain this much is closed; it reconnects and syncs. */
export const MAX_BUFFERED_BYTES = 1_000_000;
export const PUBLISH_MAX_BYTES = 16 * 1024;
/** How long a message id is remembered for dedupe. */
const DEDUPE_HORIZON_MS = 10 * 60_000;
export const HUB_HEADER = 'x-chat-hub';

interface Attachment {
  u: string;
  exp: number;
  dev: string | null;
  /** ms of the last `sync` frame, for its rate limit. */
  ls?: number;
}

interface RingEntry { seq: number; frame: string }

const reply = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function positiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export class ChatShard implements DurableObject {
  private schemaReady = false;
  private owner: string | null = null;
  private readonly ring = new Map<string, RingEntry[]>();
  private readonly seen = new Map<string, number>();
  /** Events in the current second, for the batching decision. */
  private rateWindow = { second: 0, count: 0 };
  private pending: ChatMessageEvent[] = [];
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly hardMax: number;
  private readonly ringSize: number;

  constructor(private readonly state: DurableObjectState, env: ShardEnv, private readonly now: () => number = Date.now) {
    this.hardMax = positiveInt(env?.CHAT_HUB_SHARD_HARD_MAX, SHARD_HARD_MAX_DEFAULT, 10, 32_000);
    this.ringSize = positiveInt(env?.CHAT_HUB_RING, RING_DEFAULT, 16, 4_096);
    // Heartbeats are answered by the runtime: the object is not woken, nothing is billed.
    this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ── Schema and ownership ────────────────────────────────────────────────────────────────

  private ensureSchema(): void {
    if (this.schemaReady) return;
    this.state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS heads (conv TEXT PRIMARY KEY, seq INTEGER NOT NULL, message_id TEXT, at INTEGER NOT NULL);
    `);
    const row = this.state.storage.sql.exec<{ value: string }>(`SELECT value FROM meta WHERE key = 'owner'`).toArray()[0];
    this.owner = row?.value ?? null;
    this.schemaReady = true;
  }

  /** The first caller names the channel/index this object serves; everyone else must match. */
  private claimOwner(channel: string, index: number): boolean {
    const key = `${channel}:${index}`;
    if (this.owner === null) {
      this.state.storage.sql.exec(`INSERT OR IGNORE INTO meta (key, value) VALUES ('owner', ?)`, key);
      this.owner = key;
      return true;
    }
    return this.owner === key;
  }

  private headOf(conv: string): number {
    const row = this.state.storage.sql.exec<{ seq: number }>(`SELECT seq FROM heads WHERE conv = ?`, conv).toArray()[0];
    return row?.seq ?? 0;
  }

  private allHeads(): Record<string, number> {
    const heads: Record<string, number> = {};
    for (const row of this.state.storage.sql.exec<{ conv: string; seq: number }>(`SELECT conv, seq FROM heads`).toArray()) heads[row.conv] = row.seq;
    return heads;
  }

  private advanceHead(event: ChatMessageEvent): void {
    this.state.storage.sql.exec(
      `INSERT INTO heads (conv, seq, message_id, at) VALUES (?, ?, ?, ?)
       ON CONFLICT(conv) DO UPDATE SET seq = MAX(heads.seq, excluded.seq), message_id = CASE WHEN excluded.seq > heads.seq THEN excluded.message_id ELSE heads.message_id END, at = excluded.at`,
      event.conv, event.seq, event.id, this.now(),
    );
  }

  // ── HTTP (from the Workers only) ────────────────────────────────────────────────────────

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get(HUB_HEADER) !== 'worker') return reply({ error: 'forbidden' }, 403);
    const channel = (request.headers.get('x-chat-channel') ?? '').toLowerCase();
    const index = Number(request.headers.get('x-chat-shard') ?? '0');
    if (!/^(group|user):[0-9a-f-]{36}$/.test(channel) || !Number.isInteger(index) || index < 0) return reply({ error: 'bad_channel' }, 400);

    this.ensureSchema();
    if (!this.claimOwner(channel, index)) {
      console.error(JSON.stringify({ msg: 'chat_shard_owner_mismatch' }));
      return reply({ error: 'forbidden' }, 403);
    }

    const url = new URL(request.url);
    switch (url.pathname) {
      case '/connect': return this.openSocket(request, index);
      case '/publish': return request.method === 'POST' ? this.publish(request) : reply({ error: 'method_not_allowed' }, 405);
      case '/evict': return request.method === 'POST' ? this.evict(request) : reply({ error: 'method_not_allowed' }, 405);
      case '/rebalance': return request.method === 'POST' ? this.rebalance(request, channel, index) : reply({ error: 'method_not_allowed' }, 405);
      case '/heads': return reply({ heads: this.allHeads() });
      case '/stats': return reply(this.stats());
      default: return reply({ error: 'not_found' }, 404);
    }
  }

  private stats() {
    const sockets = this.state.getWebSockets();
    return { connections: sockets.length, heads: this.state.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM heads`).toArray()[0]?.n ?? 0, rate: this.currentRate() };
  }

  private currentRate(): number {
    const second = Math.floor(this.now() / 1000);
    return this.rateWindow.second === second ? this.rateWindow.count : 0;
  }

  private openSocket(request: Request, index: number): Response {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reply({ error: 'upgrade_required' }, 426);
    const user = (request.headers.get('x-chat-user') ?? '').toLowerCase();
    const exp = Number(request.headers.get('x-chat-exp'));
    const device = request.headers.get('x-chat-device');
    if (!/^[0-9a-f-]{36}$/.test(user) || !Number.isFinite(exp) || exp * 1000 <= this.now()) return reply({ error: 'forbidden' }, 403);

    const sockets = this.state.getWebSockets();
    if (sockets.length >= this.hardMax) {
      // Full: the client waits a jittered while and asks for a fresh ticket (the coordinator
      // will have grown the room meanwhile).
      const retryAfterMs = 5_000 + Math.floor(Math.random() * 10_000);
      return reply({ error: 'shard_full', retryAfterMs }, 503, { 'Retry-After': String(Math.ceil(retryAfterMs / 1000)) });
    }
    // The same device again (a reconnect the old socket outlived): replace it.
    if (device) for (const ws of this.state.getWebSockets(`d:${device}`)) this.close(ws, CLOSE.REPLACED, 'replaced');
    // One account, a few tabs: beyond the cap the oldest goes.
    const mine = this.state.getWebSockets(`u:${user}`);
    for (const ws of mine.slice(0, Math.max(0, mine.length - (SOCKETS_PER_USER - 1)))) this.close(ws, CLOSE.REPLACED, 'too_many_sockets');

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    const tags = [`u:${user}`, ...(device ? [`d:${device}`] : [])];
    this.state.acceptWebSocket(server, tags);
    server.serializeAttachment({ u: user, exp, dev: device } satisfies Attachment);
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: {
        'Sec-WebSocket-Protocol': CHAT_HUB_SUBPROTOCOL,
        'x-chat-connections': String(sockets.length + 1),
        'x-chat-rate': String(this.currentRate()),
        'x-chat-shard': String(index),
      },
    });
  }

  private async publish(request: Request): Promise<Response> {
    const body = await readBoundedJson(request, PUBLISH_MAX_BYTES);
    const events = (body as { events?: unknown } | undefined)?.events;
    if (!Array.isArray(events) || events.length === 0 || events.length > 50) return reply({ error: 'invalid_body' }, 400);
    const now = this.now();
    this.forgetOldIds(now);
    let accepted = 0;
    for (const candidate of events) {
      if (!isChatMessageEvent(candidate)) continue;
      if (this.seen.has(candidate.id)) continue; // a retried publish
      this.seen.set(candidate.id, now);
      accepted += 1;
      this.advanceHead(candidate);
      this.remember(candidate);
      this.enqueue(candidate, now);
    }
    this.flushIfCalm(now);
    return reply({ delivered: accepted, connections: this.state.getWebSockets().length, rate: this.currentRate() });
  }

  private forgetOldIds(now: number): void {
    if (this.seen.size < 2_000) return;
    for (const [id, at] of this.seen) if (now - at > DEDUPE_HORIZON_MS) this.seen.delete(id);
  }

  private remember(event: ChatMessageEvent): void {
    const entries = this.ring.get(event.conv) ?? [];
    entries.push({ seq: event.seq, frame: JSON.stringify(event) });
    entries.sort((a, b) => a.seq - b.seq);
    if (entries.length > this.ringSize) entries.splice(0, entries.length - this.ringSize);
    this.ring.set(event.conv, entries);
  }

  /** Hot rooms coalesce: more than BATCH_ABOVE_EVENTS_PER_S in the current second → one frame per 100 ms. */
  private enqueue(event: ChatMessageEvent, now: number): void {
    const second = Math.floor(now / 1000);
    if (this.rateWindow.second !== second) this.rateWindow = { second, count: 0 };
    this.rateWindow.count += 1;
    this.pending.push(event);
  }

  private flushIfCalm(now: number): void {
    if (this.pending.length === 0) return;
    if (this.rateWindow.count <= BATCH_ABOVE_EVENTS_PER_S) {
      this.flush(now, false);
      return;
    }
    if (this.pendingTimer === null) {
      this.pendingTimer = setTimeout(() => { this.pendingTimer = null; this.flush(this.now(), true); }, BATCH_WINDOW_MS);
    }
  }

  /** Test-only: deliver whatever is batched now. */
  flushNow(): void {
    if (this.pendingTimer !== null) { clearTimeout(this.pendingTimer); this.pendingTimer = null; }
    this.flush(this.now(), true);
  }

  /** Calm: one frame per event. Coalescing (a hot room): one `batch` frame for the window. */
  private flush(now: number, batched: boolean): void {
    const events = this.pending;
    this.pending = [];
    if (events.length === 0) return;
    const frames = batched && events.length > 1 ? [JSON.stringify({ t: 'batch', events })] : events.map((event) => JSON.stringify(event));
    for (const ws of this.state.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (!attachment || attachment.exp * 1000 <= now) { this.close(ws, CLOSE.EXPIRED, 'ticket_expired'); continue; }
      for (const frame of frames) this.send(ws, frame);
    }
  }

  private send(ws: WebSocket, frame: string): void {
    try {
      // A socket that cannot drain is not worth waiting for: it reconnects and syncs.
      if ((ws as WebSocket & { bufferedAmount?: number }).bufferedAmount !== undefined && (ws as WebSocket & { bufferedAmount: number }).bufferedAmount > MAX_BUFFERED_BYTES) {
        this.close(ws, CLOSE.POLICY, 'slow_consumer');
        return;
      }
      ws.send(frame);
    } catch {
      // Closed under us; the runtime reports it through webSocketClose.
    }
  }

  private close(ws: WebSocket, code: number, reason: string, extra: Partial<ByeFrame> = {}): void {
    try {
      ws.send(JSON.stringify({ t: 'bye', code, reason, ...extra } satisfies ByeFrame));
    } catch { /* already gone */ }
    try {
      ws.close(code, reason);
    } catch { /* already gone */ }
  }

  private async evict(request: Request): Promise<Response> {
    const body = await readBoundedJson(request, 1_024) as { user?: unknown } | undefined;
    const user = typeof body?.user === 'string' ? body.user.toLowerCase() : null;
    if (!user || !/^[0-9a-f-]{36}$/.test(user)) return reply({ error: 'invalid_body' }, 400);
    const sockets = this.state.getWebSockets(`u:${user}`);
    for (const ws of sockets) this.close(ws, CLOSE.EVICTED, 'revoked');
    return reply({ closed: sockets.length });
  }

  /** The room grew: only sockets whose index changes are told to move, spread over a minute. */
  private async rebalance(request: Request, channel: string, index: number): Promise<Response> {
    const body = await readBoundedJson(request, 1_024) as { count?: unknown } | undefined;
    const count = typeof body?.count === 'number' ? body.count : NaN;
    if (!Number.isInteger(count) || count < 1) return reply({ error: 'invalid_body' }, 400);
    let moved = 0;
    for (const ws of this.state.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as Attachment | null;
      if (!attachment) continue;
      if (shardIndexFor(channel, attachment.u, count) !== index) {
        moved += 1;
        this.send(ws, JSON.stringify({ t: 'rebalance', count, inMs: Math.floor(Math.random() * 60_000) } satisfies RebalanceFrame));
      }
    }
    return reply({ moved });
  }

  // ── The socket protocol ─────────────────────────────────────────────────────────────────

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') { this.close(ws, CLOSE.POLICY, 'text_only'); return; }
    if (message.length > CLIENT_FRAME_MAX_BYTES) { this.close(ws, CLOSE.TOO_BIG, 'frame_too_big'); return; }
    const attachment = ws.deserializeAttachment() as Attachment | null;
    const now = this.now();
    if (!attachment || attachment.exp * 1000 <= now) { this.close(ws, CLOSE.EXPIRED, 'ticket_expired'); return; }
    const frame = parseClientFrame(message);
    if (!frame) { this.close(ws, CLOSE.POLICY, 'bad_frame'); return; }
    this.ensureSchema();

    if (frame.t === 'hello') {
      const heads = this.allHeads();
      const indexHeader = this.owner ? Number(this.owner.split(':').pop()) : 0;
      const hello: HelloFrame = { t: 'hello', v: 1, shard: [indexHeader, 0], heads, ttl: Math.max(0, attachment.exp - Math.floor(now / 1000)), now };
      this.send(ws, JSON.stringify(hello));
      for (const [conv, since] of Object.entries(frame.since)) this.replay(ws, conv, since, heads[conv] ?? 0);
      return;
    }
    // sync
    if (attachment.ls !== undefined && now - attachment.ls < SYNC_MIN_INTERVAL_MS) return; // too eager: ignored, not punished
    ws.serializeAttachment({ ...attachment, ls: now } satisfies Attachment);
    this.replay(ws, frame.conv, frame.after, this.headOf(frame.conv));
  }

  /** What the client missed in (since, head]: from the ring when it covers the range, else a gap to read. */
  private replay(ws: WebSocket, conv: string, since: number, head: number): void {
    if (!CONVERSATION_RE.test(conv) || head <= since) return;
    const entries = (this.ring.get(conv) ?? []).filter((entry) => entry.seq > since && entry.seq <= head);
    const covers = entries.length > 0 && entries[0].seq === since + 1 && entries.length === head - since;
    if (covers) {
      const frame: CatchupFrame = { t: 'catchup', conv, from: since, to: head, events: entries.map((entry) => JSON.parse(entry.frame) as ChatMessageEvent), complete: true };
      this.send(ws, JSON.stringify(frame));
    } else {
      this.send(ws, JSON.stringify({ t: 'gap', conv, from: since, to: head } satisfies GapFrame));
    }
  }

  async webSocketClose(): Promise<void> { /* the runtime has removed the socket */ }
  async webSocketError(): Promise<void> { /* likewise */ }

  /** Test-only: a frame the way a client would see it. */
  static parseServerFrame(text: string): ServerFrame | null {
    try {
      return JSON.parse(text) as ServerFrame;
    } catch {
      return null;
    }
  }
}
