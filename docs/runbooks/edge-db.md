# Runbook — the edge database transport (Hyperdrive → Tunnel → Postgres)

What it is: the Worker's service-role batch work — the engagement consumer
(`shorts_ingest_engagement_batch`), the fold/rescore/prune tick, the follower fan-out and the
feed-pool refresh — can reach Postgres over a pooled connection (Cloudflare Hyperdrive) instead of
PostgREST, as a dedicated role `himmih_edge` that may execute exactly ten functions and read no
table: strictly less than `service_role`, with its own 30 s statement budget instead of
`authenticator`'s 8 s. Every per-viewer call (anything that runs as the caller, with RLS and
`auth.uid()` as the authorization) stays on PostgREST, untouched. Both transports run the same SQL
functions; a switch picks one per path, the measurement decides, and the losing transport is
removed in the following release.

Code: `worker/db/hyperdrive.ts` (the one driver module), `worker/db/transport.ts` (the switch and the
circuit), `worker/platform/dbMetrics.ts` (`himmih_db`), the four call sites `worker/events/consumer.ts`,
`worker/events/fold.ts`, `worker/events/fanout.ts`, `worker/feed/leaves.ts`.
Migration: `20261008160000_edge_db_role.sql` (the role, two follower RPCs, the PUBLIC-EXECUTE sweep, a
fail-closed audit). Infrastructure: `scripts/edge-db-setup.mjs`, `infra/edge-db/` (cloud-init, probe),
`scripts/supabase-network-restrictions.mjs`, `scripts/scram-verifier.mjs`.
Tests: `worker/db/*.test.ts`, `scripts/edge-db-setup.test.mjs`, `scripts/security-gate-edge-db.test.mjs`,
`supabase/tests/edge_db_role.sql` (disposable DB, run by `supabase/tests/run_engagement_db_tests.sh`).

## Topology

```
Worker (queue consumer · cron tick · fan-out consumer · FeedPoolRefresher)
 └─ env.HYPERDRIVE  — worker/db/hyperdrive.ts, Postgres.js, one client per call, max 1
     └─ Hyperdrive config `himmih-edge-db`  — the pool, kept near eu-west-1; --caching-disabled; origin limit 8
         └─ https://db-edge.immitrip.com  + CF-Access-Client-Id / CF-Access-Client-Secret  (no port: Hyperdrive over Access)
             ├─ DNS: db-edge CNAME <tunnel id>.cfargotunnel.com, PROXIED (the WAF skip rule [immi-pro] 1c lets the machine through)
             ├─ Cloudflare Access: application `himmih-edge-db` on that hostname, ONE policy — Service Auth, ONE service token
             └─ Cloudflare Tunnel `himmih-edge-db` (remotely managed: its ingress lives on Cloudflare, not on the host)
                 └─ cloudflared on the tunnel host — AWS Lightsail, Ireland, Ubuntu 24.04, static IPv4 + IPv6, nothing inbound
                     └─ tcp://db.aqntoiismiwfjnknjhyk.supabase.co:5432   (Supabase's DIRECT endpoint — IPv6-only; the host is dual-stack)
                        fallback: tcp://aws-1-eu-west-1.pooler.supabase.com:5432  (Supavisor SESSION mode, IPv4, user himmih_edge.aqntoiismiwfjnknjhyk)
                         └─ Postgres, role himmih_edge: EXECUTE on ten functions, no table, NOBYPASSRLS, connection limit 12,
                            statement_timeout 30s · lock_timeout 5s · idle_in_transaction_session_timeout 10s · search_path pg_catalog
```

- **TLS is end to end.** The tunnel carries a raw TCP stream; the Postgres STARTTLS handshake happens
  between Hyperdrive and Postgres itself. Hyperdrive verifies the server certificate against
  Supabase's root CA (`prod-ca-2021.crt`, uploaded to Cloudflare) with `--sslmode verify-ca`, which
  per the Hyperdrive docs checks that the server's certificates "have been signed by the expected
  root certificate authority". `verify-full` is impossible: it additionally "requires the database
  hostname to match a Subject Alternative Name (SAN) or Common Name (CN) on the certificate", and
  the certificate names Supabase's hostname while the connection names the tunnel's. The Supavisor
  fallback is `verify-ca` as well, against whichever root signs the pooler's chain — read it first
  with `openssl s_client -starttls postgres -connect aws-1-eu-west-1.pooler.supabase.com:5432 -showcerts </dev/null`;
  if it is prod-ca-2021 the same `<CA_CERT_ID>` serves, if a public root that one certificate is
  uploaded with `wrangler cert upload certificate-authority` and its id used
  (`hyperdrive-command --origin pooler` prints that variant). `--sslmode require` is never used: it
  encrypts but authenticates nobody, and on the host → database leg an on-path party could then
  terminate TLS and relay the SCRAM exchange, reading and altering every batch.
- **Default privileges, and what the owner is acknowledging.** The migration adds a GLOBAL default
  ACL for `postgres` (new functions no longer carry EXECUTE for PUBLIC — the only form that works;
  a per-schema revoke removes nothing) and PAIRS it with a per-schema row for `extensions` that
  grants `anon, authenticated, service_role, dashboard_user` EXECUTE on what `postgres` creates
  there. Why the pair: read live on 2026-10-08, `postgres` owns 49 functions in `extensions`
  (pgcrypto, uuid-ossp, pg_stat_statements — 139 column defaults in `public` call them) that the
  app roles reach only through PUBLIC, and the dashboard's Enable-extension toggle and SQL editor
  run `create extension …` / `alter extension … update` AS `postgres`. With the global row alone,
  the next extension enabled from the dashboard (or a version update of pgcrypto) would create
  functions executable by `postgres` only — 42501 for every app role, months later. Nothing that
  exists today changes; `himmih_edge` has no USAGE on `extensions`. The migration's audit creates a
  probe function in both schemas and refuses to complete if either promise fails.
- **Threat model residual: pg_net.** Schema `net` grants USAGE to PUBLIC and its 12 functions
  (`net.http_get`/`http_post`/`http_delete`, …) and 3 queue relations grant to PUBLIC too, all
  `supabase_admin`-owned, so `postgres` cannot revoke them — every role in the database can reach
  them, `himmih_edge` included. A holder of the Hyperdrive credential (Cloudflare account or API
  token compromise, or Access token + password) could therefore make the database VM issue outbound
  HTTP requests, or delete rows from the request queue that carries our own DB webhooks. The
  Worker's SQL is built from the fixed EDGE_FUNCTIONS map (gate-enforced), so no caller-controlled
  text ever reaches that connection; the migration's audit names the tolerated extensions
  (`pg_trgm`, `pg_net`) and refuses any other reachable one (a future `http` or `dblink`). Ask
  Supabase support to drop PUBLIC from schema `net` — the webhooks run as
  `supabase_functions_admin`/`postgres`, which keep explicit grants.
- **Why a tunnel host and not the alternatives.** The direct endpoint with Cloudflare's shared egress
  ranges would open port 5432 to every Cloudflare customer's Workers (network restrictions have been
  deny-all since 2026-09-02 and stay that way). The IPv4 add-on would swap the direct endpoint's DNS
  and still need those ranges. Workers VPC cannot verify Supabase's private CA ("Supabase Root 2021
  CA") and is beta. A tunnel host has ONE static address, which is the only thing the allowlist ever
  holds, and Access in front of the hostname means nothing reaches the tunnel without the service
  token — before any Postgres password is tried.
- **Supabase network restrictions** stay DENY-ALL plus the tunnel host's static IPv4 `/32` (and its IPv6
  `/128` while the direct endpoint is used). Never Cloudflare's ranges. SSL enforcement is already on.
  Rotating the `postgres` role's password to a long random one stays recommended (defence in depth),
  not required by this path.

## `--caching-disabled`, and why

The Hyperdrive config is created with `--caching-disabled` and must stay that way. Every call the
Worker makes is `select public.fn(…)` on a VOLATILE plpgsql function; Hyperdrive's cache classifies
statements by their text and cannot know that `shorts_fold_counter_deltas` writes — a cached fold
would answer the previous result and silently stop folding. The platform already has the one cache
tier it can invalidate (KV + colo, refreshed by `FeedPoolRefresher`); under the owner's "two
mechanisms, keep the better one" rule the Hyperdrive cache never starts. The security gate requires
the text in this runbook and in the header of `worker/db/hyperdrive.ts`; `hyperdrive-command` prints it.

## The switches

`wrangler.worker.jsonc` vars (one step per deploy):

| Var | Values | Meaning |
| --- | --- | --- |
| `EDGE_DB` | `off` (default) · `shadow` · `on` | `off`: every service-role call goes to PostgREST as today. `shadow`: only the `pools` refresh runs BOTH transports and compares (PostgREST's value is what gets cached); writes are never shadowed. `on`: the paths in `EDGE_DB_PATHS` use the edge. Exact lowercase; `ON `, `yes` or a typo read as `off`. |
| `EDGE_DB_PATHS` | comma list of `pools`, `maintenance`, `fanout`, `engagement` | `pools` = `refreshFeedPools` (cron + refresher); `maintenance` = fold/rescore/prune; `fanout` = `feed_follower_count` / `feed_follower_page`; `engagement` = the queue consumer. Unknown names are ignored. |
| `EDGE_DB_PERCENT` | `0`–`100` | Share of ENGAGEMENT chunks on the edge, by the chunk's first message id (deterministic, monotone, never an account id). Blank or mistyped = `0`, never everyone. |

A path answers `edge` only when ALL hold: `EDGE_DB === 'on'`, the path is listed, the engagement share
includes the chunk, `env.HYPERDRIVE` is bound, and the circuit is closed (`worker/db/transport.ts`,
`edgeTransportFor`). Otherwise `postgrest` — the same SQL functions, still granted to `service_role`.

**The kill flag (rollback without a deploy).** Every isolate re-reads two KV keys at most once a
minute (`HEALTH_RECHECK_MS` 60 s). The operator's one is `himmi:v2:edge-db:kill` (`cacheKeys.edgeDbKill()`
= `himmi` + `v2` + `edge-db:kill`, `worker/cache/keys.ts`); any value but empty/`0`/`false`/`off` is a kill.
It covers the SHADOW reads of stage 1 exactly as every later stage (`edgeShadowFor` asks the same
circuit). Allow **2–3 minutes** from the `kv key put` to the last isolate following it — KV
propagates in ~60 s, the key is read with a 60 s edge cache, and the per-isolate memo re-reads
once a minute; the confirmation is an `edge_db_circuit` log line with `reason: "kill"` from each
isolate, not the absence of edge calls:

```sh
# `--remote` is REQUIRED: in wrangler 4 `kv key put` writes to the LOCAL dev store unless told otherwise
# (isLocal() defaults to true in the installed bundle) — without it production never sees the flag.
npx wrangler kv key put    --binding CACHE_KV --config wrangler.worker.jsonc --remote himmi:v2:edge-db:kill 1
npx wrangler kv key get    --binding CACHE_KV --config wrangler.worker.jsonc --remote himmi:v2:edge-db:kill
npx wrangler kv key delete --binding CACHE_KV --config wrangler.worker.jsonc --remote himmi:v2:edge-db:kill   # lift it
```

**The automatic circuit** is the other key, `himmi:v2:edge-db:health`, written by the Worker for 120 s
after a `config` answer (wrong password 28P01, missing grant 42501, missing function 42883, wrong
database 3D000 — opened at once) or three consecutive `transient` answers (connect timeout, pool
exhausted, Hyperdrive's 58000 "connection_refused", a dropped socket). While it is open every path
— the shadow reads included — uses PostgREST; it closes on its own. Every transition is one log
line, `edge_db_circuit` (`state` open/closed, `reason` kill/config/transient, `at`): the only way
to see that the third transient answer was the one that opened it, that another isolate opened it,
or that the kill flag was honoured.

## One-time setup, in order

0. **A Cloudflare API token for the setup script** (My Profile → API Tokens → Create Custom Token;
   give it an expiry and delete it afterwards). Account `17c5b1e08e1e88ce1d6490ab28ddc4a3`, zone
   `immitrip.com`:
   - Account → Cloudflare Tunnel → Edit
   - Account → Access: Apps and Policies → Edit
   - Account → Access: Service Tokens → Edit
   - Zone → DNS → Edit (immitrip.com only)

   Put it in `cloudflare-pro-setup/.env` as `CLOUDFLARE_EDGE_SETUP_TOKEN=…` (gitignored) or export it.
   It is only ever sent as an Authorization header; the script never prints it.
1. **Cloudflare resources.** `node scripts/edge-db-setup.mjs plan` shows the five creations (tunnel,
   configuration, DNS, service token, application + policy). Then, with a path OUTSIDE the
   repository (the scratchpad):
   ```sh
   node scripts/edge-db-setup.mjs apply --secrets-out "$TMP/edge-db-secrets.json"
   ```
   The file holds the Access `client_id` + `client_secret` (shown by Cloudflare exactly once). Keep it
   until step 8, then delete it. A second `apply` creates nothing. Confirm the WAF exemption for the
   hostname is still live: `cd cloudflare-pro-setup && npm run custom` must show rule 1c
   (`http.host eq "db-edge.immitrip.com"` skips SBFM, managed rules, rate limiting) unchanged — commit
   `06c55cf`, applied to the zone on 2026-10-08 (the apply left `cloudflare-pro-setup/backups/2026-10-08T13-07-…`);
   without it Super Bot Fight Mode challenges Hyperdrive (measured: `cf-mitigated: challenge`) and
   nothing connects.
2. **Render the host's cloud-init** (fetches the tunnel token; writes it into a COPY at `--out` only):
   ```sh
   node scripts/edge-db-setup.mjs render-cloud-init --out "$TMP/edge-db-cloud-init.yaml"
   #   add `--ssh-from <your ip>` ONLY if you want a shell on first boot (infra/edge-db/README.md)
   ```
3. **Create the host** (AWS Lightsail → Create instance): Region **Ireland (eu-west-1)**; Linux/Unix,
   OS only, **Ubuntu 24.04 LTS**; **Add launch script** → paste the rendered file; networking
   **dual-stack** (the direct endpoint is IPv6-only); the smallest plan. After creation: Networking →
   **attach a static IP**; firewall → **remove the HTTP rule**; keep SSH **restricted to your IP** or
   remove it (the host's own ufw denies everything inbound anyway); IPv6 firewall likewise. Delete the
   rendered file. Within a minute: `node scripts/edge-db-setup.mjs verify` must say the tunnel is
   **healthy**. Note the static IPv4 and the instance's public IPv6.

   **The FIRST host is created with `--ssh-from <your ip>`** (step 2) and checked from inside before
   it is sealed: `cloud-init status --long` must say `status: done` (not `error` — the apt source
   for cloudflared is written deferred, after the first `apt-get update`, exactly so that this
   holds; an `error` here on a sealed host is indistinguishable from a real failure),
   `systemctl is-active cloudflared` must print `active`, and `/var/log/cloud-init-output.log`
   shows the launch script was handed to cloud-init as `#cloud-config` (Lightsail's launch-script
   field is user-data; this settles it once). Then `sudo ufw delete allow proto tcp from <ip>/32 to
   any port 22`, close the provider rule, and every later host is created sealed from the same
   template.
4. **Supabase network restrictions** — only the host, as host routes (the script refuses anything wider):
   ```sh
   node scripts/supabase-network-restrictions.mjs plan  --allow <static ipv4>/32 --allow <ipv6>/128
   node scripts/supabase-network-restrictions.mjs apply --allow <static ipv4>/32 --allow <ipv6>/128
   ```
   (The `/128` only while the direct endpoint is the origin; the pooler fallback is IPv4.) The previous
   lists are recorded to a file in the OS temp directory; `rollback --state <file>` is deny-all again.
5. **Migration `20261008160000_edge_db_role.sql`** — rehearse on production inside `begin … rollback`
   (its section 7 audit raises if the role could execute or read anything outside the ten), run the
   disposable-DB suite (`supabase/tests/run_engagement_db_tests.sh` includes `edge_db_role.sql`), then
   apply with the owner's explicit go. The role is created WITHOUT a password: it cannot log in yet.
6. **The password, as a SCRAM verifier** (production logs DDL; a plaintext `alter role … password`
   would be written to the Postgres logs):
   ```sh
   node scripts/scram-verifier.mjs      # plaintext → stderr ONCE; the ALTER ROLE with the verifier → stdout
   ```
   Run the printed `alter role himmih_edge password 'SCRAM-SHA-256$…';` as postgres. Keep the plaintext
   in this shell only (`export HIMMIH_EDGE_PASSWORD=…`) for step 8.
7. **Supabase's root CA**: Dashboard → Project Settings → Database → SSL configuration → download
   certificate → `prod-ca-2021.crt`: ONE self-signed root certificate, in PEM. That is exactly what
   Hyperdrive takes — its docs: "You cannot use a CA certificate bundle that contains more than one
   CA certificate" (if the download is DER, `openssl x509 -inform der -in prod-ca-2021.crt -out prod-ca-2021.pem`).
8. **The Hyperdrive config** — `node scripts/edge-db-setup.mjs hyperdrive-command` prints exactly this
   (the pooler variant with `--origin pooler`):
   ```sh
   npx wrangler cert upload certificate-authority --ca-cert prod-ca-2021.crt --name supabase-prod-ca-2021 --config wrangler.worker.jsonc
   #   → ID: <CA_CERT_ID>
   export CF_ACCESS_CLIENT_ID=…  CF_ACCESS_CLIENT_SECRET=…     # from the --secrets-out file; this shell only
   npx wrangler hyperdrive create himmih-edge-db --config wrangler.worker.jsonc \
     --host db-edge.immitrip.com --database postgres --user himmih_edge --password "$HIMMIH_EDGE_PASSWORD" \
     --access-client-id "$CF_ACCESS_CLIENT_ID" --access-client-secret "$CF_ACCESS_CLIENT_SECRET" \
     --caching-disabled --origin-connection-limit 8 \
     --sslmode verify-ca --ca-certificate-id <CA_CERT_ID>
   unset HIMMIH_EDGE_PASSWORD CF_ACCESS_CLIENT_SECRET
   ```
   No `--port`: Hyperdrive over Access takes the hostname only — Cloudflare's instruction is to
   "omit the port", and wrangler 4.125 declares the port option as conflicting with
   `--access-client-id` / `--access-client-secret`. **`--config wrangler.worker.jsonc` on every
   wrangler command**: run from the repository root without it, wrangler resolves `wrangler.jsonc` —
   the Pages project — and after creating the config asks "Would you like Wrangler to add it on your
   behalf?" with Yes as the default; one Enter would write the binding into the Pages config and the
   next `pages:deploy` would hand the database credential to the Pages Functions. Answer **n** (or run
   with `CI=1`, whose default is no) and paste the printed id into the commented `hyperdrive` block of
   `wrangler.worker.jsonc` by hand, and into `infra/edge-db/probe/wrangler.probe.jsonc`; the security
   gate fails if `wrangler.jsonc`, `wrangler.chatbot.jsonc` or `wrangler.social.jsonc` ever gains a
   `hyperdrive` key. Delete the secrets file.
9. **The probe** (`infra/edge-db/probe/README.md`): deploy the throwaway Worker, call it with its
   `x-probe-key`, and require `current_user: himmih_edge`, `statement_timeout: 30s`,
   `search_path: pg_catalog`, `application_name: himmih-edge` and a non-empty `ranker_keys`. A `28P01`
   means the verifier and the password disagree
   (`HIMMIH_EDGE_PASSWORD=… node scripts/scram-verifier.mjs --check <verifier>` — the password is
   never a command-line argument); `42501` a missing grant; `58000` or a driver code the tunnel,
   Access or the allowlist. Then run the negatives the probe's README lists and write the codes
   actually observed into the Failure modes table below. Then delete the probe Worker.
10. **The Worker**, with the binding and `EDGE_DB: "off"`: `npm run cf:deploy`. The binding exists,
    every path still goes to PostgREST, the `himmih_db` dataset is written from the first call.
11. **The staged rollout** below.

## Rollout

Every stage is one var change + `npm run cf:deploy`; watch at least the stated time.

| Stage | `EDGE_DB` | `EDGE_DB_PATHS` | `EDGE_DB_PERCENT` | Watch | Must hold |
| --- | --- | --- | --- | --- | --- |
| 1 | `shadow` | `pools` | `0` | 1 day | `feed_pools_refresh.shadowMismatches` = 0 (a `feed_pools_shadow_mismatch` line names the spec and the reason: `persistent`, `invalid`, `reread_failed`); `shadowDrift` is EXPECTED on a live platform and is not a gate; `config` errors = 0 |
| 2 | `on` | `pools` | `0` | 1 day | idempotent reads; first real latency numbers; zero `edge_db_circuit` opens per day, or each one explained |
| 3 | `on` | `pools,maintenance` | `0` | 2 days | `engagement_maintenance.backlogRemaining` returns to 0 every tick; `himmih_edge` connections ≤ 12; circuit opens as in stage 2 |
| 4 | `on` | `pools,maintenance,fanout` | `0` | 1 day | `feed_event_batch.retried` unchanged; circuit opens as in stage 2 |
| 5 | `on` | `pools,maintenance,fanout,engagement` | `5` → `25` → `50` → `100` | 1 day each (50 % is the A/B window) | the decision rule; circuit opens as in stage 2 |
| 6 | — | — | — | after 100 % | one deploy raises the queue's `max_batch_size` to 100 and `max_concurrency` to 7 together with the edge chunk size |
| 7 | — | — | — | — | decision per path; the losing transport's branch is deleted in the next release |

**Decision rule, per path, after ≥ 3 full days at the comparison stage** (shadow for pools; 50 % by
chunk for engagement; a day on each transport for maintenance): the path moves to the edge
permanently if ALL hold — (1) p95 ms per unit on the edge ≤ 0.75 × PostgREST's; (2) non-config error
rate on the edge ≤ PostgREST's; (3) `config` errors = 0 and `edgeFallbacks` < 0.5 % of calls; (4)
database CPU in matched windows not higher by more than 5 points and `himmih_edge` never above 12
connections; (5) `himmih_api` p95 for `/api/home/page` and `/api/feed/page` unchanged within ± 10 %.
If only (1) fails, engagement still moves to the edge on structural grounds (4× fewer calls, no 8 s
cliff, a credential that can do ten things) and the parity is recorded. Otherwise the path stays on
PostgREST and its edge branch is deleted in the following release. Pools: any shadow MISMATCH is a
bug to understand before the switch, never a tie-breaker. A mismatch is what survives the stable
projection (counters and scores stripped — `*_count`, `*_score`, `recent_views` — because the two
transports read two snapshots tens of milliseconds apart on a live site) AND a second pair of reads;
a difference the second pair resolves is `shadowDrift`, the data moving, and is expected.

## Rollback, in minutes

- **No deploy**: the kill flag above. It covers shadow mode too. The last isolate follows within
  about 2–3 minutes (KV propagation + the key's 60 s edge cache + the 60 s per-isolate memo);
  the confirmation is an `edge_db_circuit` line with `reason: "kill"` from each isolate — do not
  escalate to a deploy before those appear. Lift it with `kv key delete`.
- **With a deploy**: `EDGE_DB: "off"` → `npm run cf:deploy` (~1 min).
- **Nothing accepted is lost**: a chunk that failed on the edge is retried on PostgREST in the same
  delivery; receipts make a chunk the edge actually committed answer `duplicate`; fold/rescore/prune
  are idempotent and advisory-locked; fan-out ZADD is idempotent; the pools refresh is a cache write.
- **Database side, if needed** (seconds): `alter role himmih_edge nologin;` then
  `select pg_terminate_backend(pid) from pg_stat_activity where usename = 'himmih_edge';`.
- **Network side**: `node scripts/supabase-network-restrictions.mjs rollback --state <recorded file>`
  (deny-all again); `npx wrangler hyperdrive delete <id>`.

## What to watch

Workers Logs (payload-free lines; the fields the design adds are named here so a missing one is
noticed):

- `engagement_batch` per delivery: `transport` (`postgrest` | `edge` | `mixed`), `edgeMs`,
  `edgeFallbacks` (edge → PostgREST retries of the same chunk), plus today's `acked`, `retried`,
  `unanswered`, `upstreamFailures`, `upstreamCode`, `sqlstates`. Compare `upstreamMs / acked` per
  transport — ms per applied message, the fair unit since chunk sizes differ (25 vs 100).
- `engagement_maintenance` per tick: `transport`, `edgeFallbacks`, and `folds`, `rows`, `rescored`,
  `backlogRemaining` (must return to 0 every tick), `elapsedMs`.
- `feed_pools_refresh` (cron, and `trigger: db_event` from the refresher): `refreshed`, `failed`,
  `transport`, and in shadow `shadowMismatches` (must be 0) and `shadowDrift` (expected);
  `feed_pools_shadow_mismatch` names the spec that differed and the `reason` (`persistent` — both
  pairs of reads disagreed; `invalid` — the edge payload failed the validator; `reread_failed` —
  the second pair could not be read, counted rather than hidden); `feed_pools_shadow_drift` names
  a spec whose second pair agreed.
- `edge_db_failure`, one line per failed edge call: `path` (`engagement` | `maintenance` | `fanout` |
  `pools`), `kind` (`config` | `transient` | `timeout` | `statement`) and `code` (the SQLSTATE or
  driver code, at most eight characters — never a message). The call site fell back to PostgREST in
  the same breath, whatever the kind.
- `edge_db_circuit`, one line per transition, in the isolate that made it: `state` (`open` |
  `closed`), `reason` (`kill` — the operator's flag honoured; `config` — opened at once; `transient`
  — the third consecutive transient answer) and `at`. A `kill` open from each isolate is the
  rollback's confirmation; any `config` or `transient` open at stage 2 or later is explained or the
  stage is repeated.
- `edge_db_notice`: a server NOTICE/WARNING reached the driver — `severity` and `code` only, the
  text stays on the server. None of the ten functions raises one today; a line here is a new
  `raise notice` in a function, to be looked at.

The `himmih_db` dataset (one point per service call, no ids — `worker/platform/dbMetrics.ts`):

```sql
SELECT blob1 AS fn, blob2 AS transport,
       quantileWeighted(0.5)(double1, double3) AS p50_ms, quantileWeighted(0.95)(double1, double3) AS p95_ms,
       sum(double3) AS calls, sumIf(double3, blob3 != 'ok') AS errors,
       sumIf(double3, blob3 = 'config') AS config_errors, sum(double2) AS units,
       sum(double1) / sum(double2) AS ms_per_unit
FROM himmih_db WHERE timestamp > NOW() - INTERVAL '1' DAY GROUP BY fn, transport
```

The regression guard for everything that shares the database (`himmih_api`): p95 of `/api/home/page`,
`/api/feed/page`, `/api/events/shorts` and the 5xx rate per route must not move between matched
windows (same hour, previous day) — the batch paths are background, so a change here is contention:

```sql
SELECT blob1 AS route, quantileWeighted(0.95)(double1, double3) AS p95_ms, sum(double3) AS requests,
       sumIf(double3, blob3 = '5xx') AS errors
FROM himmih_api WHERE timestamp > NOW() - INTERVAL '1' HOUR GROUP BY route
```

Database (read-only): the Supabase dashboard's CPU % and **Database Connections** report
(`himmih_edge` must stay ≤ 12; `authenticator` should drop by roughly the batch share), and:

```sql
select usename, application_name, state, count(*) from pg_stat_activity group by 1, 2, 3 order by 1, 3;
  -- himmih-edge: ≤ 12 rows, never "idle in transaction" (the role kills those at 10 s)
select calls, mean_exec_time, rows from pg_stat_statements where query like 'select public.shorts_fold_counter_deltas%';
  -- a transport change must NOT change mean_exec_time of the function body; a batch-size change does, so read per unit
select count(*) from public.short_counter_deltas;        -- backlog: must return to baseline every tick
select count(*) from public.shorts_rescore_pending;
select count(*) from public.engagement_ingest_receipts;
```

Queue depth: `npx wrangler queues info himmih-engagement`. Tunnel and Access: `node scripts/edge-db-setup.mjs verify`.

## Failure modes

How Hyperdrive reports its own failures (its troubleshooting page, read 2026-10-08): as Postgres
`ErrorResponse` messages under **SQLSTATE 58000** — "Hyperdrive errors that do not map 1:1 with an
error message code documented by PostgreSQL use the 58000 error code" — with the texts "Server
connection attempt failed: connection_refused" (it cannot open new connections to the origin),
"Failed to acquire a connection from the pool" and "Internal error". The Worker reads the whole 58
class, those texts, the driver's connection codes and a code-less socket error as `transient`
(`worker/db/hyperdrive.ts`, `classifyEdgeError`). The codes below are what the documentation
predicts; the probe's negatives (its README) are where they are confirmed before stage 2, and the
observed ones replace these.

| Symptom | What the Worker does | What to do |
| --- | --- | --- |
| Tunnel host down or rebooting (04:30), cloudflared disconnected, the Supabase allowlist wrong, the Access token revoked/disabled/rotated without updating Hyperdrive: `58000` "connection_refused" (an Access refusal never reaches Postgres, so it is never 28P01/42501), or `CONNECT_TIMEOUT` / `ECONNREFUSED` / a code-less socket error on the Worker ↔ Hyperdrive leg — all `transient` | the same chunk is retried on PostgREST at once (`edgeFallbacks`); three in a row open the circuit for 120 s platform-wide (`edge_db_circuit` open/transient) so the next two minutes do not each pay a connect timeout; the fold loop switches transport for the rest of its tick | `verify` (tunnel status, token enabled, policy intact), the Lightsail console; cloudflared restarts itself every 5 s; for a token, `rotate-token` + `wrangler hyperdrive update` (Rotation below); nothing to replay |
| Hyperdrive pool exhausted: `58000` "Failed to acquire a connection from the pool" | `transient`, as above | `origin-connection-limit` vs the role's 12 and the queue's `max_concurrency`; the Database Connections report |
| Wrong password / verifier (28P01), grant or function missing (42501 / 42883), wrong database (3D000). A wrong password at `wrangler hyperdrive create/update` time is refused by Hyperdrive's own test connection (its 2013) and never reaches the Worker; 28P01 at run time is a rotation window, or a verifier changed after the config | `config` → circuit at once (`edge_db_circuit` open/config), fallback in the same breath | `HIMMIH_EDGE_PASSWORD=… node scripts/scram-verifier.mjs --check <verifier>`; the migration's section 7 audit; the probe |
| An edge `statement` answer (a code outside the mapped classes, `NOROW`, `ARGS`) | fallback to PostgREST for the same chunk; the circuit is left alone (it says nothing about the transport) | if PostgREST applies it, the code is one to map (`classifyEdgeError`); if PostgREST refuses it too, today's retry/DLQ path and the function's own answer |
| Supabase Fail2ban after repeated wrong passwords: the host's address is banned and even a correct login fails | `transient` → fallback + circuit | list and lift the ban with the Management API (Beta endpoints `v1-list-all-network-bans` / `v1-delete-network-bans`; token from `.mcp.json`, never in git): `curl -s -X POST -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" https://api.supabase.com/v1/projects/aqntoiismiwfjnknjhyk/network-bans/retrieve` → `{"banned_ipv4_addresses":[…]}`; `curl -s -X DELETE -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" -d '{"ipv4_addresses":["<the host ip>"]}' https://api.supabase.com/v1/projects/aqntoiismiwfjnknjhyk/network-bans` |
| The host has no IPv6 route (direct endpoint unreachable, tunnel healthy, every call `transient`) | fallback + circuit | `node scripts/edge-db-setup.mjs apply --origin pooler` (the tunnel's configuration is remote: cloudflared picks it up without a shell), then `wrangler hyperdrive update <id> --origin-user himmih_edge.aqntoiismiwfjnknjhyk` and the TLS note under Topology |
| The database itself is down | both transports fail; today's semantics: the queue retries with jittered backoff to the DLQ, the cron tries next tick, the refresher keeps serving the cached pools, the ingest route answers `PIPELINE_OFF` via the existing health flag | nothing specific to the edge |
| Statement over 30 s (57014) | `timeout` — about one statement, the circuit stays as it is; the call site falls back for that chunk | batch size vs the function's own cap; `lock_timeout` 5 s keeps a slow batch from holding locks |

A Hyperdrive outage while PostgREST is healthy therefore costs at most one 10 s connect timeout per
isolate per two minutes, and no data.

## Rotation

- **Database password** (quarterly, or on suspicion): `node scripts/scram-verifier.mjs` → run the new
  `alter role himmih_edge password '…'` → within seconds `npx wrangler hyperdrive update <id>
  --config wrangler.worker.jsonc --origin-password "$HIMMIH_EDGE_PASSWORD"`. Between the two commands
  new logins fail with 28P01: the circuit opens for up to 120 s (shadow reads included) and every
  path runs on PostgREST — acceptable. For zero failed calls, Cloudflare's documented safer option:
  create a SECOND config with the new password, switch the id in `wrangler.worker.jsonc`, deploy,
  then delete the old config. An update does not tear down the existing pool (documented);
  connections die on their own `max_lifetime`.
- **Access service token**: `node scripts/edge-db-setup.mjs rotate-token --secrets-out "$TMP/rotated.json"`
  — the new secret goes to the file, the previous one keeps working for ONE HOUR
  (`previous_client_secret_expires_at`; omitted, Cloudflare expires it at once), so run within that hour:
  `npx wrangler hyperdrive update <id> --config wrangler.worker.jsonc --host db-edge.immitrip.com --access-client-id "$CF_ACCESS_CLIENT_ID" --access-client-secret "$CF_ACCESS_CLIENT_SECRET"`
  (`update` takes the same options as `create`).
- **Tunnel token** (the one secret on the host; lives in the unit file `cloudflared service install`
  wrote): there is no in-place refresh here — `rollback --yes` (after destroying the host, so the
  tunnel has no connection) then `apply`, `render-cloud-init`, a new instance, the Supabase allowlist
  for its new address, and `wrangler hyperdrive update` with the new service token. ~15 minutes;
  every path runs on PostgREST meanwhile.
- **The setup token** (Cloudflare API) is deleted after setup; the Supabase management token lives
  in the gitignored `.mcp.json` only.

## Decommission

In this order: `EDGE_DB: "off"` → deploy; `npx wrangler hyperdrive delete <id> --config wrangler.worker.jsonc`
and comment the `hyperdrive` block out again; `alter role himmih_edge nologin;` + `pg_terminate_backend`
(the full rollback of the migration is in its header); network restrictions back to deny-all
(`supabase-network-restrictions.mjs rollback --state <file>`); destroy the Lightsail instance and
release its static IP; `node scripts/edge-db-setup.mjs rollback --yes` (policy, application, token,
DNS, configuration, tunnel); `npx wrangler cert delete --config wrangler.worker.jsonc` for the CA;
delete the probe Worker if it still exists; remove the `[immi-pro]` 1c rule in `cloudflare-pro-setup`
(its own rollback).

## The two-mechanisms rule

PostgREST and Hyperdrive are wired for the same four paths on purpose — that is the measurement —
and only for as long as the measurement runs. Per path, the decision rule above picks one; the
losing transport's branch for that path (its code, its tests, its switch value) is deleted in the
following release. Nothing stays as a dead switch: if the edge loses everywhere, this runbook, the
`infra/edge-db/` tree, the role and the host go with it.

### Deletion checklist

Due in the release after each path's decision (stage 7); the shared pieces go only when all four
paths have decided the same way. Both transports live inside the same functions, so "delete the
branch" means these symbols, by name:

| Path | If the edge wins, delete the PostgREST branch | If PostgREST wins, delete the edge branch |
| --- | --- | --- |
| engagement (`worker/events/consumer.ts`) | `applyChunkViaPostgrest`, `settleViaPostgrest`, `INGEST_CHUNK_SIZE`, `INGEST_BUDGET_MS.postgrest`, the `transport === 'postgrest'` arm, `upstreamStatus`; `markEngagementUnhealthy`'s 401/404 branch; the queue's `max_batch_size 25` | `applyChunkViaEdge`, `INGEST_CHUNK_SIZE_EDGE`, `INGEST_BUDGET_MS.edge`, `edgeFallbacks`, `edgeMs`, `transport` in `ConsumeSummary`; the `'engagement'` member of `EdgePath`; `EDGE_DB_PERCENT` |
| maintenance (`worker/events/fold.ts`) | the PostgREST half of `rpc()`, `POSTGREST_SIZES`, `FOLD_BATCH_ROWS`, `RESCORE_BATCH`, `PRUNE_BATCH_ROWS`, `RPC_TIMEOUT_MS`, `status` in `FoldOutcome` | the edge half of `rpc()`, `EDGE_SIZES`, `FOLD_BATCH_ROWS_EDGE`, `RESCORE_BATCH_EDGE`, `PRUNE_BATCH_ROWS_EDGE`, `edgeFallbacks`/`transport` in `FoldOutcome`; the `'maintenance'` member of `EdgePath` |
| fanout (`worker/events/fanout.ts`) | the PostgREST half of `followerRpc`, `FOLLOWERS_TIMEOUT_MS` | the edge half of `followerRpc`, the retry closure in `fanOutPublishedPost`; the `'fanout'` member of `EdgePath` |
| pools (`worker/feed/leaves.ts`) | `fetchPoolViaPostgrest`, the shadow block (`readBoth`, `shadowProjection`, `shadowMismatches`, `shadowDrift`), `EDGE_DB`'s `shadow` value and `edgeShadowFor` | the `via === 'edge'` arm, the shadow block, `edgeShadowFor`; the `'pools'` member of `EdgePath` |
| the tests of each | `events.test.ts` / `fanout.test.ts` / `aggregator.test.ts`: the describe blocks of the deleted transport | the `over the edge transport` describe blocks and the shadow cases |

Shared, only when every path has decided the same way: `worker/db/transport.ts` (or, if the edge
wins everywhere, its switch and the `'postgrest'` value — the circuit stays as the health check),
`worker/platform/dbMetrics.ts`'s `transport` blob, the vars `EDGE_DB`, `EDGE_DB_PATHS`,
`EDGE_DB_PERCENT` in `wrangler.worker.jsonc`, the gate's edge-transport rules and
`scripts/security-gate-edge-db.test.mjs`, this runbook, `infra/edge-db/` (probe, cloud-init), the
role via the migration header's rollback, the host and its static IP, the Access/tunnel resources
(`rollback --yes`), the CA certificate, the `[immi-pro]` 1c rule, the `postgres` dependency. If
PostgREST wins everywhere, `SUPABASE_SERVICE_ROLE_KEY` stays what the batch paths use; if the edge
wins everywhere, the key is still read by every non-test Worker file that names it today: the SSO
core, the search indexer, the mentoring provisioner, config and API, the jobs, the feed leaves, the
events fold, fan-out, consumer and API, the shared-read RPC cache, the Business and Ads APIs, the
auth gateway, `worker/index.ts` and, with the card payments release, `worker/billing/payments/service.ts`
(the HandyPay webhook claim, the confirm path and the sweeper, which may call only the allowlisted
`payment_*` RPCs). The security gate pins that list, so a new reader fails the build until a reviewer
adds it. The design's security gain is therefore recorded with the decision as "fewer paths on the
key", never as "the key is used only by the webhook".
