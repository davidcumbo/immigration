import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { measureImage } from './imageProfile';

/**
 * The generic upload route (/api/upload), exercised end to end against what an attacker or
 * a stale client can send it. The property under test in every case: what ends up in the
 * bucket is decided by what the bytes MEASURE, and an out-of-profile file is never stored.
 */
const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = `${part({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${part({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const text = (value: string) => Array.from(value, (c) => c.charCodeAt(0));

function png(width: number, height: number, padTo = 0) {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...text('IHDR'), ...be32(width), ...be32(height), 8, 2, 0, 0, 0];
  const out = new Uint8Array(Math.max(head.length, padTo));
  out.set(head);
  return out;
}
function jpeg(width: number, height: number) {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...be16(4), 0, 0, 0xff, 0xc0, ...be16(11), 8, ...be16(height), ...be16(width), 3, 0, 0, 0]);
}
function webp(width: number, height: number) {
  return new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]);
}

interface Stored { key: string; bytes: Uint8Array; contentType: string | undefined }

function makeEnv(options: { images?: 'ok' | 'fail' | 'none'; probe?: Uint8Array } = {}) {
  const stored: Stored[] = [];
  const deleted: string[] = [];
  const transform = vi.fn(() => ({
    output: async () => {
      if (options.images === 'fail') throw new Error('9402');
      return { response: () => new Response(webp(1600, 1200)) };
    },
  }));
  const env: any = {
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon',
    SIGNING_SECRET: 'test-secret-123',
    MEDIA: {
      put: async (key: string, body: ReadableStream | Uint8Array, opts: { httpMetadata?: { contentType?: string } }) => {
        const bytes = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer());
        stored.push({ key, bytes, contentType: opts?.httpMetadata?.contentType });
        return null;
      },
      get: async (_key: string, getOptions?: { range?: { offset: number; length?: number } }) => {
        const source = options.probe ?? new Uint8Array(0);
        const range = getOptions?.range;
        const slice = range ? source.slice(range.offset, range.length ? range.offset + range.length : undefined) : source;
        return { arrayBuffer: async () => slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) };
      },
      delete: async (key: string) => { deleted.push(key); },
    },
    RATE_LIMITER: {
      idFromName: (name: string) => name,
      get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
    },
  };
  if (options.images !== 'none' && options.images !== undefined) env.IMAGES = { input: () => ({ transform }) };
  return { env, stored, deleted, transform };
}

function stubAuth(snapshot: Record<string, unknown> | null = {
  level: 1,
  restricted_dm: false,
  restricted_comment: false,
  restricted_post: false,
  strikes: 0,
}) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
    if (url.includes('/rpc/has_pending_compliance')) return Response.json(false);
    if (url.includes('/rpc/trust_my_snapshot') || url.includes('/rpc/trust_can_post')) {
      if (snapshot === null) return new Response(JSON.stringify({ message: 'missing' }), { status: 500 });
      if (url.includes('/rpc/trust_can_post')) return Response.json(1);
      return Response.json(snapshot);
    }
    throw new Error(`unexpected ${url}`);
  }));
}

function upload(bytes: Uint8Array, type: string, name: string, fields: Record<string, string> = { bucket: 'avatars' }) {
  const form = new FormData();
  form.set('file', new File([bytes], name, { type }));
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return new Request('https://immitrip.com/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: form });
}
const send = (request: Request, env: unknown) => worker.fetch(request, env as any, { waitUntil: vi.fn() } as any);

afterEach(() => vi.unstubAllGlobals());

describe('/api/upload — images are stored by what they measure', () => {
  it('stores an in-profile image exactly as sent, with resized siblings separate', async () => {
    stubAuth();
    const { env, stored, transform } = makeEnv({ images: 'ok' });
    const source = webp(1600, 1200);
    const response = await send(upload(source, 'image/webp', 'photo.webp'), env);
    expect(response.status).toBe(200);
    const { key } = await response.json() as { key: string };
    const original = stored.find((item) => item.key === key);
    expect(original).toBeDefined();
    expect(Array.from(original!.bytes)).toEqual(Array.from(source));
    expect(original!.contentType).toBe('image/webp');
    expect(transform).toHaveBeenCalled();
  });

  it('re-encodes a raw camera photo on the server and stores THAT, not the original', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(jpeg(4032, 3024), 'image/jpeg', 'IMG_2041.jpg'), env);
    expect(response.status).toBe(200);
    const body = await response.json() as { key: string };
    expect(body.key).toMatch(/\.webp$/);
    const original = stored.find((item) => item.key === body.key);
    expect(original).toBeDefined();
    expect(measureImage(original!.bytes)).toEqual({ format: 'webp', width: 1600, height: 1200 });
    expect(original!.contentType).toBe('image/webp');
  });

  it('refuses an oversized image when it cannot be re-encoded — the original is never the fallback', async () => {
    stubAuth();
    for (const images of ['none', 'fail'] as const) {
      const { env, stored } = makeEnv({ images });
      const response = await send(upload(jpeg(4032, 3024), 'image/jpeg', 'big.jpg'), env);
      expect(response.status).toBe(415);
      expect((await response.json() as { code: string }).code).toBe('image_not_optimized');
      expect(stored).toEqual([]);
    }
  });

  it('refuses a small-pixel image that is heavy in bytes unless it can be re-encoded', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'none' });
    const response = await send(upload(png(800, 600, 3 * 1024 * 1024), 'image/png', 'heavy.png'), env);
    expect(response.status).toBe(415);
    expect(stored).toEqual([]);
  });

  it('refuses a decompression bomb without handing it to the image service', async () => {
    stubAuth();
    const { env, stored, transform } = makeEnv({ images: 'ok' });
    const response = await send(upload(png(30_000, 30_000), 'image/png', 'bomb.png'), env);
    expect(response.status).toBe(415);
    expect((await response.json() as { code: string }).code).toBe('image_dimensions');
    expect(transform).not.toHaveBeenCalled();
    expect(stored).toEqual([]);
  });

  it('refuses a file that has an image signature and something else behind it', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'ok' });
    const fake = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...text('<script>alert(1)</script>      ')]);
    const response = await send(upload(fake, 'image/png', 'x.png'), env);
    expect(response.status).toBe(415);
    expect(stored).toEqual([]);
  });

  it('names the stored object from the measured format, not from the file name', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'ok' });
    // A real PNG sent under an executable-looking name.
    const response = await send(upload(png(640, 480), 'image/png', 'avatar.html'), env);
    expect(response.status).toBe(200);
    expect(stored[0].key).toMatch(/\.png$/);
    expect(stored[0].contentType).toBe('image/png');
  });

  it('refuses an image above the input ceiling outright', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(png(1000, 1000, 15 * 1024 * 1024 + 1), 'image/png', 'huge.png'), env);
    expect(response.status).toBe(413);
    expect(stored).toEqual([]);
  });

  it('lets a private document keep more pixels than a public image', async () => {
    stubAuth();
    const { env, stored, transform } = makeEnv({ images: 'ok' });
    const scan = jpeg(2400, 1800);
    const response = await send(upload(scan, 'image/jpeg', 'passport.jpg', { bucket: 'journey', visibility: 'private' }), env);
    expect(response.status).toBe(200);
    expect(transform).not.toHaveBeenCalled();
    expect(Array.from(stored[0].bytes)).toEqual(Array.from(scan));
  });
});

function uploadRaw(bytes: Uint8Array, type: string, name: string, fields: { bucket: string; visibility?: string }) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': type,
    'X-Upload-Bucket': fields.bucket,
    'X-Upload-Filename': name,
  };
  if (fields.visibility) headers['X-Upload-Visibility'] = fields.visibility;
  return new Request('https://immitrip.com/api/upload', { method: 'POST', headers, body: bytes });
}

describe('/api/upload — raw body (no multipart) is the browser path', () => {
  it('stores an in-profile WebP sent as a raw body with X-Upload-Bucket', async () => {
    stubAuth();
    const { env, stored, transform } = makeEnv({ images: 'ok' });
    const source = webp(1600, 1200);
    const response = await send(uploadRaw(source, 'image/webp', 'photo.webp', { bucket: 'stories' }), env);
    expect(response.status).toBe(200);
    const { key } = await response.json() as { key: string };
    expect(key.startsWith(`stories/${USER_ID}/`)).toBe(true);
    const original = stored.find((item) => item.key === key);
    expect(original).toBeDefined();
    expect(Array.from(original!.bytes)).toEqual(Array.from(source));
    expect(transform).toHaveBeenCalled();
  });

  it('returns JSON (not an HTML 500) when R2 refuses the put', async () => {
    stubAuth();
    const { env } = makeEnv({ images: 'ok' });
    env.MEDIA.put = async () => {
      throw new Error('Please enable R2 through the Cloudflare Dashboard (10042)');
    };
    const response = await send(uploadRaw(webp(800, 600), 'image/webp', 'x.webp', { bucket: 'avatars' }), env);
    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toMatch(/application\/json/);
    expect(await response.json()).toMatchObject({ code: 'storage_unavailable' });
  });
});

describe('/api/upload — chat photos get a tiny LQIP sibling', () => {
  it('stores uuid.lqip.webp next to chat_images and group-images uploads', async () => {
    stubAuth();
    for (const bucket of ['chat_images', 'group-images'] as const) {
      const { env, stored, transform } = makeEnv({ images: 'ok' });
      const source = webp(800, 600);
      const response = await send(upload(source, 'image/webp', 'chat.webp', { bucket }), env);
      expect(response.status).toBe(200);
      const { key } = await response.json() as { key: string };
      expect(key.startsWith(`${bucket}/${USER_ID}/`)).toBe(true);
      const lqip = stored.find((item) => item.key === key.replace(/\.[a-z0-9]+$/i, '.lqip.webp'));
      expect(lqip).toBeDefined();
      expect(lqip!.contentType).toBe('image/webp');
      expect(transform).toHaveBeenCalled();
    }
  });

  it('still accepts the full chat photo when LQIP generation is unavailable', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'none' });
    const source = webp(800, 600);
    const response = await send(upload(source, 'image/webp', 'chat.webp', { bucket: 'chat_images' }), env);
    expect(response.status).toBe(200);
    expect(stored).toHaveLength(1);
    expect(stored[0].key.startsWith(`chat_images/${USER_ID}/`)).toBe(true);
  });
});

describe('/api/upload — a story image waits for standing', () => {
  it('refuses a new account before anything is stored', async () => {
    stubAuth({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'story.webp', { bucket: 'stories' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_L0_PUBLISH' });
    expect(stored).toEqual([]);
  });

  it('refuses an accommodation photo below level 2', async () => {
    stubAuth({
      level: 1,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'room.webp', { bucket: 'accommodation-photos' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_L2_CREATE' });
    expect(stored).toEqual([]);
  });

  it('stores an accommodation photo for a level 2 account', async () => {
    stubAuth({
      level: 2,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'room.webp', { bucket: 'accommodation-photos' }), env);
    expect(response.status).toBe(200);
    expect(stored.length).toBeGreaterThan(0);
  });

  it('refuses a chat photo when messaging is restricted', async () => {
    stubAuth({
      level: 1,
      restricted_dm: true,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(400, 400), 'image/webp', 'chat.webp', { bucket: 'chat_images' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_RESTRICTED' });
    expect(stored).toEqual([]);
  });

  it('refuses a group photo when comments are restricted', async () => {
    stubAuth({
      level: 1,
      restricted_dm: false,
      restricted_comment: true,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(400, 400), 'image/webp', 'group.webp', { bucket: 'group-images' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_RESTRICTED' });
    expect(stored).toEqual([]);
  });

  it('refuses a voice note when comments are restricted', async () => {
    stubAuth({
      level: 1,
      restricted_dm: false,
      restricted_comment: true,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv();
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const response = await send(upload(webm, 'audio/webm', 'note.webm', { bucket: 'audios' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_RESTRICTED' });
    expect(stored).toEqual([]);
  });

  it('still stores a voice note for a new account that may comment', async () => {
    stubAuth({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv();
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const response = await send(upload(webm, 'audio/webm', 'note.webm', { bucket: 'audios' }), env);
    expect(response.status).toBe(200);
    expect(stored.length).toBeGreaterThan(0);
  });

  it('refuses a publicity screen from a new account before anything is stored', async () => {
    stubAuth({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'screen.webp', { bucket: 'publicity-screens' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_L0_PUBLISH' });
    expect(stored).toEqual([]);
  });

  it('refuses a publicity screen when publishing is restricted', async () => {
    stubAuth({
      level: 1,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: true,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'screen.webp', { bucket: 'publicity-screens' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_RESTRICTED' });
    expect(stored).toEqual([]);
  });

  it('stores a publicity screen for an account that may publish', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'screen.webp', { bucket: 'publicity-screens' }), env);
    expect(response.status).toBe(200);
    expect(stored.length).toBeGreaterThan(0);
  });

  it('refuses publicity media from a new account before anything is stored', async () => {
    stubAuth({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'ad.webp', { bucket: 'publicity' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_L0_PUBLISH' });
    expect(stored).toEqual([]);
  });

  it('refuses publicity media when publishing is restricted', async () => {
    stubAuth({
      level: 1,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: true,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'ad.webp', { bucket: 'publicity' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_RESTRICTED' });
    expect(stored).toEqual([]);
  });

  it('stores publicity media for an account that may publish', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(800, 600), 'image/webp', 'ad.webp', { bucket: 'publicity' }), env);
    expect(response.status).toBe(200);
    expect(stored.length).toBeGreaterThan(0);
  });

  it('refuses a business profile image from a new account before anything is stored', async () => {
    stubAuth({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(400, 400), 'image/webp', 'logo.webp', { bucket: 'business_profile_images' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_L0_PUBLISH' });
    expect(stored).toEqual([]);
  });

  it('refuses a business profile image when publishing is restricted', async () => {
    stubAuth({
      level: 1,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: true,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(400, 400), 'image/webp', 'logo.webp', { bucket: 'business_profile_images' }), env);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'TRUST_RESTRICTED' });
    expect(stored).toEqual([]);
  });

  it('stores a business profile image for an account that may publish', async () => {
    stubAuth();
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(400, 400), 'image/webp', 'logo.webp', { bucket: 'business_profile_images' }), env);
    expect(response.status).toBe(200);
    expect(stored.length).toBeGreaterThan(0);
  });

  it('still stores an avatar for a new account', async () => {
    stubAuth({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const { env, stored } = makeEnv({ images: 'ok' });
    const response = await send(upload(webp(400, 400), 'image/webp', 'avatar.webp'), env);
    expect(response.status).toBe(200);
    expect(stored.length).toBeGreaterThan(0);
  });
});

describe('/api/upload — video cannot use this route to skip the delivery profile', () => {
  it('refuses WebM, which the server cannot measure', async () => {
    stubAuth();
    const { env, stored } = makeEnv();
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const response = await send(upload(webm, 'video/webm', 'clip.webm', { bucket: 'publicity-screens' }), env);
    expect(response.status).toBe(415);
    expect(stored).toEqual([]);
  });

  it('removes an MP4 it cannot verify, so nothing unmeasured stays addressable', async () => {
    stubAuth();
    // `ftyp` and nothing else: passes the signature check, fails the probe.
    const mp4 = new Uint8Array([0, 0, 0, 16, ...text('ftyp'), ...text('isom'), 0, 0, 2, 0]);
    const { env, stored, deleted } = makeEnv({ probe: mp4 });
    const response = await send(upload(mp4, 'video/mp4', 'clip.mp4', { bucket: 'publicity-screens' }), env);
    expect(response.status).toBe(415);
    expect(stored).toHaveLength(1);
    expect(deleted).toEqual([stored[0].key]);
  });
});
