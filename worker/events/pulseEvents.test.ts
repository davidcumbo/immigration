import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleDbEvent, signDbEvent, type DbEventsDeps } from './dbEvents';
import {
  PULSE_EVENT_MAX_MEMBERS, PULSE_INVALIDATE_DELAY_MS, PULSE_INVALIDATE_RETRY_MS, applyPulseEvent, invalidatePulseAfterSend,
  parsePulseEvent, resetPulseSendCoalescingForTests,
} from './pulseEvents';
import { cacheKeys } from '../cache/keys';

/**
 * Session-pulse change events (migration 20261009270000 → /api/internal/db-event). What is pinned
 * here: the HMAC signature is still required before anything happens; an event deletes EXACTLY the
 * cached pulses of the accounts it names — never anyone else's, never another kind of key; an
 * unknown table, operation or a non-uuid id is refused whole; the delete waits out the in-flight
 * window and is retried once when Workers KV refuses it.
 */

const SECRET = 'a-webhook-secret-with-at-least-32-chars';
const NOW = Date.parse('2026-10-09T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const B = uuid(2);
const C = uuid(3);
const BYSTANDER = uuid(9);
const FLAGS = { unread_messages: true, unread_notifications: false, pending_compliance: false };

function fakeKv() {
  const store = new Map<string, string>();
  const failDeletes = new Map<string, number>();
  return {
    store,
    failDeletes,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => {
      const remaining = failDeletes.get(key) ?? 0;
      if (remaining > 0) {
        failDeletes.set(key, remaining - 1);
        throw new Error('KV: too many writes to the same key');
      }
      store.delete(key);
    }),
  };
}

function seed(kv: ReturnType<typeof fakeKv>, ...userIds: string[]) {
  for (const id of userIds) {
    kv.store.set(cacheKeys.sessionPulse(id), JSON.stringify({ value: FLAGS, expiresAt: NOW + 600_000 }));
  }
  // Unrelated keys that share nothing but the store: an event must never touch them.
  kv.store.set(cacheKeys.feedPost(uuid(77)), JSON.stringify({ value: {}, expiresAt: NOW + 600_000 }));
}

function makeEnv(kv = fakeKv(), overrides: Record<string, unknown> = {}) {
  return {
    SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', CACHE_KV: kv as unknown as KVNamespace,
    DB_EVENT_SECRET: SECRET, ...overrides,
  } as any;
}

function makeDeps(sleeps: number[] = []): DbEventsDeps {
  return {
    readBoundedBody: async (request, maxBytes) => {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > maxBytes) throw new RangeError('Request body too large.');
      return bytes;
    },
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    now: () => NOW,
    sleep: async (ms) => { sleeps.push(ms); },
  };
}

async function signedRequest(body: unknown, options: { secret?: string; at?: number; header?: string | null } = {}) {
  const text = JSON.stringify(body);
  const header = options.header === undefined ? await signDbEvent(options.secret ?? SECRET, text, options.at ?? NOW_S) : options.header;
  return new Request('https://immitrip.com/api/internal/db-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'himmih-db-events/1', ...(header ? { 'X-Himmih-Signature': header } : {}) },
    body: text,
  });
}

/** Exactly what the trigger sends (migration 20261009270000). */
const pulseEvent = (members: string[], extra: Record<string, unknown> = {}) => ({
  v: 1, kind: 'session_pulse', table: 'direct_messages', op: 'INSERT', members, at: '2026-10-09T12:00:00+00:00', ...extra,
});

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.useFakeTimers().setSystemTime(NOW);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); resetPulseSendCoalescingForTests(); });

describe('the signature is still the caller', () => {
  it('401 without a signature, and nothing is deleted', async () => {
    const kv = fakeKv();
    seed(kv, B);
    const res = await handleDbEvent(await signedRequest(pulseEvent([B]), { header: null }), makeEnv(kv), makeDeps());
    expect(res.status).toBe(401);
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(true);
    expect(kv.delete).not.toHaveBeenCalled();
  });

  it('401 signed with another secret, and 401 outside the replay window', async () => {
    const kv = fakeKv();
    seed(kv, B);
    const wrong = await handleDbEvent(await signedRequest(pulseEvent([B]), { secret: 'x'.repeat(40) }), makeEnv(kv), makeDeps());
    expect(wrong.status).toBe(401);
    const stale = await handleDbEvent(await signedRequest(pulseEvent([B]), { at: NOW_S - 3_600 }), makeEnv(kv), makeDeps());
    expect(stale.status).toBe(401);
    expect(kv.delete).not.toHaveBeenCalled();
  });

  it('404 while the Worker has no secret: the route does not exist', async () => {
    const kv = fakeKv();
    seed(kv, B);
    const res = await handleDbEvent(await signedRequest(pulseEvent([B])), makeEnv(kv, { DB_EVENT_SECRET: undefined }), makeDeps());
    expect(res.status).toBe(404);
    expect(kv.delete).not.toHaveBeenCalled();
  });
});

describe('what a signed event does', () => {
  it('deletes exactly the named accounts\' cached pulses, after the in-flight delay', async () => {
    const kv = fakeKv();
    seed(kv, B, C, BYSTANDER);
    const sleeps: number[] = [];
    const res = await handleDbEvent(await signedRequest(pulseEvent([B, C.toUpperCase()])), makeEnv(kv), makeDeps(sleeps));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, kind: 'session_pulse', members: 2 });
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(false);
    expect(kv.store.has(cacheKeys.sessionPulse(C))).toBe(false);
    expect(kv.store.has(cacheKeys.sessionPulse(BYSTANDER))).toBe(true);
    expect(kv.store.has(cacheKeys.feedPost(uuid(77)))).toBe(true);
    expect(kv.delete.mock.calls.map((call) => call[0]).sort()).toEqual([cacheKeys.sessionPulse(B), cacheKeys.sessionPulse(C)].sort());
    expect(sleeps).toEqual([PULSE_INVALIDATE_DELAY_MS]);
  });

  it('answers pg_net at once and finishes the deletes in waitUntil when the Worker gives one', async () => {
    const kv = fakeKv();
    seed(kv, B);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const pending: Promise<unknown>[] = [];
    const deps = { ...makeDeps(), sleep: () => gate, waitUntil: (p: Promise<unknown>) => { pending.push(p); } };
    const res = await handleDbEvent(await signedRequest(pulseEvent([B])), makeEnv(kv), deps);
    expect(res.status).toBe(200);
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(true);
    release();
    await Promise.all(pending);
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(false);
  });

  it('retries once, later, the keys Workers KV refused', async () => {
    const kv = fakeKv();
    seed(kv, B, C);
    kv.failDeletes.set(cacheKeys.sessionPulse(B), 1);
    const sleeps: number[] = [];
    const res = await handleDbEvent(await signedRequest(pulseEvent([B, C])), makeEnv(kv), makeDeps(sleeps));
    expect(res.status).toBe(200);
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(false);
    expect(sleeps).toHaveLength(2);
    // The retry is only for the key that failed.
    expect(kv.delete.mock.calls.filter((call) => call[0] === cacheKeys.sessionPulse(C))).toHaveLength(1);
    expect(kv.delete.mock.calls.filter((call) => call[0] === cacheKeys.sessionPulse(B))).toHaveLength(2);
  });

  it('stores the due times of scheduled notifications, and drops that account\'s flags too', async () => {
    const kv = fakeKv();
    seed(kv, B);
    const due = [NOW_S + 3_600, NOW_S + 7_200];
    const res = await handleDbEvent(await signedRequest(pulseEvent([], { table: 'notifications', due: { [B]: due } })), makeEnv(kv), makeDeps());
    expect(res.status).toBe(200);
    expect(JSON.parse(kv.store.get(cacheKeys.sessionPulseDue(B))!).value).toEqual(due);
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(false);
  });

  it('an empty due list removes the stored one', async () => {
    const kv = fakeKv();
    kv.store.set(cacheKeys.sessionPulseDue(B), JSON.stringify({ value: [NOW_S + 60], expiresAt: NOW + 600_000 }));
    await handleDbEvent(await signedRequest(pulseEvent([B], { table: 'notifications', op: 'DELETE', due: { [B]: [] } })), makeEnv(kv), makeDeps());
    expect(kv.store.has(cacheKeys.sessionPulseDue(B))).toBe(false);
  });
});

describe('refused whole, nothing deleted (400)', () => {
  const refused: Array<[string, Record<string, unknown>]> = [
    ['an unknown table', pulseEvent([B], { table: 'profiles' })],
    ['a table from the feed events', pulseEvent([B], { table: 'posts' })],
    ['an unknown operation', pulseEvent([B], { op: 'TRUNCATE' })],
    ['a member that is not a uuid', pulseEvent([B, 'session:pulse:*'])],
    ['a member that is not a string', pulseEvent([B, 42 as unknown as string])],
    ['no members at all', pulseEvent([])],
    ['members that is not a list', { ...pulseEvent([]), members: B }],
    ['an unknown version', pulseEvent([B], { v: 2 })],
    ['a due list for a non-uuid', pulseEvent([B], { table: 'notifications', due: { nope: [NOW_S + 60] } })],
    ['a due time that is not epoch seconds', pulseEvent([B], { table: 'notifications', due: { [B]: ['tomorrow'] } })],
  ];
  for (const [label, body] of refused) {
    it(label, async () => {
      const kv = fakeKv();
      seed(kv, B);
      const res = await handleDbEvent(await signedRequest(body), makeEnv(kv), makeDeps());
      expect(res.status).toBe(400);
      expect(kv.delete).not.toHaveBeenCalled();
      expect(kv.put).not.toHaveBeenCalled();
    });
  }

  it('more members than one event may carry', async () => {
    const members = Array.from({ length: PULSE_EVENT_MAX_MEMBERS + 1 }, (_, i) => uuid(1000 + i));
    expect(parsePulseEvent(pulseEvent(members))).toBeNull();
    expect(parsePulseEvent(pulseEvent(members.slice(0, PULSE_EVENT_MAX_MEMBERS)))?.members).toHaveLength(PULSE_EVENT_MAX_MEMBERS);
  });
});

describe('the feed events are unaffected', () => {
  it('a body without kind "session_pulse" still goes to the feed parser', async () => {
    const kv = fakeKv();
    seed(kv, B);
    // A feed-shaped body for a table the feed does not know: the FEED parser refuses it.
    const res = await handleDbEvent(await signedRequest({ v: 1, table: 'direct_messages', op: 'INSERT', record: { id: B } }), makeEnv(kv), makeDeps());
    expect(res.status).toBe(400);
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(true);
  });
});

describe('applyPulseEvent without KV confirmation', () => {
  it('reports the accounts it could not confirm, after one retry', async () => {
    const kv = fakeKv();
    seed(kv, B);
    kv.failDeletes.set(cacheKeys.sessionPulse(B), 5);
    const event = parsePulseEvent(pulseEvent([B]))!;
    const outcome = await applyPulseEvent(makeEnv(kv), event, { now: () => NOW, sleep: async () => {} });
    expect(outcome).toEqual({ invalidated: 0, failed: 1, due: 0 });
  });
});

describe('a message sent through the Worker drops the receiver\x27s pulse (no database event)', () => {
  /** A controllable clock and a sleep that advances it, so coalescing can be observed. */
  function clockDeps() {
    let now = NOW;
    const sleeps: number[] = [];
    return {
      sleeps,
      advance: (ms: number) => { now += ms; },
      deps: { now: () => now, sleep: async (ms: number) => { sleeps.push(ms); now += ms; } },
    };
  }

  it('deletes exactly the receiver\x27s key, after the in-flight delay — never the sender\x27s, a bystander\x27s or another kind', async () => {
    const kv = fakeKv();
    seed(kv, B, C, BYSTANDER);
    const clock = clockDeps();
    const outcome = await invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', B.toUpperCase(), clock.deps);
    expect(outcome).toEqual({ invalidated: 1, failed: 0, due: 0 });
    expect(kv.delete.mock.calls.map((call) => call[0])).toEqual([cacheKeys.sessionPulse(B)]);
    expect(kv.store.has(cacheKeys.sessionPulse(C))).toBe(true);
    expect(kv.store.has(cacheKeys.sessionPulse(BYSTANDER))).toBe(true);
    expect(kv.store.has(cacheKeys.feedPost(uuid(77)))).toBe(true);
    expect(clock.sleeps).toEqual([PULSE_INVALIDATE_DELAY_MS]);
  });

  it('works for support messages too', async () => {
    const kv = fakeKv();
    seed(kv, B);
    await invalidatePulseAfterSend(makeEnv(kv), 'admin_user_messages', B, clockDeps().deps);
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(false);
  });

  it('refuses a receiver that is not a uuid, touching nothing', async () => {
    const kv = fakeKv();
    seed(kv, B);
    for (const bad of ['', 'not-a-uuid', '*', `${B}x`, 'feed:post:1']) {
      expect(await invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', bad, clockDeps().deps)).toBeNull();
    }
    expect(kv.delete).not.toHaveBeenCalled();
  });

  it('coalesces a burst: a send while a drop for that receiver is scheduled is covered by it', async () => {
    const kv = fakeKv();
    seed(kv, B, C);
    let now = NOW;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const deps = { now: () => now, sleep: async (ms: number) => { if (ms === PULSE_INVALIDATE_DELAY_MS) await gate; now += ms; } };
    const first = invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', B, deps);
    now += 500;
    // Same receiver within the window: nothing new scheduled. Another receiver: its own drop.
    expect(await invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', B, deps)).toBeNull();
    const other = invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', C, deps);
    release();
    await Promise.all([first, other]);
    expect(kv.delete.mock.calls.map((call) => call[0]).sort()).toEqual([cacheKeys.sessionPulse(B), cacheKeys.sessionPulse(C)].sort());
    // Once that drop has run, the next send schedules a new one.
    seed(kv, B);
    expect(await invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', B, deps)).toEqual({ invalidated: 1, failed: 0, due: 0 });
    expect(kv.store.has(cacheKeys.sessionPulse(B))).toBe(false);
  });

  it('retries once when Workers KV refuses the delete, and reports a second refusal', async () => {
    const kv = fakeKv();
    seed(kv, B);
    kv.failDeletes.set(cacheKeys.sessionPulse(B), 1);
    const clock = clockDeps();
    expect(await invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', B, clock.deps)).toEqual({ invalidated: 1, failed: 0, due: 0 });
    expect(clock.sleeps).toEqual([PULSE_INVALIDATE_DELAY_MS, PULSE_INVALIDATE_RETRY_MS]);
    seed(kv, C);
    kv.failDeletes.set(cacheKeys.sessionPulse(C), 2);
    expect(await invalidatePulseAfterSend(makeEnv(kv), 'direct_messages', C, clockDeps().deps)).toEqual({ invalidated: 0, failed: 1, due: 0 });
  });
});
