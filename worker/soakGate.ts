/**
 * Soak gate: allows the multi-colo load generator (himmih-soak) past Worker botDefense
 * when it presents a fresh HMAC over SIGNING_SECRET.
 *
 * Header contract (set by worker-soak):
 *   X-Himmih-Soak: t=<unixSeconds>,v1=<hex hmac-sha256(secret, "soak:" + t)>
 *   User-Agent: himmih-soak/1.0
 *
 * Window: ±300 s (multi-colo clock skew under queue delay). Fail closed on parse/crypto errors
 * (caller treats as normal traffic → Home rate limit still applies).
 */

const SOAK_UA = /^himmih-soak\//i;
const HEADER = 'x-himmih-soak';
const MAX_SKEW_SECONDS = 300;

export function isSoakUserAgent(request: Request): boolean {
  return SOAK_UA.test(request.headers.get('user-agent') || '');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** True when this request is an authorized soak probe (botDefense should not 403 it). */
export async function isAuthorizedSoakRequest(
  request: Request,
  signingSecret: string | undefined,
): Promise<boolean> {
  if (!signingSecret || signingSecret.length < 16) return false;
  const ua = request.headers.get('user-agent') || '';
  if (!SOAK_UA.test(ua)) return false;
  const raw = request.headers.get(HEADER);
  if (!raw) return false;
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/i.exec(raw.trim());
  if (!match) return false;
  const t = Number(match[1]);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(t) || Math.abs(now - t) > MAX_SKEW_SECONDS) return false;
  const expected = await hmacHex(signingSecret, `soak:${t}`);
  return timingSafeEqual(expected.toLowerCase(), match[2].toLowerCase());
}

/** Build the header value the soak Worker sends. */
export async function mintSoakHeader(signingSecret: string, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const v1 = await hmacHex(signingSecret, `soak:${now}`);
  return `t=${now},v1=${v1}`;
}

export const SOAK_USER_AGENT = 'himmih-soak/1.0';
export const SOAK_HEADER_NAME = HEADER;
