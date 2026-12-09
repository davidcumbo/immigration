import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DB_EVENT_MAX_BODY_BYTES, DB_EVENT_MAX_SKEW_SECONDS, becameVisible, handleDbEvent, isFeedEventV1, parseDbEvent,
  parseSignatureHeader, signDbEvent, verifyDbEventSignature, type DbEventsDeps,
} from './dbEvents';
import { cacheKeys } from '../cache/keys';

/**
 * The database → edge webhook. What is pinned here: only a correctly signed, fresh call does
 * anything; what it does is bounded to forgetting cache keys, asking for a pool refresh and
 * queuing a fan-out; and the fan-out is queued only for a post that just became visible.
 */

const SECRET = 'a-webhook-secret-with-at-least-32-chars';
const NOW = Date.parse('2026-10-07T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const POST = uuid(1);
const AUTHOR = uuid(2);
const BUSINESS = uuid(3);

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

function fakeRefresher() {
  const calls: string[] = [];
  const stub = { fetch: vi.fn(async (url: string) => { calls.push(new URL(url).searchParams.get('pool') ?? ''); return Response.json({ scheduled: true }); }) };
  return { calls, namespace: { idFromName: (name: string) => name, get: () => stub } as unknown as DurableObjectNamespace };
}

function makeEnv(overrides: Record<string, unknown> = {}) {
  const kv = fakeKv();
  const refresher = fakeRefresher();
  const queue = { send: vi.fn(async () => undefined) };
  return {
    kv, refresher, queue,
    env: {
      SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', CACHE_KV: kv as unknown as KVNamespace,
      DB_EVENT_SECRET: SECRET, FEED_QUEUE: queue as unknown as Queue<never>, FEED_REFRESHER: refresher.namespace,
      ...overrides,
    } as any,
  };
}

const deps: DbEventsDeps = {
  readBoundedBody: async (request, maxBytes) => {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new RangeError('Request body too large.');
    return bytes;
  },
  json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
  now: () => NOW,
  newId: () => uuid(42),
};

/** A call exactly as the trigger makes it: the body text, signed over `t.body`. */
async function signedRequest(body: unknown, options: { secret?: string; at?: number; header?: string | null; raw?: string } = {}) {
  const text = options.raw ?? JSON.stringify(body);
  const header = options.header === undefined ? await signDbEvent(options.secret ?? SECRET, text, options.at ?? NOW_S) : options.header;
  return new Request('https://immitrip.com/api/internal/db-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'himmih-db-events/1', ...(header ? { 'X-Himmih-Signature': header } : {}) },
    body: text,
  });
}

const postEvent = (op: string, status: string | null, previous?: string) => ({
  v: 1, table: 'posts', op,
  record: op === 'DELETE' ? null : { id: POST, author_id: AUTHOR, business_id: BUSINESS, status, created_at: '2026-10-07T11:59:00+00:00' },
  old_record: op === 'INSERT' ? null : { id: POST, author_id: AUTHOR, business_id: BUSINESS, status: previous ?? status, created_at: '2026-10-07T11:59:00+00:00' },
  at: '2026-10-07T12:00:00+00:00',
});

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe('signature', () => {
  it('parses the header the trigger sends and rejects malformed ones', () => {
    const sig = 'ab'.repeat(32);
    expect(parseSignatureHeader(`t=1700000000,v1=${sig}`)).toEqual({ timestamp: 1700000000, signature: sig });
    expect(parseSignatureHeader(` t=1700000000 , v1=${sig.toUpperCase()} `)).toEqual({ timestamp: 1700000000, signature: sig });
    expect(parseSignatureHeader(null)).toBeNull();
    expect(parseSignatureHeader(`v1=${sig}`)).toBeNull();
    expect(parseSignatureHeader('t=1700000000,v1=short')).toBeNull();
    expect(parseSignatureHeader('t=soon,v1=' + sig)).toBeNull();
    expect(parseSignatureHeader('t=1,v1=' + sig + ',' + 'x'.repeat(200))).toBeNull();
  });

  it('accepts the right secret over the exact body inside the window, nothing else', async () => {
    const body = JSON.stringify(postEvent('INSERT', 'approved'));
    const header = await signDbEvent(SECRET, body, NOW_S);
    expect(await verifyDbEventSignature(SECRET, header, body, NOW_S)).toBe(true);
    expect(await verifyDbEventSignature(SECRET, header, body, NOW_S + DB_EVENT_MAX_SKEW_SECONDS)).toBe(true);
    expect(await verifyDbEventSignature(SECRET, header, body, NOW_S + DB_EVENT_MAX_SKEW_SECONDS + 1)).toBe(false); // replay
    expect(await verifyDbEventSignature(SECRET, header, body, NOW_S - DB_EVENT_MAX_SKEW_SECONDS - 1)).toBe(false);
    expect(await verifyDbEventSignature('another-secret-with-at-least-32-chars!', header, body, NOW_S)).toBe(false);
    expect(await verifyDbEventSignature(SECRET, header, body + ' ', NOW_S)).toBe(false); // one byte changed
    expect(await verifyDbEventSignature(SECRET, header.replace(/,v1=/, ',v1=0'), body, NOW_S)).toBe(false);
  });
});

describe('parseDbEvent', () => {
  it('reads the trigger’s shape for posts and stories', () => {
    expect(parseDbEvent(postEvent('INSERT', 'approved'))).toEqual({
      table: 'posts', op: 'INSERT', id: POST, author_id: AUTHOR, business_id: BUSINESS, status: 'approved', previous_status: null, created_at: '2026-10-07T11:59:00+00:00',
    });
    expect(parseDbEvent(postEvent('UPDATE', 'approved', 'pending'))).toMatchObject({ op: 'UPDATE', status: 'approved', previous_status: 'pending' });
    expect(parseDbEvent(postEvent('DELETE', null, 'approved'))).toMatchObject({ op: 'DELETE', id: POST, status: null, previous_status: 'approved', author_id: AUTHOR });
    expect(parseDbEvent({ table: 'turismo_posts', op: 'INSERT', record: { id: uuid(7), user_id: AUTHOR, status: 'ready' }, old_record: null }))
      .toEqual({ table: 'turismo_posts', op: 'INSERT', id: uuid(7), author_id: AUTHOR, business_id: null, status: 'ready', previous_status: null, created_at: null });
  });

  it('also reads Supabase’s own webhook shape', () => {
    expect(parseDbEvent({ type: 'UPDATE', table: 'posts', record: { id: POST, status: 'approved' }, old_record: { id: POST, status: 'pending' } }))
      .toMatchObject({ op: 'UPDATE', status: 'approved', previous_status: 'pending' });
  });

  it('refuses anything outside the closed set', () => {
    expect(parseDbEvent(null)).toBeNull();
    expect(parseDbEvent([])).toBeNull();
    expect(parseDbEvent({ table: 'profiles', op: 'UPDATE', record: { id: POST } })).toBeNull();
    expect(parseDbEvent({ table: 'posts', op: 'TRUNCATE', record: { id: POST } })).toBeNull();
    expect(parseDbEvent({ table: 'posts', op: 'INSERT', record: { id: 'not-a-uuid' } })).toBeNull();
    expect(parseDbEvent({ table: 'posts', op: 'INSERT' })).toBeNull();
    expect(parseDbEvent({ table: 'posts', op: 'DELETE', record: null, old_record: null })).toBeNull();
    // A status is text from the database, bounded; an id that is not a uuid is dropped, not trusted.
    expect(parseDbEvent({ table: 'posts', op: 'INSERT', record: { id: POST, author_id: 'me', status: 'x'.repeat(100) } }))
      .toMatchObject({ author_id: null, status: 'x'.repeat(32) });
  });

  it('knows when a row became visible', () => {
    expect(becameVisible(parseDbEvent(postEvent('INSERT', 'approved'))!)).toBe(true);
    expect(becameVisible(parseDbEvent(postEvent('INSERT', 'pending'))!)).toBe(false);
    expect(becameVisible(parseDbEvent(postEvent('UPDATE', 'approved', 'pending'))!)).toBe(true);
    expect(becameVisible(parseDbEvent(postEvent('UPDATE', 'approved', 'approved'))!)).toBe(false); // an edit
    expect(becameVisible(parseDbEvent(postEvent('UPDATE', 'rejected', 'approved'))!)).toBe(false);
    expect(becameVisible(parseDbEvent(postEvent('DELETE', null))!)).toBe(false);
    expect(becameVisible(parseDbEvent({ table: 'turismo_posts', op: 'INSERT', record: { id: uuid(7), status: 'ready' } })!)).toBe(true);
  });
});

describe('handleDbEvent', () => {
  it('does not exist without a configured secret', async () => {
    for (const secret of [undefined, '', 'short']) {
      const { env } = makeEnv({ DB_EVENT_SECRET: secret });
      const response = await handleDbEvent(await signedRequest(postEvent('INSERT', 'approved')), env, deps);
      expect(response.status).toBe(404);
    }
  });

  it('refuses a missing, wrong, tampered or stale signature with 401 and does nothing', async () => {
    const { env, kv, refresher, queue } = makeEnv();
    const body = postEvent('INSERT', 'approved');
    expect((await handleDbEvent(await signedRequest(body, { header: null }), env, deps)).status).toBe(401);
    expect((await handleDbEvent(await signedRequest(body, { secret: 'the-wrong-secret-with-at-least-32-chars' }), env, deps)).status).toBe(401);
    expect((await handleDbEvent(await signedRequest(body, { at: NOW_S - 400 }), env, deps)).status).toBe(401);
    const raw = JSON.stringify(body);
    const tampered = new Request('https://immitrip.com/api/internal/db-event', {
      method: 'POST', headers: { 'X-Himmih-Signature': await signDbEvent(SECRET, raw, NOW_S) }, body: raw.replace(POST, uuid(99)),
    });
    expect((await handleDbEvent(tampered, env, deps)).status).toBe(401);
    expect(kv.delete).not.toHaveBeenCalled();
    expect(refresher.calls).toEqual([]);
    expect(queue.send).not.toHaveBeenCalled();
  });

  it('bounds the body before anything else', async () => {
    const { env } = makeEnv();
    const big = JSON.stringify({ ...postEvent('INSERT', 'approved'), pad: 'x'.repeat(DB_EVENT_MAX_BODY_BYTES) });
    expect((await handleDbEvent(await signedRequest(null, { raw: big }), env, deps)).status).toBe(413);
  });

  it('refuses a signed body that is not JSON or not a known event with 400', async () => {
    const { env } = makeEnv();
    expect((await handleDbEvent(await signedRequest(null, { raw: '{not json' }), env, deps)).status).toBe(400);
    expect((await handleDbEvent(await signedRequest({ table: 'profiles', op: 'UPDATE', record: { id: POST } }), env, deps)).status).toBe(400);
  });

  it('a newly approved post: forgets its card, asks for the posts pool to be refreshed, queues the fan-out', async () => {
    const { env, kv, refresher, queue } = makeEnv();
    const response = await handleDbEvent(await signedRequest(postEvent('INSERT', 'approved')), env, deps);
    expect(response.status).toBe(200);
    const outcome = await response.json() as any;
    expect(outcome).toMatchObject({ ok: true, queued: true, refresh: { pool: 'posts', status: 'scheduled' } });
    expect(outcome.invalidated).toEqual([cacheKeys.feedPost(POST)]);
    expect(kv.delete).toHaveBeenCalledWith(cacheKeys.feedPost(POST));
    expect(refresher.calls).toEqual(['posts']);
    expect(queue.send).toHaveBeenCalledTimes(1);
    const [message, options] = queue.send.mock.calls[0] as unknown as [unknown, unknown];
    expect(isFeedEventV1(message)).toBe(true);
    expect(message).toEqual({ v: 1, kind: 'feed.post_published', id: uuid(42), post_id: POST, author_id: AUTHOR, business_id: BUSINESS, published_at: '2026-10-07T11:59:00+00:00' });
    expect(options).toEqual({ contentType: 'json' });
  });

  it('an edit of an already visible post, a rejection or a delete: card and pool, but no fan-out', async () => {
    for (const event of [postEvent('UPDATE', 'approved', 'approved'), postEvent('UPDATE', 'rejected', 'approved'), postEvent('DELETE', null)]) {
      const { env, kv, refresher, queue } = makeEnv();
      const response = await handleDbEvent(await signedRequest(event), env, deps);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ queued: false, refresh: { pool: 'posts', status: 'scheduled' } });
      expect(kv.delete).toHaveBeenCalledWith(cacheKeys.feedPost(POST));
      expect(refresher.calls).toEqual(['posts']);
      expect(queue.send).not.toHaveBeenCalled();
    }
  });

  it('a post approved by moderation (pending → approved) is fanned out', async () => {
    const { env, queue } = makeEnv();
    await handleDbEvent(await signedRequest(postEvent('UPDATE', 'approved', 'pending')), env, deps);
    expect(queue.send).toHaveBeenCalledTimes(1);
  });

  it('a story: refreshes the stories pool, no card invalidate, queues story fan-out', async () => {
    const { env, kv, refresher, queue } = makeEnv();
    const response = await handleDbEvent(await signedRequest({ table: 'turismo_posts', op: 'INSERT', record: { id: uuid(7), user_id: AUTHOR, status: 'ready' }, old_record: null }), env, deps);
    expect(await response.json()).toMatchObject({ queued: true, invalidated: [], refresh: { pool: 'stories', status: 'scheduled' } });
    expect(kv.delete).not.toHaveBeenCalled();
    expect(refresher.calls).toEqual(['stories']);
    expect(queue.send).toHaveBeenCalledTimes(1);
    expect(queue.send.mock.calls[0][0]).toMatchObject({ kind: 'feed.story_published', post_id: uuid(7) });
  });

  it('degrades: no refresher binding → "unavailable"; a failing queue → queued:false; still 200', async () => {
    const { env, kv } = makeEnv({ FEED_REFRESHER: undefined, FEED_QUEUE: { send: vi.fn(async () => { throw new Error('queue down'); }) } });
    const response = await handleDbEvent(await signedRequest(postEvent('INSERT', 'approved')), env, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ queued: false, refresh: { pool: 'posts', status: 'unavailable' } });
    expect(kv.delete).toHaveBeenCalledWith(cacheKeys.feedPost(POST));
  });
});
