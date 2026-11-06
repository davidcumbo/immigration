-- Modo PANFILO.ai: the third adversarial review's fixes (wf_aab580d5-c15), over the functions as
-- 20261030100000 and 20261030101000 applied them (each body below is theirs, with only these edits):
--   1. One meaning of "free": what the specialist's agenda offers now (panfilo_slot_candidates). The
--      keep already read it; the terms and the acceptance read it too (the acceptance again under the
--      agenda's lock), so a proposed time on a day off saved since, outside narrowed hours or past a
--      shorter horizon is never booked — with panfilo_may_book it would have been approved at once.
--   2. A keep closes the one round only on what the member can still accept: video still open.
--   3. A lapsed adjustment is said so only while the proposal stands (quoted, request open).
--   4. An adjustment asked of a replaced proposal says it was replaced (panfilo_quote_replaced).
--   5. "Decline all open" locks its rows before the rate limiter, as every other specialist call does.
-- create or replace keeps every grant; they are restated as they were.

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
  -- outside narrowed hours or past a shorter horizon is no longer the specialist's to give. A taken
  -- time stays slot_free false: the card says it was just booked.
  if v_free and not exists (select 1 from public.panfilo_slot_candidates(v_r.business_id, v_q.duration_minutes, p_starts_at, p_starts_at + interval '1 minute')) then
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
  if not exists (select 1 from public.panfilo_slot_candidates(v_business, v_q.duration_minutes, p_starts_at, p_starts_at + interval '1 minute')) then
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

create or replace function public.panfilo_adjustment_ask(p_quote_id uuid, p_target_price numeric default null, p_target_minutes integer default null, p_other_times boolean default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_request_id uuid;
  v_req public.panfilo_requests;
  v_q public.panfilo_quotes;
  v_r public.panfilo_request_recipients;
  v_minor integer;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to ask for an adjustment.');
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
  select * into v_q from public.panfilo_quotes q where q.id = p_quote_id;
  select * into v_r from public.panfilo_request_recipients r where r.id = v_q.recipient_id for update;

  if v_r.adj_requested_at is not null then
    if (v_r.adj_target_price, v_r.adj_target_minutes, v_r.adj_other_times) is not distinct from (p_target_price, p_target_minutes, p_other_times) then
      return public.panfilo_requests_mine(v_req.id, 1);
    end if;
    perform public.booking_refuse(409, 'panfilo_adjust_done', 'One adjustment per specialist.');
  end if;
  if v_q.status = 'superseded' then
    perform public.booking_refuse(409, 'panfilo_quote_replaced', 'The specialist replaced this proposal.');
  end if;
  if v_q.status <> 'active' or v_r.status <> 'quoted' or v_req.status <> 'open' then
    perform public.booking_refuse(409, 'panfilo_request_closed', 'This proposal can no longer be adjusted.');
  end if;
  -- A revised proposal already used the specialist's one change: it can be accepted, never adjusted.
  if v_q.version = 2 then
    perform public.booking_refuse(409, 'panfilo_adjust_revised', 'A revised proposal is not adjusted.');
  end if;
  if p_target_price is null and p_target_minutes is null and p_other_times is not true then
    perform public.booking_refuse(422, 'panfilo_adjust_invalid', 'Ask for a price, a length or other times.');
  end if;
  if p_target_price is not null then
    select c.minor_units into v_minor from public.financial_currencies c where c.code = v_q.currency;
    if v_q.price = 0 or v_minor is null
       or p_target_price < 0 or p_target_price >= 1e10 or p_target_price <> round(p_target_price, v_minor) then
      perform public.booking_refuse(422, 'panfilo_adjust_invalid', 'The target price is in the proposal''s currency, with its decimals.');
    end if;
  end if;
  if p_target_minutes is not null and p_target_minutes not in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240) then
    perform public.booking_refuse(422, 'panfilo_adjust_invalid', 'Choose a session length.');
  end if;
  perform public.community_rate_limit('panfilo.adjust', 20, 86400);

  update public.panfilo_request_recipients
     set status = 'adjustment_requested', adj_target_price = p_target_price, adj_target_minutes = p_target_minutes,
         adj_other_times = p_other_times, adj_requested_at = now(), answer_due_at = now() + interval '48 hours'
   where id = v_r.id;
  insert into public.panfilo_case_events (request_id, recipient_id, quote_id, actor_kind, actor_id, event, facts)
  values (v_req.id, v_r.id, v_q.id, 'member', v_uid, 'adjust_asked',
          jsonb_build_object('target_price', p_target_price, 'target_minutes', p_target_minutes, 'other_times', p_other_times));
  perform public.panfilo_notifications_write(array['panfilo_adjustment_asked'], array[v_req.id], array[v_r.id]);
  return public.panfilo_requests_mine(v_req.id, 1);
end;
$$;
revoke all on function public.panfilo_adjustment_ask(uuid, numeric, integer, boolean) from public, anon, authenticated;
grant execute on function public.panfilo_adjustment_ask(uuid, numeric, integer, boolean) to authenticated, service_role;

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
  -- The agenda's lock after the rows', as a send and an acceptance take it; one free time is enough to accept.
  perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));
  if not exists (select 1 from unnest(v_q.proposed_times) t
                  where exists (select 1 from public.panfilo_slot_candidates(v_business, v_q.duration_minutes, t, t + interval '1 minute'))) then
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

create or replace function public.panfilo_recipients_decline_open()
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_requests uuid[];
  v_recipients uuid[];
  v_id uuid;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to answer your requests.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;

  select array_agg(x.id order by x.id) into v_requests
    from (select req.id from public.panfilo_requests req
           where req.id in (select r.request_id from public.panfilo_request_recipients r
                             where r.business_id = v_business and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested'))
           order by req.id
             for update) x;
  v_requests := coalesce(v_requests, '{}'::uuid[]);
  -- The recipients locked too, then the rate limit: rows before the limiter's, as send and decline take them.
  perform 1 from public.panfilo_request_recipients r
   where r.business_id = v_business and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')
   order by r.id
     for update;
  perform public.community_rate_limit('panfilo.decline_open', 10, 3600);
  with live as (
    select r.id from public.panfilo_request_recipients r
     where r.business_id = v_business and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')
     order by r.id
       for update
  ), declined as (
    update public.panfilo_request_recipients r
       set status = 'declined', decline_reason = 'mode_off', answered_at = now(), closed_at = now()
      from live
     where r.id = live.id
    returning r.id, r.request_id
  ), quotes as (
    update public.panfilo_quotes q set status = 'withdrawn'
      from declined where q.recipient_id = declined.id and q.status = 'active'
    returning 1
  ), trail as (
    insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event, facts)
    select declined.request_id, declined.id, 'specialist', v_uid, 'declined', jsonb_build_object('reason', 'mode_off', 'block', false) from declined
    returning recipient_id
  )
  select array_agg(recipient_id) into v_recipients from trail;
  v_recipients := coalesce(v_recipients, '{}'::uuid[]);
  if cardinality(v_recipients) > 0 then
    perform public.panfilo_notifications_write(
      array_fill('panfilo_recipient_declined'::text, array[cardinality(v_recipients)]),
      (select array_agg(r.request_id) from public.panfilo_request_recipients r where r.id = any (v_recipients)),
      (select array_agg(r.id) from public.panfilo_request_recipients r where r.id = any (v_recipients)));
  end if;
  foreach v_id in array v_requests loop
    if not exists (select 1 from public.panfilo_request_recipients r
                    where r.request_id = v_id and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')) then
      perform public.panfilo_request_close(v_id, 'expired', 'system', null);
    end if;
  end loop;
  return cardinality(v_recipients);
end;
$$;
revoke all on function public.panfilo_recipients_decline_open() from public, anon, authenticated;
grant execute on function public.panfilo_recipients_decline_open() to authenticated, service_role;
