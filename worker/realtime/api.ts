/**
 * The chat hub's HTTP routes in the MAIN Worker: tickets, history, revocation.
 *
 *   POST /api/realtime/ticket   { channel }  →  a signed ticket for one channel and shard
 *   GET  /api/realtime/history  ?channel&after&until[&other]  →  the frames a client missed
 *   POST /api/realtime/revoke   { userId?, channel? }  →  close that account's sockets
 *
 * WHO MAY LISTEN is decided here, once per ticket (CHAT_TICKET_TTL_SECONDS, default 15 min):
 *   - the rollout switch (CHAT_HUB on, the account inside CHAT_HUB_PERCENT or staff while
 *     CHAT_HUB_STAFF_FIRST, the kind inside CHAT_HUB_KINDS) — otherwise 404 HUB_OFF, the
 *     client's signal to keep today's Supabase Realtime channel;
 *   - a group channel: ONE indexed point read as the user (group_members for this group and
 *     this account), remembered in isolate memory for five minutes — never in KV, never
 *     negatively; a mailbox: the account's own id, no read at all.
 * The shard then honours only what this Worker signed; it never sees the Supabase JWT.
 *
 * HISTORY reads are the repair path for a gap the shard's memory no longer covers. A group
 * page up to a head sequence is identical for every member (membership-gated policy, anonymous
 * authors masked by the RPC) and is cached per (group, until) so a room's reconnect wave after
 * an outage is ONE database read; the response then keeps only the topics that member can see.
 * A pair thread is read uncached, as the user. Both require the ticket that proves membership,
 * besides the session.
 */

import { cacheGetOrSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import { TTL } from '../cache/ttl';
import { inRollout, parseRolloutPercent } from '../platform/rollout';
import { callUserRpc, callUserSelect } from '../supabaseRpc';
import { CHANNEL_RE, CHAT_HUB_SUBPROTOCOL, UUID_RE, type ChatMessageEvent, type ChatTable } from '../../src/lib/chatHub/protocol';
import { shardNamespace } from './coordinator';
import { chatEventFromRow, chatHubMode, roomPlan, type PublishEnv } from './publish';
import { coordinatorObjectName, shardIndexFor, shardObjectName } from './routing';
import { HUB_HEADER } from './shard';
import { mintTicket, ticketEpoch, ticketSecrets, TICKET_DEFAULT_TTL_SECONDS, verifyTicket, type TicketClaims } from './ticket';

export const CHAT_TICKET_ROUTE = '/api/realtime/ticket';
export const CHAT_HISTORY_ROUTE = '/api/realtime/history';
export const CHAT_REVOKE_ROUTE = '/api/realtime/revoke';
export const CHAT_CONNECT_ROUTE = '/api/realtime/connect';
const ROLLOUT_FEATURE = 'chat-hub';
/** Rows per history page — the RPCs' own ceiling is 100. */
export const HISTORY_PAGE_SIZE = 50;
/** How long one isolate remembers a confirmed membership. Never negative, never in KV. */
const MEMBERSHIP_MEMO_MS = 5 * 60_000;
export const TICKET_RATE = { windowSeconds: 600, max: 30 } as const;
export const HISTORY_RATE = { windowSeconds: 60, max: 60 } as const;
/** The client pings this often while visible; the runtime answers without waking the shard. */
export const HEARTBEAT_MS = 25_000;

export type ChatKind = 'group' | 'inbox';

export interface ChatHubEnv extends PublishEnv {
  SUPABASE_SERVICE_ROLE_KEY?: string;
  CHAT_HUB_PERCENT?: string;
  /** Comma-separated: "group", "inbox". */
  CHAT_HUB_KINDS?: string;
  /** "true": staff (messages permission / admin) are served whatever the percentage. */
  CHAT_HUB_STAFF_FIRST?: string;
  /** "true": tickets ask the client to keep the legacy transport too and report what each delivered. */
  CHAT_HUB_DUAL?: string;
  CHAT_HUB_EPOCH?: string;
  CHAT_TICKET_TTL_SECONDS?: string;
  CHAT_HUB_TICKET_SECRET?: string;
  CHAT_HUB_TICKET_SECRET_PREVIOUS?: string;
}

export interface ChatHubDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string | null): Promise<string | null>;
  readBoundedJson<T>(request: Request, maxBytes: number): Promise<T>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  /** The strongly consistent per-account limiter (RateLimiter Durable Object); false = refuse. */
  allowRateLimit(userId: string, bucket: string, windowSeconds: number, max: number): Promise<boolean>;
  /** is_admin() or worker_has_permission('messages'), as the caller. */
  isStaff(token: string): Promise<boolean>;
  now?: () => number;
}

export function chatHubKinds(env: Pick<ChatHubEnv, 'CHAT_HUB_KINDS'>): Set<ChatKind> {
  const kinds = new Set<ChatKind>();
  for (const raw of (env.CHAT_HUB_KINDS ?? 'group').split(',')) {
    const kind = raw.trim().toLowerCase();
    if (kind === 'group' || kind === 'inbox') kinds.add(kind);
  }
  return kinds;
}

/** Whether this account gets a ticket for this kind of channel right now. */
export function chatHubServes(env: ChatHubEnv, userId: string, kind: ChatKind, staff: boolean): boolean {
  if (chatHubMode(env) !== 'on') return false;
  if (ticketSecrets(env).length === 0) return false;
  if (!chatHubKinds(env).has(kind)) return false;
  if (staff && (env.CHAT_HUB_STAFF_FIRST ?? 'true').trim().toLowerCase() === 'true') return true;
  return inRollout(ROLLOUT_FEATURE, userId, parseRolloutPercent(env.CHAT_HUB_PERCENT, 0));
}

const membershipMemo = new Map<string, number>();
/** Test-only. */
export function resetChatHubMemo(): void { membershipMemo.clear(); }

/** ONE indexed point read as the user; a confirmed membership is remembered per isolate. */
async function isMember(env: ChatHubEnv, token: string, userId: string, groupId: string, now: number): Promise<boolean> {
  const key = `${groupId}:${userId}`;
  const seen = membershipMemo.get(key);
  if (seen !== undefined && now - seen < MEMBERSHIP_MEMO_MS) return true;
  const result = await callUserSelect(`group_members?group_id=eq.${groupId}&user_id=eq.${userId}&select=group_id&limit=1`, token, env).catch(() => null);
  const member = Boolean(result?.ok && Array.isArray(result.data) && result.data.length === 1);
  if (member) membershipMemo.set(key, now);
  return member;
}

const HUB_OFF = { error: 'Realtime hub is not enabled.', code: 'HUB_OFF' };

export async function handleChatTicket(request: Request, env: ChatHubEnv, deps: ChatHubDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const now = (deps.now ?? Date.now)();

  let body: { channel?: unknown };
  try {
    body = await deps.readBoundedJson<{ channel?: unknown }>(request, 512);
  } catch (error) {
    return deps.json({ error: error instanceof RangeError ? 'Request body too large.' : 'Invalid request body.', code: 'INVALID_INPUT' }, error instanceof RangeError ? 413 : 400);
  }
  const channel = typeof body?.channel === 'string' ? body.channel.toLowerCase() : '';
  if (!CHANNEL_RE.test(channel)) return deps.json({ error: 'Invalid channel.', code: 'INVALID_INPUT' }, 400);
  const kind: ChatKind = channel.startsWith('group:') ? 'group' : 'inbox';
  const subject = channel.slice(channel.indexOf(':') + 1);
  // A mailbox is the account's own; nobody else's can be named.
  if (kind === 'inbox' && subject !== userId.toLowerCase()) return deps.json({ error: 'Not your mailbox.', code: 'FORBIDDEN' }, 403);

  const staffFirst = (env.CHAT_HUB_STAFF_FIRST ?? 'true').trim().toLowerCase() === 'true';
  const staff = staffFirst && chatHubMode(env) === 'on' ? await deps.isStaff(token).catch(() => false) : false;
  if (!chatHubServes(env, userId, kind, staff)) return deps.json(HUB_OFF, 404);

  // Fail-closed: a limiter that cannot answer refuses (tickets are cheap to retry).
  if (!(await deps.allowRateLimit(userId, 'chat-ticket', TICKET_RATE.windowSeconds, TICKET_RATE.max).catch(() => false))) {
    return deps.json({ error: 'Too many tickets. Please slow down.', code: 'RATE_LIMITED', retryAfterSeconds: TICKET_RATE.windowSeconds }, 429, { 'Retry-After': String(TICKET_RATE.windowSeconds) });
  }
  if (kind === 'group' && !(await isMember(env, token, userId, subject, now))) {
    return deps.json({ error: 'You are not a member of this group.', code: 'FORBIDDEN' }, 403);
  }

  const plan = await roomPlan(env, channel, now);
  const index = shardIndexFor(channel, userId, plan.count);
  const ttl = Math.min(3_600, Math.max(60, Number(env.CHAT_TICKET_TTL_SECONDS) || TICKET_DEFAULT_TTL_SECONDS));
  const iat = Math.floor(now / 1000);
  const claims: TicketClaims = {
    v: 1, aud: 'chat-ws', sub: userId.toLowerCase(), ch: channel, s: index, n: plan.count, epoch: ticketEpoch(env), iat, exp: iat + ttl,
    dual: (env.CHAT_HUB_DUAL ?? 'false').trim().toLowerCase() === 'true',
  };
  const ticket = await mintTicket(claims, ticketSecrets(env)[0]);
  return deps.json({
    ticket, subprotocol: CHAT_HUB_SUBPROTOCOL, connectPath: CHAT_CONNECT_ROUTE, channel,
    shard: { index, count: plan.count }, expiresAt: claims.exp * 1000, dual: claims.dual, heartbeatMs: HEARTBEAT_MS,
  }, 200);
}

/** The ticket a history or revoke call carries (x-chat-ticket), verified and matched to the session. */
async function ticketFor(request: Request, env: ChatHubEnv, userId: string, now: number): Promise<TicketClaims | null> {
  const claims = await verifyTicket(request.headers.get('x-chat-ticket'), ticketSecrets(env), Math.floor(now / 1000), ticketEpoch(env));
  return claims && claims.sub === userId.toLowerCase() ? claims : null;
}

const isRecordList = (value: unknown): value is Record<string, unknown>[] => Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
const seqParam = (raw: string | null, fallback: number | null): number | null | undefined => {
  if (raw === null || raw === '') return fallback;
  if (!/^\d{1,15}$/.test(raw)) return undefined;
  return Number(raw);
};

export async function handleChatHistory(request: Request, env: ChatHubEnv, deps: ChatHubDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const now = (deps.now ?? Date.now)();
  const claims = await ticketFor(request, env, userId, now);
  if (!claims) return deps.json({ error: 'A valid ticket is required.', code: 'UNAUTHORIZED' }, 401);

  const url = new URL(request.url);
  const channel = (url.searchParams.get('channel') ?? '').toLowerCase();
  if (channel !== claims.ch) return deps.json({ error: 'Channel does not match the ticket.', code: 'FORBIDDEN' }, 403);
  const after = seqParam(url.searchParams.get('after'), 0);
  const until = seqParam(url.searchParams.get('until'), null);
  if (after === undefined || until === undefined || (until !== null && until <= after!)) return deps.json({ error: 'Invalid range.', code: 'INVALID_INPUT' }, 400);

  if (!(await deps.allowRateLimit(userId, 'chat-history', HISTORY_RATE.windowSeconds, HISTORY_RATE.max).catch(() => false))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED', retryAfterSeconds: HISTORY_RATE.windowSeconds }, 429, { 'Retry-After': String(HISTORY_RATE.windowSeconds) });
  }

  if (channel.startsWith('group:')) {
    const groupId = channel.slice('group:'.length);
    const args = { p_group_id: groupId, p_after: 0, p_until: until, p_limit: HISTORY_PAGE_SIZE };
    // The room page is identical for every member. A removed member must not fill
    // that shared page from their own filtered read, so production loads it with
    // the room function. Without the service key (tests), the caller read stays
    // uncached and already follows that caller's row rules.
    const loadRoom = async () => {
      const key = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!key) throw new Error('chat_group_messages_room');
      const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/chat_group_messages_room`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          apikey: key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(args),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok || !isRecordList(data)) throw new Error('chat_group_messages_room');
      return data;
    };
    const loadCaller = async () => {
      const result = await callUserRpc('chat_group_messages_after', args, token, env);
      if (!result.ok || !isRecordList(result.data)) throw new Error('chat_group_messages_after');
      return result.data;
    };
    let rows: Record<string, unknown>[];
    try {
      if (env.SUPABASE_SERVICE_ROLE_KEY) {
        rows = until !== null
          ? await cacheGetOrSet(env, { key: cacheKeys.chatCatchup(groupId, until), ttlSeconds: TTL.CHAT_CATCHUP, resource: 'chat_catchup', load: loadRoom, validate: isRecordList })
          : await loadRoom();
      } else {
        rows = await loadCaller();
      }
    } catch {
      return deps.json({ error: 'History is temporarily unavailable.', code: 'SERVER_ERROR', retryAfterSeconds: 15 }, 503, { 'Retry-After': '15' });
    }
    const visible = await callUserSelect(
      `group_topics?group_id=eq.${groupId}&select=id`,
      token,
      env,
    ).catch(() => null);
    if (!visible?.ok || !Array.isArray(visible.data)) {
      return deps.json({ error: 'History is temporarily unavailable.', code: 'SERVER_ERROR', retryAfterSeconds: 15 }, 503, { 'Retry-After': '15' });
    }
    const topicIds = new Set(
      visible.data
        .map((row) => (row && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string' ? (row as { id: string }).id : null))
        .filter((id): id is string => Boolean(id)),
    );
    const seen = rows.filter((row) => {
      const topic = row.topic_id;
      return topic == null || topic === '' || (typeof topic === 'string' && topicIds.has(topic));
    });
    const events = seen
      .map((row) => chatEventFromRow('messages', row, { groupId }))
      .filter((event): event is ChatMessageEvent => event !== null && event.seq > after!);
    return deps.json({ events, complete: rows.length < HISTORY_PAGE_SIZE }, 200);
  }

  // A mailbox: the thread with one other account, read as the user, never shared-cached.
  const other = (url.searchParams.get('other') ?? '').toLowerCase();
  if (!UUID_RE.test(other)) return deps.json({ error: 'Invalid other.', code: 'INVALID_INPUT' }, 400);
  const result = await callUserRpc('chat_pair_messages_after', { p_other: other, p_after: after, p_until: until, p_limit: HISTORY_PAGE_SIZE }, token, env).catch(() => null);
  if (!result?.ok || !isRecordList(result.data)) {
    return deps.json({ error: 'History is temporarily unavailable.', code: 'SERVER_ERROR', retryAfterSeconds: 15 }, 503, { 'Retry-After': '15' });
  }
  const events = result.data
    .map((row) => chatEventFromRow((row.table === 'admin_user_messages' ? 'admin_user_messages' : 'direct_messages') as ChatTable, row))
    .filter((event): event is ChatMessageEvent => event !== null);
  return deps.json({ events, complete: result.data.length < HISTORY_PAGE_SIZE }, 200);
}

export async function handleChatRevoke(request: Request, env: ChatHubEnv, deps: ChatHubDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  let body: { userId?: unknown; channel?: unknown };
  try {
    body = await deps.readBoundedJson<{ userId?: unknown; channel?: unknown }>(request, 512);
  } catch (error) {
    return deps.json({ error: error instanceof RangeError ? 'Request body too large.' : 'Invalid request body.', code: 'INVALID_INPUT' }, error instanceof RangeError ? 413 : 400);
  }
  const target = typeof body?.userId === 'string' && UUID_RE.test(body.userId) ? body.userId.toLowerCase() : userId.toLowerCase();
  const channel = typeof body?.channel === 'string' ? body.channel.toLowerCase() : null;
  if (channel !== null && !/^group:[0-9a-f-]{36}$/.test(channel)) return deps.json({ error: 'Invalid channel.', code: 'INVALID_INPUT' }, 400);
  if (target !== userId.toLowerCase() && !(await deps.isStaff(token).catch(() => false))) return deps.json({ error: 'Not allowed.', code: 'FORBIDDEN' }, 403);

  const ns = shardNamespace(env);
  if (!ns) return deps.json({ error: 'Hub unavailable.', code: 'SERVER_ERROR' }, 503, { 'Retry-After': '30' });
  const calls: Promise<unknown>[] = [];
  const headers = (ch: string, index?: number) => ({ 'Content-Type': 'application/json', [HUB_HEADER]: 'worker', 'x-chat-channel': ch, ...(index === undefined ? {} : { 'x-chat-shard': String(index) }) });
  if (channel && env.CHAT_COORDINATOR) {
    calls.push(env.CHAT_COORDINATOR.get(env.CHAT_COORDINATOR.idFromName(coordinatorObjectName(channel))).fetch('https://chat-coordinator.internal/evict', {
      method: 'POST', headers: headers(channel), body: JSON.stringify({ user: target }), signal: AbortSignal.timeout(2_000),
    }));
  }
  if (!channel) {
    const mailbox = `user:${target}`;
    calls.push(ns.get(ns.idFromName(shardObjectName(mailbox, 0))).fetch('https://chat-shard.internal/evict', {
      method: 'POST', headers: headers(mailbox, 0), body: JSON.stringify({ user: target }), signal: AbortSignal.timeout(2_000),
    }));
  }
  await Promise.allSettled(calls);
  return deps.json({ revoked: true, user: target, channel }, 200);
}
