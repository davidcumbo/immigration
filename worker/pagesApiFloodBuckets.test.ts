/**
 * The Pages Function in front of /api/* (functions/api/[[path]].ts): which per-IP flood bucket each
 * request spends, and that the database's signed change events spend none.
 *
 * The limiter is the Worker's RateLimiter Durable Object, reached through a cross-script binding;
 * here a fake records the bucket name and size each request asks about, and answers allowed or not.
 */
import { describe, expect, it } from 'vitest';
import { onRequest } from '../functions/api/[[path]]';
import { verifyDbEventSignature } from './events/dbEvents';
import { signEvent } from '../scripts/load/scenarios/db-event.mjs';

const SECRET = 'pages-flood-test-secret-0123456789abcdef';
const IP = '203.0.113.7';
const BODY = JSON.stringify({ v: 1, kind: 'session_pulse', table: 'notifications', op: 'UPDATE', members: ['00000000-0000-4000-8000-000000000001'], at: '2026-10-10T00:00:00Z' });

function harness({ allowed = true }: { allowed?: boolean } = {}) {
  const asked: Array<{ bucket: string; max: number }> = [];
  const forwarded: string[] = [];
  const env = {
    API: {
      fetch: async (request: Request) => {
        forwarded.push(new URL(request.url).pathname);
        return new Response('{"ok":true}', { status: 200 });
      },
    },
    RATE_LIMITER: {
      idFromName: (name: string) => ({ name }),
      get: (id: { name: string }) => ({
        fetch: async (_url: string, init: RequestInit) => {
          const { max } = JSON.parse(String(init.body)) as { max: number };
          asked.push({ bucket: id.name.slice(0, id.name.lastIndexOf(':')), max });
          return Response.json({ allowed });
        },
      }),
    },
  };
  async function call(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
    const request = new Request(`https://immitrip.com${path}`, {
      method: init.method ?? 'GET',
      headers: { 'CF-Connecting-IP': IP, ...(init.headers ?? {}) },
      body: init.body,
    });
    // The handler reads only request and env from the Pages context.
    return (onRequest as unknown as (ctx: { request: Request; env: unknown }) => Promise<Response>)({ request, env });
  }
  return { call, asked, forwarded };
}

const signedPost = (signature: string) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'User-Agent': 'himmih-db-events/1', 'X-Himmih-Signature': signature },
  body: BODY,
});

describe('the database event channel (POST /api/internal/db-event)', () => {
  it('a signed event, exactly as the trigger signs it, spends no bucket and reaches the Worker', async () => {
    const signature = signEvent(SECRET, BODY);
    // The same header the Worker accepts: the Pages check lets through what the Worker would verify.
    expect(await verifyDbEventSignature(SECRET, signature, BODY, Math.floor(Date.now() / 1000))).toBe(true);
    const h = harness();
    const res = await h.call('/api/internal/db-event', signedPost(signature));
    expect(res.status).toBe(200);
    expect(h.asked).toEqual([]);
    expect(h.forwarded).toEqual(['/api/internal/db-event']);
  });

  it('is never refused by the flood limiter, however full the database address\'s bucket is', async () => {
    const h = harness({ allowed: false });
    for (let i = 0; i < 3; i += 1) {
      const res = await h.call('/api/internal/db-event', signedPost(signEvent(SECRET, BODY)));
      expect(res.status).toBe(200);
    }
    expect(h.asked).toEqual([]);
    expect(h.forwarded).toHaveLength(3);
  });

  it('anything not shaped like the database\'s event spends the general bucket (600 a minute)', async () => {
    const now = Date.now();
    const shapes: Array<[string, string, Parameters<ReturnType<typeof harness>['call']>[1]]> = [
      ['a GET', '/api/internal/db-event', { method: 'GET', headers: { 'X-Himmih-Signature': signEvent(SECRET, '', now) } }],
      ['a POST without a signature', '/api/internal/db-event', { method: 'POST', body: BODY }],
      ['a malformed signature', '/api/internal/db-event', signedPost('t=1,v1=nothex')],
      ['an upper-case signature (the trigger writes lower case)', '/api/internal/db-event', signedPost(signEvent(SECRET, BODY).toUpperCase())],
      ['a timestamp older than the replay window', '/api/internal/db-event', signedPost(signEvent(SECRET, BODY, now - 301_000))],
      ['a timestamp from the future', '/api/internal/db-event', signedPost(signEvent(SECRET, BODY, now + 301_000))],
      ['a neighbouring path', '/api/internal/db-events', signedPost(signEvent(SECRET, BODY))],
      ['a sub-path', '/api/internal/db-event/x', signedPost(signEvent(SECRET, BODY))],
      ['a signature on another route', '/api/social/message', signedPost(signEvent(SECRET, BODY))],
    ];
    for (const [label, path, init] of shapes) {
      const h = harness();
      await h.call(path, init);
      expect(h.asked, label).toEqual([{ bucket: 'ip', max: 600 }]);
    }
  });

  it('an unsigned POST to the event path is refused like any flood once the general bucket is full', async () => {
    const h = harness({ allowed: false });
    const res = await h.call('/api/internal/db-event', { method: 'POST', body: BODY });
    expect(res.status).toBe(429);
    expect(h.forwarded).toEqual([]);
  });
});

describe('the other buckets are unchanged', () => {
  it.each([
    ['/api/session/pulse', [{ bucket: 'ip-pulse', max: 3000 }]],
    ['/api/session/unread-count', [{ bucket: 'ip', max: 600 }]],
    ['/api/events/shorts', [{ bucket: 'ip-events', max: 3000 }]],
    ['/api/realtime/connect', [{ bucket: 'ip-ws', max: 3000 }]],
    ['/api/social/message', [{ bucket: 'ip', max: 600 }]],
    ['/api/public/sitemap', []],
  ])('%s', async (path, expected) => {
    const h = harness();
    await h.call(path);
    expect(h.asked).toEqual(expected);
  });

  it('a full general bucket still answers 429', async () => {
    const h = harness({ allowed: false });
    const res = await h.call('/api/social/message', { method: 'POST', body: '{}' });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(h.forwarded).toEqual([]);
  });
});
