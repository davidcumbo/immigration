import { describe, expect, it } from 'vitest';
import { encryptUtf8, decryptToUtf8, parseEncryptionKey, sha256Hex, hmacHex, timingSafeEqualHex } from './crypto';

describe('backup crypto', () => {
  it('round-trips AES-256-GCM with a hex key', async () => {
    const hex = 'a'.repeat(64);
    const key = await parseEncryptionKey(hex);
    const cipher = await encryptUtf8('hello backups', key);
    expect(cipher.byteLength).toBeGreaterThan(12);
    const plain = await decryptToUtf8(cipher, key);
    expect(plain).toBe('hello backups');
  });

  it('sha256 and hmac are stable hex', async () => {
    const a = await sha256Hex('x');
    const b = await sha256Hex('x');
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    const h = await hmacHex('key:1', 'secret');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(timingSafeEqualHex(h, h)).toBe(true);
    expect(timingSafeEqualHex(h, '0'.repeat(64))).toBe(false);
  });
});
