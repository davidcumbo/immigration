import { encryptUtf8, parseEncryptionKey, sha256Hex, timingSafeEqualHex, hmacHex } from './crypto';
import { SIGNED_URL_TTL_SECONDS } from './constants';

export interface PutResult {
  key: string;
  sizeBytes: number;
  checksum: string;
}

export async function putEncryptedObject(
  bucket: R2Bucket,
  key: string,
  plaintext: string,
  encryptionKeyRaw: string,
): Promise<PutResult> {
  const keyCrypto = await parseEncryptionKey(encryptionKeyRaw);
  const cipher = await encryptUtf8(plaintext, keyCrypto);
  const checksum = await sha256Hex(cipher);
  await bucket.put(key, cipher, {
    httpMetadata: { contentType: 'application/octet-stream' },
    customMetadata: { checksum, encoding: 'aes-256-gcm+sha256' },
  });
  // Verify exists, size > 0, checksum matches (retry once on mismatch).
  let verified = await verifyObject(bucket, key, checksum, cipher.byteLength);
  if (!verified) {
    await bucket.put(key, cipher, {
      httpMetadata: { contentType: 'application/octet-stream' },
      customMetadata: { checksum, encoding: 'aes-256-gcm+sha256' },
    });
    verified = await verifyObject(bucket, key, checksum, cipher.byteLength);
    if (!verified) throw new Error(`R2 verify failed for ${key}`);
  }
  return { key, sizeBytes: cipher.byteLength, checksum };
}

async function verifyObject(
  bucket: R2Bucket,
  key: string,
  expectedChecksum: string,
  expectedSize: number,
): Promise<boolean> {
  const obj = await bucket.get(key);
  if (!obj) return false;
  const bytes = new Uint8Array(await obj.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength !== expectedSize) return false;
  const got = await sha256Hex(bytes);
  return timingSafeEqualHex(got, expectedChecksum);
}

export async function getDecryptedObject(
  bucket: R2Bucket,
  key: string,
  encryptionKeyRaw: string,
): Promise<string> {
  const obj = await bucket.get(key);
  if (!obj) throw new Error(`missing object ${key}`);
  const bytes = new Uint8Array(await obj.arrayBuffer());
  const keyCrypto = await parseEncryptionKey(encryptionKeyRaw);
  return (await import('./crypto')).decryptToUtf8(bytes, keyCrypto);
}

export async function makeSignedDownload(
  origin: string,
  key: string,
  signingSecret: string,
  ttlSeconds = SIGNED_URL_TTL_SECONDS,
): Promise<{ url: string; exp: number }> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await hmacHex(`${key}:${exp}`, signingSecret);
  const url = `${origin.replace(/\/$/, '')}/api/backup/download?key=${encodeURIComponent(key)}&exp=${exp}&sig=${sig}`;
  return { url, exp };
}

export async function verifySignedDownload(
  key: string,
  exp: string,
  sig: string,
  signingSecret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < nowSeconds) return false;
  const expected = await hmacHex(`${key}:${expNum}`, signingSecret);
  return timingSafeEqualHex(expected, sig);
}

/** Delete objects under prefix whose path date is older than maxAgeDays. */
export async function deleteExpiredByPathDate(
  bucket: R2Bucket,
  prefix: string,
  maxAgeDays: number,
  today = new Date(),
): Promise<number> {
  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() - maxAgeDays);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  let deleted = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 500 });
    for (const obj of page.objects) {
      const dateMatch = obj.key.match(/(\d{4}-\d{2}-\d{2})/);
      if (!dateMatch) continue;
      if (dateMatch[1] < cutoffStr) {
        await bucket.delete(obj.key);
        deleted += 1;
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}

export async function sumPrefixBytes(bucket: R2Bucket, prefix: string): Promise<number> {
  let total = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    for (const obj of page.objects) total += obj.size;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return total;
}
