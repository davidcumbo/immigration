/**
 * Test-only: a stand-in for Cloudflare Access — an RS256 key pair, its certs document, and
 * application tokens signed with it. Imported by the console tests only; nothing in a Worker
 * bundle imports it.
 */
import { createAccessKeySource, type AccessConfig, type AccessKeySource } from './access';
import { bytesToBase64Url } from '../sso/core';

export const TEST_TEAM_DOMAIN = 'https://himmih-test.cloudflareaccess.com';
export const TEST_AUD = 'a'.repeat(64);
export const TEST_ACCESS_CONFIG: AccessConfig = { teamDomain: TEST_TEAM_DOMAIN, audience: TEST_AUD };
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

export interface TestAccess {
  certs: { keys: JsonWebKey[] };
  /** A token for `nowSeconds`, with claims or header fields overridden (undefined removes one). */
  token(nowSeconds: number, claims?: Record<string, unknown>, header?: Record<string, unknown>, foreignKey?: boolean): Promise<string>;
  /** A key source that reads the certs above; `reads` counts how often. */
  source(nowMs: () => number): AccessKeySource & { reads: number };
}

const part = (value: unknown) => bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));

export async function createTestAccess(): Promise<TestAccess> {
  const pair = (await crypto.subtle.generateKey({ ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const foreign = (await crypto.subtle.generateKey({ ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const certs = { keys: [{ ...jwk, kid: 'kid-1', alg: 'RS256', use: 'sig' } as JsonWebKey] };
  return {
    certs,
    async token(nowSeconds, claims = {}, header = {}, foreignKey = false) {
      const head = part({ alg: 'RS256', kid: 'kid-1', typ: 'JWT', ...header });
      const body = part({
        aud: [TEST_AUD],
        email: 'Ana@Example.com',
        sub: '6f1a0c2e-0000-4000-8000-000000000001',
        iss: TEST_TEAM_DOMAIN,
        type: 'app',
        iat: nowSeconds - 10,
        nbf: nowSeconds - 10,
        exp: nowSeconds + 3600,
        ...claims,
      });
      const key = foreignKey ? foreign.privateKey : pair.privateKey;
      const signature = new Uint8Array(await crypto.subtle.sign(RS256, key, new TextEncoder().encode(`${head}.${body}`)));
      return `${head}.${body}.${bytesToBase64Url(signature)}`;
    },
    source(nowMs) {
      const counter = { reads: 0 };
      const inner = createAccessKeySource(
        TEST_TEAM_DOMAIN,
        (async () => {
          counter.reads += 1;
          return Response.json(certs);
        }) as unknown as typeof fetch,
        nowMs,
      );
      return Object.assign(counter, { keys: inner.keys });
    },
  };
}
