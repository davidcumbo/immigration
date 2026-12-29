import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { SHORTS_HARD_LIMITS } from './shorts';
import { STORY_VIDEO_LIMITS } from './storyVideo';

/**
 * The routes that write media other than /api/upload: a Short's and a video story's upload
 * parts and poster frames, and the member's own delete. Pinned here:
 *
 *   - a body is read through the route's own cap, so a chunked request (no Content-Length)
 *     is stopped as it crosses the cap instead of being buffered whole;
 *   - a poster is measured like any image upload — a frame that declares more pixels than
 *     the image profile accepts as it is never reaches the bucket;
 *   - a bank-transfer selfie is staff-held evidence the member cannot delete.
 */
const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const SHORT_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const STORY_ID = 'e6f6b4d0-9999-4a11-9999-abcdefabcdef';
const PAGE_ID = '11111111-2222-3333-4444-555555555555';
const UPLOAD_ID = '66666666-7777-4888-9999-000000000000';
const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = `${part({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${part({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

const text = (value: string) => Array.from(value, (c) => c.charCodeAt(0));
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
/** A WebP (VP8X) header declaring the given canvas — all the image profile reads. */
function webp(width: number, height: number) {
  return new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]);
}
/** A PNG whose IHDR declares the given size — what Safari hands back for a WebP request. */
function png(width: number, height: number) {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...text('IHDR'), ...be32(width), ...be32(height), 8, 2, 0, 0, 0]);
}

/**
 * A chunked request body (no Content-Length) that produces `total` bytes, counting how many the
 * server actually pulled and whether it cancelled the rest.
 */
function chunkedBody(total: number, chunk = 256 * 1024) {
  const seen = { pulled: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.pulled >= total) { controller.close(); return; }
      const size = Math.min(chunk, total - seen.pulled);
      seen.pulled += size;
      controller.enqueue(new Uint8Array(size).fill(7));
    },
    cancel() { seen.cancelled = true; },
  });
  return { stream, seen };
}

function makeEnv() {
  const uploadPart = vi.fn(async (_n: number, _bytes: unknown) => ({ etag: 'etag-1' }));
  const put = vi.fn(async (_key: string, _body: unknown, _options?: { httpMetadata?: { contentType?: string } }) => null);
  const remove = vi.fn(async (_key: string) => {});
  const env: any = {
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon',
    SIGNING_SECRET: 'test-secret-123',
    MEDIA: { put, delete: remove, resumeMultipartUpload: () => ({ uploadPart }) },
    RATE_LIMITER: { idFromName: (name: string) => name, get: () => ({ fetch: async () => Response.json({ allowed: true }) }) },
  };
  return { env, uploadPart, put, remove };
}

function stubBackend() {
  const session = {
    id: UPLOAD_ID, status: 'uploading', r2_multipart_id: 'mpu-1', parts_total: 3, parts: [],
    part_size_bytes: 8 * 1024 * 1024, upload_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
    if (url.includes('/rest/v1/rpc/trust_my_snapshot')) {
      return Response.json({
        level: 1,
        restricted_dm: false,
        restricted_comment: false,
        restricted_post: false,
        strikes: 0,
      });
    }
    if (url.includes('/rest/v1/short_uploads?')) {
      return Response.json([{ ...session, short_id: SHORT_ID, business_page_id: PAGE_ID, r2_temp_key: `shorts/temp/${PAGE_ID}/${UPLOAD_ID}/source` }]);
    }
    if (url.includes('/rest/v1/turismo_story_uploads?')) {
      return Response.json([{ ...session, story_id: STORY_ID, user_id: USER_ID, r2_temp_key: `stories/temp/${USER_ID}/${UPLOAD_ID}/source` }]);
    }
    if (url.includes('/rpc/shorts_record_upload_progress') || url.includes('/rpc/story_video_record_upload_progress')) {
      return Response.json({ success: true, parts_completed: 1, parts_total: 3 });
    }
    if (url.includes('/rest/v1/shorts?')) return Response.json([{ business_page_id: PAGE_ID }]);
    if (url.includes('/rpc/shorts_can_manage_page')) return Response.json(true);
    if (url.includes('/rpc/shorts_set_poster')) return Response.json({ success: true });
    if (url.includes('/rest/v1/turismo_posts?')) return Response.json([{ user_id: USER_ID, media_type: 'video', status: 'draft' }]);
    throw new Error(`unexpected ${url}`);
  }));
}

function send(env: unknown, path: string, method: string, body: BodyInit | null, extra: RequestInit = {}) {
  const init: RequestInit & { duplex?: 'half' } = {
    method, body, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/octet-stream' }, ...extra,
  };
  if (body instanceof ReadableStream) init.duplex = 'half';
  return worker.fetch(new Request(`https://immitrip.com${path}`, init), env as any, { waitUntil: vi.fn() } as any);
}

const SHORT_PART = `/api/shorts/upload/part?upload_id=${UPLOAD_ID}&part=1`;
const STORY_PART = `/api/stories/upload/part?upload_id=${UPLOAD_ID}&part=1`;
const SHORT_POSTER = `/api/shorts/poster?short_id=${SHORT_ID}`;
const STORY_POSTER = `/api/stories/poster?story_id=${STORY_ID}`;

afterEach(() => vi.unstubAllGlobals());

describe('upload parts and posters — a chunked body is stopped at the route cap', () => {
  it.each([
    ['a Short part', SHORT_PART, 'PUT', SHORTS_HARD_LIMITS.MAX_PART_BYTES],
    ['a story part', STORY_PART, 'PUT', STORY_VIDEO_LIMITS.MAX_PART_BYTES],
    ['a Short poster', SHORT_POSTER, 'POST', SHORTS_HARD_LIMITS.MAX_POSTER_BYTES],
    ['a story poster', STORY_POSTER, 'POST', STORY_VIDEO_LIMITS.MAX_POSTER_BYTES],
  ])('%s: 413, and the body is not read past the cap', async (_label, path, method, cap) => {
    stubBackend();
    const { env, uploadPart, put } = makeEnv();
    const { stream, seen } = chunkedBody(cap * 4);
    const response = await send(env, path, method, stream);
    expect(response.status).toBe(413);
    expect(seen.pulled).toBeLessThanOrEqual(cap + 512 * 1024);
    expect(seen.cancelled).toBe(true);
    expect(uploadPart).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('still stores a chunked part inside the cap, byte for byte', async () => {
    stubBackend();
    const { env, uploadPart } = makeEnv();
    const { stream } = chunkedBody(3 * 1024 * 1024 + 17);
    const response = await send(env, SHORT_PART, 'PUT', stream);
    expect(response.status).toBe(200);
    expect(uploadPart).toHaveBeenCalledTimes(1);
    const bytes = uploadPart.mock.calls[0][1] as Uint8Array;
    expect(bytes.byteLength).toBe(3 * 1024 * 1024 + 17);
  });

  it.each([['a Short part', SHORT_PART, 'PUT'], ['a story part', STORY_PART, 'PUT'], ['a Short poster', SHORT_POSTER, 'POST']])(
    '%s: an empty body is a 400', async (_label, path, method) => {
      stubBackend();
      const { env, uploadPart, put } = makeEnv();
      const response = await send(env, path, method, new Uint8Array(0));
      expect(response.status).toBe(400);
      expect(uploadPart).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
    },
  );
});

describe('posters are measured like every image upload', () => {
  it.each([['Short', SHORT_POSTER], ['story', STORY_POSTER]])(
    'a %s poster declaring 16383x16383 in a few bytes is refused and never stored', async (_label, path) => {
      stubBackend();
      const { env, put } = makeEnv();
      const response = await send(env, path, 'POST', webp(16383, 16383));
      expect(response.status).toBe(415);
      expect((await response.json() as { code: string }).code).toBe('image_dimensions');
      expect(put).not.toHaveBeenCalled();
    },
  );

  it('refuses a poster larger than the profile keeps as it is — a poster is never re-encoded', async () => {
    stubBackend();
    const { env, put } = makeEnv();
    const response = await send(env, SHORT_POSTER, 'POST', png(4000, 3000));
    expect(response.status).toBe(415);
    expect(put).not.toHaveBeenCalled();
  });

  it('refuses bytes that carry an image signature and nothing readable behind it', async () => {
    stubBackend();
    const { env, put } = makeEnv();
    const response = await send(env, STORY_POSTER, 'POST', new Uint8Array([0xff, 0xd8, 0xff, ...text('<svg onload=alert(1)>')]));
    expect(response.status).toBe(415);
    expect(put).not.toHaveBeenCalled();
  });

  it('stores an honest 720p Short poster under the measured type', async () => {
    stubBackend();
    const { env, put } = makeEnv();
    const response = await send(env, SHORT_POSTER, 'POST', webp(720, 1280));
    expect(response.status).toBe(200);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe(`shorts/thumbnails/${SHORT_ID}/poster.webp`);
    expect(put.mock.calls[0][2]?.httpMetadata?.contentType).toBe('image/webp');
  });

  it('stores the PNG Safari sends for a story poster as a PNG', async () => {
    stubBackend();
    const { env, put } = makeEnv();
    const response = await send(env, STORY_POSTER, 'POST', png(720, 1280));
    expect(response.status).toBe(200);
    expect(put.mock.calls[0][0]).toBe(`stories/${USER_ID}/${STORY_ID}/poster.png`);
    expect(put.mock.calls[0][2]?.httpMetadata?.contentType).toBe('image/png');
  });
});

describe('/api/delete — a bank-transfer selfie is not the member\'s to delete', () => {
  const remove = (env: unknown, key: string) =>
    send(env, '/api/delete', 'POST', JSON.stringify({ key }), {
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    });

  it('refuses the member\'s own transfer evidence, which staff keep until the retention task', async () => {
    stubBackend();
    const { env, remove: deleted } = makeEnv();
    const response = await remove(env, `private/transfer-evidence/${USER_ID}/${UPLOAD_ID}.jpg`);
    expect(response.status).toBe(403);
    expect(deleted).not.toHaveBeenCalled();
  });

  it('still deletes the member\'s own uploads, public and private', async () => {
    stubBackend();
    const { env, remove: deleted } = makeEnv();
    for (const key of [`avatars/${USER_ID}/${UPLOAD_ID}.webp`, `private/journey/${USER_ID}/${UPLOAD_ID}.pdf`]) {
      expect((await remove(env, key)).status).toBe(200);
      expect(deleted).toHaveBeenCalledWith(key);
    }
  });
});
