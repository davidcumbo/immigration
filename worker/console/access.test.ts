import { beforeAll, describe, expect, it } from 'vitest';
import { createAccessKeySource, validAccessConfig, verifyAccessJwt } from './access';
import { createTestAccess, TEST_ACCESS_CONFIG as CONFIG, TEST_AUD as AUD, TEST_TEAM_DOMAIN as TEAM, type TestAccess } from './accessTestKit';
import { bytesToBase64Url } from '../sso/core';

const NOW = 1_800_000_000;
const part = (value: unknown) => bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));

let access: TestAccess;
const token = (claims: Record<string, unknown> = {}, header: Record<string, unknown> = {}, foreignKey = false) =>
  access.token(NOW, claims, header, foreignKey);
const source = () => access.source(() => NOW * 1000);

beforeAll(async () => {
  access = await createTestAccess();
});

describe('Cloudflare Access token verification', () => {
  it('returns the person (lower-case e-mail) for a valid application token', async () => {
    expect(await verifyAccessJwt(await token(), CONFIG, source(), NOW)).toMatchObject({ email: 'ana@example.com' });
  });

  it('refuses a token signed by any other key, or with the signature of another token', async () => {
    expect(await verifyAccessJwt(await token({}, {}, true), CONFIG, source(), NOW)).toBeNull();
    const [head, , signature] = (await token()).split('.');
    const forgedBody = part({ aud: [AUD], email: 'boss@example.com', sub: 'x', iss: TEAM, type: 'app', exp: NOW + 3600 });
    expect(await verifyAccessJwt(`${head}.${forgedBody}.${signature}`, CONFIG, source(), NOW)).toBeNull();
  });

  it('pins RS256: "none", HS256 or a missing kid are refused before any key is used', async () => {
    const [, body] = (await token()).split('.');
    for (const header of [{ alg: 'none', kid: 'kid-1' }, { alg: 'HS256', kid: 'kid-1' }, { alg: 'RS256' }]) {
      expect(await verifyAccessJwt(`${part(header)}.${body}.AAAA`, CONFIG, source(), NOW)).toBeNull();
    }
    // Even with a signature our RSA key really made: a header naming any other algorithm is refused.
    for (const alg of ['HS256', 'none', 'PS256']) {
      expect(await verifyAccessJwt(await token({}, { alg }), CONFIG, source(), NOW), alg).toBeNull();
    }
  });

  it('refuses another audience, issuer or token type', async () => {
    const keys = source();
    expect(await verifyAccessJwt(await token({ aud: ['b'.repeat(64)] }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ iss: 'https://evil.cloudflareaccess.com' }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ type: 'org' }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ aud: AUD }), CONFIG, keys, NOW)).not.toBeNull();
  });

  it('refuses expired tokens and tokens from the future, with a minute of clock skew', async () => {
    const keys = source();
    expect(await verifyAccessJwt(await token({ exp: NOW - 61 }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ exp: NOW - 30 }), CONFIG, keys, NOW)).not.toBeNull();
    expect(await verifyAccessJwt(await token({ iat: NOW + 120 }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ nbf: NOW + 120 }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ exp: undefined }), CONFIG, keys, NOW)).toBeNull();
  });

  it('refuses a service token: no person behind it', async () => {
    const keys = source();
    expect(await verifyAccessJwt(await token({ sub: '', email: undefined, common_name: 'client-id.access' }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ email: '' }), CONFIG, keys, NOW)).toBeNull();
    expect(await verifyAccessJwt(await token({ sub: '' }), CONFIG, keys, NOW)).toBeNull();
  });

  it('never throws on garbage', async () => {
    for (const value of [null, '', 'a.b', 'a.b.c', '!!.??.**', 'x'.repeat(9000)]) {
      expect(await verifyAccessJwt(value, CONFIG, source(), NOW)).toBeNull();
    }
  });

  it('fails closed when the keys cannot be read', async () => {
    const down = createAccessKeySource(TEAM, (async () => { throw new Error('network'); }) as unknown as typeof fetch, () => NOW * 1000);
    expect(await verifyAccessJwt(await token(), CONFIG, down, NOW)).toBeNull();
    const refused = createAccessKeySource(TEAM, (async () => new Response('no', { status: 500 })) as unknown as typeof fetch, () => NOW * 1000);
    expect(await verifyAccessJwt(await token(), CONFIG, refused, NOW)).toBeNull();
  });

  it('re-reads the keys for an unknown kid at most once a minute', async () => {
    let clock = NOW * 1000;
    const keys = access.source(() => clock);
    expect(await verifyAccessJwt(await token(), CONFIG, keys, NOW)).not.toBeNull();
    expect(keys.reads).toBe(1);
    for (let i = 0; i < 5; i += 1) expect(await verifyAccessJwt(await token({}, { kid: 'rotated' }), CONFIG, keys, NOW)).toBeNull();
    expect(keys.reads).toBe(1);
    clock += 61_000;
    expect(await verifyAccessJwt(await token({}, { kid: 'rotated' }), CONFIG, keys, NOW)).toBeNull();
    expect(keys.reads).toBe(2);
  });

  it('accepts only a well-formed team domain and AUD tag', () => {
    expect(validAccessConfig(TEAM, AUD)).toEqual(CONFIG);
    expect(validAccessConfig(undefined, AUD)).toBeNull();
    expect(validAccessConfig('http://himmih-test.cloudflareaccess.com', AUD)).toBeNull();
    expect(validAccessConfig('https://evil.example', AUD)).toBeNull();
    expect(validAccessConfig(TEAM, 'short')).toBeNull();
  });
});
