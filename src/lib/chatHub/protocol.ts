/**
 * The chat hub's wire protocol — shared by the browser (src/lib/chatHub/) and the Workers
 * (worker/realtime/), like reconnectBackoff.ts is. Pure: types, validators, constants.
 *
 * A socket carries NO write authority: the client sends `ping` (answered by the runtime
 * without waking the object), one `hello` with the last sequence it holds per conversation,
 * and `sync` when it detects a gap. Messages are still sent over the three HTTP routes
 * (JWT, RLS, rate limits, compliance lock), and the Worker publishes what the database
 * accepted. Postgres stays the only source of truth; a frame is a notification with the
 * row's content riding along so a room of a thousand tabs does not become a thousand reads.
 */

export const CHAT_HUB_SUBPROTOCOL = 'himmih.chat.v1';
/** The ticket travels as a second subprotocol entry: `t.<ticket>` — never in the URL. */
export const TICKET_PROTOCOL_PREFIX = 't.';
/** An optional device tag (`d.<uuid>`) lets a reconnecting tab replace its own socket. */
export const DEVICE_PROTOCOL_PREFIX = 'd.';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const UUID_RE = new RegExp(`^${UUID}$`, 'i');
/** A channel a socket joins: a group room (sharded) or a person's mailbox (one object). */
export const CHANNEL_RE = new RegExp(`^(group|user):${UUID}$`, 'i');
/** A conversation key an event belongs to: a group, or an unordered pair of accounts. */
export const CONVERSATION_RE = new RegExp(`^(group:${UUID}|pair:${UUID}:${UUID})$`, 'i');

export type ChatTable = 'messages' | 'direct_messages' | 'admin_user_messages';
export const CHAT_TABLES: ReadonlySet<string> = new Set(['messages', 'direct_messages', 'admin_user_messages']);

export const EVENT_BODY_MAX_CHARS = 2_000;
export const CLIENT_FRAME_MAX_BYTES = 2_048;
export const HELLO_MAX_KEYS = 50;
/** Seconds a `sync` request must be apart on one socket. */
export const SYNC_MIN_INTERVAL_MS = 2_000;

/** One message, as the hub announces it. Built by the Worker from the inserted row, never from the client body. */
export interface ChatMessageEvent {
  t: 'msg';
  v: 1;
  conv: string;
  table: ChatTable;
  seq: number;
  id: string;
  at: string;
  /** The author — or `{ anon: true }` for an anonymous group message (no id anywhere in the frame). */
  from: { id: string; name: string | null } | { anon: true };
  /** Pair conversations: who the message is addressed to. */
  to: string | null;
  topic: string | null;
  kind: 'text' | 'image' | 'audio';
  body: string | null;
  /** The body was longer than EVENT_BODY_MAX_CHARS and was cut; the row has the rest. */
  trunc?: true;
  media: string | null;
  reply: string | null;
  biz?: string | null;
  acc?: string | null;
  story?: string | null;
  storyPreview?: string | null;
}

export interface HelloFrame { t: 'hello'; v: 1; shard: [number, number]; heads: Record<string, number>; ttl: number; now: number }
export interface BatchFrame { t: 'batch'; events: ChatMessageEvent[] }
/** The shard knows the head moved but no longer holds the frames: read them from /api/realtime/history. */
export interface GapFrame { t: 'gap'; conv: string; from: number; to: number }
/** The frames the shard still held for a `since`/`sync` range. */
export interface CatchupFrame { t: 'catchup'; conv: string; from: number; to: number; events: ChatMessageEvent[]; complete: boolean }
export interface RebalanceFrame { t: 'rebalance'; count: number; inMs: number }
export interface ByeFrame { t: 'bye'; code: number; reason: string; retryAfterMs?: number; fallback?: boolean }
export interface DeleteFrame { t: 'del'; conv: string; id: string }
export type ServerFrame = HelloFrame | ChatMessageEvent | BatchFrame | GapFrame | CatchupFrame | RebalanceFrame | ByeFrame | DeleteFrame;

export interface ClientHello { t: 'hello'; v: 1; since: Record<string, number> }
export interface ClientSync { t: 'sync'; conv: string; after: number }
export type ClientFrame = ClientHello | ClientSync;

/** WebSocket close codes the hub uses (4xxx are application codes). */
export const CLOSE = Object.freeze({
  /** The ticket expired or the epoch changed: get a new ticket. */
  EXPIRED: 4401,
  /** Membership or the account was revoked. */
  EVICTED: 4403,
  /** The same device opened a newer socket. */
  REPLACED: 4409,
  /** The hub is off for this account: use the legacy transport. */
  HUB_OFF: 4010,
  /** Standard "try again later": the shard is full (Retry-After in the bye frame). */
  SHARD_FULL: 1013,
  POLICY: 1008,
  TOO_BIG: 1009,
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isSeq = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;

/** Parses one client frame; anything unexpected is null (the shard closes the socket on null). */
export function parseClientFrame(text: string): ClientFrame | null {
  if (typeof text !== 'string' || text.length > CLIENT_FRAME_MAX_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.t === 'hello') {
    if (parsed.v !== 1 || !isRecord(parsed.since)) return null;
    const entries = Object.entries(parsed.since);
    if (entries.length > HELLO_MAX_KEYS) return null;
    const since: Record<string, number> = {};
    for (const [conv, seq] of entries) {
      if (!CONVERSATION_RE.test(conv) || !isSeq(seq)) return null;
      since[conv.toLowerCase()] = seq;
    }
    return { t: 'hello', v: 1, since };
  }
  if (parsed.t === 'sync') {
    if (typeof parsed.conv !== 'string' || !CONVERSATION_RE.test(parsed.conv) || !isSeq(parsed.after)) return null;
    return { t: 'sync', conv: parsed.conv.toLowerCase(), after: parsed.after };
  }
  return null;
}

export function isChatMessageEvent(value: unknown): value is ChatMessageEvent {
  if (!isRecord(value)) return false;
  if (value.t !== 'msg' || value.v !== 1) return false;
  if (typeof value.conv !== 'string' || !CONVERSATION_RE.test(value.conv)) return false;
  if (typeof value.table !== 'string' || !CHAT_TABLES.has(value.table)) return false;
  if (!isSeq(value.seq) || value.seq < 1) return false;
  if (typeof value.id !== 'string' || !UUID_RE.test(value.id)) return false;
  if (typeof value.at !== 'string' || value.at.length > 40) return false;
  if (!isRecord(value.from)) return false;
  const from = value.from as Record<string, unknown>;
  if (from.anon !== true && (typeof from.id !== 'string' || !UUID_RE.test(from.id) || (from.name !== null && typeof from.name !== 'string'))) return false;
  if (value.to !== null && (typeof value.to !== 'string' || !UUID_RE.test(value.to))) return false;
  if (value.topic !== null && (typeof value.topic !== 'string' || !UUID_RE.test(value.topic))) return false;
  if (value.kind !== 'text' && value.kind !== 'image' && value.kind !== 'audio') return false;
  if (value.body !== null && (typeof value.body !== 'string' || value.body.length > EVENT_BODY_MAX_CHARS)) return false;
  if (value.media !== null && typeof value.media !== 'string') return false;
  if (value.reply !== null && (typeof value.reply !== 'string' || !UUID_RE.test(value.reply))) return false;
  return true;
}

/** The conversation key of a group room / an unordered pair of accounts. */
export function groupConversation(groupId: string): string {
  return `group:${groupId.toLowerCase()}`;
}
export function pairConversation(a: string, b: string): string {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()].sort();
  return `pair:${x}:${y}`;
}

/** Splits the `Sec-WebSocket-Protocol` list the browser sent. */
export function parseSubprotocols(header: string | null): { hub: boolean; ticket: string | null; device: string | null } {
  const entries = (header ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);
  const ticket = entries.find((entry) => entry.startsWith(TICKET_PROTOCOL_PREFIX))?.slice(TICKET_PROTOCOL_PREFIX.length) ?? null;
  const device = entries.find((entry) => entry.startsWith(DEVICE_PROTOCOL_PREFIX))?.slice(DEVICE_PROTOCOL_PREFIX.length) ?? null;
  return { hub: entries.includes(CHAT_HUB_SUBPROTOCOL), ticket, device: device && UUID_RE.test(device) ? device.toLowerCase() : null };
}
