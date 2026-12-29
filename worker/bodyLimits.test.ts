import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { SIGNED_URL_TTL, hasPendingCompliance, makeSignedUrl, readBoundedBody } from './index';
describe('actual request body limits', () => {
  it('cancels a chunked stream as soon as its real size exceeds the cap', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(4)); }, cancel,
    });
    const request = new Request('https://test/api/upload', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    await expect(readBoundedBody(request, 7)).rejects.toThrow(RangeError);
    expect(cancel).toHaveBeenCalledOnce();
  });
  it('accepts the exact ceiling and preserves the bytes', async () => {
    const request = new Request('https://test', { method: 'POST', body: '1234567' });
    expect(new TextDecoder().decode(await readBoundedBody(request, 7))).toBe('1234567');
  });
  it('enforces the ceiling when Content-Length understates the real size', async () => {
    const request = new Request('https://test', { method: 'POST', body: '12345678', headers: { 'Content-Length': '1' } });
    await expect(readBoundedBody(request, 7)).rejects.toThrow(RangeError);
  });
});
describe('private document cache policy', () => {
  it('does not allow a browser cache to retain signed private documents', async () => {
    const env: any = { SIGNING_SECRET: 'test-secret', MEDIA: { get: async () => ({ body: 'private', httpEtag: 'etag', writeHttpMetadata() {} }) } };
    const url = await makeSignedUrl('https://test', 'private/journey/user/document.pdf', env);
    const response = await worker.fetch(new Request(url), env, { waitUntil: vi.fn() } as any);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('mints private document URLs that expire in five minutes', async () => {
    expect(SIGNED_URL_TTL).toBe(300);
    const env: any = { SIGNING_SECRET: 'test-secret' };
    const before = Math.floor(Date.now() / 1000);
    const url = await makeSignedUrl('https://test', 'private/journey/user/document.pdf', env);
    const after = Math.floor(Date.now() / 1000);
    const exp = Number(new URL(url).searchParams.get('exp'));
    expect(exp).toBeGreaterThanOrEqual(before + SIGNED_URL_TTL);
    expect(exp).toBeLessThanOrEqual(after + SIGNED_URL_TTL);
  });
});

afterEach(() => vi.unstubAllGlobals());
describe('compliance authorization fails closed', () => {
  const env: any = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'test' };
  it.each([null, {}, 'false'])('rejects malformed successful responses', async (value) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(value)));
    await expect(hasPendingCompliance('token', env)).rejects.toThrow('Compliance verification unavailable');
  });
  it('rejects an upstream error instead of unlocking the account', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    await expect(hasPendingCompliance('token', env)).rejects.toThrow();
  });
  it('propagates network failure instead of unlocking the account', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network'); }));
    await expect(hasPendingCompliance('token', env)).rejects.toThrow();
  });
  it.each([true, false])('honors an explicit boolean decision', async (value) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(value)));
    await expect(hasPendingCompliance('token', env)).resolves.toBe(value);
  });
});
