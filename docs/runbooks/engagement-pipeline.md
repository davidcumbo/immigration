# Runbook — Shorts engagement pipeline (queue → batch → fold)

What it is: `POST /api/events/shorts` accepts a viewer's engagement batch at the edge and queues it
(`himmih-engagement`); a consumer applies up to 25 messages per database call
(`shorts_ingest_engagement_batch`); the Shorts' shared counters are written once per fold
(`shorts_fold_counter_deltas`, cron every 5 min at :03/:08/…), never once per viewer. Raw events go
to Workers Analytics Engine (`himmih_engagement`), not to Postgres.

Code: `worker/events/` (api, consumer, fold, shortsEngagement), `src/lib/engagementPipeline.ts`.
Migrations: `20261007100000`, `20261007100500`, `20261007122000` (apply in this order).
Tests: `supabase/tests/engagement_pipeline.sql` (disposable DB / PGlite), `worker/events/events.test.ts`.

**Two transports (2026-10-08).** The consumer's batch call and the maintenance tick's three
functions can run over the pooled edge connection (Cloudflare Hyperdrive, role `himmih_edge`)
instead of PostgREST, chosen per delivery / per tick by `EDGE_DB` + `EDGE_DB_PATHS` (`engagement`,
`maintenance`) and, for the consumer, `EDGE_DB_PERCENT` (the share of deliveries, by the first
message id). Over the edge a chunk is 100 messages with the function's 7 s start budget (25 and 4 s
over PostgREST) and the fold takes 10 000 rows per call (2 000); an edge failure is retried over
PostgREST in the same delivery / tick (`edgeFallbacks`), the receipts keeping a chunk the edge had
already committed from counting twice. `engagement_batch` gains `transport`, `edgeMs`,
`edgeFallbacks`; `engagement_maintenance` gains `transport`, `edgeFallbacks`. Switches, kill flag,
rollout, rollback and what to watch: `docs/runbooks/edge-db.md`. Nothing in this runbook changes
while `EDGE_DB` is `off` (the default).

## Before the first "on"

1. **Migrations** — rehearse each on production inside `begin … rollback`, then apply, in order:
   `20261007100000_engagement_pipeline.sql`, `20261007100500_engagement_first_time_once.sql`,
   `20261007122000_engagement_pipeline_hardening.sql`. The suite must be green on the disposable DB.
2. **Queues, with a 7-day retention** (the idempotency receipts live 7 days; a dead-letter replay
   must never find its receipt gone):
   ```sh
   npx wrangler queues create himmih-engagement     --message-retention-period-secs 604800
   npx wrangler queues create himmih-engagement-dlq --message-retention-period-secs 604800
   ```
3. **Secret** — the consumer's credential must exist on the Worker:
   `npx wrangler secret list --config wrangler.worker.jsonc` must show `SUPABASE_SERVICE_ROLE_KEY`.
   Without it the route answers `404 PIPELINE_OFF` by design (readiness), so nothing is queued.
4. **The role timeout** (project decision, not taken by the code). PostgREST runs service_role under
   `authenticator`'s `statement_timeout = 8s` / `lock_timeout = 8s`. Everything is sized to finish
   inside that (25-message chunks, a 4 s start budget in the function, 2 000-row folds). If the
   owner prefers headroom:
   ```sql
   alter role service_role set statement_timeout = '30s';
   alter role service_role set lock_timeout = '5s';
   notify pgrst, 'reload config';
   select rolname, rolconfig from pg_roles where rolname in ('authenticator','service_role');
   ```
   The Worker's own timeouts (35 s) are already above either value: it never abandons a call
   Postgres is still running.
5. Deploy the Worker (`npm run cf:deploy`) with `ENGAGEMENT_PIPELINE: "off"`. The consumer and the
   maintenance are live but idle; the route is 404.

## Rollout

`wrangler.worker.jsonc` vars, one step at a time, a deploy per step:

| Step | `ENGAGEMENT_PIPELINE` | `ENGAGEMENT_PIPELINE_PERCENT` | Watch for at least |
| --- | --- | --- | --- |
| 1 | `on` | `5` | 1 day |
| 2 | `on` | `25` | 1 day |
| 3 | `on` | `50` | 1 day |
| 4 | `on` | `100` | — |

A blank or mistyped percent means **0** (off), never everyone. The share is by account
(`platform/rollout.ts`), so an account either always or never uses the queue.

### What to watch (Workers Logs, payload-free lines)

- `engagement_batch` per delivery: `acked`, `retried`, `unanswered` (the function ran out of its
  4 s budget — normal in small numbers, a sizing problem if it is most of the batch),
  `upstreamFailures`, `upstreamStatus`/`upstreamCode` (`PGRST202` = migration missing, 401 = key),
  `upstreamMs`, `sqlstates` (per-message SQLSTATEs: `40P01` deadlocks, `55P03` lock timeouts),
  `bridgeFailures` (learning credit skipped).
- `engagement_maintenance` per tick: `folds`, `rows`, `shorts`, `rescoreQueued`, `rescored`,
  `receiptsPruned`, `windowsPruned`, `backlogRemaining` (must return to 0 every tick; a growing
  value means the fold cannot keep up), `offWithBacklog` (mode is off but deltas still arrived —
  the drain was not finished), `elapsedMs`, `reason`/`status` on failure.
- `engagement_enqueue_failed`: the queue refused (throughput/backlog). Players retry once after
  `Retry-After`, then drop the batch — telemetry is the first thing given up under pressure.
- Queue depth: `npx wrangler queues info himmih-engagement` (backlog, DLQ depth).
- Database (read-only):
  ```sql
  select count(*) from public.short_counter_deltas;                 -- must stay small between folds
  select count(*), min(received_at) from public.engagement_ingest_receipts;
  select count(*) from public.shorts_rescore_pending;
  ```
- Analytics Engine vs Postgres will differ by design: AE is written only after the queue accepted
  and only for Shorts with cached playback facts; the database additionally rejects duplicates,
  non-visible Shorts and over-budget messages.

### Rollback (the only safe order)

1. `ENGAGEMENT_PIPELINE: "drain"` → deploy. The route answers 404 for everyone (players switch to
   the direct call within 10 minutes), the consumer and the maintenance keep running.
2. Wait until **both** are zero: `wrangler queues info himmih-engagement` backlog **and**
   `select count(*) from public.short_counter_deltas`. The maintenance runs in every mode, so
   nothing is stranded even if this step is skipped — but do not skip it before a schema rollback.
3. `ENGAGEMENT_PIPELINE: "off"` → deploy.
4. Only if the migrations themselves must go: follow the ROLLBACK sections in their headers, in
   reverse order (122000, then 100500, then 100000). Refuse to drop `short_counter_deltas` while
   it is not empty — those are counted events that were accepted with a 202.

### Dead letters

After 20 retries (≈ 3 hours of jittered delays) a message lands in `himmih-engagement-dlq`. It is
still idempotent to replay within the 7-day receipt window. There is **no replay tool yet**: replaying
means reading the DLQ with a pull consumer and re-sending to `himmih-engagement` — write
`scripts/queues/replay-dlq.mjs` before the first incident needs it, or replay from the Cloudflare
dashboard. A message whose SQLSTATE is in class 22 or 23503 was *skipped* (acknowledged), not
dead-lettered: those are unreadable forever and there is nothing to replay.

## Known limits (be honest in the report)

- The queued path removes the per-viewer **contention** on the Shorts' shared rows and the raw
  `short_view_events` writes, but each message still costs ~20 statements on Postgres (receipt,
  budget, signal row, recommendation bridge). On the Micro instance that is tens of messages per
  second sustained. The next step for the stated target is **set-based ingest** (one
  `INSERT … SELECT FROM jsonb_to_recordset … ON CONFLICT` per chunk) and **pre-aggregation at the
  edge** (a per-user-shard Durable Object coalescing flushes), measured with
  `scripts/load/` before any cohort beyond 5 %.
- `short_view_events` is written by the direct path only: for cohort accounts the raw store is
  Analytics Engine. Nothing reads the table today except its 90-day cleanup.
