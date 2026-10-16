/**
 * The console link: how the staff console's Worker (worker/console/index.ts) vouches to the main
 * Worker that a sign-in comes from a person Cloudflare Access has already identified.
 *
 *   X-Himmih-Console-Link: v1.<ts>.<b64url host>.<b64url e-mail>.<b64url HMAC-SHA256(secret, canonical)>
 *   canonical = "himmih-console-link/v1\n<ts>\n<host>\n<e-mail>\n<METHOD>\n<path>"
 *
 * Only those two Workers hold CONSOLE_LINK_SECRET — a dedicated secret, never SIGNING_SECRET (the
 * security gate checks). A link is bound to one method and one path and lives 60 seconds. The
 * main Worker learns the console's hostname only from a link it has verified: the name is in
 * neither Worker's configuration file nor anywhere in this repository.
 *
 * Verification accepts the current secret or the previous one, so rotating it never needs the
 * two Workers to change at the same instant.
 */
import { base64UrlToText, bytesToBase64Url, timingSafeEqual } from '../sso/core';

export const CONSOLE_LINK_HEADER = 'X-Himmih-Console-Link';
export const CONSOLE_LINK_MAX_AGE_SECONDS = 60;
/** The one route a console link opens: the console's password sign-in (worker/auth/gateway.ts). */
export const CONSOLE_SIGNIN_PATH = '/api/auth/console-signin';
const VERSION = 'v1';
const DOMAIN = 'himmih-console-link/v1';
const HOSTNAME_RE = /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,189}$/;

export interface ConsoleLink {
  /** The console's hostname, as the console Worker served it. */
  host: string;
  /** The person Cloudflare Access identified, lower-case. */
  email: string;
}

export interface ConsoleLinkRequest {
  method: string;
  path: string;
}

/** The secrets a link may be signed with: current first, then the previous one during a rotation. */
export function consoleLinkSecrets(env: { CONSOLE_LINK_SECRET?: string; CONSOLE_LINK_SECRET_PREVIOUS?: string }): string[] {
  return [env.CONSOLE_LINK_SECRET, env.CONSOLE_LINK_SECRET_PREVIOUS].filter(
    (secret): secret is string => typeof secret === 'string' && secret.length >= 32,
  );
}

const encoder = new TextEncoder();

function canonical(ts: number, link: ConsoleLink, request: ConsoleLinkRequest): string {
  return [DOMAIN, String(ts), link.host, link.email, request.method.toUpperCase(), request.path].join('\n');
}

async function mac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message))));
}

function wellFormed(link: ConsoleLink): boolean {
  return HOSTNAME_RE.test(link.host) && EMAIL_RE.test(link.email) && link.email === link.email.toLowerCase();
}

export async function signConsoleLink(
  secret: string,
  link: ConsoleLink,
  request: ConsoleLinkRequest,
  nowSeconds: number,
): Promise<string> {
  if (secret.length < 32) throw new Error('console link secret too short');
  if (!wellFormed(link)) throw new Error('console link identity malformed');
  const ts = Math.floor(nowSeconds);
  const host = bytesToBase64Url(encoder.encode(link.host));
  const email = bytesToBase64Url(encoder.encode(link.email));
  return [VERSION, String(ts), host, email, await mac(secret, canonical(ts, link, request))].join('.');
}

/** The identity a valid, fresh link carries for exactly this request — or null. Never throws. */
export async function verifyConsoleLink(
  value: string | null,
  secrets: string[],
  request: ConsoleLinkRequest,
  nowSeconds: number,
): Promise<ConsoleLink | null> {
  if (!value || value.length > 1024 || secrets.length === 0) return null;
  const parts = value.split('.');
  if (parts.length !== 5 || parts[0] !== VERSION || !/^\d{1,12}$/.test(parts[1])) return null;
  const ts = Number(parts[1]);
  if (Math.abs(nowSeconds - ts) > CONSOLE_LINK_MAX_AGE_SECONDS) return null;
  let link: ConsoleLink;
  try {
    link = { host: base64UrlToText(parts[2]), email: base64UrlToText(parts[3]) };
  } catch {
    return null;
  }
  if (!wellFormed(link)) return null;
  const message = canonical(ts, link, request);
  for (const secret of secrets) {
    if (timingSafeEqual(await mac(secret, message), parts[4])) return link;
  }
  return null;
}
