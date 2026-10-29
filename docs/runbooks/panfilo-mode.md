# Modo PANFILO.ai — operating the switch

Panfilo.ai will ask specialists, for a member, the price and length of a consultation for a case only
a person can handle. Phase 1 (migration `20261029100000_panfilo_mode.sql`) ships each specialist's own
switch and the platform's switch — closed. No member request exists yet.

## What lives where

| What | Where | Who writes it |
| --- | --- | --- |
| A page's choices (on by default, consultations, document reviews, 1–20 a week, a pause of up to 90 days) | `panfilo_mode_settings` (no row = the defaults) | the specialist, through `panfilo_mode_set` (Professional Hub › Panfilo.ai) |
| Every change, before and after | `panfilo_mode_events` (append-only: no update, delete or truncate, for anyone) | `panfilo_mode_set`; staff by SQL (below) |
| The platform switch and its audience | `platform_settings` key `panfilo_negotiation` (`bool_value`, `jsonb_value.audience`) | staff, by SQL |
| The pilot pages | `panfilo_pilot` | staff, by SQL |

All three tables are closed to every client role (row security on, no policy, no grant). Members cannot
read `panfilo_negotiation` either (the `platform_settings_select` policy hides it).

## The three states of the opening

| State | `bool_value` | `jsonb_value` | `panfilo_pilot` |
| --- | --- | --- | --- |
| Closed (today) | `false` | (ignored) | (ignored) |
| Pilot | `true` | `{"audience": "pilot"}` | the pilot's page ids |
| Open to all | `true` | `{"audience": "all"}` | (ignored) |

Unlike the video pilot, **an empty pilot is closed**, not open to all (the owner, 2026-10-25): a missing or
unknown audience counts as a pilot. `panfilo_negotiation_open(business)` is the only reader.

Before any opening: the 7-day notice to the specialists of active pages (the owner approves its text),
then the pilot the owner picks, then all. Legal-analysis requests go only to verified specialists.

## Opening the pilot (as `postgres`: SQL editor or Management API)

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

## Opening to all, and closing

```sql
-- Open to every page whose own switch is on:
update public.platform_settings set bool_value = true, jsonb_value = '{"audience": "all"}'::jsonb, updated_at = now()
 where key = 'panfilo_negotiation';

-- Close (the kill switch: nothing is rewritten, no setting is lost):
update public.platform_settings set bool_value = false, updated_at = now() where key = 'panfilo_negotiation';
```

## Checking

```sql
select bool_value, jsonb_value, updated_at from public.platform_settings where key = 'panfilo_negotiation';
select count(*) filter (where enabled) as on, count(*) filter (where not enabled) as off from public.panfilo_mode_settings;
select action, actor_kind, created_at from public.panfilo_mode_events order by id desc limit 20;
```

A page with no row in `panfilo_mode_settings` is on, with the defaults.

## Tests

- `supabase/tests/panfilo_mode.sql` (disposable database, `run_platform_db_tests.sh`): the rules above,
  the migration applied twice, and its refusal over a drifted `platform_settings_select` policy.
- `supabase/tests/panfilo_mode_authorization.mjs` (live, inside rolled-back transactions; `--with-migration
  <path>` rehearses an unapplied migration): who may read and change what.
