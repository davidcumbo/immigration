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
 */
interface Env {
  /** Service binding to the backend Worker (see wrangler.jsonc). */
  API: Fetcher;
  /** Service binding to the chat hub Worker; only the WebSocket upgrade goes there (optional until it is deployed). */
  REALTIME?: Fetcher;
  /** Cross-script binding to the Worker's RateLimiter DO (optional — limiter fails open without it). */
  RATE_LIMITER?: DurableObjectNamespace;
}

/** The one path served by the realtime Worker: the chat socket upgrade (worker/realtime/index.ts). */
const REALTIME_CONNECT_PATH = '/api/realtime/connect';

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
    const blocked = pathname.startsWith('/api/public/')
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
  return env.API.fetch(request);
};
