-- Bookings: the rules move from the browser into the database.
--
-- Architecture audit of 2026-10-05, finding HIGH "bookings without guaranteed integrity".
-- Until now a booking was a row the browser wrote and the browser policed:
--   * `status` had no default, no constraint and no guard. `bookings_insert_user` checks only
--     user_id and `bookings_update` lets the customer rewrite the whole row, so a customer
--     could insert a booking that was already 'approved', or approve their own request;
--   * nothing stopped two confirmed bookings for the same service, day and hour;
--   * "is this hour taken?" was asked by the browser under RLS, which hides everyone else's
--     bookings from the customer — a taken hour looked free.
--
-- What is true after this migration, whichever client writes the row:
--   1. A booking is born 'pending', by the caller, for an ACTIVE service of the ACTIVE
--      business it names, on a day and hour that service offers, and never for a slot that
--      is already confirmed.
--   2. Only the business owner approves, rejects, completes or cancels. The customer may
--      withdraw (status 'cancelled', or delete as before). Nobody edits who, what or when.
--   3. One confirmed booking per (service, day, hour): a unique index, so it holds when two
--      approvals race, not only in the common case.
--   4. One open request per customer per slot: a double tap cannot create two rows.
--   5. The hours already taken are readable through one function that returns hours only.
--
-- Compatible with the frontend that is live today: it inserts status 'pending' with the
-- caller's user_id, and only business owners update status. Nothing is revoked and no policy
-- changes, so there is no deploy-order trap; the guards only refuse what was never legitimate.
--
-- Verified against production before writing (2026-10-05): 17 rows, no NULLs in any column,
-- statuses {approved, rejected, pending}, no two confirmed rows on one slot, no duplicate
-- open request, every booking's service belongs to its business, and no database function
-- writes this table.

-- ---------------------------------------------------------------------------
-- Shape: what a row may contain at all.
-- ---------------------------------------------------------------------------
alter table public.bookings alter column status set default 'pending';
alter table public.bookings alter column status set not null;
alter table public.bookings alter column user_id set not null;
alter table public.bookings alter column business_id set not null;
alter table public.bookings alter column booking_date set not null;
alter table public.bookings alter column booking_time set not null;
-- service_id stays nullable: its foreign key is ON DELETE SET NULL, so a booking outlives
-- the service it was made for.

alter table public.bookings
  add constraint bookings_status_known
  check (status in ('pending', 'approved', 'rejected', 'cancelled', 'completed'));

-- A slot is taken once a booking for it is confirmed, and stays taken after the appointment
-- happened ('completed'). Rows whose service was deleted (service_id NULL) never collide.
create unique index bookings_one_confirmed_per_slot
  on public.bookings (service_id, booking_date, booking_time)
  where status in ('approved', 'completed');

create unique index bookings_one_open_request_per_customer
  on public.bookings (user_id, service_id, booking_date, booking_time)
  where status = 'pending';

-- ---------------------------------------------------------------------------
-- Refusals the browser can tell apart.
--
-- Same PostgREST convention as enforce_write_rate_limit(): SQLSTATE 'PGRST' turns into a real
-- HTTP status, and `hint` is the stable identifier the client translates. From plain SQL it
-- is simply an aborting error.
-- ---------------------------------------------------------------------------
create or replace function public.booking_refuse(p_status integer, p_hint text, p_message text)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise sqlstate 'PGRST' using
    message = json_build_object('code', p_status::text, 'message', p_message, 'hint', p_hint)::text,
    detail  = json_build_object('status', p_status, 'headers', json_build_object())::text;
end;
$$;

revoke all on function public.booking_refuse(integer, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- INSERT: a request, never a confirmation.
-- ---------------------------------------------------------------------------
create or replace function public.bookings_guard_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid              uuid := auth.uid();
  v_service_business uuid;
  v_service_status   text;
  v_days             text[];
  v_hours            text[];
  v_owner            uuid;
  v_business_status  text;
begin
  -- Trusted server-side paths (migrations, admin SQL, a service-role job) carry no JWT and
  -- are not the caller this guards against. `anon` has no grant on the table at all.
  if v_uid is null then
    return new;
  end if;

  -- RLS says the same about user_id; saying it here first means none of the lookups below
  -- can be turned into a question about somebody else's bookings.
  if new.user_id is distinct from v_uid then
    perform public.booking_refuse(403, 'booking_forbidden', 'A booking is requested by the person it is for.');
  end if;

  new.status := coalesce(new.status, 'pending');
  if new.status <> 'pending' then
    perform public.booking_refuse(403, 'booking_forbidden', 'A booking starts as a pending request.');
  end if;
  new.created_at := now();

  if new.service_id is null or new.business_id is null
     or new.booking_date is null or new.booking_time is null then
    perform public.booking_refuse(422, 'booking_invalid_slot', 'A booking needs a service, a day and an hour.');
  end if;

  -- Whole minutes, so 09:00:00 and 09:00:30 are one slot to the unique indexes.
  new.booking_time := make_time(
    extract(hour from new.booking_time)::integer,
    extract(minute from new.booking_time)::integer,
    0);

  select s.business_id, s.status, s.available_days, s.available_hours
    into v_service_business, v_service_status, v_days, v_hours
    from public.services s
   where s.id = new.service_id;

  select bp.owner_id, bp.status
    into v_owner, v_business_status
    from public.business_profiles bp
   where bp.id = new.business_id;

  -- One answer for "no such service", "not this business's service", "not open to the
  -- public" (the same status = 'active' the public read policies use) and "one of you has
  -- blocked the other". The caller cannot tell which, so a block stays silent.
  if v_service_business is null
     or v_service_business <> new.business_id
     or v_service_status is distinct from 'active'
     or v_business_status is distinct from 'active'
     or (v_owner is not null and public.users_are_blocked(v_uid, v_owner)) then
    perform public.booking_refuse(409, 'booking_unavailable', 'This service is not available for booking.');
  end if;

  -- The day window is lenient by one day on the past side: the caller's "today" can still be
  -- the server's "yesterday".
  if new.booking_date < current_date - 1 or new.booking_date > current_date + 366 then
    perform public.booking_refuse(422, 'booking_invalid_slot', 'That day cannot be booked.');
  end if;

  -- Two editors write available_days: full English names ('Monday') and short keys ('mon').
  -- Both reduce to the same three letters.
  if not exists (
    select 1 from unnest(coalesce(v_days, '{}'::text[])) as d
     where lower(left(btrim(d), 3)) = lower(to_char(new.booking_date, 'Dy'))
  ) then
    perform public.booking_refuse(422, 'booking_invalid_slot', 'The service is not offered on that day.');
  end if;

  -- A service that lists its hours takes bookings at those hours only. One that lists none
  -- takes whole hours, which is what the booking screen offers for it.
  if cardinality(coalesce(v_hours, '{}'::text[])) > 0 then
    if not exists (
      select 1 from unnest(v_hours) as h
       where left(btrim(h), 5) = to_char(new.booking_time, 'HH24:MI')
    ) then
      perform public.booking_refuse(422, 'booking_invalid_slot', 'The service is not offered at that hour.');
    end if;
  elsif extract(minute from new.booking_time) <> 0 then
    perform public.booking_refuse(422, 'booking_invalid_slot', 'The service is not offered at that hour.');
  end if;

  if exists (
    select 1 from public.bookings b
     where b.service_id = new.service_id
       and b.booking_date = new.booking_date
       and b.booking_time = new.booking_time
       and b.status in ('approved', 'completed')
  ) then
    perform public.booking_refuse(409, 'booking_slot_taken', 'That hour is already booked.');
  end if;

  -- The unique index is what holds under a race; this is the readable answer the rest of
  -- the time.
  if exists (
    select 1 from public.bookings b
     where b.user_id = new.user_id
       and b.service_id = new.service_id
       and b.booking_date = new.booking_date
       and b.booking_time = new.booking_time
       and b.status = 'pending'
  ) then
    perform public.booking_refuse(409, 'booking_already_requested', 'You have already requested that hour.');
  end if;

  return new;
end;
$$;

revoke all on function public.bookings_guard_insert() from public, anon, authenticated;

drop trigger if exists bookings_guard_insert on public.bookings;
create trigger bookings_guard_insert
  before insert on public.bookings
  for each row execute function public.bookings_guard_insert();

-- ---------------------------------------------------------------------------
-- UPDATE: only the status moves, and only by whoever may move it.
-- ---------------------------------------------------------------------------
create or replace function public.bookings_guard_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.business_id is distinct from old.business_id
     or new.booking_date is distinct from old.booking_date
     or new.booking_time is distinct from old.booking_time
     or new.created_at is distinct from old.created_at
     -- Deleting a service sets service_id to NULL on its bookings through the foreign key.
     -- That update runs inside the key's own trigger (depth > 1); it is the one change to
     -- "what" that is not a client edit.
     or (new.service_id is distinct from old.service_id and pg_trigger_depth() <= 1) then
    perform public.booking_refuse(403, 'booking_forbidden', 'Only the status of a booking can change.');
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;

  if exists (
    select 1 from public.business_profiles bp
     where bp.id = old.business_id and bp.owner_id = v_uid
  ) then
    -- The business decides. It cannot hand a decided booking back to 'pending'.
    if new.status not in ('approved', 'rejected', 'cancelled', 'completed') then
      perform public.booking_refuse(403, 'booking_forbidden', 'A decided booking cannot return to pending.');
    end if;
    if new.status in ('approved', 'completed') and exists (
      select 1 from public.bookings b
       where b.id <> old.id
         and b.service_id = old.service_id
         and b.booking_date = old.booking_date
         and b.booking_time = old.booking_time
         and b.status in ('approved', 'completed')
    ) then
      perform public.booking_refuse(409, 'booking_slot_taken', 'Another booking is already confirmed for that hour.');
    end if;
  elsif old.user_id = v_uid then
    -- The customer may withdraw, and nothing else.
    if new.status <> 'cancelled' then
      perform public.booking_refuse(403, 'booking_forbidden', 'Only the business can confirm or decline a booking.');
    end if;
  else
    perform public.booking_refuse(403, 'booking_forbidden', 'Only the business can confirm or decline a booking.');
  end if;

  return new;
end;
$$;

revoke all on function public.bookings_guard_update() from public, anon, authenticated;

drop trigger if exists bookings_guard_update on public.bookings;
create trigger bookings_guard_update
  before update on public.bookings
  for each row execute function public.bookings_guard_update();

-- ---------------------------------------------------------------------------
-- How often. RLS decides who may ask; this decides how many times an hour.
-- ---------------------------------------------------------------------------
drop trigger if exists rate_limit_booking_insert on public.bookings;
create trigger rate_limit_booking_insert
  before insert on public.bookings
  for each row execute function public.enforce_write_rate_limit('booking_insert', '20', '3600');

-- ---------------------------------------------------------------------------
-- Which hours are taken — for everyone, without saying by whom.
--
-- SECURITY DEFINER because the answer depends on other people's bookings, which RLS rightly
-- hides. What it can disclose is only what the booking screen shows anyway: for one service
-- on one day, the hours that are confirmed. No ids, no people, no pending requests.
-- ---------------------------------------------------------------------------
create or replace function public.booking_taken_slots(p_service_id uuid, p_date date)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(to_char(b.booking_time, 'HH24:MI') order by b.booking_time), '{}'::text[])
    from public.bookings b
   where auth.uid() is not null
     and b.service_id = p_service_id
     and b.booking_date = p_date
     and b.status in ('approved', 'completed');
$$;

revoke all on function public.booking_taken_slots(uuid, date) from public, anon;
grant execute on function public.booking_taken_slots(uuid, date) to authenticated;

notify pgrst, 'reload schema';
