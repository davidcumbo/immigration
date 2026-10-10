# Runbook — the session pulse at the edge (`GET /api/session/pulse`)

What it is: every visible signed-in tab asks for three flags once a minute — unread messages,
unread notifications, a pending compliance demand (`session_pulse()`). Straight to PostgREST that is
the largest periodic load on Postgres at scale (100 000 visible tabs ≈ 1 667 calls/s against a
measured knee of 200–300 req/s). The Worker answers it from a per-account cache entry and asks
Postgres only when the entry is missing: after a write that flipped one of the flags (the entry is
dropped), right after the tab wrote one of these facts itself (`?fresh=1`), when a scheduled
notification falls due, or when the entry expires (10 minutes; 2 minutes while it says "unread
messages: yes").

**State (2026-10-10): built, tested, rehearsed — and SWITCHED OFF** (`SESSION_PULSE_EDGE: "off"`)
until the owner chooses how the route confirms tokens (see "The owner's decision" below).

Code: `worker/session/pulse.ts` (route, entry lifetime), `worker/cache/sessionPulse.ts` (entry,
validation), `worker/events/pulseEvents.ts` (drops: database events and message sends),
`worker/events/dbEvents.ts` (the signed route), `worker/index.ts` (`dropReceiverPulse` in the send
route, `getUserIdSignatureOnly`), `src/lib/sessionPulseFetch.ts` + `src/lib/sessionPulseStore.ts`
(client: edge first, the RPC as fallback). Migration: `20261009270000_session_pulse_edge_events.sql`.
Tests: `worker/session/pulse.test.ts`, `worker/events/pulseEvents.test.ts`, `worker/index.test.ts`
("the receiver's cached session pulse"), `src/lib/sessionPulseFetch.test.ts`, `src/lib/sessionPulseStore.test.ts`.

## How it stays correct

```
 browser tab ──GET /api/session/pulse──▶ Worker ──hit──▶ KV  session:pulse:<verified account id>
                     (fallback: rpc/session_pulse)  └─miss / ?fresh=1──▶ session_pulse() AS the caller
 notifications, compliance_demands (insert/update/delete), direct_messages + admin_user_messages (delete)
   └─ AFTER … FOR EACH STATEMENT trigger ─▶ pg_net ─▶ POST /api/internal/db-event (HMAC) ─▶ drop those keys
 a message sent through /api/social/message or /api/social/admin-message
   └─ the send route drops the RECEIVER's key itself, 2 s after the insert committed (no database work)
```

- **Per account, under the verified id only.** The key is built from the id the route verified; the
  value is what `session_pulse()` answered under that same token (SECURITY INVOKER, the caller's own
  RLS). Three booleans, nothing else.
- **Fails closed.** Off → `404 PULSE_EDGE_OFF` before the token is even read; outside the rollout
  share → the same 404; rate limiter missing or broken → 503; the database answer not EXACTLY three booleans (`callUserRpc`
  resolves on a non-2xx and turns an unparseable body into `{}`) → 503, nothing cached. On every one
  of these the browser asks `session_pulse()` directly, as before (404/405: skips the route for 10 min;
  anything else: 2 min).
- **The trigger sends ids only** — `{v, kind:"session_pulse", table, op, members:[uuid…], due?, at}` —
  and only for accounts whose flag actually FLIPPED in that statement ("mark everything read" is one
  event). ≤ 100 accounts per event (chunked). A statement that changes more than 5 000 accounts sends
  nothing; above 1 000 every changed account is announced without the per-account probe; a statement
  touching more than 20 000 rows is not examined at all.
- **Messages are not announced by the database.** In an open conversation the app marks every incoming
  message read with its own UPDATE, so triggers on message INSERT/UPDATE meant two pg_net requests per
  chat message (rehearsed: 20 for 10 messages). The send route drops the receiver's key instead; the
  read is not announced at all (see the 2-minute cap below). Message DELETEs are still announced.
- **Same signature as the feed events.** Same Vault secrets (`feed_webhook_url`, `feed_webhook_secret`),
  same `X-Himmih-Signature`, verified before the body is parsed; a replay can only drop cache keys again.
- **Every drop waits 2 s**, so a pulse that read the database just before the write committed cannot
  store its old answer after the drop; a KV delete refused (one write per key per second) is retried
  once, 1.5 s later. Message sends to one receiver are coalesced per isolate while a drop is pending.
- **How long an entry lives** (`sessionPulseEntryTtl`): 10 min (less up to 10 % jitter); never past the
  next scheduled notification's due time (then re-read every 30 s for 2 min); **2 min while it says
  "unread messages: yes"**; 30 s when the database read took longer than 1.5 s.

## Staleness, honestly

| What happened | When the badge is right again |
|---|---|
| A flag flipped through an announced path | ~1–2 min: the drop (2 s) + Workers KV delete propagation (up to ~60 s) + the tab's next pulse (≤ 60 s) |
| The tab itself marked things read / answered a demand | at its next request, which asks `?fresh=1` and replaces the shared entry |
| A message read in an open conversation more than 2 s after it was sent, with a pulse landing in between (slow network) | ≤ 2 min (the "unread: yes" cap) + the next pulse |
| A message written straight to PostgREST (`authenticated` may INSERT; no app path does) | ≤ 10 min if the receiver's entry said "no unread" |
| A lost event: pg_net failure, the Worker down, > 5 000 accounts or > 20 000 rows in one statement, a transaction open longer than the 300 s replay window, two transactions clearing an account's last two unread notifications at the same instant | ≤ 10 min (the safety TTL) |
| A statement touching the scheduled notifications of more than 20 accounts (moving an event's date) | those accounts get no due times: ≤ 10 min after the notification falls due |
| A database read slower than 1.5 s (it may predate a drop that already ran) | ≤ 30 s |

## The owner's decision: how the route confirms tokens (`SESSION_PULSE_AUTH`)

| | `"platform"` (default in code) | `"local"` (recommended) |
|---|---|---|
| How | the platform's `getUserId`: with production's `AUTH_REMOTE_CHECK=shared`, a remote Supabase Auth `/user` call whenever no isolate confirmed this token in the last minute | ES256 signature + expiry verified in the Worker (`getUserIdSignatureOnly`); keys unavailable → the platform check |
| Same trust as | every other Worker route | the direct PostgREST call it replaces, which also verifies the JWT locally |
| A revoked session | refused within a minute | can read its OWN three flags until its token expires (≤ 1 h) — exactly what it can do through PostgREST today |
| Per idle tab-hour | 20–60 Auth calls (5 auth-schema statements each, ≈ 0.385 ms together, measured) and as many KV verdict writes | none |

Why the range: the shared verdict lives 60 s and an idle tab pulses every 54–66 s, so whether a
pulse finds the last confirmation depends on which isolate and colo serve it (a simple model gives
≈ 40). A tab whose user is active pays these confirmations anyway for its other requests; the extra
cost lands on idle tabs, the ones this route exists for. `AUTH_REMOTE_CHECK=local` platform-wide
would also remove them, for every route (worker/index.ts explains that trade).

## Cost, before and after

Prices: Cloudflare's published Workers Paid list prices, checked 2026-10-10 — KV reads $0.50/M
(10 M/month included), KV writes and deletes $5/M (1 M each included); Workers and Pages Functions
requests $0.30/M (10 M included; the service-binding hop from Pages to the Worker carries no extra
request fee); Durable Object requests $0.15/M (the Pages per-IP flood check is one per request).

**One visible tab for one hour, nothing happening:**

| | Before (direct RPC) | After, `local` | After, `platform` + `AUTH_REMOTE_CHECK=shared` |
|---|---|---|---|
| `session_pulse()` calls | 60 | ~6 | ~6 |
| Postgres time for them (mean 10.3 ms measured; ~1.1 ms warm) | ~618 ms | ~62 ms | ~62 ms |
| Supabase Auth `/user` calls | 0 | 0 | 20–60 (+ 100–300 auth statements, 8–23 ms) |
| Supabase HTTP requests in total | 60 | ~6 | ~26–66 |
| Pages Function requests / Durable Object requests | 0 / 0 | 60 / 60 | 60 / 60 |
| KV reads / writes | 0 / 0 | 66 / 6 | ≤ 126 / 26–66 |
| Edge cost | $0 | ≈ $0.00009 | ≈ $0.00019–0.00042 |
| Per 100 000 such tab-hours | $0 | ≈ $9 | ≈ $19–42 |

`local`, itemised per tab-hour: requests 60 × $0.30/M = $0.000018; Durable Object 60 × $0.15/M =
$0.000009; KV reads (60 entry reads + 6 due-list reads on misses) 66 × $0.50/M = $0.000033; KV writes
6 × $5/M = $0.000030.

**What changes cost:**
- A message sent: 1 KV delete ($5 per million messages); while the receiver is online, their next pulse
  misses (1 `session_pulse()` + 1 KV write). No database event.
- A notification or compliance flip: 1 pg_net event per statement (≤ 100 accounts), 1 KV delete per
  account. Database time per event, measured: the trigger adds ~0.1–0.3 ms to a write that flips
  nothing and ~0.5 ms to one that flips (vault read, HMAC, queue row; flipping insert 1.18 ms vs 0.65 ms
  plain); pg_net then writes a response row (0.51 ms) and runs its dequeue (1.53 ms) and cleanup
  (3.09 ms) batches, shared by the requests in a batch (about one per batch at today's volume).
- **Chat, the numbers the review asked for.** Committed version (4e211c2f, triggers on message INSERT
  and UPDATE): 2 pg_net events per message received in an open conversation (rehearsed: 20 for 10)
  and +0.6–1.2 ms on each insert and each read — about 2.5–13 ms of database time per message. Against
  an idle tab's saving (54 calls × 10.3 ms ≈ 0.55 s per tab-hour at the measured mean; ≈ 0.06 s at the
  1.1 ms warm cost) that broke even at roughly 45–230 messages an hour (5–25 at the warm cost). This
  version: 0 events and no trigger on message inserts or reads (rehearsed: 0 for 10), so there is no
  break-even: a live conversation can at most bring the receiver back to the old rate (one miss per
  pulse), never above it.

## Effect on Postgres (`session_pulse()` calls)

- **Per app open:** unchanged — the first flags come from the session bootstrap, one request either way.
- **Per visible tab-minute:** 1 → ~0.1 (nothing unread); → ~0.5 while an unread message waits unopened
  (the 2-minute cap); ≤ 1 during a live conversation.
- **Per member-hour:** 60 per visible tab → ~6 per account (all tabs share the entry; two tabs: 120 → ~6),
  plus 1 per notification/compliance flip, 1 per `fresh` request after the tab's own writes, ≤ 1 per
  message received while online, and ~24 more while an unread message waits unopened (30 instead of 6).
- **At 100 000 visible one-tab accounts:** ~1 667/s → ~167/s + 667·u/s, where u is the share of accounts
  with an unread message waiting (u = 10 % → ~233/s; u = 30 % → ~367/s). Production today: 28 accounts,
  3 active in the last 7 days, none of them with an unread message waiting.

## Rehearsal (2026-10-10, production, every run inside one transaction that aborts)

Against the exact migration text (sha256 7dfea97d…): 10 chat messages in an open conversation (insert +
per-id read each) → 0 events (the committed version: 20); 5 support messages read at once → 0; message
deletes announce only the flip (4 of 5 deleted → none, the last → 1); notifications: a first unread → 1
event, 5 more → 0, a scheduled one carries its due time, deleting it sends an empty due list, "mark all
read" → 1; compliance: insert → 1, a second pending → 0, the last cancelled → 1; 20 001 rows inserted,
updated or deleted in one statement → 0 events and every write succeeds; the gained-rows and probe bounds
(lowered for the test) announce without probing; 28 accounts in one statement → 1 event with exactly the
17 that flipped; chunking (lowered to 5) → 4 events; the member cap (lowered to 3) → 0; a function that
raises → the write still succeeds, 0 events. Every event body has only `{v,kind,table,op,members,due,at}`,
every member is a uuid, the largest body is 1 250 bytes, and every pg_net row has a valid HMAC signature,
URL, user agent and timeout. EXECUTE: anon no, authenticated no. The live suite
`community_help_authorization.mjs` with the migration injected: 30/30 (sabotaged copy: 29/30, failing where
it writes notifications). The disposable-database suites `session_chat_reads.sql` and `chat_sequences.sql`
on PGlite with the migration applied twice: pass (sabotaged copy: fails at the trigger).

## Turning it on (order matters)

1. Apply `20261009270000_session_pulse_edge_events.sql`. From then on the trigger posts; a Worker that
   predates the `session_pulse` kind answers 400, which is harmless.
2. The owner picks `SESSION_PULSE_AUTH` (above). Then deploy the Worker with `SESSION_PULSE_EDGE: "on"`
   (and the `PULSE_RATE_LIMIT` binding, namespace 7304; `SESSION_PULSE_EDGE_PERCENT` to ramp). Deploying
   it "on" BEFORE step 1 means nothing drops notification/compliance entries: those badges lag up to
   10 minutes.
3. Deploy the frontend (edge first, the RPC as fallback). An older frontend keeps calling the RPC.

## Verify

```sql
-- the pulse events pg_net sent and what the Worker answered (200 = applied)
select r.status_code, count(*), max(r.created) from net._http_response r
 where r.created > now() - interval '1 hour' group by 1;
-- the direct RPC should fall to roughly a tenth (pg_stat_statements, role authenticated)
select calls, mean_exec_time from extensions.pg_stat_statements where query ilike '%session_pulse%';
```

Worker logs: `{"msg":"db_event","kind":"session_pulse",…,"invalidated":n,"failed":0}` per event;
`session_pulse_send_drop_failed` when a send's drop could not be confirmed; `session_pulse_unavailable`
with a reason for every 503. Responses carry `X-Pulse-Cache: hit|miss|fresh`.

## Rollback

`SESSION_PULSE_EDGE: "off"` and one Worker deploy: the browser goes back to the direct RPC within 10
minutes (the remembered 404), and the send route stops spending KV deletes. The trigger can stay (it
only drops cache keys); to remove it, the drop statements are at the top of the migration.
