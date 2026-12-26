# ADR 0001 — Two feed Workers: `immigration-feed` and `immigration-feed-fanout`

**Date:** 2026-12-26
**Status:** Accepted (Phase 1 — ownership split, physical relocation deferred)
**Context:** Audit `workspace/goals/immitrip-platform-management/files/auditoria-feed-2026-12-26.md`
(repo `davidcumbo/immigration`, commit `efb99cf0`, 2026-12-22).
**Goal:** serve 1M users / 10M posts / 2M videos without changing behaviour.

## Decision

1. **Two new Workers, same account, same Supabase project.**
   - `immigration-feed` (`worker-feed/`, `wrangler.feed.jsonc`) — read-only: serves
     `GET /api/home/page` and `GET /api/shorts/viral`.
   - `immigration-feed-fanout` (`worker-feed-fanout/`, `wrangler.feed-fanout.jsonc`) —
     build-only: owns `POST /api/internal/db-event` (feed part), consumes queue
     `himmih-feed-events`, owns `FeedPoolRefresher` and the `*/2` / `*/5` feed cron jobs.
   - `GET /api/feed/page` (legacy shared page, `handleFeedPage` inline in
     `worker/index.ts`) **stays in `immigration` in Phase 1** — extracting it also
     needs `allowSharedRead`, `stripBlockedFromFeedPage` and the shared-read semaphore
     from the monolith. It is the Phase 2 follow-up, not this PR.

2. **Shared code, not copied code.**
   Both new Workers import the existing modules from `../worker/...` (single source
   of truth). The repo already duplicates types between Workers on purpose
   (`worker-social/index.ts`: "Duplicated rather than shared because the two Workers
   deploy independently"), but duplicating the feed's shared machinery (cache keys,
   Redis structures, RPC transport, Hyperdrive) would let the two copies diverge in
   silence — exactly the failure the audit warns about. Sharing by import is what
   `wrangler.realtime.jsonc` already does (`main: "worker/realtime/index.ts"`).
   The only physical moves in this PR are the two pure modules:
   - `worker/feed/ranker.ts` → `worker-feed/ranker.ts` (one import: `fnv1a32` from
     `../platform/rollout`; pure, no I/O — confirmed by the audit).
   - `worker/feed/edgeCache.ts` → `worker-feed/edgeCache.ts` (zero imports).
   Both old paths stay as re-export shims (`export * from '../../worker-feed/...'`)
   so every existing import in `worker/` keeps working unchanged. Moving the rest
   (`aggregator.ts`, `leaves.ts`, `cache/feed.ts`, `fanout.ts`, `feedConsumer.ts`,
   `refresher.ts`, `feedJobs.ts`, `redisStructures.ts`) physically would also move
   their whole dependency closure (`worker/cache/*`, `worker/db/*`,
   `worker/supabaseRpc.ts`, `worker/shorts.ts`) in the same PR, with no staging
   environment to test it in (confirmed: no staging exists). That relocation is
   Phase 2, after the new Workers are deployed and measured.

3. **Shorts go into `immigration-feed`.**
   `GET /api/shorts/viral` is a feed surface (shared pool + viewer vector + the
   same ranker as Home) and already answers 404 `SHORTS_EDGE_OFF` so the client
   falls back to the direct RPC — the same shape as the aggregator. It moves with
   the read Worker.

4. **The db-event route is the fan-out origin — and it stays split by kind.**
   Posts are written straight from the browser to PostgREST; the Worker only learns
   about them via Postgres trigger → pg_net → `POST /api/internal/db-event`.
   `immigration-social` is moderation only and receives no posts, so the fan-out
   cannot be built from it. The fan-out Worker handles the feed part of the route
   (tables `posts` / `turismo_posts`, signature verification, `applyDbEvent`) and
   **forwards every other kind** (`unread_bump`, `push`, `auth_deny`,
   `session_pulse`) unchanged to `immigration` over a service binding, which keeps
   owning them. The Pages proxy routes the path to the fan-out Worker when its
   binding exists, otherwise to `immigration` as today.

5. **Auth in `immigration-feed`: local ES256 verification, same as production.**
   Production runs `AUTH_REMOTE_CHECK=local`: verify the ES256 signature against
   the Supabase JWKS, check expiry, then the KV denylist (`worker/auth/denylist.ts`).
   The feed Worker reuses exactly that logic (`worker-feed/auth.ts`, extracted from
   `worker/index.ts` — local mode only). It does **not** call `GET /auth/v1/user`
   per request: the monolith's own comments record that this turned the Worker into
   an amplifier pointed at Auth during load testing. The remote check (`shared` /
   `always` modes, in-flight joining, `getUserIdFresh`) stays in `immigration` for
   the money/storage/AI routes that need it. Consequence, accepted: if
   `AUTH_REMOTE_CHECK` is ever changed away from `local` in `immigration`, the feed
   Worker still verifies locally — which is the production default and the
   documented decision. Extracting the full `getUserId` into a shared auth module
   is a Phase 2 follow-up.

6. **Secrets: least privilege per Worker.**
   - `immigration-feed` holds `SUPABASE_ANON_KEY` (user RPCs) and `SIGNING_SECRET`
     (playback tokens, via the aggregator) — **no service-role key**.
   - `immigration-feed-fanout` holds `SUPABASE_SERVICE_ROLE_KEY` (fan-out RPCs and
     the counter flush) and `DB_EVENT_SECRET` (HMAC) — it is the only Worker besides
     `immigration` that needs them.
   - Both share the existing `CACHE_KV` namespace, the `HYPERDRIVE` config
     `himmih-edge-db`, and the Upstash Redis secrets (same credentials, same keys —
     the two Workers read/write the same feed lists; splitting the keys would split
     the feed).

7. **Cutover is gated, not big-bang.**
   - The Pages proxy (`functions/api/[[path]].ts`) routes `/api/home/page` and
     `/api/shorts/viral` to the `FEED` binding when it exists, and falls back to
     `API` (`immigration`) when it does not — and on a 5xx from `FEED`, so a bad
     feed deploy degrades to today's path instead of breaking Home. A 404
     `AGGREGATOR_OFF` / `SHORTS_EDGE_OFF` is passed through untouched: the client
     already treats it as "aggregator off" and falls back to `/api/feed/page` and
     then to the direct RPC.
   - `POST /api/internal/db-event` goes to `FEED_FANOUT` when bound, else to `API`.
     No 5xx fallback here: re-applying a db-event could double-enqueue fan-out.
   - The fan-out Worker's cron jobs are gated by `FEED_FANOUT_OWNER=off` (default).
     Until the cutover PR flips it to `on` **and** removes the feed jobs from
     `immigration`'s `scheduled()` in the same change, the jobs keep running only
     in `immigration` — running them in both Workers would double-run FYP/flush.
     The queue consumer is the exception: `himmih-feed-events` can have one
     consumer, so deploying the fan-out Worker reassigns it from `immigration`
     (verify in the dashboard after the first deploy; the DLQ stays untouched).
   - `wrangler.jsonc` (Pages) gains the `FEED` / `FEED_FANOUT` service bindings.
     **Deploy order:** deploy the two Workers first (secrets set beforehand with
     `wrangler secret put --config wrangler.feed*.jsonc`), then deploy Pages.
     Binding Pages to a Worker that does not exist yet fails the Pages deploy.
   - The frontend hook `src/hooks/useHomeFeed.ts` is **not edited** in this PR.
     It already follows the required pattern (Worker-first via `platformUrl`,
     404 → shared page → direct RPC fallback, see `src/lib/homeAggregatorClient.ts`),
     and the endpoint move happens at the Pages proxy — the single place that
     decides which Worker serves a path. Duplicating that routing in the client
     would be a second source of truth. The full frontend work (reducing the 642
     direct PostgREST reads) is out of scope for this PR.

## Consequences

- New failure domain is isolated: a slow feed no longer shares an isolate pool
  with cases, leads and Panfilo.ai; a slow Panfilo.ai no longer shares one with
  the feed.
- `FeedPoolRefresher` is now owned by the fan-out Worker. Its Durable Object
  identity changes (one global object per script): after cutover, the old object
  in `immigration` is orphaned and stops receiving schedules. The 5-minute cron
  remains the safety net.
- `FEED_CLASSIFY_BATCH` (Level-3 glm classify) is **not** moved in Phase 1:
  `runFeedRedisJobs` in the fan-out Worker runs without `runClassifyPrompt`
  (classify → "noop", per `feedJobs.ts`), because the prompt builder lives inline
  in `worker/index.ts`'s `scheduled()` twice. Classify keeps running in
  `immigration` until the prompt is extracted into a shared module (Phase 2).
- No staging exists, so the first deploy of each Worker must be verified with
  `wrangler deploy --dry-run`, `wrangler tail`, and the dashboard (queue consumer,
  DLQ, cron triggers) before the Pages proxy is pointed at them.
- **Security-gate coverage follow-up (not fixed here):** `scripts/security-gate.mjs`
  only scans paths under `worker/` for service-key readers (`SERVICE_KEY_READERS`)
  and only scans the code trees `src`, `worker`, `functions`, `worker-chatbot`,
  `worker-social`, `scripts` for the edge-DB rules (`EDGE_DB_CODE_TREES`). The new
  directories `worker-feed/` and `worker-feed-fanout/` are outside both. This PR
  documents the reviewer decision by adding `worker-feed-fanout/index.ts` to
  `SERVICE_KEY_READERS` (it reads the service key for the fan-out RPCs and the
  counter flush, as `worker/index.ts` and `worker/events/fanout.ts` already did),
  but the gate does not enforce it yet. Follow-up: extend both lists to the new
  directories and update the gate's tests, so a future service-key reader or
  edge-DB call site in the feed Workers fails the gate like any other.
- Out of scope (kept for later, as in the audit §8): DB partitioning / index
  review / read replica, Cloudflare Stream for the 2M videos, the `FeedPoolRefresher`
  split by pool, and re-evaluating `FANOUT_MAX_FOLLOWERS` (25 000) and pool sizes
  (800 / 2 000) at 10M posts.

## Alternatives considered

- **Copy the feed code into the new Workers:** rejected — the audit's risk #2
  (contracts, Redis keys and TTLs diverging in silence) and the repo's own
  duplication is only for small types, not for 45 files of machinery.
- **Move every feed file physically in this PR:** rejected — no staging, no local
  clone available in this session, and the dependency closure (`cache`, `db`,
  `supabaseRpc`, `shorts`) would have to move with it; the ownership split above
  delivers the isolation with a reviewable diff.
- **Feed auth via `GET /auth/v1/user` per request:** rejected — the monolith
  documents this as an Auth amplifier found in load testing; local ES256
  verification is what production already does.
- **One Worker for both read and fan-out:** rejected — read is latency-sensitive
  and cache-heavy, fan-out is throughput-heavy and queue-driven; they scale and
  fail independently, and the audit's 1M-user design separates them.
