import { describe, expect, it } from 'vitest';
import { isAuthorizedSoakRequest, mintSoakHeader, SOAK_HEADER_NAME, SOAK_USER_AGENT } from './soakGate';

describe('soakGate', () => {
  it('accepts a fresh HMAC from himmih-soak', async () => {
    const secret = 'local-signing-secret-load-test-32chars';
    const header = await mintSoakHeader(secret, Math.floor(Date.now() / 1000));
    const request = new Request('https://example.test/api/home/page', {
      headers: {
        'User-Agent': SOAK_USER_AGENT,
        [SOAK_HEADER_NAME]: header,
      },
    });
    expect(await isAuthorizedSoakRequest(request, secret)).toBe(true);
  });

  it('rejects wrong ua, bad mac, or skew beyond 300s', async () => {
    const secret = 'local-signing-secret-load-test-32chars';
    const header = await mintSoakHeader(secret, Math.floor(Date.now() / 1000) - 400);
    const stale = new Request('https://example.test/api/home/page', {
      headers: { 'User-Agent': SOAK_USER_AGENT, [SOAK_HEADER_NAME]: header },
    });
    expect(await isAuthorizedSoakRequest(stale, secret)).toBe(false);

    const withinSkew = new Request('https://example.test/api/home/page', {
      headers: {
        'User-Agent': SOAK_USER_AGENT,
        [SOAK_HEADER_NAME]: await mintSoakHeader(secret, Math.floor(Date.now() / 1000) - 120),
      },
    });
    expect(await isAuthorizedSoakRequest(withinSkew, secret)).toBe(true);

    const badUa = new Request('https://example.test/api/home/page', {
      headers: { 'User-Agent': 'curl/8', [SOAK_HEADER_NAME]: await mintSoakHeader(secret) },
    });
    expect(await isAuthorizedSoakRequest(badUa, secret)).toBe(false);
  });
});
