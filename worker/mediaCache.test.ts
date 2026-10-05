import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

/**
 * /media — public images (avatars, posts, story photos, posters). The edge keeps a copy, so
 * showing the same picture to many people does not read it from R2 once per person.
 */
const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = `${part({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${part({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;
const KEY = `avatars/${USER_ID}/photo.webp`;
const BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

function setup(objectSize = BYTES.byteLength) {
  const edge = new Map<string, Response>();
  const get = vi.fn(async (key: string) => (key === KEY ? {
    body: new Response(BYTES).body,
    size: objectSize,
    httpEtag: '"etag"',
    writeHttpMetadata: (headers: Headers) => headers.set('Content-Type', 'image/webp'),
  } : null));
  const remove = vi.fn(async () => {});
  vi.stubGlobal('caches', {
    default: {
      match: vi.fn(async (request: Request) => edge.get(request.url)?.clone()),
      put: vi.fn(async (request: Request, response: Response) => { edge.set(request.url, response); }),
      delete: vi.fn(async (request: Request) => edge.delete(request.url)),
    },
  });
  const pending: Array<Promise<unknown>> = [];
  const ctx = { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); } } as any;
  const env = {
    SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SIGNING_SECRET: 's',
    MEDIA: { get, delete: remove },
    RATE_LIMITER: { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ allowed: true }) }) },
  } as any;
  const fetchMedia = async (path = `/media/${KEY}`) => {
    const response = await worker.fetch(new Request(`https://immitrip.com${path}`), env, ctx);
    await Promise.all(pending.splice(0));
    return response;
  };
  return { edge, get, remove, env, ctx, fetchMedia };
}

afterEach(() => vi.unstubAllGlobals());

describe('/media edge cache', () => {
  it('reads R2 for the first viewer and nobody after', async () => {
    const { get, fetchMedia } = setup();
    const first = await fetchMedia();
    expect(first.status).toBe(200);
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(BYTES);
    expect(get).toHaveBeenCalledTimes(1);

    for (let viewer = 0; viewer < 4; viewer++) {
      const again = await fetchMedia();
      expect(again.status).toBe(200);
      expect(new Uint8Array(await again.arrayBuffer())).toEqual(BYTES);
    }
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('tells the browser "immutable for a year" but keeps the edge copy only a day', async () => {
    const { edge, fetchMedia } = setup();
    const first = await fetchMedia();
    expect(first.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    // The edge entry is what bounds how long a deleted image can still be served.
    expect(Array.from(edge.values())[0].headers.get('Cache-Control')).toBe('public, max-age=86400');
    const hit = await fetchMedia();
    expect(hit.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(hit.headers.get('Content-Type')).toBe('image/webp');
  });

  it('keys the copy on the path alone, so a query string cannot multiply entries', async () => {
    const { edge, get, fetchMedia } = setup();
    await fetchMedia(`/media/${KEY}?v=1`);
    await fetchMedia(`/media/${KEY}?v=2&x=${'a'.repeat(50)}`);
    expect(edge.size).toBe(1);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('never caches, and never serves, a private object', async () => {
    const { edge, fetchMedia } = setup();
    const response = await fetchMedia('/media/private/journey/x/passport.jpg');
    expect(response.status).toBe(404);
    expect(edge.size).toBe(0);
  });

  it('does not cache a missing object', async () => {
    const { edge, fetchMedia } = setup();
    expect((await fetchMedia('/media/avatars/nobody/none.webp')).status).toBe(404);
    expect(edge.size).toBe(0);
  });

  it('leaves a large object out of the edge copy', async () => {
    const { edge, fetchMedia } = setup(9 * 1024 * 1024);
    expect((await fetchMedia()).status).toBe(200);
    expect(edge.size).toBe(0);
  });

  it('evicts the edge copy when the owner deletes the image', async () => {
    const { edge, env, ctx, fetchMedia, remove } = setup();
    await fetchMedia();
    expect(edge.size).toBe(1);

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/v1/user')) return Response.json({ id: USER_ID });
      throw new Error(`unexpected ${String(input)}`);
    }));
    const response = await worker.fetch(new Request('https://immitrip.com/api/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ key: KEY }),
    }), env, ctx);
    expect(response.status).toBe(200);
    expect(remove).toHaveBeenCalledWith(KEY);
    expect(edge.size).toBe(0);
  });
});
