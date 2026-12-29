import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FILE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const encode = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = `${encode({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encode({ sub: OWNER, exp: 4_102_444_800 })}.AA`;

function stub(userId: string, staff: boolean) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return Response.json({ id: userId });
    if (url.includes('/rest/v1/rpc/specialist_verification_is_staff')) return Response.json(staff);
    throw new Error(`unexpected ${url}`);
  }));
}

async function sign(key: string) {
  return worker.fetch(
    new Request('https://immitrip.com/api/specialist-docs/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ key }),
    }),
    {
      SIGNING_SECRET: 'test-secret',
      SUPABASE_URL: 'https://db.test',
      SUPABASE_ANON_KEY: 'anon',
    } as any,
    { waitUntil: vi.fn() } as any,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('POST /api/specialist-docs/sign', () => {
  it('lets the owner sign their own private document', async () => {
    stub(OWNER, false);
    const response = await sign(`private/specialist-docs/${OWNER}/${FILE}.jpg`);
    expect(response.status).toBe(200);
    const body = await response.json() as { url: string };
    expect(body.url).toContain(`/private/specialist-docs/${OWNER}/${FILE}.jpg`);
  });

  it('refuses a document whose file name repeats the caller id', async () => {
    stub(OWNER, false);
    const response = await sign(`private/specialist-docs/${OTHER}/${OWNER}.jpg`);
    expect(response.status).toBe(403);
  });

  it('lets staff sign another account document', async () => {
    stub(OWNER, true);
    const response = await sign(`private/specialist-docs/${OTHER}/${FILE}.jpg`);
    expect(response.status).toBe(200);
  });
});
