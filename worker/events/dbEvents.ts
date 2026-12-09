/**
 * POST /api/internal/db-event — the database telling the edge that something changed.
 *
 *   Postgres trigger ─▶ pg_net ─▶ this route ─▶ forget the card, refresh the pool, queue the fan-out
 *
 * WHY. The browser writes posts straight to PostgREST, so the Worker never sees a post being
 * created, edited, approved or deleted; its caches learn by expiry (a hydrated card every
 * 2 h, a pool every 10 min or on the 5-minute cron). A webhook makes that prompt: the card is
 * forgotten the moment it changes, the pool is rebuilt within seconds (coalesced — see below),
 * and a newly approved post is fanned out to its author's followers' lists (Redis) by the
 * queue. This is the "fan-out on write" half of the pre-ranked feed; the aggregator reads what
 * it wrote (supabase/migrations/20261007121000 is the database half).
 *
 * TRUST. pg_net is an outbound HTTP client with no identity of its own, so the trigger signs
 * each call: `X-Himmih-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + body)>`
 * with a secret that lives in Supabase Vault (database side) and as DB_EVENT_SECRET (Worker
 * side). The route refuses: no secret configured (404 — the route does not exist), a bad or
 * missing signature (401), a timestamp more than five minutes away (replay), a body over
 * 16 KB (413), or a shape it does not know (400). It is exempt from bot defence (pg_net's user
 * agent is not a browser) and never requires a user session — the signature IS the caller.
 *
 * It does not trust the payload's content either: ids must be uuids, the table and operation
 * must be from a closed set, and nothing in the event is written anywhere except as a cache
 * key to forget, a pool name to refresh, or a queue message to fan out.
 *
 * NOT A STAMPEDE. A changed pool is never deleted from the cache here — at scale that would
 * send every colo's next request to the database at once. The pool is REFRESHED instead, by
 * the FeedPoolRefresher Durable Object (worker/feed/refresher.ts), which folds every request
 * inside a five-second window into one database call and one cache write.
 *
 * SESSION PULSE. The same route, the same signature, also carries `kind: "session_pulse"` events
 * (migration 20261015141000): the accounts whose unread/compliance flags may have changed, so
 * their cached pulse is dropped. Parsed and applied in worker/events/pulseEvents.ts.
 */

import { invalidatePost, type FeedPool, type LeavesEnv } from '../feed/leaves';
import { cacheKeys } from '../cache/keys';
import { applyAuthDenyEvent, isAuthDenyEventBody, parseAuthDenyEvent } from './authDenyEvents';
import { applyPulseEvent, isPulseEventBody, parsePulseEvent } from './pulseEvents';
import { applyPushEvent, isPushEventBody, parsePushEvent, type PushEventsDeps, type PushEventsEnv } from './pushEvents';
import {
  applyUnreadBumpEvent,
  isUnreadBumpEventBody,
  parseUnreadBumpEvent,
  type UnreadBumpQueueEnv,
} from './unreadBumpEvents';
export const DB_EVENT_ROUTE = '/api/internal/db-event';
export const DB_EVENT_MAX_BODY_BYTES = 16 * 1024;
/** How far a signed timestamp may be from now before the call is treated as a replay. */
export const DB_EVENT_MAX_SKEW_SECONDS = 300;
/** Vault / Worker secrets shorter than this are treated as unset. */
export const DB_EVENT_MIN_SECRET_LENGTH = 32;

/** Which shared pool each watched table feeds. A closed set: anything else is refused. */
const TABLE_POOL: Record<string, FeedPool> = { posts: 'posts', turismo_posts: 'stories' };
/** The status that makes a row visible in its pool (feed_pool_posts / feed_pool_stories). */
const VISIBLE_STATUS: Record<string, string> = { posts: 'approved', turismo_posts: 'ready' };
const OPS = new Set(['INSERT', 'UPDATE', 'DELETE']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DbEventTable = 'posts' | 'turismo_posts';

export interface DbEvent {
  table: DbEventTable;
  op: 'INSERT' | 'UPDATE' | 'DELETE';
  id: string;
  /** The account behind the row (posts.author_id / turismo_posts.user_id). */
  author_id: string | null;
  business_id: string | null;
  /** The row's status after the change (null for a delete). */
  status: string | null;
  /** The status before an update, when the trigger sent it. */
  previous_status: string | null;
  created_at: string | null;
}

export interface FeedEventV1 {
  v: 1;
  /** Post → following ZSET; story → stories tray ZSET (24h TTL). */
  kind: 'feed.post_published' | 'feed.story_published';
  id: string;
  /** Post id or story (turismo_posts) id. */
  post_id: string;
  author_id: string | null;
  business_id: string | null;
  published_at: string;
}

export interface DbEventsEnv extends LeavesEnv, PushEventsEnv, UnreadBumpQueueEnv {
  DB_EVENT_SECRET?: string;
  /** Producer binding for queue `himmih-feed-events` (fan-out on write). Optional. */
  FEED_QUEUE?: Queue<FeedEventV1>;
  /** The pool refresher Durable Object. Optional: without it pools refresh on the cron. */
  FEED_REFRESHER?: DurableObjectNamespace;
}

export interface DbEventsDeps {
  readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  now?: () => number;
  newId?: () => string;
  /**
   * ctx.waitUntil. A session-pulse event's deletes run a couple of seconds after the event (see
   * worker/events/pulseEvents.ts), so pg_net gets its answer at once and the work finishes after.
   * Without it (tests) the work is awaited before answering.
   */
  waitUntil?: (promise: Promise<unknown>) => void;
  /** Test seam for the pulse events' delay. */
  sleep?: (ms: number) => Promise<void>;
  /** How a `kind: "push"` event reaches the phones (worker/events/pushEvents.ts). Absent: acknowledged, not sent. */
  push?: PushEventsDeps;
}

// ── Signature ───────────────────────────────────────────────────────────────────────────────

export function parseSignatureHeader(header: string | null): { timestamp: number; signature: string } | null {
  if (!header || header.length > 200) return null;
  const parts: Record<string, string> = {};
  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    parts[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isInteger(timestamp) || typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return null;
  return { timestamp, signature: signature.toLowerCase() };
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True only for a signature made with the secret over `t.body`, inside the replay window. */
export async function verifyDbEventSignature(secret: string, header: string | null, body: string, nowSeconds: number): Promise<boolean> {
  const parsed = parseSignatureHeader(header);
  if (!parsed) return false;
  if (Math.abs(nowSeconds - parsed.timestamp) > DB_EVENT_MAX_SKEW_SECONDS) return false;
  const expected = await hmacHex(secret, `${parsed.timestamp}.${body}`);
  return timingSafeEqualHex(expected, parsed.signature);
}

/** Test helper and reference implementation of what the trigger computes. */
export async function signDbEvent(secret: string, body: string, timestampSeconds: number): Promise<string> {
  return `t=${timestampSeconds},v1=${await hmacHex(secret, `${timestampSeconds}.${body}`)}`;
}

// ── Payload ─────────────────────────────────────────────────────────────────────────────────

export function parseDbEvent(body: unknown): DbEvent | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const raw = body as Record<string, unknown>;
  // The trigger posts {table, op, record, old_record}; Supabase's own webhook shape
  // ({type, table, record, old_record}) is accepted too, so either sender works.
  const table = typeof raw.table === 'string' ? raw.table : null;
  const op = typeof raw.op === 'string' ? raw.op : typeof raw.type === 'string' ? raw.type : null;
  if (!table || !(table in TABLE_POOL) || !op || !OPS.has(op)) return null;
  const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
  const record = isRecord(raw.record) ? raw.record : isRecord(raw.new) ? raw.new : null;
  const old = isRecord(raw.old_record) ? raw.old_record : isRecord(raw.old) ? raw.old : null;
  if (op !== 'DELETE' && !record) return null;
  if (op === 'DELETE' && !old) return null;
  const uuidOrNull = (value: unknown) => (typeof value === 'string' && UUID_RE.test(value) ? value.toLowerCase() : null);
  const id = uuidOrNull(record?.id) ?? uuidOrNull(old?.id);
  if (!id) return null;
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : null);
  const authorKey = table === 'turismo_posts' ? 'user_id' : 'author_id';
  return {
    table: table as DbEventTable,
    op: op as DbEvent['op'],
    id,
    author_id: uuidOrNull(record?.[authorKey]) ?? uuidOrNull(old?.[authorKey]),
    business_id: table === 'posts' ? uuidOrNull(record?.business_id) ?? uuidOrNull(old?.business_id) : null,
    status: op === 'DELETE' ? null : text(record?.status, 32),
    previous_status: text(old?.status, 32),
    created_at: text(record?.created_at ?? old?.created_at, 40),
  };
}

export function isFeedEventV1(body: unknown): body is FeedEventV1 {
  if (!body || typeof body !== 'object') return false;
  const m = body as Record<string, unknown>;
  const uuidOrNull = (value: unknown) => value === null || (typeof value === 'string' && UUID_RE.test(value));
  return m.v === 1
    && (m.kind === 'feed.post_published' || m.kind === 'feed.story_published')
    && typeof m.id === 'string' && UUID_RE.test(m.id)
    && typeof m.post_id === 'string' && UUID_RE.test(m.post_id)
    && typeof m.published_at === 'string' && m.published_at.length <= 40
    && uuidOrNull(m.author_id) && uuidOrNull(m.business_id);
}

// ── Effects ─────────────────────────────────────────────────────────────────────────────────

export interface DbEventOutcome {
  /** Cache keys forgotten. */
  invalidated: string[];
  /** The pool whose refresh was requested, and whether the refresher took it. */
  refresh: { pool: FeedPool; status: 'scheduled' | 'unavailable' };
  /** Whether a fan-out message was queued. */
  queued: boolean;
}

/** Asks the refresher to rebuild one pool soon. Never throws: a missed refresh ages out. */
export async function scheduleFeedPoolRefresh(env: Pick<DbEventsEnv, 'FEED_REFRESHER'>, pool: FeedPool): Promise<boolean> {
  if (!env.FEED_REFRESHER) return false;
  try {
    const stub = env.FEED_REFRESHER.get(env.FEED_REFRESHER.idFromName('global'));
    const response = await stub.fetch(`https://feed-refresher.internal/schedule?pool=${pool}`, { method: 'POST' });
    return response.ok;
  } catch {
    return false;
  }
}

/** Becoming visible: approved on insert, or an update that was not visible before. */
export function becameVisible(event: DbEvent): boolean {
  const visible = VISIBLE_STATUS[event.table];
  if (event.status !== visible) return false;
  return event.op === 'INSERT' || (event.op === 'UPDATE' && event.previous_status !== visible);
}

export async function applyDbEvent(env: DbEventsEnv, event: DbEvent, deps: { now: () => number; newId: () => string }): Promise<DbEventOutcome> {
  const invalidated: string[] = [];
  // The card by id: edited, moderated or deleted — whatever it was, forget it. Stories carry
  // no per-card cache (the strip is drawn from the pool itself).
  if (event.table === 'posts') {
    await invalidatePost(env, event.id);
    invalidated.push(cacheKeys.feedPost(event.id));
  }

  const pool = TABLE_POOL[event.table];
  const scheduled = await scheduleFeedPoolRefresh(env, pool);

  let queued = false;
  if (becameVisible(event) && env.FEED_QUEUE && (event.table === 'posts' || event.table === 'turismo_posts')) {
    const message: FeedEventV1 = {
      v: 1,
      kind: event.table === 'turismo_posts' ? 'feed.story_published' : 'feed.post_published',
      id: deps.newId(),
      post_id: event.id,
      author_id: event.author_id,
      business_id: event.business_id,
      published_at: event.created_at ?? new Date(deps.now()).toISOString(),
    };
    try {
      await env.FEED_QUEUE.send(message, { contentType: 'json' });
      queued = true;
    } catch (error) {
      // The pool already carries the row; only the followers' instant lists miss it.
      console.error(JSON.stringify({ msg: 'feed_event_enqueue_failed', reason: (error as Error)?.name ?? 'unknown' }));
    }
  }
  return { invalidated, refresh: { pool, status: scheduled ? 'scheduled' : 'unavailable' }, queued };
}

// ── The route ───────────────────────────────────────────────────────────────────────────────

export async function handleDbEvent(request: Request, env: DbEventsEnv, deps: DbEventsDeps): Promise<Response> {
  const secret = env.DB_EVENT_SECRET;
  // Not configured: the route does not exist, as far as the internet is concerned.
  if (!secret || secret.length < DB_EVENT_MIN_SECRET_LENGTH) return deps.json({ error: 'Not found.' }, 404);

  let raw: Uint8Array;
  try {
    raw = await deps.readBoundedBody(request, DB_EVENT_MAX_BODY_BYTES);
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    return deps.json({ error: tooLarge ? 'Request body too large.' : 'Invalid request body.' }, tooLarge ? 413 : 400);
  }
  const body = new TextDecoder().decode(raw);
  const nowSeconds = Math.floor((deps.now ?? Date.now)() / 1000);
  if (!(await verifyDbEventSignature(secret, request.headers.get('X-Himmih-Signature'), body, nowSeconds))) {
    return deps.json({ error: 'Invalid signature.' }, 401);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return deps.json({ error: 'Invalid request body.' }, 400);
  }

  // A new unread notification row (worker/events/unreadBumpEvents.ts): bump the precomputed
  // badge total on himmih-unread-counters. Ids only.
  if (isUnreadBumpEventBody(parsed)) {
    const bump = parseUnreadBumpEvent(parsed);
    if (!bump) return deps.json({ error: 'Unknown event.' }, 400);
    const work = applyUnreadBumpEvent(env, bump).then(
      (outcome) => console.log(JSON.stringify({ msg: 'db_event', kind: 'unread_bump', channel: bump.channel, ...outcome })),
      (error) => console.error(JSON.stringify({ msg: 'unread_bump_event_failed', reason: (error as Error)?.name ?? 'unknown' })),
    );
    if (deps.waitUntil) deps.waitUntil(work);
    else await work;
    return deps.json({ ok: true, kind: 'unread_bump', channel: bump.channel }, 200);
  }

  // A notification for a member who has the native app (worker/events/pushEvents.ts, migration
  // 20261105130000): sent through Firebase after the database has been answered. Counts only in
  // the log — never a title, a text or a token.
  if (isPushEventBody(parsed)) {
    const pushEvent = parsePushEvent(parsed);
    if (!pushEvent) return deps.json({ error: 'Unknown event.' }, 400);
    if (!deps.push) return deps.json({ ok: true, kind: 'push', devices: pushEvent.devices.length, skipped: 'no_sender' }, 200);
    const sender = deps.push;
    const work = applyPushEvent(env, pushEvent, sender).then(
      (outcome) => console.log(JSON.stringify({ msg: 'db_event', kind: 'push', devices: pushEvent.devices.length, ...outcome })),
      (error) => console.error(JSON.stringify({ msg: 'push_event_failed', reason: (error as Error)?.name ?? 'unknown' })),
    );
    if (deps.waitUntil) deps.waitUntil(work);
    else await work;
    return deps.json({ ok: true, kind: 'push', devices: pushEvent.devices.length }, 200);
  }

  // Ban / unban on profiles → edge denylist (worker/events/authDenyEvents.ts).
  if (isAuthDenyEventBody(parsed)) {
    const denyEvent = parseAuthDenyEvent(parsed);
    if (!denyEvent) return deps.json({ error: 'Unknown event.' }, 400);
    const work = applyAuthDenyEvent(env, denyEvent).then(
      (outcome) => console.log(JSON.stringify({
        msg: 'db_event',
        kind: 'auth_deny',
        deny: denyEvent.deny.length,
        clear: denyEvent.clear.length,
        ...outcome,
      })),
      (error) => console.error(JSON.stringify({ msg: 'auth_deny_event_failed', reason: (error as Error)?.name ?? 'unknown' })),
    );
    if (deps.waitUntil) deps.waitUntil(work);
    else await work;
    return deps.json({ ok: true, kind: 'auth_deny', deny: denyEvent.deny.length, clear: denyEvent.clear.length }, 200);
  }

  // Whose session pulse may have changed (worker/events/pulseEvents.ts, migration 20261015141000).
  // Same signature, same route, its own closed set of tables.
  if (isPulseEventBody(parsed)) {
    const pulseEvent = parsePulseEvent(parsed);
    if (!pulseEvent) return deps.json({ error: 'Unknown event.' }, 400);
    const now = deps.now ?? Date.now;
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const work = applyPulseEvent(env, pulseEvent, { now, sleep }).then(
      // One payload-free line per event: table, operation, counts. Never an account id.
      (outcome) => console.log(JSON.stringify({ msg: 'db_event', kind: 'session_pulse', table: pulseEvent.table, op: pulseEvent.op, members: pulseEvent.members.length, ...outcome })),
      (error) => console.error(JSON.stringify({ msg: 'session_pulse_event_failed', reason: (error as Error)?.name ?? 'unknown' })),
    );
    if (deps.waitUntil) deps.waitUntil(work);
    else await work;
    return deps.json({ ok: true, kind: 'session_pulse', members: pulseEvent.members.length, due: pulseEvent.due.size }, 200);
  }

  const event = parseDbEvent(parsed);
  if (!event) return deps.json({ error: 'Unknown event.' }, 400);

  const outcome = await applyDbEvent(env, event, { now: deps.now ?? Date.now, newId: deps.newId ?? (() => crypto.randomUUID()) });
  // One payload-free line per event: table, operation, effects. Never a content field.
  console.log(JSON.stringify({ msg: 'db_event', table: event.table, op: event.op, refresh: outcome.refresh.status, queued: outcome.queued, invalidated: outcome.invalidated.length }));
  return deps.json({ ok: true, ...outcome }, 200);
}
