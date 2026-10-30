-- Modo PANFILO.ai: a proposed time stays the specialist's to give while it fits the agenda as it is
-- now — not while it sits on the slot grid (the fourth review, wf_9559bb80-ab6). 20261030104000 asked
-- panfilo_slot_candidates, which offers only start_minute + k × step: a start or a step moved since the
-- proposal (08:45 instead of 09:00, 60 minutes instead of 30) refused every proposed time although the
-- specialist was free then, and the Keep button said none was free. A time already proposed is now
-- read the way availability_save reads a booking already made — its local day is not a day off and one
-- rule of its weekday holds the whole session — with the notice, the horizon, the page taking bookings
-- and a local time the clock gives once. The grid still chooses NEW times (panfilo_slots,
-- panfilo_quote_send).
--   1. panfilo_time_fits_agenda(business, minutes, starts_at, now): that test, in one place.
--   2. panfilo_quote_terms, panfilo_quote_accept (again under the agenda's lock) and
--      panfilo_adjustment_keep (with "not taken") ask it instead of the grid: each body is
--      20261030104000's with only that edit. Guarded: nothing is replaced unless the live definition
--      is the one this file was written against (or the one it writes); the replaced definitions are
--      saved in panfilo_rollback_20261030105000.
--
-- BEFORE APPLYING: md5(pg_get_functiondef(...)) of the live definitions this file replaces, read on
-- production on 2026-10-30 (20261030104000's bodies):
--   panfilo_quote_terms(uuid, timestamptz)          fd8b961a1f6cb867f3a6230762b7d6b7
--   panfilo_quote_accept(uuid, timestamptz, text)   bab0703f6bc70ba9fa8103f8874b1a47
--   panfilo_adjustment_keep(uuid)                   65b40d2826c4a4b64a93875718fd4486
--
-- ROLLBACK (as postgres, in one transaction, after the kill switch):
--   do $$ declare d jsonb; begin for d in select definition from public.panfilo_rollback_20261030105000 loop execute d #>> '{}'; end loop; end $$;
--   drop function if exists public.panfilo_time_fits_agenda(uuid, integer, timestamptz, timestamptz);
--   drop table if exists public.panfilo_rollback_20261030105000;
--   delete from supabase_migrations.schema_migrations where version = '20261030105000';

set local lock_timeout = '5s';

do $guard$
declare
  v_fn record;
begin
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found
      from (values
        -- the definition this was written against, then the one this file writes
        ('public.panfilo_quote_terms(uuid, timestamptz)', array['fd8b961a1f6cb867f3a6230762b7d6b7', 'f7e93b4c69b52aa7d0a344fe6aeed154']),
        ('public.panfilo_quote_accept(uuid, timestamptz, text)', array['bab0703f6bc70ba9fa8103f8874b1a47', 'e409127cf96f628096e61637bad1592d']),
        ('public.panfilo_adjustment_keep(uuid)', array['65b40d2826c4a4b64a93875718fd4486', '5a81a04d3b1cec6d8b5299f333e26b27'])
      ) as f(signature, accepted)
  loop
    if v_fn.found is null or not (v_fn.found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261030105000 was written against (md5 %), refusing to replace it',
        v_fn.signature, v_fn.found;
    end if;
  end loop;
end
$guard$;

-- What this file replaces, for the rollback above: read by postgres only.
create table if not exists public.panfilo_rollback_20261030105000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.panfilo_rollback_20261030105000 enable row level security;
revoke all on public.panfilo_rollback_20261030105000 from public, anon, authenticated, service_role;
insert into public.panfilo_rollback_20261030105000 (signature, definition)
select f.sig, to_jsonb(pg_get_functiondef(to_regprocedure(f.sig)))
  from (values ('public.panfilo_quote_terms(uuid, timestamptz)'), ('public.panfilo_quote_accept(uuid, timestamptz, text)'), ('public.panfilo_adjustment_keep(uuid)')) as f(sig)
on conflict (signature) do nothing;

-- Whether a time already proposed is still the specialist's to give: the agenda as it is now, read the
-- way availability_save reads a booking already made — its local day is not a day off and one rule of
-- its local weekday holds the whole session (seconds count) — with the notice, the horizon, the page
-- taking bookings and a local time the clock gives once (the daylight-saving round trip of
-- panfilo_slot_candidates). Not the slot grid: the grid chooses new times only. Whether the time is
-- taken is the caller's.
create or replace function public.panfilo_time_fits_agenda(p_business_id uuid, p_minutes integer, p_starts_at timestamptz, p_now timestamptz default now())
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_zone text;
  v_settings public.booking_settings;
  v_local timestamp;
  v_minute numeric;
begin
  if p_starts_at is null or p_minutes is null or p_minutes <= 0 then
    return false;
  end if;
  select bp.timezone into v_zone
    from public.business_profiles bp
   where bp.id = p_business_id
     and public.booking_business_state(p_business_id) is null;
  if v_zone is null then
    return false;
  end if;
  v_settings := public.booking_settings_of(p_business_id);
  if p_starts_at < p_now + make_interval(mins => v_settings.min_notice_minutes)
     or p_starts_at >= p_now + make_interval(days => v_settings.max_advance_days) then
    return false;
  end if;
  v_local := p_starts_at at time zone v_zone;
  -- The hour the clock repeats when summer time ends: the other reading of the same local time is not given.
  if v_local at time zone v_zone <> p_starts_at then
    return false;
  end if;
  v_minute := extract(hour from v_local) * 60 + extract(minute from v_local) + extract(second from v_local) / 60;
  return not exists (select 1 from public.availability_time_off t
                      where t.business_id = p_business_id and v_local::date between t.starts_on and t.ends_on)
     and exists (select 1 from public.availability_rules r
                  where r.business_id = p_business_id
                    and r.weekday = extract(isodow from v_local)
                    and r.start_minute <= v_minute
                    and r.end_minute >= v_minute + p_minutes);
end;
$$;
revoke all on function public.panfilo_time_fits_agenda(uuid, integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.panfilo_time_fits_agenda(uuid, integer, timestamptz, timestamptz) to service_role;

create or replace function public.panfilo_quote_terms(p_quote_id uuid, p_starts_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_q public.panfilo_quotes;
  v_r public.panfilo_request_recipients;
  v_req public.panfilo_requests;
  v_bp public.business_profiles;
  v_settings public.booking_settings;
  v_free boolean;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to accept a proposal.');
  end if;
  select q.* into v_q
    from public.panfilo_quotes q
    join public.panfilo_request_recipients r on r.id = q.recipient_id
    join public.panfilo_requests req on req.id = r.request_id
   where q.id = p_quote_id and req.member_id = v_uid;
  if v_q.id is null then
    perform public.booking_refuse(404, 'panfilo_quote_unavailable', 'No such proposal.');
  end if;
  select * into v_r from public.panfilo_request_recipients r where r.id = v_q.recipient_id;
  select * into v_req from public.panfilo_requests req where req.id = v_r.request_id;
  select * into v_bp from public.business_profiles bp where bp.id = v_r.business_id;

  if v_q.status = 'superseded' then
    perform public.booking_refuse(409, 'panfilo_quote_replaced', 'The specialist replaced this proposal.');
  end if;
  if v_q.status <> 'active' or v_req.status <> 'open' or v_r.status not in ('quoted', 'adjustment_requested') then
    perform public.booking_refuse(409, 'panfilo_request_closed', 'This proposal can no longer be accepted.');
  end if;
  if v_q.valid_until <= now() then
    perform public.booking_refuse(409, 'panfilo_quote_expired', 'This proposal expired.');
  end if;
  if p_starts_at is null then
    perform public.booking_refuse(422, 'panfilo_slot_invalid', 'Choose one of the proposed times.');
  end if;
  if not (p_starts_at = any (v_q.proposed_times)) then
    perform public.booking_refuse(422, 'panfilo_slot_invalid', 'Choose one of the proposed times.');
  end if;
  v_settings := public.booking_settings_of(v_r.business_id);
  if p_starts_at < now() + make_interval(mins => v_settings.min_notice_minutes) then
    perform public.booking_refuse(422, 'panfilo_slot_invalid', 'That time is too soon.');
  end if;
  -- The whole mode is for verified specialists: a page that lost its seal (or stopped taking
  -- bookings) since it quoted is refused here, before housekeeping closes what it held.
  if public.panfilo_page_answers(v_r.business_id) is not true
     or v_bp.owner_id is null
     or public.business_account_blocked(v_bp.owner_id)
     or public.users_are_blocked(v_uid, v_bp.owner_id) then
    perform public.booking_refuse(404, 'booking_unavailable', 'This specialist takes no bookings.');
  end if;
  if v_q.mode = 'video' and public.video_bookings_open(v_r.business_id) is distinct from true then
    perform public.booking_refuse(422, 'booking_mode_invalid', 'Video sessions are not open for this specialist.');
  end if;
  v_free := not exists (
    select 1 from public.bookings b
     where b.business_id = v_r.business_id
       and b.status in ('pending', 'approved')
       and tstzrange(b.starts_at, b.busy_until, '[)')
           && tstzrange(p_starts_at, p_starts_at + make_interval(mins => v_q.duration_minutes + v_settings.buffer_minutes), '[)'));
  -- The agenda as it is now (what a keep reads too): a time on a day off saved since the proposal,
  -- outside narrowed hours or past a shorter horizon is no longer the specialist's to give; a step or
  -- a start moved since takes nothing away. A taken time stays slot_free false: the card says it was
  -- just booked.
  if v_free and not public.panfilo_time_fits_agenda(v_r.business_id, v_q.duration_minutes, p_starts_at) then
    perform public.booking_refuse(422, 'panfilo_slot_invalid', 'That time is no longer in the specialist''s agenda.');
  end if;

  return jsonb_build_object(
    'quote_id', v_q.id, 'request_id', v_req.id, 'request_ref', v_req.ref, 'title', v_req.title,
    'business_id', v_r.business_id, 'business_name', coalesce(nullif(v_bp.business_name, ''), nullif(v_bp.name, '')), 'owner_id', v_bp.owner_id,
    'time_zone', v_q.time_zone, 'starts_at', p_starts_at, 'ends_at', p_starts_at + make_interval(mins => v_q.duration_minutes),
    'minutes', v_q.duration_minutes, 'price', v_q.price, 'currency', v_q.currency, 'price_includes_taxes', v_q.price_includes_taxes,
    'mode', v_q.mode, 'confirmation', case when v_q.panfilo_may_book then 'auto' else 'manual' end,
    'valid_until', v_q.valid_until, 'version', v_q.version,
    'slot_free', v_free);
end;
$$;
revoke all on function public.panfilo_quote_terms(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.panfilo_quote_terms(uuid, timestamptz) to authenticated, service_role;

create or replace function public.panfilo_quote_accept(p_quote_id uuid, p_starts_at timestamptz, p_customer_time_zone text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_customer_zone text := btrim(p_customer_time_zone);
  v_request_id uuid;
  v_req public.panfilo_requests;
  v_q public.panfilo_quotes;
  v_r public.panfilo_request_recipients;
  v_business uuid;
  v_status text;
  v_buffer integer;
  v_id uuid;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to accept a proposal.');
  end if;
  select r.request_id into v_request_id
    from public.panfilo_quotes q
    join public.panfilo_request_recipients r on r.id = q.recipient_id
    join public.panfilo_requests req on req.id = r.request_id
   where q.id = p_quote_id and req.member_id = v_uid;
  if v_request_id is null then
    perform public.booking_refuse(404, 'panfilo_quote_unavailable', 'No such proposal.');
  end if;
  select * into v_req from public.panfilo_requests req where req.id = v_request_id for update;
  -- Under the request's lock, the proposal is read again: the same confirmation sent twice (a double
  -- tap, a replayed token) gets the booking it already made, not a refusal.
  select * into v_q from public.panfilo_quotes q where q.id = p_quote_id;
  if v_q.status = 'accepted' and v_q.booking_id is not null then
    return (select i.item from public.booking_items(array[v_q.booking_id], v_uid) i);
  end if;

  if public.has_pending_compliance() is true then
    perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
  end if;
  if public.business_account_blocked(v_uid) is true then
    perform public.booking_refuse(403, 'account_blocked', 'This account cannot book.');
  end if;
  perform public.panfilo_quote_terms(p_quote_id, p_starts_at);
  select * into v_r from public.panfilo_request_recipients r where r.id = v_q.recipient_id for update;
  v_business := v_r.business_id;
  -- The customer's zone is a display hint: kept only when every client can format it.
  if public.is_supported_time_zone(v_customer_zone) is distinct from true then
    v_customer_zone := null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));
  v_status := case when v_q.panfilo_may_book then 'approved' else 'pending' end;
  if v_status = 'pending' and (
       select count(*) from public.bookings b
        where b.user_id = v_uid and b.business_id = v_business
          and b.status = 'pending' and b.starts_at > now()) >= 3 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many requests waiting for this specialist.', 'pending');
  end if;
  if (select count(*) from public.bookings b
       where b.user_id = v_uid and b.business_id = v_business
         and b.status in ('pending', 'approved') and b.ends_at > now()) >= 10 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many future bookings with this specialist.', 'open');
  end if;
  if (select count(*) from public.bookings b
       where b.user_id = v_uid and b.business_id = v_business
         and b.status = 'cancelled' and b.cancelled_by = 'customer'
         and b.cancelled_at > now() - interval '24 hours') >= 3 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many bookings withdrawn with this specialist today.', 'withdrawn');
  end if;
  if v_q.mode = 'video' and (
       select count(*) from public.bookings b
        where b.user_id = v_uid and b.mode = 'video'
          and b.created_at > now() - interval '24 hours') >= 3 then
    perform public.booking_refuse(409, 'booking_limit_reached', 'Too many face-to-face sessions booked today.', 'video_daily');
  end if;

  v_buffer := (public.booking_settings_of(v_business)).buffer_minutes;
  if exists (select 1 from public.bookings b
              where b.business_id = v_business
                and b.status in ('pending', 'approved')
                and tstzrange(b.starts_at, b.busy_until, '[)')
                    && tstzrange(p_starts_at, p_starts_at + make_interval(mins => v_q.duration_minutes + v_buffer), '[)')) then
    perform public.booking_refuse(409, 'booking_slot_taken', 'That time was just booked.');
  end if;
  -- Read again under the agenda's lock: a day off saved since the terms were read is never booked.
  if not public.panfilo_time_fits_agenda(v_business, v_q.duration_minutes, p_starts_at) then
    perform public.booking_refuse(422, 'panfilo_slot_invalid', 'That time is no longer in the specialist''s agenda.');
  end if;

  begin
    insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone,
                                 customer_time_zone, duration_minutes, mode, price, currency, decided_at)
    values (v_uid, v_business, null, v_status, p_starts_at,
            p_starts_at + make_interval(mins => v_q.duration_minutes),
            p_starts_at + make_interval(mins => v_q.duration_minutes + v_buffer),
            v_q.time_zone, v_customer_zone, v_q.duration_minutes, v_q.mode,
            v_q.price, v_q.currency, case when v_q.panfilo_may_book then now() end)
    returning id into v_id;
  exception when exclusion_violation then
    perform public.booking_refuse(409, 'booking_slot_taken', 'That time was just booked.');
  end;

  update public.panfilo_quotes set status = 'accepted', booking_id = v_id where id = v_q.id;
  update public.panfilo_request_recipients
     set status = 'accepted', answered_at = coalesce(answered_at, now()), closed_at = now()
   where id = v_r.id;
  insert into public.panfilo_case_events (request_id, recipient_id, quote_id, actor_kind, actor_id, event, facts)
  values (v_req.id, v_r.id, v_q.id, 'member', v_uid, 'accepted',
          jsonb_build_object('version', v_q.version, 'price', v_q.price, 'currency', v_q.currency, 'minutes', v_q.duration_minutes, 'mode', v_q.mode)),
         (v_req.id, v_r.id, v_q.id, 'member', v_uid, 'booking_created', jsonb_build_object('booking_id', v_id, 'status', v_status));
  perform public.panfilo_request_close(v_req.id, 'booked', 'member', v_uid);

  return (select i.item from public.booking_items(array[v_id], v_uid) i);
end;
$$;
revoke all on function public.panfilo_quote_accept(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.panfilo_quote_accept(uuid, timestamptz, text) to authenticated, service_role;

create or replace function public.panfilo_adjustment_keep(p_recipient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_request_id uuid;
  v_req public.panfilo_requests;
  v_r public.panfilo_request_recipients;
  v_q public.panfilo_quotes;
  v_buffer integer;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to answer a request.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  select r.request_id into v_request_id from public.panfilo_request_recipients r where r.id = p_recipient_id and r.business_id = v_business;
  if v_request_id is null then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  select * into v_req from public.panfilo_requests req where req.id = v_request_id for update;
  select * into v_r from public.panfilo_request_recipients r where r.id = p_recipient_id for update;
  if public.panfilo_page_answers(v_business) is not true then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  if v_r.status = 'quoted' and v_r.adj_answer = 'kept' then
    return public.panfilo_inbox_item(p_recipient_id, false);
  end if;
  -- Left unanswered past its deadline, the adjustment closed by itself: the proposal stands as sent.
  if v_r.adj_answer = 'expired' and v_r.status = 'quoted' and v_req.status = 'open' then
    perform public.booking_refuse(409, 'panfilo_adjust_expired', 'The time to answer the adjustment has passed.');
  end if;
  if v_r.status <> 'adjustment_requested' or v_req.status <> 'open' then
    perform public.booking_refuse(409, 'panfilo_request_closed', 'There is no adjustment to answer.');
  end if;
  select * into v_q from public.panfilo_quotes q where q.recipient_id = p_recipient_id and q.status = 'active';
  if v_q.id is null then
    perform public.booking_refuse(409, 'panfilo_request_closed', 'There is no proposal to keep.');
  end if;
  if v_q.valid_until <= now() + interval '1 hour' then
    perform public.booking_refuse(422, 'panfilo_validity_invalid', 'The proposal would expire before the member can read it.');
  end if;
  -- Video closed since the proposal: the member could not accept it; the round stays open for a new one.
  if v_q.mode = 'video' and public.video_bookings_open(v_business) is distinct from true then
    perform public.booking_refuse(422, 'booking_mode_invalid', 'Video sessions are not open for this specialist.');
  end if;
  -- The agenda's lock after the rows', as a send and an acceptance take it; one time the member could
  -- still accept is enough: in the agenda as it is now (the terms' test) and not taken.
  perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));
  v_buffer := (public.booking_settings_of(v_business)).buffer_minutes;
  if not exists (select 1 from unnest(v_q.proposed_times) t
                  where public.panfilo_time_fits_agenda(v_business, v_q.duration_minutes, t)
                    and not exists (select 1 from public.bookings b
                                     where b.business_id = v_business
                                       and b.status in ('pending', 'approved')
                                       and tstzrange(b.starts_at, b.busy_until, '[)')
                                           && tstzrange(t, t + make_interval(mins => v_q.duration_minutes + v_buffer), '[)'))) then
    perform public.booking_refuse(422, 'panfilo_times_invalid', 'No proposed time is free in your agenda any more.');
  end if;
  update public.panfilo_request_recipients set status = 'quoted', adj_answer = 'kept', answered_at = now() where id = p_recipient_id;
  insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event)
  values (v_request_id, p_recipient_id, 'specialist', v_uid, 'adjust_kept');
  perform public.panfilo_notifications_write(array['panfilo_adjustment_kept'], array[v_request_id], array[p_recipient_id]);
  return public.panfilo_inbox_item(p_recipient_id, false);
end;
$$;
revoke all on function public.panfilo_adjustment_keep(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_adjustment_keep(uuid) to authenticated, service_role;

do $check$
begin
  if (select count(*) from public.panfilo_rollback_20261030105000 where signature in ('public.panfilo_quote_terms(uuid, timestamptz)', 'public.panfilo_quote_accept(uuid, timestamptz, text)', 'public.panfilo_adjustment_keep(uuid)')) <> 3
     or has_table_privilege('anon', 'public.panfilo_rollback_20261030105000', 'select')
     or has_table_privilege('authenticated', 'public.panfilo_rollback_20261030105000', 'select')
     or has_table_privilege('service_role', 'public.panfilo_rollback_20261030105000', 'select') then
    raise exception 'panfilo_rollback_20261030105000 is not the three closed definitions';
  end if;
  if has_function_privilege('anon', 'public.panfilo_time_fits_agenda(uuid, integer, timestamptz, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.panfilo_time_fits_agenda(uuid, integer, timestamptz, timestamptz)', 'execute') then
    raise exception 'panfilo_time_fits_agenda must stay internal';
  end if;
end
$check$;
