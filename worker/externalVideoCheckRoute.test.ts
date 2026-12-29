import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { signExternalVideoCheck } from './externalVideoSignature';

const encodeTestJwtPart = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const USER_ID = '00000000-0000-4000-8000-00000000a201';
const TEST_JWT = `${encodeTestJwtPart({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encodeTestJwtPart({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;
const KEY = 'test-only-signing-key-0123456789abcdef0123456789';
const VIDEO_ID = 'abcdefghijk';

const allowingRateLimiter = {
  idFromName: (name: string) => name,
  get: () => ({ fetch: async () => new Response(JSON.stringify({ allowed: true }), { status: 200 }) }),
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubCheckFetch(options: { videoFound: boolean; recordOk: boolean }) {
  const rpcBodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
    if (url.includes('youtube.com/oembed')) {
      if (!options.videoFound) return new Response('missing', { status: 404 });
      return Response.json({ title: 'Pedido de visto' });
    }
    if (url.includes('/rest/v1/rpc/trust_record_external_video_check')) {
      rpcBodies.push(JSON.parse(String(init?.body ?? '{}')));
      if (!options.recordOk) return new Response(JSON.stringify({ message: 'no' }), { status: 503 });
      return Response.json({ ok: true });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }));
  return rpcBodies;
}

async function check(env: Record<string, unknown> = {}) {
  return worker.fetch(
    new Request('https://example.test/api/social/external-video/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_JWT}` },
      body: JSON.stringify({ videoId: VIDEO_ID, title: 'Viagem', content: 'Nota' }),
    }),
    {
      SUPABASE_URL: 'https://db.test',
      SUPABASE_ANON_KEY: 'anon-key',
      RATE_LIMITER: allowingRateLimiter,
      AI_REVIEW_SIGNING_KEY: KEY,
      ...env,
    } as any,
    { waitUntil: vi.fn() } as any,
  );
}

describe('external video check route', () => {
  it('records a signed check after the video is confirmed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T04:00:00.000Z'));
    const rpcBodies = stubCheckFetch({ videoFound: true, recordOk: true });
    const response = await check();
    const body = await response.json() as { ok: boolean; title: string };
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, title: 'Pedido de visto' });
    expect(rpcBodies).toHaveLength(1);
    const issuedAtMs = Date.parse('2026-12-22T04:00:00.000Z');
    expect(rpcBodies[0]).toEqual({
      p_video_id: VIDEO_ID,
      p_issued_at_ms: issuedAtMs,
      p_signature: await signExternalVideoCheck(KEY, { userId: USER_ID, videoId: VIDEO_ID, issuedAtMs }),
    });
  });

  it('refuses a video check from a new account', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
      if (url.includes('/rest/v1/rpc/trust_my_snapshot')) {
        return Response.json({
          level: 0,
          restricted_dm: false,
          restricted_comment: false,
          restricted_post: false,
          strikes: 0,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }));
    const response = await check();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(403);
    expect(body.code).toBe('TRUST_L0_PUBLISH');
  });

  it('does not record a check when the video is missing', async () => {
    const rpcBodies = stubCheckFetch({ videoFound: false, recordOk: true });
    const response = await check();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(422);
    expect(body.code).toBe('EXTERNAL_VIDEO_MISSING');
    expect(rpcBodies).toHaveLength(0);
  });

  it('refuses to confirm when the check cannot be saved', async () => {
    stubCheckFetch({ videoFound: true, recordOk: false });
    const response = await check();
    const body = await response.json() as { code: string };
    expect(response.status).toBe(503);
    expect(body.code).toBe('EXTERNAL_VIDEO_UNCONFIRMED');
  });

  it('refuses to confirm when the signing key is missing', async () => {
    const rpcBodies = stubCheckFetch({ videoFound: true, recordOk: true });
    const response = await check({ AI_REVIEW_SIGNING_KEY: undefined });
    const body = await response.json() as { code: string };
    expect(response.status).toBe(503);
    expect(body.code).toBe('EXTERNAL_VIDEO_UNCONFIRMED');
    expect(rpcBodies).toHaveLength(0);
  });
});
