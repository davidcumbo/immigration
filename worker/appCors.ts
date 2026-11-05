/**
 * Cross-origin access for the native app, and for nothing else.
 *
 * The platform grants no CORS: the web app calls its API from the page's own origin, and
 * scripts/security-gate.mjs forbids Access-Control-Allow-Origin in every Worker file but this
 * one, whose invariants it checks. The native app (docs/mobile-app.md) runs the same bundle
 * from the WebView's own origin and calls https://immitrip.com across it, so these two exact
 * origins — and only these — may read the API's answers:
 *
 *   capacitor://app.immitrip.com   iOS: WKWebView, Capacitor's own scheme
 *   https://app.immitrip.com       Android: the WebView's local server
 *
 * Neither is a host on the internet: no page can be served from them, so no browser can send
 * them as its Origin — only the app does. A page on any other origin gets no header and the
 * browser withholds the response from it, exactly as today.
 *
 * What stays out of reach even for the app's origins:
 *   - credentials: Access-Control-Allow-Credentials is never sent. The app authenticates with
 *     the bearer token it holds itself, never with a cookie, and a response that sets a cookie
 *     is never given the header. The Ads and Business cookie sessions (/api/ads/*, /api/biz/*)
 *     are excluded whole, whatever the origin.
 *   - any other origin: the header echoes one of the two values above, never "*" and never the
 *     request's Origin as given; the answer carries Vary: Origin, so a cache never hands a
 *     response made for the app to a browser, or the other way round.
 */

export const APP_ORIGINS: readonly string[] = Object.freeze(['capacitor://app.immitrip.com', 'https://app.immitrip.com']);
const APP_ORIGIN_SET: ReadonlySet<string> = new Set(APP_ORIGINS);

/** Cookie sessions the app never holds: no CORS on these paths, for any origin. */
const COOKIE_SESSION_PREFIXES: readonly string[] = Object.freeze(['/api/ads', '/api/biz']);

const ALLOW_METHODS = 'GET, POST, PUT, DELETE, OPTIONS';
/** The request headers the app sends (src/lib): the session, JSON bodies, the AI usage echo, the CSRF token. */
const ALLOW_HEADERS = 'Authorization, Content-Type, X-AI-Usage-Status, X-CSRF-Token';
/** What the app may read beyond the CORS-safelisted response headers. */
const EXPOSE_HEADERS = 'X-Request-Id, Retry-After, X-AI-Usage-Status';
/** How long the WebView may keep a preflight answer (seconds); Chrome caps it at 7200 anyway. */
const PREFLIGHT_MAX_AGE_SECONDS = '7200';

/**
 * Public, immutable libraries the app's screens embed from the site — cover pictures, the
 * canvas backgrounds, the geography reference, icons, category pictures, the stories' emoji,
 * blog covers, the founder's photo, the social image. Nothing personal is ever served under
 * these paths, so they may be read cross-origin, as /media already is.
 */
export const PUBLIC_LIBRARY_PREFIXES: readonly string[] = Object.freeze([
  '/covers/',
  '/canvas/',
  '/geo/',
  '/icons/',
  '/market-categories/',
  '/story-end-emoji/',
  '/blog-covers/',
  '/people/',
  '/og/',
]);

export function isPublicLibraryPath(pathname: string): boolean {
  return PUBLIC_LIBRARY_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/** The request's Origin when it is the native app's, exactly; null for everything else. */
export function appOrigin(request: Request): string | null {
  const origin = request.headers.get('Origin');
  return origin !== null && APP_ORIGIN_SET.has(origin) ? origin : null;
}

function isCookieSessionPath(pathname: string): boolean {
  return COOKIE_SESSION_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * The answer to the app's preflight — a request that carries no body and reads nothing — or
 * null when the request is not one, in which case nothing else changes for it.
 */
export function appCorsPreflight(request: Request): Response | null {
  if (request.method !== 'OPTIONS') return null;
  const origin = appOrigin(request);
  if (!origin || !request.headers.has('Access-Control-Request-Method')) return null;
  if (isCookieSessionPath(new URL(request.url).pathname)) return null;
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': ALLOW_METHODS,
      'Access-Control-Allow-Headers': ALLOW_HEADERS,
      'Access-Control-Max-Age': PREFLIGHT_MAX_AGE_SECONDS,
      Vary: 'Origin',
    },
  });
}

/** `response` as the app's origin may read it — or exactly as it was, for everyone else. */
export function withAppCors(request: Request, response: Response): Response {
  const origin = appOrigin(request);
  if (!origin) return response;
  if (isCookieSessionPath(new URL(request.url).pathname)) return response;
  // A cookie is a credential the app never holds: a response that sets one is not for it.
  if (response.headers.has('Set-Cookie')) return response;
  // A WebSocket upgrade has no body to read, and rebuilding it would drop the socket.
  if (response.status === 101) return response;
  const out = new Response(response.body, response);
  out.headers.set('Access-Control-Allow-Origin', origin);
  out.headers.set('Access-Control-Expose-Headers', EXPOSE_HEADERS);
  out.headers.append('Vary', 'Origin');
  return out;
}
