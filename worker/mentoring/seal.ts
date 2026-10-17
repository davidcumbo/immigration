/**
 * The seal around a participant token (worker/mentoring/).
 *
 * A RealtimeKit participant token is a bearer credential: whoever holds it joins the meeting as
 * that participant, for about a hundred days. It is minted once — by the cron, or by the first
 * join that finds the cron has not reached the session — and has to be kept until the session is
 * over, and the only store that outlives an isolate is the database. The database must never hold
 * it in the clear: a table read, a backup or a log line would otherwise be a seat in somebody's
 * private call. So the Worker seals every token with AES-256-GCM under MENTORING_TOKEN_KEY before
 * it is written, and opens it only on the request that hands it to the right person. The database
 * stores bytes it cannot read.
 *
 * The additional data binds a sealed token to its session AND its role (`<session id>:<role>`):
 * a client's token moved into the mentor column, or into another session's row, does not open.
 * Rotation: seal with the current key, open with the current key and then the previous one, so
 * a rotation never cuts a session that is under way.
 *
 * Encodings. A sealed token is base64url (`iv || ciphertext || tag`) in the Worker; the database
 * functions take and return STANDARD base64 (`decode(p, 'base64')` rejects the url alphabet, and
 * `encode(col, 'base64')` wraps lines every 76 characters), so `toDatabaseBase64` converts on the
 * way in and `openSealed` accepts either alphabet and ignores whitespace on the way out.
 *
 * Nothing in this file logs, and a key is only ever a string to import once per isolate. Whether
 * a configured secret IS a key (32 bytes of base64) is answered by `isSealKey`, so config.ts can
 * refuse to switch the feature on with a secret that would only fail at the first seal.
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
/** A sealed token is a JWT of a few hundred bytes plus 28; anything far beyond is not one. */
const MAX_SEALED_CHARS = 16_384;
const MAX_PLAINTEXT_CHARS = 8_192;

const keyCache = new Map<string, Promise<CryptoKey>>();

/** Test-only. */
export function resetSealKeyCache(): void {
  keyCache.clear();
}

/** The additional data for one token: the session and the role it was minted for. */
export function sealAad(sessionId: string, role: string): string {
  return `${sessionId}:${role}`;
}

/** Standard or url-safe base64, padded or not, with any whitespace (Postgres wraps at 76) removed. */
function decodeBase64(text: string): Uint8Array {
  const compact = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) throw new Error('not base64');
  const unpadded = compact.replace(/=+$/, '');
  const padded = unpadded + '='.repeat((4 - (unpadded.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The form the database functions take (`decode(p_token_sealed, 'base64')`): standard alphabet, padded. */
export function toDatabaseBase64(sealed: string): string {
  const standard = sealed.replace(/-/g, '+').replace(/_/g, '/');
  return standard + '='.repeat((4 - (standard.length % 4)) % 4);
}

/** A sealed token's longest sensible base64 form (44 chars for 32 bytes), with room for padding and a newline. */
const MAX_KEY_CHARS = 64;

/**
 * Whether a secret is what the seal needs — base64 (either alphabet, padded or not) of exactly 32
 * bytes. Never throws and never reveals how the value failed: the answer is for a switch, not a log.
 */
export function isSealKey(secret: unknown): secret is string {
  if (typeof secret !== 'string' || secret.length === 0 || secret.length > MAX_KEY_CHARS) return false;
  try {
    return decodeBase64(secret).length === KEY_BYTES;
  } catch {
    return false;
  }
}

/**
 * The AES key for a configured secret, imported once per isolate. A secret that is not 32 bytes
 * of base64 rejects — and is forgotten, so a corrected secret on the next request is not shadowed
 * by a cached failure.
 */
function importSealKey(secret: string): Promise<CryptoKey> {
  let pending = keyCache.get(secret);
  if (!pending) {
    pending = (async () => {
      const bytes = decodeBase64(secret);
      if (bytes.length !== KEY_BYTES) throw new Error('mentoring token key must be 32 bytes');
      return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    })();
    pending.catch(() => keyCache.delete(secret));
    if (keyCache.size >= 4) keyCache.clear();
    keyCache.set(secret, pending);
  }
  return pending;
}

/** base64url of `iv(12) || ciphertext || tag(16)`, bound to `aad`. Throws only on a bad key. */
export async function seal(plaintext: string, aad: string, key: string): Promise<string> {
  if (plaintext.length === 0 || plaintext.length > MAX_PLAINTEXT_CHARS) throw new Error('nothing to seal');
  const cryptoKey = await importSealKey(key);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) },
    cryptoKey,
    new TextEncoder().encode(plaintext),
  ));
  const out = new Uint8Array(iv.length + ciphertext.length);
  out.set(iv, 0);
  out.set(ciphertext, iv.length);
  return encodeBase64Url(out);
}

async function openWith(bytes: Uint8Array, aad: Uint8Array, key: string): Promise<string | null> {
  try {
    const cryptoKey = await importSealKey(key);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, IV_BYTES), additionalData: aad },
      cryptoKey,
      bytes.slice(IV_BYTES),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    return null;
  }
}

/**
 * The plaintext, or null for anything tampered, truncated, sealed for another session or role,
 * or sealed under a key that is neither the current nor the previous one. Never throws.
 */
export async function openSealed(sealed: unknown, aad: string, key: string, previousKey?: string): Promise<string | null> {
  if (typeof sealed !== 'string' || sealed.length === 0 || sealed.length > MAX_SEALED_CHARS) return null;
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(sealed);
  } catch {
    return null;
  }
  if (bytes.length < IV_BYTES + TAG_BYTES) return null;
  const additionalData = new TextEncoder().encode(aad);
  const current = await openWith(bytes, additionalData, key);
  if (current !== null) return current;
  if (previousKey && previousKey !== key) return openWith(bytes, additionalData, previousKey);
  return null;
}
