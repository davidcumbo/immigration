import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openConversationChannel, TICKET_RENEW_LEAD_MS, channelFor, type TransportDeps, type TransportHandlers } from './transport';
import type { ClientFrame, ServerFrame, ChatMessageEvent } from './protocol';
import type { ChatTicketResponse } from '../socialApi';
import type { HubSocketOptions } from './hubClient';

/**
 * The transport against a fake socket factory and fake ticket/history routes, on fake timers.
 * What is pinned: hub vs legacy from the ticket answer; hello/since; dedupe; batch and catchup;
 * the 2 s gap tolerance → sync → history; renewal before expiry; reconnects with jitter and the
 * close codes that must NOT reconnect; rebalance; close() stops everything.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VIEWER = uuid(2);
const GROUP = uuid(1);
const CHANNEL = `group:${GROUP}`;
const T0 = Date.parse('2026-10-07T12:00:00Z');

class FakeSocket {
  sent: ClientFrame[] = [];
  closed: { code: number; reason: string } | null = null;
  isOpen = false;
  constructor(public readonly options: HubSocketOptions) {}
  openNow() { this.isOpen = true; this.options.onOpen(); }
  frame(frame: ServerFrame) { this.options.onFrame(frame); }
  dropWith(code: number) { this.isOpen = false; this.options.onClose(code, ''); }
}

const ticket = (overrides: Partial<ChatTicketResponse> = {}): ChatTicketResponse => ({
  ticket: 'tkt.sig', subprotocol: 'himmih.chat.v1', connectPath: '/api/realtime/connect', channel: CHANNEL,
  shard: { index: 0, count: 1 }, expiresAt: Date.now() + 900_000, dual: false, heartbeatMs: 25_000, ...overrides,
});

const event = (seq: number, conv = CHANNEL, id = uuid(1000 + seq)): ChatMessageEvent => ({
  t: 'msg', v: 1, conv, table: 'messages', seq, id, at: '2026-10-07T12:00:00Z', from: { id: uuid(7), name: 'Ana' }, to: null, topic: null, kind: 'text', body: `m${seq}`, media: null, reply: null,
});

function harness(answer: ChatTicketResponse | 'off' | Array<ChatTicketResponse | 'off'>) {
  const answers = Array.isArray(answer) ? [...answer] : [answer];
  const sockets: FakeSocket[] = [];
  const modes: string[] = [];
  const events: ChatMessageEvent[] = [];
  const history: Array<{ ticket: string; params: unknown }> = [];
  let historyEvents: ChatMessageEvent[] = [];
  const deps: TransportDeps = {
    fetchTicket: vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0])),
    fetchHistory: vi.fn(async (t: string, params: unknown) => { history.push({ ticket: t, params }); return { events: historyEvents, complete: true }; }),
    openSocket: (options) => {
      const socket = new FakeSocket(options);
      sockets.push(socket);
      return { send: (frame) => { socket.sent.push(frame); }, close: (code = 1000, reason = '') => { socket.isOpen = false; socket.closed = { code, reason }; }, get open() { return socket.isOpen; } };
    },
    socketUrl: (connectPath) => `wss://immitrip.com${connectPath}`,
    deviceId: () => uuid(500),
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (timer) => clearTimeout(timer),
    random: () => 0.5,
  };
  const resyncs: number[] = [];
  const handlers: TransportHandlers = {
    onMode: (mode) => { modes.push(mode); },
    onEvent: (e) => { events.push(e); },
    onTopics: vi.fn(),
    onDelete: vi.fn(),
    onResync: () => { resyncs.push(1); },
  };
  const open = (since?: Record<string, number>) => openConversationChannel({ kind: 'group', groupId: GROUP, viewerId: VIEWER }, handlers, deps, { since });
  return { sockets, modes, events, history, resyncs, deps, handlers, open, setHistory: (list: ChatMessageEvent[]) => { historyEvents = list; } };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('openConversationChannel', () => {
  it('404 HUB_OFF (or any failure to get a ticket) means legacy, and no socket is opened', async () => {
    const h = harness('off');
    const handle = h.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.modes).toEqual(['legacy']);
    expect(h.sockets).toHaveLength(0);
    expect(handle.mode).toBe('legacy');
    expect(channelFor({ kind: 'inbox', userId: VIEWER.toUpperCase() })).toBe(`user:${VIEWER}`);
  });

  it('a ticket opens the socket with the ticket and device in the subprotocols (not the URL) and says hello with the known positions', async () => {
    const h = harness(ticket());
    h.open({ [CHANNEL]: 41 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.modes).toEqual(['hub']);
    expect(h.sockets).toHaveLength(1);
    const socket = h.sockets[0];
    expect(socket.options.url).toBe('wss://immitrip.com/api/realtime/connect');
    expect(socket.options.ticket).toBe('tkt.sig');
    expect(socket.options.deviceId).toBe(uuid(500));
    expect(socket.options.url).not.toContain('tkt');
    socket.openNow();
    expect(socket.sent).toEqual([{ t: 'hello', v: 1, since: { [CHANNEL]: 41 } }]);
    const dual = harness(ticket({ dual: true }));
    dual.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(dual.modes).toEqual(['dual']);
  });

  it('delivers msg, batch and catchup frames once each, in arrival order', async () => {
    const h = harness(ticket());
    h.open();
    await vi.advanceTimersByTimeAsync(0);
    const socket = h.sockets[0];
    socket.openNow();
    socket.frame(event(1));
    socket.frame(event(1)); // the sender's echo / dual delivery
    socket.frame({ t: 'batch', events: [event(2), event(3)] });
    socket.frame({ t: 'catchup', conv: CHANNEL, from: 3, to: 5, events: [event(4), event(5)], complete: true });
    expect(h.events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it('tolerates a reorder for two seconds, then asks the shard to sync; a gap frame is repaired from history', async () => {
    const h = harness(ticket());
    h.open();
    await vi.advanceTimersByTimeAsync(0);
    const socket = h.sockets[0];
    socket.openNow();
    socket.sent.length = 0;
    socket.frame(event(1));
    socket.frame(event(3)); // 2 is late
    await vi.advanceTimersByTimeAsync(1_000);
    socket.frame(event(2)); // arrived inside the tolerance
    await vi.advanceTimersByTimeAsync(2_000);
    expect(socket.sent).toEqual([]); // no sync: the hole closed itself
    expect(h.events.map((e) => e.seq)).toEqual([1, 3, 2]);

    socket.frame(event(6)); // 4 and 5 missing
    await vi.advanceTimersByTimeAsync(2_000);
    expect(socket.sent).toEqual([{ t: 'sync', conv: CHANNEL, after: 3 }]);

    // The shard no longer holds them: a gap frame → one history read, filtered to the range.
    h.setHistory([event(5), event(4)]);
    socket.frame({ t: 'gap', conv: CHANNEL, from: 3, to: 5 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.history).toEqual([{ ticket: 'tkt.sig', params: { channel: CHANNEL, after: 3, until: 5, other: undefined } }]);
    expect(h.events.map((e) => e.seq)).toEqual([1, 3, 2, 6, 5, 4]);
  });

  it('hello heads ahead of what the client holds are treated as a gap after the tolerance', async () => {
    const h = harness(ticket());
    h.open({ [CHANNEL]: 10 });
    await vi.advanceTimersByTimeAsync(0);
    const socket = h.sockets[0];
    socket.openNow();
    socket.sent.length = 0;
    socket.frame({ t: 'hello', v: 1, shard: [0, 1], heads: { [CHANNEL]: 12 }, ttl: 900, now: T0 });
    expect(socket.sent).toEqual([{ t: 'sync', conv: CHANNEL, after: 10 }]); // the shard will replay or declare a gap
  });

  it('a fresh socket adopts the room head and does not walk the history', async () => {
    const h = harness(ticket());
    const handle = h.open();
    await vi.advanceTimersByTimeAsync(0);
    const socket = h.sockets[0];
    socket.openNow();
    socket.frame({ t: 'hello', v: 1, shard: [0, 1], heads: { [CHANNEL]: 10_000 }, ttl: 900, now: T0 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(socket.sent.filter((frame) => frame.t === 'sync')).toEqual([]);
    expect(h.history).toEqual([]);
    expect(h.events).toEqual([]);
    expect(handle.since()).toEqual({ [CHANNEL]: 10_000 });
  });

  it('a hole wider than one screen asks the page to re-read the newest page', async () => {
    const h = harness(ticket());
    h.open({ [CHANNEL]: 10 });
    await vi.advanceTimersByTimeAsync(0);
    const socket = h.sockets[0];
    socket.openNow();
    socket.frame({ t: 'gap', conv: CHANNEL, from: 10, to: 10_000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.history).toEqual([]);
    expect(h.events).toEqual([]);
    expect(h.resyncs).toEqual([1]);
  });

  it('renews the ticket three minutes before it expires and reconnects on the new one', async () => {
    const h = harness([ticket({ expiresAt: T0 + 600_000 }), ticket({ ticket: 'renewed.sig', expiresAt: T0 + 1_500_000 })]);
    h.open();
    await vi.advanceTimersByTimeAsync(0);
    h.sockets[0].openNow();
    await vi.advanceTimersByTimeAsync(600_000 - TICKET_RENEW_LEAD_MS - 1);
    expect(h.deps.fetchTicket).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(h.deps.fetchTicket).toHaveBeenCalledTimes(2);
    expect(h.sockets).toHaveLength(2);
    expect(h.sockets[1].options.ticket).toBe('renewed.sig');
    expect(h.sockets[0].closed?.code).toBe(1000);
  });

  it('reconnects with jitter on an abnormal close (same ticket), re-tickets on 4401, never on 4403, falls back on 4010', async () => {
    const h = harness(ticket());
    const handle = h.open();
    await vi.advanceTimersByTimeAsync(0);
    h.sockets[0].openNow();
    h.sockets[0].dropWith(1006);
    await vi.advanceTimersByTimeAsync(999);
    expect(h.sockets).toHaveLength(1); // the floor of the reconnect policy is 1 s
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.sockets).toHaveLength(2);
    expect(h.deps.fetchTicket).toHaveBeenCalledTimes(1); // the same ticket, still good

    h.sockets[1].openNow();
    h.sockets[1].dropWith(4401);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.deps.fetchTicket).toHaveBeenCalledTimes(2);
    expect(h.sockets).toHaveLength(3);

    h.sockets[2].openNow();
    h.sockets[2].dropWith(4403);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.sockets).toHaveLength(3); // revoked: stays closed

    const fallback = harness(ticket());
    fallback.open();
    await vi.advanceTimersByTimeAsync(0);
    fallback.sockets[0].openNow();
    fallback.sockets[0].dropWith(4010);
    await vi.advanceTimersByTimeAsync(0);
    expect(fallback.modes).toEqual(['hub', 'legacy']);
    expect(handle.since()).toEqual({});
  });

  it('a bye with fallback switches to legacy; a rebalance re-tickets after the delay the shard chose', async () => {
    const h = harness(ticket());
    h.open();
    await vi.advanceTimersByTimeAsync(0);
    h.sockets[0].openNow();
    h.sockets[0].frame({ t: 'rebalance', count: 4, inMs: 5_000 });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(h.deps.fetchTicket).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(h.deps.fetchTicket).toHaveBeenCalledTimes(2);
    h.sockets[1].openNow();
    h.sockets[1].frame({ t: 'bye', code: 4010, reason: 'hub_off', fallback: true });
    expect(h.modes).toEqual(['hub', 'legacy']);
  });

  it('a re-ticket answered HUB_OFF switches to legacy; close() closes the socket and stops every timer', async () => {
    const h = harness([ticket({ expiresAt: T0 + 600_000 }), 'off']);
    const handle = h.open();
    await vi.advanceTimersByTimeAsync(0);
    h.sockets[0].openNow();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(h.modes).toEqual(['hub', 'legacy']);
    expect(h.sockets[0].closed).not.toBeNull();

    const other = harness(ticket());
    const second = other.open();
    await vi.advanceTimersByTimeAsync(0);
    other.sockets[0].openNow();
    second.close();
    expect(other.sockets[0].closed?.code).toBe(1000);
    other.sockets[0].dropWith(1006);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(other.sockets).toHaveLength(1); // closed: nothing reconnects
    expect(handle.mode).toBe('legacy');
  });
});
