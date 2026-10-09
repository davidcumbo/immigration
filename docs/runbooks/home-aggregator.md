# Runbook — Home aggregator (`GET /api/home/page`)

What it is: one request assembles the whole Home page at the edge — the ranked post session, the
stories strip in the viewer's order, the viral Shorts with their playback tokens, the shared
journeys/events/help lists — from cached, viewer-independent "leaves" (candidate pools, ranker
settings, hydrated cards) plus the viewer's cached interest vector. One database call per page
(the overlay: the viewer's likes/saves/blocks and the posts' live counters). The Feed falls back to
today's requests on `404 AGGREGATOR_OFF`.

Code: `worker/feed/` (aggregator, leaves, ranker, api, edgeCache, refresher),
`src/lib/homeAggregatorClient.ts`, `src/hooks/useHomeFeed.ts`.
Migrations: `20261007110000` (leaves), `20261007120000` (page overlay with counters).
Tests: `worker/feed/*.test.ts`, `src/lib/homeAggregatorClient.test.ts`.

## Before the first "on"

1. Apply `20261007110000_feed_aggregator_leaves.sql` then `20261007120000_feed_page_overlay.sql`
   (rehearsed on production in `begin … rollback` on 2026-10-07: pools 29–42 ms, hydration
   identical to `get_cached_feed_page` 19/19, vector 111 ms, overlay 3 ms). Without 110000 the
   route answers `404 AGGREGATOR_OFF` (a leaf is "missing") and nothing changes for the Feed;
   without 120000 the aggregator falls back to `feed_viewer_overlay` and the cards keep their
   cached counters.
2. Deploy the Worker with `HOME_AGGREGATOR: "off"`. The cron's pool refresh is a no-op while off.

## Rollout

| Step | `HOME_AGGREGATOR` | `HOME_AGGREGATOR_PERCENT` |
| --- | --- | --- |
| 1 | `on` | `5` |
| 2 | `on` | `25` → `50` → `100` |

The client remembers "served" per tab for an hour and "off" for 10 minutes
(`src/lib/homeAggregatorClient.ts`), so a switch propagates within those windows without a deploy.

### What to watch

- Response header `X-Home-Cache: colo` means the per-viewer 10 s colo cache answered.
- Workers Logs: `home_aggregator_failed` with `leaf` (which leaf failed → 503 with
  `Retry-After: 15`; the client keeps today's path for that request), `feed_pools_refresh`
  (cron and `trigger: db_event` from the refresher), `home_aggregator` request metrics in the
  `himmih_api` dataset (route label `/api/home/page`).
- Database: `feed_viewer_overlay`/`feed_page_overlay` calls should be ≈ one per Home page served;
  `feed_pool_*` calls ≈ one per 5 minutes per pool (cron) plus one per 5 s of post activity
  (refresher), independent of viewers; `feed_hydrate_posts` only for cards not yet cached.
- Compare surfaces during the partial rollout: the ranker is a line-by-line port of
  `rec_feed_posts`, `rec_surface_stories`, `shorts_viral_feed` with the same knobs
  (`feed_ranker_settings`); the documented differences are in `worker/feed/ranker.ts`.

### The viewer's Redis structures (`FEED_FOLLOWING_LIST`)

Off by default. Turning it on makes a new session read the viewer's following list (filled on
write by the fan-out, see `docs/runbooks/feed-db-events.md`) and seen set from Upstash, and
remember the page after the response. **Measure the round trip from the Worker first**: the
previous Upstash database measured 400–700 ms over REST (`worker/cache/cache.ts`); the aggregator
reads these only on page 0 and fails open, but a slow Redis still adds its latency to the first
page. Set `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (`wrangler secret put`), watch
`redis_latency_ms` in the cache metrics, and only then `FEED_FOLLOWING_LIST: "on"`.

### Rollback

`HOME_AGGREGATOR: "off"` → deploy. The route answers 404 for everyone; the Feed uses today's
requests at once for new tabs and within 10 minutes for tabs that were being served. Nothing in
the database has to change; the cached leaves expire on their own TTLs.
