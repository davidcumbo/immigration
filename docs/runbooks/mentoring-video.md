# Runbook — video mentoring (Cloudflare RealtimeKit)

What it is: one-to-one video between the owner of a business (`business_profiles.owner_id`, the
mentor) and the customer of an APPROVED face-to-face booking (`bookings.user_id`, the client;
`bookings.mode = 'video'` — the specialist switched face-to-face on for that service and the client
booked it in that mode), inside the app, through Cloudflare RealtimeKit. Any other booking never
gets a session. No recording, no chat, no payment (owner decisions). The database
decides who may join, on every request; the Worker prepares meetings ahead of time within a
provider budget, seals the participant tokens before they are stored, and hands each party its own
token inside the session's window. The browser joins the call with that token and talks to the
provider directly from there.

Code: `worker/mentoring/` (`config` the switch and numbers, `seal` the AES-GCM seal, `provider` the
four REST calls, `budget` the shared provider budget, `api` the routes, `provision` the cron),
`src/lib/socialApi.ts` (`mentoringApi`), the call page (`/session/:bookingId`). Config:
`wrangler.worker.jsonc` (vars), secrets below, `.dev.vars.example` for local names. Migration:
`20261015120000_mentoring_video_sessions.sql` (the table, the window rules, the lease functions).
Tests: `worker/mentoring/*.test.ts`, the two routes in `worker/index.test.ts`.

The business's time zone is not set here: the specialist saves it with the weekly schedule in
Hub › Horário (`availability_save`, migration `20261017130000_services_scheduling_v2.sql`), and
bookings are stored as absolute instants (`starts_at`), so changing the zone moves no session.
The old `POST /api/mentoring/timezone` route and `hub_set_timezone` are gone.

## Order of operations (each step its own go)

1. **Migration** `20261015120000_mentoring_video_sessions.sql`: rehearse inside `begin … rollback`
   on production, run the live suite, then apply. Until it is applied the join route answers 503
   (the ticket function is missing) and the cron logs `mentoring_service_rpc_failed`; nothing else
   changes while `MENTORING_VIDEO` is `off`.
2. **API token** — the one step only a person can do: an ACCOUNT-OWNED Cloudflare API token (not a
   user token: it must outlive any one person's account) with ONLY the `Realtime Admin` permission
   on this account. Nothing else: no Workers, no zone, no billing. Rotating it is a secret put and
   nothing more. Kick-all needs this permission (or `Realtime`); without it closing a room fails
   with 403 and the row is deferred tick after tick.
3. **RealtimeKit app and presets** — by hand in the dashboard (Realtime → RealtimeKit → create an
   app; its id is `REALTIMEKIT_APP_ID`; then two presets named exactly as the vars say, `mentor`
   and `client`: recording OFF, livestream OFF, transcription OFF, polls OFF, plugins OFF, chat
   OFF, screen share ON for both, camera and microphone ON) — or by API with the token from step 2:
   `POST /accounts/{account}/realtime/kit/apps {name}` creates the app and
   `POST /accounts/{account}/realtime/kit/{app}/presets {config…}` each preset, so a setup script
   can do all of it later; the token is the only manual step. The meeting itself is created with
   `record_on_start`, `persist_chat` and `summarize_on_end` all false, so a preset that allowed any
   of them would still not record or keep anything; the presets are what the SDK's UI shows.
4. **Secrets** (`wrangler secret put <NAME> --config wrangler.worker.jsonc`):
   ```sh
   npx wrangler secret put REALTIMEKIT_API_TOKEN --config wrangler.worker.jsonc
   # 32 random bytes, base64: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   npx wrangler secret put MENTORING_TOKEN_KEY --config wrangler.worker.jsonc
   npx wrangler secret put MENTORING_TOKEN_KEY_PREVIOUS --config wrangler.worker.jsonc   # same value as the key on first setup
   ```
   `SUPABASE_SERVICE_ROLE_KEY` and `CLOUDFLARE_ACCOUNT_ID` already exist. Without any one of the
   four above plus `REALTIMEKIT_APP_ID` and the two preset vars, `isConfigured()` is false and the
   feature is off whatever the flag says (routes 404, cron no-op). A seal key that is not exactly
   32 bytes of base64 counts as missing — the Worker logs `mentoring_config` with
   `seal_key_malformed` (or `seal_key_previous_malformed`) once per isolate, never the value — so
   a rotation that pasted the wrong thing keeps the feature off instead of failing at the first
   seal with a person waiting.
5. **Vars** in `wrangler.worker.jsonc`: `REALTIMEKIT_APP_ID`, then `MENTORING_VIDEO: "pilot"` with
   `MENTORING_VIDEO_PILOT_BUSINESSES` = the owner's test business id(s). **Deploy the Worker.**
6. **Deploy Pages (the frontend)** — `npm run pages:deploy`, the only command that updates
   immitrip.com. The browser's copy of the Content-Security-Policy (`public/_headers`, which the
   gate keeps byte-identical to the Worker's) and the call page itself live there: without this
   deploy the SDK's hosts are not allowed by the page's CSP and there is no `/session/:bookingId`
   to open. Worker first, then Pages.
7. **Pilot**: once the Worker says `pilot` (step 5), open video bookings in the database for the
   pilot businesses (the mirror below: the database opens second). The pilot business needs
   its time zone and weekly schedule (Hub › Horário) and a service with face-to-face switched on;
   book it from a client account as a face-to-face session, approve it, watch the next
   `mentoring_provision` line materialize and provision it (`provisioned: 1`), then join from
   both accounts inside the window: ticket 200,
   the call connects (the CSP names `wss://api.realtime.cloudflare.com` — the SDK's room socket,
   which `https://api…` does NOT cover — `wss://socket-edge.realtime.cloudflare.com` and the other
   provider hosts in both copies — the gate checks it), screen share works, the call ends 15 min
   after `ends_at` (`leaveAt`). Confirm in the dashboard that the meeting was NOT recorded, and
   that the next tick after `ends_at + 30 min` closes it (`closed: 1`): kicked, then INACTIVE.
8. **On**: `MENTORING_VIDEO: "on"`, deploy the Worker, then the database mirror for `on`. Every
   business with a time zone is served.

Rollback at any step: the database mirror back to `off` FIRST (no new face-to-face booking can be
made), then `MENTORING_VIDEO: "off"` and a vars deploy — routes answer `MENTORING_OFF`,
the cron stops, every row and every meeting stays harmless (a meeting is nothing but an id until a
token is used). Kill switch without a deploy: `wrangler secret delete REALTIMEKIT_API_TOKEN` makes
the feature unconfigured on the next isolate (same effect, no code path at all). Rooms already
open stay open until their tokens are revoked (below): switching off does not end calls in
progress, and the cron that would end them is off too — set INACTIVE by hand if that matters.

## The database mirror of the switch

Whether a client may BOOK a face-to-face session is the database's to say (`booking_menu`,
`booking_create`, `service_save` read `video_bookings_open(business)`), so the Worker's switch has a
mirror there: the `platform_settings` row `mentoring_video_bookings` (`bool_value`, born `false`) and
the table `mentoring_video_pilot` (one row per pilot business id). Keep them in step with the vars:

| `MENTORING_VIDEO` | `mentoring_video_bookings` | `mentoring_video_pilot` |
| --- | --- | --- |
| `off` | `false` | (ignored) |
| `pilot` | `true` | exactly the ids in `MENTORING_VIDEO_PILOT_BUSINESSES` |
| `on` | `true` | empty |

To open, the Worker first and the database second; to close, the database first and the Worker
second — so a face-to-face booking never exists for a business the Worker would not serve. As
`postgres` (SQL editor or Management API), for example for the pilot:

```sql
begin;
delete from public.mentoring_video_pilot;
insert into public.mentoring_video_pilot (business_id) values ('<pilot business id>');
update public.platform_settings set bool_value = true, updated_at = now() where key = 'mentoring_video_bookings';
commit;
```

With the key `false`, the specialist's editor shows face-to-face as unavailable, the booking menu
reports every service as without video, and a face-to-face booking is refused; nothing stored is
rewritten, so closing and reopening loses no setting.

## Tokens: what they are and how they end

A participant token lives **100 days** and cannot be shortened; the SDKs do not cache it. The
only revocation is the meeting itself: a meeting set **INACTIVE refuses every token**, valid or
not. But INACTIVE only refuses NEW sessions (the provider's FAQ): whoever is already connected
stays until kicked. So ending a room is two calls, in this order — `POST
…/meetings/{id}/active-session/kick-all`, then `PATCH …/meetings/{id} {status: INACTIVE}` — and
that is what the cron does for every session that got a meeting, joined or not, once it is over
for 30 minutes or its booking is withdrawn. A kick that fails (403: the token lacks the
permission; 5xx) leaves the room untouched for the next tick rather than half-closing it; a kick
that finds no active session (an empty room) counts as done.

In the database the token is never in the clear: sealed with AES-256-GCM under
`MENTORING_TOKEN_KEY`, bound to its session AND role, opened only on the request that hands it to
the party it was minted for, no-store.

## Switches and numbers (`wrangler.worker.jsonc` vars)

| Var | Values | Meaning |
| --- | --- | --- |
| `MENTORING_VIDEO` | `off` / `pilot` / `on` | off: 404 + no cron; pilot: the listed businesses; on: every business with a time zone |
| `MENTORING_VIDEO_PILOT_BUSINESSES` | comma-separated ids | who is served while `pilot` (blank = nobody) |
| `REALTIMEKIT_APP_ID` | id | the app; blank = unconfigured = off |
| `REALTIMEKIT_PRESET_MENTOR` / `_CLIENT` | preset names | what each role joins with (`mentor`, `client`) |
| `MENTORING_PROVISION_BATCH` | 1–1000 (200) | sessions the cron may claim per tick; 200 asks for its whole share at the default budget |
| `MENTORING_API_BUDGET_PER_5MIN` | 1–1200 (900) | provider calls per five minutes, platform-wide; the ceiling is the token's own global limit |
| `MENTORING_DAILY_CAP` | 1–100000 (200) | sessions the CRON materializes per UTC day (a counter in KV) |

Secrets: `REALTIMEKIT_API_TOKEN`, `MENTORING_TOKEN_KEY`, `MENTORING_TOKEN_KEY_PREVIOUS`. Key
rotation: put the current key into `_PREVIOUS`, put a new key into `MENTORING_TOKEN_KEY`; tokens
sealed under the old key keep opening until those sessions end (a few days), then `_PREVIOUS` may be
set equal to the current key again. Both are checked for shape on every request (step 4).

**What the daily cap does and does not do.** It bounds what the cron prepares AHEAD: at most that
many sessions get a row (and later a meeting and tokens) per UTC day, so a bug cannot provision a
day's worth of rooms in a minute. It is not a bound on every session: a person who joins an
approved booking inside its window still gets a session on demand (one row, one meeting, one
participant per join), bounded by the per-person mint limit (5 per 10 min), the join limit (30
per 10 min) and the provider budget — not by the cap. And it counts sessions, not minutes: a
session is up to 180 minutes of two participants. The cost ceiling for a day is therefore
(cap + on-demand sessions) × duration × 2 participants × the price per participant-minute.

## The budget, and the math behind the numbers

The provider allows 3 500 requests per five minutes for RealtimeKit, and the same calls count
towards the Cloudflare API's 1 200 per five minutes for the token — the lower one, and the one the
Worker refuses to be configured above. The platform plans for 900 per five minutes in total; the
cron's share is **two thirds** of it (`rtk-api-bg`, 600 at the default), the rest is for on-demand
joins (`rtk-api`, the total — a join charges it 2, and only once it holds the lease). Both
counters are the RATE_LIMITER Durable Object under one fixed subject, so every colo draws from one
budget.

A session costs **five provider calls over its life**: three to prepare (meeting, mentor, client)
and two to end (kick-all, INACTIVE). Of each chunk the cron takes, **two fifths are closing's
first** — so a tick ends as many rooms as it opens, and a backlog of sessions to prepare can never
starve the rooms waiting to be ended — and provisioning gets the rest, closing's unused part
included (an idle closer costs nothing). On a 429 the cron drains the total so no join spends the
rest of the window, releases its rows with the provider's Retry-After plus jitter, and stops; the
next tick resumes.

Per tick at the default (chunk 600): nothing to close → 200 sessions prepared; saturated → 120
rooms ended and 120 sessions prepared. That is 1 440 sessions per hour at steady state (1 920 at
the 1 200 ceiling, chunk 800).

Lead time for a wave: 10 000 sessions need 30 000 provisioning calls; at the cron's 120 calls per
minute (600 per tick, closing idle) that is 250 minutes ≈ **4 h 10 min of lead**. The cron
materializes 72 h ahead and provisions in `starts_at` order, so this holds as long as
`MENTORING_DAILY_CAP` is raised to match (the default 200 is the pilot's ceiling, not the
product's). Ending that wave afterwards costs another 20 000 calls — 2 h 47 min of the whole
share. A steady 10 000 one-hour sessions per hour is beyond one token's limit (1 920 per hour at
the ceiling): that scale needs the provider to raise the limit, or more than one token and app.

Cost at that scale: 10 000 sessions × 2 participants = 20 000 participant-minutes per minute; at
the owner's figure of 0.002 USD per participant-minute that is **40 USD per minute** (2 400 USD per
hour) — verify the current price on Cloudflare's pricing page before raising the cap.

## What the cron does (every five minutes, `worker/mentoring/provision.ts`)

1. `mentoring_materialize_due(72, pilot ids or null, limit)` — sessions for approved face-to-face
   (`mode = 'video'`) bookings starting within 72 h (30 min back, by `starts_at`), `limit` =
   min(1000, cap − materialized today). The day's counter lives in KV
   (`himmi:v2:mentoring:materialized:<yyyy-mm-dd>`); without it nothing is
   materialized (fail closed; the join path still works on demand).
2. a chunk of the cron's share and of the total budget (halving until granted);
3. closing FIRST, within its reserve: `mentoring_close_claim(min(200, reserve / 2), 300)` hands
   over every session that is over, cancelled or orphaned AND got a meeting — joined or not — then
   per row `POST …/active-session/kick-all` → `PATCH {status: INACTIVE}` → `mentoring_close_record(ok)`.
   Rows that never got a meeting the database closes by itself, without a provider call;
4. `mentoring_provision_claim(floor(calls left / 3) capped by the batch, 300)` — leased rows:
   pending sessions not yet over; a session already past its window, or whose booking was
   withdrawn, is never provisioned (it goes to closing instead);
5. per row, six at a time: meeting (skipped if the row has one), mentor, client (skipped if the
   token exists), each recorded with `mentoring_provision_record` under the lease; a failure is
   `mentoring_provision_fail` with a retry (60 s · 2^attempts, ≤ 30 min; terminal on a 4xx; the
   database marks the row `failed` after 8 attempts — a person at the door may still claim it once
   more on demand).

## What a join does (`worker/mentoring/api.ts`)

`POST /api/mentoring/join {bookingId}`: flag → session → compliance lock (423, the platform's one
wording) → join limit (30 per 10 min) → body → `mentoring_join_ticket` as the caller → the state's
number. **Ready** costs no provider call: the sealed token is opened and returned with the
meeting id the ticket carries. **Not provisioned** goes on demand: the account is confirmed with
Auth (`getUserIdFresh`, like every route that spends), `mentoring_on_demand_claim` takes the
lease, and ONLY THEN the mint limit (5 per 10 min) and the budget are charged — busy, ready and
unavailable answers cost nothing beyond the join limit, so a party retrying on PREPARING is never
locked out of the mint it will eventually make. A refusal after the claim gives the lease back
untouched (`mentoring_provision_record` with nothing to record and `p_release_lease`). Then the
meeting if missing (recorded at once; a record the database refuses sets the orphan INACTIVE on
the spot) and ONE participant, recorded with `p_release_lease: true` so the other party or the
cron can mint the missing role at once. The join is recorded (`mentoring_mark_joined`) after the
response in both cases.

Every JSON answer of join and `GET /api/mentoring/upcoming` carries `now`, the Worker's clock as
ISO 8601: the browser computes `offset = now − Date.now()` and drives its retries (425
`joinOpensAt`, 503 `Retry-After`) and the forced leave (`leaveAt`) from it, never from the device's
clock alone.

## What to watch

- Workers Logs: `mentoring_provision` (one line per tick: `materialized`, `budget`,
  `closeReserve`, `claimed`, `provisioned`, `released`, `rateLimited`, `closeClaimed`, `closed`,
  `closeDeferred`, `calls`, `materializeSkipped`), `mentoring_join` (state, status, reason — never
  an id or a token), `mentoring_service_rpc_failed` (the function name and PostgREST code; a run of
  these after a deploy means the migration is missing or a signature moved), `mentoring_config`
  (a malformed seal key: the feature is off until the secret is put again).
- `rateLimited: true` on consecutive ticks: the budget is too close to the account's other API use;
  lower `MENTORING_API_BUDGET_PER_5MIN` or find who else spends the token's 1 200.
- `closeDeferred` that never drains: kick-all is failing — 403 means the token lacks the Realtime
  permission; check `last_error` is not involved (closing has no error column: look at the
  provider's answer in the dashboard's API log).
- `materializeSkipped: "cap"` before the day is over: the cap is holding; raise it on purpose.
- `last_error` on `mentoring_sessions` rows with `provision_state = 'failed'`: a `provider_client_error`
  is a preset name or app id the provider does not know; fix the var, then reset the row's state.
- The RealtimeKit dashboard: meetings created per day ≈ sessions materialized + on-demand; zero
  recordings; meetings INACTIVE within an hour of their session's end.

## What the Worker never does

- Decide authorization itself: `mentoring_join_ticket` (as the caller) is the whole answer and is
  never cached anywhere.
- Make a provider call on a ready session's join (zero on the fast path).
- Hold a plaintext token anywhere but the one response to its owner.
- Use the service-role key with any function outside `MENTORING_SERVICE_RPCS`.
- Charge a person's mint limit, or the budget, for a lease it did not get.
- Set a room INACTIVE with people still in it (kick-all first), except a room nobody ever entered.
