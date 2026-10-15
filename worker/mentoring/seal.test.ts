/**
 * The seal around a participant token (worker/mentoring/seal.ts).
 *
 * What has to stay true: a sealed token opens only under its own session and role, only under the
 * current or the previous key, and not at all once a byte changed; the database's base64 — the
 * standard alphabet, wrapped at 76 characters by `encode()` — is accepted on the way back; and
 * `isSealKey` says yes to exactly the secrets `seal` would accept.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { isSealKey, openSealed, resetSealKeyCache, seal, sealAad, toDatabaseBase64 } from './seal';

const keyOf = (fill: number) => Buffer.from(new Uint8Array(32).fill(fill)).toString('base64');
const KEY = keyOf(7);
const PREVIOUS = keyOf(9);
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJtZWV0aW5nIjoibS0xIn0.signature-bytes';
const AAD = sealAad('00000000-0000-4000-8000-000000000002', 'client');

beforeEach(() => resetSealKeyCache());

describe('seal / openSealed', () => {
  it('round-trips under the same key and additional data, as base64url without padding', async () => {
    const sealed = await seal(TOKEN, AAD, KEY);
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await openSealed(sealed, AAD, KEY)).toBe(TOKEN);
    // Two seals of the same token differ (a fresh iv each time) and both open.
    const again = await seal(TOKEN, AAD, KEY);
    expect(again).not.toBe(sealed);
    expect(await openSealed(again, AAD, KEY)).toBe(TOKEN);
  });

  it('does not open for another session or role', async () => {
    const sealed = await seal(TOKEN, AAD, KEY);
    expect(await openSealed(sealed, sealAad('00000000-0000-4000-8000-000000000002', 'mentor'), KEY)).toBeNull();
    expect(await openSealed(sealed, sealAad('00000000-0000-4000-8000-000000000003', 'client'), KEY)).toBeNull();
  });

  it('opens under the previous key during a rotation, and under neither key otherwise', async () => {
    const sealed = await seal(TOKEN, AAD, PREVIOUS);
    expect(await openSealed(sealed, AAD, KEY)).toBeNull();
    expect(await openSealed(sealed, AAD, KEY, PREVIOUS)).toBe(TOKEN);
    expect(await openSealed(sealed, AAD, KEY, keyOf(11))).toBeNull();
    // The current key is tried first: a token sealed under it never needs the previous one.
    expect(await openSealed(await seal(TOKEN, AAD, KEY), AAD, KEY, PREVIOUS)).toBe(TOKEN);
  });

  it('refuses a tampered, truncated or malformed value without throwing', async () => {
    const sealed = await seal(TOKEN, AAD, KEY);
    const bytes = Buffer.from(sealed.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    bytes[bytes.length - 3] ^= 0x01; // inside the tag
    expect(await openSealed(bytes.toString('base64'), AAD, KEY)).toBeNull();
    const body = Buffer.from(sealed.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    body[14] ^= 0x80; // inside the ciphertext
    expect(await openSealed(body.toString('base64'), AAD, KEY)).toBeNull();
    expect(await openSealed(sealed.slice(0, 20), AAD, KEY)).toBeNull();
    expect(await openSealed('not base64 at all!', AAD, KEY)).toBeNull();
    expect(await openSealed('', AAD, KEY)).toBeNull();
    expect(await openSealed(null, AAD, KEY)).toBeNull();
    expect(await openSealed(42, AAD, KEY)).toBeNull();
    expect(await openSealed('x'.repeat(20_000), AAD, KEY)).toBeNull();
  });

  it('accepts the database form: the standard alphabet, padded, wrapped every 76 characters', async () => {
    const sealed = await seal(TOKEN, AAD, KEY);
    const standard = toDatabaseBase64(sealed);
    expect(standard).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(standard.length % 4).toBe(0);
    expect(Buffer.from(standard, 'base64')).toEqual(Buffer.from(sealed.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
    const wrapped = standard.replace(/(.{76})/g, '$1\n');
    expect(wrapped).toContain('\n');
    expect(await openSealed(wrapped, AAD, KEY)).toBe(TOKEN);
  });

  it('refuses a key that is not 32 bytes, for sealing and for opening', async () => {
    await expect(seal(TOKEN, AAD, Buffer.from(new Uint8Array(16)).toString('base64'))).rejects.toThrow();
    await expect(seal(TOKEN, AAD, 'nope')).rejects.toThrow();
    const sealed = await seal(TOKEN, AAD, KEY);
    expect(await openSealed(sealed, AAD, 'nope')).toBeNull();
    // A bad key is not remembered: the right one works right after.
    expect(await openSealed(sealed, AAD, KEY)).toBe(TOKEN);
  });

  it('seals nothing empty', async () => {
    await expect(seal('', AAD, KEY)).rejects.toThrow();
  });
});

describe('isSealKey', () => {
  it('says yes to 32 bytes of base64 in either alphabet, padded or not, and no to everything else', async () => {
    expect(isSealKey(KEY)).toBe(true);
    expect(isSealKey(KEY.replace(/=+$/, ''))).toBe(true);
    const urlSafe = Buffer.from(new Uint8Array(32).map((_, i) => 251 + (i % 5))).toString('base64url');
    expect(isSealKey(urlSafe)).toBe(true);
    expect(isSealKey(`${KEY}\n`)).toBe(true); // a trailing newline from a paste is not a different key
    for (const bad of [
      Buffer.from(new Uint8Array(16)).toString('base64'),
      Buffer.from(new Uint8Array(31)).toString('base64'),
      Buffer.from(new Uint8Array(33)).toString('base64'),
      Buffer.from(new Uint8Array(64)).toString('base64'),
      'nope', '', '   ', 'not base64 at all!', null, undefined, 42, { key: KEY },
    ]) {
      expect(isSealKey(bad), String(bad)).toBe(false);
    }
    // The yes is the same yes `seal` gives: what passes here seals, what fails here throws.
    await expect(seal(TOKEN, AAD, urlSafe)).resolves.toMatch(/^[A-Za-z0-9_-]+$/);
    await expect(seal(TOKEN, AAD, Buffer.from(new Uint8Array(31)).toString('base64'))).rejects.toThrow();
  });
});
