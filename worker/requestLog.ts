/**
 * One line per API request: what was asked, how it ended, how long it took — and an id the
 * person on the other end can quote.
 *
 * Why (architecture audit, 2026-10-05): the Worker logged a handful of operations and no line
 * per request, and the platform's automatic invocation logs are switched off on purpose
 * (wrangler.worker.jsonc: they can carry signed query strings). So nothing could answer "what
 * is the 95th percentile of /api/feed today?", "how many server errors in the last hour?" or
 * "which request is this error screenshot from?".
 *
 * What a line may contain is deliberately narrow, for the reason invocation logs are off:
 *   - never a query string — playback tokens, signed media URLs and search terms live there;
 *   - never a path segment that names a person or an object: ids, keys and file names are
 *     folded away, so `route` is one of a bounded set of labels, not user data;
 *   - never a header, a body, a user id or an IP address.
 *
 * Which requests get a line: every /api/ request, and any response that is a server error.
 * Media and static files are most of the traffic and say nothing new each time.
 */

/** A static route word: lower-case, starts with a letter, short. Anything else is data. */
const ROUTE_WORD = /^[a-z][a-z0-9_-]{0,39}$/;
const MAX_ROUTE_SEGMENTS = 8;

/**
 * The bounded label a path is logged under. Never the path itself.
 *
 *   /api/social/comment                      → /api/social/comment
 *   /api/public/profile/3f6c…-…/posts        → /api/public/profile/:id/posts
 *   /media/avatars/<user id>/photo.webp      → /media/:key
 *   /shorts-media/<signed path>              → /shorts-media/:key
 *   /private/journey/<user id>/passport.jpg  → /private/:key
 *   anything else (the app's own files)      → static
 */
export function routeLabel(pathname: string): string {
  if (pathname.startsWith("/media/")) return "/media/:key";
  if (pathname.startsWith("/shorts-media/")) return "/shorts-media/:key";
  if (pathname.startsWith("/private/")) return "/private/:key";
  if (pathname !== "/api" && !pathname.startsWith("/api/")) return "static";

  const segments = pathname.split("/").filter(Boolean);
  const label = segments
    .slice(0, MAX_ROUTE_SEGMENTS)
    .map((segment) => (ROUTE_WORD.test(segment) ? segment : ":id"));
  if (segments.length > MAX_ROUTE_SEGMENTS) label.push(":rest");
  return `/${label.join("/")}`;
}

export function shouldLogRequest(route: string, status: number): boolean {
  return route.startsWith("/api") || status >= 500;
}

export interface RequestLogLine {
  msg: "request";
  /** The id returned to the caller in X-Request-Id. */
  rid: string;
  method: string;
  route: string;
  status: number;
  /** Wall time inside the Worker. Its clock only advances across I/O, which is what is slow. */
  ms: number;
  /** Cloudflare's own id for the same request, to find it in Cloudflare's tools. */
  ray?: string;
}

const KNOWN_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

export function requestLogLine(input: {
  requestId: string;
  method: string;
  pathname: string;
  status: number;
  startedAt: number;
  now: number;
  ray: string | null;
}): RequestLogLine {
  const line: RequestLogLine = {
    msg: "request",
    rid: input.requestId,
    // A method is caller-supplied text too.
    method: KNOWN_METHODS.has(input.method) ? input.method : "OTHER",
    route: routeLabel(input.pathname),
    status: input.status,
    ms: Math.max(0, input.now - input.startedAt),
  };
  // Cloudflare's ray id is hex plus a data-centre code; anything else in that header is not one.
  if (input.ray && /^[0-9a-f]{8,32}(-[A-Z]{3})?$/.test(input.ray)) line.ray = input.ray;
  return line;
}

export function newRequestId(): string {
  return crypto.randomUUID();
}

/**
 * The response the caller gets, carrying the request id. Only API responses and server errors
 * are touched: a media response goes back exactly as the handler built it (it may be a cached,
 * immutable object, and it is the hot path).
 */
export function withRequestId(response: Response, requestId: string, route: string): Response {
  if (!shouldLogRequest(route, response.status)) return response;
  // A protocol upgrade carries a socket that a rebuilt Response would drop.
  if (response.status === 101) return response;
  try {
    response.headers.set("X-Request-Id", requestId);
    return response;
  } catch {
    // Headers of a response that came straight from fetch() or the cache are immutable.
    const copy = new Response(response.body, response);
    copy.headers.set("X-Request-Id", requestId);
    return copy;
  }
}

/**
 * Runs one request through `handle`, then names it and — for the requests worth a line —
 * records how it ended. A failure to log can never become a failure to answer.
 */
export async function observeRequest(
  request: Request,
  handle: () => Promise<Response>,
  now: () => number = Date.now,
): Promise<Response> {
  const startedAt = now();
  const requestId = newRequestId();
  let pathname = "";
  try {
    pathname = new URL(request.url).pathname;
  } catch { /* a request without a parseable URL is logged as "static" */ }

  const record = (status: number) => {
    try {
      const line = requestLogLine({
        requestId, method: request.method, pathname, status, startedAt, now: now(), ray: request.headers.get("cf-ray"),
      });
      if (shouldLogRequest(line.route, status)) console.log(JSON.stringify(line));
    } catch { /* never let observability break the request */ }
  };

  let response: Response;
  try {
    response = await handle();
  } catch (error) {
    record(500);
    throw error;
  }
  record(response.status);
  return withRequestId(response, requestId, routeLabel(pathname));
}
