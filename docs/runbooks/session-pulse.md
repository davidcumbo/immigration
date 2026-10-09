# Runbook — the session pulse at the edge (`GET /api/session/pulse`)

What it is: every visible signed-in tab asks for three flags once a minute — unread messages,
unread notifications, a pending compliance demand (`session_pulse()`). Straight to PostgREST that is
the largest periodic load on Postgres at scale (100 000 visible tabs ≈ 1 667 calls/s against a
measured knee of 200–300 req/s). The Worker now answers it from a per-account cache entry and asks
Postgres only when the entry is missing: after a write that flipped one of the flags (the database
drops the entry), right after the tab wrote one of these facts itself (`?fresh=1`), when a
scheduled notification falls due, or at the latest every 10 minutes (the safety net).

Code: `worker/session/pulse.ts` (route), `worker/cache/sessionPulse.ts` (entry, validation, TTL),
`worker/events/pulseEvents.ts` (invalidation events, through `worker/events/dbEvents.ts`),
`src/lib/sessionPulseFetch.ts` + `src/lib/sessionPulseStore.ts` (client: edge first, the RPC as fallback).
Migration: `20261009260000_session_pulse_edge_events.sql`. Tests: `worker/session/pulse.test.ts`,
`worker/events/pulseEvents.test.ts`, `src/lib/sessionPulseFetch.test.ts`, `src/lib/sessionPulseStore.test.ts`.

## How it stays correct

```
 browser tab ──GET /api/session/pulse──▶ Worker ──hit──▶ KV  session:pulse:<verified account id>
                     (fallback: rpc/session_pulse)  └─miss / ?fresh=1──▶ session_pulse() AS the caller
 direct_messages / admin_user_messages / notifications / compliance_demands
   └─ AFTER … FOR EACH STATEMENT trigger ─▶ pg_net ─▶ POST /api/internal/db-event (HMAC) ─▶ delete those keys
```

- **Per account, under the verified id only.** The key is built from the id the route verified; the
  value is what `session_pulse()` answered under that same token (SECURITY INVOKER, the caller's own
  RLS). It holds three booleans, nothing else.
- **Fails closed.** Off or outside the rollout → `404 PULSE_EDGE_OFF`; rate limiter missing or broken
  → 503; the database answer not EXACTLY three booleans (`callUserRpc` resolves on a non-2xx and turns
  an unparseable body into `{}`) → 503, nothing cached. On every one of these the browser asks
  `session_pulse()` directly, as before (404/405: skips the route for 10 min; anything else: 2 min).
- **The trigger sends ids only** — `{v, kind:"session_pulse", table, op, members:[uuid…], due?, at}`,
  never message, notification or demand content — and only for accounts whose flag actually FLIPPED
  in that statement. A chat burst to someone who already has an unread message sends nothing more;
  "mark the conversation read" is one event. ≤ 100 accounts per event (chunked); a statement that
  flips more than 1 000 accounts sends nothing (those badges correct within the safety TTL).
- **Same signature as the feed events.** Same Vault secrets (`feed_webhook_url`, `feed_webhook_secret`),
  same `X-Himmih-Signature`, verified before the body is parsed; the replay window is 5 minutes and a
  replay can only delete cache keys again.
- **The delete waits 2 s** after the event, so a pulse that read the database just before the write
  committed cannot store its old answer after the delete. A KV delete refused (one write per key per
  second) is retried once, 1.5 s later.
- **Scheduled notifications.** `notifications.scheduled_for` hides a notification from its owner until
  due, so that flag flips with no write. The event carries the account's upcoming due times (≤ 16) and
  the flags entry is never kept past the next one (then re-read every 30 s for 2 minutes).

**Staleness, honestly.** Workers KV deletes propagate within about 60 s (and a colo may hold a read
for 30 s), so a flipped flag reaches the badge within ~1–2 minutes of the write. A lost event (pg_net
failure, the 1 000-account cap, the Worker down) costs at most 10 minutes of a stale badge. Known race:
two transactions that each clear one of an account's last two unread rows at the same moment each see
the other's row still counting, so neither sends an event; the badge then stays lit until the reader's
own `?fresh=1` refresh (the app sends one after marking read) or the safety TTL.

## Cost, before and after (per active member)

Before: 60 `session_pulse()` calls per visible tab per hour (measured mean 10.3 ms in pg_stat_statements,
~1.1 ms warm in the rehearsal).

After: per ACCOUNT (all tabs share the entry): ~6 safety-net misses per hour (TTL 540–600 s after
jitter) + one per flag flip + one per `fresh` request. One tab, nothing happening: 60 → ~6 (−90 %);
two tabs: 120 → ~6 (−95 %). 100 000 visible tabs: ~1 667/s → ~167/s plus flips.

**Not removed: the token confirmation.** The route authenticates with the platform's `getUserId`. With
`AUTH_REMOTE_CHECK=shared` (production) a token not already confirmed in the last minute by another
request costs one Supabase Auth `/user` call — five small primary-key reads in the auth schema
(sessions, mfa_amr_claims, mfa_factors, identities, users; ≈ 0.38 ms of database time together,
measured). An idle tab whose only Worker request is the pulse still causes ~60 of those per hour. The
database time still drops (60 × 10.3 ≈ 616 ms → 6 × 10.3 + 60 × 0.38 ≈ 85 ms per idle tab-hour), but the number of statements does
not. `AUTH_REMOTE_CHECK=local` removes them (an owner decision, platform-wide — see worker/index.ts).

Workers KV: one read per pulse, one write per miss, one delete per invalidated account.

## Turning it on (order matters)

1. Apply `20261009260000_session_pulse_edge_events.sql` (rehearsed on production in an aborted
   transaction on 2026-10-09: 23 scenarios, events only on flips, ids only, signatures valid, a broken
   function never fails the write). From this moment the trigger posts; a Worker that predates the
   `session_pulse` kind answers them 400, which is harmless (pg_net records it, nothing is cached yet).
2. Deploy the Worker with `SESSION_PULSE_EDGE: "on"` (and `PULSE_RATE_LIMIT`, namespace 7304). Deploying
   it "on" BEFORE step 1 means nothing drops the cache: badges lag up to 10 minutes.
3. Deploy the frontend (edge first, the RPC as fallback). An older frontend keeps calling the RPC.

## Verify

```sql
-- the last pulse events pg_net sent and what the Worker answered (200 = applied)
select r.status_code, count(*), max(r.created) from net._http_response r
 where r.created > now() - interval '1 hour' group by 1;
-- the direct RPC should fall to ~a tenth (pg_stat_statements, role authenticated)
select calls, mean_exec_time from extensions.pg_stat_statements where query ilike '%session_pulse%';
```

Worker logs: `{"msg":"db_event","kind":"session_pulse",…,"invalidated":n,"failed":0}` per event;
`session_pulse_unavailable` with a reason for every 503. Responses carry `X-Pulse-Cache: hit|miss|fresh`.

## Rollback

`SESSION_PULSE_EDGE: "off"` and one Worker deploy: the browser goes back to the direct RPC within 10
minutes (the remembered 404). The trigger can stay (it only deletes cache keys); to remove it, the drop
statements are at the top of the migration.
