/**
 * Kill switch for the cached Worker READ routes (`/api/feed/page`, `/api/profile/view`).
 *
 * ON — and, like the reason it was ever off, this is a measured decision rather than a
 * theory. Both sets of numbers are kept below, because the pair is the actual lesson.
 *
 * AFTER (same probes, after worker/cache/cache.ts was changed to read Workers KV first
 * instead of Upstash Redis; production, 2026-09-01):
 *
 *   cache hit   tier=kv   latency_ms 3, 3, 5
 *   cache miss  tier=kv   latency_ms 222, 228, 320, 352, 417  (dominated by the upstream
 *                                                              read, which is the point)
 *
 * A hit went from ~500 ms (worst observed 4537 ms) to 3 ms. That is the difference between
 * a cache that costs more than the database it fronts and one that does its job.
 *
 * BEFORE (production measurements, 2026-09-01, via `wrangler tail` on the live Worker):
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
 * IF THIS EVER NEEDS TURNING OFF AGAIN: flipping it to `false` is a complete, safe rollback.
 * Both call sites keep their original direct-Supabase reads behind this flag, the constant
 * folds at build time (the route strings disappear from the bundle entirely), and the Worker
 * routes stay deployed and harmless. No revert commit required.
 *
 * AND THE RULE THAT PRODUCED THE NUMBERS ABOVE: do not flip this flag on the theory that
 * something should be faster. Flip it on a `wrangler tail` line showing that it is.
 */
export const WORKER_READ_ROUTES_ENABLED = true;

/**
 * 2026-09-01 RPC REWRITE (not yet activated):
 *
 * The three disabled routes now issue one PostgREST RPC per cache miss:
 *   feed 4 -> 1, profile 7 -> 1, business suggestions up to 5 -> 1.
 * Unit/integration proof: worker/feedPage.test.ts, worker/profileView.test.ts and
 * worker/businessSuggestions.test.ts assert exactly one RPC and the mandatory public-status
 * predicates in 20260901133000_cached_shared_read_rpcs.sql.
 *
 * This flag deliberately remains false until BOTH production gates are recorded here:
 *   1. live pg_policies audit after applying the migration as SECURITY INVOKER;
 *   2. concurrent npm run load:worker-reads result, correlated with pg_stat_activity and
 *      Worker logs, showing no pool queue/timeouts in these or unrelated API routes.
 *
 * Local test counts are not substituted for those live measurements.
 *
 * LIVE POLICY AUDIT COMPLETED, project aqntoiismiwfjnknjhyk, 2026-09-01:
 *   posts: approved OR author OR admin/staff       -> SQL forces approved
 *   turismo_journeys: published OR owner           -> SQL forces published/null
 *   business_profiles/services: active OR owner/admin/staff -> SQL forces active
 *   community_groups/events/countries: invariant SELECT
 *   event_participants: viewer/admin/organizer/permission dependent
 *
 * The last table was removed from get_cached_profile_view after this audit. Attendance remains
 * a direct, uncached ProfilePage query. Catalog verification after applying the migration:
 * all three functions prosecdef=false (SECURITY INVOKER), anon EXECUTE=false,
 * authenticated EXECUTE=true; profile RPC contains no event_participants reference.
 */

/**
 * EMERGENCY DISABLE, 2026-09-01 ~18:15: re-disabled minutes after the KV fix above, on
 * production evidence that ALSO implicates routes this file never touches. `wrangler tail`
 * during a real page load showed `/api/public/ads` and `/api/shorts/playback-token` — both
 * pre-existing, neither behind this flag — timing out at ~10s alongside `/api/feed/page` and
 * `/api/home/sidebar`. That points at Worker->Supabase load or pool pressure broader than
 * this file's routes, not a defect specific to the KV-tier change. Cutting THESE routes'
 * contribution to concurrent Postgres calls is the fastest lever available while that gets
 * investigated properly — see the incident notes being gathered alongside this change.
 */

/**
 * RE-ACTIVATED, 2026-09-02, after the RPC rewrite and a global Durable Object semaphore:
 *
 *   before coordinator: 60 requests, 15 concurrent, 12 failures,
 *                       p50 10588 ms, p95 12131 ms, max 12522 ms
 *   after coordinator:  60 requests, 15 concurrent, 0 failures, 60x 200,
 *                       p50 3405 ms, p95 5258 ms, max 5270 ms
 *   confirmation run:   30 requests, 15 concurrent, 0 failures, 30x 200
 *
 * Each cache miss is one SECURITY INVOKER RPC. The shared coordinator admits at most three
 * upstream PostgREST calls at once; nine simultaneous calls are covered by a regression test.
 * This constant remains the immediate client-side rollback if production evidence regresses.
 */
