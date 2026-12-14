/**
 * himmih-console — the staff console's own Worker (wrangler.console.jsonc). It serves the HIMMIH
 * admin dashboard and the employee panel on ONE hostname that is not published anywhere, and
 * only to people Cloudflare Access has already identified. immitrip.com carries none of it.
 *
 *   browser ──▶ Cloudflare Access (staff allowlist + one-time PIN e-mailed by Cloudflare)
 *          ──▶ this Worker: verifies the Access token itself (access.ts) — no valid token, no byte
 *                ├─ GET  /api/console/identity     who Access says this is (the sign-in is bound to it)
 *                ├─ GET  /api/console/signout      wipes the console's storage, then Access logout
 *                │                                 (a page navigation only, never a picture or fetch)
 *                ├─ POST /api/auth/console-signin  → main Worker, with a signed console link (link.ts)
 *                ├─      /api/realtime/connect     → immigration-realtime (the chat socket)
 *                ├─      /api/backup/*             → himmih-backup (dedicated encrypted backups)
 *                ├─      /api/*, /media/*, …       → main Worker, re-addressed to the public origin
 *                └─ GET  anything else             → the console's own build (dist-console)
 *
 * WHY THE HOSTNAME STAYS SECRET
 *   - It is in no file of this repository: CONSOLE_HOST is a Worker secret, the route is passed
 *     at deploy time (scripts/console-setup.mjs), and the build never names it.
 *   - It has no certificate of its own. It is a single label under the zone, served by the
 *     zone's existing *.immitrip.com certificate, so it never appears in Certificate Transparency
 *     logs (where every Pages or Workers custom domain lands the minute it is created).
 *   - Requests to the main Worker are re-addressed to PUBLIC_ORIGIN, so nothing the backend
 *     builds from its own URL (stored media links, e-mail links) can ever contain it.
 *   - headers.ts: no Referer, and no third-party connection that would carry an Origin header.
 */
import { ACCESS_JWT_HEADER, createAccessKeySource, validAccessConfig, verifyAccessJwt, type AccessIdentity, type AccessKeySource } from './access';
import { consoleApiHeaders, consoleSecurityHeaders } from './headers';
import { CONSOLE_LINK_HEADER, CONSOLE_SIGNIN_PATH, consoleLinkSecrets, signConsoleLink } from './link';
import { base64UrlToText } from '../sso/core';

export interface ConsoleEnv {
  ASSETS: Fetcher;
  /** Service binding to the main Worker (`immigration`). */
  API: Fetcher;
  /** Service binding to the chat hub Worker; optional, as in the Pages project. */
  REALTIME?: Fetcher;
  /** Dedicated backup Worker (`himmih-backup`) — never folded into the main API. */
  BACKUP?: Fetcher;
  SUPABASE_URL: string;
  /** Secrets (never in the repository): */
  CONSOLE_HOST?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  CONSOLE_LINK_SECRET?: string;
}

/** The origin every forwarded request is re-addressed to. Public and fixed — not a secret. */
export const PUBLIC_ORIGIN = 'https://immitrip.com';
export const REALTIME_CONNECT_PATH = '/api/realtime/connect';
const FORWARDED_PREFIXES = ['/api/', '/media/', '/private/', '/shorts-media/', '/story-media/'];
/** The console's single page, served for every navigation (assets.html_handling resolves it). */
const CONSOLE_DOCUMENT = '/console';
const ROBOTS = 'User-agent: *\nDisallow: /\n';

export interface ConsoleDeps {
  keySource: AccessKeySource | null;
  nowSeconds(): number;
  log(event: string, data: Record<string, unknown>): void;
}

let isolateKeySource: { teamDomain: string; source: AccessKeySource } | null = null;

function defaultDeps(env: ConsoleEnv): ConsoleDeps {
  const teamDomain = env.ACCESS_TEAM_DOMAIN ?? '';
  if (!isolateKeySource || isolateKeySource.teamDomain !== teamDomain) {
    isolateKeySource = teamDomain ? { teamDomain, source: createAccessKeySource(teamDomain) } : null;
  }
  return {
    keySource: isolateKeySource?.source ?? null,
    nowSeconds: () => Math.floor(Date.now() / 1000),
    log: (event, data) => console.log(JSON.stringify({ event, ...data })),
  };
}

function plain(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...consoleApiHeaders(), ...extra } });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...consoleApiHeaders() } });
}

export type BearerEmail = { readable: true; email: string | null } | { readable: false };

/**
 * The e-mail inside a Supabase access token, read WITHOUT verifying the token — the main Worker
 * and PostgREST do that. `email: null` when there is no token, or the token names no address.
 */
export function bearerEmail(authorization: string | null): BearerEmail {
  if (!authorization) return { readable: true, email: null };
  const match = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(authorization.trim());
  if (!match) return { readable: false };
  try {
    const claims = JSON.parse(base64UrlToText(match[2]));
    const email = typeof claims?.email === 'string' ? claims.email.trim().toLowerCase() : '';
    return { readable: true, email: email || null };
  } catch {
    return { readable: false };
  }
}

/** Drops Access's own credentials: the main Worker has no use for them. */
function withoutAccessCredentials(headers: Headers): Headers {
  const next = new Headers(headers);
  next.delete(ACCESS_JWT_HEADER);
  const cookies = (next.get('Cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && !/^CF_(Authorization|Binding|AppSession)=/i.test(part));
  if (cookies.length) next.set('Cookie', cookies.join('; '));
  else next.delete('Cookie');
  return next;
}

function forwarded(request: Request, url: URL, headers: Headers): Request {
  // The same method, body and headers, addressed to the public origin (see the header comment).
  const readdressed = new Request(new URL(`${url.pathname}${url.search}`, PUBLIC_ORIGIN).toString(), request);
  return new Request(readdressed, { headers });
}

async function forwardToApi(request: Request, url: URL, env: ConsoleEnv, identity: AccessIdentity): Promise<Response> {
  // A staff member's Supabase session must belong to the person Access identified: the console
  // never carries anyone else's account, even one signed in on the same browser.
  const bearer = bearerEmail(request.headers.get('Authorization'));
  if (!bearer.readable) return json(401, { error: 'Invalid authorization' });
  if (bearer.email && bearer.email !== identity.email) return json(403, { error: 'Session does not belong to this person' });
  const target =
    url.pathname.startsWith('/api/backup') ? env.BACKUP
    : url.pathname === REALTIME_CONNECT_PATH ? env.REALTIME
    : env.API;
  if (!target) return plain(404, 'Not found');
  return target.fetch(forwarded(request, url, withoutAccessCredentials(request.headers)));
}

async function consoleSignin(request: Request, url: URL, env: ConsoleEnv, identity: AccessIdentity, deps: ConsoleDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { ok: false, code: 'invalid_request' });
  const [secret] = consoleLinkSecrets(env);
  if (!secret || !env.CONSOLE_HOST) return json(503, { ok: false, code: 'auth_unavailable' });
  const headers = withoutAccessCredentials(request.headers);
  headers.delete('Authorization');
  headers.set(
    CONSOLE_LINK_HEADER,
    await signConsoleLink(secret, { host: env.CONSOLE_HOST, email: identity.email }, { method: 'POST', path: CONSOLE_SIGNIN_PATH }, deps.nowSeconds()),
  );
  return env.API.fetch(forwarded(request, url, headers));
}

async function serveAsset(request: Request, url: URL, env: ConsoleEnv): Promise<Response> {
  const lastSegment = url.pathname.split('/').pop() ?? '';
  const isFile = lastSegment.includes('.');
  // Every navigation gets the console's one document. A missing FILE is a plain 404 — never the
  // document under an asset's name, which a browser would then cache as that asset.
  const asset = await env.ASSETS.fetch(isFile ? request : new Request(new URL(CONSOLE_DOCUMENT, url).toString(), request));
  if (asset.status >= 400) return plain(asset.status === 404 ? 404 : 502, asset.status === 404 ? 'Not found' : 'Unavailable');
  const headers = new Headers(asset.headers);
  for (const [name, value] of Object.entries(consoleSecurityHeaders(env.SUPABASE_URL))) headers.set(name, value);
  headers.set(
    'Cache-Control',
    !isFile ? 'no-store' : url.pathname.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'private, no-cache',
  );
  return new Response(asset.body, { status: asset.status, headers });
}

/**
 * Whether the browser is loading this URL as the page itself. Sign-out answers only that: a
 * picture, a script or a fetch pointed at it — a member's avatar or logo stored as the relative
 * path "/api/console/signout", drawn on the People or Business list — must not end the session
 * of every staff member who opens that list. A browser that sends no Sec-Fetch-* headers is
 * judged by the method alone; every current browser sends them.
 */
function isTopLevelNavigation(request: Request): boolean {
  if (request.method !== 'GET') return false;
  const mode = request.headers.get('Sec-Fetch-Mode');
  if (mode !== null && mode !== 'navigate') return false;
  const dest = request.headers.get('Sec-Fetch-Dest');
  return dest === null || dest === 'document';
}

export async function handleConsoleRequest(request: Request, env: ConsoleEnv, deps: ConsoleDeps = defaultDeps(env)): Promise<Response> {
  const url = new URL(request.url);
  const config = validAccessConfig(env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
  if (!env.CONSOLE_HOST || !config || !deps.keySource) {
    deps.log('console_misconfigured', { host: Boolean(env.CONSOLE_HOST), access: Boolean(config) });
    return plain(503, 'Unavailable');
  }
  // Only the console's own name. Any other route or host pointed here by mistake gets nothing.
  if (url.hostname !== env.CONSOLE_HOST || url.protocol !== 'https:') return plain(404, 'Not found');

  const identity = await verifyAccessJwt(request.headers.get(ACCESS_JWT_HEADER), config, deps.keySource, deps.nowSeconds());
  if (!identity) {
    deps.log('console_access_refused', { path: url.pathname.slice(0, 64), method: request.method });
    return plain(403, 'Forbidden');
  }

  const { pathname } = url;
  if (pathname === '/robots.txt') return plain(200, ROBOTS);
  if (pathname === '/api/console/identity') {
    return request.method === 'GET' ? json(200, { email: identity.email }) : json(405, { error: 'Method not allowed' });
  }
  if (pathname === '/api/console/signout') {
    if (!isTopLevelNavigation(request)) return plain(403, 'Forbidden');
    return new Response(null, {
      status: 302,
      headers: { Location: '/cdn-cgi/access/logout', 'Clear-Site-Data': '"cache", "storage"', ...consoleApiHeaders() },
    });
  }
  if (pathname === CONSOLE_SIGNIN_PATH) return consoleSignin(request, url, env, identity, deps);
  // The public sign-in, sign-up and recovery forms do not exist here; neither does anything else
  // under /api/console/ or /api/auth/.
  if (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/console/')) return plain(404, 'Not found');
  if (FORWARDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return forwardToApi(request, url, env, identity);

  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'Method not allowed', { Allow: 'GET, HEAD' });
  return serveAsset(request, url, env);
}

export default {
  fetch: (request: Request, env: ConsoleEnv) => handleConsoleRequest(request, env),
} satisfies ExportedHandler<ConsoleEnv>;
