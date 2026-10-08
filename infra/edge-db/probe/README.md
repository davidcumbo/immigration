# The edge-db probe

A throwaway Worker that answers one question before any production path is switched to the edge
transport: **who is on the other end of the Hyperdrive binding, and with which settings?** It uses the
same Hyperdrive config and the same Postgres.js options as `worker/db/hyperdrive.ts`, and never returns
an error message — only a code — so nothing it prints can carry SQL or parameters.

```sh
# 1. put the Hyperdrive config id in wrangler.probe.jsonc (the placeholder <HYPERDRIVE_CONFIG_ID>)
# 2. a key for the door (any long random string), then deploy
npx wrangler secret put PROBE_KEY --config infra/edge-db/probe/wrangler.probe.jsonc
npx wrangler deploy --config infra/edge-db/probe/wrangler.probe.jsonc
# 3. ask
curl -s -H "x-probe-key: $PROBE_KEY" https://himmih-edge-db-probe.<account subdomain>.workers.dev/
# 4. delete it once the checklist is green
npx wrangler delete --config infra/edge-db/probe/wrangler.probe.jsonc
```

Expected answer:

```json
{ "ok": true, "current_user": "himmih_edge", "statement_timeout": "30s", "search_path": "pg_catalog",
  "application_name": "himmih-edge", "ranker_keys": ["…"], "ms": 123 }
```

| Answer | Meaning |
| --- | --- |
| `current_user` not `himmih_edge` | the Hyperdrive config was created with another user |
| `statement_timeout` not `30s`, `search_path` not `pg_catalog` | the migration's `alter role … set` did not apply (or the role was recreated) |
| `{ "ok": false, "code": "28P01" }` | password and verifier disagree (a rotation window, or a verifier set after the config was created) — `HIMMIH_EDGE_PASSWORD=… node scripts/scram-verifier.mjs --check <verifier>`. At `wrangler hyperdrive create/update` time a wrong password is refused by Hyperdrive's own test connection (its code 2013) and never reaches this probe |
| `42501` | EXECUTE on `feed_ranker_settings` missing for the role (the migration's section 4 / audit) |
| `42883` | the function does not exist in this database |
| `58000` — Hyperdrive's own runtime failures, as Postgres ErrorResponses: "Server connection attempt failed: connection_refused", "Failed to acquire a connection from the pool", "Internal error" (its troubleshooting page) | the tunnel host, cloudflared, the Supabase allowlist or the Access token (an Access refusal never reaches Postgres, so it is never 28P01/42501): `node scripts/edge-db-setup.mjs verify` first. The Worker reads the whole 58 class as `transient` — fallback, and the circuit after three |
| `CONNECT_TIMEOUT`, `ECONNREFUSED`, `ECONNRESET`, or a code-less socket error | the Worker ↔ Hyperdrive leg, or the same conditions seen by the driver instead of by Hyperdrive — `transient` too |
| `NOBIND` (503) | the `hyperdrive` block in `wrangler.probe.jsonc` still holds the placeholder |
| `404` | missing or wrong `x-probe-key`, or `PROBE_KEY` not set |

The design's rehearsal also asks for the negatives: stop cloudflared on the host (or disable the
Access token) and record the exact code and text the probe answers in the runbook's failure-modes
table — `58000` is what Cloudflare documents, nobody of ours has observed it yet; and a second
Hyperdrive config bound to this probe after the verifier is changed underneath it must answer
`28P01` — the `config` class the circuit opens on at once.

Why it is here and not under `worker/`: `worker/tsconfig.json` includes only the Worker entrypoints,
`vitest.config.ts` includes `worker/**` and `scripts/**` tests, and the security gate allows exactly one
module under `worker/` to import the driver. Under `infra/` the probe is type-checked on its own
(it compiles against both the repository's root tsconfig and `worker/tsconfig.json`), is never bundled
into the main Worker, and the gate's containment scan exempts it by path.
