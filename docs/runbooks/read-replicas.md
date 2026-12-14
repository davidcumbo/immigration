# Runbook — Supabase HTTP endpoint (Read Replicas paused)

The Supabase Read Replica has been removed. Worker and Pages Function Data API requests
must use the project primary endpoint; a replica is not a prerequisite for platform reads
or writes.

## Current topology

```
Worker / Pages Functions
 └─ SUPABASE_URL = https://aqntoiismiwfjnknjhyk.supabase.co
     ├─ Data API GET (table selects and read-only RPCs) → Primary
     └─ Data API POST/PATCH/DELETE (writes and RPCs)   → Primary

Worker Hyperdrive (env.HYPERDRIVE) → existing tunnel / pooler configuration → Primary
```

This correction changes only the server-side HTTP Data API host in the Wrangler configs.
It does not change Hyperdrive, the existing pooler configuration, or the browser bundle.
`VITE_SUPABASE_URL` and any frontend Data API migration are explicitly outside this
runbook's scope; do not treat this server-side endpoint change as that migration.

Production web builds still require `VITE_TURNSTILE_SITE_KEY` (Auth captcha). A deploy
without it stubs Turnstile and every login/signup returns `captcha_required`. The Cloud
Agent materialize path fills that public sitekey from the Turnstile widgets API when the
env var is absent; `web-build-smoke` refuses the build otherwise.

## Current inventory

| Piece | Value |
| --- | --- |
| Primary project | `aqntoiismiwfjnknjhyk` |
| Worker / Pages Functions HTTP endpoint | `https://aqntoiismiwfjnknjhyk.supabase.co` |
| Wrangler configs | `wrangler.jsonc`, `wrangler.worker.jsonc`, `wrangler.ai.jsonc`, `wrangler.social.jsonc`, `wrangler.chatbot.jsonc`, `wrangler.console.jsonc` |
| Replica management script | `scripts/supabase-read-replicas.mjs` (not needed for normal operation) |

`worker/supabaseRpc.ts` keeps GET for explicitly read-only RPCs and table reads. Writes
and read-your-writes paths remain POST (or their existing write method). GET is a method
choice, not a requirement for a replica; with the current endpoint it reads from Primary.

## If replicas are considered again

Reintroduce a replica only after an explicit capacity decision and update the endpoint
and operational documentation together. A replica is asynchronous: money paths, upload
completion, and read-your-writes operations must remain on the Primary. The management
script is available for that separate future task; it is not part of this recovery.

## Recovery note

If HTTP Data API calls fail, first confirm the deployed server-side `SUPABASE_URL` uses
the primary host and that the Worker has its required Supabase keys. Do not change
Hyperdrive or the pooler as a workaround for an HTTP endpoint issue.
