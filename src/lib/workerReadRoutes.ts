/**
 * Kill switch for the cached Worker READ routes (`/api/feed/page`, `/api/profile/view`).
 *
 * CURRENTLY OFF — and this is not a placeholder, it is a measured decision.
 *
 * WHY (production measurements, 2026-09-01, via `wrangler tail` on the live Worker):
 *
 *   /api/feed/page?page=0   200 OK   wallTime 5986 ms
 *     {"resource":"feed_page","outcome":"miss","redis_latency_ms":4537}
 *   /api/home/sidebar       200 OK   wallTime 5967 ms
 *     {"resource":"home_sidebar","outcome":"miss","redis_latency_ms":4509}
 *
 *   Isolated probes against a Redis-backed public route (unique key per request, so a
 *   genuine miss each time): 1256, 689, 488, 384, 548, 408 ms per Redis GET.
 *
 * So the Upstash tier answers a single GET in ~400-700 ms warm, over 1.2 s cold, and spiked
 * to 4.5 s under the real page load. A cache-aside MISS costs GET + lock SET + value SET —
 * up to three of those in series, and `cacheGetOrSet` awaits the write before responding.
 * That is far more than the 4 parallel direct PostgREST reads it was meant to replace
 * (typically 200-600 ms total), so routing the feed through it made the primary content
 * SLOWER, not faster. The feed is the app's front page; it does not get to be the place we
 * find that out.
 *
 * The Worker routes themselves are correct and stay deployed (they are session-gated and
 * force the public-safe subset — see worker/cache/feed.ts). Only the CLIENT's use of them is
 * disabled, so the call sites below fall back to the direct Supabase reads they always had.
 *
 * TO RE-ENABLE: fix the latency first, then flip this to `true` and re-measure the same two
 * numbers above. The likely fix is already half-built — `worker/cache/cache.ts` writes every
 * value to BOTH Upstash and Cloudflare KV (`CACHE_KV`), but `cacheGet` reads Redis FIRST and
 * only falls back to KV. KV is edge-local (single-digit to tens of ms). Reading KV first, with
 * Redis as the cross-colo backstop, removes this latency from the hot path. Do not flip this
 * flag on the theory that it should be faster — flip it on a `wrangler tail` line showing it.
 */
export const WORKER_READ_ROUTES_ENABLED = false;
