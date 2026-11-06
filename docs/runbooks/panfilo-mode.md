# Modo PANFILO.ai — operating the switch, the requests and the rollback

Panfilo.ai asks specialists, for a member, the price and length of a consultation for a case only
a person can handle. Phase 1 (migrations `20261029100000_panfilo_mode.sql` and
`20261029101000_panfilo_mode_intro.sql`) shipped each specialist's own switch, the platform's switch —
closed — and the one-time notice. Phases 2 and 3 (`20261030100000_panfilo_negotiation.sql` and
`20261030101000_panfilo_accept.sql`) ship the requests, the proposals, the acceptance that books, the
adjustment round, the trail and housekeeping.

The owner's rules (2026-10-25 and 2026-10-29): the mode is ON by default; **the whole mode is for
verified specialists only**; it starts working as soon as it is ready (no waiting period); a pilot list
may come first; no commission; member payment stays direct; nothing new is e-mailed until members can
stop e-mails (every `panfilo_*` notification is in-app, `email_status 'skip'`).

## What lives where

| What | Where | Who writes it |
| --- | --- | --- |
| A page's choices (on by default, consultations, document reviews, 1–20 a week, a pause of up to 90 days) | `panfilo_mode_settings` (no row = the defaults) | the specialist, through `panfilo_mode_set` (Professional Hub › Panfilo.ai) |
| Every change of those, before and after; every intro notice queued | `panfilo_mode_events` (append-only) | `panfilo_mode_set`, `panfilo_mode_intro_queue`; staff by SQL (below) |
| The platform switch and its audience | `platform_settings` key `panfilo_negotiation` (`bool_value`, `jsonb_value.audience`) | staff, by SQL |
| The pilot pages | `panfilo_pilot` | staff, by SQL |
| A member's request: the pseudonym (`ref`, `P-` and six characters), the approved text, the case, the consent hash, 14 days | `panfilo_requests` | `panfilo_request_create`; closed by `panfilo_request_withdraw`, an acceptance or housekeeping |
| The specialists asked: rank, reasons, a 48-hour deadline, the answer, one adjustment | `panfilo_request_recipients` | `panfilo_request_open`, `panfilo_quote_send`, `panfilo_recipient_decline`, `panfilo_recipients_decline_open`, `panfilo_adjustment_ask/keep`, housekeeping |
| The frozen terms of a proposal (version 1, at most one replacement) and the booking it became | `panfilo_quotes` | `panfilo_quote_send`, `panfilo_quote_accept` |
| The dispute trail, typed facts only | `panfilo_case_events` (append-only, no foreign keys: it outlives the request) | every function above |
| "No more requests from this member" | `panfilo_member_blocks` | `panfilo_recipient_decline(..., p_block := true)`; removed by staff, by SQL |
| A specialist's report of a request | `reports.panfilo_request_id` (the staff's existing queue) | `panfilo_request_report` |
| The two definitions `20261030101000` replaced (`booking_items`, `hub_overview`) | `panfilo_rollback_20261030` | the migration, once |

Every table is closed to every client role (row security on, no policy, no grant); every read and
write is a SECURITY DEFINER function that resolves the caller itself. Members cannot read
`panfilo_negotiation` either. The specialist never sees the member's name, photo or contacts before an
acceptance: the inbox shows the pseudonym and the approved text only.

`panfilo_mode_state()` tells the owner why requests can or cannot reach the page, in this order:
`unavailable` (page not listed, or owner blocked) → `unverified` → `off` → `paused` → `no_schedule` →
`ready`. Eligibility to RECEIVE a request is `panfilo_specialist_eligible(page, member, case_type)` and
adds: the switch open for the page, no block either way, the format accepted, room this rolling week
(default 5), under ten unanswered, no decline of this member in the last 7 days, no open request
between the two. A page that fails any of these is simply absent; the member is never told why.

## The intro notice (phase 1; one time, in the app, no e-mail)

After the frontend that knows `?section=panfilo` is live, as `postgres`:

```sql
select public.panfilo_mode_intro_queue(now());   -- answers how many were queued
```

One notification per active page whose owner is not blocked, in the owner's language, visible at
once, never e-mailed, one row per page for ever (`dedupe_key 'panfilo_mode_intro:<page id>'`). To recall
it: `delete from public.notifications where type = 'panfilo_mode_intro';` (the ledger rows stay).

## Release order of phases 2 and 3

1. The lead reads production (read-only): the md5s in the header of `20261030101000` (`booking_items`,
   `hub_overview`), and `select count(*) from public.business_profiles where is_verified and status = 'active';`
   — if it is 0, tell the owner before opening: every request would find nobody.
2. Gates green: `npm run security:check`, lint, the full vitest, the PGlite runner
   (`--only panfilo_negotiation`, `--only panfilo_accept`, the mutants), the live suite
   `node supabase/tests/panfilo_negotiation_authorization.mjs --with-migration supabase/migrations/20261030100000_panfilo_negotiation.sql supabase/migrations/20261030101000_panfilo_accept.sql`
   (it applies both inside BEGIN … ROLLBACK, so a drift guard that refuses aborts there, never live),
   plus a sabotage copy of `20261030101000` with a wrong md5 that must print `refusing to replace it`.
3. Apply `20261030100000`, then `20261030101000` (the switch is still closed; the old frontend ignores
   the new `panfilo` key of `booking_items` and the new `panfilo_open` of `hub_overview`).
4. `npm run cf:deploy` (the Worker: the tools, `panel@12`, `panfilo_housekeeping` on DB_JOBS, the GDPR
   routes) — the Worker before the frontend.
5. `npm run pages:deploy -- --branch=main` from a clean worktree. The NEW frontend throws on a missing
   `panfilo` key (`parseBookingItem` and `parseHubOverview` are strict), so it never goes before step 3.
6. Smoke on production, inside a pilot of the owner's own verified page for at most an hour (the pilot
   SQL below): one request, one proposal, one acceptance, one withdrawal. Watch `ai_tool_outcome` for
   the six tool names and `db_job_failed` for `panfilo_housekeeping`.
7. Open (the owner wants no waiting): the notice, then the switch.

The review fixes go the same way, migration first, with the switch closed or open:
`20261030104000_panfilo_review3_fixes.sql` (applied 2026-10-30; five bodies replaced as `20261030100000`
and `20261030101000` applied them, with no guard — the lead compared the live bodies with those files
first) and `20261030105000_panfilo_agenda_fit.sql` (guarded like `20261030101000`: the md5s in its header;
it saves what it replaces in `panfilo_rollback_20261030105000`). Rehearse a file not yet applied with
the live suite, `--with-migration` naming only the unapplied files, in order.

The request in the specialist's language (`20261031100000_panfilo_request_texts.sql`, guarded on
`panfilo_inbox_item` and `panfilo_requests_export_mine`, copies in `panfilo_rollback_20261031100000`):
1. Apply the migration. The old frontend ignores the inbox item's new keys; nothing is translated yet.
2. `npm run pages:deploy -- --branch=main`: the Hub reads `translated_from`, `title_original`,
   `brief_original` (absent = nothing translated) and says «Traduzido pelo Panfilo.ai · original em …»
   with «Ver original».
3. `npm run cf:deploy`: `request_specialist_quotes` asks `panfilo_recipient_languages` before sending,
   has the journey model translate (12 s at most; a failure sends the request in the member's words) and
   stores the texts with `panfilo_request_texts_add` the moment the request exists. Watch the
   `panfilo_request_created` log line: `translations` and `stored`.

## The opening notice and the opening (as `postgres`: SQL editor or Management API)

The Terms owe the specialists a word when requests open ("os especialistas serão informados"). One
in-app row per verified active page whose owner is not blocked, never e-mailed, once per page for ever:

```sql
select public.panfilo_mode_open_queue(now());   -- answers how many were queued; a second run adds 0
```

Then, for a pilot:

```sql
begin;
delete from public.panfilo_pilot;
insert into public.panfilo_pilot (business_id) values ('<pilot page id>'), ('<another>');
insert into public.panfilo_mode_events (business_id, actor_kind, action, after)
select business_id, 'staff', 'pilot_changed', jsonb_build_object('in_pilot', true) from public.panfilo_pilot;
update public.platform_settings
   set bool_value = true, jsonb_value = '{"audience": "pilot"}'::jsonb, updated_at = now()
 where key = 'panfilo_negotiation';
commit;
```

Or to everyone (every verified page whose own switch is on):

```sql
update public.platform_settings set bool_value = true, jsonb_value = '{"audience": "all"}'::jsonb, updated_at = now()
 where key = 'panfilo_negotiation';
```

| State | `bool_value` | `jsonb_value` | `panfilo_pilot` |
| --- | --- | --- | --- |
| Closed | `false` | (ignored) | (ignored) |
| Pilot | `true` | `{"audience": "pilot"}` | the pilot's page ids |
| Open to all | `true` | `{"audience": "all"}` | (ignored) |

Unlike the video pilot, **an empty pilot is closed**, not open to all: a missing or unknown audience
counts as a pilot. `panfilo_negotiation_open(business)` is the only reader.

## Closing (the kill switch)

```sql
update public.platform_settings set bool_value = false, updated_at = now() where key = 'panfilo_negotiation';
```

One row; nothing is rewritten, no setting is lost. Open requests stay answerable until they expire
(the specialists' side never reads the switch); no new request can be made.

## What is disclosed, and to whom

- Before an acceptance the specialist reads the pseudonym, the case, the approved title and brief,
  whether other specialists were asked (never who), and the deadline. Never the member's id, name,
  photo, e-mail or contacts; the text itself cannot carry a link, an e-mail, a phone or an IBAN.
- A decline's reason stays in the database; the member reads only that a specialist cannot take it.
- **Accepting a proposal creates an ordinary booking.** From then on the specialist sees the member
  through `booking_items.customer` as for any booking, and `bookings_notify` →
  `booking_notifications_write` e-mails both sides (`booking_request` / `booking_confirmed_*`,
  `email_status 'pending'`) with the member's name and the fixed fallback for the service — by design,
  and the only e-mail of the feature. Those rows carry neither the request's title nor its brief
  (asserted in `panfilo_accept.sql`).
- Every other new notification (`panfilo_request`, `panfilo_request_reminder`, `panfilo_request_closed`,
  `panfilo_adjustment_asked`, `panfilo_quote`, `panfilo_quote_revised`, `panfilo_recipient_declined`,
  `panfilo_quote_expired`, `panfilo_adjustment_kept`, `panfilo_request_expired`, `panfilo_mode_open`)
  is in-app only, so a specialist who does not open the app misses the 48 hours. Watch the rate of
  `sent → expired` below; the trigger to add e-mail is in `docs/lembretes-de-carga.md` §15.

## Checking

```sql
select bool_value, jsonb_value, updated_at from public.platform_settings where key = 'panfilo_negotiation';
select count(*) from public.business_profiles where is_verified and status = 'active';            -- who can receive
select count(*) filter (where enabled) as on, count(*) filter (where not enabled) as off from public.panfilo_mode_settings;
select status, count(*) from public.panfilo_requests group by 1 order by 1;
select status, count(*) from public.panfilo_request_recipients group by 1 order by 1;             -- watch sent -> expired
select count(*) filter (where status = 'expired' and answered_at is null) as unanswered,
       count(*) filter (where status in ('quoted', 'declined', 'accepted')) as answered
  from public.panfilo_request_recipients where created_at > now() - interval '7 days';            -- the response rate
select status, count(*) from public.panfilo_quotes group by 1 order by 1;
select event, count(*) from public.panfilo_case_events where created_at > now() - interval '1 day' group by 1 order by 1;
select type, count(*) from public.notifications where type like 'panfilo\_%' and created_at > now() - interval '1 day' group by 1 order by 1;
select public.panfilo_housekeeping();   -- idempotent; the counts of one tick (DB_JOBS runs it every 5 minutes)
select count(*) from public.panfilo_member_blocks;
```

A page with no row in `panfilo_mode_settings` is on, with the defaults. Logs: `ai_tool_outcome` for
`find_case_specialists`, `request_specialist_quotes`, `get_quote_requests`, `withdraw_quote_request`,
`accept_specialist_quote`, `ask_quote_adjustment`; `panfilo_request_created`; `db_job_failed` with
`panfilo_housekeeping`.

## Staff by SQL

Remove a "no more requests from this member" block a specialist wrote (there is no screen for it):

```sql
delete from public.panfilo_member_blocks where business_id = '<page id>' and member_id = '<member id>';
```

Look a case up by its pseudonym (the trail is the proof; it has no text):

```sql
select r.ref, r.status, r.created_at, r.closed_at, e.event, e.actor_kind, e.facts, e.created_at
  from public.panfilo_requests r join public.panfilo_case_events e on e.request_id = r.id
 where r.ref = 'P-XXXXXX' order by e.id;
```

## Rollback

Order (the lead's decision, 2026-10-30):

1. The kill switch (one row, above). No new request; what is open expires by itself.
2. The previous frontend redeployed and verified on screen (the old `parseBookingItem` and
   `parseHubOverview` ignore extra keys).
3. The Worker: `wrangler rollback` to the previous version.
4. The SQL, LAST — or keep it: the new tables and functions are inert while the switch is closed, and
   the two rewritten readers only add keys. If `booking_items` and `hub_overview` must go back, as
   `postgres`, in one transaction:

```sql
-- 20261030105000 first: panfilo_quote_send gets its 20261030100000 body back before the helper it calls goes.
do $$ declare d jsonb; begin for d in select definition from public.panfilo_rollback_20261030105000 loop execute d #>> '{}'; end loop; end $$;
drop function if exists public.panfilo_time_fits_agenda(uuid, integer, timestamptz, timestamptz);
do $$ declare d jsonb; begin for d in select definition from public.panfilo_rollback_20261030 loop execute d #>> '{}'; end loop; end $$;
drop function if exists public.panfilo_adjustment_keep(uuid), public.panfilo_adjustment_ask(uuid, numeric, integer, boolean),
  public.panfilo_quote_accept(uuid, timestamptz, text), public.panfilo_quote_terms(uuid, timestamptz);
drop table if exists public.panfilo_rollback_20261030, public.panfilo_rollback_20261030105000;
delete from supabase_migrations.schema_migrations where version in ('20261030105000', '20261030104000', '20261030101000');
```

Only the review fixes, newest first (a fix that misfires is closed with the kill switch first; fixing
forward is the usual way):

- `20261031100000` (the translations): the Worker first (`wrangler rollback`: no more texts written),
  then the ROLLBACK in the file's header — the two readers come back from
  `panfilo_rollback_20261031100000`, the table (and every translation with it), the triggers and the
  three functions go, its row is deleted. The originals are untouched.
- `20261030105000` (the agenda test): the ROLLBACK in its header — the four bodies it replaced
  (`panfilo_quote_terms`, `panfilo_quote_accept`, `panfilo_adjustment_keep`, `panfilo_quote_send`) come
  back from `panfilo_rollback_20261030105000`, the helper and the table go, its row is deleted.
- `20261030104000` (no copies saved): run, as `postgres`, the `create or replace function` blocks with
  their `revoke` and `grant` lines of `panfilo_quote_terms`, `panfilo_quote_accept`,
  `panfilo_adjustment_ask` and `panfilo_adjustment_keep` from `20261030101000`, and of
  `panfilo_recipients_decline_open` from `20261030100000`; then
  `delete from supabase_migrations.schema_migrations where version = '20261030104000';`.

The phase-2 rollback (functions, tables, the `reports` column, the `panfilo_*` notifications) is in the
header of `20261030100000_panfilo_negotiation.sql`; run it only after the one above. Bookings already
made from proposals stay: they are ordinary bookings.

## Tests

- `supabase/tests/panfilo_mode.sql`, `panfilo_negotiation.sql`, `panfilo_accept.sql`, `panfilo_texts.sql`
  (disposable database, `run_platform_db_tests.sh`): the rules above, every migration applied twice, the
  refusal over a drifted `platform_settings_select` policy, `booking_items`, `hub_overview`,
  `panfilo_quote_terms` (`20261030105000`) or `panfilo_inbox_item` (`20261031100000`).
  `supabase/tests/panfilo_local_shim.sql` stands in for the live `reports` table.
- The PGlite runner (the lead's scratchpad `pgl/platform-suites.mjs`) runs the same files on a machine
  without psql; `pgl/panfilo-mutate.mjs` breaks one rule at a time and requires a suite to fail.
- `supabase/tests/panfilo_mode_authorization.mjs` and `panfilo_negotiation_authorization.mjs` (live,
  inside rolled-back transactions; `--with-migration <file>…` rehearses the files not yet applied, in
  order): who may read and change what, with real accounts.
