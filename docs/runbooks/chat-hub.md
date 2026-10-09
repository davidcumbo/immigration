# Runbook — chat hub (Durable Object WebSockets replacing Supabase Realtime for chats)

What it is: chat sockets held by Durable Objects in their OWN Worker (`immigration-realtime`),
fed by the main Worker after each accepted send. Supabase Realtime is capped at 10 000
connections and authorises every change once per subscriber on one thread; the hub scales by
shard count. Postgres keeps exactly one write per message (+ the sequence counter in the same
transaction) and sees a read only when a client's gap outgrows a shard's memory — once per room,
cached — or when a ticket is minted (one indexed membership read, once per 15 minutes).

Code: `worker/realtime/` (shard, coordinator, ticket, routing, publish, retry, api, index),
`src/lib/chatHub/` (protocol, sequence, hubClient, transport, rows), the two chat pages.
Config: `wrangler.realtime.jsonc` (the hub Worker), `wrangler.worker.jsonc` (cross-script
bindings + switches), `wrangler.jsonc` + `functions/api/[[path]].ts` (the `REALTIME` binding for
`/api/realtime/connect`). Migration: `20261007200000_chat_sequences.sql`.
Tests: `worker/realtime/*.test.ts`, `src/lib/chatHub/*.test.ts`, `supabase/tests/chat_sequences.sql`,
`src/lib/realtimeChatOnly.test.ts` (one WebSocket, in one file).

## Order of operations (each step its own go)

0. **Migration** `20261007200000_chat_sequences.sql`: rehearsed on production in `begin … rollback`
   (2026-10-07: triggers fire last, members got sequences 1 and 2 under RLS, a stranger reads
   nothing, pair shared across both tables). Apply off-peak. Inserts now carry `sequence`; nothing
   else changes.
1. **Queues** (retry of a publish that missed a shard):
   ```sh
   npx wrangler queues create himmih-chat-hub     --message-retention-period-secs 86400
   npx wrangler queues create himmih-chat-hub-dlq --message-retention-period-secs 86400
   ```
2. **Secret** — one value in both Workers (32+ random bytes, e.g. 64 hex chars):
   ```sh
   npx wrangler secret put CHAT_HUB_TICKET_SECRET --config wrangler.realtime.jsonc
   npx wrangler secret put CHAT_HUB_TICKET_SECRET --config wrangler.worker.jsonc
   ```
3. **Deploy the hub Worker first**: `npm run cf:deploy:realtime`. Unreachable by browsers until
   Pages routes to it; the main Worker's cross-script bindings need the classes to exist.
4. **Main Worker** with `CHAT_HUB: "shadow"`: every accepted send returns its sequence and is
   published to the shards (100 % of messages), no ticket is issued, Realtime stays primary.
   Watch ≥ 48 h: `chat_hub_publish` lines (`status`, `targets`, `failed`, `queued`),
   `chat_retry_batch`, queue depth/DLQ, `himmih_chat` dataset (publish fan-out size, failures,
   latency), DO request/duration cost, `chat_hub_no_sequence` (must be 0 once the migration is on).
5. **Pages** with the `REALTIME` binding and the client (everyone still gets `HUB_OFF`). Then a
   staff smoke test through immitrip.com → Pages → `REALTIME` → shard: open a group chat with
   `CHAT_HUB: "on"`, `CHAT_HUB_PERCENT: "0"`, `CHAT_HUB_STAFF_FIRST: "true"` — staff only — and
   confirm in the browser: ticket 200, a `101` upgrade (not 403/426/502), frames arriving, the CSP
   allowing `wss://immitrip.com`. If the 101 does not survive the Pages → service-binding hop, the
   fallback is a zone Workers route `immitrip.com/api/realtime/connect*` → `immigration-realtime`.
6. **Compare**: `CHAT_HUB_DUAL: "true"` keeps the legacy channel beside the socket; both feed the
   same reducer (dedupe by id). Proceed when the hub delivered everything Realtime delivered with
   insert → frame p95 < 1.5 s, publish failure < 0.1 %, repair reads < 1 % of reconnects.
7. **Cohorts**: `CHAT_HUB_PERCENT` 1 → 5 → 25 → 100, `CHAT_HUB_KINDS` `group` → `group,inbox`,
   `CHAT_HUB_DUAL: "false"` from 25 %. ≥ 48 h per step. Supabase Realtime connections must fall
   proportionally. Billing alerts on DO requests/duration and SQLite rows BEFORE 5 %.
8. Only after two weeks at 100 %: a separate migration drops the chat tables from the
   `supabase_realtime` publication (reversible), and the pages' legacy effects can go.

## Switches (main Worker vars; no deploy of the hub Worker needed)

| Var | Values | Meaning |
| --- | --- | --- |
| `CHAT_HUB` | `off` / `shadow` / `on` | off: routes 404, no publish; shadow: publish, no tickets; on: tickets for the cohort |
| `CHAT_HUB_PERCENT` | 0–100 | share of accounts (blank or typo = 0) |
| `CHAT_HUB_KINDS` | `group`, `inbox` | which channels get tickets |
| `CHAT_HUB_STAFF_FIRST` | `true`/`false` | staff (admin / `messages` permission) served whatever the share |
| `CHAT_HUB_DUAL` | `true`/`false` | clients keep the legacy channel beside the socket |
| `CHAT_HUB_EPOCH` | text | baked into every ticket; bump in BOTH Workers to kill every ticket at once |
| `CHAT_TICKET_TTL_SECONDS` | 60–3600 | ticket lifetime (= revocation bound for direct PostgREST leaves; 900) |

Rollback at any step: `CHAT_HUB: "off"` → tickets answer `HUB_OFF`, shards send `bye 4010`,
clients are back on Realtime within one reconnect. For an immediate platform-wide cut, bump
`CHAT_HUB_EPOCH` in both Workers. The migration stays harmless; step 8 is the only SQL undo.

## What to watch

- Workers Logs (payload-free): `chat_hub_publish`, `chat_hub_publish_failed`, `chat_hub_no_sequence`,
  `chat_retry_batch`, `chat_shard_owner_mismatch` / `chat_coordinator_owner_mismatch` (must be 0 —
  a binding is mis-wired), `chat_publish_retry_enqueue_failed`.
- Analytics Engine `himmih_chat`: fan-out size, failures, latency per publish.
- Shards: `GET /stats` is internal; connection counts ride the `x-chat-connections` header of
  each upgrade and the `/publish` replies; a room grows when a shard reports > `CHAT_HUB_SHARD_TARGET`
  (2 000) sockets, never shrinks on its own (`/reset` through a staff tool resets a room).
- Database: `chat_sequences` lock waits (`pg_stat_activity`) and `n_dead_tup` in the first weeks;
  `chat_group_messages_after` calls ≈ one per room per head after an outage, not one per member.

## Known limits (say them)

- Revocation for a member removed through a DIRECT PostgREST write (group leave/kick today) is
  bounded by the ticket TTL (15 min); Worker-routed paths can call `/api/realtime/revoke`
  immediately. Routing those writes through the Worker is the next change.
- Durable heads are written on every shard per message (one SQLite row write per shard); the
  measured cost in shadow decides whether to coalesce them.
- A hub Worker deploy still drops its sockets (platform rule): deploy it rarely, off-peak; the
  reconnect wave is jittered and read-free (heads).
- The delivery tier scales by shard count; the WRITE path still lands on Postgres (one insert +
  one counter update per message). 20 M messages/day ≈ 230/s average — above the Micro instance's
  measured knee. The database tier must be sized for the write rate regardless of the hub, and
  that is measured on a disposable Supabase project (paid; the owner's decision), never here.
