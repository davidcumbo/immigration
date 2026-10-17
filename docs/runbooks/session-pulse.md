# Runbook — the session pulse at the edge (`GET /api/session/pulse`)

What it is: every visible signed-in tab asks for three flags once a minute — unread messages,
unread notifications, a pending compliance demand (`session_pulse()`). Straight to PostgREST that is
the largest periodic load on Postgres at scale (100 000 visible tabs ≈ 1 667 calls/s against a
measured knee of 200–300 req/s). The Worker answers it from a per-account cache entry and asks
Postgres only when the entry is missing: after a write that flipped one of the flags (the entry is
dropped), right after the tab wrote one of these facts itself (`?fresh=1`), when a scheduled
notification falls due, or when the entry expires (10 minutes; 2 minutes while it says "unread
messages: yes").

**State (2026-10-15 21:48Z): ON** — `SESSION_PULSE_EDGE: "on"`, `SESSION_PULSE_AUTH: "local"` (the
owner's decision of 2026-10-15, see "The owner's decision" below), Worker 78c569c4 from d74a167c.
Both migrations are applied: 20261015140000 (notifications) earlier the same day, 20261015141000 (the
triggers) at ~21:45Z, before the Worker. From 2026-10-10 until then it was built, tested, rehearsed
and switched off.

First measurement (one open tab, 21:51–22:01Z; Analytics Engine `himmih_api` + the Supabase edge
logs): 11 pulses answered by the edge, all 200; Postgres saw 2 `session_pulse()` calls from the Worker
(the first miss and the 10-minute expiry) instead of 11 direct ones. No Auth `/user` call came from
the pulse route: the Worker's once-a-minute confirmations in those minutes came from
`/api/events/shorts` (the platform check), and the one minute with a pulse and telemetry but no
confirmation is the 60-second verdict cache. The queries are under "Verify".

Code: `worker/session/pulse.ts` (route, entry lifetime), `worker/cache/sessionPulse.ts` (entry,
validation), `worker/events/pulseEvents.ts` (drops: database events and message sends),
`worker/events/dbEvents.ts` (the signed route), `worker/index.ts` (`dropReceiverPulse` in the send
route, `getUserIdSignatureOnly`), `functions/api/[[path]].ts` (the event channel's exemption from the
per-IP flood cap), `src/lib/sessionPulseFetch.ts` + `src/lib/sessionPulseStore.ts` (client: edge first,
the RPC as fallback). Migrations: `20261015140000_notifications_member_writes_own_only.sql` (apply
FIRST — a security fix that stands on its own) and `20261015141000_session_pulse_edge_events.sql`.
Tests: `worker/session/pulse.test.ts`, `worker/events/pulseEvents.test.ts`, `worker/index.test.ts`
("the receiver's cached session pulse"), `worker/pagesApiFloodBuckets.test.ts`,
`src/lib/sessionPulseFetch.test.ts`, `src/lib/sessionPulseStore.test.ts`; database:
`supabase/tests/session_chat_reads.sql` (disposable, `run_session_chat_db_tests.sh`) and the live suite
`supabase/tests/notifications_authorization.mjs`.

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
  event). ≤ 100 accounts per event (chunked); a statement touching more than 20 000 rows is not
  examined at all. Then three bounds on how much the database may send:
  - **≤ 32 events per transaction**, everyone (a transaction-local counter, `himmih.pulse_events`).
    Each announcing statement writes inside the trigger's EXCEPTION block — one subtransaction XID —
    and a backend caches 64 before every other connection's snapshots slow down. A loop that flips
    flags row by row (the daily `create_journey_document_reminders` cron) announces its first 32
    flips and nothing more.
  - **A member's statement** (a member's token, directly or through a SECURITY DEFINER function they
    called — `follow_user`, the bookings trigger, a community broadcast) is always probed and spends
    the member's budget: per fixed minute, one unit per account announced, at least 10 per event,
    200 units — at most **20 events or 200 accounts a minute**. A member statement changing more
    than 200 accounts, or one over the budget, announces nothing. The budget is ONE row per member
    in `community_rate_limits` (action `session_pulse_announce`; a new minute's first announcement
    deletes the member's previous one).
  - **A system statement** (no token: cron, service paths) changing more than 5 000 accounts sends
    nothing; above 1 000 every changed account is announced without the per-account probe.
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
| Not announced on purpose: the 33rd and later event of one transaction (a cron loop over users); a member's statement over the member's budget (more than 20 events or 200 accounts in a minute) or changing more than 200 accounts at once — a community broadcast (`community_send_communication`, ≤ 5 000 recipients) or a new event announced to a whole country (`notify_new_event`, no recipient bound) | ≤ 10 min (the safety TTL) |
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

This package does not touch `getUserId` (worker/index.ts); the configs package (`scale/w1-configs`)
changes it. The 20–60 figure is `getUserId` as of origin/main 009c93aa: re-check it against the
released `getUserId` before choosing. Sharing one in-flight Auth call between simultaneous requests
for the same token (what the configs review asked for) removes duplicates made at the same instant;
by itself it does not remove the once-a-minute re-confirmation an idle tab triggers.

## Cost, before and after

Prices: Cloudflare's published Workers Paid list prices, checked 2026-10-10 — KV reads $0.50/M
(10 M/month included), KV writes and deletes $5/M (1 M each included); Workers and Pages Functions
requests $0.30/M (10 M included; the service-binding hop from Pages to the Worker carries no extra
request fee); Durable Object requests $0.15/M (the Pages per-IP flood check is one per browser
request; the database's signed events skip it, see "The event channel").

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
- A notification or compliance flip: 1 pg_net event per statement (≤ 100 accounts), 1 Pages Function
  request and no Durable Object, 1 KV delete per account. Database time, measured on production
  2026-10-10 inside aborted transactions (4 warm samples, three runs, noisy): a platform "mark read"
  that flips, 0.24–0.32 ms → 1.6–2.5 ms with the trigger (transition tables, probe, vault read, HMAC,
  queue row); a member's "mark read" that flips, 1.2–1.4 → 1.4–2.0 ms (the same plus the budget row,
  while the statement itself got about 0.3–0.4 ms cheaper: 20261015140000 removes three business-owner
  policies that were evaluated on every member statement); a member's "mark read" that flips nothing,
  1.2–1.6 → 0.8–1.5 ms. pg_net then writes a response row (0.51 ms) and runs its dequeue (1.53 ms) and cleanup
  (3.09 ms) batches, shared by the requests in a batch (about one per batch at today's volume).
- A member's announcing statement also writes one `community_rate_limits` row (an upsert; the first
  of a new minute also deletes that member's previous row): at most one row per member, ever.
- **Chat, the numbers the review asked for.** Committed version (4e211c2f, triggers on message INSERT
  and UPDATE): 2 pg_net events per message received in an open conversation (rehearsed: 20 for 10)
  and +0.6–1.2 ms on each insert and each read — about 2.5–13 ms of database time per message. Against
  an idle tab's saving (54 calls × 10.3 ms ≈ 0.55 s per tab-hour at the measured mean; ≈ 0.06 s at the
  1.1 ms warm cost) that broke even at roughly 45–230 messages an hour (5–25 at the warm cost). This
  version: 0 events and no trigger on message inserts or reads (rehearsed: 0 for 10), so there is no
  break-even: a live conversation can at most bring the receiver back to the old rate (one miss per
  pulse), never above it.

## Who can make the database send, and what an abuser can cost

Before 20261015140000 any member who created a business page (any member may) could write a
notification into any account, and re-address, toggle or delete every notification carrying the
page's id — customers' booking reminders included. Each such statement would have become signed
events naming those accounts: the round-2 review rehearsed 11 statements → 11 events naming 15
accounts each, and by the trigger's own bounds one statement could reach 50 pg_net requests and
5 000 KV deletes, at any rate. Now:

- **A member's own statements** reach these tables only to mark their own notifications read
  (`is_read` can only become true, so once per notification the platform wrote them) and to delete
  a support message they sent or received. They cannot delete notifications (20261015140000). Members insert no notification at all.
- **Statements under a member's token through SECURITY DEFINER functions** each carry their own rate
  limit before the trigger's: `follow_user` 300 an hour (and its notification is deduplicated per pair,
  so unfollow/follow cannot repeat it), bookings 20 an hour, community broadcasts 5 an hour, support
  messages 150 inserts a minute.
- **Whatever the path, per member and minute:** ≤ 20 events and ≤ 200 accounts; per transaction:
  ≤ 32 events. The worst one abusive account can cost in an hour: 1 200 pg_net requests and Pages
  Function requests ($0.00036), ≤ 12 000 KV deletes ($0.06), and in Postgres 1 200 queue rows and 1 200
  budget upserts (≈ 1 s of database time at ~0.7 ms each). Ten accounts cost ten times that: the
  bound is per account, and the channel itself has no per-address cap (next section).
- Seen on production while checking this (not changed here): `admin_user_messages_insert` lets a member
  write a support message to ANY account (receiver unrestricted), so the 150-a-minute insert limit plus
  a later delete is the cheapest way to make the trigger name other accounts — still inside the budget.

## The event channel: route, limits and expected rate

pg_net → `POST https://immitrip.com/api/internal/db-event` → Pages Function (`functions/api/[[path]].ts`)
→ Worker (service binding) → HMAC verified before the body is parsed → drop the named keys.

- **No per-IP flood bucket** (since round 3). Every legitimate event comes from one address — the
  database's egress — so any per-IP bucket is a ceiling on the platform's whole channel: in the general
  bucket (600 a minute) about 300 unread → read cycles a minute filled it, a 429 lost the event (pg_net
  does not retry) and pulse events crowded out the feed's. A bucket sized for the database's own peak
  would still let any one address send that many and would serialise every event through one Durable
  Object. The exemption is narrow: only a POST to exactly this path with a well-formed
  `X-Himmih-Signature` whose timestamp is inside the Worker's 300 s replay window; a GET, a missing or
  malformed signature, or a stale/future timestamp spends the general bucket like any other `/api`
  call (`worker/pagesApiFloodBuckets.test.ts`). The Worker still refuses everything unsigned (401) at
  the cost of one HMAC, the zone WAF skips rate limiting for this path and method (cloudflare-pro-setup
  custom rule 1b, `feedWebhookRule()`: phases `http_ratelimit`, managed rules and SBFM), and
  Cloudflare's L7 DDoS protection still applies. Not verified from here: that rule 1b is live on the
  zone (local tokens cannot read the WAF). If it is not, the zone's rate-limiting rule
  (`scripts/cloudflare-bot-defense.mjs`: 100 requests per 10 s per IP and colo on all of `/api/`) still
  caps the channel at about 600 a minute — check the zone before the event rate gets near that.
- **What limits the channel now:** in the database, ≤ 32 events per transaction and the member budget;
  pg_net's single background worker sends batches of 200 (`pg_net.batch_size`, production 200) and
  each batch waits for its slowest request (timeout 5 s) — at 0.1–0.5 s per batch roughly 400–2 000
  events a second (an estimate from that design, not measured); Workers KV accepts one write per key
  per second (a second drop of the same account within a second is retried once, 1.5 s later).
- **Expected rate.** Pulse: at most 2 events per notification an account receives (unread → read),
  fewer when it arrives while another is unread; compliance flips are rare; message deletes rarer.
  Feed (`docs/runbooks/feed-db-events.md`): one per post or story inserted, deleted or changed in a way
  the feed sees. Production on 2026-10-10: 45 notifications and 18 posts/stories in 30 days — under
  0.01 events a minute. A model for scale: a daily active member receives 5 notifications a day and 1
  in 10 posts once a day. At 1 000 000 daily active members that is ≤ 10 M pulse events a day (≈ 116 a
  second on average, ≈ 350 at a 3× peak hour, ≈ 21 000 a minute) plus ≈ 1.2 feed events a second. Under
  the same model the old general bucket started losing events at about 30 000 daily active members
  (3 × 30 000 × 10 / 1 440 ≈ 625 a minute at the peak).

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

**Everything the database does for one member-hour, one visible tab, idle (the honest total).**
Before: 60 PostgREST requests, 60 `session_pulse()` statements (≈ 618 ms at the 10.3 ms mean; ≈ 66 ms
at the 1.1 ms warm cost), 0 Auth. After, `local`: ~6 requests and statements (≈ 62 ms / ≈ 7 ms), 0 Auth.
After, `platform` with `AUTH_REMOTE_CHECK=shared`: the same ~6, plus 20–60 Supabase Auth `/user`
requests (5 auth-schema statements each: 100–300 statements, 0.385 ms per call, 8–23 ms) — so 26–66
HTTP requests and 106–306 statements against 60 and 60 before: fewer requests but MORE statements, and
less database time either way (70–85 ms against 618 ms at the mean pulse cost; 15–30 ms against 66 ms
at the warm one).
**Per notification the member receives and reads:** before, 2 writes (the platform's insert, the
member's mark-read); after, the same 2 writes, each flipping the flag once, so 2 trigger runs that send
(+1.3–2.2 ms on the platform's write; +0–0.8 ms net on the member's, which also stopped paying for the
business-owner policies), 2 pg_net queue rows and 2 response rows (0.51 ms each) with their share of
pg_net's batches, 1 budget upsert, and ≤ 2 `session_pulse()` re-reads (one at the next pulse after
each drop) — against the ~54 pulses an idle tab no longer sends each hour.

## Rehearsal (2026-10-10, production, every run inside one transaction that aborts)

### Round 2

Against the round-2 migration text (sha256 7dfea97d…): 10 chat messages in an open conversation (insert +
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

### Round 3 (2026-10-10): the review's three blocking items

Exact texts: 20261015141000 sha256 8c088e20…, 20261015140000 sha256 3e120e35…. Every run below is one
transaction on production that aborts; scripts and logs in the session scratchpad `wave1r3/pulse/`.

- **Member flows, as real non-admin accounts, before → after both migrations** (`flows.mjs`): a member
  reads its 2 due notifications (scheduled one hidden) 2 → 2; marks all read 2 → 2 rows; sets one back
  to unread 1 row → refused (42501); rewrites title/link 1 → refused; re-queues an e-mail 1 → refused;
  inserts for itself inserted → refused; deletes one of its own 0 rows → 1 (the page's delete did
  nothing before); "clear all" 0 → 1 and the one not due yet survives both; `session_pulse()` answers;
  `follow_user` still writes the followed account's notification. A page owner (is_admin false):
  reads the page's list 2 rows (its own + a customer's) → 1; "mark all read" 2 → 1 (the customer's
  reminder stays unread); writes a notification into a customer's account inserted → refused;
  re-addresses its own to the customer 1 → refused; toggles / deletes the customer's reminder 1 → 0
  rows; deletes its own 1 → 1.
- **The review's adversarial case B rerun** (`events.mjs member`): the owner's insert for 15 other
  accounts → refused 42501; 10 toggles → 0 rows; 0 events (the review: 11 events naming 15 accounts).
- **Per transaction** (`events.mjs control|cap|cron`): 40 insert+read pairs (80 flips) without the
  migration → subxact_count 0, not overflowed; with it → 32 events, subxact_count 32, not overflowed;
  60 more pairs (200 flips) → still 32 events and 32 cached XIDs; a cron-shaped loop of 100 INSERTs
  (with reads, 200 flips) → 32 events, subxact_count 32, not overflowed; the real
  `create_journey_document_reminders()` after it → 0 more.
- **Member budget**: 25 × (the platform writes one unread, the member marks it read) → 20 member
  events, budget row 250 units; the member setting its own back to unread to farm events → refused.
- **Bounds on PGlite** (`pgl/run-pulse-r3.mjs`, the disposable session suites with both migrations,
  twice): a member-token statement flipping 250 accounts → 0 events and no budget row (refused before
  probing); the same as a system statement → 3 events (100+100+50); a malformed or negative counter → 0
  events; one budget row per member after a new minute, and other actions' rows untouched. 16 mutations
  of the two migrations (one rule broken at a time) → every one fails the run.
- **Live suites with both migrations injected** (`recev/suite-with-migration.mjs`): the new
  `notifications_authorization.mjs` 14/14 (on production as it is: 5/14 — the 9 GAP cases fail; with a
  copy that keeps the page-owner INSERT policy and privilege: 11/14, exactly the 3 insert cases fail);
  `community_help_authorization.mjs` 30/30; `recommendations_authorization.mjs` 86/86 (follow and
  booking flows as members, so the trigger's member path runs).
- **Nothing else moved** (`regress.mjs`, round 2's full rehearsal rerun with the member claims cleared
  between scenarios): every line identical to round 2's apart from timings.

## Turning it on (order matters)

0. Apply `20261015140000_notifications_member_writes_own_only.sql` FIRST (it stands on its own and
   closes a security gap whatever happens to the rest). No client change is needed: the notifications
   page's delete and "clear all" start working on the server, and a business page's list stops
   showing customers' reminders. Then `node supabase/tests/notifications_authorization.mjs` must say
   14/14 (before it, 5/14: the 9 GAP cases fail by design). It does not depend on 20261015141000;
   applied in version order instead, the gap stays open between the two (bounded by the member
   budget once 20261015141000 is in).
1. Apply `20261015141000_session_pulse_edge_events.sql`. From then on the trigger posts; a Worker that
   predates the `session_pulse` kind answers 400, which is harmless. Deploy the Pages project with this
   branch's `functions/api/[[path]].ts` before the event rate passes ~600 a minute (the general bucket
   it used to spend); today's rate is under 0.01 a minute.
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

What the edge answered, per minute and route (Analytics Engine SQL API, dataset `himmih_api`;
`blob1` = route, `double2` = status):

```sql
SELECT toStartOfMinute(timestamp) AS m, blob1 AS route, double2 AS status, count() AS n
FROM himmih_api WHERE timestamp >= now() - INTERVAL '1' HOUR GROUP BY m, route, status ORDER BY m
```

Who reached PostgREST and Auth (Supabase unified logs, `GET /v1/projects/{ref}/analytics/endpoints/logs`,
one day per query; the Worker's requests carry `request.cf.asOrganization = 'Cloudflare, Inc.'`):

```sql
select toStartOfMinute(timestamp) as m,
  countIf(log_attributes['request.cf.asOrganization'] != 'Cloudflare, Inc.'
          and position(log_attributes['request.url'], '/rpc/session_pulse') > 0) as direct_pulse,
  countIf(log_attributes['request.cf.asOrganization'] = 'Cloudflare, Inc.'
          and position(log_attributes['request.url'], '/rpc/session_pulse') > 0) as worker_pulse,
  countIf(log_attributes['request.cf.asOrganization'] = 'Cloudflare, Inc.'
          and position(log_attributes['request.url'], '/auth/v1/user') > 0) as worker_auth_user
from logs where source = 'edge_logs' group by m order by m
```

A minute with an Auth confirmation and no Worker route but the pulse would mean the pulse route is
confirming tokens (it must not under `local`).

Worker logs: `{"msg":"db_event","kind":"session_pulse",…,"invalidated":n,"failed":0}` per event;
`session_pulse_send_drop_failed` when a send's drop could not be confirmed; `session_pulse_unavailable`
with a reason for every 503. Responses carry `X-Pulse-Cache: hit|miss|fresh`.

## Rollback

`SESSION_PULSE_EDGE: "off"` and one Worker deploy: the browser goes back to the direct RPC within 10
minutes (the remembered 404), and the send route stops spending KV deletes. The trigger can stay (it
only drops cache keys), but while it stays every flip still costs a pg_net request and KV deletes for
entries nobody reads: if the switch stays off for long, drop the triggers (statements at the top of
the migration). Turning the switch back on less than 10 minutes after turning it off can serve entries
that missed drops while it was off (the send route does not drop while off): wait 10 minutes.

`20261015140000` (notifications) is independent and should stay; its header carries the statements
that put back the exact policies and grants of 2026-10-10 — gap included — should a flow have been
missed.
