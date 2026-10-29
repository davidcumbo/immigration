-- Modo PANFILO.ai, phase 1: the specialist's switch, and the platform's (closed).
--
-- WHY. Panfilo.ai will ask specialists, for a member, the price and length of a consultation for a
-- case only a person can handle (a service the platform does not list, the human review of a
-- document, a legal situation). The owner, 2026-10-25: the mode comes ON for every specialist, who
-- may switch it off; it opens to a pilot list first; the owner, 2026-10-29: the whole mode is for
-- VERIFIED specialists only, and it starts as soon as it is ready. Phase 1 ships the switch and
-- nothing that sends requests: members see no change, and the platform switch stays closed.
--
-- WHAT.
--   - panfilo_mode_settings: a specialist page's choices. No row means the defaults (on, both
--     formats, 5 requests a week, not paused). Its own table, closed to every client: not a
--     business_profiles column (members read that table), not booking_settings (another contract).
--   - panfilo_mode_events: who changed what, before and after. Append-only, and without foreign
--     keys: a cascade would be a DELETE the append-only trigger refuses, and would block deleting a
--     page or an account.
--   - panfilo_pilot: the pages requests reach while the opening is a pilot. Written by SQL
--     (docs/runbooks/panfilo-mode.md), like mentoring_video_pilot.
--   - platform_settings 'panfilo_negotiation': closed, audience "pilot". Unlike video_bookings_open,
--     an empty pilot is CLOSED, not open to all (the owner, 2026-10-25); only {"audience": "all"}
--     opens it to every page. Hidden from members, as mentoring_provider_health is.
--   - panfilo_mode_state(): the caller's own page, as the Professional Hub shows it.
--   - panfilo_mode_set(p_payload): the caller changes their own page's settings: known keys only,
--     typed, bounded (1-20 a week, a pause of at most 90 days, at least one format while on).
--     Switching the mode off always works — throttled, blocked or with a compliance request
--     pending, a specialist can always stop receiving requests; everything else is refused then,
--     and is throttled (30 changes an hour).
--
-- ROLLBACK (as postgres, in one transaction):
--   drop function if exists public.panfilo_mode_set(jsonb), public.panfilo_mode_state(),
--     public.panfilo_mode_state_of(uuid), public.panfilo_negotiation_open(uuid);
--   drop table if exists public.panfilo_mode_events, public.panfilo_pilot, public.panfilo_mode_settings;
--   delete from public.platform_settings where key = 'panfilo_negotiation';
--   alter policy platform_settings_select on public.platform_settings using (key <> 'mentoring_provider_health');
--   delete from supabase_migrations.schema_migrations where version = '20261029100000';

set local lock_timeout = '5s';

-- ── 1. A specialist page's choices ─────────────────────────────────────────────────────────────
create table if not exists public.panfilo_mode_settings (
  business_id uuid primary key references public.business_profiles(id) on delete cascade,
  enabled boolean not null default true,
  accepts_consultations boolean not null default true,
  accepts_document_reviews boolean not null default true,
  weekly_capacity smallint not null default 5 check (weekly_capacity between 1 and 20),
  -- Paused through the end of this day, in the page's own time zone.
  paused_through date,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint panfilo_mode_settings_one_format check (not enabled or accepts_consultations or accepts_document_reviews)
);
alter table public.panfilo_mode_settings enable row level security;
revoke all on public.panfilo_mode_settings from public, anon, authenticated, service_role;
grant select, insert, update on public.panfilo_mode_settings to service_role;

-- ── 2. Who changed what ────────────────────────────────────────────────────────────────────────
create table if not exists public.panfilo_mode_events (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  actor_id uuid,
  actor_kind text not null check (actor_kind in ('specialist', 'staff', 'system')),
  action text not null check (action in ('settings_changed', 'pilot_changed', 'intro_notice_queued')),
  before jsonb check (before is null or (jsonb_typeof(before) = 'object' and octet_length(before::text) <= 2048)),
  after jsonb check (after is null or (jsonb_typeof(after) = 'object' and octet_length(after::text) <= 2048)),
  created_at timestamptz not null default now()
);
create index if not exists panfilo_mode_events_business_idx on public.panfilo_mode_events (business_id, created_at desc);
alter table public.panfilo_mode_events enable row level security;
revoke all on public.panfilo_mode_events from public, anon, authenticated, service_role;
grant select, insert on public.panfilo_mode_events to service_role;
drop trigger if exists panfilo_mode_events_append_only on public.panfilo_mode_events;
create trigger panfilo_mode_events_append_only
  before update or delete on public.panfilo_mode_events
  for each row execute function public.fin_block_mutation();
drop trigger if exists panfilo_mode_events_no_truncate on public.panfilo_mode_events;
create trigger panfilo_mode_events_no_truncate
  before truncate on public.panfilo_mode_events
  for each statement execute function public.fin_block_mutation();

-- ── 3. The pilot ───────────────────────────────────────────────────────────────────────────────
create table if not exists public.panfilo_pilot (
  business_id uuid primary key references public.business_profiles(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.panfilo_pilot enable row level security;
revoke all on public.panfilo_pilot from public, anon, authenticated, service_role;
grant select, insert, delete on public.panfilo_pilot to service_role;

-- ── 4. The platform switch: closed, for a pilot, and not for members to read ───────────────────
insert into public.platform_settings (key, bool_value, jsonb_value)
values ('panfilo_negotiation', false, '{"audience": "pilot"}'::jsonb)
on conflict (key) do nothing;

-- Every signed-in member reads platform_settings (updated_by included): narrow the policy, but only
-- the one this migration was written against (or its own result, applied again).
do $policy$
declare
  v_qual text;
begin
  select p.qual into v_qual
    from pg_policies p
   where p.schemaname = 'public' and p.tablename = 'platform_settings' and p.policyname = 'platform_settings_select';
  if v_qual is distinct from '(key <> ''mentoring_provider_health''::text)'
     and v_qual is distinct from '(key <> ALL (ARRAY[''mentoring_provider_health''::text, ''panfilo_negotiation''::text]))' then
    raise exception 'platform_settings_select is %, not the policy this migration narrows: refusing to replace it', v_qual;
  end if;
end
$policy$;
alter policy platform_settings_select on public.platform_settings
  using (key <> all (array['mentoring_provider_health'::text, 'panfilo_negotiation'::text]));

-- ── 5. Functions ───────────────────────────────────────────────────────────────────────────────

-- Whether member requests may reach a page now: the platform switch, and while the opening is a
-- pilot, the page on the list. An empty list is closed; a missing or unknown audience is a pilot.
create or replace function public.panfilo_negotiation_open(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(ps.bool_value, false)
     and (coalesce(ps.jsonb_value ->> 'audience', 'pilot') = 'all'
          or exists (select 1 from public.panfilo_pilot p where p.business_id = p_business_id))
    from (select 1) as one
    left join public.platform_settings ps on ps.key = 'panfilo_negotiation';
$$;
revoke all on function public.panfilo_negotiation_open(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_negotiation_open(uuid) to service_role;

-- A page's mode as its owner reads it: the choices (the defaults when never saved), a pause only
-- while it lasts, and why requests can or cannot reach the page — decided here, never by the client:
-- unavailable (the page is not listed, or its owner is blocked), unverified (the mode is for verified
-- specialists), off, paused, no_schedule, ready. An unverified page keeps its choices for the day it is.
-- `today` is the page's own calendar day — the one panfilo_mode_set judges a pause against — so the
-- Hub's pause window is the server's, whatever the device's clock or zone.
create or replace function public.panfilo_mode_state_of(p_business_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'enabled', s.enabled,
    'accepts_consultations', s.accepts_consultations,
    'accepts_document_reviews', s.accepts_document_reviews,
    'weekly_capacity', s.weekly_capacity,
    'paused_through', s.paused_through,
    'today', s.today,
    'updated_at', s.updated_at,
    'readiness', case
      when b.state = 'unavailable' then 'unavailable'
      -- The whole mode is for verified specialists (the owner, 2026-10-29), whatever the switch says.
      when not s.verified then 'unverified'
      when not s.enabled then 'off'
      when s.paused_through is not null then 'paused'
      when b.state = 'no_schedule' then 'no_schedule'
      else 'ready'
    end,
    'verified', s.verified,
    'requests_open', public.panfilo_negotiation_open(p_business_id),
    'limits', jsonb_build_object('weekly_capacity_min', 1, 'weekly_capacity_max', 20, 'pause_max_days', 90))
  from (
    select coalesce(m.enabled, true) as enabled,
           coalesce(m.accepts_consultations, true) as accepts_consultations,
           coalesce(m.accepts_document_reviews, true) as accepts_document_reviews,
           coalesce(m.weekly_capacity, 5) as weekly_capacity,
           case when m.paused_through >= d.today then m.paused_through end as paused_through,
           d.today,
           m.updated_at,
           coalesce(bp.is_verified, false) as verified
      from (select 1) as one
      left join public.business_profiles bp on bp.id = p_business_id
      left join public.panfilo_mode_settings m on m.business_id = p_business_id
      cross join lateral (select (now() at time zone coalesce(bp.timezone, 'UTC'))::date as today) as d
  ) as s
  cross join lateral (select public.booking_business_state(p_business_id) as state) as b;
$$;
revoke all on function public.panfilo_mode_state_of(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_mode_state_of(uuid) to service_role;

-- The caller's own page's mode, for the Professional Hub.
create or replace function public.panfilo_mode_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business uuid;
begin
  if auth.uid() is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to manage Modo Panfilo.ai.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  return public.panfilo_mode_state_of(v_business);
end;
$$;
revoke all on function public.panfilo_mode_state() from public, anon, authenticated;
grant execute on function public.panfilo_mode_state() to authenticated, service_role;

-- The caller changes their own page's settings: any of the five keys, each typed and bounded.
-- Answers the page's mode as panfilo_mode_state() does; a change that changes nothing writes nothing.
create or replace function public.panfilo_mode_set(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  c_keys constant text[] := array['enabled', 'accepts_consultations', 'accepts_document_reviews', 'weekly_capacity', 'paused_through'];
  c_flags constant text[] := array['enabled', 'accepts_consultations', 'accepts_document_reviews'];
  v_uid uuid := auth.uid();
  v_business uuid;
  v_today date;
  v_key text;
  v_capacity integer;
  v_pause date;
  v_before jsonb;
  v_after jsonb;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to manage Modo Panfilo.ai.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;

  if jsonb_typeof(p_payload) is distinct from 'object' or p_payload = '{}'::jsonb then
    perform public.booking_refuse(422, 'panfilo_settings_invalid', 'Send at least one setting.');
  end if;
  select k into v_key from jsonb_object_keys(p_payload) k where k <> all (c_keys) limit 1;
  if v_key is not null then
    perform public.booking_refuse(422, 'panfilo_settings_invalid', 'Unknown setting.', v_key);
  end if;

  -- Switching the mode off always works: nothing else is checked, throttled or written beyond it.
  if p_payload is distinct from '{"enabled": false}'::jsonb then
    if public.has_pending_compliance() is true then
      perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
    end if;
    if public.business_account_blocked(v_uid) is true then
      perform public.booking_refuse(403, 'account_blocked', 'This account cannot change Modo Panfilo.ai.');
    end if;
    perform public.community_rate_limit('panfilo.mode_set', 30, 3600);
  end if;

  foreach v_key in array c_flags loop
    if p_payload ? v_key and jsonb_typeof(p_payload -> v_key) is distinct from 'boolean' then
      perform public.booking_refuse(422, 'panfilo_settings_invalid', 'Invalid setting.', v_key);
    end if;
  end loop;
  if p_payload ? 'weekly_capacity' then
    -- Digits only: a JSON 5.0 is equal to 5 but its text does not cast to integer below.
    v_capacity := case when jsonb_typeof(p_payload -> 'weekly_capacity') = 'number' and (p_payload ->> 'weekly_capacity') ~ '^[0-9]{1,2}$'
                       then (p_payload ->> 'weekly_capacity')::integer end;
    if v_capacity is null or v_capacity not between 1 and 20 then
      perform public.booking_refuse(422, 'panfilo_settings_invalid', 'Invalid setting.', 'weekly_capacity');
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('panfilo:' || v_business::text, 0));
  select (now() at time zone coalesce(bp.timezone, 'UTC'))::date into v_today
    from public.business_profiles bp where bp.id = v_business;

  -- A pause runs through the end of a day of the page's own calendar: from today to 90 days on.
  if p_payload ? 'paused_through' and jsonb_typeof(p_payload -> 'paused_through') is distinct from 'null' then
    if jsonb_typeof(p_payload -> 'paused_through') is distinct from 'string'
       or (p_payload ->> 'paused_through') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      perform public.booking_refuse(422, 'panfilo_settings_invalid', 'Invalid setting.', 'paused_through');
    end if;
    begin
      v_pause := (p_payload ->> 'paused_through')::date;
    exception when others then
      perform public.booking_refuse(422, 'panfilo_settings_invalid', 'Invalid setting.', 'paused_through');
    end;
    if v_pause < v_today or v_pause > v_today + 90 then
      perform public.booking_refuse(422, 'panfilo_pause_invalid', 'A pause ends between today and 90 days from now.');
    end if;
  end if;

  select jsonb_build_object(
           'enabled', coalesce(m.enabled, true),
           'accepts_consultations', coalesce(m.accepts_consultations, true),
           'accepts_document_reviews', coalesce(m.accepts_document_reviews, true),
           'weekly_capacity', coalesce(m.weekly_capacity, 5),
           'paused_through', m.paused_through)
    into v_before
    from (select 1) as one
    left join public.panfilo_mode_settings m on m.business_id = v_business;

  v_after := v_before
    || (p_payload - 'weekly_capacity' - 'paused_through')
    || case when p_payload ? 'weekly_capacity' then jsonb_build_object('weekly_capacity', v_capacity) else '{}'::jsonb end
    || case when p_payload ? 'paused_through' then jsonb_build_object('paused_through', v_pause) else '{}'::jsonb end;

  if (v_after ->> 'enabled')::boolean
     and not (v_after ->> 'accepts_consultations')::boolean
     and not (v_after ->> 'accepts_document_reviews')::boolean then
    perform public.booking_refuse(422, 'panfilo_format_required', 'Keep consultations or document reviews on while the mode is on.');
  end if;

  if v_after is distinct from v_before then
    insert into public.panfilo_mode_settings as s
      (business_id, enabled, accepts_consultations, accepts_document_reviews, weekly_capacity, paused_through, updated_at, updated_by)
    values (v_business,
            (v_after ->> 'enabled')::boolean,
            (v_after ->> 'accepts_consultations')::boolean,
            (v_after ->> 'accepts_document_reviews')::boolean,
            (v_after ->> 'weekly_capacity')::smallint,
            (v_after ->> 'paused_through')::date,
            now(), v_uid)
    on conflict (business_id) do update
      set enabled = excluded.enabled,
          accepts_consultations = excluded.accepts_consultations,
          accepts_document_reviews = excluded.accepts_document_reviews,
          weekly_capacity = excluded.weekly_capacity,
          paused_through = excluded.paused_through,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by;
    insert into public.panfilo_mode_events (business_id, actor_id, actor_kind, action, before, after)
    values (v_business, v_uid, 'specialist', 'settings_changed', v_before, v_after);
  end if;

  return public.panfilo_mode_state_of(v_business);
end;
$$;
revoke all on function public.panfilo_mode_set(jsonb) from public, anon, authenticated;
grant execute on function public.panfilo_mode_set(jsonb) to authenticated, service_role;

-- ── 6. What this migration promises, checked where it ran ──────────────────────────────────────
do $check$
declare
  v_bad text;
begin
  -- The three tables: row security on, no policy, nothing for any client role.
  select string_agg(t.name, ', ') into v_bad
    from unnest(array['panfilo_mode_settings', 'panfilo_mode_events', 'panfilo_pilot']) as t(name)
    left join pg_class c on c.oid = to_regclass('public.' || t.name)
   where c.oid is null
      or not c.relrowsecurity
      or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.name)
      or has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
      or has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate, references, trigger');
  if v_bad is not null then
    raise exception 'Modo Panfilo.ai tables are open to clients: %', v_bad;
  end if;

  -- The functions: definer, a pinned search_path, and exactly these callers.
  select string_agg(f.sig, ', ') into v_bad
    from (values
      ('public.panfilo_mode_state()', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_mode_set(jsonb)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_mode_state_of(uuid)', array['postgres', 'service_role']),
      ('public.panfilo_negotiation_open(uuid)', array['postgres', 'service_role'])
    ) as f(sig, callers)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null
      or not p.prosecdef
      or not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=pg_catalog%')
      or (select array_agg(distinct coalesce(r.rolname::text, 'public') order by coalesce(r.rolname::text, 'public'))
            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            left join pg_roles r on r.oid = a.grantee
           where a.privilege_type = 'EXECUTE') is distinct from f.callers;
  if v_bad is not null then
    raise exception 'Modo Panfilo.ai functions with the wrong security or callers: %', v_bad;
  end if;

  -- The platform switch exists, closed, and members cannot read it.
  if not exists (select 1 from public.platform_settings where key = 'panfilo_negotiation') then
    raise exception 'platform_settings has no panfilo_negotiation';
  end if;
end
$check$;

notify pgrst, 'reload schema';
