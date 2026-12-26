/**
 * Shared Worker helpers for the split Workers (`immigration-ads`, `immigration-business`).
 *
 * Extracted from worker/index.ts (2026-12-26) — the same reviewed helpers the monolith
 * hands to the Ads/Business gateways (adsDeps / businessDeps, worker/index.ts ~8070).
 * Nothing is re-implemented here with different semantics; the only adaptations are
 * noted inline. This module is the single source of truth for these helpers across
 * the two new Workers, so the two copies cannot diverge in silence.
 *
 * Auth:
 * - getUserId — the local ES256 branch of the monolith's getUserId() (production runs
 *   AUTH_REMOTE_CHECK=local): worker-feed/auth.ts, getFeedUserId. Signature + expiry,
 *   then the KV denylist (ban / account-delete / explicit revoke). No Auth call.
 * - getUserIdFresh — the monolith's getUserIdFresh() semantics (worker/index.ts ~1439):
 *   local verify, denylist, a 60 s per-isolate digest cache, then a remote confirmation
 *   (GET /auth/v1/user, 10 s timeout). Money/storage routes must never trust the
 *   signature alone, so this one ignores the "local" shortcut, exactly as the
 *   monolith does. The in-flight joining map of the monolith is NOT reproduced:
 *   two concurrent fresh checks for the same token each confirm on their own
 *   (correct, just one extra Auth call under a burst).
 *
 * What this deliberately does NOT do:
 * - No remote-check modes ("shared" / "always"), no KV shared verdict. Those stay
 *   in `immigration`.
 * - No import of worker/index.ts itself: importing the monolith would drag its whole
 *   17 945-line program (and its top-level work) into each new Worker, which is
 *   exactly what the split is removing. The small pure helpers below are copied
 *   verbatim instead (readBoundedBody, SECURITY_HEADERS + CSP, allowRateLimit,
 *   json, clientIp) — keep them in sync with worker/index.ts if the monolith
 *   changes them; the ADR (0002 §5) records the sync debt.
 */

import { getBearerToken, getFeedUserId, verifyAccessTokenLocally, type FeedAuthEnv } from '../worker-feed/auth';
import { isAuthDenied } from './auth/denylist';
import type { PaymentsDeps } from './billing/payments/env';

export { getBearerToken, getFeedUserId };

/** What the shared helpers need: the Supabase endpoint + anon key, the KV denylist, the RateLimiter DO. */
export interface SharedWorkerEnv extends FeedAuthEnv {
  RATE_LIMITER?: DurableObjectNamespace;
}

const MAX_JSON_BYTES = 512 * 1024;

// --- Security headers (verbatim copy of worker/index.ts, 2026-12-26) --------------------
// frame-src has to spell out 'self' and the media hosts: naming any source at all
// stops it falling back to default-src, so Turnstile alone silently blocked every
// other iframe the app renders — external video posts (PostCard and ChatGroupPage
// embed www.youtube.com/embed/<id>) and the PDF document viewer in
// MyJourneyPage, whose src is a stored document URL on 'self', the legacy
// immi7.pages.dev domain, or Supabase storage. img.youtube.com/i.ytimg.com are the
// video thumbnails ChatGroupPage builds from the id (img.youtube.com redirects to
// i.ytimg.com, and a redirect is re-checked against the policy, so both are named).
// worker-src keeps blob: for browser APIs that spin short-lived workers from
// object URLs (same pattern as the console Worker CSP).
//
// The *.realtime.cloudflare.com hosts are video mentoring's RealtimeKit SDK
// (worker/mentoring/): the browser joins the call with the participant token
// this Worker hands it, and from there talks to the provider directly —
// api/api-silos (the meeting's state), location (the nearest media edge),
// da-collector (the SDK's own call-quality telemetry), socket-edge over wss
// (the signalling socket), rtk-assets (the UI kit's icons and sounds, hence
// img-src and media-src too). The media itself is WebRTC, which CSP does not
// govern. script-src is unchanged: the SDK ships inside our own bundle.
// Permissions-Policy gains display-capture=(self) for the screen-share button.
// js.stripe.com / *.stripe.com: Stripe.js + Payment Element iframes for in-app card checkout
// (HandyPay Connect). Settlement stays on our Worker + webhook — never trust the browser alone.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com https://js.stripe.com",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https://images.unsplash.com https://*.supabase.co https://immi7.pages.dev https://immitrip.com https://www.immitrip.com https://picsum.photos https://fastly.picsum.photos https://img.youtube.com https://i.ytimg.com https://api.maptiler.com https://upload.wikimedia.org https://thumb.wikimedia.org https://flagcdn.com https://rtk-assets.realtime.cloudflare.com https://*.stripe.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "media-src 'self' blob: https://*.supabase.co https://immi7.pages.dev https://immitrip.com https://www.immitrip.com https://rtk-assets.realtime.cloudflare.com",
  // The chat hub's WebSocket is same-site, but not every browser extends 'self' to wss:, so the
  // three hosts the app is served from are named. Additive — nothing else in the policy moves.
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co wss://immitrip.com wss://www.immitrip.com wss://immi7.pages.dev https://challenges.cloudflare.com https://api.realtime.cloudflare.com https://api-silos.realtime.cloudflare.com https://da-collector.realtime.cloudflare.com https://location.realtime.cloudflare.com wss://api.realtime.cloudflare.com wss://socket-edge.realtime.cloudflare.com https://rtk-assets.realtime.cloudflare.com https://api.maptiler.com https://*.maptiler.com https://tile.openstreetmap.org https://api.stripe.com https://*.stripe.com",
  "frame-src 'self' https://challenges.cloudflare.com https://www.youtube.com https://*.supabase.co https://immi7.pages.dev https://immitrip.com https://www.immitrip.com https://js.stripe.com https://hooks.stripe.com https://*.stripe.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Permissions-Policy": "geolocation=(self), camera=(self), microphone=(self), payment=(self), display-capture=(self)",
  "Cross-Origin-Opener-Policy": "same-origin",
  // Default: only same-site requests may read these responses (blocks cross-origin
  // Spectre-style reads of API JSON/private objects). serveMedia() below overrides
  // this to "cross-origin" for /media/* specifically — the CSP's img-src/media-src
  // comments explain why: historical uploads have their public URL permanently baked
  // in as an absolute https://immi7.pages.dev/media/... link, a DIFFERENT registrable
  // domain from immitrip.com, so "same-site" alone would break loading them.
  "Cross-Origin-Resource-Policy": "same-site",
};

/** JSON response with the security headers (verbatim copy of worker/index.ts json()). */
export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    // no-store: API responses are per-user (auth'd) — they must never land in the
    // browser/CDN cache where another session on the same machine could read them.
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...SECURITY_HEADERS, ...extra },
  });
}

function contentLengthExceeds(request: Request, limit: number): boolean {
  const raw = request.headers.get("Content-Length");
  if (!raw) return false;
  const length = Number(raw);
  return !Number.isSafeInteger(length) || length < 0 || length > limit;
}

/** Enforces the actual byte ceiling even without a trustworthy Content-Length (verbatim copy of worker/index.ts). */
export async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  if (contentLengthExceeds(request, maxBytes)) throw new RangeError("Request body too large.");
  if (!request.body) throw new SyntaxError("Missing request body.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new RangeError("Request body too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}

/** Reads JSON with an enforced byte ceiling, including chunked requests (verbatim copy of worker/index.ts). */
export async function readBoundedJson<T>(request: Request, maxBytes = MAX_JSON_BYTES): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await readBoundedBody(request, maxBytes))) as T;
}

/**
 * Fail-closed rate limit through the RateLimiter Durable Object (verbatim copy of
 * worker/index.ts allowRateLimit, except the env is this module's SharedWorkerEnv).
 * This gates billable work: if the limiter is unavailable, the call is refused.
 */
export async function allowRateLimit(
  key: string, kind: string, windowSeconds: number, max: number, env: SharedWorkerEnv, cost = 1,
): Promise<boolean> {
  try {
    if (!env.RATE_LIMITER) return false;
    const id = env.RATE_LIMITER.idFromName(`${kind}:${key}`);
    const response = await env.RATE_LIMITER.get(id).fetch("https://rate-limit/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ windowSeconds, max, cost }),
    });
    return response.ok && (await response.json() as { allowed?: boolean }).allowed === true;
  } catch (error) {
    // This gates billable work. Fail closed if the limiter is unavailable.
    console.error("Rate limiter unavailable:", kind, error);
    return false;
  }
}

/** CF-Connecting-IP, 'unknown' when absent (verbatim copy of worker/index.ts paymentsDeps). */
export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

// --- getUserIdFresh (monolith semantics, worker/index.ts getUserIdFresh + fetchUserIdRemotely) ---

const AUTH_CACHE_TTL_MS = 60_000; // revocation/ban is detected within this window
const AUTH_CACHE_MAX_ENTRIES = 5_000; // bounded: a flood of distinct valid tokens must not grow memory without limit
const FETCH_TIMEOUT_AUTH_MS = 10_000; // getUserId() — on the critical path of every authenticated route

/** Isolate auth verdict cache — keyed by SHA-256 of the JWT, never the JWT (OOM under multi-k distinct tokens). */
const authCache = new Map<string, { userId: string | null; expiresAt: number }>();

function rememberAuthVerdict(digest: string, userId: string | null): void {
  if (authCache.size >= AUTH_CACHE_MAX_ENTRIES) {
    const oldest = authCache.keys().next();
    if (!oldest.done) authCache.delete(oldest.value);
  }
  authCache.set(digest, { userId, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fetchUserIdRemotely(token: string, env: SharedWorkerEnv): Promise<{ userId: string | null; definitive: boolean }> {
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_AUTH_MS),
    });
    if (r.status === 401 || r.status === 403) return { userId: null, definitive: true };
    if (!r.ok) return { userId: null, definitive: false };
    const user = (await r.json()) as { id?: string };
    return { userId: typeof user?.id === "string" && user.id ? user.id : null, definitive: true };
  } catch {
    // Timeout or network failure — treat exactly like "not authenticated" rather
    // than letting every route this gates (every authenticated endpoint) hang.
    return { userId: null, definitive: false };
  }
}

/**
 * The confirmation that never trusts the signature alone, for routes that spend money or
 * storage: the card checkout, uploads, the AI turns. Honours the per-isolate cache (a minute),
 * so a burst of uploads is one Auth call, but ignores AUTH_REMOTE_CHECK's "local" shortcut.
 */
export async function getUserIdFresh(token: string | null, env: SharedWorkerEnv): Promise<string | null> {
  if (!token) return null;
  const local = await verifyAccessTokenLocally(token, env);
  if (local.state === "invalid") return null;
  const digest = await sha256Hex(token);
  if (local.state === "valid" && await isAuthDenied(env, local.sub, local.sessionId)) {
    rememberAuthVerdict(digest, null);
    return null;
  }
  const cached = authCache.get(digest);
  if (cached && cached.expiresAt > Date.now()) return cached.userId;
  const remote = await fetchUserIdRemotely(token, env);
  if (local.state === "valid" && remote.definitive) rememberAuthVerdict(digest, remote.userId);
  return remote.userId;
}

/**
 * The existing, reviewed helpers handed to the card payments (worker/billing/payments/);
 * nothing is re-implemented there (verbatim copy of worker/index.ts paymentsDeps).
 */
export function buildPaymentsDeps(env: SharedWorkerEnv, ctx: ExecutionContext): PaymentsDeps {
  return {
    getUserIdFresh: (token) => getUserIdFresh(token, env),
    getBearerToken,
    allowRateLimit: (key, kind, windowSeconds, max, cost) => allowRateLimit(key, kind, windowSeconds, max, env, cost),
    readBoundedJson: (request, maxBytes) => readBoundedJson<unknown>(request, maxBytes),
    readBoundedBody,
    json,
    clientIp: (request) => clientIp(request),
    waitUntil: (promise) => ctx.waitUntil(promise),
    now: () => Date.now(),
  };
}
