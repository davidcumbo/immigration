import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { observeRequest, requestLogLine, routeLabel, shouldLogRequest, withRequestId } from './requestLog';

/**
 * The request log: enough to measure and to trace a request, and nothing that identifies a
 * person or unlocks anything. The platform's own invocation logs are switched off because a
 * URL here can carry a signed token — these keep the replacement from quietly becoming them.
 */
const UUID = '3f6c2b1e-8a4d-4c5e-9f10-2b3c4d5e6f70';

describe('the label a path is logged under', () => {
  it('keeps a static API route as it is', () => {
    expect(routeLabel('/api/social/comment')).toBe('/api/social/comment');
    expect(routeLabel('/api/shorts/playback-token')).toBe('/api/shorts/playback-token');
    expect(routeLabel('/api/upload')).toBe('/api/upload');
  });

  it('folds anything that is data, not a route word', () => {
    expect(routeLabel(`/api/public/profile/${UUID}/posts`)).toBe('/api/public/profile/:id/posts');
    expect(routeLabel('/api/public/post/12345')).toBe('/api/public/post/:id');
    expect(routeLabel('/api/public/u/Maria.Silva')).toBe('/api/public/u/:id');
    expect(routeLabel('/api/x/eyJhbGciOiJIUzI1NiJ9.payload.signature')).toBe('/api/x/:id');
    expect(routeLabel(`/api/x/${'a'.repeat(41)}`)).toBe('/api/x/:id');
  });

  it('never carries a media key, which names a person and a file', () => {
    expect(routeLabel(`/media/avatars/${UUID}/photo.webp`)).toBe('/media/:key');
    expect(routeLabel(`/private/journey/${UUID}/passport.jpg`)).toBe('/private/:key');
    expect(routeLabel('/shorts-media/shorts/final/abc/video-v2.mp4')).toBe('/shorts-media/:key');
  });

  it('gives the app\'s own pages and files one label', () => {
    expect(routeLabel('/')).toBe('static');
    expect(routeLabel('/assets/main-AAAA1111.js')).toBe('static');
    expect(routeLabel(`/profile/${UUID}`)).toBe('static');
    expect(routeLabel('/apiary')).toBe('static');
  });

  it('is bounded however long the path is', () => {
    const label = routeLabel(`/api/${Array.from({ length: 40 }, (_, i) => `seg${i}`).join('/')}`);
    expect(label.split('/').filter(Boolean)).toHaveLength(9);
    expect(label.endsWith('/:rest')).toBe(true);
  });
});

describe('which requests get a line', () => {
  it('logs every API request and every server error, and nothing else', () => {
    expect(shouldLogRequest('/api/feed', 200)).toBe(true);
    expect(shouldLogRequest('/api/feed', 401)).toBe(true);
    expect(shouldLogRequest('/media/:key', 200)).toBe(false);
    expect(shouldLogRequest('/media/:key', 404)).toBe(false);
    expect(shouldLogRequest('/media/:key', 500)).toBe(true);
    expect(shouldLogRequest('static', 200)).toBe(false);
    expect(shouldLogRequest('static', 503)).toBe(true);
  });
});

describe('what a line contains', () => {
  const line = (over: Partial<Parameters<typeof requestLogLine>[0]> = {}) => requestLogLine({
    requestId: 'rid-1', method: 'POST', pathname: '/api/social/comment', status: 201, startedAt: 1000, now: 1042, ray: '8c1a2b3c4d5e6f70-LIS', ...over,
  });

  it('is the route, the outcome, the time and two ids', () => {
    expect(line()).toEqual({ msg: 'request', rid: 'rid-1', method: 'POST', route: '/api/social/comment', status: 201, ms: 42, ray: '8c1a2b3c4d5e6f70-LIS' });
  });

  it('never repeats caller-supplied text: an odd method or a forged ray id is dropped', () => {
    expect(line({ method: 'PROPFIND<script>' }).method).toBe('OTHER');
    expect(line({ ray: 'not a ray id; DROP TABLE' }).ray).toBeUndefined();
    expect(line({ ray: null }).ray).toBeUndefined();
  });

  it('never reports a negative time', () => {
    expect(line({ startedAt: 2000, now: 1000 }).ms).toBe(0);
  });
});

describe('the id the caller gets back', () => {
  it('is added to API responses and to server errors, and to nothing else', () => {
    expect(withRequestId(Response.json({ ok: true }), 'rid-1', '/api/feed').headers.get('X-Request-Id')).toBe('rid-1');
    expect(withRequestId(new Response('boom', { status: 500 }), 'rid-1', 'static').headers.get('X-Request-Id')).toBe('rid-1');
    const media = new Response('bytes');
    expect(withRequestId(media, 'rid-1', '/media/:key')).toBe(media);
    expect(media.headers.has('X-Request-Id')).toBe(false);
  });

  it('copes with a response whose headers cannot be changed', async () => {
    const frozen = Response.json({ ok: true }, { status: 201, headers: { 'X-Kept': 'yes' } });
    Object.defineProperty(frozen, 'headers', {
      value: new Proxy(frozen.headers, {
        get: (target, prop) => (prop === 'set'
          ? () => { throw new TypeError("Can't modify immutable headers."); }
          : Reflect.get(target, prop, target).bind?.(target) ?? Reflect.get(target, prop, target)),
      }),
    });
    const out = withRequestId(frozen, 'rid-2', '/api/feed');
    expect(out).not.toBe(frozen);
    expect(out.status).toBe(201);
    expect(out.headers.get('X-Request-Id')).toBe('rid-2');
    expect(out.headers.get('X-Kept')).toBe('yes');
    await expect(out.json()).resolves.toEqual({ ok: true });
  });
});

describe('a request through the Worker', () => {
  afterEach(() => vi.restoreAllMocks());
  const env = { RATE_LIMITER: { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ allowed: true }) }) } } as any;
  const ctx = { waitUntil: () => {} } as any;
  const lines = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls
    .map((call) => { try { return JSON.parse(String(call[0])); } catch { return null; } })
    .filter((entry) => entry?.msg === 'request');

  it('answers an API request with an id and leaves one line that matches it', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const response = await worker.fetch(
      new Request(`https://immitrip.com/api/does-not-exist/${UUID}?token=SECRET-SIGNED-VALUE&q=private+search`, { headers: { 'cf-ray': '8c1a2b3c4d5e6f70-LIS' } }),
      env, ctx,
    );
    expect(response.status).toBe(404);
    const rid = response.headers.get('X-Request-Id');
    expect(rid).toMatch(/^[0-9a-f-]{36}$/);

    const logged = lines(log);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ rid, method: 'GET', route: '/api/does-not-exist/:id', status: 404, ray: '8c1a2b3c4d5e6f70-LIS' });
    // Nothing from the query string, and not the id in the path.
    const everything = log.mock.calls.map((call) => String(call[0])).join('\n');
    expect(everything).not.toContain('SECRET-SIGNED-VALUE');
    expect(everything).not.toContain('private');
    expect(everything).not.toContain(UUID);
  });

  it('gives every request its own id', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const first = await worker.fetch(new Request('https://immitrip.com/api/nope'), env, ctx);
    const second = await worker.fetch(new Request('https://immitrip.com/api/nope'), env, ctx);
    expect(first.headers.get('X-Request-Id')).not.toBe(second.headers.get('X-Request-Id'));
  });

  it('does not take an id from the caller', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const response = await worker.fetch(new Request('https://immitrip.com/api/nope', { headers: { 'X-Request-Id': 'chosen-by-the-caller' } }), env, ctx);
    expect(response.headers.get('X-Request-Id')).not.toBe('chosen-by-the-caller');
  });

  it('leaves no line for a media request that did not fail', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const response = await worker.fetch(new Request('https://immitrip.com/media/private/journey/x/passport.jpg'), env, ctx);
    expect(response.status).toBe(404);
    expect(response.headers.has('X-Request-Id')).toBe(false);
    expect(lines(log)).toEqual([]);
  });
});

describe('observeRequest', () => {
  afterEach(() => vi.restoreAllMocks());

  it('records a handler that throws as a server error, and lets the error through', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(observeRequest(new Request('https://immitrip.com/api/feed'), async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({ msg: 'request', route: '/api/feed', status: 500 });
  });

  it('still answers when logging itself fails', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => { throw new Error('log sink down'); });
    const response = await observeRequest(new Request('https://immitrip.com/api/feed'), async () => Response.json({ ok: true }));
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Request-Id')).toBeTruthy();
  });

  it('measures with the clock it is given', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const ticks = [1000, 1250];
    await observeRequest(new Request('https://immitrip.com/api/feed'), async () => Response.json({}), () => ticks.shift() ?? 1250);
    expect(JSON.parse(String(log.mock.calls[0][0])).ms).toBe(250);
  });
});
