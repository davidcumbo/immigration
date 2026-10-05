import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

/** HIMMIH Talent CV uploads through the existing /api/upload route (bucket talent-cv). */
const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOKEN = `${part({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${part({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

function makeEnv() {
  const puts: string[] = [];
  return {
    puts,
    env: {
      SUPABASE_URL: 'https://db.test',
      SUPABASE_ANON_KEY: 'anon',
      SIGNING_SECRET: 'test-secret-123',
      MEDIA: { put: async (key: string) => { puts.push(key); return null; } },
      RATE_LIMITER: {
        idFromName: (name: string) => name,
        get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
      },
    } as any,
  };
}

function stubAuth() {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
    if (url.includes('/rpc/has_pending_compliance')) return Response.json(false);
    throw new Error(`unexpected ${url}`);
  }));
}

function upload(bytes: Uint8Array, type: string, fields: Record<string, string>) {
  const form = new FormData();
  form.set('file', new File([bytes], 'cv.pdf', { type }));
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return new Request('https://immitrip.com/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: form });
}

const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');

afterEach(() => vi.unstubAllGlobals());

describe('Talent CV uploads', () => {
  it('stores a private PDF under the uploader\'s own talent-cv prefix', async () => {
    stubAuth();
    const { env, puts } = makeEnv();
    const response = await worker.fetch(upload(PDF, 'application/pdf', { bucket: 'talent-cv', visibility: 'private' }), env, { waitUntil: vi.fn() } as any);
    expect(response.status).toBe(200);
    const body = await response.json() as { key: string };
    expect(body.key).toMatch(new RegExp(`^private/talent-cv/${USER_ID}/[0-9a-f-]{36}\\.pdf$`));
    expect(puts).toEqual([body.key]);
  });

  it('refuses a public CV, a non-PDF type and a disguised file', async () => {
    stubAuth();
    const { env, puts } = makeEnv();
    const cases = [
      upload(PDF, 'application/pdf', { bucket: 'talent-cv', visibility: 'public' }),
      upload(PDF, 'application/msword', { bucket: 'talent-cv', visibility: 'private' }),
      upload(new TextEncoder().encode('<html><script>alert(1)</script>'), 'application/pdf', { bucket: 'talent-cv', visibility: 'private' }),
    ];
    for (const request of cases) {
      expect((await worker.fetch(request, env, { waitUntil: vi.fn() } as any)).status).toBe(415);
    }
    expect(puts).toEqual([]);
  });

  it('refuses a CV larger than 5 MB', async () => {
    stubAuth();
    const { env, puts } = makeEnv();
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PDF);
    const response = await worker.fetch(upload(big, 'application/pdf', { bucket: 'talent-cv', visibility: 'private' }), env, { waitUntil: vi.fn() } as any);
    expect(response.status).toBe(415);
    expect(puts).toEqual([]);
  });
});

describe('Professional Profile photos', () => {
  // A real PNG header (signature + IHDR with 400x400): the upload route now reads the dimensions
  // out of the bytes, so a bare signature is no longer an image as far as it is concerned.
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0x90, 0, 0, 1, 0x90, 8, 2, 0, 0, 0]);
  function photo(bytes: Uint8Array, type: string, fields: Record<string, string>) {
    const form = new FormData();
    form.set('file', new File([bytes], 'photo.png', { type }));
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return new Request('https://immitrip.com/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: form });
  }

  it('stores a public image under the uploader\'s own talent-photos prefix, with an extension from its type', async () => {
    stubAuth();
    const { env, puts } = makeEnv();
    const response = await worker.fetch(photo(PNG, 'image/png', { bucket: 'talent-photos' }), env, { waitUntil: vi.fn() } as any);
    expect(response.status).toBe(200);
    const body = await response.json() as { key: string; url: string };
    expect(body.key).toMatch(new RegExp(`^talent-photos/${USER_ID}/[0-9a-f-]{36}\\.png$`));
    expect(body.url).toBe(`/media/${body.key}`);
    expect(puts).toEqual([body.key]);
  });

  it('refuses a private photo, a GIF, a PDF and a disguised file', async () => {
    stubAuth();
    const { env, puts } = makeEnv();
    for (const request of [
      photo(PNG, 'image/png', { bucket: 'talent-photos', visibility: 'private' }),
      photo(new TextEncoder().encode('GIF89a'), 'image/gif', { bucket: 'talent-photos' }),
      photo(PDF, 'application/pdf', { bucket: 'talent-photos' }),
      photo(new TextEncoder().encode('<svg onload=alert(1)>'), 'image/png', { bucket: 'talent-photos' }),
    ]) {
      expect((await worker.fetch(request, env, { waitUntil: vi.fn() } as any)).status).toBe(415);
    }
    expect(puts).toEqual([]);
  });
});
