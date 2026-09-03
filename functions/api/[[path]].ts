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
  /** Cross-script binding to the Worker's RateLimiter DO (optional — limiter fails open without it). */
  RATE_LIMITER?: DurableObjectNamespace;
}

// Generous by design: a real user (or a whole CGNAT sharing one IP) never approaches this on the
// low-frequency /api surface, while a single-source flood blows past it in seconds.
const PER_IP_WINDOW_SECONDS = 60;
const PER_IP_MAX = 600;

async function ipFloodBlocked(request: Request, env: Env): Promise<boolean> {
  if (!env.RATE_LIMITER) return false;
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return false; // no trustworthy client IP -> do not risk a false block
  const id = env.RATE_LIMITER.idFromName(`ip:${ip}`);
  const res = await env.RATE_LIMITER.get(id).fetch('https://rate-limiter/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ windowSeconds: PER_IP_WINDOW_SECONDS, max: PER_IP_MAX }),
  });
  if (res.status !== 200) return false; // DO refused/misbehaved -> fail open
  const body = (await res.json()) as { allowed?: boolean };
  return body.allowed === false;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/public/') && (await ipFloodBlocked(request, env))) {
      return new Response(JSON.stringify({ error: 'Too many requests. Please slow down.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': String(PER_IP_WINDOW_SECONDS) },
      });
    }
  } catch {
    // Fail open: a limiter fault must never break the API.
  }
  return env.API.fetch(request);
};
