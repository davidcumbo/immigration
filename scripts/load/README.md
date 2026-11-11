# scripts/load — load-test tooling for the HIMMIH Worker

Plain Node ≥ 22, no new dependencies. Three parts:

| File | Role |
| --- | --- |
| `fake-supabase.mjs` | A fake Supabase (Auth JWKS + `/auth/v1/user`, PostgREST RPC + table reads) that **counts every call** and can inject latency, errors and timeouts. |
| `gen.mjs` | The generator: worker threads, millions of **distinct** ES256 identities, ramp with SLO abort, reads the fake's counters to report **database calls per user action**. |
| `model.mjs` | The 5 000 000-user capacity model fed by `gen.mjs` reports — a model calibrated locally, not a production test. |

Supporting modules: `jwt.mjs` (ES256 tokens, raw `r‖s` signatures), `fixtures.mjs` (what the fake answers, shaped
for the Worker's validators), `scenarios/` (one user action each), `stats.mjs`, `cli.mjs`, `lru.mjs`, `ids.mjs`.
Tests: `load.test.mjs`.

The full guide — what a run proves and what it cannot, the gotchas, how to read the numbers — is
[docs/load-testing.md](../../docs/load-testing.md). The short version:

```sh
# 1. the fake database (writes scripts/load/.fake-supabase-key.json, gitignored)
node scripts/load/fake-supabase.mjs                      # :54321, FAKE_SUPABASE_PORT / FAKE_SUPABASE_QUIET=1

# 2. the Worker, pointed at the fake (see docs for .dev.vars, dist/ and the two wrangler gotchas)
npx wrangler dev --config wrangler.worker.jsonc --port 8787 \
  --var SUPABASE_URL:http://127.0.0.1:54321 --var ENGAGEMENT_PIPELINE:on --var ENGAGEMENT_PIPELINE_PERCENT:100

# 3. a scenario (unknown name → the list)
node scripts/load/gen.mjs --scenario feed-browse --base http://127.0.0.1:8787 --fake http://127.0.0.1:54321 \
  --users 5000000 --concurrency 1,2,4,8,16,32,64 --step-seconds 15

# 3b. same scenario under a 3G-like fake-DB latency profile (capacity-100k slow path)
node scripts/load/gen.mjs --scenario home-page --base http://127.0.0.1:8787 --fake http://127.0.0.1:54321 \
  --users 100000 --concurrency 1,2,4,8,16 --step-seconds 10 --network 3g

# 4. the model, from one report per action you measured
node scripts/load/model.mjs --results scripts/load/out/feed-browse-<ts>.json --results scripts/load/out/shorts-token-<ts>.json

# tests (this file only)
npx vitest run scripts/load/load.test.mjs
```

Scenarios: `feed-browse`, `home-sidebar`, `profile-view`, `shorts-engagement`, `shorts-token`, `login-storm`,
`reconnect-storm` (burst behind a shared barrier), `mixed` (50/20/15/10/5), `home-page` (the Home aggregator —
`--var HOME_AGGREGATOR:on --var HOME_AGGREGATOR_PERCENT:100`), `db-event` (the signed pg_net webhook —
`--var DB_EVENT_SECRET:load-test-db-event-secret-0123456789abcdef`), `mixed-aggregator` (`mixed` with `home-page`).

Chaos: `POST /__inject {"latencyMs":200,"jitterMs":50,"errorRate":0.05,"errorStatus":503,"timeoutRate":0.01}` on
the fake, or `gen.mjs --inject '<json>'`; `POST /__reset` clears counters and injection; `GET /__stats` is the
counter dump the generator diffs around each step.

Nothing here talks to anything but the two local servers given on the command line. The private key the fake
writes is throwaway test material: the Worker trusts it only because `SUPABASE_URL` points at the fake.
