/**
 * Chat tickets: what a browser shows to open a socket.
 *
 * The main Worker decides who may LISTEN (membership read as the user, staff via permissions,
 * the rollout switch) once per ticket and signs that decision; the realtime Worker verifies the
 * signature and hands the socket to the shard the ticket names. The shard never sees a Supabase
 * JWT — only headers the Worker set after verifying the ticket — and a client can never name an
 * object: channel and shard index come out of the signed claims.
 *
 *   ticket = base64url(JSON claims) + '.' + base64url(HMAC-SHA256(CHAT_HUB_TICKET_SECRET, claims))
 *
 * A dedicated secret (never the one that signs media URLs — the gate checks), accepted from the
 * current or the previous value so rotation has an overlap, and an EPOCH baked into every ticket:
 * bumping CHAT_HUB_EPOCH invalidates every ticket at once — the platform-wide kill switch.
 */

export interface TicketClaims {
  v: 1;
  aud: 'chat-ws';
  /** The account (verified by getUserId when the ticket was minted). */
  sub: string;
  /** `group:<uuid>` or `user:<uuid>`. */
  ch: string;
  /** Shard index and shard count at mint time. */
  s: number;
  n: number;
  epoch: string;
  iat: number;
  exp: number;
  /** Compare mode: the client also keeps the legacy transport and reports what each delivered. */
  dual: boolean;
}

export const TICKET_MAX_LENGTH = 1_024;
export const TICKET_DEFAULT_TTL_SECONDS = 900;

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANNEL_RE = /^(group|user):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTicketClaims(value: unknown): value is TicketClaims {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Record<string, unknown>;
  return c.v === 1 && c.aud === 'chat-ws'
    && typeof c.sub === 'string' && UUID_RE.test(c.sub)
    && typeof c.ch === 'string' && CHANNEL_RE.test(c.ch)
    && typeof c.s === 'number' && Number.isInteger(c.s) && c.s >= 0
    && typeof c.n === 'number' && Number.isInteger(c.n) && c.n >= 1 && c.s < c.n
    && typeof c.epoch === 'string' && c.epoch.length > 0 && c.epoch.length <= 16
    && typeof c.iat === 'number' && typeof c.exp === 'number' && c.exp > c.iat
    && typeof c.dual === 'boolean';
}

export async function mintTicket(claims: TicketClaims, secret: string): Promise<string> {
  const payload = base64url(encoder.encode(JSON.stringify(claims)));
  const signature = base64url(await hmac(secret, payload));
  return `${payload}.${signature}`;
}

/**
 * The claims of a genuine, unexpired ticket for the current epoch — or null. `secrets` lists the
 * current secret first and the previous one (rotation overlap) second.
 */
export async function verifyTicket(token: string | null, secrets: readonly string[], nowSeconds: number, epoch: string): Promise<TicketClaims | null> {
  if (!token || token.length > TICKET_MAX_LENGTH) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  const payload = token.slice(0, dot);
  const signature = fromBase64url(token.slice(dot + 1));
  if (!signature) return null;
  let valid = false;
  for (const secret of secrets) {
    if (!secret || secret.length < 32) continue;
    if (equalBytes(await hmac(secret, payload), signature)) { valid = true; break; }
  }
  if (!valid) return null;
  const raw = fromBase64url(payload);
  if (!raw) return null;
  let claims: unknown;
  try {
    claims = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return null;
  }
  if (!isTicketClaims(claims)) return null;
  if (claims.epoch !== epoch) return null;
  if (claims.exp <= nowSeconds || claims.iat > nowSeconds + 60) return null;
  return { ...claims, sub: claims.sub.toLowerCase(), ch: claims.ch.toLowerCase() };
}

/** The secrets to verify with, current first. */
export function ticketSecrets(env: { CHAT_HUB_TICKET_SECRET?: string; CHAT_HUB_TICKET_SECRET_PREVIOUS?: string }): string[] {
  return [env.CHAT_HUB_TICKET_SECRET, env.CHAT_HUB_TICKET_SECRET_PREVIOUS].filter((s): s is string => typeof s === 'string' && s.length >= 32);
}

export function ticketEpoch(env: { CHAT_HUB_EPOCH?: string }): string {
  const value = (env.CHAT_HUB_EPOCH ?? '1').trim();
  return value.length > 0 && value.length <= 16 ? value : '1';
}
