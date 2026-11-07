import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

/**
 * /media serves PUBLIC objects only. A Short's bytes and a video story's bytes are authorized
 * once, when a playback token is minted against the database (visibility, blocks, takedowns),
 * and are reachable only through /shorts-media/ and /story-media/, which check that token on
 * every request. The upload quarantine is reachable through nothing. These keys used to be
 * served here to anyone who could name them, on every hostname that forwards /media.
 */
const SHORT_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const STORY_ID = 'e6f6b4d0-9999-4a11-9999-abcdefabcdef';
const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const PAGE_ID = '11111111-2222-3333-4444-555555555555';
const UPLOAD_ID = '66666666-7777-4888-9999-000000000000';

const TOKEN_GATED_KEYS = [
  `shorts/final/${SHORT_ID}/video.mp4`,
  `shorts/final/${SHORT_ID}/video-540p.mp4`,
  `shorts/thumbnails/${SHORT_ID}/poster.webp`,
  `shorts/temp/${PAGE_ID}/${UPLOAD_ID}/source`,
  `stories/video/${STORY_ID}/video.mp4`,
  `stories/temp/${USER_ID}/${UPLOAD_ID}/source`,
];

const PUBLIC_KEYS = [
  `avatars/${USER_ID}/photo.webp`,
  // An image story, and a video story's poster: what the strip and the feed card draw.
  `stories/${USER_ID}/${UPLOAD_ID}.jpg`,
  `stories/${USER_ID}/${STORY_ID}/poster.webp`,
  `ads/${USER_ID}/${UPLOAD_ID}.mp4`,
];

const BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

function setup(seedEdge: string[] = []) {
  const edge = new Map<string, Response>();
  const get = vi.fn(async () => ({
    body: new Response(BYTES).body,
    size: BYTES.byteLength,
    httpEtag: '"etag"',
    writeHttpMetadata: (headers: Headers) => headers.set('Content-Type', 'application/octet-stream'),
  }));
  for (const url of seedEdge) edge.set(url, new Response(BYTES, { headers: { 'Content-Type': 'video/mp4' } }));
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
    MEDIA: { get, delete: vi.fn(async () => {}) },
    RATE_LIMITER: { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ allowed: true }) }) },
  } as any;
  const fetchMedia = async (path: string, host = 'immitrip.com') => {
    const response = await worker.fetch(new Request(`https://${host}${path}`), env, ctx);
    await Promise.all(pending.splice(0));
    return response;
  };
  return { get, edge, fetchMedia };
}

afterEach(() => vi.unstubAllGlobals());

describe('/media refuses every token-gated and quarantined key', () => {
  it.each(TOKEN_GATED_KEYS)('answers 404 for %s without reading R2', async (key) => {
    const { get, edge, fetchMedia } = setup();
    const response = await fetchMedia(`/media/${key}`);
    expect(response.status).toBe(404);
    expect(get).not.toHaveBeenCalled();
    expect(edge.size).toBe(0);
  });

  it.each(TOKEN_GATED_KEYS)('refuses %s with its slashes percent-encoded as well', async (key) => {
    const { get, fetchMedia } = setup();
    expect((await fetchMedia(`/media/${encodeURIComponent(key)}`)).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['ads.immitrip.com', 'business.immitrip.com', 'www.immitrip.com'])(
    'refuses them on %s too, which forwards /media to the same route', async (host) => {
      const { get, fetchMedia } = setup();
      for (const key of TOKEN_GATED_KEYS) {
        expect((await fetchMedia(`/media/${key}`, host)).status).toBe(404);
      }
      expect(get).not.toHaveBeenCalled();
    },
  );

  it('never serves an edge copy that sits under a refused key', async () => {
    const key = `shorts/final/${SHORT_ID}/video.mp4`;
    const { get, fetchMedia } = setup([`https://immitrip.com/media/${key}`]);
    expect((await fetchMedia(`/media/${key}`)).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it('answers a ranged request for a Short with 404, not with the bytes', async () => {
    const { get } = setup();
    const response = await worker.fetch(
      new Request(`https://immitrip.com/media/shorts/final/${SHORT_ID}/video.mp4`, { headers: { Range: 'bytes=0-1' } }),
      { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SIGNING_SECRET: 's', MEDIA: { get } } as any,
      { waitUntil: vi.fn() } as any,
    );
    expect(response.status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });
});

describe('/media still serves what is public', () => {
  it.each(PUBLIC_KEYS)('serves %s', async (key) => {
    const { get, fetchMedia } = setup();
    const response = await fetchMedia(`/media/${key}`);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
    expect(get).toHaveBeenCalledWith(key);
  });

  it.each(['ads.immitrip.com', 'business.immitrip.com'])('serves a public image on %s', async (host) => {
    const { get, fetchMedia } = setup();
    expect((await fetchMedia(`/media/${PUBLIC_KEYS[0]}`, host)).status).toBe(200);
    expect(get).toHaveBeenCalledWith(PUBLIC_KEYS[0]);
  });
});
