-- Services and scheduling v2: a service is a bookable product with a session length, a price in
-- an ISO currency (or free), its own confirmation mode and an optional face-to-face mode (the
-- HIMMIH video call); all the services of a specialist book against ONE weekly schedule; a
-- booking is an absolute interval that a pending request already holds; and every write goes
-- through SECURITY DEFINER functions. Specification: services and scheduling v2, sections 1.0-1.12.
--
-- WHY AN ABSOLUTE INTERVAL. A booking was a naive (booking_date, booking_time) pair and "taken"
-- meant one confirmed row per (service, day, hour): two services of one specialist could be
-- booked on top of each other, a pending request held nothing, and every reader guessed the zone.
-- Now starts_at and ends_at are instants, busy_until adds the buffer the specialist asked for,
-- and ONE exclusion constraint (bookings_no_overlap) makes overlapping open bookings of a business
-- impossible, whoever writes them. booking_date and booking_time stay, derived by trigger, until a
-- follow-up migration drops them once no cached bundle reads them (expand now, contract later).
--
-- WHY RPC-ONLY WRITES. The browser loses INSERT, UPDATE and DELETE on services and bookings. Slot
-- membership, the per-customer caps, the modes, moderation and the state machine live in the
-- functions below and in two triggers that hold for SECURITY DEFINER callers too. RLS stays for
-- reads. A notification is written by the database in the recipient's language, set-based.
--
-- ORDER. Production applies this file and 20261017131000 in ONE transaction; CI applies this file
-- statement by statement under autocommit. So nothing relies on session state set by an earlier
-- statement, and nothing suppresses notifications: the triggers that would fire on the backfill
-- are created only after it (step 8). The numbered steps are the specification's binding order.
--
-- PRIVILEGES. This project grants EXECUTE on every new function to authenticated by default, so
-- each new function is followed by its own REVOKE and then exactly its grants: client functions
-- {postgres, authenticated, service_role}, service-role and internal ones {postgres,
-- service_role}. A function rewritten in place keeps its live mode, volatility, search_path and
-- privileges (CREATE OR REPLACE with the identical signature keeps the ACL), so it carries no
-- REVOKE or GRANT here. Gates are null-safe: `is distinct from true`, never `not x`.

-- ---------------------------------------------------------------------------
-- 1. A lock wait aborts the release instead of queueing every reader of services and bookings
--    behind ALTER TABLE's ACCESS EXCLUSIVE lock: retry later. (No-ops under CI autocommit.)
-- ---------------------------------------------------------------------------
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- ---------------------------------------------------------------------------
-- 2. The triggers whose rules move into the functions below, dropped before anything writes a row.
-- ---------------------------------------------------------------------------
drop trigger trg_notify_owner_pending_booking on public.bookings;
drop trigger bookings_guard_insert on public.bookings;
drop trigger bookings_guard_update on public.bookings;
drop trigger enforce_service_moderation_trg on public.services;

-- ---------------------------------------------------------------------------
-- 3. Shape: the extension, the new columns, the new tables (closed from the start), the video
--    switch, the pure helpers and the refusal helper.
-- ---------------------------------------------------------------------------
create extension if not exists btree_gist with schema extensions;

-- currency held free-text labels ('Kwanza', 'Dólar'); it becomes an ISO code (step 4) with a
-- foreign key (step 7). The legacy duration text stays for its readers and becomes derived.
alter table public.services
  alter column currency type text,
  add column session_minutes integer not null default 60,
  add column turnaround_value smallint,
  add column turnaround_unit text,
  add column confirmation text not null default 'manual'
    constraint services_confirmation_check check (confirmation in ('manual', 'auto')),
  add column video_mode text not null default 'off'
    constraint services_video_mode_check check (video_mode in ('off', 'optional', 'only')),
  add column paused boolean not null default false,
  add column archived_at timestamptz,
  add column updated_at timestamptz not null default now();

comment on column public.services.video_mode is
  'Face-to-face mode: off (no video call), optional (the customer chooses), only (every booking is a HIMMIH video call).';
comment on column public.services.duration is
  'Derived from session_minutes by services_derive_duration, for legacy readers only.';

-- The snapshots a booking keeps of what was agreed (price, currency, length), the zones it was
-- offered and seen in, and who closed it and why. NOT NULL and the checks on backfilled values
-- come in step 7.
alter table public.bookings
  add column starts_at timestamptz,
  add column ends_at timestamptz,
  add column busy_until timestamptz,
  add column time_zone text,
  add column customer_time_zone text,
  add column zone_assumed boolean not null default false,
  add column duration_minutes integer,
  add column mode text not null default 'standard'
    constraint bookings_mode_check check (mode in ('standard', 'video')),
  add column price numeric,
  add column currency text,
  add column decision_reason text,
  add column cancelled_by text,
  add column cancel_reason text,
  add column cancelled_at timestamptz,
  add column decided_at timestamptz,
  add column updated_at timestamptz not null default now();

comment on column public.bookings.zone_assumed is
  'True only for legacy rows whose business had no time zone: the agreed wall clock was read as UTC. '
  'The first availability_save of the business re-anchors them to its zone.';
comment on column public.bookings.cancel_reason is
  'Free text from the party that cancelled, or the system codes expired / specialist_unavailable.';

-- One row per business; a missing row means the defaults (booking_settings_of).
create table public.booking_settings (
  business_id uuid primary key references public.business_profiles(id) on delete cascade,
  min_notice_minutes integer not null default 240 check (min_notice_minutes between 0 and 10080),
  max_advance_days integer not null default 90 check (max_advance_days between 1 and 365),
  buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 120 and buffer_minutes % 5 = 0),
  slot_step_minutes integer not null default 30 check (slot_step_minutes in (15, 30, 60)),
  updated_at timestamptz not null default now()
);
alter table public.booking_settings enable row level security;
revoke all on public.booking_settings from anon, authenticated;

-- The specialist's ONE weekly schedule: every service books against it. Minutes are multiples
-- of 15, as the editor offers them, so every stored rule can be shown.
create table public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_minute smallint not null check (start_minute between 0 and 1425 and start_minute % 15 = 0),
  end_minute smallint not null check (end_minute between 15 and 1440 and end_minute % 15 = 0),
  constraint availability_rules_order_check check (end_minute > start_minute),
  constraint availability_rules_no_overlap exclude using gist
    (business_id with =, weekday with =, int4range(start_minute, end_minute) with &&)
);
create index availability_rules_business_idx on public.availability_rules (business_id);
alter table public.availability_rules enable row level security;
revoke all on public.availability_rules from anon, authenticated;

-- Days off: whole days in the business's local calendar.
create table public.availability_time_off (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  note text check (char_length(note) <= 120),
  created_at timestamptz not null default now(),
  constraint availability_time_off_range_check check (ends_on >= starts_on and ends_on - starts_on <= 366)
);
create index availability_time_off_business_idx on public.availability_time_off (business_id, ends_on);
alter table public.availability_time_off enable row level security;
revoke all on public.availability_time_off from anon, authenticated;

-- The customer's note lives apart from bookings, which every member reads through select('*'):
-- only booking_item, returned to the two parties, ever reads it.
create table public.booking_notes (
  booking_id uuid primary key references public.bookings(id) on delete cascade,
  customer_note text not null check (char_length(customer_note) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table public.booking_notes enable row level security;
revoke all on public.booking_notes from anon, authenticated;

-- The database mirror of the Worker's MENTORING_VIDEO switch (video_bookings_open): off = the key
-- false; pilot = the key true and exactly the pilot businesses here; on = the key true and this
-- table empty. Open the Worker first and the database second; close in the opposite order.
create table public.mentoring_video_pilot (
  business_id uuid primary key references public.business_profiles(id) on delete cascade
);
alter table public.mentoring_video_pilot enable row level security;
revoke all on public.mentoring_video_pilot from anon, authenticated;

insert into public.platform_settings (key, bool_value) values ('mentoring_video_bookings', false)
on conflict (key) do nothing;

-- Pure helpers: LANGUAGE sql, SECURITY INVOKER and no SET clause, so the planner can inline them
-- into RLS policies and INVOKER readers; every reference is schema-qualified instead.

-- The only HTML sink is the e-mail dispatcher: it escapes what it interpolates with this.
create function public.html_escape(p text)
returns text
language sql
immutable
as $$
  select pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
           p, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;')
$$;
revoke all on function public.html_escape(text) from public, anon, authenticated;
grant execute on function public.html_escape(text) to service_role;

-- The rule of enforce_platform_text_safety, character class copied from it, so an RPC can refuse
-- a field with that field's hint before the trigger (which stays as the backstop) would answer a
-- bare 22023. NULL is clean: whether a field may be absent is the field's own rule.
create function public.text_is_clean(p text)
returns boolean
language sql
immutable
as $$
  select p is null
      or (pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(p, E'\n', ''), E'\r', ''), E'\t', '') !~ '[[:cntrl:]]'
          and p !~ U&'[\061C\200E\200F\202A-\202E\2066-\2069]')
$$;
revoke all on function public.text_is_clean(text) from public, anon, authenticated;
grant execute on function public.text_is_clean(text) to service_role;

-- Visibility, defined once. Every reader that decides what the public sees states both predicates
-- itself, never RLS alone: the owner, admin and staff branches of RLS add rows.
create function public.service_is_listed(p_status text, p_paused boolean, p_archived_at timestamptz)
returns boolean
language sql
immutable
as $$
  select coalesce(p_status = 'active' and p_paused = false and p_archived_at is null, false)
$$;
revoke all on function public.service_is_listed(text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.service_is_listed(text, boolean, timestamptz) to authenticated, service_role;

create function public.business_is_listed(p_status text, p_deactivated_until timestamptz)
returns boolean
language sql
stable
as $$
  select coalesce(p_status = 'active' and (p_deactivated_until is null or p_deactivated_until < pg_catalog.now()), false)
$$;
revoke all on function public.business_is_listed(text, timestamptz) from public, anon, authenticated;
grant execute on function public.business_is_listed(text, timestamptz) to authenticated, service_role;

-- The zones every client can format: the canonical region names (and UTC) the database knows,
-- read from pg_timezone_names ONCE, here — that view re-reads every zone file on each query, and
-- booking_create checks a zone on every call. The posix/ copies, Factory and the legacy aliases
-- (US/Eastern, Cuba, …) are left out, because Intl throws on several of them. Reference data:
-- members may read it (validate_business_timezone runs as the writer); nobody writes it.
create table public.time_zone_names (
  name text primary key
);
insert into public.time_zone_names (name)
select z.name
  from pg_catalog.pg_timezone_names z
 where z.name = 'UTC'
    or z.name ~ '^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)/[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)?$';
alter table public.time_zone_names enable row level security;
revoke all on public.time_zone_names from anon, authenticated;
grant select on public.time_zone_names to authenticated, service_role;
create policy time_zone_names_select on public.time_zone_names for select to authenticated using (true);

-- A zone every client can format: one primary-key lookup. validate_business_timezone runs as the
-- writer, hence the grant.
create function public.is_supported_time_zone(p_time_zone text)
returns boolean
language sql
stable
as $$
  select p_time_zone is not null
     and exists (select 1 from public.time_zone_names z where z.name = p_time_zone)
$$;
revoke all on function public.is_supported_time_zone(text) from public, anon, authenticated;
grant execute on function public.is_supported_time_zone(text) to authenticated, service_role;

-- Every refusal of this feature: SQLSTATE 'PGRST' becomes HTTP p_status, and supabase-js exposes
-- code (the status as text), hint (the stable identifier the client translates) and details (a
-- plain string, omitted when NULL). Dropped and created, never replaced: CREATE OR REPLACE with
-- the extra parameter would add an overload and make every 3-argument call ambiguous. Live mode
-- (SECURITY INVOKER), search_path and privileges kept.
drop function public.booking_refuse(integer, text, text);
create function public.booking_refuse(p_status integer, p_hint text, p_message text, p_details text default null)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise sqlstate 'PGRST' using
    message = (jsonb_build_object('code', p_status::text, 'message', p_message, 'hint', p_hint)
               || case when p_details is null then '{}'::jsonb else jsonb_build_object('details', p_details) end)::text,
    detail  = json_build_object('status', p_status, 'headers', json_build_object())::text;
end;
$$;
revoke all on function public.booking_refuse(integer, text, text, text) from public, anon, authenticated;
grant execute on function public.booking_refuse(integer, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Services backfill, in one statement: ISO currency, session length or turnaround parsed from
--    the legacy duration text, trimmed description, and the derived duration.
-- ---------------------------------------------------------------------------
-- The duration text is ONE number and ONE unit word (pt/en/fr/es): minutes or hours give the
-- session length, snapped to the nearest allowed length (the shorter on a tie); days, weeks or
-- months are a turnaround and the session stays 60 minutes; anything else keeps the defaults.
update public.services s
   set currency = case when x.price > 0 then x.code end,
       price = x.price,
       description = coalesce(btrim(s.description), ''),
       session_minutes = x.session_minutes,
       turnaround_value = x.turnaround_value,
       turnaround_unit = x.turnaround_unit,
       duration = x.session_minutes || ' min'
  from (
    select sv.id,
           coalesce(sv.price, 0) as price,
           c.code,
           case when u.minutes is null then 60
                else (select o from unnest(array[15, 30, 45, 60, 75, 90, 120, 150, 180, 240]) o
                       order by abs(o - u.minutes), o limit 1)
           end as session_minutes,
           case when t.ok then p.amount::smallint end as turnaround_value,
           case when t.ok then u.unit end as turnaround_unit
      from public.services sv
      left join lateral (
        select m.code
          from (values ('kwanza', 'AOA'), ('euro', 'EUR'), ('dólar', 'USD'), ('dollar', 'USD'), ('dolar', 'USD'),
                       ('real', 'BRL'), ('meticais', 'MZN'), ('metical', 'MZN'), ('escudo', 'CVE')) as m(label, code)
         where m.label = lower(btrim(sv.currency))
      ) c on true
      cross join lateral (
        select replace(r.m[1], ',', '.')::numeric as amount, r.m[2] as word
          from (select regexp_match(lower(btrim(coalesce(sv.duration, ''))), '^(\d+(?:[.,]\d+)?)\s*([[:alpha:]]+)\.?$') as m) r
      ) p
      cross join lateral (
        select case
                 when p.word in ('m', 'mn', 'min', 'mins', 'minuto', 'minutos', 'minute', 'minutes') then p.amount
                 when p.word in ('h', 'hr', 'hrs', 'hora', 'horas', 'hour', 'hours', 'heure', 'heures') then p.amount * 60
               end as minutes,
               case
                 when p.word in ('d', 'dia', 'dias', 'día', 'días', 'day', 'days', 'jour', 'jours') then 'days'
                 when p.word in ('semana', 'semanas', 'week', 'weeks', 'semaine', 'semaines') then 'weeks'
                 when p.word in ('mes', 'meses', 'month', 'months', 'mois') then 'months'
               end as unit
      ) u
      cross join lateral (
        select u.unit is not null and p.amount between 1 and 365 and p.amount = trunc(p.amount) as ok
      ) t
  ) x
 where x.id = s.id;

-- A priced service whose currency label maps to no ISO code would lose its price meaning: stop.
do $$
declare
  v_ids text;
begin
  select string_agg(s.id::text, ', ' order by s.id) into v_ids
    from public.services s
   where s.price > 0 and s.currency is null;
  if v_ids is not null then
    raise exception 'services_scheduling_v2: priced services whose currency label maps to no ISO code: %', v_ids;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Availability seed: the weekly schedule each business offered through its services' legacy
--    days and hours (no hours = the old default 09-11 and 14-17), each whole hour h becoming
--    [h, h + 1), contiguous hours merged. No time zone is guessed: a business without one stays
--    unbookable until its specialist sets it (scheduling_setup, step 11).
-- ---------------------------------------------------------------------------
insert into public.availability_rules (business_id, weekday, start_minute, end_minute)
with hours as (
  select distinct s.business_id, d.weekday, h.hour
    from public.services s
    cross join lateral (
      select case lower(left(btrim(x), 3))
               when 'mon' then 1 when 'tue' then 2 when 'wed' then 3 when 'thu' then 4
               when 'fri' then 5 when 'sat' then 6 when 'sun' then 7
             end as weekday
        from unnest(s.available_days) as x
    ) d
    cross join lateral (
      select split_part(btrim(y), ':', 1)::integer as hour
        from unnest(coalesce(nullif(s.available_hours, '{}'::text[]),
                             array['09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00'])) as y
       where btrim(y) ~ '^([01]?[0-9]|2[0-3]):00'
    ) h
   where s.business_id is not null and d.weekday is not null
),
runs as (
  select business_id, weekday, hour,
         hour - row_number() over (partition by business_id, weekday order by hour) as run
    from hours
)
select business_id, weekday, min(hour) * 60, (max(hour) + 1) * 60
  from runs
 group by business_id, weekday, run;

-- ---------------------------------------------------------------------------
-- 6. Bookings backfill. A business without a zone gets the agreed wall clock read as UTC and
--    zone_assumed, a placeholder the first availability_save re-anchors, never a guess. Legacy
--    decided rows take created_at as decided_at: the moment was never recorded, and without one the
--    reminder lead-time rule would never remind the future approved ones. Then what housekeeping
--    would have done: expire past requests, complete past appointments. No trigger fires yet.
-- ---------------------------------------------------------------------------
update public.bookings b
   set time_zone = x.zone,
       zone_assumed = x.zone_assumed,
       starts_at = x.starts_at,
       duration_minutes = x.minutes,
       ends_at = x.starts_at + make_interval(mins => x.minutes),
       busy_until = x.starts_at + make_interval(mins => x.minutes),
       price = x.price,
       currency = x.currency,
       decided_at = case when b.status in ('approved', 'rejected', 'completed') then b.created_at end
  from (
    select bk.id,
           coalesce(bp.timezone, 'UTC') as zone,
           bp.timezone is null as zone_assumed,
           (bk.booking_date + bk.booking_time) at time zone coalesce(bp.timezone, 'UTC') as starts_at,
           coalesce(s.session_minutes, 60) as minutes,
           s.price,
           s.currency
      from public.bookings bk
      join public.business_profiles bp on bp.id = bk.business_id
      left join public.services s on s.id = bk.service_id
  ) x
 where x.id = b.id;

update public.bookings
   set status = 'cancelled', cancelled_by = 'system', cancel_reason = 'expired', cancelled_at = now()
 where status = 'pending' and starts_at <= now();

update public.bookings
   set status = 'completed'
 where status = 'approved' and ends_at + interval '30 minutes' <= now();

-- ---------------------------------------------------------------------------
-- 7. Constraints the backfilled data now satisfies, indexes, and the legacy objects' removal.
-- ---------------------------------------------------------------------------
-- Name what would break the exclusion constraint, instead of its bare 23P01.
do $$
declare
  v_pairs text;
begin
  select string_agg(a.id || ' / ' || b.id, ', ') into v_pairs
    from public.bookings a
    join public.bookings b on b.business_id = a.business_id and b.id > a.id
   where a.status in ('pending', 'approved') and b.status in ('pending', 'approved')
     and tstzrange(a.starts_at, a.busy_until, '[)') && tstzrange(b.starts_at, b.busy_until, '[)');
  if v_pairs is not null then
    raise exception 'services_scheduling_v2: open bookings of one business overlap: %', v_pairs;
  end if;
end;
$$;

-- Free is price 0 and nothing else; a price carries its currency and no more decimals than 2
-- (service_save also applies the currency's own minor units).
alter table public.services
  alter column price set default 0,
  alter column price set not null,
  alter column description set default '',
  alter column description set not null,
  add constraint services_session_minutes_check check (session_minutes in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240)),
  add constraint services_turnaround_unit_check check (turnaround_unit in ('days', 'weeks', 'months')),
  add constraint services_turnaround_pair_check check ((turnaround_value is null) = (turnaround_unit is null)),
  add constraint services_turnaround_value_check check (turnaround_value is null or turnaround_value between 1 and 365),
  add constraint services_price_check check (price >= 0 and price < 1e10 and price = round(price, 2)),
  add constraint services_price_currency_check check ((price = 0) = (currency is null)),
  add constraint services_currency_fkey foreign key (currency) references public.financial_currencies(code);

-- A pending request holds its slot: the exclusion covers pending and approved alike, over the
-- interval plus the buffer, across every service of the business.
alter table public.bookings
  alter column starts_at set not null,
  alter column ends_at set not null,
  alter column busy_until set not null,
  alter column time_zone set not null,
  alter column duration_minutes set not null,
  add constraint bookings_window_check check (ends_at > starts_at and busy_until >= ends_at),
  add constraint bookings_duration_check check (duration_minutes between 15 and 240),
  add constraint bookings_currency_check check (currency ~ '^[A-Z]{3}$'),
  add constraint bookings_decision_reason_check check (char_length(decision_reason) <= 300),
  add constraint bookings_cancelled_by_check check (cancelled_by in ('customer', 'specialist', 'system')),
  add constraint bookings_cancel_reason_check check (char_length(cancel_reason) <= 300),
  add constraint bookings_no_overlap exclude using gist
    (business_id with =, tstzrange(starts_at, busy_until, '[)') with &&)
    where (status in ('pending', 'approved'));

-- Sessions can now be four hours long.
alter table public.mentoring_sessions
  drop constraint mentoring_sessions_duration_check,
  add constraint mentoring_sessions_duration_check check (duration_minutes between 15 and 240);

-- One schedule per specialist relies on one business per owner (none has two today).
create unique index business_profiles_one_per_owner on public.business_profiles (owner_id) where owner_id is not null;
-- Housekeeping cancels the open bookings of a business that lost its owner: found by this index.
create index business_profiles_ownerless_idx on public.business_profiles (id) where owner_id is null;

-- The mentoring scanners and the reminders read approved bookings by start; housekeeping reads
-- pending ones by start; the RPC lists read a business's or a customer's bookings by start.
create index bookings_approved_starts_idx on public.bookings (starts_at) where status = 'approved';
create index bookings_pending_starts_idx on public.bookings (starts_at) where status = 'pending';
create index bookings_open_business_starts_idx on public.bookings (business_id, starts_at) where status in ('pending', 'approved');
create index bookings_business_starts_idx on public.bookings (business_id, starts_at);
create index bookings_user_starts_idx on public.bookings (user_id, starts_at);
-- The legacy rows read as UTC until their business's first availability_save (two today): a
-- business holding one open takes no new booking (booking_business_state).
create index bookings_zone_assumed_open_idx on public.bookings (business_id)
  where zone_assumed and status in ('pending', 'approved');

-- Superseded: the exclusion constraint replaces the one-confirmed-per-slot index, the
-- per-customer caps of booking_create replace the anti-flood index, and the scanners read
-- bookings_approved_starts_idx.
drop index public.bookings_one_confirmed_per_slot;
drop index public.bookings_one_open_request_per_customer;
drop index public.bookings_approved_date_idx;

-- Writes are RPC-only (step 9 revokes them), so the write policies and the restrictive compliance
-- gates go: the RPCs apply compliance themselves, per action.
drop policy services_insert_owner on public.services;
drop policy services_update_owner on public.services;
drop policy services_delete_owner on public.services;
drop policy compliance_gate_insert_services on public.services;
drop policy compliance_gate_update_services on public.services;
drop policy bookings_insert_user on public.bookings;
drop policy bookings_update on public.bookings;
drop policy bookings_delete_allowed on public.bookings;
drop policy compliance_gate_insert_bookings on public.bookings;
drop policy compliance_gate_update_bookings on public.bookings;

-- The hour-of-day slot reader, the guards whose rules now live in the RPCs and the transition
-- trigger, the hard-coded Portuguese notifier, and the time-zone setter availability_save replaces
-- (bookings are absolute now, so there is nothing to re-sync when the zone changes).
drop function public.booking_taken_slots(uuid, date);
drop function public.bookings_guard_insert();
drop function public.bookings_guard_update();
drop function public.notify_owner_pending_booking();
drop function public.hub_set_timezone(text);

-- ---------------------------------------------------------------------------
-- 8. Triggers, each right after its function. The backfill fired none of them.
-- ---------------------------------------------------------------------------
-- Legacy readers (search, recommendations, suggestions, Panfilo) keep reading `duration`; it now
-- states the session length. No new code reads it.
create function public.services_derive_duration()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.duration := new.session_minutes || ' min';
  return new;
end;
$$;
revoke all on function public.services_derive_duration() from public, anon, authenticated;
grant execute on function public.services_derive_duration() to service_role;

create trigger services_derive_duration
  before insert or update on public.services
  for each row execute function public.services_derive_duration();

-- Moderation. Exempt are exactly the moderation path (moderate_service raises the flag around its
-- own UPDATE, and the caller must still be a moderator) and the trusted server path (no JWT:
-- migrations, service-role jobs). Everyone else, admins and moderators included, follows the
-- owner rules: a new service waits for review; editing the title or description of an approved
-- one sends it back to review; any content edit of a rejected one resubmits it. Pausing and
-- archiving are not content. Live mode, search_path and privileges kept.
create or replace function public.enforce_service_moderation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();

  if auth.uid() is null
     or (current_setting('app.service_moderation', true) = 'on' and public.fin_can_moderate() is true) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.admin_message := null;
    new.moderated_at := null;
    new.moderated_by := null;
    return new;
  end if;

  new.id := old.id;
  new.business_id := old.business_id;
  new.created_at := old.created_at;
  new.status := old.status;
  new.admin_message := old.admin_message;
  new.moderated_at := old.moderated_at;
  new.moderated_by := old.moderated_by;

  if old.status = 'rejected'
     and (new.title, new.description, new.session_minutes, new.turnaround_value, new.turnaround_unit,
          new.price, new.currency, new.confirmation, new.video_mode)
         is distinct from
         (old.title, old.description, old.session_minutes, old.turnaround_value, old.turnaround_unit,
          old.price, old.currency, old.confirmation, old.video_mode) then
    new.status := 'pending';
    new.admin_message := null;
    new.moderated_at := null;
    new.moderated_by := null;
  elsif old.status = 'active'
        and (new.title, new.description) is distinct from (old.title, old.description) then
    new.status := 'pending';
    new.moderated_at := null;
    new.moderated_by := null;
  end if;
  return new;
end;
$$;

create trigger enforce_service_moderation_trg
  before insert or update on public.services
  for each row execute function public.enforce_service_moderation();

-- booking_date and booking_time, kept for cached bundles until the follow-up migration, are the
-- start read in the zone the slot was offered in.
create function public.bookings_derive_legacy_datetime()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.booking_date := (new.starts_at at time zone new.time_zone)::date;
  new.booking_time := (new.starts_at at time zone new.time_zone)::time;
  return new;
end;
$$;
revoke all on function public.bookings_derive_legacy_datetime() from public, anon, authenticated;
grant execute on function public.bookings_derive_legacy_datetime() to service_role;

create trigger bookings_derive_legacy_datetime
  before insert or update of starts_at, time_zone on public.bookings
  for each row execute function public.bookings_derive_legacy_datetime();

-- The state machine, for every writer, SECURITY DEFINER callers included: who, what, when and
-- the agreed terms never change; the time moves only in the one-time re-anchor of a zone_assumed
-- row (same length, same buffer); service_id moves only through its foreign key; the status
-- moves only pending -> approved | rejected | cancelled and approved -> cancelled | completed; and
-- the decision and cancellation fields are written only by the status change they describe.
create function public.bookings_enforce_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (new.id, new.user_id, new.business_id, new.created_at, new.mode, new.price, new.currency,
      new.duration_minutes, new.customer_time_zone)
     is distinct from
     (old.id, old.user_id, old.business_id, old.created_at, old.mode, old.price, old.currency,
      old.duration_minutes, old.customer_time_zone) then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A booking''s parties and terms never change.');
  end if;

  -- ON DELETE SET NULL / ON UPDATE CASCADE run inside the foreign key's own trigger (depth > 1).
  if new.service_id is distinct from old.service_id and pg_trigger_depth() <= 1 then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A booking''s service never changes.');
  end if;

  if (new.starts_at, new.ends_at, new.busy_until, new.time_zone, new.zone_assumed)
     is distinct from (old.starts_at, old.ends_at, old.busy_until, old.time_zone, old.zone_assumed)
     and (old.zone_assumed and not new.zone_assumed
          and new.ends_at - new.starts_at = old.ends_at - old.starts_at
          and new.busy_until - new.ends_at = old.busy_until - old.ends_at) is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A booking''s time moves only when its assumed zone is re-anchored.');
  end if;

  if new.status is distinct from old.status
     and ((old.status = 'pending' and new.status in ('approved', 'rejected', 'cancelled'))
          or (old.status = 'approved' and new.status in ('cancelled', 'completed'))) is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'That status change is not allowed.');
  end if;

  if (new.decided_at, new.decision_reason) is distinct from (old.decided_at, old.decision_reason)
     and (old.status = 'pending' and new.status in ('approved', 'rejected')) is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A decision is recorded only by the decision itself.');
  end if;

  if (new.cancelled_by, new.cancel_reason, new.cancelled_at) is distinct from (old.cancelled_by, old.cancel_reason, old.cancelled_at)
     and (new.status = 'cancelled' and old.status in ('pending', 'approved')) is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A cancellation is recorded only by the cancellation itself.');
  end if;

  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.bookings_enforce_transition() from public, anon, authenticated;
grant execute on function public.bookings_enforce_transition() to service_role;

create trigger bookings_enforce_transition
  before update on public.bookings
  for each row execute function public.bookings_enforce_transition();

-- The notifications of one statement, written by one INSERT … SELECT (booking_notifications_write):
-- notifications carries statement-level triggers that announce badge flips, so a per-row writer
-- would announce once per row. Statement triggers with transition tables (the INSERT and the
-- UPDATE need one trigger each: PostgreSQL refuses transition tables on a multi-event trigger or
-- an UPDATE OF list). Nested IFs, not one condition: a statement naming old_rows fails to plan on
-- INSERT. Only a status change notifies, so foreign-key cascades and the zone re-anchor notify
-- nobody. Cancelling or rejecting removes the booking's pending reminders first, outside the
-- EXCEPTION block, so a failure aborts the write rather than leaving a reminder of a cancelled
-- booking; a failure to write the notifications themselves is reported, never fatal.
create function public.bookings_notify()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_ids uuid[];
  v_kinds text[];
  v_closed uuid[];
begin
  if tg_op = 'INSERT' then
    select array_agg(n.id), array_agg(k.kind)
      into v_ids, v_kinds
      from new_rows n
      cross join lateral unnest(case n.status
                                  when 'pending' then array['booking_request']
                                  when 'approved' then array['booking_confirmed_owner', 'booking_confirmed_customer']
                                end) as k(kind);
  else
    select array_agg(n.id) filter (where n.status in ('cancelled', 'rejected')),
           array_agg(n.id) filter (where k.kind is not null),
           array_agg(k.kind) filter (where k.kind is not null)
      into v_closed, v_ids, v_kinds
      from old_rows o
      join new_rows n on n.id = o.id
      cross join lateral (
        select case
                 when o.status = 'pending' and n.status = 'approved' then 'booking_approved'
                 when o.status = 'pending' and n.status = 'rejected' then 'booking_rejected'
                 when n.status = 'cancelled' and n.cancelled_by = 'customer' then 'booking_cancelled_owner'
                 when n.status = 'cancelled' and n.cancelled_by = 'specialist' and o.status = 'approved' then 'booking_cancelled_customer'
                 when n.status = 'cancelled' and n.cancelled_by = 'system' and n.cancel_reason = 'expired' and o.status = 'pending' then 'booking_expired'
                 when n.status = 'cancelled' and n.cancelled_by = 'system' and n.cancel_reason = 'specialist_unavailable' then 'booking_cancelled_customer'
               end as kind
      ) k
     where o.status is distinct from n.status;

    if v_closed is not null then
      delete from public.notifications x
       where x.booking_id = any (v_closed)
         and x.type = 'appointment_reminder'
         and (x.scheduled_for > now() or x.email_status = 'pending');
    end if;
  end if;

  if v_ids is not null then
    begin
      perform public.booking_notifications_write(v_ids, v_kinds);
    exception when others then
      raise warning 'bookings_notify: notifications not written for bookings %: % (SQLSTATE %)', v_ids, sqlerrm, sqlstate;
    end;
  end if;
  return null;
end;
$$;
revoke all on function public.bookings_notify() from public, anon, authenticated;
grant execute on function public.bookings_notify() to service_role;

create trigger bookings_notify_ins
  after insert on public.bookings
  referencing new table as new_rows
  for each statement execute function public.bookings_notify();
create trigger bookings_notify_upd
  after update on public.bookings
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.bookings_notify();

-- Search documents follow visibility: pausing, archiving and the session length re-project a
-- service. An UPDATE OF trigger ignores columns a BEFORE trigger changed, so the derived duration
-- alone would never fire it; session_minutes does.
drop trigger search_sync_services on public.services;
create trigger search_sync_services
  after insert or delete or update of title, name, description, duration, business_id, status, moderated_at,
                                      paused, archived_at, session_minutes
  on public.services
  for each row execute function public.search_sync_row();

-- A business's services carry its name, and now its visibility: deactivating or reactivating it
-- re-projects them.
drop trigger search_sync_business_services on public.business_profiles;
create trigger search_sync_business_services
  after update of business_name, name, status, deactivated_until on public.business_profiles
  for each row
  when (old.business_name is distinct from new.business_name
        or old.name is distinct from new.name
        or old.status is distinct from new.status
        or old.deactivated_until is distinct from new.deactivated_until)
  execute function public.search_sync_business_services();

-- ---------------------------------------------------------------------------
-- 9. Grants and read policies.
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.services from authenticated;
revoke insert, update, delete on public.bookings from authenticated;

alter policy services_select_public on public.services using (
  (public.service_is_listed(status, paused, archived_at)
   and exists (select 1 from public.business_profiles b
                where b.id = services.business_id and public.business_is_listed(b.status, b.deactivated_until)))
  or exists (select 1 from public.business_profiles bp
              where bp.id = services.business_id and bp.owner_id = (select auth.uid()))
  or (select public.is_admin()));

-- `business_id = auth.uid()` compared a business id with a person id: it never matched.
alter policy bookings_select_public on public.bookings using (user_id = (select auth.uid()));

-- A member creates and edits only a page they own. The `id = auth.uid()` branches let anyone
-- create a page with someone else as its owner (giving the page their own id) and keep editing it;
-- with one business per owner, that would also lock the real person out of registering their own.
-- No page has id = owner_id (read 2026-10-17), so nothing relied on them.
alter policy business_profiles_insert on public.business_profiles
  with check (owner_id = (select auth.uid()));
alter policy business_profiles_update on public.business_profiles
  using (owner_id = (select auth.uid()) or (select public.is_admin()))
  with check (owner_id = (select auth.uid()) or (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 10. Functions: internal helpers, the rewrites of live functions, the RPCs.
-- ---------------------------------------------------------------------------

-- A business without a settings row books with the table's defaults.
create function public.booking_settings_of(p_business_id uuid)
returns public.booking_settings
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    (select st from public.booking_settings st where st.business_id = p_business_id),
    row(p_business_id, 240, 90, 0, 30, now())::public.booking_settings);
$$;
revoke all on function public.booking_settings_of(uuid) from public, anon, authenticated;
grant execute on function public.booking_settings_of(uuid) to service_role;

-- Why a business takes no bookings, as one word a customer may see: 'unavailable' (missing,
-- unlisted, no owner, owner banned or deactivated) or 'no_schedule' (no zone, no weekly rule, or
-- an open legacy booking still read as UTC: until availability_save re-anchors it, a new booking
-- could land on the same wall-clock hour); NULL when it takes bookings.
create function public.booking_business_state(p_business_id uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
           when bp.id is null
             or not public.business_is_listed(bp.status, bp.deactivated_until)
             or bp.owner_id is null
             or public.business_account_blocked(bp.owner_id) then 'unavailable'
           when bp.timezone is null
             or not exists (select 1 from public.availability_rules r where r.business_id = bp.id)
             or exists (select 1 from public.bookings b
                         where b.business_id = bp.id and b.zone_assumed and b.status in ('pending', 'approved')) then 'no_schedule'
         end
    from (select 1) as one
    left join public.business_profiles bp on bp.id = p_business_id;
$$;
revoke all on function public.booking_business_state(uuid) from public, anon, authenticated;
grant execute on function public.booking_business_state(uuid) to service_role;

-- Whether this business may take video bookings now: the database mirror of the Worker switch.
create function public.video_bookings_open(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select ps.bool_value from public.platform_settings ps where ps.key = 'mentoring_video_bookings'), false)
     and (not exists (select 1 from public.mentoring_video_pilot)
          or exists (select 1 from public.mentoring_video_pilot p where p.business_id = p_business_id));
$$;
revoke all on function public.video_bookings_open(uuid) from public, anon, authenticated;
grant execute on function public.video_bookings_open(uuid) to service_role;

-- service_public, the one shape of a service: masked to video_mode 'off' while video is closed,
-- and bookable only when listed, when the menu reason (p_reason) is NULL, and unless it is
-- video-only while video is closed. Pure: it reads only its arguments.
create function public.service_public_json(p_service public.services, p_video_open boolean, p_reason text)
returns jsonb
language sql
immutable
as $$
  select pg_catalog.jsonb_build_object(
    'id', (p_service).id,
    'title', (p_service).title,
    'description', (p_service).description,
    'session_minutes', (p_service).session_minutes,
    'turnaround_value', (p_service).turnaround_value,
    'turnaround_unit', (p_service).turnaround_unit,
    'price', (p_service).price,
    'currency', (p_service).currency,
    'confirmation', (p_service).confirmation,
    'video_mode', case when p_video_open then (p_service).video_mode else 'off' end,
    'status', (p_service).status,
    'paused', (p_service).paused,
    'bookable', p_reason is null
                and public.service_is_listed((p_service).status, (p_service).paused, (p_service).archived_at)
                and ((p_service).video_mode <> 'only' or p_video_open))
$$;
revoke all on function public.service_public_json(public.services, boolean, text) from public, anon, authenticated;
grant execute on function public.service_public_json(public.services, boolean, text) to service_role;

-- booking_item, the one shape of a booking, for any number of bookings in one statement. Only
-- ever returned to a party of each booking (the callers select by party), so the customer's note
-- rides along. A pending request whose start has passed is reported as what housekeeping will
-- store. The can flags are the server's decision, so no client re-implements the rules: cancel
-- and reject are never gated by compliance, ban or block (leaving a commitment must stay
-- possible); approve and book_again carry the gates of the actions they lead to.
create function public.booking_items(p_booking_ids uuid[], p_viewer uuid, p_viewer_role text default null)
returns table (id uuid, starts_at timestamptz, item jsonb)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with viewer as (
    select public.has_pending_compliance() is true as compliance_pending,
           public.business_account_blocked(p_viewer) as account_blocked
  )
  select b.id, b.starts_at, jsonb_build_object(
           'id', b.id,
           'status', r.status,
           'mode', b.mode,
           'starts_at', b.starts_at,
           'ends_at', b.ends_at,
           'time_zone', b.time_zone,
           'customer_time_zone', b.customer_time_zone,
           'zone_assumed', b.zone_assumed,
           'duration_minutes', b.duration_minutes,
           'price', b.price,
           'currency', b.currency,
           'customer_note', n.customer_note,
           'decision_reason', b.decision_reason,
           'cancel_reason', r.cancel_reason,
           'cancelled_by', r.cancelled_by,
           'created_at', b.created_at,
           'decided_at', b.decided_at,
           'viewer_role', r.viewer_role,
           'service', case when s.id is not null then jsonb_build_object('id', s.id, 'title', s.title) end,
           'business', jsonb_build_object(
             'id', bp.id,
             'name', coalesce(nullif(bp.business_name, ''), nullif(bp.name, '')),
             'logo_url', bp.logo_url,
             'owner_id', bp.owner_id),
           'customer', case when r.viewer_role = 'specialist'
                            then jsonb_build_object('id', b.user_id, 'name', pc.full_name, 'avatar_url', pc.avatar_url) end,
           'can', jsonb_build_object(
             'cancel', r.future and (r.status = 'approved' or (r.viewer_role = 'customer' and r.status = 'pending')),
             'approve', r.viewer_role = 'specialist' and r.status = 'pending' and r.future
                        and not v.compliance_pending and not v.account_blocked
                        and not public.business_account_blocked(b.user_id)
                        and not public.users_are_blocked(bp.owner_id, b.user_id),
             'reject', r.viewer_role = 'specialist' and r.status = 'pending' and r.future,
             'calendar', r.status = 'approved' and b.ends_at > now(),
             -- A block and a banned or deactivated counterpart read the same here, as in approve and
             -- book_again: no flag may tell one from the other.
             'message', case r.viewer_role
                          when 'customer' then bp.owner_id is not null
                                               and not public.business_account_blocked(bp.owner_id)
                                               and not public.users_are_blocked(p_viewer, bp.owner_id)
                          else not public.business_account_blocked(b.user_id)
                               and not public.users_are_blocked(p_viewer, b.user_id)
                        end,
             'book_again', r.viewer_role = 'customer' and r.status in ('rejected', 'cancelled', 'completed')
                           and public.service_is_listed(s.status, s.paused, s.archived_at)
                           and public.business_is_listed(bp.status, bp.deactivated_until)
                           and bp.owner_id is not null
                           and not public.business_account_blocked(bp.owner_id)
                           and not public.users_are_blocked(p_viewer, bp.owner_id)
                           and not v.compliance_pending and not v.account_blocked))
    from public.bookings b
    cross join viewer v
    join public.business_profiles bp on bp.id = b.business_id
    left join public.services s on s.id = b.service_id
    left join public.profiles pc on pc.id = b.user_id
    left join public.booking_notes n on n.booking_id = b.id
    cross join lateral (
      select coalesce(p_viewer_role, case when b.user_id = p_viewer then 'customer' else 'specialist' end) as viewer_role,
             b.starts_at > now() as future,
             case when x.expired then 'cancelled' else b.status end as status,
             case when x.expired then 'system' else b.cancelled_by end as cancelled_by,
             case when x.expired then 'expired' else b.cancel_reason end as cancel_reason
        from (select b.status = 'pending' and b.starts_at <= now() as expired) x
    ) r
   where b.id = any (p_booking_ids);
$$;
revoke all on function public.booking_items(uuid[], uuid, text) from public, anon, authenticated;
grant execute on function public.booking_items(uuid[], uuid, text) to service_role;

-- Renderer of every notification's text, in the recipient's language: plain text, no escaping
-- (the dispatcher escapes at the HTML sink). The booking kinds are rewritten and added; a sentence
-- whose param is absent is left out, so no template returns a NULL subject or body. Times are the
-- wall clock the notification writer chose (when_local, with its zone unless the zone was only
-- assumed); no month or weekday names, which follow the server's English locale. journey_docs,
-- event_registered, event_rejected and event_reminder are unchanged. Live mode, volatility,
-- search_path and privileges kept.
create or replace function public.render_notification_email(p_kind text, p_lang text, p_params jsonb)
 returns table(subject text, body text, cta_text text)
 language plpgsql
 stable
 set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_lang text := CASE WHEN p_lang IN ('en','pt','fr','es') THEN p_lang ELSE 'en' END;
  v_customer text := NULLIF(p_params->>'customer_name', '');
  v_service text := NULLIF(p_params->>'service_title', '');
  v_business text := NULLIF(p_params->>'business_name', '');
  v_slot text := NULLIF(p_params->>'when_local', '') || COALESCE(' (' || NULLIF(p_params->>'zone', '') || ')', '');
  v_duration text := NULLIF(p_params->>'duration', '');
  v_video boolean := p_params->>'mode' = 'video';
  v_reason text := NULLIF(btrim(COALESCE(p_params->>'reason', '')), '');
  v_when_line text;
  v_session_lines text;
  v_reason_line text;
  v_missing_count text := COALESCE(p_params->>'missing_count', '0');
  v_titles text := COALESCE(p_params->>'titles', '');
  v_event text := NULLIF(p_params->>'event_title', '');
  v_city text := NULLIF(p_params->>'event_city', '');
  v_date text := NULLIF(p_params->>'event_date', '');
  v_time text := NULLIF(p_params->>'event_time', '');
  v_venue text := NULLIF(p_params->>'event_venue', '');
  v_tz text := NULLIF(p_params->>'event_timezone', '');
  v_when text;
  v_where text;
BEGIN
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt' THEN 'Um cliente' WHEN 'fr' THEN 'Un client' WHEN 'es' THEN 'Un cliente' ELSE 'A customer' END);
  v_service := COALESCE(v_service, CASE v_lang WHEN 'pt' THEN 'um serviço' WHEN 'fr' THEN 'un service' WHEN 'es' THEN 'un servicio' ELSE 'a service' END);
  v_business := COALESCE(v_business, CASE v_lang WHEN 'pt' THEN 'o especialista' WHEN 'fr' THEN 'le spécialiste' WHEN 'es' THEN 'el especialista' ELSE 'the specialist' END);
  v_event := COALESCE(v_event, CASE v_lang WHEN 'pt' THEN 'o evento' WHEN 'fr' THEN 'l''événement' WHEN 'es' THEN 'el evento' ELSE 'the event' END);

  -- The booking sentences every booking kind may append: when, then the session (length, and
  -- that it is a HIMMIH video call), then the reason a party gave.
  v_when_line := CASE v_lang WHEN 'pt' THEN 'Data: ' WHEN 'fr' THEN 'Date : ' WHEN 'es' THEN 'Fecha: ' ELSE 'Date: ' END || v_slot || '.';
  v_session_lines := NULLIF(concat_ws(' ',
    CASE v_lang WHEN 'pt' THEN 'Duração: ' WHEN 'fr' THEN 'Durée : ' WHEN 'es' THEN 'Duración: ' ELSE 'Duration: ' END || v_duration || ' min.',
    CASE WHEN v_video THEN CASE v_lang
      WHEN 'pt' THEN 'A sessão é uma videochamada na HIMMIH.'
      WHEN 'fr' THEN 'La séance est un appel vidéo sur HIMMIH.'
      WHEN 'es' THEN 'La sesión es una videollamada en HIMMIH.'
      ELSE 'The session is a video call on HIMMIH.' END END), '');
  v_reason_line := CASE v_lang WHEN 'pt' THEN 'Motivo: ' WHEN 'fr' THEN 'Motif : ' WHEN 'es' THEN 'Motivo: ' ELSE 'Reason: ' END || v_reason;

  -- "<date> at <time> (<zone>)", each part omitted when unknown so a sparsely
  -- filled event never renders a dangling separator. The zone is shown only
  -- when the event records one — otherwise the time is a local wall clock and
  -- naming a zone would be a claim the data does not support.
  v_when := COALESCE(v_date, '');
  IF v_time IS NOT NULL AND v_when <> '' THEN
    v_when := v_when || CASE v_lang WHEN 'pt' THEN ' às ' WHEN 'fr' THEN ' à ' WHEN 'es' THEN ' a las ' ELSE ' at ' END || v_time;
  ELSIF v_time IS NOT NULL THEN
    v_when := v_time;
  END IF;
  IF v_tz IS NOT NULL AND v_when <> '' THEN
    v_when := v_when || ' (' || v_tz || ')';
  END IF;

  v_where := concat_ws(', ', v_venue, v_city);

  cta_text := CASE v_lang WHEN 'pt' THEN 'Ver em HIMMIH' WHEN 'fr' THEN 'Voir sur HIMMIH' WHEN 'es' THEN 'Ver en HIMMIH' ELSE 'View on HIMMIH' END;

  CASE p_kind
    WHEN 'booking_request' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Novo pedido de marcação'; body := concat_ws(' ', v_customer || ' pediu uma marcação de ' || v_service || '.', v_when_line, v_session_lines, 'Aceite ou recuse o pedido no seu Painel.');
        WHEN 'fr' THEN subject := 'Nouvelle demande de rendez-vous'; body := concat_ws(' ', v_customer || ' a demandé un rendez-vous pour ' || v_service || '.', v_when_line, v_session_lines, 'Acceptez ou refusez la demande depuis votre tableau de bord.');
        WHEN 'es' THEN subject := 'Nueva solicitud de cita'; body := concat_ws(' ', v_customer || ' solicitó una cita para ' || v_service || '.', v_when_line, v_session_lines, 'Acepte o rechace la solicitud desde su Panel.');
        ELSE subject := 'New booking request'; body := concat_ws(' ', v_customer || ' requested a booking for ' || v_service || '.', v_when_line, v_session_lines, 'Accept or decline it from your Dashboard.');
      END CASE;
    WHEN 'booking_confirmed_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Nova marcação confirmada'; body := concat_ws(' ', v_customer || ' marcou ' || v_service || '. A marcação foi confirmada automaticamente.', v_when_line, v_session_lines);
        WHEN 'fr' THEN subject := 'Nouveau rendez-vous confirmé'; body := concat_ws(' ', v_customer || ' a réservé ' || v_service || '. Le rendez-vous a été confirmé automatiquement.', v_when_line, v_session_lines);
        WHEN 'es' THEN subject := 'Nueva cita confirmada'; body := concat_ws(' ', v_customer || ' reservó ' || v_service || '. La cita se confirmó automáticamente.', v_when_line, v_session_lines);
        ELSE subject := 'New booking confirmed'; body := concat_ws(' ', v_customer || ' booked ' || v_service || '. The booking was confirmed automatically.', v_when_line, v_session_lines);
      END CASE;
    WHEN 'booking_confirmed_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Marcação confirmada'; body := concat_ws(' ', 'A sua marcação de ' || v_service || ' com ' || v_business || ' está confirmada.', v_when_line, v_session_lines);
        WHEN 'fr' THEN subject := 'Rendez-vous confirmé'; body := concat_ws(' ', 'Votre rendez-vous pour ' || v_service || ' avec ' || v_business || ' est confirmé.', v_when_line, v_session_lines);
        WHEN 'es' THEN subject := 'Cita confirmada'; body := concat_ws(' ', 'Su cita para ' || v_service || ' con ' || v_business || ' está confirmada.', v_when_line, v_session_lines);
        ELSE subject := 'Booking confirmed'; body := concat_ws(' ', 'Your booking for ' || v_service || ' with ' || v_business || ' is confirmed.', v_when_line, v_session_lines);
      END CASE;
    WHEN 'booking_approved' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Pedido de marcação aceite'; body := concat_ws(' ', 'O seu pedido de marcação de ' || v_service || ' foi aceite por ' || v_business || '.', v_when_line, v_session_lines);
        WHEN 'fr' THEN subject := 'Demande de rendez-vous acceptée'; body := concat_ws(' ', 'Votre demande de rendez-vous pour ' || v_service || ' a été acceptée par ' || v_business || '.', v_when_line, v_session_lines);
        WHEN 'es' THEN subject := 'Solicitud de cita aceptada'; body := concat_ws(' ', 'Su solicitud de cita para ' || v_service || ' fue aceptada por ' || v_business || '.', v_when_line, v_session_lines);
        ELSE subject := 'Booking request accepted'; body := concat_ws(' ', 'Your booking request for ' || v_service || ' was accepted by ' || v_business || '.', v_when_line, v_session_lines);
      END CASE;
    WHEN 'booking_rejected' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Pedido de marcação recusado'; body := concat_ws(' ', 'O seu pedido de marcação de ' || v_service || ' foi recusado por ' || v_business || '.', v_when_line, v_reason_line, 'Pode escolher outro horário.');
        WHEN 'fr' THEN subject := 'Demande de rendez-vous refusée'; body := concat_ws(' ', 'Votre demande de rendez-vous pour ' || v_service || ' a été refusée par ' || v_business || '.', v_when_line, v_reason_line, 'Vous pouvez choisir un autre horaire.');
        WHEN 'es' THEN subject := 'Solicitud de cita rechazada'; body := concat_ws(' ', 'Su solicitud de cita para ' || v_service || ' fue rechazada por ' || v_business || '.', v_when_line, v_reason_line, 'Puede elegir otro horario.');
        ELSE subject := 'Booking request declined'; body := concat_ws(' ', 'Your booking request for ' || v_service || ' was declined by ' || v_business || '.', v_when_line, v_reason_line, 'You can choose another time.');
      END CASE;
    WHEN 'booking_cancelled_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Marcação cancelada pelo cliente'; body := concat_ws(' ', v_customer || ' cancelou a marcação de ' || v_service || '.', v_when_line, v_reason_line);
        WHEN 'fr' THEN subject := 'Rendez-vous annulé par le client'; body := concat_ws(' ', v_customer || ' a annulé le rendez-vous pour ' || v_service || '.', v_when_line, v_reason_line);
        WHEN 'es' THEN subject := 'Cita cancelada por el cliente'; body := concat_ws(' ', v_customer || ' canceló la cita para ' || v_service || '.', v_when_line, v_reason_line);
        ELSE subject := 'Booking cancelled by the customer'; body := concat_ws(' ', v_customer || ' cancelled the booking for ' || v_service || '.', v_when_line, v_reason_line);
      END CASE;
    WHEN 'booking_cancelled_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Marcação cancelada'; body := concat_ws(' ', 'A sua marcação de ' || v_service || ' com ' || v_business || ' foi cancelada.', v_when_line, v_reason_line);
        WHEN 'fr' THEN subject := 'Rendez-vous annulé'; body := concat_ws(' ', 'Votre rendez-vous pour ' || v_service || ' avec ' || v_business || ' a été annulé.', v_when_line, v_reason_line);
        WHEN 'es' THEN subject := 'Cita cancelada'; body := concat_ws(' ', 'Su cita para ' || v_service || ' con ' || v_business || ' fue cancelada.', v_when_line, v_reason_line);
        ELSE subject := 'Booking cancelled'; body := concat_ws(' ', 'Your booking for ' || v_service || ' with ' || v_business || ' was cancelled.', v_when_line, v_reason_line);
      END CASE;
    WHEN 'booking_expired' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Pedido de marcação expirado'; body := concat_ws(' ', 'O seu pedido de marcação de ' || v_service || ' com ' || v_business || ' expirou sem resposta.', v_when_line, 'Pode escolher outro horário.');
        WHEN 'fr' THEN subject := 'Demande de rendez-vous expirée'; body := concat_ws(' ', 'Votre demande de rendez-vous pour ' || v_service || ' avec ' || v_business || ' a expiré sans réponse.', v_when_line, 'Vous pouvez choisir un autre horaire.');
        WHEN 'es' THEN subject := 'Solicitud de cita caducada'; body := concat_ws(' ', 'Su solicitud de cita para ' || v_service || ' con ' || v_business || ' caducó sin respuesta.', v_when_line, 'Puede elegir otro horario.');
        ELSE subject := 'Booking request expired'; body := concat_ws(' ', 'Your booking request for ' || v_service || ' with ' || v_business || ' expired without a reply.', v_when_line, 'You can choose another time.');
      END CASE;
    WHEN 'reminder_1h_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: marcação dentro de 1 hora'; body := concat_ws(' ', 'A sua marcação de ' || v_service || ' com ' || v_business || ' começa dentro de 1 hora.', v_when_line, v_session_lines);
        WHEN 'fr' THEN subject := 'Rappel : rendez-vous dans 1 heure'; body := concat_ws(' ', 'Votre rendez-vous pour ' || v_service || ' avec ' || v_business || ' commence dans 1 heure.', v_when_line, v_session_lines);
        WHEN 'es' THEN subject := 'Recordatorio: cita en 1 hora'; body := concat_ws(' ', 'Su cita para ' || v_service || ' con ' || v_business || ' comienza en 1 hora.', v_when_line, v_session_lines);
        ELSE subject := 'Reminder: booking in 1 hour'; body := concat_ws(' ', 'Your booking for ' || v_service || ' with ' || v_business || ' starts in 1 hour.', v_when_line, v_session_lines);
      END CASE;
    WHEN 'reminder_24h_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: marcação nas próximas 24 horas'; body := concat_ws(' ', 'Tem uma marcação de ' || v_service || ' com ' || v_business || ' nas próximas 24 horas.', v_when_line, v_session_lines);
        WHEN 'fr' THEN subject := 'Rappel : rendez-vous dans les prochaines 24 heures'; body := concat_ws(' ', 'Vous avez un rendez-vous pour ' || v_service || ' avec ' || v_business || ' dans les prochaines 24 heures.', v_when_line, v_session_lines);
        WHEN 'es' THEN subject := 'Recordatorio: cita en las próximas 24 horas'; body := concat_ws(' ', 'Tiene una cita para ' || v_service || ' con ' || v_business || ' en las próximas 24 horas.', v_when_line, v_session_lines);
        ELSE subject := 'Reminder: booking within 24 hours'; body := concat_ws(' ', 'You have a booking for ' || v_service || ' with ' || v_business || ' within the next 24 hours.', v_when_line, v_session_lines);
      END CASE;
    WHEN 'reminder_1h_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: marcação dentro de 1 hora'; body := concat_ws(' ', v_customer || ' tem uma marcação de ' || v_service || ' consigo dentro de 1 hora.', v_when_line, v_session_lines);
        WHEN 'fr' THEN subject := 'Rappel : rendez-vous dans 1 heure'; body := concat_ws(' ', v_customer || ' a un rendez-vous pour ' || v_service || ' avec vous dans 1 heure.', v_when_line, v_session_lines);
        WHEN 'es' THEN subject := 'Recordatorio: cita en 1 hora'; body := concat_ws(' ', v_customer || ' tiene una cita para ' || v_service || ' con usted en 1 hora.', v_when_line, v_session_lines);
        ELSE subject := 'Reminder: booking in 1 hour'; body := concat_ws(' ', v_customer || ' has a booking for ' || v_service || ' with you in 1 hour.', v_when_line, v_session_lines);
      END CASE;
    WHEN 'reminder_24h_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: marcação nas próximas 24 horas'; body := concat_ws(' ', v_customer || ' tem uma marcação de ' || v_service || ' consigo nas próximas 24 horas.', v_when_line, v_session_lines);
        WHEN 'fr' THEN subject := 'Rappel : rendez-vous dans les prochaines 24 heures'; body := concat_ws(' ', v_customer || ' a un rendez-vous pour ' || v_service || ' avec vous dans les prochaines 24 heures.', v_when_line, v_session_lines);
        WHEN 'es' THEN subject := 'Recordatorio: cita en las próximas 24 horas'; body := concat_ws(' ', v_customer || ' tiene una cita para ' || v_service || ' con usted en las próximas 24 horas.', v_when_line, v_session_lines);
        ELSE subject := 'Reminder: booking within 24 hours'; body := concat_ws(' ', v_customer || ' has a booking for ' || v_service || ' with you within the next 24 hours.', v_when_line, v_session_lines);
      END CASE;
    WHEN 'scheduling_setup' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Defina o seu horário de marcações'; body := 'Defina o fuso horário e confirme o horário semanal para voltar a receber marcações.';
        WHEN 'fr' THEN subject := 'Configurez vos horaires de rendez-vous'; body := 'Définissez votre fuseau horaire et confirmez vos horaires hebdomadaires pour recevoir à nouveau des rendez-vous.';
        WHEN 'es' THEN subject := 'Configure su horario de citas'; body := 'Defina su zona horaria y confirme su horario semanal para volver a recibir citas.';
        ELSE subject := 'Set up your booking schedule'; body := 'Set your time zone and confirm your weekly schedule to receive bookings again.';
      END CASE;
    WHEN 'journey_docs' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Documentos pendentes na sua jornada'; body := 'Tem ' || v_missing_count || ' documento(s) por concluir na sua jornada: ' || v_titles || '.';
        WHEN 'fr' THEN subject := 'Documents en attente dans votre parcours'; body := 'Vous avez ' || v_missing_count || ' document(s) à compléter dans votre parcours : ' || v_titles || '.';
        WHEN 'es' THEN subject := 'Documentos pendientes en su proceso'; body := 'Tiene ' || v_missing_count || ' documento(s) por completar en su proceso: ' || v_titles || '.';
        ELSE subject := 'Pending documents in your journey'; body := 'You have ' || v_missing_count || ' document(s) to complete in your journey: ' || v_titles || '.';
      END CASE;

    WHEN 'event_registered' THEN
      CASE v_lang
        WHEN 'pt' THEN
          subject := 'Inscrição confirmada: ' || v_event;
          body := 'A sua participação em ' || v_event || ' está confirmada.'
               || CASE WHEN v_when <> '' THEN ' Data: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Local: ' || v_where || '.' ELSE '' END
               || ' Enviaremos um lembrete na véspera.';
        WHEN 'fr' THEN
          subject := 'Inscription confirmée : ' || v_event;
          body := 'Votre participation à ' || v_event || ' est confirmée.'
               || CASE WHEN v_when <> '' THEN ' Date : ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lieu : ' || v_where || '.' ELSE '' END
               || ' Nous vous enverrons un rappel la veille.';
        WHEN 'es' THEN
          subject := 'Inscripción confirmada: ' || v_event;
          body := 'Su participación en ' || v_event || ' está confirmada.'
               || CASE WHEN v_when <> '' THEN ' Fecha: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lugar: ' || v_where || '.' ELSE '' END
               || ' Le enviaremos un recordatorio el día anterior.';
        ELSE
          subject := 'Registration confirmed: ' || v_event;
          body := 'Your place at ' || v_event || ' is confirmed.'
               || CASE WHEN v_when <> '' THEN ' Date: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Venue: ' || v_where || '.' ELSE '' END
               || ' We will send you a reminder the day before.';
      END CASE;

    -- Refusal. Deliberately carries no reason: the reviewer's note is labelled
    -- in the UI as going to the audit log, so forwarding it to the member would
    -- contradict what the leader was told when they wrote it.
    WHEN 'event_rejected' THEN
      CASE v_lang
        WHEN 'pt' THEN
          subject := 'Pedido não aceite: ' || v_event;
          body := 'O seu pedido de participação em ' || v_event || ' não foi aceite desta vez.'
               || CASE WHEN v_when <> '' THEN ' Data do evento: ' || v_when || '.' ELSE '' END
               || ' Nenhum valor foi registado. Pode falar com a liderança da comunidade ou procurar outros eventos.';
        WHEN 'fr' THEN
          subject := 'Demande non acceptée : ' || v_event;
          body := 'Votre demande de participation à ' || v_event || ' n''a pas été acceptée cette fois.'
               || CASE WHEN v_when <> '' THEN ' Date de l''événement : ' || v_when || '.' ELSE '' END
               || ' Aucun montant n''a été enregistré. Vous pouvez contacter les responsables ou découvrir d''autres événements.';
        WHEN 'es' THEN
          subject := 'Solicitud no aceptada: ' || v_event;
          body := 'Su solicitud de participación en ' || v_event || ' no fue aceptada esta vez.'
               || CASE WHEN v_when <> '' THEN ' Fecha del evento: ' || v_when || '.' ELSE '' END
               || ' No se registró ningún importe. Puede hablar con el liderazgo de la comunidad o buscar otros eventos.';
        ELSE
          subject := 'Request not accepted: ' || v_event;
          body := 'Your request to take part in ' || v_event || ' was not accepted this time.'
               || CASE WHEN v_when <> '' THEN ' Event date: ' || v_when || '.' ELSE '' END
               || ' No amount was recorded. You can talk to the community leadership or look for other events.';
      END CASE;

    WHEN 'event_reminder' THEN
      CASE v_lang
        WHEN 'pt' THEN
          subject := 'Amanhã: ' || v_event;
          body := 'Lembrete: ' || v_event || ' é amanhã.'
               || CASE WHEN v_when <> '' THEN ' Data: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Local: ' || v_where || '.' ELSE '' END
               || ' Leve o seu bilhete QR para o check-in.';
        WHEN 'fr' THEN
          subject := 'Demain : ' || v_event;
          body := 'Rappel : ' || v_event || ' a lieu demain.'
               || CASE WHEN v_when <> '' THEN ' Date : ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lieu : ' || v_where || '.' ELSE '' END
               || ' Munissez-vous de votre billet QR pour le check-in.';
        WHEN 'es' THEN
          subject := 'Mañana: ' || v_event;
          body := 'Recordatorio: ' || v_event || ' es mañana.'
               || CASE WHEN v_when <> '' THEN ' Fecha: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lugar: ' || v_where || '.' ELSE '' END
               || ' Lleve su entrada QR para el registro.';
        ELSE
          subject := 'Tomorrow: ' || v_event;
          body := 'Reminder: ' || v_event || ' is tomorrow.'
               || CASE WHEN v_when <> '' THEN ' Date: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Venue: ' || v_where || '.' ELSE '' END
               || ' Bring your QR ticket for check-in.';
      END CASE;

    ELSE
      subject := NULL; body := NULL;
  END CASE;

  RETURN NEXT;
END;
$function$;

-- The one writer of booking notifications (bookings_notify and create_booking_reminders), one
-- INSERT … SELECT for any number of (booking, kind) pairs. Each row is in its recipient's language
-- (preferred, else profile, else pt), which also rides in email_params.lang so the e-mail says the
-- same; a recipient that does not exist (no owner) gets nothing; params carry names and the
-- booking's terms, never an e-mail, a phone number or the customer's note. A customer reads the
-- time in their own zone when they gave one, the specialist in the zone the slot was offered in.
-- Reminders keep the live type and dedupe keys, so nothing reminded before is reminded again.
create function public.booking_notifications_write(p_booking_ids uuid[], p_kinds text[])
returns void
language sql
volatile
security definer
set search_path = pg_catalog, public
as $$
  insert into public.notifications (
    user_id, business_id, booking_id, type, title, content, status, email_status, email_params,
    link_path, scheduled_for, is_read, dedupe_key)
  select k.recipient, b.business_id, b.id,
         case when e.kind like 'reminder%' then 'appointment_reminder' else e.kind end,
         m.subject, m.body, 'pending',
         -- A request withdrawn before any decision is told in the app only: a book-and-withdraw loop
         -- must not turn into a stream of e-mails to the specialist.
         case when e.kind = 'booking_cancelled_owner' and b.decided_at is null then 'skip' else 'pending' end,
         -- The e-mail never carries the other party's free text (a reason could carry a phishing
         -- line sent from noreply@immitrip.com); the in-app row, rendered above, still does.
         p.params - 'reason',
         k.link_path,
         case e.kind
           when 'reminder_24h_customer' then b.starts_at - interval '24 hours'
           when 'reminder_24h_owner' then b.starts_at - interval '24 hours'
           when 'reminder_1h_customer' then b.starts_at - interval '1 hour'
           when 'reminder_1h_owner' then b.starts_at - interval '1 hour'
           else now()
         end,
         false,
         case e.kind
           when 'reminder_24h_customer' then 'reminder_24h_' || b.id
           when 'reminder_24h_owner' then 'reminder_24h_owner_' || b.id
           when 'reminder_1h_customer' then 'reminder_1h_' || b.id
           when 'reminder_1h_owner' then 'reminder_1h_owner_' || b.id
           else 'booking:' || b.id || ':' || e.kind
         end
    from unnest(p_booking_ids, p_kinds) as e(booking_id, kind)
    join public.bookings b on b.id = e.booking_id
    join public.business_profiles bp on bp.id = b.business_id
    left join public.services s on s.id = b.service_id
    left join public.profiles pc on pc.id = b.user_id
    cross join lateral (
      select e.kind in ('booking_request', 'booking_confirmed_owner', 'booking_cancelled_owner',
                        'reminder_24h_owner', 'reminder_1h_owner') as to_owner
    ) o
    cross join lateral (
      select case when o.to_owner then bp.owner_id else b.user_id end as recipient,
             case when o.to_owner then b.time_zone else coalesce(b.customer_time_zone, b.time_zone) end as zone,
             case
               when e.kind = 'booking_request' then '/dashboard?section=schedule&view=requests'
               when o.to_owner and e.kind = 'booking_cancelled_owner' then '/dashboard?section=schedule&view=history'
               when o.to_owner then '/dashboard?section=schedule&view=upcoming'
               when e.kind in ('booking_rejected', 'booking_cancelled_customer', 'booking_expired') then '/reservations?tab=past'
               else '/reservations'
             end as link_path
    ) k
    join public.profiles pr on pr.id = k.recipient
    cross join lateral (
      select lower(left(coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt'), 2)) as code
    ) lc
    cross join lateral (
      select case when lc.code in ('en', 'pt', 'fr', 'es') then lc.code else 'pt' end as lang
    ) l
    cross join lateral (
      select jsonb_strip_nulls(jsonb_build_object(
               'kind', e.kind,
               'lang', l.lang,
               'customer_name', nullif(btrim(pc.full_name), ''),
               'service_title', nullif(btrim(s.title), ''),
               'business_name', coalesce(nullif(bp.business_name, ''), nullif(bp.name, '')),
               'when_local', to_char(b.starts_at at time zone k.zone, 'DD/MM/YYYY HH24:MI'),
               'zone', case when not b.zone_assumed then k.zone end,
               'duration', b.duration_minutes::text,
               'mode', b.mode,
               'reason', case
                           when e.kind = 'booking_rejected' then b.decision_reason
                           when e.kind in ('booking_cancelled_owner', 'booking_cancelled_customer')
                                and b.cancelled_by in ('customer', 'specialist') then b.cancel_reason
                         end)) as params
    ) p
    cross join lateral public.render_notification_email(e.kind, l.lang, p.params) m
  on conflict (dedupe_key) do nothing;
$$;
revoke all on function public.booking_notifications_write(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.booking_notifications_write(uuid[], text[]) to service_role;

-- The e-mail sender. The only HTML sink of notifications: the body, the call to action and the
-- link are escaped here (a name or a service title can carry markup); the subject stays plain
-- text with no line breaks; the link is a path on immitrip.com or the notifications page (a value
-- like '@other.host/…' or '//other.host' would otherwise leave the site). It renders in the
-- language the in-app row was written in when the row says so (email_params.lang), else in the
-- recipient's preference as before. Live mode, search_path and privileges kept.
create or replace function public.dispatch_notification_email(p_notification_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  v_key text;
  v_row record;
  v_rendered record;
  v_claimed uuid;
BEGIN
  UPDATE public.notifications
  SET email_status = 'sending'
  WHERE id = p_notification_id AND email_status = 'pending'
  RETURNING id INTO v_claimed;

  IF v_claimed IS NULL THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO v_key
  FROM vault.decrypted_secrets WHERE name = 'resend_api_key';

  SELECT n.id, n.email_params, n.link_path, p.email AS recipient_email,
         COALESCE(n.email_params->>'lang', p.preferred_language) AS lang
  INTO v_row
  FROM public.notifications n
  JOIN public.profiles p ON p.id = n.user_id
  WHERE n.id = p_notification_id;

  IF v_key IS NULL OR v_row.recipient_email IS NULL OR v_row.email_params IS NULL THEN
    UPDATE public.notifications SET email_status = 'failed' WHERE id = p_notification_id;
    RETURN;
  END IF;

  SELECT * INTO v_rendered
  FROM public.render_notification_email(v_row.email_params->>'kind', v_row.lang, v_row.email_params);

  IF v_rendered.subject IS NULL THEN
    UPDATE public.notifications SET email_status = 'failed' WHERE id = p_notification_id;
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'from', 'HIMMIH <noreply@immitrip.com>',
      'to', jsonb_build_array(v_row.recipient_email),
      'subject', replace(replace(v_rendered.subject, E'\r', ' '), E'\n', ' '),
      'html',
        '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a">' ||
        '<p>' || public.html_escape(v_rendered.body) || '</p>' ||
        '<p style="margin-top:24px"><a href="https://immitrip.com' || public.html_escape(CASE WHEN v_row.link_path ~ '^/([^/\\]|$)' THEN v_row.link_path ELSE '/notifications' END) || '" style="color:#0f766e">' || public.html_escape(v_rendered.cta_text) || '</a></p>' ||
        '</div>'
    )
  );

  UPDATE public.notifications
  SET email_status = 'sent', email_sent_at = now()
  WHERE id = p_notification_id;
EXCEPTION WHEN OTHERS THEN
  UPDATE public.notifications SET email_status = 'failed' WHERE id = p_notification_id;
END;
$function$;

-- Reminders, from the absolute start: 24 hours ahead for bookings starting within (now + 1 h,
-- now + 24 h], 1 hour ahead within (now, now + 1 h] — the live windows — and only when the booking
-- was decided early enough for the reminder to mean something (a same-day booking gets no 24-hour
-- reminder). One set-based write per tick over bookings_approved_starts_idx; a reminder already
-- written (its live dedupe key, one unique-index probe) is not rendered again on the next tick.
-- Live mode, search_path and privileges kept.
create or replace function public.create_booking_reminders()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_ids uuid[];
  v_kinds text[];
begin
  select array_agg(b.id), array_agg(k.kind)
    into v_ids, v_kinds
    from public.bookings b
    join (values ('reminder_24h_customer', interval '24 hours', 'reminder_24h_'),
                 ('reminder_24h_owner', interval '24 hours', 'reminder_24h_owner_'),
                 ('reminder_1h_customer', interval '1 hour', 'reminder_1h_'),
                 ('reminder_1h_owner', interval '1 hour', 'reminder_1h_owner_')) as k(kind, lead, key_prefix)
      on case when k.lead = interval '24 hours'
              then b.starts_at > now() + interval '1 hour' and b.decided_at <= b.starts_at - interval '24 hours'
              else b.starts_at <= now() + interval '1 hour' and b.decided_at <= b.starts_at - interval '2 hours'
         end
   where b.status = 'approved'
     and b.starts_at > now()
     and b.starts_at <= now() + interval '24 hours'
     and not exists (select 1 from public.notifications x where x.dedupe_key = k.key_prefix || b.id);

  if v_ids is not null then
    perform public.booking_notifications_write(v_ids, v_kinds);
  end if;
end;
$function$;

-- Moderation of a service. The UPDATE runs under a transaction-local flag that the moderation
-- trigger honours together with fin_can_moderate(), so an approvals worker's decision is no
-- longer reverted by the trigger. A moderator never decides on their own business's service, and
-- an archived service has left moderation. Live signature, mode, search_path and privileges kept.
create or replace function public.moderate_service(p_service_id uuid, p_status text, p_note text DEFAULT NULL::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_owner uuid;
  v_biz uuid;
  v_old_status text;
  v_archived_at timestamptz;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if (select public.fin_can_moderate()) is distinct from true then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id, status, archived_at into v_biz, v_old_status, v_archived_at
    from public.services where id = p_service_id for update;
  if not found or v_archived_at is not null then
    raise exception 'Service not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;
  if v_owner = (select auth.uid()) then
    raise exception 'A moderator does not moderate their own service' using errcode = '42501';
  end if;

  perform set_config('app.service_moderation', 'on', true);
  update public.services
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_service_id;
  perform set_config('app.service_moderation', '', true);

  if p_status in ('active', 'rejected') then
    perform public.worker_log_action('approvals', case when p_status = 'rejected' then 'rejected' else 'approved' end, 'service', p_service_id);
  end if;

  if p_status = 'active' and v_old_status is distinct from 'active' then
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'service_approval',
        p_idempotency_key => 'service_approval:' || p_service_id::text || ':' || extract(epoch from clock_timestamp())::text,
        p_entity_type => 'service', p_entity_id => p_service_id,
        p_subject_user_id => v_owner, p_business_id => v_biz,
        p_employee_id => (select auth.uid()), p_approval_action => 'approved',
        p_description => 'Service approval'
      );
    exception when others then
      raise warning 'service_approval charge skipped for %: %', p_service_id, sqlerrm;
    end;
  end if;

  if p_status = 'active' then
    v_title := 'Serviço aprovado';
    v_body := coalesce(v_note, 'O seu serviço foi aprovado e já está visível.');
  elsif p_status = 'rejected' then
    v_title := 'Serviço rejeitado';
    v_body := coalesce(v_note, 'O seu serviço não foi aprovado pela equipa.');
  else
    v_title := 'Serviço em revisão';
    v_body := coalesce(v_note, 'O seu serviço voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner, v_biz, 'service_moderation', v_title, v_body, 'sent',
      '/specialists/' || v_biz::text,
      'service_moderation:' || p_service_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('service_id', p_service_id, 'status', p_status, 'notified', v_owner is not null);
end;
$function$;

-- The same decision, taken only on the version the moderator reviewed: an owner who edits a
-- service while it waits in the queue must not have that edit approved unseen. The moderator sends
-- the updated_at they read (the moderation trigger stamps it on every write); any other answers
-- 409 service_changed. The three-argument form stays for clients built before this one.
create function public.moderate_service(p_service_id uuid, p_status text, p_note text, p_seen_updated_at timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated_at timestamptz;
begin
  if (select public.fin_can_moderate()) is distinct from true then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  select s.updated_at into v_updated_at from public.services s where s.id = p_service_id for update;
  if found and v_updated_at is distinct from p_seen_updated_at then
    perform public.booking_refuse(409, 'service_changed', 'The service changed after you opened it. Review it again.');
  end if;
  return public.moderate_service(p_service_id, p_status, p_note);
end;
$$;
revoke all on function public.moderate_service(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.moderate_service(uuid, text, text, timestamptz) to authenticated, service_role;

-- An archived service has left moderation, so it no longer counts as waiting. Live mode,
-- search_path and privileges kept.
create or replace function public.fin_pending_approval_modules()
 returns table(module text, pending_count bigint)
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
begin
  if (select public.fin_can_moderate()) is distinct from true then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  select 'accommodations'::text, count(*) from public.accommodations where status = 'pending'
  union all
  select 'businesses'::text, count(*) from public.business_profiles where status = 'pending'
  union all
  select 'services'::text, count(*) from public.services where status = 'pending' and archived_at is null
  union all
  select 'menus'::text, count(*) from public.interactive_menus where status = 'pending'
  union all
  select 'posts'::text, count(*) from public.posts where status = 'pending';
end;
$function$;

-- The single eligibility choke point of a video session, now from the booking's own instants and
-- length, and only for bookings made in face-to-face mode (mode 'video'): no other booking ever
-- gets a room. The zone is the one the booking was offered in; the business must still have one.
-- Live signature, payload, mode and privileges ({postgres, service_role}: it returns the parties
-- of any booking) kept.
create or replace function public.mentoring_booking_facts(p_booking_id uuid)
 returns table(booking_id uuid, business_id uuid, mentor_id uuid, client_id uuid, booking_status text, time_zone text, starts_at timestamp with time zone, ends_at timestamp with time zone, duration_minutes integer, eligible boolean)
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
  select b.id, b.business_id, bp.owner_id, b.user_id, b.status,
         b.time_zone, b.starts_at, b.ends_at, b.duration_minutes,
         (b.mode = 'video'
          and bp.owner_id is not null
          and bp.timezone is not null
          and bp.owner_id <> b.user_id
          and exists (select 1 from public.profiles pm where pm.id = bp.owner_id)
          and not public.business_account_blocked(bp.owner_id)
          and not public.business_account_blocked(b.user_id)
          and not public.users_are_blocked(b.user_id, bp.owner_id))
    from public.bookings b
    left join public.business_profiles bp on bp.id = b.business_id
   where b.id = p_booking_id;
$function$;

-- The caller's video sessions from three hours ago to three days ahead, now read by the absolute
-- start through the approved-by-start index, video bookings only. Live payload, mode and
-- privileges kept.
create or replace function public.mentoring_upcoming()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
  with mine as (
    select b.id, 'client'::text as role
      from public.bookings b
     where b.user_id = auth.uid()
       and b.status = 'approved'
       and b.mode = 'video'
       and b.starts_at between now() - interval '3 hours' and now() + interval '72 hours'
    union all
    select b.id, 'mentor'::text
      from public.business_profiles bp
      join public.bookings b on b.business_id = bp.id
     where bp.owner_id = auth.uid()
       and b.status = 'approved'
       and b.mode = 'video'
       and b.starts_at between now() - interval '3 hours' and now() + interval '72 hours'
  ),
  listed as (
    select m.id as booking_id,
           m.role,
           f.business_id,
           coalesce(s.starts_at, f.starts_at) as starts_at,
           coalesce(s.ends_at, f.ends_at) as ends_at,
           s.status as session_status,
           case m.role
             when 'client' then coalesce(nullif(bp.business_name, ''), bp.name)
             else pc.full_name
           end as counterpart_name
      from mine m
      cross join lateral public.mentoring_booking_facts(m.id) f
      left join public.mentoring_sessions s on s.booking_id = m.id and s.status = 'scheduled'
      left join public.business_profiles bp on bp.id = f.business_id
      left join public.profiles pc on pc.id = f.client_id
     where auth.uid() is not null
       and f.eligible
       and coalesce(s.starts_at, f.starts_at) between now() - interval '3 hours' and now() + interval '72 hours'
     order by coalesce(s.starts_at, f.starts_at), m.id
     limit 200
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'booking_id', l.booking_id,
           'business_id', l.business_id,
           'role', l.role,
           'starts_at', l.starts_at,
           'ends_at', l.ends_at,
           'join_opens_at', l.starts_at - interval '10 minutes',
           'status', l.session_status,
           'counterpart_name', l.counterpart_name) order by l.starts_at, l.booking_id), '[]'::jsonb)
    from listed l;
$function$;

-- Materialize sessions for approved video bookings that start within the horizon (and up to 30
-- minutes ago), read by the absolute start through the approved-by-start index. Live signature,
-- mode and privileges kept.
create or replace function public.mentoring_materialize_due(p_horizon_hours integer, p_business_ids uuid[], p_limit integer)
 returns integer
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_horizon interval := make_interval(hours => least(168, greatest(1, coalesce(p_horizon_hours, 48))));
  v_limit   integer  := least(1000, greatest(1, coalesce(p_limit, 200)));
  v_count   integer;
begin
  insert into public.mentoring_sessions
    (booking_id, business_id, mentor_id, client_id, starts_at, ends_at, time_zone, duration_minutes)
  select f.booking_id, f.business_id, f.mentor_id, f.client_id, f.starts_at, f.ends_at, f.time_zone, f.duration_minutes
    from public.bookings b
    cross join lateral public.mentoring_booking_facts(b.id) f
   where b.status = 'approved'
     and b.mode = 'video'
     and b.starts_at between now() - interval '30 minutes' and now() + v_horizon
     and (p_business_ids is null or b.business_id = any (p_business_ids))
     and not exists (select 1 from public.mentoring_sessions s where s.booking_id = b.id and s.status = 'scheduled')
     and f.eligible
   order by f.starts_at, b.id
   limit v_limit
  on conflict (booking_id) where status = 'scheduled' do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

-- Provisioning spends the video provider's budget, so it too asks for a video booking: a session
-- row left from before this release on a booking that is now 'standard' never gets a room (the
-- join ticket already refuses it). Otherwise the live body, signature, mode, search_path and
-- privileges, unchanged.
create or replace function public.mentoring_provision_claim(p_limit integer, p_lease_seconds integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer  := least(500, greatest(1, coalesce(p_limit, 50)));
  v_lease interval := make_interval(secs => least(600, greatest(5, coalesce(p_lease_seconds, 60))));
  v_ids   uuid[];
  v_out   jsonb;
begin
  with picked as (
    select s.id
      from public.mentoring_sessions s
     where s.status = 'scheduled'
       and s.provision_state = 'pending'
       and s.next_attempt_at <= now()
       and (s.lease_until is null or s.lease_until < now())
       and s.ends_at + interval '15 minutes' > now()
       and exists (select 1 from public.bookings b where b.id = s.booking_id and b.status = 'approved' and b.mode = 'video')
     order by s.starts_at
     limit v_limit
       for update skip locked
  ),
  leased as (
    update public.mentoring_sessions s
       set lease_token = gen_random_uuid(),
           lease_until = now() + v_lease,
           attempts = s.attempts + 1,
           updated_at = now()
      from picked
     where s.id = picked.id
    returning s.id
  )
  select array_agg(id) into v_ids from leased;

  select coalesce(jsonb_agg(public.mentoring_claim_fields(s.id) order by s.starts_at, s.id), '[]'::jsonb)
    into v_out
    from public.mentoring_sessions s
   where s.id = any (coalesce(v_ids, '{}'::uuid[]));
  return v_out;
end;
$$;

-- The duration parser and the wall-clock converter served only the facts function above.
drop function public.mentoring_starts_at(date, time without time zone, text);
drop function public.mentoring_duration_minutes(text);

-- Professional Hub. Bookings are absolute, so every calendar boundary (today, this month, six
-- months back) is computed in the business's zone (UTC while it has none), and money is the
-- booking's own snapshot, never the service's current price. Live signatures, modes and
-- privileges kept; the payload keys are the specification's (section 1.10).
create or replace function public.hub_overview()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_zone text := (select coalesce(bp.timezone, 'UTC') from public.business_profiles bp where bp.id = v_business_id);
  v_today timestamp := date_trunc('day', now() at time zone v_zone);
begin
  return jsonb_build_object(
    'business_id', v_business_id,
    'today_appointments', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id
         and b.status = 'approved'
         and b.starts_at >= v_today at time zone v_zone
         and b.starts_at < (v_today + interval '1 day') at time zone v_zone
    ),
    'pending_requests', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending' and b.starts_at > now()
    ),
    'upcoming_appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'status', x.status, 'starts_at', x.starts_at, 'ends_at', x.ends_at,
               'time_zone', x.time_zone, 'zone_assumed', x.zone_assumed, 'mode', x.mode,
               'client_id', x.client_id, 'client_name', x.client_name, 'client_avatar', x.client_avatar,
               'service_title', x.service_title) order by x.starts_at, x.id)
        from (
          select b.id, b.status, b.starts_at, b.ends_at, b.time_zone, b.zone_assumed, b.mode,
                 b.user_id as client_id, p.full_name as client_name, p.avatar_url as client_avatar,
                 s.title as service_title
            from public.bookings b
            left join public.profiles p on p.id = b.user_id
            left join public.services s on s.id = b.service_id
           where b.business_id = v_business_id
             and ((b.status = 'pending' and b.starts_at > now()) or (b.status = 'approved' and b.ends_at > now()))
           order by b.starts_at, b.id
           limit 5
        ) x
    ), '[]'::jsonb),
    'active_clients', (
      select count(distinct c.client_id) from (
        select b.user_id as client_id from public.bookings b
         where b.business_id = v_business_id and b.user_id is not null
        union
        select r.client_id from public.professional_client_relationships r
         where r.business_id = v_business_id
           and r.stage not in ('archived', 'completed')
      ) c
    ),
    'new_leads', (
      select count(distinct b.user_id) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'services_count', (
      select count(*) from public.services s where s.business_id = v_business_id and s.archived_at is null
    ),
    'rating', (
      select round(avg(r.rating)::numeric, 1) from public.reviews r
       where r.business_id = v_business_id and r.rating is not null
    ),
    'reviews_count', (
      select count(*) from public.reviews r where r.business_id = v_business_id
    ),
    'is_verified', (
      select bp.is_verified from public.business_profiles bp where bp.id = v_business_id
    )
  );
end;
$function$;

create or replace function public.hub_clients(p_stage text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 returns table(client_id uuid, full_name text, avatar_url text, stage text, bookings_total bigint, bookings_pending bigint, next_appointment_at timestamp with time zone, last_interaction_at timestamp with time zone, note_count bigint)
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  return query
  with candidates as (
    select b.user_id as client_id from public.bookings b
      where b.business_id = v_business_id and b.user_id is not null
    union
    select r.client_id from public.professional_client_relationships r
      where r.business_id = v_business_id
  ),
  agg as (
    select
      c.client_id,
      count(b.id) as bookings_total,
      count(b.id) filter (where b.status = 'pending') as bookings_pending,
      min(b.starts_at) filter (where b.status = 'approved' and b.starts_at >= now()) as next_appointment_at,
      max(b.created_at) as last_booking_at
    from candidates c
    left join public.bookings b
      on b.business_id = v_business_id and b.user_id = c.client_id
    group by c.client_id
  )
  select
    a.client_id,
    p.full_name,
    p.avatar_url,
    coalesce(r.stage, case when a.bookings_pending > 0 then 'new_lead' else 'active' end) as stage,
    a.bookings_total,
    a.bookings_pending,
    a.next_appointment_at,
    greatest(coalesce(a.last_booking_at, r.updated_at), coalesce(r.updated_at, a.last_booking_at)) as last_interaction_at,
    coalesce(n.note_count, 0) as note_count
  from agg a
  join public.profiles p on p.id = a.client_id
  left join public.professional_client_relationships r
    on r.business_id = v_business_id and r.client_id = a.client_id
  left join lateral (
    select count(*) as note_count
      from public.professional_client_notes cn
     where cn.business_id = v_business_id and cn.client_id = a.client_id
  ) n on true
  where (p_stage is null or coalesce(r.stage, case when a.bookings_pending > 0 then 'new_lead' else 'active' end) = p_stage)
    and (v_search is null or p.full_name ilike '%' || v_search || '%')
  order by last_interaction_at desc nulls last
  limit v_limit offset v_offset;
end;
$function$;

create or replace function public.hub_client_detail(p_client_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_result jsonb;
begin
  -- The client must actually be related to this business. Without this a
  -- professional could enumerate arbitrary profiles through the detail view.
  if not exists (
    select 1 from public.bookings b
     where b.business_id = v_business_id and b.user_id = p_client_id
    union all
    select 1 from public.professional_client_relationships r
     where r.business_id = v_business_id and r.client_id = p_client_id
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'client', (
      select jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
        'username', p.username
      ) from public.profiles p where p.id = p_client_id
    ),
    'stage', coalesce(
      (select r.stage from public.professional_client_relationships r
        where r.business_id = v_business_id and r.client_id = p_client_id),
      'new_lead'
    ),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'status', b.status,
        'starts_at', b.starts_at, 'ends_at', b.ends_at, 'time_zone', b.time_zone,
        'zone_assumed', b.zone_assumed, 'mode', b.mode,
        'service_title', s.title, 'price', b.price, 'currency', b.currency,
        'created_at', b.created_at
      ) order by b.starts_at desc, b.id desc)
      from public.bookings b
      left join public.services s on s.id = b.service_id
      where b.business_id = v_business_id and b.user_id = p_client_id
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cn.id, 'body', cn.body, 'created_at', cn.created_at
      ) order by cn.created_at desc)
      from public.professional_client_notes cn
      where cn.business_id = v_business_id and cn.client_id = p_client_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;

-- Earned money is completed bookings with a price, per booking currency; expected money is
-- approved bookings still ahead; a booking with price 0 or none is counted apart as free.
create or replace function public.hub_finance_summary()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_zone text := (select coalesce(bp.timezone, 'UTC') from public.business_profiles bp where bp.id = v_business_id);
  v_month_start timestamptz := date_trunc('month', now() at time zone v_zone) at time zone v_zone;
begin
  return jsonb_build_object(
    'currency_totals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'currency', x.currency, 'month_total', x.month_total, 'all_time_total', x.all_time_total,
               'month_bookings', x.month_bookings, 'expected_total', x.expected_total) order by x.currency)
        from (
          select b.currency,
                 coalesce(sum(b.price) filter (where b.status = 'completed' and b.starts_at >= v_month_start), 0) as month_total,
                 coalesce(sum(b.price) filter (where b.status = 'completed'), 0) as all_time_total,
                 count(*) filter (where b.status = 'completed' and b.starts_at >= v_month_start) as month_bookings,
                 coalesce(sum(b.price) filter (where b.status = 'approved' and b.starts_at > now()), 0) as expected_total
            from public.bookings b
           where b.business_id = v_business_id
             and b.price > 0
             and (b.status = 'completed' or (b.status = 'approved' and b.starts_at > now()))
           group by b.currency
        ) x
    ), '[]'::jsonb),
    'free_bookings', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'completed' and coalesce(b.price, 0) = 0
    ),
    'pending_requests', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending' and b.starts_at > now()
    ),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'status', x.status, 'starts_at', x.starts_at, 'time_zone', x.time_zone,
               'service_title', x.service_title, 'price', x.price, 'currency', x.currency,
               'client_name', x.client_name) order by x.starts_at desc, x.id desc)
        from (
          select b.id, b.status, b.starts_at, b.time_zone, s.title as service_title, b.price, b.currency,
                 p.full_name as client_name
            from public.bookings b
            left join public.services s on s.id = b.service_id
            left join public.profiles p on p.id = b.user_id
           where b.business_id = v_business_id
             and b.status in ('approved', 'completed')
           order by b.starts_at desc, b.id desc
           limit 10
        ) x
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.hub_analytics()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_zone text := (select coalesce(bp.timezone, 'UTC') from public.business_profiles bp where bp.id = v_business_id);
begin
  return jsonb_build_object(
    'followers', (
      select count(*) from public.business_followers f where f.business_id = v_business_id
    ),
    'posts', (
      select count(*) from public.posts po where po.business_id = v_business_id
    ),
    'services', (
      select count(*) from public.services s where s.business_id = v_business_id
    ),
    'bookings_total', (
      select count(*) from public.bookings b where b.business_id = v_business_id
    ),
    'bookings_approved', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status in ('approved', 'completed')
    ),
    'bookings_pending', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'distinct_clients', (
      select count(distinct b.user_id) from public.bookings b
       where b.business_id = v_business_id and b.user_id is not null
    ),
    'reviews_count', (
      select count(*) from public.reviews r where r.business_id = v_business_id
    ),
    'rating', (
      select round(avg(r.rating)::numeric, 1) from public.reviews r
       where r.business_id = v_business_id and r.rating is not null
    ),
    'bookings_by_month', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select to_char(date_trunc('month', b.starts_at at time zone v_zone), 'YYYY-MM') as month,
               count(*) as total,
               count(*) filter (where b.status in ('approved', 'completed')) as approved
          from public.bookings b
         where b.business_id = v_business_id
           and b.starts_at >= ((now() at time zone v_zone)::date - interval '6 months') at time zone v_zone
         group by 1 order by 1
      ) x
    ), '[]'::jsonb)
  );
end;
$function$;

-- Search projection: a service is visible while it and its business are listed, and it links to
-- the page's Services tab. The body is the LIVE definition (re-pulled 2026-10-17: the market branch
-- joins organizations and the article branch reads post_moderation), changed only in the service
-- branch; mode, search_path and privileges kept.
CREATE OR REPLACE FUNCTION public.search_project_entity(p_entity_type text, p_entity_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_visible boolean := false;
  v_owner uuid;
  v_title text;
  v_summary text;
  v_extra text;
  v_category text;
  v_country text;
  v_city text;
  v_language text;
  v_thumb text;
  v_link text;
  v_created timestamptz;
  v_updated timestamptz;
BEGIN
  IF p_entity_id IS NULL THEN RETURN; END IF;

  -- Delegated: soft delete makes this branch's visibility rule non-trivial, and it is the
  -- one branch another team actively adds state columns to.
  IF p_entity_type = 'help_request' THEN
    PERFORM public.search_project_help_request(p_entity_id);
    RETURN;
  END IF;

  CASE p_entity_type
    WHEN 'profile' THEN
      SELECT p.id,
             NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now()),
             p.full_name, p.bio,
             concat_ws(' ', p.username, p.profession,
                       array_to_string(coalesce(p.interests, '{}'::text[]), ' '),
                       array_to_string(coalesce(p.spoken_languages, '{}'::text[]), ' ')),
             p.profession, coalesce(p.country, p.origin_country),
             coalesce(p.current_city, p.origin_city), p.preferred_language,
             p.avatar_url, '/profile/' || p.id::text, p.created_at, p.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_language, v_thumb, v_link, v_created, v_updated
        FROM public.profiles p WHERE p.id = p_entity_id;

    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       array_to_string(coalesce(p.hashtags, '{}'::text[]), ' '), p.route_phrase,
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce((select pm.moderated_at from public.post_moderation pm where pm.post_id = p.id), p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;

    WHEN 'community_group' THEN
      SELECT g.created_by, true, g.name, g.description,
             concat_ws(' ', g.category, g.country_code), g.category, g.country_code,
             g.banner_url, '/chat-group/' || g.id::text, g.created_at, g.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_thumb, v_link, v_created, v_updated
        FROM public.community_groups g WHERE g.id = p_entity_id;

    WHEN 'business' THEN
      SELECT b.owner_id,
             b.status = 'active'
               AND (b.deactivated_until IS NULL OR b.deactivated_until < now()),
             coalesce(b.business_name, b.name), b.bio,
             concat_ws(' ', b.category, array_to_string(coalesce(b.categories, '{}'::text[]), ' '),
                       b.address, b.public_id,
                       public.search_business_category_terms(array_append(coalesce(b.categories, '{}'::text[]), b.category))),
             coalesce(b.category, b.categories[1]), b.address, b.logo_url,
             '/specialists/' || b.id::text, b.created_at, coalesce(b.updated_at, b.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_city,
             v_thumb, v_link, v_created, v_updated
        FROM public.business_profiles b WHERE b.id = p_entity_id;

    WHEN 'service' THEN
      SELECT b.owner_id,
             public.service_is_listed(s.status, s.paused, s.archived_at)
             AND public.business_is_listed(b.status, b.deactivated_until),
             coalesce(nullif(btrim(s.title), ''), s.name), s.description,
             concat_ws(' ', s.duration, coalesce(b.business_name, b.name)),
             '/specialists/' || coalesce(s.business_id::text, '') || '?tab=services',
             s.created_at, coalesce(s.moderated_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_link, v_created, v_updated
        FROM public.services s
        LEFT JOIN public.business_profiles b ON b.id = s.business_id
       WHERE s.id = p_entity_id;

    WHEN 'job' THEN
      -- HIMMIH Talent: only open jobs of active organizations are visible.
      SELECT j.created_by, public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at), j.title, j.description,
             concat_ws(' ', j.city, j.country_code, o.name), j.country_code, j.city,
             '/jobs/' || j.id::text, coalesce(j.published_at, j.created_at), j.updated_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_country, v_city,
             v_link, v_created, v_updated
        FROM public.talent_jobs j JOIN public.organizations o ON o.id = j.organization_id
       WHERE j.id = p_entity_id;

    WHEN 'accommodation' THEN
      SELECT a.owner_id, a.status = 'active', a.title, a.description,
             concat_ws(' ', a.property_type, a.location_city, a.location_country,
                       array_to_string(coalesce(a.amenities, '{}'::text[]), ' ')),
             a.property_type, a.location_country, a.location_city,
             (coalesce(a.images, '{}'::text[]))[1],
             '/accommodations/' || a.id::text, a.created_at,
             coalesce(a.moderated_at, a.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_thumb, v_link, v_created, v_updated
        FROM public.accommodations a WHERE a.id = p_entity_id;

    WHEN 'scholarship' THEN
      SELECT true, s.title, s.requirements,
             concat_ws(' ', s.provider, s.education_level, s.funding_type, s.country),
             s.education_level, s.country, '/statistics/' || s.id::text,
             s.created_at, s.created_at
        INTO v_visible, v_title, v_summary, v_extra, v_category, v_country, v_link,
             v_created, v_updated
        FROM public.scholarships s WHERE s.id = p_entity_id;

    WHEN 'event' THEN
      SELECT e.organizer_id, true, e.title, e.description,
             concat_ws(' ', e.category, e.venue_name, e.address, e.city, c.name),
             e.category, c.name, e.city, '/eventos/' || e.id::text,
             e.created_at, e.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_link, v_created, v_updated
        FROM public.events e
        LEFT JOIN public.countries c ON c.id = e.country_id
       WHERE e.id = p_entity_id;

    WHEN 'market_item' THEN
      SELECT m.seller_id, m.status = 'active', m.name,
             regexp_replace(coalesce(m.description, ''), '\s*(\[cat:[a-z_]+\])?(\[cur:[A-Z]+\])?\s*$', ''),
             concat_ws(' ', m.category, m.subcategory, m.brand, o.name, p.full_name, p.username),
             m.category, m.image, '/market/' || m.id::text, m.created_at,
             coalesce(m.updated_at, m.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.market_items m
        LEFT JOIN public.profiles p ON p.id = m.seller_id
        LEFT JOIN public.organizations o ON o.id = m.organization_id
       WHERE m.id = p_entity_id;

    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name, array_to_string(coalesce(s.hashtags, '{}'::text[]), ' '),
                       s.route_phrase, 'short shorts video vídeo vídeos reels curto'),
             s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;

    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000), 'artigo article conteudo content'),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;

    WHEN 'turismo_journey' THEN
      SELECT t.user_id, t.status = 'published', t.title, t.description, t.objective,
             t.media_url, '/turismo/jornada/' || t.id::text, t.created_at,
             coalesce(t.updated_at, t.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.turismo_journeys t WHERE t.id = p_entity_id;

    WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || c.id::text
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c WHERE c.id = p_entity_id;

    ELSE
      RETURN;
  END CASE;

  IF NOT FOUND OR NOT coalesce(v_visible, false) THEN
    PERFORM public.search_doc_remove(p_entity_type, p_entity_id);
  ELSE
    PERFORM public.search_doc_upsert(
      p_entity_type, p_entity_id, v_owner, v_title, v_summary, v_extra,
      v_category, v_country, v_city, v_language, 'public', v_thumb, v_link,
      v_created, v_updated
    );
  END IF;
END;
$function$;

-- Search hydration (SECURITY INVOKER: the member's RLS applies to every bucket): the service and
-- business buckets state the listed predicates themselves, because RLS alone lets the owner,
-- admin and staff branches add rows; services link to the Services tab. Otherwise unchanged.
CREATE OR REPLACE FUNCTION public.search_hydrate_v1(p_candidates jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_candidates IS NULL OR jsonb_typeof(p_candidates) <> 'array' THEN
    RETURN '[]'::jsonb;
  END IF;

  v_excluded := public.search_excluded_user_ids();

  WITH cand AS (
    SELECT (c.value ->> 't')::text AS t,
           (c.value ->> 'id')::uuid AS id,
           coalesce((c.value ->> 's')::numeric, 0) AS retrieval_score
      FROM jsonb_array_elements(p_candidates) WITH ORDINALITY AS c(value, ord)
     WHERE jsonb_typeof(c.value) = 'object'
       AND c.value ? 't' AND c.value ? 'id'
     ORDER BY c.ord
     LIMIT 200
  ),
  ids AS (
    SELECT t, array_agg(DISTINCT id) AS id_list FROM cand GROUP BY t
  ),
  bucket AS (
    SELECT
      (SELECT id_list FROM ids WHERE t = 'profile')         AS profile_ids,
      (SELECT id_list FROM ids WHERE t = 'post')            AS post_ids,
      (SELECT id_list FROM ids WHERE t = 'community_group') AS group_ids,
      (SELECT id_list FROM ids WHERE t = 'business')        AS business_ids,
      (SELECT id_list FROM ids WHERE t = 'service')         AS service_ids,
      (SELECT id_list FROM ids WHERE t = 'job')             AS job_ids,
      (SELECT id_list FROM ids WHERE t = 'accommodation')   AS accommodation_ids,
      (SELECT id_list FROM ids WHERE t = 'scholarship')     AS scholarship_ids,
      (SELECT id_list FROM ids WHERE t = 'event')           AS event_ids,
      (SELECT id_list FROM ids WHERE t = 'market_item')     AS market_ids,
      (SELECT id_list FROM ids WHERE t = 'short')           AS short_ids,
      (SELECT id_list FROM ids WHERE t = 'blog_post')       AS blog_ids,
      (SELECT id_list FROM ids WHERE t = 'help_request')    AS help_ids,
      (SELECT id_list FROM ids WHERE t = 'turismo_journey') AS journey_ids,
      (SELECT id_list FROM ids WHERE t = 'country')         AS country_ids
  ),
  suppressed AS (
    SELECT public.search_profiles_suppressed(coalesce((SELECT profile_ids FROM bucket), '{}'::uuid[])) AS profiles,
           public.search_help_requests_suppressed(coalesce((SELECT help_ids FROM bucket), '{}'::uuid[])) AS helps
  ),
  hydrated AS (
    SELECT 'profile'::text AS t, p.id, p.full_name AS title, p.bio AS description,
           p.avatar_url AS thumbnail, '/profile/' || p.id::text AS link,
           nullif(concat_ws(', ', p.current_city, p.country), '') AS location,
           p.profession AS category, p.created_at,
           p.id AS author_id,
           jsonb_build_object('companions', p.companions_count,
                              'accompanying', p.accompanying_count) AS metrics,
           '{}'::jsonb AS meta
      FROM public.profiles p, bucket b, suppressed s
     WHERE p.id = ANY (coalesce(b.profile_ids, '{}'::uuid[]))
       AND NOT (p.id = ANY (s.profiles))

    UNION ALL
    SELECT 'post', po.id,
           coalesce(nullif(btrim(po.title), ''), left(coalesce(po.content, ''), 120)),
           left(coalesce(po.content, ''), 400), po.image_url,
           '/post/' || po.id::text, NULL, NULL, po.created_at, po.author_id,
           jsonb_build_object('likes', po.likes_count, 'comments', po.comments_count,
                              'reposts', po.reposts_count),
           jsonb_build_object('isTurismo', coalesce(po.is_turismo, false))
      FROM public.posts po, bucket b
     WHERE po.id = ANY (coalesce(b.post_ids, '{}'::uuid[]))
       AND po.status = 'approved'

    UNION ALL
    SELECT 'community_group', g.id, g.name, g.description, g.banner_url,
           '/chat-group/' || g.id::text, g.country_code, g.category, g.created_at,
           g.created_by,
           jsonb_build_object('members', coalesce(g.members_count, g.member_count, 0)),
           jsonb_build_object('flag', g.flag)
      FROM public.community_groups g, bucket b
     WHERE g.id = ANY (coalesce(b.group_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'business', bp.id, coalesce(bp.business_name, bp.name), bp.bio, bp.logo_url,
           '/specialists/' || bp.id::text, bp.address,
           coalesce(bp.category, bp.categories[1]), bp.created_at, bp.owner_id,
           jsonb_build_object('followers', bp.followers_count, 'reviews', bp.reviews_count),
           jsonb_build_object('verified', coalesce(bp.is_verified, false),
                              'publicId', bp.public_id)
      FROM public.business_profiles bp, bucket b
     WHERE bp.id = ANY (coalesce(b.business_ids, '{}'::uuid[]))
       AND public.business_is_listed(bp.status, bp.deactivated_until)

    UNION ALL
    SELECT 'service', s.id, coalesce(nullif(btrim(s.title), ''), s.name), s.description,
           NULL, '/specialists/' || coalesce(s.business_id::text, '') || '?tab=services',
           NULL, NULL, s.created_at, bp2.owner_id,
           '{}'::jsonb,
           jsonb_build_object('price', s.price, 'currency', s.currency,
                              'duration', s.duration, 'businessId', s.business_id)
      FROM public.services s
      LEFT JOIN public.business_profiles bp2 ON bp2.id = s.business_id
      CROSS JOIN bucket b
     WHERE s.id = ANY (coalesce(b.service_ids, '{}'::uuid[]))
       AND public.service_is_listed(s.status, s.paused, s.archived_at)
       AND public.business_is_listed(bp2.status, bp2.deactivated_until)

    UNION ALL
    -- No author: this function runs as the member, and talent_jobs.created_by is not granted to
    -- members (section 1). Reading it would fail the whole search, not just the job rows.
    SELECT 'job', j.id, j.title, left(coalesce(j.description, ''), 400), NULL,
           '/jobs/' || j.id::text, nullif(concat_ws(', ', j.city, j.country_code), ''),
           NULL, coalesce(j.published_at, j.created_at), NULL::uuid, '{}'::jsonb, '{}'::jsonb
      FROM public.talent_jobs j, bucket b
     WHERE j.id = ANY (coalesce(b.job_ids, '{}'::uuid[]))
       AND public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at)

    UNION ALL
    SELECT 'accommodation', a.id, a.title, left(coalesce(a.description, ''), 400),
           (coalesce(a.images, '{}'::text[]))[1], '/accommodations/' || a.id::text,
           nullif(concat_ws(', ', a.location_city, a.location_country), ''),
           a.property_type, a.created_at, a.owner_id, '{}'::jsonb,
           jsonb_build_object('price', a.price, 'currency', a.currency,
                              'rooms', a.rooms, 'bathrooms', a.bathrooms)
      FROM public.accommodations a, bucket b
     WHERE a.id = ANY (coalesce(b.accommodation_ids, '{}'::uuid[]))
       AND a.status = 'active'

    UNION ALL
    SELECT 'scholarship', sc.id, sc.title, left(coalesce(sc.requirements, ''), 400), NULL,
           '/statistics/' || sc.id::text, sc.country, sc.education_level, sc.created_at,
           NULL, '{}'::jsonb,
           jsonb_build_object('provider', sc.provider, 'deadline', sc.deadline,
                              'fundingType', sc.funding_type)
      FROM public.scholarships sc, bucket b
     WHERE sc.id = ANY (coalesce(b.scholarship_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'event', e.id, e.title, left(coalesce(e.description, ''), 400), NULL,
           '/eventos/' || e.id::text, nullif(concat_ws(', ', e.city, co.name), ''),
           e.category, e.created_at, e.organizer_id,
           jsonb_build_object('participants', e.participant_count),
           jsonb_build_object('eventDate', e.event_date, 'venue', e.venue_name)
      FROM public.events e
      LEFT JOIN public.countries co ON co.id = e.country_id
      CROSS JOIN bucket b
     WHERE e.id = ANY (coalesce(b.event_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'market_item', m.id, m.name, left(coalesce(m.description, ''), 400), m.image,
           '/market/' || m.id::text, NULL, m.category, m.created_at, m.seller_id,
           jsonb_build_object('sales', m.sales_count, 'rating', m.rating),
           jsonb_build_object('price', m.price, 'isDigital', coalesce(m.is_digital, false))
      FROM public.market_items m, bucket b
     WHERE m.id = ANY (coalesce(b.market_ids, '{}'::uuid[]))
       AND m.status = 'active'

    UNION ALL
    SELECT 'short', sh.id, coalesce(nullif(btrim(sh.caption), ''), 'Short'),
           left(coalesce(sh.caption, ''), 400), NULL, '/shorts/' || sh.id::text,
           co2.name, sh.category, sh.created_at, sh.author_user_id,
           jsonb_build_object('views', sh.views_count, 'likes', sh.likes_count,
                              'comments', sh.comments_count),
           jsonb_build_object('durationSeconds', sh.duration_seconds, 'posterPath', sh.poster_path, 'videoPath', sh.video_path)
      FROM public.shorts sh
      LEFT JOIN public.countries co2 ON co2.id = sh.country_id
      CROSS JOIN bucket b
     WHERE sh.id = ANY (coalesce(b.short_ids, '{}'::uuid[]))
       AND sh.status = 'published'
       AND sh.moderation_status = 'approved'
       AND sh.deleted_at IS NULL
       AND sh.visibility = 'public'

    UNION ALL
    SELECT 'blog_post', bl.id, bl.title,
           coalesce(bl.summary, left(coalesce(bl.content, ''), 400)), bl.cover_image,
           '/blog?slug=' || coalesce(bl.slug, bl.id::text), NULL, bl.category,
           bl.created_at, bl.author_id, '{}'::jsonb,
           jsonb_build_object('isNews', coalesce(bl.is_news, false),
                              'readTime', bl.read_time, 'authorName', bl.author_name)
      FROM public.blog_posts bl, bucket b
     WHERE bl.id = ANY (coalesce(b.blog_ids, '{}'::uuid[]))
       AND bl.is_published = true

    UNION ALL
    SELECT 'help_request', h.id, h.title, left(coalesce(h.description, ''), 400), NULL,
           '/ajuda-comunidade/' || h.id::text, NULL,
           coalesce(h.category, h.category_other), h.created_at, h.requester_id,
           '{}'::jsonb,
           jsonb_build_object('targetAmount', h.target_amount, 'currency', h.currency,
                              'status', h.status)
      FROM public.community_help_requests h, bucket b, suppressed s
     WHERE h.id = ANY (coalesce(b.help_ids, '{}'::uuid[]))
       AND h.status IN ('active', 'goal_reached')
       AND NOT (h.id = ANY (s.helps))

    UNION ALL
    SELECT 'turismo_journey', tj.id, tj.title, left(coalesce(tj.description, ''), 400),
           tj.media_url, '/turismo/jornada/' || tj.id::text, NULL, NULL, tj.created_at,
           tj.user_id,
           jsonb_build_object('likes', tj.likes_count, 'comments', tj.comments_count),
           '{}'::jsonb
      FROM public.turismo_journeys tj, bucket b
     WHERE tj.id = ANY (coalesce(b.journey_ids, '{}'::uuid[]))
       AND tj.status = 'published'

    UNION ALL
    SELECT 'country', c.id, c.name, NULL, NULL, '/countries/' || c.id::text, c.name,
           NULL, NULL, NULL, '{}'::jsonb, '{}'::jsonb
      FROM public.countries c, bucket b
     WHERE c.id = ANY (coalesce(b.country_ids, '{}'::uuid[]))
  ),
  -- ONE moderation check covering every author across every content type at once.
  suppressed_authors AS (
    SELECT public.search_profiles_suppressed(
             coalesce((SELECT array_agg(DISTINCT h.author_id) FROM hydrated h
                        WHERE h.author_id IS NOT NULL), '{}'::uuid[])
           ) AS ids
  )
  SELECT coalesce(jsonb_agg(to_jsonb(r) - 'sort_type' - 'sort_id'
                            ORDER BY r.relevance DESC, r.sort_type, r.sort_id), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT h.t AS type, h.id, h.title, h.description, h.thumbnail, h.link,
             h.location, h.category, h.created_at AS "createdAt", h.metrics, h.meta,
             c.retrieval_score AS relevance,
             CASE WHEN au.id IS NULL THEN NULL ELSE
               jsonb_build_object('id', au.id, 'name', au.full_name, 'avatar', au.avatar_url)
             END AS author,
             h.t AS sort_type, h.id AS sort_id
        FROM hydrated h
        JOIN cand c ON c.t = h.t AND c.id = h.id
        LEFT JOIN public.profiles au
               ON au.id = h.author_id
              AND NOT ((SELECT ids FROM suppressed_authors) @> ARRAY[au.id])
       WHERE h.author_id IS NULL OR NOT (h.author_id = ANY (v_excluded))
    ) r;

  RETURN v_result;
END;
$function$;

-- Business-page suggestions (SECURITY INVOKER, cached per business and filled by whoever misses
-- first): the suggested specialists and their services state the listed predicates themselves,
-- so the cache never holds what only its filler's RLS could see. Otherwise unchanged.
CREATE OR REPLACE FUNCTION public.get_cached_business_suggestions(p_business_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  with subject as (
    select b.categories[1] as category
    from public.business_profiles b
    where b.id = p_business_id and b.status = 'active'
  ),
  ranked_businesses as (
    select b.id, b.business_name, b.logo_url, b.categories, b.is_verified, b.public_id, b.bio,
           case when (select category from subject) is not null
                  and b.categories @> array[(select category from subject)]::text[] then 0 else 1 end as rank
    from public.business_profiles b
    where b.id <> p_business_id and public.business_is_listed(b.status, b.deactivated_until)
    order by rank, b.created_at desc
    limit 4
  ),
  specialists as (
    select coalesce(jsonb_agg(to_jsonb(b) - 'rank' order by b.rank, b.id), '[]'::jsonb) as value
    from ranked_businesses b
  ),
  communities as (
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) as value
    from (select * from public.community_groups limit 4) g
  ),
  source_businesses as (
    select id from ranked_businesses order by rank, id limit 3
  ),
  suggested_services as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'business_id', s.business_id, 'title', s.title, 'price', s.price,
      'currency', s.currency, 'duration', s.duration, 'description', s.description
    )), '[]'::jsonb) as value
    from public.services s
    where s.business_id in (select id from source_businesses) and public.service_is_listed(s.status, s.paused, s.archived_at)
  )
  select jsonb_build_object(
    'specialists', specialists.value,
    'communities', communities.value,
    'services', suggested_services.value
  )
  from specialists, communities, suggested_services;
$function$;

-- The ONE slot generator, for the shared weekly read and for booking_create's membership check.
-- A pure function of the service, its business, the settings, the weekly rules, the days off and,
-- with p_check_busy, the open bookings of the SAME business; every window comparison reads p_now.
-- Local dates are integer offsets from the first one (generate_series over dates would yield
-- timestamptz in the session's zone and shift the date west of UTC). A local start that does not
-- exist (the spring-forward gap) fails its round trip and is skipped; an ambiguous one (fall
-- back) converts once. One set-based query; at most 31 days, so at most 2 976 rows.
create function public.booking_slot_candidates(
  p_service_id uuid, p_from timestamptz, p_to timestamptz, p_check_busy boolean default true, p_now timestamptz default now())
returns table (starts_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business uuid;
  v_session integer;
  v_zone text;
  v_settings public.booking_settings;
  v_from timestamptz;
  v_to timestamptz;
  v_first date;
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '31 days' then
    perform public.booking_refuse(422, 'booking_range_invalid', 'A slot window is a non-empty range of at most 31 days.');
  end if;

  select s.business_id, s.session_minutes, bp.timezone
    into v_business, v_session, v_zone
    from public.services s
    join public.business_profiles bp on bp.id = s.business_id
   where s.id = p_service_id
     and public.service_is_listed(s.status, s.paused, s.archived_at)
     and public.booking_business_state(s.business_id) is null;
  if v_business is null then
    return;
  end if;

  v_settings := public.booking_settings_of(v_business);
  v_from := greatest(p_from, p_now + make_interval(mins => v_settings.min_notice_minutes));
  v_to := least(p_to, p_now + make_interval(days => v_settings.max_advance_days));
  if v_to <= v_from then
    return;
  end if;
  v_first := (v_from at time zone v_zone)::date;

  return query
    with days as (
      select v_first + i as local_date
        from generate_series(0, (v_to at time zone v_zone)::date - v_first) as i
    ),
    open_days as (
      select d.local_date, extract(isodow from d.local_date)::smallint as weekday
        from days d
       where not exists (select 1 from public.availability_time_off t
                          where t.business_id = v_business and d.local_date between t.starts_on and t.ends_on)
    ),
    candidates as (
      select (od.local_date + make_interval(mins => m)) as local_start,
             (od.local_date + make_interval(mins => m)) at time zone v_zone as slot_at
        from open_days od
        join public.availability_rules r on r.business_id = v_business and r.weekday = od.weekday
        cross join lateral generate_series(r.start_minute::integer, r.end_minute - v_session, v_settings.slot_step_minutes) as m
    )
    select c.slot_at
      from candidates c
     where c.slot_at >= v_from
       and c.slot_at < v_to
       and c.slot_at at time zone v_zone = c.local_start
       and (p_check_busy is distinct from true
            or not exists (
              select 1 from public.bookings b
               where b.business_id = v_business
                 and b.status in ('pending', 'approved')
                 and tstzrange(b.starts_at, b.busy_until, '[)')
                     && tstzrange(c.slot_at, c.slot_at + make_interval(mins => v_session + v_settings.buffer_minutes), '[)')))
     order by c.slot_at;
end;
$$;
revoke all on function public.booking_slot_candidates(uuid, timestamptz, timestamptz, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.booking_slot_candidates(uuid, timestamptz, timestamptz, boolean, timestamptz) to service_role;

-- One UTC week of a service's free starts, identical for every viewer, so the Worker caches it
-- (no auth.uid(), no own-service or block logic: booking_menu shows those, booking_create
-- decides them). An unknown, unlisted, paused or archived service, and a business that is not
-- listed or has no usable owner, all answer the same all-null 'unavailable' week, which names
-- nothing. The week may start one week back, absorbing clock skew at the Monday boundary.
create function public.booking_slots_shared(p_service_id uuid, p_week_start date)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_this_monday date := date_trunc('week', now() at time zone 'UTC')::date;
  v_service record;
  v_state text;
  v_from timestamptz;
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 1
     or p_week_start < v_this_monday - 7 or p_week_start > v_this_monday + 7 * 53 then
    perform public.booking_refuse(422, 'booking_range_invalid', 'A week starts on a Monday within the next 53 weeks.');
  end if;

  select s.business_id, s.session_minutes, bp.timezone
    into v_service
    from public.services s
    join public.business_profiles bp on bp.id = s.business_id
   where s.id = p_service_id
     and public.service_is_listed(s.status, s.paused, s.archived_at);
  v_state := case when v_service.business_id is null then 'unavailable'
                  else public.booking_business_state(v_service.business_id) end;

  if v_state = 'unavailable' then
    return jsonb_build_object('bookable', false, 'reason', 'unavailable', 'time_zone', null, 'session_minutes', null,
                              'week_start', p_week_start, 'horizon_ends_at', null, 'slots', '[]'::jsonb);
  end if;
  if v_state = 'no_schedule' then
    return jsonb_build_object('bookable', false, 'reason', 'no_schedule', 'time_zone', v_service.timezone,
                              'session_minutes', v_service.session_minutes, 'week_start', p_week_start,
                              'horizon_ends_at', null, 'slots', '[]'::jsonb);
  end if;

  v_from := p_week_start::timestamp at time zone 'UTC';
  return jsonb_build_object(
    'bookable', true,
    'reason', null,
    'time_zone', v_service.timezone,
    'session_minutes', v_service.session_minutes,
    'week_start', p_week_start,
    'horizon_ends_at', now() + make_interval(days => (public.booking_settings_of(v_service.business_id)).max_advance_days),
    'slots', coalesce((select jsonb_agg(c.starts_at order by c.starts_at)
                         from public.booking_slot_candidates(p_service_id, v_from, v_from + interval '7 days') c), '[]'::jsonb));
end;
$$;
revoke all on function public.booking_slots_shared(uuid, date) from public, anon, authenticated;
grant execute on function public.booking_slots_shared(uuid, date) to service_role;

-- What a business offers to the signed-in viewer. A business that does not exist or is not
-- listed answers 404 to everyone but its owner and admins, the same for both, so hidden pages are
-- never described and ids cannot be told apart. The reason never says whether a block, a ban or
-- a missing owner applies. The owner and admins also see the non-archived services that are not
-- listed, so the page can show their badges.
create function public.booking_menu(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business record;
  v_insider boolean;
  v_state text;
  v_reason text;
  v_video boolean;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to see the services.');
  end if;

  select bp.id, bp.owner_id, bp.status, bp.deactivated_until, bp.timezone, bp.logo_url,
         coalesce(nullif(bp.business_name, ''), nullif(bp.name, '')) as name
    into v_business
    from public.business_profiles bp
   where bp.id = p_business_id;
  v_insider := v_business.owner_id = v_uid or public.is_admin() is true;
  if v_business.id is null
     or (public.business_is_listed(v_business.status, v_business.deactivated_until) is distinct from true
         and v_insider is distinct from true) then
    perform public.booking_refuse(404, 'booking_unavailable', 'This page takes no bookings.');
  end if;

  v_state := public.booking_business_state(v_business.id);
  v_reason := case
    when v_business.owner_id = v_uid then 'own_service'
    when v_state = 'unavailable'
         or public.business_account_blocked(v_uid)
         or public.users_are_blocked(v_uid, v_business.owner_id) then 'unavailable'
    when v_state = 'no_schedule' then 'no_schedule'
  end;
  v_video := public.video_bookings_open(v_business.id);

  return jsonb_build_object(
    'business', jsonb_build_object('id', v_business.id, 'name', v_business.name, 'logo_url', v_business.logo_url,
                                   'owner_id', v_business.owner_id, 'time_zone', v_business.timezone),
    'bookable', v_reason is null,
    'reason', v_reason,
    'video_available', v_video,
    'services', coalesce((
      select jsonb_agg(public.service_public_json(s, v_video, v_reason) order by s.created_at desc, s.id desc)
        from public.services s
       where s.business_id = v_business.id
         and s.archived_at is null
         and (public.service_is_listed(s.status, s.paused, s.archived_at) or v_insider)
    ), '[]'::jsonb));
end;
$$;
revoke all on function public.booking_menu(uuid) from public, anon, authenticated;
grant execute on function public.booking_menu(uuid) to authenticated, service_role;

-- What a booking request must satisfy apart from other bookings: the service and its business take
-- bookings, the caller is neither its owner nor blocked, the mode is offered, and the time is one
-- the schedule offers (rules, step, notice, horizon, days off — not who else booked). Raises the
-- refusal, else returns the terms the booking copies. booking_create calls it before taking the
-- business's lock, so a stream of refused requests (whose rate-limit counts roll back with them)
-- never queues behind real ones, and again under the lock, where service_save and
-- availability_save cannot change the answer and it is authoritative.
create function public.booking_request_terms(p_uid uuid, p_service_id uuid, p_starts_at timestamptz, p_mode text)
returns table (service_id uuid, business_id uuid, time_zone text, session_minutes integer, confirmation text,
               price numeric, currency text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v record;
begin
  select s.id, s.business_id, s.status, s.paused, s.archived_at, s.session_minutes, s.confirmation, s.video_mode,
         s.price, s.currency, bp.owner_id, bp.timezone
    into v
    from public.services s
    join public.business_profiles bp on bp.id = s.business_id
   where s.id = p_service_id;
  if v.owner_id = p_uid then
    perform public.booking_refuse(403, 'booking_own_service', 'This is your own service.');
  end if;
  if v.id is null
     or public.service_is_listed(v.status, v.paused, v.archived_at) is distinct from true
     or public.booking_business_state(v.business_id) is not null
     or public.users_are_blocked(p_uid, v.owner_id) then
    perform public.booking_refuse(404, 'booking_unavailable', 'This service takes no bookings.');
  end if;
  if (v.video_mode = 'off' and p_mode <> 'standard')
     or (v.video_mode = 'only' and p_mode <> 'video')
     or (p_mode = 'video' and public.video_bookings_open(v.business_id) is distinct from true) then
    perform public.booking_refuse(422, 'booking_mode_invalid', 'This service is not offered in that mode.');
  end if;
  if not exists (select 1 from public.booking_slot_candidates(p_service_id, p_starts_at, p_starts_at + interval '1 minute', false) c
                  where c.starts_at = p_starts_at) then
    perform public.booking_refuse(422, 'booking_slot_invalid', 'That time is not offered.');
  end if;
  return query select v.id, v.business_id, v.timezone, v.session_minutes, v.confirmation, v.price, v.currency;
end;
$$;
revoke all on function public.booking_request_terms(uuid, uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.booking_request_terms(uuid, uuid, timestamptz, text) to service_role;

-- A booking request, or a confirmed booking for a service with automatic confirmation. The order
-- is binding: arguments; an identical open booking of the caller is returned unchanged (a retry
-- after a lost response writes nothing and notifies nobody); the gates; the terms; then everything
-- that depends on other bookings runs under the business's advisory lock, so the per-customer caps
-- and the overlap check cannot race. The exclusion constraint stays the final guard. The caps
-- bound what one account can hold and churn: 3 requests waiting and 10 open bookings per
-- specialist; after 3 bookings withdrawn from one specialist in 24 hours, no new one there until
-- the day has passed (booking and withdrawing in a loop is how a specialist would be flooded);
-- and 3 face-to-face sessions made in any 24 hours, cancelled ones included (each one prepares a
-- room the platform pays for).
create function public.booking_create(
  p_service_id uuid, p_starts_at timestamptz, p_mode text, p_note text default null, p_customer_time_zone text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_customer_zone text := btrim(p_customer_time_zone);
  v_id uuid;
  v_business uuid;
  v_terms record;
  v_buffer integer;
  v_status text;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to book.');
  end if;
  if p_mode is null or p_mode not in ('standard', 'video') then
    perform public.booking_refuse(422, 'booking_mode_invalid', 'Choose how the session takes place.');
  end if;
  if v_note is not null and (char_length(v_note) > 500 or public.text_is_clean(v_note) is distinct from true) then
    perform public.booking_refuse(422, 'booking_note_invalid', 'The note is too long or contains invalid characters.');
  end if;
  if p_starts_at is null then
    perform public.booking_refuse(422, 'booking_slot_invalid', 'Choose a time.');
  end if;
  -- The customer's zone is a display hint: kept only when every client can format it.
  if public.is_supported_time_zone(v_customer_zone) is distinct from true then
    v_customer_zone := null;
  end if;

  select b.id into v_id
    from public.bookings b
   where b.user_id = v_uid and b.service_id = p_service_id and b.starts_at = p_starts_at
     and b.mode = p_mode and b.status in ('pending', 'approved')
   limit 1;
  if v_id is not null then
    return (select i.item from public.booking_items(array[v_id], v_uid) i);
  end if;

  if public.has_pending_compliance() is true then
    perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
  end if;
  if public.business_account_blocked(v_uid) is true then
    perform public.booking_refuse(403, 'account_blocked', 'This account cannot book.');
  end if;

  select t.business_id into v_business from public.booking_request_terms(v_uid, p_service_id, p_starts_at, p_mode) t;
  perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));
  -- The same request sent twice at once (a double click, a retry racing its original) waited on the
  -- lock above while the first one wrote: it gets that booking back, not "just booked".
  select b.id into v_id
    from public.bookings b
   where b.user_id = v_uid and b.service_id = p_service_id and b.starts_at = p_starts_at
     and b.mode = p_mode and b.status in ('pending', 'approved')
   limit 1;
  if v_id is not null then
    return (select i.item from public.booking_items(array[v_id], v_uid) i);
  end if;
  select * into v_terms from public.booking_request_terms(v_uid, p_service_id, p_starts_at, p_mode);

  v_status := case when v_terms.confirmation = 'auto' then 'approved' else 'pending' end;
  if v_status = 'pending' and (
       select count(*) from public.bookings b
        where b.user_id = v_uid and b.business_id = v_terms.business_id
          and b.status = 'pending' and b.starts_at > now()) >= 3 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many requests waiting for this specialist.', 'pending');
  end if;
  if (select count(*) from public.bookings b
       where b.user_id = v_uid and b.business_id = v_terms.business_id
         and b.status in ('pending', 'approved') and b.ends_at > now()) >= 10 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many future bookings with this specialist.', 'open');
  end if;
  if (select count(*) from public.bookings b
       where b.user_id = v_uid and b.business_id = v_terms.business_id
         and b.status = 'cancelled' and b.cancelled_by = 'customer'
         and b.cancelled_at > now() - interval '24 hours') >= 3 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many bookings withdrawn with this specialist today.', 'withdrawn');
  end if;
  if p_mode = 'video' and (
       select count(*) from public.bookings b
        where b.user_id = v_uid and b.mode = 'video'
          and b.created_at > now() - interval '24 hours') >= 3 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many face-to-face sessions booked today.', 'video_daily');
  end if;

  v_buffer := (public.booking_settings_of(v_terms.business_id)).buffer_minutes;
  if exists (select 1 from public.bookings b
              where b.business_id = v_terms.business_id
                and b.status in ('pending', 'approved')
                and tstzrange(b.starts_at, b.busy_until, '[)')
                    && tstzrange(p_starts_at, p_starts_at + make_interval(mins => v_terms.session_minutes + v_buffer), '[)')) then
    perform public.booking_refuse(409, 'booking_slot_taken', 'That time was just booked.');
  end if;

  begin
    insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone,
                                 customer_time_zone, duration_minutes, mode, price, currency, decided_at)
    values (v_uid, v_terms.business_id, v_terms.service_id, v_status, p_starts_at,
            p_starts_at + make_interval(mins => v_terms.session_minutes),
            p_starts_at + make_interval(mins => v_terms.session_minutes + v_buffer),
            v_terms.time_zone, v_customer_zone, v_terms.session_minutes, p_mode,
            v_terms.price, v_terms.currency, case when v_status = 'approved' then now() end)
    returning id into v_id;
  exception when exclusion_violation then
    perform public.booking_refuse(409, 'booking_slot_taken', 'That time was just booked.');
  end;
  if v_note is not null then
    insert into public.booking_notes (booking_id, customer_note) values (v_id, v_note);
  end if;

  return (select i.item from public.booking_items(array[v_id], v_uid) i);
end;
$$;
revoke all on function public.booking_create(uuid, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.booking_create(uuid, timestamptz, text, text, text) to authenticated, service_role;

-- The specialist approves or rejects a request of their own business. Approving takes on a
-- commitment, so it carries the gates; rejecting frees the held slot and is never refused for
-- compliance, ban or block. A request whose start has passed is already expired either way.
create function public.booking_decide(p_booking_id uuid, p_decision text, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text;
  v_booking record;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to decide.');
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    perform public.booking_refuse(422, 'booking_decision_invalid', 'Approve or reject.');
  end if;
  if p_decision = 'reject' then
    v_reason := nullif(btrim(coalesce(p_reason, '')), '');
    if v_reason is not null and (char_length(v_reason) > 300 or public.text_is_clean(v_reason) is distinct from true) then
      perform public.booking_refuse(422, 'booking_reason_invalid', 'The reason is too long or contains invalid characters.');
    end if;
  end if;

  select b.id, b.user_id, b.status, b.starts_at
    into v_booking
    from public.bookings b
   where b.id = p_booking_id and b.business_id = public.hub_owned_business_id()
     for update;
  if v_booking.id is null then
    perform public.booking_refuse(404, 'booking_unavailable', 'No such request.');
  end if;

  if p_decision = 'approve' then
    if public.has_pending_compliance() is true then
      perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
    end if;
    if public.business_account_blocked(v_uid) is true then
      perform public.booking_refuse(403, 'account_blocked', 'This account cannot accept bookings.');
    end if;
  end if;
  if v_booking.status is distinct from 'pending' then
    perform public.booking_refuse(409, 'booking_state_invalid', 'This request was already decided.');
  end if;
  if v_booking.starts_at <= now() then
    perform public.booking_refuse(409, 'booking_expired', 'This request has expired.');
  end if;

  -- Rejecting frees a held slot, so it has a budget of its own, well above approving: a flood of
  -- requests (several accounts holding a small specialist's week) must never leave the specialist
  -- unable to clear it, nor use up the approvals of the genuine customers.
  if p_decision = 'approve' then
    if public.business_account_blocked(v_booking.user_id) or public.users_are_blocked(v_uid, v_booking.user_id) then
      perform public.booking_refuse(409, 'booking_unavailable', 'This request can no longer be accepted.');
    end if;
    perform public.community_rate_limit('booking.approve', 60, 3600);
    update public.bookings set status = 'approved', decided_at = now() where id = v_booking.id;
  else
    perform public.community_rate_limit('booking.reject', 300, 3600);
    update public.bookings set status = 'rejected', decided_at = now(), decision_reason = v_reason where id = v_booking.id;
  end if;

  return (select i.item from public.booking_items(array[v_booking.id], v_uid, 'specialist') i);
end;
$$;
revoke all on function public.booking_decide(uuid, text, text) from public, anon, authenticated;
grant execute on function public.booking_decide(uuid, text, text) to authenticated, service_role;

-- Either party leaves a future commitment, never refused for compliance, ban or block. The
-- customer withdraws a request or a confirmed booking, with an optional reason; the specialist
-- cancels a confirmed booking only (a request is rejected instead) and must say why. A caller who
-- is both parties (a legacy self-booking) acts as the customer.
create function public.booking_cancel(p_booking_id uuid, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_booking record;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to cancel.');
  end if;
  if v_reason is not null and (char_length(v_reason) > 300 or public.text_is_clean(v_reason) is distinct from true) then
    perform public.booking_refuse(422, 'booking_reason_invalid', 'The reason is too long or contains invalid characters.');
  end if;

  select b.id, b.user_id, b.status, b.starts_at
    into v_booking
    from public.bookings b
   where b.id = p_booking_id
     and (b.user_id = v_uid or b.business_id = public.hub_owned_business_id())
     for update;
  if v_booking.id is null then
    perform public.booking_refuse(404, 'booking_unavailable', 'No such booking.');
  end if;

  if v_booking.user_id = v_uid then
    if v_booking.status not in ('pending', 'approved') or v_booking.starts_at <= now() then
      perform public.booking_refuse(409, 'booking_state_invalid', 'This booking can no longer be cancelled.');
    end if;
    perform public.community_rate_limit('booking.cancel', 60, 3600);
    update public.bookings
       set status = 'cancelled', cancelled_by = 'customer', cancel_reason = v_reason, cancelled_at = now()
     where id = v_booking.id;
  else
    if v_booking.status is distinct from 'approved' or v_booking.starts_at <= now() then
      perform public.booking_refuse(409, 'booking_state_invalid', 'Only a confirmed future booking can be cancelled; reject a request instead.');
    end if;
    if v_reason is null or char_length(v_reason) < 3 then
      perform public.booking_refuse(422, 'booking_reason_required', 'Tell the customer why.');
    end if;
    -- The specialist's own budget: leaving a commitment must stay possible after a flood.
    perform public.community_rate_limit('booking.cancel_specialist', 300, 3600);
    update public.bookings
       set status = 'cancelled', cancelled_by = 'specialist', cancel_reason = v_reason, cancelled_at = now()
     where id = v_booking.id;
  end if;

  return (select i.item from public.booking_items(array[v_booking.id], v_uid) i);
end;
$$;
revoke all on function public.booking_cancel(uuid, text) from public, anon, authenticated;
grant execute on function public.booking_cancel(uuid, text) to authenticated, service_role;

-- The caller's bookings, one page at a time: as customer (upcoming | past), as specialist of
-- their business (requests | upcoming | history), or every booking between the caller and one
-- other person in either role. Keyset pages ordered by (starts_at, id); the cursor is the last
-- row's start in UTC with microseconds, '|', and its id, and the next page continues strictly
-- after it, so two bookings with the same start are neither skipped nor repeated. "Upcoming" is
-- one predicate everywhere: a pending request still ahead, or an approved booking not yet over.
-- The scope's predicate and direction are chosen from a closed list and the query is planned with
-- the real values, so each scope uses its own index.
create function public.booking_list(
  p_as text default null, p_scope text default null, p_limit integer default 30, p_cursor text default null,
  p_counterpart uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  c_upcoming constant text := '((b.status = ''pending'' and b.starts_at > now()) or (b.status = ''approved'' and b.ends_at > now()))';
  v_uid uuid := auth.uid();
  v_limit integer := least(100, greatest(1, coalesce(p_limit, 30)));
  v_scope text;
  v_where text;
  v_desc boolean;
  v_business uuid;
  v_cursor_at timestamptz;
  v_cursor_id uuid;
  v_page uuid[];
  v_last record;
  v_next text;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to see your bookings.');
  end if;

  if p_counterpart is not null and p_as is null and p_scope is null then
    v_scope := 'counterpart';
  elsif p_counterpart is null
        and ((p_as = 'customer' and p_scope in ('upcoming', 'past'))
             or (p_as = 'specialist' and p_scope in ('requests', 'upcoming', 'history'))) then
    v_scope := p_as || ':' || p_scope;
  else
    perform public.booking_refuse(422, 'booking_list_invalid', 'Ask for one role and scope, or for one counterpart.');
  end if;

  if p_cursor is not null then
    if p_cursor !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      perform public.booking_refuse(422, 'booking_list_invalid', 'Unreadable cursor.');
    end if;
    begin
      v_cursor_at := split_part(p_cursor, '|', 1)::timestamptz;
    exception when invalid_datetime_format or datetime_field_overflow then
      perform public.booking_refuse(422, 'booking_list_invalid', 'Unreadable cursor.');
    end;
    v_cursor_id := split_part(p_cursor, '|', 2)::uuid;
  end if;

  if v_scope <> 'customer:upcoming' and v_scope <> 'customer:past' then
    v_business := public.hub_owned_business_id();
  end if;
  v_where := case v_scope
    when 'customer:upcoming' then 'b.user_id = $1 and ' || c_upcoming
    when 'customer:past' then 'b.user_id = $1 and not ' || c_upcoming
    when 'specialist:requests' then 'b.business_id = $2 and b.status = ''pending'' and b.starts_at > now()'
    when 'specialist:upcoming' then 'b.business_id = $2 and b.status = ''approved'' and b.ends_at > now()'
    when 'specialist:history' then 'b.business_id = $2 and not ' || c_upcoming
    else '((b.user_id = $1 and b.business_id in (select bp.id from public.business_profiles bp where bp.owner_id = $5))'
         || ' or (b.user_id = $5 and b.business_id = $2))'
  end;
  v_desc := v_scope in ('customer:past', 'specialist:history', 'counterpart');

  execute format(
    'select coalesce(array_agg(q.id order by q.starts_at %1$s, q.id %1$s), ''{}'') from ('
    ' select b.id, b.starts_at from public.bookings b where %2$s %3$s'
    ' order by b.starts_at %1$s, b.id %1$s limit $6) q',
    case when v_desc then 'desc' else 'asc' end,
    v_where,
    case when v_cursor_at is null then ''
         when v_desc then 'and (b.starts_at, b.id) < ($3, $4)'
         else 'and (b.starts_at, b.id) > ($3, $4)' end)
    into v_page
    using v_uid, v_business, v_cursor_at, v_cursor_id, p_counterpart, v_limit + 1;

  if cardinality(v_page) > v_limit then
    v_page := v_page[1:v_limit];
    select b.id, b.starts_at into v_last from public.bookings b where b.id = v_page[v_limit];
    v_next := to_char(v_last.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || v_last.id::text;
  end if;

  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(i.item order by u.ord)
        from unnest(v_page) with ordinality as u(id, ord)
        join public.booking_items(v_page, v_uid, case when p_as = 'specialist' then 'specialist' end) i on i.id = u.id
    ), '[]'::jsonb),
    'next_cursor', v_next);
end;
$$;
revoke all on function public.booking_list(text, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.booking_list(text, text, integer, text, uuid) to authenticated, service_role;

-- The owner's services (archived ones excepted), each with what a customer would see (bookable)
-- next to the stored face-to-face mode and its upcoming bookings, plus whether the business is
-- ready to take bookings and the currencies a price may use.
create function public.service_list_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business uuid;
  v_state text;
  v_video boolean;
begin
  if auth.uid() is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to manage your services.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  v_state := public.booking_business_state(v_business);
  v_video := public.video_bookings_open(v_business);

  return jsonb_build_object(
    'business_id', v_business,
    'ready', exists (select 1 from public.business_profiles bp
                      where bp.id = v_business and bp.timezone is not null)
             and exists (select 1 from public.availability_rules r where r.business_id = v_business),
    'video_available', v_video,
    'services', coalesce((
      select jsonb_agg(public.service_public_json(s, v_video, v_state)
                       || jsonb_build_object('video_mode', s.video_mode, 'admin_message', s.admin_message,
                                             'created_at', s.created_at, 'updated_at', s.updated_at,
                                             'upcoming_count', coalesce(u.upcoming, 0))
                       order by s.created_at desc, s.id desc)
        from public.services s
        left join (
          select b.service_id, count(*) as upcoming
            from public.bookings b
           where b.business_id = v_business
             and ((b.status = 'pending' and b.starts_at > now()) or (b.status = 'approved' and b.ends_at > now()))
           group by b.service_id
        ) u on u.service_id = s.id
       where s.business_id = v_business and s.archived_at is null
    ), '[]'::jsonb),
    'currencies', coalesce((
      select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'symbol', c.symbol, 'minor_units', c.minor_units)
                       order by c.sort_order, c.code)
        from public.financial_currencies c
       where c.is_active
    ), '[]'::jsonb));
end;
$$;
revoke all on function public.service_list_mine() from public, anon, authenticated;
grant execute on function public.service_list_mine() to authenticated, service_role;

-- Create a service in the caller's business, or update one of its services as a PATCH (absent
-- keys keep their stored value). A foreign, archived or unknown id answers the same 404, so the
-- function cannot probe ids. An update takes the business's advisory lock before the row lock, the
-- order booking_create uses, so a booking never races a pause, a length, a face-to-face change or
-- an edit that sends the service back to review — and the two cannot deadlock. The moderation trigger
-- decides the status. While video is closed, a new service may only be 'off' and a stored mode
-- may not change to anything else (re-sending the stored value is not a change).
create function public.service_save(p_payload jsonb, p_service_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_service public.services;
  v_key text;
  v_value jsonb;
  v_number numeric;
  v_text text;
  v_minor smallint;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to manage your services.');
  end if;
  if public.has_pending_compliance() is true then
    perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
  end if;
  if public.business_account_blocked(v_uid) is true then
    perform public.booking_refuse(403, 'account_blocked', 'This account cannot manage services.');
  end if;

  v_business := public.hub_owned_business_id();
  if p_service_id is null then
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
    -- A new service starts from the defaults; the payload overrides what it sends.
    v_service.business_id := v_business;
    v_service.description := '';
    v_service.session_minutes := 60;
    v_service.price := 0;
    v_service.confirmation := 'manual';
    v_service.video_mode := 'off';
    v_service.paused := false;
  else
    if v_business is not null then
      perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));
    end if;
    select * into v_service
      from public.services s
     where s.id = p_service_id and s.business_id = v_business and s.archived_at is null
       for update;
    if v_service.id is null then
      perform public.booking_refuse(404, 'service_unavailable', 'No such service.');
    end if;
  end if;

  if jsonb_typeof(p_payload) is distinct from 'object' or (p_service_id is not null and p_payload = '{}'::jsonb) then
    perform public.booking_refuse(422, 'service_payload_invalid', 'Send the fields to save.');
  end if;
  select k into v_key
    from jsonb_object_keys(p_payload) k
   where k not in ('title', 'description', 'session_minutes', 'turnaround_value', 'turnaround_unit', 'price',
                   'currency', 'confirmation', 'video_mode', 'paused')
   limit 1;
  if v_key is not null then
    perform public.booking_refuse(422, 'service_payload_invalid', 'Unknown field.', v_key);
  end if;
  if p_service_id is null and not p_payload ? 'title' then
    perform public.booking_refuse(422, 'service_field_invalid', 'A service needs a title.', 'title');
  end if;

  if p_payload ? 'title' then
    v_value := p_payload -> 'title';
    v_service.title := case when jsonb_typeof(v_value) = 'string' then btrim(v_value #>> '{}') end;
    if v_service.title is null or char_length(v_service.title) not between 3 and 120
       or public.text_is_clean(v_service.title) is distinct from true then
      perform public.booking_refuse(422, 'service_field_invalid', 'The title takes 3 to 120 characters.', 'title');
    end if;
  end if;

  if p_payload ? 'description' then
    v_value := p_payload -> 'description';
    v_service.description := case when jsonb_typeof(v_value) = 'string' then btrim(v_value #>> '{}') end;
    if v_service.description is null or char_length(v_service.description) > 2000
       or public.text_is_clean(v_service.description) is distinct from true then
      perform public.booking_refuse(422, 'service_field_invalid', 'The description takes at most 2000 characters.', 'description');
    end if;
  end if;

  if p_payload ? 'session_minutes' then
    v_value := p_payload -> 'session_minutes';
    v_number := case when jsonb_typeof(v_value) = 'number' then (v_value #>> '{}')::numeric end;
    if v_number is null or v_number not in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240) then
      perform public.booking_refuse(422, 'service_field_invalid', 'Choose a session length.', 'session_minutes');
    end if;
    v_service.session_minutes := v_number;
  end if;

  -- The turnaround's value and unit travel together: both set, or both null to clear it.
  if p_payload ? 'turnaround_value' or p_payload ? 'turnaround_unit' then
    if not p_payload ? 'turnaround_unit' then
      perform public.booking_refuse(422, 'service_field_invalid', 'Send the turnaround unit with its value.', 'turnaround_unit');
    end if;
    if not p_payload ? 'turnaround_value' then
      perform public.booking_refuse(422, 'service_field_invalid', 'Send the turnaround value with its unit.', 'turnaround_value');
    end if;
    v_value := p_payload -> 'turnaround_value';
    v_number := case when jsonb_typeof(v_value) = 'number' then (v_value #>> '{}')::numeric end;
    v_service.turnaround_unit := case when jsonb_typeof(p_payload -> 'turnaround_unit') = 'string' then p_payload ->> 'turnaround_unit' end;
    if jsonb_typeof(v_value) = 'null' and jsonb_typeof(p_payload -> 'turnaround_unit') = 'null' then
      v_service.turnaround_value := null;
    elsif v_number is null or v_number <> trunc(v_number) or v_number not between 1 and 365 then
      perform public.booking_refuse(422, 'service_field_invalid', 'The turnaround is 1 to 365 days, weeks or months.', 'turnaround_value');
    elsif v_service.turnaround_unit is null or v_service.turnaround_unit not in ('days', 'weeks', 'months') then
      perform public.booking_refuse(422, 'service_field_invalid', 'The turnaround is 1 to 365 days, weeks or months.', 'turnaround_unit');
    else
      v_service.turnaround_value := v_number;
    end if;
  end if;

  if p_payload ? 'price' then
    v_value := p_payload -> 'price';
    v_number := case when jsonb_typeof(v_value) = 'number' then (v_value #>> '{}')::numeric end;
    if v_number is null or v_number < 0 or v_number >= 1e10 or v_number <> round(v_number, 2) then
      perform public.booking_refuse(422, 'service_field_invalid', 'Enter a valid price.', 'price');
    end if;
    v_service.price := v_number;
  end if;

  -- The currency is the payload's when sent, else the stored one; a price needs an active one and
  -- may not carry more decimals than it has; free stores none.
  if p_payload ? 'currency' then
    v_value := p_payload -> 'currency';
    if jsonb_typeof(v_value) not in ('string', 'null') then
      perform public.booking_refuse(422, 'service_field_invalid', 'Choose a currency.', 'currency');
    end if;
    v_service.currency := v_value #>> '{}';
  end if;
  if v_service.price > 0 then
    select c.minor_units into v_minor
      from public.financial_currencies c
     where c.code = v_service.currency and c.is_active;
    if v_minor is null then
      perform public.booking_refuse(422, 'service_field_invalid', 'Choose a currency.', 'currency');
    end if;
    if v_service.price <> round(v_service.price, v_minor) then
      perform public.booking_refuse(422, 'service_field_invalid', 'This currency takes fewer decimals.',
                                    case when p_payload ? 'price' then 'price' else 'currency' end);
    end if;
  else
    v_service.currency := null;
  end if;

  if p_payload ? 'confirmation' then
    v_service.confirmation := case when jsonb_typeof(p_payload -> 'confirmation') = 'string' then p_payload ->> 'confirmation' end;
    if v_service.confirmation is null or v_service.confirmation not in ('manual', 'auto') then
      perform public.booking_refuse(422, 'service_field_invalid', 'Choose how bookings are confirmed.', 'confirmation');
    end if;
  end if;

  if p_payload ? 'video_mode' then
    v_value := p_payload -> 'video_mode';
    v_text := case when jsonb_typeof(v_value) = 'string' then v_value #>> '{}' end;
    if v_text is null or v_text not in ('off', 'optional', 'only')
       or (v_text <> 'off'
           and (p_service_id is null or v_text is distinct from v_service.video_mode)
           and public.video_bookings_open(v_service.business_id) is distinct from true) then
      perform public.booking_refuse(422, 'service_field_invalid', 'This face-to-face mode is not available.', 'video_mode');
    end if;
    v_service.video_mode := v_text;
  end if;

  if p_payload ? 'paused' then
    if jsonb_typeof(p_payload -> 'paused') is distinct from 'boolean' then
      perform public.booking_refuse(422, 'service_field_invalid', 'Paused is true or false.', 'paused');
    end if;
    v_service.paused := (p_payload ->> 'paused')::boolean;
  end if;

  perform public.community_rate_limit('service.save', 30, 3600);

  if p_service_id is null then
    insert into public.services (business_id, title, description, session_minutes, turnaround_value, turnaround_unit,
                                 price, currency, confirmation, video_mode, paused)
    values (v_service.business_id, v_service.title, v_service.description, v_service.session_minutes,
            v_service.turnaround_value, v_service.turnaround_unit, v_service.price, v_service.currency,
            v_service.confirmation, v_service.video_mode, v_service.paused)
    returning id into v_service.id;
  else
    update public.services
       set title = v_service.title, description = v_service.description,
           session_minutes = v_service.session_minutes, turnaround_value = v_service.turnaround_value,
           turnaround_unit = v_service.turnaround_unit, price = v_service.price, currency = v_service.currency,
           confirmation = v_service.confirmation, video_mode = v_service.video_mode, paused = v_service.paused
     where id = v_service.id;
  end if;

  return (select e.value from jsonb_array_elements(public.service_list_mine() -> 'services') as e(value)
           where e.value ->> 'id' = v_service.id::text);
end;
$$;
revoke all on function public.service_save(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.service_save(jsonb, uuid) to authenticated, service_role;

-- Remove a service of the caller's business: refused while it has upcoming bookings (the count is
-- the details); deleted when it was never booked; otherwise archived (and paused), because its
-- past bookings still name it. Archiving never changes the status.
create function public.service_remove(p_service_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_service_id uuid;
  v_upcoming integer;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to manage your services.');
  end if;
  if public.has_pending_compliance() is true then
    perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
  end if;
  if public.business_account_blocked(v_uid) is true then
    perform public.booking_refuse(403, 'account_blocked', 'This account cannot manage services.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'service_unavailable', 'No such service.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));

  select s.id into v_service_id
    from public.services s
   where s.id = p_service_id and s.business_id = v_business and s.archived_at is null
     for update;
  if v_service_id is null then
    perform public.booking_refuse(404, 'service_unavailable', 'No such service.');
  end if;

  select count(*) into v_upcoming
    from public.bookings b
   where b.service_id = v_service_id
     and ((b.status = 'pending' and b.starts_at > now()) or (b.status = 'approved' and b.ends_at > now()));
  if v_upcoming > 0 then
    perform public.booking_refuse(409, 'service_has_upcoming_bookings', 'Cancel or finish its upcoming bookings first.', v_upcoming::text);
  end if;

  if not exists (select 1 from public.bookings b where b.service_id = v_service_id) then
    delete from public.services where id = v_service_id;
    return jsonb_build_object('result', 'deleted');
  end if;
  update public.services set archived_at = now(), paused = true where id = v_service_id;
  return jsonb_build_object('result', 'archived');
end;
$$;
revoke all on function public.service_remove(uuid) from public, anon, authenticated;
grant execute on function public.service_remove(uuid) to authenticated, service_role;

-- The owner's schedule: zone, settings (the defaults when never saved), weekly rules, and the
-- days off that end today or later in the business's own calendar.
create function public.availability_get()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business uuid;
  v_zone text;
  v_settings public.booking_settings;
begin
  if auth.uid() is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to manage your schedule.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  select bp.timezone into v_zone from public.business_profiles bp where bp.id = v_business;
  v_settings := public.booking_settings_of(v_business);

  return jsonb_build_object(
    'time_zone', v_zone,
    'ready', v_zone is not null and exists (select 1 from public.availability_rules r where r.business_id = v_business),
    'settings', jsonb_build_object(
      'min_notice_minutes', v_settings.min_notice_minutes,
      'max_advance_days', v_settings.max_advance_days,
      'buffer_minutes', v_settings.buffer_minutes,
      'slot_step_minutes', v_settings.slot_step_minutes),
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object('weekday', r.weekday, 'start_minute', r.start_minute, 'end_minute', r.end_minute)
                       order by r.weekday, r.start_minute)
        from public.availability_rules r
       where r.business_id = v_business
    ), '[]'::jsonb),
    'time_off', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'starts_on', t.starts_on, 'ends_on', t.ends_on, 'note', t.note)
                       order by t.starts_on, t.id)
        from public.availability_time_off t
       where t.business_id = v_business
         and t.ends_on >= (now() at time zone coalesce(v_zone, 'UTC'))::date
    ), '[]'::jsonb));
end;
$$;
revoke all on function public.availability_get() from public, anon, authenticated;
grant execute on function public.availability_get() to authenticated, service_role;

-- Save the whole schedule at once: zone, settings, the weekly rules (replaced) and the future days
-- off (replaced; past ones are kept). The first save in a zone also re-anchors the business's
-- future zone_assumed bookings to the same wall clock in that zone, once. Changing the zone or the
-- rules never moves any other booking: the bookings that now fall outside the schedule are
-- returned as conflicts (at most 50) for the specialist to handle, and never block the save.
create function public.availability_save(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  c_settings constant text[] := array['buffer_minutes', 'max_advance_days', 'min_notice_minutes', 'slot_step_minutes'];
  v_uid uuid := auth.uid();
  v_business uuid;
  v_zone text;
  v_settings jsonb;
  v_rules jsonb;
  v_time_off jsonb;
  v_item jsonb;
  v_key text;
  v_number numeric;
  v_weekdays smallint[] := '{}';
  v_starts smallint[] := '{}';
  v_ends smallint[] := '{}';
  v_off_from text[] := '{}';
  v_off_to text[] := '{}';
  v_off_notes text[] := '{}';
  v_off_from_dates date[];
  v_off_to_dates date[];
  v_note text;
  v_today date;
  v_conflicts jsonb;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to manage your schedule.');
  end if;
  if public.has_pending_compliance() is true then
    perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
  end if;
  if public.business_account_blocked(v_uid) is true then
    perform public.booking_refuse(403, 'account_blocked', 'This account cannot manage a schedule.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;

  if jsonb_typeof(p_payload -> 'time_zone') is distinct from 'string'
     or public.is_supported_time_zone(p_payload ->> 'time_zone') is distinct from true then
    perform public.booking_refuse(422, 'timezone_invalid', 'Choose a time zone from the list.');
  end if;
  v_zone := p_payload ->> 'time_zone';
  v_today := (now() at time zone v_zone)::date;

  -- settings: exactly its four keys, each an integer within its column's check.
  v_settings := p_payload -> 'settings';
  if jsonb_typeof(v_settings) is distinct from 'object' then
    perform public.booking_refuse(422, 'availability_settings_invalid', 'Send the booking rules.');
  end if;
  select k into v_key from jsonb_object_keys(v_settings) k where k <> all (c_settings) limit 1;
  if v_key is not null then
    perform public.booking_refuse(422, 'availability_settings_invalid', 'Unknown booking rule.', v_key);
  end if;
  foreach v_key in array c_settings loop
    -- Digits only: a JSON 240.0 is equal to 240 but its text does not cast to integer below.
    v_number := case when jsonb_typeof(v_settings -> v_key) = 'number' and (v_settings ->> v_key) ~ '^[0-9]+$'
                     then (v_settings ->> v_key)::numeric end;
    if v_number is null
       or (v_key = 'min_notice_minutes' and v_number not between 0 and 10080)
       or (v_key = 'max_advance_days' and v_number not between 1 and 365)
       or (v_key = 'buffer_minutes' and (v_number not between 0 and 120 or v_number % 5 <> 0))
       or (v_key = 'slot_step_minutes' and v_number not in (15, 30, 60)) then
      perform public.booking_refuse(422, 'availability_settings_invalid', 'Invalid booking rule.', v_key);
    end if;
  end loop;

  -- rules: exactly {weekday, start_minute, end_minute}, quarter hours, ordered, at most 12 a day
  -- and 84 in all, no overlap within a day.
  v_rules := p_payload -> 'rules';
  if jsonb_typeof(v_rules) is distinct from 'array' or jsonb_array_length(v_rules) > 84 then
    perform public.booking_refuse(422, 'availability_rules_invalid', 'Send at most 84 weekly intervals.');
  end if;
  for v_item in select value from jsonb_array_elements(v_rules) loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      perform public.booking_refuse(422, 'availability_rules_invalid', 'Invalid weekly interval.');
    end if;
    if (select array_agg(k order by k) from jsonb_object_keys(v_item) k) is distinct from array['end_minute', 'start_minute', 'weekday'] then
      perform public.booking_refuse(422, 'availability_rules_invalid', 'Invalid weekly interval.');
    end if;
    if jsonb_typeof(v_item -> 'weekday') is distinct from 'number'
       or jsonb_typeof(v_item -> 'start_minute') is distinct from 'number'
       or jsonb_typeof(v_item -> 'end_minute') is distinct from 'number'
       or (v_item ->> 'weekday') !~ '^[0-9]+$'
       or (v_item ->> 'start_minute') !~ '^[0-9]+$'
       or (v_item ->> 'end_minute') !~ '^[0-9]+$' then
      perform public.booking_refuse(422, 'availability_rules_invalid', 'Invalid weekly interval.');
    end if;
    if (v_item ->> 'weekday')::numeric not in (1, 2, 3, 4, 5, 6, 7)
       or (v_item ->> 'start_minute')::numeric % 15 <> 0 or (v_item ->> 'end_minute')::numeric % 15 <> 0
       or (v_item ->> 'start_minute')::numeric < 0 or (v_item ->> 'end_minute')::numeric > 1440
       or (v_item ->> 'start_minute')::numeric >= (v_item ->> 'end_minute')::numeric then
      perform public.booking_refuse(422, 'availability_rules_invalid', 'Invalid weekly interval.');
    end if;
    v_weekdays := v_weekdays || (v_item ->> 'weekday')::smallint;
    v_starts := v_starts || (v_item ->> 'start_minute')::smallint;
    v_ends := v_ends || (v_item ->> 'end_minute')::smallint;
  end loop;
  if exists (
       select 1
         from (select r.start_minute,
                      lag(r.end_minute) over (partition by r.weekday order by r.start_minute) as previous_end,
                      count(*) over (partition by r.weekday) as per_day
                 from unnest(v_weekdays, v_starts, v_ends) as r(weekday, start_minute, end_minute)) x
        where x.previous_end > x.start_minute or x.per_day > 12) then
    perform public.booking_refuse(422, 'availability_rules_invalid', 'Weekly intervals overlap or exceed 12 a day.');
  end if;

  -- time_off: at most 50 ranges of whole local days, each ending today or later in the saved zone,
  -- each at most 366 days long; an `id` the client echoes back is ignored.
  v_time_off := p_payload -> 'time_off';
  if jsonb_typeof(v_time_off) is distinct from 'array' or jsonb_array_length(v_time_off) > 50 then
    perform public.booking_refuse(422, 'availability_time_off_invalid', 'Send at most 50 days-off ranges.');
  end if;
  for v_item in select value from jsonb_array_elements(v_time_off) loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      perform public.booking_refuse(422, 'availability_time_off_invalid', 'Invalid days-off range.');
    end if;
    if exists (select 1 from jsonb_object_keys(v_item) k where k not in ('starts_on', 'ends_on', 'note', 'id'))
       or jsonb_typeof(v_item -> 'starts_on') is distinct from 'string'
       or jsonb_typeof(v_item -> 'ends_on') is distinct from 'string'
       or (v_item ->> 'starts_on') !~ '^\d{4}-\d{2}-\d{2}$'
       or (v_item ->> 'ends_on') !~ '^\d{4}-\d{2}-\d{2}$'
       or coalesce(jsonb_typeof(v_item -> 'note'), 'null') not in ('string', 'null') then
      perform public.booking_refuse(422, 'availability_time_off_invalid', 'Invalid days-off range.');
    end if;
    v_note := nullif(btrim(coalesce(v_item ->> 'note', '')), '');
    if v_note is not null and (char_length(v_note) > 120 or public.text_is_clean(v_note) is distinct from true) then
      perform public.booking_refuse(422, 'availability_time_off_invalid', 'The note takes at most 120 characters.');
    end if;
    v_off_from := v_off_from || (v_item ->> 'starts_on');
    v_off_to := v_off_to || (v_item ->> 'ends_on');
    v_off_notes := v_off_notes || v_note;
  end loop;
  begin
    v_off_from_dates := v_off_from::date[];
    v_off_to_dates := v_off_to::date[];
  exception when invalid_datetime_format or datetime_field_overflow then
    perform public.booking_refuse(422, 'availability_time_off_invalid', 'Invalid date.');
  end;
  if exists (select 1 from unnest(v_off_from_dates, v_off_to_dates) as t(starts_on, ends_on)
              where t.ends_on < t.starts_on or t.ends_on - t.starts_on > 366 or t.ends_on < v_today) then
    perform public.booking_refuse(422, 'availability_time_off_invalid', 'A days-off range ends before it starts, lasts over a year or is past.');
  end if;

  perform public.community_rate_limit('availability.save', 30, 3600);

  -- The writes run under the business's lock, the one booking_create holds while it checks a time:
  -- a booking never lands on a day off saved at the same moment, and two saves (two tabs) never
  -- interleave their delete-and-insert.
  perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));

  insert into public.booking_settings (business_id, min_notice_minutes, max_advance_days, buffer_minutes, slot_step_minutes)
  values (v_business, (v_settings ->> 'min_notice_minutes')::integer, (v_settings ->> 'max_advance_days')::integer,
          (v_settings ->> 'buffer_minutes')::integer, (v_settings ->> 'slot_step_minutes')::integer)
  on conflict (business_id) do update
    set min_notice_minutes = excluded.min_notice_minutes, max_advance_days = excluded.max_advance_days,
        buffer_minutes = excluded.buffer_minutes, slot_step_minutes = excluded.slot_step_minutes, updated_at = now();

  update public.business_profiles set timezone = v_zone where id = v_business and timezone is distinct from v_zone;

  delete from public.availability_rules where business_id = v_business;
  insert into public.availability_rules (business_id, weekday, start_minute, end_minute)
  select v_business, r.weekday, r.start_minute, r.end_minute
    from unnest(v_weekdays, v_starts, v_ends) as r(weekday, start_minute, end_minute);

  delete from public.availability_time_off where business_id = v_business and ends_on >= v_today;
  insert into public.availability_time_off (business_id, starts_on, ends_on, note)
  select v_business, t.starts_on, t.ends_on, t.note
    from unnest(v_off_from_dates, v_off_to_dates, v_off_notes) as t(starts_on, ends_on, note);

  -- The legacy rows of a zone-less business carry the agreed wall clock read as UTC: the same
  -- wall clock in the saved zone is what was agreed. The end and the buffer move by the start's
  -- shift, so the length never changes, even across a daylight-saving change. Should two of them
  -- land on the same time once read in the zone, none moves: they are reported below for the
  -- specialist to settle, and the business takes no new booking until they are.
  begin
    update public.bookings b
       set starts_at = b.starts_at + (((b.starts_at at time zone 'UTC') at time zone v_zone) - b.starts_at),
           ends_at = b.ends_at + (((b.starts_at at time zone 'UTC') at time zone v_zone) - b.starts_at),
           busy_until = b.busy_until + (((b.starts_at at time zone 'UTC') at time zone v_zone) - b.starts_at),
           time_zone = v_zone,
           zone_assumed = false
     where b.business_id = v_business
       and b.zone_assumed
       and b.status in ('pending', 'approved')
       and b.starts_at > now();
  exception when exclusion_violation then
    null;
  end;

  -- A future open booking conflicts when it is still read as UTC (above), when its local day (in
  -- the saved zone) is a day off, or when no rule of its local weekday contains it whole.
  select coalesce(jsonb_agg(jsonb_build_object('booking_id', c.id, 'starts_at', c.starts_at, 'status', c.status)
                            order by c.starts_at, c.id), '[]'::jsonb)
    into v_conflicts
    from (
      select b.id, b.starts_at, b.status
        from public.bookings b
        cross join lateral (select b.starts_at at time zone v_zone as local_start) l
        cross join lateral (select extract(hour from l.local_start) * 60 + extract(minute from l.local_start) as minute) m
       where b.business_id = v_business
         and b.status in ('pending', 'approved')
         and b.starts_at > now()
         and (b.zone_assumed
              or exists (select 1 from public.availability_time_off t
                          where t.business_id = v_business and l.local_start::date between t.starts_on and t.ends_on)
              or not exists (select 1 from public.availability_rules r
                              where r.business_id = v_business
                                and r.weekday = extract(isodow from l.local_start)
                                and r.start_minute <= m.minute
                                and r.end_minute >= m.minute + b.duration_minutes))
       order by b.starts_at, b.id
       limit 50
    ) c;

  return public.availability_get() || jsonb_build_object('conflicts', v_conflicts);
end;
$$;
revoke all on function public.availability_save(jsonb) from public, anon, authenticated;
grant execute on function public.availability_save(jsonb) to authenticated, service_role;

-- The Worker's first DB job of every tick: expire requests whose start passed, complete
-- appointments over for 30 minutes, and cancel the future bookings of a business whose owner is
-- gone (a banned owner's bookings are left to staff). Each action is ONE statement over at most
-- 500 rows taken through an index in start order, skipping rows another transaction holds, so it
-- is bounded, idempotent and safe to run twice at once. The statement-level notifier writes each
-- action's notifications in one INSERT.
create function public.booking_housekeeping()
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_expired integer;
  v_completed integer;
  v_unavailable integer;
begin
  with picked as (
    select b.id from public.bookings b
     where b.status = 'pending' and b.starts_at <= now()
     order by b.starts_at
     limit 500
       for update skip locked
  )
  update public.bookings b
     set status = 'cancelled', cancelled_by = 'system', cancel_reason = 'expired', cancelled_at = now()
    from picked
   where b.id = picked.id;
  get diagnostics v_expired = row_count;

  -- ends_at > starts_at, so an appointment over for 30 minutes also started over 30 minutes ago:
  -- the start bound lets the approved-by-start index find them.
  with picked as (
    select b.id from public.bookings b
     where b.status = 'approved'
       and b.starts_at <= now() - interval '30 minutes'
       and b.ends_at + interval '30 minutes' <= now()
     order by b.starts_at
     limit 500
       for update skip locked
  )
  update public.bookings b
     set status = 'completed'
    from picked
   where b.id = picked.id;
  get diagnostics v_completed = row_count;

  with picked as (
    select b.id from public.business_profiles bp
      join public.bookings b on b.business_id = bp.id
     where bp.owner_id is null
       and b.status in ('pending', 'approved')
       and b.starts_at > now()
     order by b.starts_at
     limit 500
       for update of b skip locked
  )
  update public.bookings b
     set status = 'cancelled', cancelled_by = 'system', cancel_reason = 'specialist_unavailable', cancelled_at = now()
    from picked
   where b.id = picked.id;
  get diagnostics v_unavailable = row_count;

  return jsonb_build_object('expired', v_expired, 'completed', v_completed, 'specialist_unavailable', v_unavailable);
end;
$$;
revoke all on function public.booking_housekeeping() from public, anon, authenticated;
grant execute on function public.booking_housekeeping() to service_role;

-- Every writer of business_profiles.timezone (availability_save, and owners through REST) is held
-- to the same supported zones. Live mode (INVOKER), search_path and privileges kept.
create or replace function public.validate_business_timezone()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public'
as $function$
begin
  if new.timezone is not null then
    new.timezone := btrim(new.timezone);
    if new.timezone = '' then
      new.timezone := null;
    elsif public.is_supported_time_zone(new.timezone) is distinct from true then
      raise exception 'Fuso horário inválido: %', new.timezone using errcode = '22023';
    end if;
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 11. Re-project every service's search document with the new visibility and link, and ask the
--     owner of every business that has an active service to set its zone and confirm its schedule
--     (no business has a zone today, so none takes bookings until its owner does).
-- ---------------------------------------------------------------------------
select public.search_project_entity('service', s.id) from public.services s;

insert into public.notifications (
  user_id, business_id, type, title, content, status, email_status, email_params, link_path, scheduled_for, is_read, dedupe_key)
select bp.owner_id, bp.id, 'scheduling_setup', m.subject, m.body, 'pending', 'pending',
       jsonb_strip_nulls(jsonb_build_object('kind', 'scheduling_setup', 'lang', l.lang,
                                            'business_name', coalesce(nullif(bp.business_name, ''), nullif(bp.name, '')))),
       '/dashboard?section=availability', now(), false, 'scheduling_setup:' || bp.id
  from public.business_profiles bp
  join public.profiles p on p.id = bp.owner_id
  -- The recipient's language, by booking_notifications_write's rule.
  cross join lateral (
    select lower(left(coalesce(nullif(btrim(p.preferred_language), ''), nullif(btrim(p.language), ''), 'pt'), 2)) as code
  ) lc
  cross join lateral (select case when lc.code in ('en', 'pt', 'fr', 'es') then lc.code else 'pt' end as lang) l
  cross join lateral public.render_notification_email('scheduling_setup', l.lang, '{}'::jsonb) m
 where exists (select 1 from public.services s
                where s.business_id = bp.id and s.status = 'active' and s.archived_at is null)
on conflict (dedupe_key) do nothing;

notify pgrst, 'reload schema';
