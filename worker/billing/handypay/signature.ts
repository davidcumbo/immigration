/**
 * HandyPay webhook signatures (worker/billing/handypay/).
 *
 * A delivery carries `X-HandyPay-Signature: sha256=<64 hex>` where the hex is
 * HMAC-SHA256(key = the endpoint's secret string, message = the exact bytes of the request body).
 * Nothing else is mixed in: no timestamp, no event id, no URL, no separator. The key is the secret
 * AS RETURNED by HandyPay — its UTF-8 bytes, not base64-decoded, not stripped of a prefix.
 *
 * THERE IS NO TIMESTAMP IN THIS SCHEME AND NO REPLAY WINDOW. A captured (body, header) pair verifies
 * forever, so a valid signature proves only "HandyPay sent this body once", never "just now". Replay
 * defence belongs to the caller: claim `event.id` in a store that outlives HandyPay's retries BEFORE
 * any side effect, and make every transition idempotent on its own natural key. (The Stripe verifier
 * in worker/index.ts signs `t.body` with a 300 s tolerance and cannot be reused for this.)
 *
 * The body is taken as BYTES. `await request.text()` would strip a leading byte-order mark and
 * replace invalid UTF-8 with U+FFFD, so an HMAC over `encode(text)` is not always the signed byte
 * string; read `await request.arrayBuffer()`, verify those bytes, and only then decode and parse.
 */

/** The request header HandyPay signs with. Header names are case-insensitive. */
export const HANDYPAY_SIGNATURE_HEADER = 'X-HandyPay-Signature';

/** The prefix is matched case-sensitively, as the vendor's own verifier does; the hex digits are not case-sensitive. */
const PREFIX = 'sha256=';
const HEX_DIGEST = /^[0-9a-fA-F]{64}$/;

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/**
 * True when `header` is a valid signature of `rawBody` under ANY of `secrets` (the current secret
 * and, while a rotation is in flight, the previous one). False for everything else — it never
 * throws, so a hostile header, a body of the wrong type or a secret that cannot be a key all end
 * the same way: not authenticated.
 *
 * The comparison is `crypto.subtle.verify`, which compares in constant time inside the runtime;
 * this code never computes the digest and never compares two strings itself. A secret that is
 * empty (or not a string) never verifies anything: an empty key is public knowledge.
 */
export async function verifyHandyPaySignature(
  rawBody: ArrayBuffer | Uint8Array,
  header: string | null,
  secrets: readonly string[],
): Promise<boolean> {
  try {
    // A bare string would iterate as one-character "secrets": refuse anything that is not a list.
    const list: unknown = secrets;
    if (!Array.isArray(list)) return false;
    if (typeof header !== 'string' || !header.startsWith(PREFIX)) return false;
    const hex = header.slice(PREFIX.length);
    if (!HEX_DIGEST.test(hex)) return false;
    const signature = hexToBytes(hex);
    const encoder = new TextEncoder();
    for (const secret of secrets) {
      if (typeof secret !== 'string' || secret.length === 0) continue;
      const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
      if (await crypto.subtle.verify('HMAC', key, signature, rawBody)) return true;
    }
    return false;
  } catch {
    return false;
  }
}
