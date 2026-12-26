/**
 * Pages -> Worker proxy for the API surface, with an edge per-IP flood cap in front.
 *
 *   React (Pages)  ->  fetch('/api/...')  ->  this function  ->  Worker  ->  Supabase
 *
 * The frontend calls the API with *relative* paths (see src/lib/aiClient.ts,
 * creditsClient.ts, storage.ts). Forwarding over a Service Binding keeps those calls
 * same-origin, so none of them need changing and no CORS layer is required.
 *
 * A Service Binding is an internal, zero-latency call between the two deployments —
 * the request never leaves Cloudflare's network and the Worker's own URL doesn't
 * have to be public for this to work.
 *
 * PER-IP RATE LIMIT (audit item #3): a single source flooding /api used to reach the Worker on
 * every request. This caps requests per client IP here, at the Pages edge, BEFORE the Worker
 * runs — reusing the backend Worker's existing, strongly-consistent RateLimiter Durable Object
 * (cross-script binding), so no new infrastructure and the same proven counter. It is a
 * defense-in-depth layer against single-source floods; a distributed attack across many IPs is
 * the job of Cloudflare's network protection / Under Attack mode, not this.
 *
 * Two deliberate safety properties:
 *   - FAIL-OPEN: any error (missing binding, DO timeout) forwards the request instead of blocking,
 *     so this can never take the API down.
 *   - /api/public/* is EXEMPT: those are the cached SEO routes a crawler (one IP, many pages)
 *     legitimately hammers; throttling them would break indexing for no real protection gain.
 *   - The database's change events are EXEMPT too (see DB_EVENT_PATH below), but only a request
 *     shaped exactly like the database's; anything else on that path spends the general bucket.
 */
interface Env {
  /** Service binding to the backend Worker (see wrangler.jsonc). */
  API: Fetcher;
  /** Service binding to the chat hub Worker; only the WebSocket upgrade goes there (optional until it is deployed). */
  REALTIME?: Fetcher;
  /**
   * Service binding to the feed read Worker (wrangler.feed.jsonc, ADR 0001):
   * /api/home/page and /api/shorts/viral go there when bound, with fallback to
   * API on a missing binding or a 5xx — never on a 404, which the client treats
   * as "aggregator off" and falls back to /api/feed/page and then the direct RPC.
   */
  FEED?: Fetcher;
  /**
   * Service binding to the feed fan-out Worker (wrangler.feed-fanout.jsonc,
   * ADR 0001): POST /api/internal/db-event goes there when bound, else to API.
   * No 5xx fallback here — re-applying a db-event could double-enqueue fan-out.
   */
  FEED_FANOUT?: Fetcher;
  /**
   * Service bindings to the Ads and Business Workers (wrangler.ads.jsonc and
   * wrangler.business.jsonc, ADR 0002): /api/ads/* goes to ADS and /api/biz/*
   * (except /api/biz/panfilo/*) to BUSINESS — but only when the matching owner
   * gate below is "on". A 5xx there falls back to API, which still serves the
   * same routes; a 404 is passed through untouched.
   */
  ADS?: Fetcher;
  BUSINESS?: Fetcher;
  /** Cutover gates (ADR 0002, wrangler.jsonc vars): "on" routes to the new Worker, anything else stays on API. */
  ADS_OWNER?: string;
  BUSINESS_OWNER?: string;
  /** Cross-script binding to the Worker's RateLimiter DO (optional — limiter fails open without it). */
  RATE_LIMITER?: DurableObjectNamespace;
}

/** The one path served by the realtime Worker: the chat socket upgrade (worker/realtime/index.ts). */
const REALTIME_CONNECT_PATH = '/api/realtime/connect';

/** Feed read routes served by the feed Worker (worker-feed/index.ts, ADR 0001). */
const FEED_PATHS = new Set(['/api/home/page', '/api/shorts/viral']);

/** Ads routes served by the Ads Worker (worker-ads/index.ts, ADR 0002). */
const ADS_PREFIX = '/api/ads/';
/** Business routes served by the Business Worker (worker-business/index.ts, ADR 0002). */
const BIZ_PREFIX = '/api/biz/';
/** Business Panfilo stays on the main Worker in Phase 1 (ADR 0002 §4): the model chain, the AI Durable Object and the queues have not moved yet. */
const BIZ_PANFILO_PREFIX = '/api/biz/panfilo/';

// Generous by design: a real user (or a whole CGNAT sharing one IP) never approaches this on the
// low-frequency /api surface, while a single-source flood blows past it in seconds.
const PER_IP_WINDOW_SECONDS = 60;
const PER_IP_MAX = 600;
// Telemetry (/api/events/*) is NOT low-frequency: one Shorts viewer flushes up to ~10 times a
// minute, so sixty viewers behind one office or mobile-carrier IP would exhaust the bucket above
// and lose their feed and chat with it. It gets its own, larger bucket; the Worker still applies
// its per-account limit, a 16 KB bound and a verified session behind it.
const EVENTS_PREFIX = '/api/events/';
const EVENTS_PER_IP_MAX = 3000;
// The session pulse (/api/session/pulse) is periodic too: every visible tab asks once a minute, so
// a few hundred people behind one carrier IP would spend the general bucket on badges alone. Its own
// bucket, same size as the telemetry one; the Worker still applies its per-account limit (30/min)
// and a verified session behind it, and a 429 here only sends the tab to its direct RPC.
const PULSE_PATH = '/api/session/pulse';
// The database's change events (feed: 20261007121000, session pulse: 20261015141000) arrive from
// pg_net as a signed POST. Every legitimate one comes from ONE address — the database's egress — so
// a per-IP bucket here is a ceiling on the platform's whole event channel: in the general bucket
// (600/min) about 300 unread→read cycles a minute filled it, and a 429 loses the event (pg_net does
// not retry). A bucket sized for the database's peak instead (tens of thousands a minute at target
// scale) would still let any one address send that many, so it protects little, and it would put
// every event through ONE Durable Object (blockConcurrencyWhile serialises them, one storage write
// each, about the throughput one object sustains) for a Durable Object request fee each. So it is
// exempt:
//   - the Worker authenticates the call before any work (16 KB bounded read, HMAC-SHA256 over
//     "t.body", constant-time compare, a 5-minute replay window — worker/events/dbEvents.ts) and
//     answers 401/404/413 to anything else, at the cost of one HMAC;
//   - the zone WAF already skips rate limiting for exactly this path and method (cloudflare-pro-setup
//     custom rule 1b) for the same reason, and Cloudflare's L7 DDoS protection still applies;
//   - the production rate a single member can cause is bounded in the database itself: at most 32
//     events per transaction and 20 events / 200 accounts per member per minute (20261015141000).
// Only a request shaped like the database's is exempt: POST, exactly this path, and a well-formed
// X-Himmih-Signature whose timestamp is inside the Worker's replay window. Anything else on the path
// (a GET, no or a malformed signature, a stale or future timestamp) spends the general bucket.
const DB_EVENT_PATH = '/api/internal/db-event';
const DB_EVENT_SIGNATURE = /^t=(\d{1,12}),v1=[0-9a-f]{64}$/;
const DB_EVENT_MAX_SKEW_SECONDS = 300;

function isDatabaseEvent(request: Request, pathname: string): boolean {
  if (pathname !== DB_EVENT_PATH || request.method !== 'POST') return false;
  const match = DB_EVENT_SIGNATURE.exec(request.headers.get('X-Himmih-Signature') ?? '');
  return match !== null && Math.abs(Date.now() / 1000 - Number(match[1])) <= DB_EVENT_MAX_SKEW_SECONDS;
}

async function ipFloodBlocked(request: Request, env: Env, bucket: string, max: number): Promise<boolean> {
  if (!env.RATE_LIMITER) return false;
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return false; // no trustworthy client IP -> do not risk a false block
  const id = env.RATE_LIMITER.idFromName(`${bucket}:${ip}`);
  const res = await env.RATE_LIMITER.get(id).fetch('https://rate-limiter/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ windowSeconds: PER_IP_WINDOW_SECONDS, max }),
  });
  if (res.status !== 200) return false; // DO refused/misbehaved -> fail open
  const body = (await res.json()) as { allowed?: boolean };
  return body.allowed === false;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const { pathname } = new URL(request.url);
    const blocked = pathname.startsWith('/api/public/') || isDatabaseEvent(request, pathname)
      ? false
      : pathname.startsWith(EVENTS_PREFIX)
        ? await ipFloodBlocked(request, env, 'ip-events', EVENTS_PER_IP_MAX)
        : pathname === REALTIME_CONNECT_PATH
          // A reconnect wave from one office IP is normal; a bounded window of its own, never an exemption.
          ? await ipFloodBlocked(request, env, 'ip-ws', EVENTS_PER_IP_MAX)
          : pathname === PULSE_PATH
            ? await ipFloodBlocked(request, env, 'ip-pulse', EVENTS_PER_IP_MAX)
            : await ipFloodBlocked(request, env, 'ip', PER_IP_MAX);
    if (blocked) {
      return new Response(JSON.stringify({ error: 'Too many requests. Please slow down.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': String(PER_IP_WINDOW_SECONDS) },
      });
    }
  } catch {
    // Fail open: a limiter fault must never break the API.
  }
  // The chat socket upgrade is served by the realtime Worker; the 101 passes through the binding.
  if (new URL(request.url).pathname === REALTIME_CONNECT_PATH && env.REALTIME) return env.REALTIME.fetch(request);
  // The database's change events are served by the feed fan-out Worker (ADR 0001);
  // it forwards the non-feed kinds to the main Worker itself. No 5xx fallback.
  if (new URL(request.url).pathname === DB_EVENT_PATH && env.FEED_FANOUT) return env.FEED_FANOUT.fetch(request);
  // Feed reads are served by the feed Worker (ADR 0001). A 5xx there falls back to
  // the main Worker, which still serves the same routes; a 404 (AGGREGATOR_OFF /
  // SHORTS_EDGE_OFF) is passed through untouched — the client treats it as
  // "aggregator off" and falls back to /api/feed/page and then the direct RPC.
  if (FEED_PATHS.has(new URL(request.url).pathname) && env.FEED) {
    try {
      const feedResponse = await env.FEED.fetch(request);
      if (feedResponse.status >= 500) return env.API.fetch(request);
      return feedResponse;
    } catch {
      return env.API.fetch(request);
    }
  }
  // Ads routes are served by the Ads Worker (ADR 0002) — only when the
  // ADS_OWNER gate is on. A 5xx there falls back to the main Worker, which
  // still serves the same routes; a 404 is passed through untouched.
  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith(ADS_PREFIX) && env.ADS_OWNER === 'on' && env.ADS) {
    try {
      const adsResponse = await env.ADS.fetch(request);
      if (adsResponse.status >= 500) return env.API.fetch(request);
      return adsResponse;
    } catch {
      return env.API.fetch(request);
    }
  }
  // Business routes are served by the Business Worker (ADR 0002) — only when
  // the BUSINESS_OWNER gate is on, and never the Panfilo routes (they stay on
  // API in Phase 1). Same 5xx fallback, same 404 pass-through as Ads.
  // /api/business/suggestions is an unrelated social route: it does not start
  // with /api/biz/, so it never reaches this branch and stays on API.
  if (pathname.startsWith(BIZ_PREFIX) && !pathname.startsWith(BIZ_PANFILO_PREFIX) && env.BUSINESS_OWNER === 'on' && env.BUSINESS) {
    try {
      const businessResponse = await env.BUSINESS.fetch(request);
      if (businessResponse.status >= 500) return env.API.fetch(request);
      return businessResponse;
    } catch {
      return env.API.fetch(request);
    }
  }
  return env.API.fetch(request);
};
