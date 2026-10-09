# Load testing the Worker locally — and modelling 5 000 000 users

`scripts/load/` lets you run the Cloudflare Worker under `wrangler dev` against a **fake Supabase** that counts
every database call, drive it with **millions of distinct identities** (distinct ES256 access tokens), and turn
the measured cost of each user action into a capacity model for five million people.

Everything is plain Node (≥ 22, ESM `.mjs`), no new npm dependencies, and talks only to the two local servers you
name on the command line.

## What a local run proves — and what it does not

**Proves**

- **Database calls per user action.** The fake counts every PostgREST RPC/table read and every Auth confirmation
  by name and method; the generator diffs the counters around each step and divides by the actions it performed.
  This is exact, deterministic, and the single most useful number for capacity: it is what gets multiplied by the
  population.
- **The Worker's logic under concurrency**: cache hits and misses (Workers KV is simulated locally), the
  rate-limit Durable Object, the shared-read RPC coordinator, the per-token auth cache, the rollout switches.
- **Queue batching.** With `ENGAGEMENT_PIPELINE=on`, `POST /api/events/shorts` → local queue → consumer →
  **one** `shorts_ingest_engagement_batch` per delivery of up to 100 messages. You see it in the counters.
- **Failure behaviour.** Inject latency, 5xx or timeouts into the database and watch what the Worker does:
  fail-open block checks, fail-closed compliance checks, the 10 s RPC timeout, SLO abort.

**Does not prove**

- Production hardware limits. The fake answers in microseconds from memory; Postgres does not. The only production
  number we have is the read-path knee measured on **2026-10-05**: **~200–300 req/s on the Micro instance at
  c = 48 with zero errors** (`docs`/memory, load test 2026-10-05). The model uses 250 req/s as its ceiling.
- Cloudflare's global throughput, colo behaviour, or edge-cache hit rates across hundreds of isolates. Locally
  there is **one** isolate; production has many, so per-isolate caches (the 60 s auth cache) help *less* in
  production than here, never more.
- Anything on the same laptop's CPU budget at c ≥ 32: the generator, workerd and the fake share four cores, so
  high-concurrency latencies are inflated. Trust the *DB calls per action* columns everywhere; trust latency only
  at the low steps.

## 1. Start the fake Supabase

```sh
node scripts/load/fake-supabase.mjs            # default port 54321; FAKE_SUPABASE_PORT=… to change
FAKE_SUPABASE_QUIET=1 node scripts/load/fake-supabase.mjs   # no 10-second summary line
```

On start it generates a P-256 key pair, serves the public half at `GET /auth/v1/.well-known/jwks.json`
(`kid: load-1`, `alg: ES256` — exactly what `verifyAccessTokenLocally` in `worker/index.ts` filters on) and
writes the **private** JWK to `scripts/load/.fake-supabase-key.json` (gitignored via `scripts/load/.gitignore`).
`gen.mjs` reads that file to sign tokens. Restarting the fake rotates the key: restart `wrangler dev` afterwards
too (it caches the JWKS for 10 minutes), or every request will be 401.

What it answers, from `scripts/load/fixtures.mjs`:

| Route | Behaviour |
| --- | --- |
| `GET /auth/v1/user` | Verifies the bearer JWT with the key (ES256, `exp`, `nbf`); 200 `{id: <sub>, aud, role}` or 401 `bad_jwt`. **Counted as `auth/user`.** |
| `POST /rest/v1/rpc/<fn>` | Fixture per function: `get_cached_feed_page` (20 posts / 10 turismo / 5 journeys / 5 events / 2 help, uuid ids), `get_cached_profile_view`, `rec_blocked_among` (`[]`), `users_are_blocked` (`false`), `feed_viewer_overlay`, `session_pulse`, `session_bootstrap`, `has_pending_compliance` (`false`), `shorts_playback_facts` (every id, with author), `shorts_get_one`, `shorts_for_you_feed`, `shorts_viral_feed`, `talent_list_open_jobs` (`{jobs: []}`), `shorts_ingest_engagement_batch` (`{results: [{id, status: 'applied'}…]}`), `shorts_fold_counter_deltas`, `shorts_record_engagement`, `messages_inbox`, `rec_get_config`, `get_paginated_turismo_posts`. Unknown → 404 `PGRST202` worded like PostgREST. |
| `GET /rest/v1/<table>?…` | `accommodations`, `business_profiles`, `blog_posts` (4 articles + 4 news), `posts`, `direct_messages`, `admin_user_messages`, `messages`; `eq.` filters, `select` projection and `limit` from the query string are applied. Unknown → 404 `PGRST205`. |
| writes to `/rest/v1/<table>` | 201 / 204 with no body, counted. |
| any user JWT on `/rest` | verified like PostgREST does: expired/forged → 401 `PGRST301`. An opaque bearer (the anon or service-role placeholder) is accepted as that role. |

Control routes (never subject to injection): `GET /__health`, `GET /__stats`, `POST /__inject`, `POST /__reset`.

`GET /__stats` returns

```json
{ "calls": { "POST rpc/get_cached_feed_page": 3, "GET table/blog_posts": 2, "GET auth/user": 41 },
  "byName": { "rpc/get_cached_feed_page": 3, "…": 1 },
  "kinds": { "rpc": 3, "table": 4, "auth": 41, "jwks": 1, "unknown": 0 },
  "db": 7, "auth": 41, "total": 49, "byStatus": { "200": 49 }, "p50LatencyAdded": 0, "injection": { … } }
```

`db` is PostgREST work (rpc + table); `auth` is `GET /auth/v1/user` — Supabase Auth, which is itself one service
in front of the same database, so the model counts it too (switchable). `jwks` is reported but not database work.

## 2. Start the Worker against the fake

Secrets: copy `.dev.vars.example` to `.dev.vars` and set

```ini
SUPABASE_ANON_KEY=local-anon-key               # any string: the fake does not check the apikey header
SIGNING_SECRET=local-signing-secret            # playback tokens are HMACs of this
SUPABASE_SERVICE_ROLE_KEY=local-service-role   # the queue consumer and the counter fold call the fake with it
# GEMINI_API_KEY / CLOUDFLARE_API_TOKEN / CF_AI_GATEWAY_TOKEN: leave empty — no load scenario reaches the AI routes
```

(or pass each as `--var NAME:value`, which is what the examples below do). `wrangler.worker.jsonc` serves assets
from `./dist`, which must exist: `mkdir dist` is enough, or build with `npm run build:web`, or pass
`--assets <any empty directory>`.

```sh
npx wrangler dev --config wrangler.worker.jsonc --port 8787 \
  --var SUPABASE_URL:http://127.0.0.1:54321 \
  --var ENGAGEMENT_PIPELINE:on --var ENGAGEMENT_PIPELINE_PERCENT:100
```

Four gotchas met on Windows — 0 to 2 on 2026-10-07, 3 on 2026-10-08:

0. **Secrets.** With `--var` flags on the command line, the secrets in `.dev.vars` did NOT reach the
   Worker (wrangler printed "Using secrets defined in .dev.vars", yet `/api/events/shorts` answered
   `PIPELINE_OFF` and `/api/internal/db-event` 404 — both gate on a secret). Pass the throwaway
   secrets as `--var` too: `--var SUPABASE_SERVICE_ROLE_KEY:local-service-role-key
   --var DB_EVENT_SECRET:load-test-db-event-secret-0123456789abcdef --var SUPABASE_ANON_KEY:local-anon-key
   --var SIGNING_SECRET:<32+ chars>`. Probe before a sweep: a 202 from the engagement route and a
   200 from a signed db-event (scripts/load/scenarios/db-event.mjs exports `signEvent`).

1. **Compatibility date.** If workerd says *"This Worker requires compatibility date 2026-08-31, but the newest
   date supported by this server binary is 2026-08-27"*, the installed wrangler's workerd is older than the
   config. Add `--compatibility-date 2026-08-27` (the date it names) for the local run only. The override
   applies to the PRIMARY config only: `-c wrangler.realtime.jsonc` as a second config fails on the same
   error, so run the main Worker alone (the chat hub's objects show as `[not connected]`; no load scenario
   reaches them).
2. **Durable Object state path.** If **every** DO-backed route fails — `/api/feed/page` and `/api/profile/view`
   500 with *"internal error; reference = …"*, `/api/shorts/playback-token` 429 ("Rate limiter unavailable") —
   while `/api/home/sidebar` works, the DO SQLite storage could not be opened. Seen with `--persist-to` under a
   path containing an 8.3 short name (`…\DAVHUS~1\…`). Persist to a plain path (`--persist-to C:\tmp\immi-load-state`
   or the default `.wrangler/state`).
3. **The Hyperdrive binding refuses to start locally.** Since the private-path work added the `HYPERDRIVE`
   binding to `wrangler.worker.jsonc`, `wrangler dev` exits before listening with *"When developing locally,
   you should use a local Postgres connection string to emulate Hyperdrive functionality… set the value of
   the `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` variable"*. There is no local Postgres on
   this machine, and the load scenarios never query Hyperdrive (they exercise the read paths; `EDGE_DB`
   covers background jobs only). Export a **dummy** string for the local run and keep `--var EDGE_DB:off`,
   so nothing ever dials it:

   ```powershell
   $env:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE='postgresql://loadtest:loadtest@127.0.0.1:5432/postgres'
   ```

   The binding is only read when a query runs, so the string is never connected to. Alternatively give the
   binding a `localConnectionString` in the config, which fixes it for every local run.

The AI Search binding prints a warning that it "always accesses remote resources": no load scenario touches
search, so nothing remote is called.

**Probing on Windows PowerShell 5.1:** `Invoke-WebRequest -SkipHttpErrorCheck` does not exist before
PowerShell 7, so a 401 raises an exception and a readiness loop reports "NOT READY" for a Worker that is
already serving. Wait for `Ready on http://127.0.0.1:8787` in wrangler's stdout, and probe with `node`
(`fetch` returns 401 as a value) rather than `Invoke-WebRequest`.

Knobs worth comparing between runs (the Worker reads them per request, so just restart `wrangler dev`):

| `--var` | Effect on the measurement |
| --- | --- |
| `KV_CACHE_ENABLED:false` | No shared cache: every feed page / sidebar / profile / playback mint costs the database its full load (what a cold colo pays). |
| `AUTH_REMOTE_CHECK:always` / `shared` / `local` | How a token is confirmed (`worker/index.ts`, this branch): per isolate per minute, once per token per minute platform-wide (KV), or by signature alone. The `Auth/<unit>` column is the whole point of the comparison. |
| `ENGAGEMENT_PIPELINE:off` | `shorts-engagement` reports the `pipeline_off` outcome (404) — not an error — and the database sees nothing. |
| `HOME_AGGREGATOR:on` + `HOME_AGGREGATOR_PERCENT:100` | `home-page` is served: on a warm cache ≈ 1 PostgREST call per Home page (`feed_page_overlay`) and **zero** `feed_pool_*` / `feed_viewer_vector` calls — compare with `feed-browse`. |
| `DB_EVENT_SECRET:load-test-db-event-secret-0123456789abcdef` | `db-event` is accepted (200): one `feed_pool_posts` refresh per 5 s of events (the Durable Object coalesces), one `feed_viewer_*`-free path; the fan-out consumer logs `skipped` without Redis. |
| `FEED_FOLLOWING_LIST:on` | the aggregator consults the viewer's Redis structures on a new session; without `UPSTASH_*` it fails open and the page is identical. |

Workers KV, Durable Objects and the queue are simulated locally by wrangler; state persists under
`.wrangler/state` (or `--persist-to`). Delete it to start every cache cold.

## 3. Run a scenario

```sh
node scripts/load/gen.mjs --scenario feed-browse \
  --base http://127.0.0.1:8787 --fake http://127.0.0.1:54321 \
  --users 5000000 --concurrency 1,2,4,8,16,32,64 --step-seconds 15 \
  --out scripts/load/out/feed-browse-$(date +%s).json
```

`--scenario anything-else` prints the list. `--help` prints every flag; the defaults are the values above plus
`--max-error-rate 0.02`, `--max-p95-ms 3000` (the SLO abort rules), `--threads` = CPUs − 1, `--lru 50000`
tokens per thread, `--seed 1`.

How it drives load: one worker thread per CPU minus one; each runs its share of the concurrency as independent
loops. A loop draws a user id uniformly from `[0, users)`, mints that user's token (ES256, `sub` derived from
`sha256('himmih-load:' + N)`, cached in a per-thread LRU) and performs the action. With five million users the
LRU barely helps — which is the point: the Worker sees a never-ending stream of distinct, valid tokens, the
worst case for its 60-second per-token auth cache.

Before the ramp, a preflight fails fast with the fix spelled out: fake unreachable, key file stale versus the
JWKS being served, Worker unreachable, or the Worker rejecting a locally signed token (`SUPABASE_URL` not
pointing at the fake, or wrangler started before the fake).

| Scenario | One action is… | Unit reported |
| --- | --- | --- |
| `feed-browse` | `GET /api/feed/page?page=0` then `?page=1`, same bearer | 2 × feed page |
| `home-sidebar` | `GET /api/home/sidebar` | sidebar open |
| `profile-view` | `GET /api/profile/view?id=<fixture profile>` | profile view |
| `shorts-engagement` | `POST /api/events/shorts`, a realistic 1-Short batch; 404 `PIPELINE_OFF` is its own outcome | Short watched (settles 6.5 s per step so the queue flushes) |
| `shorts-token` | `POST /api/shorts/playback-token` with the 12 fixture ids | token mint (12 Shorts) |
| `login-storm` | a never-seen token on every request → forces `GET /auth/v1/user` each time | login |
| `reconnect-storm` | **burst**: c users armed on a shared barrier, each opens Home once, simultaneously | 2 × feed page |
| `mixed` | 50 % feed, 20 % shorts-token, 15 % engagement, 10 % sidebar, 5 % profile | mixed action |
| `home-page` | `GET /api/home/page` then the cursor it returned — the Home **aggregator** (`worker/feed/`); 404 `AGGREGATOR_OFF` is its own outcome (start wrangler with `--var HOME_AGGREGATOR:on --var HOME_AGGREGATOR_PERCENT:100`) | 2 × Home page |
| `db-event` | a signed `POST /api/internal/db-event` exactly as the pg_net trigger sends it (no session; HMAC = caller); 404 means no `DB_EVENT_SECRET` (start wrangler with `--var DB_EVENT_SECRET:load-test-db-event-secret-0123456789abcdef`); settles 6 s so the refresher's alarm fires | db event |
| `mixed-aggregator` | the `mixed` minute with `home-page` in place of `feed-browse` — the before/after pair for the model | mixed action |

Per step the report has: req/s, actions/s, p50/p95/p99 (request level) and action-level latency, error rate,
status and outcome counts, distinct users touched, tokens minted, and from the fake's counter diff: PostgREST
calls, Auth confirmations, both **per action and per unit**, and the breakdown by function/table. The Markdown
table printed at the end is the same data; the JSON goes to `--out` (default `scripts/load/out/<scenario>-<ts>.json`,
gitignored).

SLO abort: a step whose error rate or p95 breaks the thresholds ends the ramp; the report is still written and the
exit code is 3. Errors are 5xx, 429, 401/403, network failures and timeouts; a scenario can reclassify (the
engagement scenario does for `PIPELINE_OFF`).

### Reading the key column

`DB/<unit>` is what one user action costs Postgres through PostgREST; `Auth/<unit>` is how many
`GET /auth/v1/user` it caused. Expected on a warm cache, from reading the Worker:

| Action | PostgREST per unit | Why |
| --- | --- | --- |
| feed page | 1 (+ 1 per 90 s shared) | `rec_blocked_among` runs on **every** request, cache hit or not (`stripBlockedFromFeedPage`); the page itself is one `get_cached_feed_page` per 90 s for everyone |
| sidebar open | 0 (+ 5 per 120 s shared) | one global entry: talent RPC + 4 table reads on a miss |
| profile view | 1 (+ 1 per 5 min per profile) | `users_are_blocked` per request; `get_cached_profile_view` on a miss |
| token mint | 1 (+ 1 per 60 s per batch) | `rec_blocked_among` per mint; `shorts_playback_facts` for ids the KV cache lacks; a `shorts_get_one` in the counters means an id the fast path could not decide |
| Short watched | ≈ 0.04–0.2 | one `shorts_ingest_engagement_batch` per chunk of ≤ 25 messages per queue delivery (≤ 25 messages or 5 s) |
| Home page (aggregator) | 1 (+ 4 shared per 10 min, + 1 per viewer per 10 min) | `feed_page_overlay` per page; the pools and ranker settings are shared and refreshed by the cron; the viewer's vector is cached 10 min; cards hydrate once per 2 h |
| db event | ≈ 0.0–0.2 | the refresher folds every event inside 5 s into one `feed_pool_posts` read; the card invalidation is a KV delete, not a database call |

and **1 Auth confirmation per token per 60 s per isolate** on every authenticated route. With distinct users,
that is ≈ 1 per action for single-request actions and ≈ 0.5 per feed page for `feed-browse`. That is the number
`AUTH_REMOTE_CHECK=shared|local` exists to change.

## 4. Inject failures

```sh
curl -X POST http://127.0.0.1:54321/__inject -H 'content-type: application/json' \
  -d '{"latencyMs":200,"jitterMs":100,"errorRate":0.05,"errorStatus":503,"timeoutRate":0.01,"timeoutHoldMs":12000}'
curl -X POST http://127.0.0.1:54321/__reset       # clears counters AND injection
curl -X POST http://127.0.0.1:54321/__reset -H 'content-type: application/json' -d '{"counters":false}'   # injection only
```

PowerShell: `Invoke-RestMethod -Method Post -ContentType application/json -Body '{"latencyMs":200}' http://127.0.0.1:54321/__inject`.

Or for one run: `gen.mjs --inject '{"latencyMs":200}'` applies it before the ramp and clears it afterwards
(PowerShell 5.1 needs the inner quotes escaped: `--inject '{\"latencyMs\":200}'`).

`timeoutRate` calls never answer; the socket is destroyed after `timeoutHoldMs` (12 s by default, past the
Worker's 10 s RPC/auth timeouts) so the Worker's own timeout path is what you measure. Injection applies to every
`/rest` and `/auth` call, including the JWKS fetch — which is realistic: Auth being down takes the key set with it.

## 5. The capacity model

```sh
node scripts/load/model.mjs \
  --results scripts/load/out/feed-browse-….json --results scripts/load/out/home-sidebar-….json \
  --results scripts/load/out/profile-view-….json --results scripts/load/out/shorts-token-….json \
  --results scripts/load/out/shorts-engagement-….json --results scripts/load/out/home-page-….json \
  [--aggregator]
```

Inputs: one report per action you measured (missing ones fall back to **assumed** costs documented in
`ASSUMED_AFTER`, and the table says so in its Source column) plus assumptions, each a flag with a documented
default: `--active-users 5000000 --sessions-per-user 4 --feed-pages 3 --shorts 12 --profiles 1 --inbox 1
--sidebar-opens 1 --peak-share 0.15 --pg-ceiling 250 --shorts-per-mint 12 --include-auth` (and `--before
before.json` to override today's direct-read counts: Home open 7, each further feed page 5, a Short watched 1
RPC, a token mint 1 RPC per 12 Shorts, a profile 6 reads, the inbox 4 reads).

`--aggregator` models Home served by the aggregator (`/api/home/page`, `worker/feed/`) instead of
`/api/feed/page`: the three feed pages of a session then cost what the `home-page` report measured —
`feed_page_overlay` once per page plus `feed_viewer_vector` once per viewer per 10 minutes, while the pools,
the ranker settings and the cards are shared by everyone and refreshed in the background. Without a `home-page`
report the flag uses the assumed 1.5 PostgREST + 0.5 Auth per page, and the table says so.

Output: edge requests/s and Postgres requests/s at the peak hour, BEFORE (direct reads) and AFTER (measured),
the share of Worker requests answered without PostgREST, the edge : Postgres ratio, and the **headroom
multiple** — how many times the 250 req/s Micro knee the database tier would have to sustain. Read it as a
planning model: it is only as good as the per-action costs (measured locally) and the behaviour assumptions
(yours).

With no measurements at all (`node scripts/load/model.mjs`) the defaults say: 833 sessions/s at peak, ~33 300
Postgres req/s before versus ~5 100 PostgREST + ~13 750 Auth confirmations after — i.e. the Worker removes
most of the PostgREST load and **the auth confirmation becomes the dominant database cost**, 75 × the Micro knee
on its own. That is the argument for `AUTH_REMOTE_CHECK=shared` (one confirmation per token per minute
platform-wide) or `local`, and the generator is how you measure the difference before changing production.

## Sample run — 2026-10-07, 4-core laptop, heavily contended

Short ramps (`--step-seconds 5–6`, c = 1 → 32) against `wrangler dev` + the fake, on a machine that was
simultaneously running `tsc --noEmit`, `vite build`, a dev server and several MCP servers (70 % CPU before the
generator started). The **latency columns are therefore meaningless** — p50s of seconds for a Worker whose own
upstream calls took 8–675 ms, and `wrangler dev` itself crashed with an empty error during the c = 32 mixed
step — and the SLO abort fired on p95 in every ramp, exactly as designed. The **count columns are exact** and
match the Worker's code line for line:

| Scenario | PostgREST per unit | Auth per unit | What the counters showed |
| --- | --- | --- | --- |
| `feed-browse` (cold KV) | 2.00 / feed page | 0.50 | `rec_blocked_among` 1.00/page on every request + `get_cached_feed_page` 1.00/page on the cold first step (0.19/page in the warm burst) |
| `home-sidebar` | 0 / open | 1.00 | nothing but the auth confirmation once the single global entry was warm |
| `profile-view` | 1.50 / view | 1.00 | `users_are_blocked` 1.00/view + one `get_cached_profile_view` miss over two views |
| `shorts-token` | 1.17 / mint (1.00 warm) | 1.00 | `rec_blocked_among` 1.00/mint; `shorts_playback_facts` only on the cold step; no `shorts_get_one` fallbacks |
| `shorts-engagement` | 0.063 / Short | 1.00 | 16 Shorts → **one** `shorts_ingest_engagement_batch`: the queue batching, visible |
| `login-storm` | 0 / login | 1.00 | one `GET /auth/v1/user` per never-seen token, as intended |
| `reconnect-storm` (burst of 8) | 1.19 / feed page | 0.50 | 16 block checks + 3 cache misses from 8 users arriving together |
| `mixed` | 1.09 / action | 1.00 | the weighted blend; one 500 was miniflare's proxy ("Network connection lost") under load |

Fed to `model.mjs`, those costs give for five million users at the peak hour: 15 000 edge req/s, ~8 700
PostgREST req/s plus ~13 750 Auth confirmations/s — against ~33 300 direct reads/s before — i.e. the
`AUTH_REMOTE_CHECK` decision is worth more than every cache put together, and the per-request
`rec_blocked_among` is the next PostgREST cost to look at. Those are planning numbers from a contended laptop,
not production facts; repeat the ramps on a quiet machine before quoting latency.

## Sample run — 2026-10-08, same laptop, pipelines on

Ramps c = 1 → 8 × 6 s (`home-page` and `mixed-aggregator`: 1 → 4 × 10 s), with `ENGAGEMENT_PIPELINE` and
`HOME_AGGREGATOR` on at 100 % and the throwaway secrets passed as `--var` (gotcha 0). Another session's build froze
the machine for ~650 s during the `mixed` c = 8 step and `wrangler dev` died with "The operation was aborted due to
timeout" — so again: **counts exact, latency meaningless**.

| Scenario | PostgREST per unit | Auth per unit | What the counters showed |
| --- | --- | --- | --- |
| `shorts-engagement` | 0.053 / Short | 1.00 | 190 Shorts → 4 `shorts_ingest_engagement_batch` in the 81-Short last step: one RPC per queue batch of ≤ 25 messages |
| `db-event` | 0.083 / event | 0 | 72 signed webhooks, 0 errors; the only database calls were `feed_pool_posts` refreshes coalesced by the DO alarm (2 in a 6 s step) |
| `home-page` | 1.48 / Home page | 0.50 | `feed_page_overlay` 1.00/page, `feed_viewer_vector` 0.42/page (once per viewer, 10 min TTL), `get_cached_feed_page` 0.06 (the shared sections entry the aggregator reuses, viewer-independent); zero `feed_pool_*` per viewer |
| `mixed` | 1.42 / action | 1.00 | c = 1, 2, 4 inside the SLO; c = 8 lost to the frozen machine (80 % network errors) |
| `mixed-aggregator` | 2.17 / action | 1.00 | overlay 1.03 + viewer vector 0.52 + `rec_blocked_among` 0.14 (token mint) + `users_are_blocked` 0.10 (profile) + hydrate / playback facts / ingest 0.03 each |

Fed to `model.mjs` together with the 2026-10-07 `feed-browse`, `home-sidebar`, `shorts-token` and `profile-view`
reports: 15 000 edge req/s at the peak hour, 5 966 PostgREST + 13 750 Auth = 19 716 Postgres req/s (1.7× below
today's 33 333; 78.9× the Micro knee); with `--aggregator`, 7 156 PostgREST + 13 750 Auth = 20 906 (83.6×), and
PostgREST alone 28.6×. The aggregator costs about half a PostgREST call more per page than today's cached feed page
— it buys ranking, the viewer's own lists and live counters in one call instead of a stale global page — and the
auth confirmation stays the largest remaining cost.

## Sample run — 2026-10-08, `AUTH_REMOTE_CHECK=shared` measured for the first time

Every model before this one carried the auth confirmation as the dominant Postgres cost and called
`AUTH_REMOTE_CHECK=shared` the fix *without measuring it*. The switch is on in production (commit 8fbd4ee).
This run measures it, with `HOME_AGGREGATOR` and `ENGAGEMENT_PIPELINE` on at 100 % and `EDGE_DB:off`.

**The identity space decides the answer, and it is easy to fool yourself.** `--users` is the size of the
identity space and ids are drawn uniformly from it, so it sets how often a token repeats — and a per-token
cache can only help a token it has already seen:

| `--users` | actions in last step | Auth / action | What it means |
| --- | --- | --- | --- |
| 200 000 | 25 | **1.00** | every action drew a never-seen token; one `GET /auth/v1/user` each. The cache cannot help and is not broken. |
| 50 | 45 | **0.489** | ~2 uses per token: the first pays, the second is free. |
| 5 | 89 | **0** | all five tokens already warm in KV — *zero* confirmations for 89 actions. |

So `shared` costs **one confirmation per token per TTL, then nothing**. A real session reuses one token
across its ~18 actions, so it pays ~1 confirmation per *session*, not per action — which is what the model's
shared-auth variant assumes, now measured rather than asserted.

**Do not read PostgREST counts off a small identity space.** At `--users 5` PostgREST fell to 0.449/action,
but only because viewer-specific work (`feed_page_overlay`, `feed_viewer_vector`) deduped across five
viewers. With real distinct viewers it does not. Take **PostgREST from a large identity space** (2.43/action
at `--users 200000`, c=1,2,4) and **auth from the reuse runs**. Mixing them understates both.

Latency is again meaningless: 658–1 300 MB free on an 8 GB laptop shared with other sessions, and the p95
SLO aborted at c=8 (3 605 ms). Zero errors at every step in every run.

### 200 000 simultaneously-active users, from these costs

200 000 *simultaneous* users is not the model's input, so the bridge is `concurrent = sessions/s ×
session length`: 4 000 000 daily actives × 4 sessions × a 15 % peak hour = 666.7 sessions/s, which at a
300 s session is 200 000 people in-session at once. Cross-check: 200 000 × 18 actions ÷ 300 s = 12 000
actions/s, exactly the edge figure.

| Peak hour | BEFORE (direct reads) | auth per action | auth shared (measured) |
| --- | --- | --- | --- |
| Edge (Worker) req/s | 667 | 12 000 | 12 000 |
| PostgREST req/s | 26 667 | 5 831 | 5 831 |
| Auth confirmations/s | — | 11 000 | **667** |
| **Total Postgres req/s** | 26 667 | 16 831 | **6 497** |
| × the 250 req/s Micro knee | 106.7× | 67.3× | **26.0×** |

Shared auth is worth **10 333 Postgres req/s** at this scale — 41× the Micro knee on its own, 61 % of the
whole AFTER load. It is the single largest win in the architecture and it is real.

It is still not enough for the 90 % rule: 12 000 edge req/s allows 1 200 to reach Postgres, and 6 497 do —
5.4× the budget. The remaining load is no longer auth but the **feed page at 3 627 req/s** (3 pages/session ×
1.48 PostgREST), then profile view (1 000), token mint (780) and the inbox (667). Those four are where the
next reduction has to come from; a Micro instance is 26× short regardless.

## 6. Tests

`npx vitest run scripts/load/load.test.mjs` — 35 tests: token signatures verify with `node:crypto` against the
public JWK (raw 64-byte signature), fixtures pass `isFeedPagePayload` / `isHomeSidebarData` /
`isProfileViewPayload` / `isPlaybackFact` imported from the Worker, the fake counts, verifies, injects and
answers 404 `PGRST202`/`PGRST205`, the scenarios send what the Worker's parsers accept, the aggregation and the
model compute known numbers. The repo's vitest `include` already covers `scripts/**/*.test.mjs`.

## 7. Files

```
scripts/load/
  fake-supabase.mjs   the fake (HTTP server, counters, chaos, key file)
  fixtures.mjs        what every RPC/table answers; applyPostgrestQuery; homeSidebarPayload
  jwt.mjs             generateEs256KeyPair, mintToken, verifyToken, userSub
  gen.mjs             the generator (main thread = ramp, worker threads = virtual users)
  scenarios/          index.mjs registry + one module per scenario
  model.mjs           computeModel, renderModel, DEFAULT_ASSUMPTIONS, DEFAULT_BEFORE, ASSUMED_AFTER
  stats.mjs           percentiles, counter diffs, SLO, report tables, splitEvenly
  cli.mjs, lru.mjs, ids.mjs
  load.test.mjs
  .gitignore          .fake-supabase-key.json, out/
  out/                reports (gitignored)
```
