# Runbook — database change events to the edge (`/api/internal/db-event`) and fan-out on write

What it is: an AFTER trigger on `posts` and `turismo_posts` posts a small signed event through
`pg_net` to the Worker. The Worker forgets the changed card, asks the `FeedPoolRefresher` Durable
Object to rebuild the pool (coalesced to one rebuild per 5 s) and, for a post that just became
visible, queues a fan-out (`himmih-feed-events`) that puts the post into each follower's "following"
list in Redis (accounts above 10 000 followers are served on read instead).

Code: `worker/events/dbEvents.ts`, `worker/feed/refresher.ts`, `worker/events/fanout.ts`,
`worker/events/feedConsumer.ts`, `worker/cache/redisStructures.ts`.
Migration: `20261007121000_feed_db_events.sql`. Tests: `worker/events/dbEvents.test.ts`,
`worker/events/fanout.test.ts`, `worker/feed/refresher.test.ts`, `worker/cache/redisStructures.test.ts`.

**Two transports (2026-10-08).** The fan-out's follower reads are two SQL functions,
`feed_follower_count` (an exact count, bounded one past the celebrity ceiling) and
`feed_follower_page` (one keyset page of ≤ 1 000 ids), created by migration
`20261008160000_edge_db_role.sql` — apply it BEFORE deploying a Worker with this fan-out: PostgREST
answers `404 PGRST202` for a missing function, and every fan-out message would be retried to the
dead letter queue until it exists. Both run as `service_role` over PostgREST or, when `EDGE_DB` is
`on` and `EDGE_DB_PATHS` lists `fanout`, as `himmih_edge` over the pooled edge connection (one
transport per event, PostgREST as the fallback). The refresher's alarm takes the same `pools`
switch as the cron's `refreshFeedPools` (in `shadow` both transports run and a difference is logged
as `feed_pools_shadow_mismatch`). Switches, kill flag, rollout and rollback: `docs/runbooks/edge-db.md`.

## Setup (the trigger is inert until every step is done)

1. Apply `20261007121000_feed_db_events.sql` (rehearsed on production in `begin … rollback` on
   2026-10-07: inert without secrets; insert/content update/delete → exactly one signed queue row
   each, a counter-only update → none; signatures verified byte for byte against what pg_net
   sends; fires for an authenticated member even with EXECUTE revoked).
2. Create the queues (7-day retention, same reason as the engagement queue):
   ```sh
   npx wrangler queues create himmih-feed-events     --message-retention-period-secs 604800
   npx wrangler queues create himmih-feed-events-dlq --message-retention-period-secs 604800
   ```
3. Deploy the Worker (the `v3-feed-refresher` Durable Object migration ships with it).
4. One shared secret, two places. Generate 64 hex characters and:
   ```sh
   npx wrangler secret put DB_EVENT_SECRET --config wrangler.worker.jsonc
   ```
   ```sql
   select vault.create_secret('https://immitrip.com/api/internal/db-event', 'feed_webhook_url',
                              'Where feed_notify_edge() posts change events');
   select vault.create_secret('<the same 64 hex chars>', 'feed_webhook_secret',
                              'HMAC key for feed change events; same value as the Worker secret DB_EVENT_SECRET');
   ```
   From this moment the trigger posts. Until the Worker secret exists the route answers 404 (and
   pg_net simply records the 404s).
5. **Edge exemption.** The call arrives from Supabase's egress with `User-Agent: himmih-db-events/1`,
   no cookie and no browser fingerprint. The Worker exempts the path from its own bot defence (the
   HMAC signature is the authentication), but the zone's WAF / Super Bot Fight Mode must not
   challenge it either: add a custom rule for `http.request.uri.path eq "/api/internal/db-event"`
   that skips SBFM, managed rules and rate limiting — the same shape as the Stripe webhook rule in
   `cloudflare-pro-setup/` (its README documents the skip options and the ordering rule: skips
   before the bot rules).

## Verify

```sql
-- the last events pg_net sent and what the edge answered (status 200 = accepted; 401 = secrets differ)
select id, status_code, content::text, created from net._http_response order by id desc limit 10;
```
Workers Logs: `db_event` lines (`table`, `op`, `refresh: scheduled`, `queued`), then
`feed_pools_refresh` with `trigger: "db_event"` within ~5 s, then `feed_event_batch` from the
consumer (`done`/`skipped`/`retried`, `lists` written). With Redis unconfigured the consumer logs
`skipped` (`redis_off`): correct, nothing to write to.

Rate: one event per post/story insert, delete, or feed-relevant update (never per like or view).
The refresher turns any burst into at most one `feed_pool_posts` read per 5 seconds.

## Rotation and rollback

- Rotate: `wrangler secret put` the new value, then update the vault secret
  (`update vault.secrets …` is not supported — `select vault.update_secret(id, new_secret)`),
  within the 5-minute signature window; a few 401s meanwhile only mean slower caches.
- Rollback: drop the four triggers and the function per the migration header; optionally delete the
  two vault secrets. The caches go back to learning by expiry (cards 2 h, pools ≤ 10 min / the
  5-minute cron). The fan-out lists stop being filled and age out (7-day TTL).
