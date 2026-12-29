import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

const encodeTestJwtPart = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TEST_JWT = `${encodeTestJwtPart({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encodeTestJwtPart({ sub: 'user-1', exp: 4_102_444_800 })}.AA`;
const STORY_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

const allowingRateLimiter = {
  idFromName: (name: string) => name,
  get: () => ({ fetch: async () => new Response(JSON.stringify({ allowed: true }), { status: 200 }) }),
};

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubPublishFetch(snapshot: Record<string, unknown> | null) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/auth/v1/user')) return Response.json({ id: 'user-1' });
    if (url.includes('/rest/v1/rpc/has_pending_compliance')) return Response.json(false);
    if (url.includes('/rest/v1/rpc/trust_my_snapshot')) {
      if (snapshot === null) return new Response(JSON.stringify({ message: 'missing' }), { status: 500 });
      return Response.json(snapshot);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }));
  return calls;
}

async function publish() {
  return worker.fetch(
    new Request('https://example.test/api/stories/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_JWT}` },
      body: JSON.stringify({ story_id: STORY_ID }),
    }),
    {
      SUPABASE_URL: 'https://db.test',
      SUPABASE_ANON_KEY: 'anon-key',
      RATE_LIMITER: allowingRateLimiter,
      MEDIA: { head: async () => { throw new Error('media must not be read before the trust gate'); } },
    } as any,
    { waitUntil: vi.fn() } as any,
  );
}

async function initUpload() {
  return worker.fetch(
    new Request('https://example.test/api/stories/upload/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_JWT}` },
      body: JSON.stringify({ size_bytes: 1024 }),
    }),
    {
      SUPABASE_URL: 'https://db.test',
      SUPABASE_ANON_KEY: 'anon-key',
      RATE_LIMITER: allowingRateLimiter,
      MEDIA: { createMultipartUpload: async () => { throw new Error('storage must not open before the trust gate'); } },
    } as any,
    { waitUntil: vi.fn() } as any,
  );
}

describe('story upload trust gate', () => {
  it('refuses a new account before opening storage', async () => {
    const calls = stubPublishFetch({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const response = await initUpload();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(403);
    expect(body.code).toBe('TRUST_L0_PUBLISH');
    expect(calls.some((url) => url.includes('story_video_begin_upload'))).toBe(false);
  });

  it('refuses a restricted account before opening storage', async () => {
    const calls = stubPublishFetch({
      level: 2,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: true,
      strikes: 0,
    });
    const response = await initUpload();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(403);
    expect(body.code).toBe('TRUST_RESTRICTED');
    expect(calls.some((url) => url.includes('story_video_begin_upload'))).toBe(false);
  });
});

describe('story publish trust gate', () => {
  it('refuses a restricted account before reading the video', async () => {
    const calls = stubPublishFetch({
      level: 2,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: true,
      strikes: 0,
    });
    const response = await publish();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(403);
    expect(body.code).toBe('TRUST_RESTRICTED');
    expect(calls.some((url) => url.includes('story_video_attach_media'))).toBe(false);
  });

  it('refuses a new account before reading the video', async () => {
    const calls = stubPublishFetch({
      level: 0,
      restricted_dm: false,
      restricted_comment: false,
      restricted_post: false,
      strikes: 0,
    });
    const response = await publish();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(403);
    expect(body.code).toBe('TRUST_L0_PUBLISH');
    expect(calls.some((url) => url.includes('story_video_attach_media'))).toBe(false);
  });

  it('refuses publish when the standing snapshot cannot be read', async () => {
    stubPublishFetch(null);
    const response = await publish();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(403);
    expect(body.code).toBe('TRUST_RESTRICTED');
  });
});
