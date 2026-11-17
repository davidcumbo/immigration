/**
 * One conversation's live transport: the chat hub when the server offers it, today's Supabase
 * Realtime channel otherwise — decided by the ticket route's answer, never by a deploy.
 *
 *   POST /api/realtime/ticket  200 {ticket, dual}  →  hub  (dual: the page ALSO opens its legacy
 *                                                     channel and both feed the same reducer —
 *                                                     dedupe by id absorbs the double delivery)
 *                              404 HUB_OFF / 403 / 5xx / network  →  legacy
 *
 * On the hub path the page receives events exactly as it received Realtime rows; this module
 * owns the socket's life: hello with the last sequences, frames → events, batch/catchup replay,
 * gap repair (2 s tolerance → `sync` → history read), ticket renewal before expiry, reconnect
 * with jitter (src/lib/reconnectBackoff.ts), rebalance moves, revocation, and `bye` with a
 * fallback to legacy (4010) — all without a database read unless a gap really exists.
 *
 * It never sends content: messages still go through the HTTP routes.
 */

import { fullJitter, jitterAbove, REALTIME_RECONNECT_POLICY, type RandomSource } from '../reconnectBackoff';
import { realtimeApi, WorkerApiError, type ChatTicketResponse } from '../socialApi';
import { openHubSocket, type HubSocket } from './hubClient';
import { platformSocketUrl } from '../platform';
import { CHANNEL_RE, CLOSE, isChatMessageEvent, type ChatMessageEvent, type ServerFrame } from './protocol';
import { GAP_TOLERANCE_MS, GapWatch, SequenceLedger } from './sequence';

export type ConversationTarget =
  | { kind: 'group'; groupId: string; viewerId: string }
  | { kind: 'inbox'; userId: string };

export type TransportMode = 'hub' | 'dual' | 'legacy';

export interface TransportHandlers {
  /** Called once the decision is known. 'legacy' or 'dual': the page opens its Supabase channel. */
  onMode(mode: TransportMode): void;
  onEvent(event: ChatMessageEvent): void;
  onDelete?(conv: string, id: string): void;
  /**
   * The missed range is wider than one screen. The page re-reads its newest
   * page from the table instead of painting every missed message.
   */
  onResync?(): void;
  onTopics?(): void;
}

export interface TransportDeps {
  fetchTicket(channel: string): Promise<ChatTicketResponse | 'off'>;
  fetchHistory(ticket: string, params: { channel: string; after: number; until: number; other?: string }): Promise<{ events: ChatMessageEvent[]; complete: boolean }>;
  openSocket: typeof openHubSocket;
  socketUrl(connectPath: string): string;
  deviceId(): string | null;
  now(): number;
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(timer: ReturnType<typeof setTimeout>): void;
  random: RandomSource;
}

export interface ConversationChannelHandle {
  close(): void;
  /** The mode decided so far ('legacy' while undecided and the ticket call failed). */
  readonly mode: TransportMode | null;
  /** The last sequence seen per conversation (for tests and for seeding a reopened page). */
  since(): Record<string, number>;
}

/** Renew this long before the ticket expires. */
export const TICKET_RENEW_LEAD_MS = 180_000;
/** A shard said "full": wait at least this long before trying again. */
const SHARD_FULL_MIN_MS = 5_000;
const DEVICE_KEY = 'himmih.chat.device';

export function channelFor(target: ConversationTarget): string {
  return target.kind === 'group' ? `group:${target.groupId.toLowerCase()}` : `user:${target.userId.toLowerCase()}`;
}

/** The ticket route's answer as a decision: a ticket, or 'off' (keep the legacy channel). */
async function fetchTicketDefault(channel: string): Promise<ChatTicketResponse | 'off'> {
  try {
    return await realtimeApi.ticket(channel);
  } catch (error) {
    // HUB_OFF (404), not a member (403), a Worker failure, no network: all mean "not the hub today".
    if (error instanceof WorkerApiError || error instanceof TypeError) return 'off';
    return 'off';
  }
}

function deviceIdDefault(): string | null {
  try {
    const existing = sessionStorage.getItem(DEVICE_KEY);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const fresh = crypto.randomUUID();
    sessionStorage.setItem(DEVICE_KEY, fresh);
    return fresh;
  } catch {
    return null;
  }
}

/** The page's own host on the web; the site's in the native app (src/lib/platform.ts). */
function socketUrlDefault(connectPath: string): string {
  return platformSocketUrl(connectPath);
}

export const defaultTransportDeps: TransportDeps = {
  fetchTicket: fetchTicketDefault,
  fetchHistory: (ticket, params) => realtimeApi.history(ticket, params),
  openSocket: openHubSocket,
  socketUrl: socketUrlDefault,
  deviceId: deviceIdDefault,
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (timer) => clearTimeout(timer),
  random: Math.random,
};

/**
 * Opens the live transport for one conversation. Returns at once; the mode is reported through
 * `handlers.onMode` as soon as the ticket route answers.
 */
export function openConversationChannel(
  target: ConversationTarget,
  handlers: TransportHandlers,
  deps: TransportDeps = defaultTransportDeps,
  options: { since?: Record<string, number> } = {},
): ConversationChannelHandle {
  const channel = channelFor(target);
  const ledger = new SequenceLedger();
  for (const [conv, last] of Object.entries(options.since ?? {})) ledger.seed(conv, last);
  const gaps = new GapWatch();
  const viewerId = target.kind === 'group' ? target.viewerId.toLowerCase() : target.userId.toLowerCase();

  let mode: TransportMode | null = null;
  let closed = false;
  let socket: HubSocket | null = null;
  let ticket: ChatTicketResponse | null = null;
  let attempt = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const later = (fn: () => void, ms: number) => {
    const timer = deps.setTimeout(() => { timers.delete(timer); if (!closed) fn(); }, ms);
    timers.add(timer);
    return timer;
  };
  const clearTimers = () => {
    for (const timer of timers) deps.clearTimeout(timer);
    timers.clear();
  };
  const decide = (next: TransportMode) => {
    if (mode === next) return;
    mode = next;
    handlers.onMode(next);
  };
  const stop = () => {
    clearTimers();
    const current = socket;
    socket = null;
    current?.close();
  };

  /** The other party of a pair conversation, from the viewer's side (for history reads). */
  const otherOf = (conv: string): string | undefined => {
    if (!conv.startsWith('pair:')) return undefined;
    const [, a, b] = conv.split(':');
    return a === viewerId ? b : a;
  };

  const deliver = (event: ChatMessageEvent) => {
    if (!isChatMessageEvent(event)) return;
    const cursor = ledger.cursor(event.conv);
    const result = cursor.accept(event.seq);
    if (result.duplicate) return;
    if (result.holeAfter !== undefined) {
      gaps.note(event.conv, deps.now());
      later(checkGaps, GAP_TOLERANCE_MS);
    } else {
      gaps.clear(event.conv);
    }
    handlers.onEvent(event);
  };

  /** A hole wider than this is a fresh screen, not a list to walk message by message. */
  const REPAIR_MAX_SPAN = 30;

  /** Holes older than the tolerance: ask the shard; it answers `catchup` (replay) or `gap` (read). */
  const checkGaps = () => {
    for (const conv of gaps.due(deps.now())) {
      const cursor = ledger.cursor(conv);
      if (cursor.missing().length === 0) { gaps.clear(conv); continue; }
      gaps.clear(conv);
      socket?.send({ t: 'sync', conv, after: cursor.last });
    }
  };

  const repair = async (conv: string, from: number, to: number) => {
    if (!ticket) return;
    const cursor = ledger.cursor(conv);
    if (to - from > REPAIR_MAX_SPAN) {
      cursor.caughtUpTo(to);
      gaps.clear(conv);
      handlers.onResync?.();
      return;
    }
    let after = Math.max(from, cursor.last);
    try {
      // Newest 50 at a time, until the range is covered; a page that is not complete means more.
      for (let pages = 0; pages < 20 && after < to; pages += 1) {
        const page = await deps.fetchHistory(ticket.ticket, { channel, after, until: to, other: otherOf(conv) });
        for (const event of page.events) {
          if (!isChatMessageEvent(event) || event.conv !== conv) continue;
          if (!cursor.accept(event.seq).duplicate) handlers.onEvent(event);
        }
        const lowest = page.events.reduce((min, event) => Math.min(min, event.seq), Number.POSITIVE_INFINITY);
        if (page.complete || !Number.isFinite(lowest)) break;
        to = lowest - 1;
      }
      cursor.caughtUpTo(Math.max(cursor.last, to));
      gaps.clear(conv);
    } catch {
      // Left for the next `sync`/`hello`: the head is still known, nothing is lost.
    }
  };

  const onFrame = (frame: ServerFrame) => {
    switch (frame.t) {
      case 'hello':
        attempt = 0;
        for (const [conv, head] of Object.entries(frame.heads ?? {})) {
          const cursor = ledger.cursor(conv);
          // Nothing on this socket yet. The page already drew the newest page
          // from the table, so the head is adopted instead of replaying every
          // sequence back to the first message.
          if (cursor.last === 0 && cursor.missing().length === 0) {
            cursor.caughtUpTo(head);
            continue;
          }
          if (cursor.headIs(head)) gaps.note(conv, deps.now() - GAP_TOLERANCE_MS);
        }
        // The shard replays or declares gaps itself for the `since` we sent; anything else it knows
        // about is repaired through the same path.
        checkGaps();
        return;
      case 'msg':
        deliver(frame);
        return;
      case 'batch':
        for (const event of frame.events ?? []) deliver(event);
        return;
      case 'catchup':
        for (const event of frame.events ?? []) deliver(event);
        if (frame.complete) ledger.cursor(frame.conv).caughtUpTo(frame.to);
        return;
      case 'gap':
        void repair(frame.conv, frame.from, frame.to);
        return;
      case 'del':
        handlers.onDelete?.(frame.conv, frame.id);
        return;
      case 'rebalance':
        // Move to the new shard: a fresh ticket names it. Spread as the shard asked.
        later(() => { void reticket(); }, Math.max(0, frame.inMs ?? 0));
        return;
      case 'bye':
        if (frame.code === CLOSE.HUB_OFF || frame.fallback) decide('legacy');
        return;
      default:
        return;
    }
  };

  const connect = () => {
    if (closed || !ticket) return;
    const current = ticket;
    const opened = deps.openSocket({
      url: deps.socketUrl(current.connectPath),
      ticket: current.ticket,
      deviceId: deps.deviceId(),
      heartbeatMs: current.heartbeatMs,
      onOpen: () => {
        opened.send({ t: 'hello', v: 1, since: ledger.since() });
      },
      onFrame,
      onClose: (code) => {
        if (socket === opened) socket = null;
        if (closed) return;
        if (code === CLOSE.EVICTED) { stop(); return; } // revoked: no reconnect
        if (code === CLOSE.HUB_OFF) { stop(); decide('legacy'); return; }
        if (code === CLOSE.REPLACED) return; // this tab opened a newer socket
        if (code === CLOSE.EXPIRED || code === CLOSE.SHARD_FULL) {
          const wait = code === CLOSE.SHARD_FULL ? jitterAbove(SHARD_FULL_MIN_MS, 60_000, 1, deps.random) : fullJitter(attempt += 1, REALTIME_RECONNECT_POLICY, deps.random);
          later(() => { void reticket(); }, wait);
          return;
        }
        // Anything else: reconnect with the same ticket if it is still good, spread out.
        later(() => { if (ticket && ticket.expiresAt - deps.now() > 30_000) connect(); else void reticket(); }, fullJitter(attempt += 1, REALTIME_RECONNECT_POLICY, deps.random));
      },
    });
    socket?.close();
    socket = opened;
    // Renew before the ticket expires; the new socket's hello resumes from the ledger.
    const renewIn = current.expiresAt - deps.now() - TICKET_RENEW_LEAD_MS;
    if (renewIn > 0) later(() => { void reticket(); }, renewIn);
  };

  const reticket = async () => {
    if (closed) return;
    const answer = await deps.fetchTicket(channel);
    if (closed) return;
    if (answer === 'off') {
      // Switched off meanwhile (or we lost membership): the page needs its legacy channel.
      stop();
      decide('legacy');
      return;
    }
    ticket = answer;
    decide(answer.dual ? 'dual' : 'hub');
    connect();
  };

  if (CHANNEL_RE.test(channel)) void reticket();
  else decide('legacy');

  return {
    get mode() { return mode; },
    since: () => ledger.since(),
    close() {
      closed = true;
      stop();
    },
  };
}
