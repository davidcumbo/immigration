-- Modo PANFILO.ai, phase 3 and the adjustment round: the member accepts a proposal and it becomes an
-- ordinary booking; one round of adjustment per specialist; the two readers that now know a booking
-- may come from a proposal.
--
-- WHY. A proposal the member accepts must become the booking every screen already knows — the
-- agenda, the reminders, the video room, the reviews, the Hub's finances — with the specialist's
-- terms frozen in it (the owner, 2026-10-25: no commission, payment stays direct). The member may
-- first ask each specialist for one adjustment (a target price in the proposal's own currency, a
-- length, other times), never in free text. From the acceptance on, and only then, the specialist
-- sees the member's name — through booking_items.customer, as for any booking.
--
-- WHAT.
--   - panfilo_quote_terms: what accepting this proposal at this time would book, with every refusal
--     the acceptance would raise (the card is signed over this).
--   - panfilo_quote_accept: a SIBLING of booking_create — the same lock ('booking:' || business), the
--     same four caps, the same overlap check and the exclusion constraint as the last guard — that
--     inserts the booking with service_id null and price, currency, length and mode copied from the
--     QUOTE row, approved at once when the specialist allowed Panfilo.ai to book, pending otherwise;
--     the proposal and the recipient are accepted, the request is booked, the others hear it is closed.
--     booking_create, bookings and bookings_enforce_transition are not touched. Replay: an accepted
--     proposal answers its booking.
--   - panfilo_adjustment_ask / panfilo_adjustment_keep: the one round, and the specialist's "keep"
--     (the new proposal is panfilo_quote_send version 2; the refusal is panfilo_recipient_decline).
--   - booking_items gains 'panfilo' ({quote_id, request_ref, title} or null) and hub_overview gains
--     'panfilo_open' and a service_title that falls back to the request's title. Both rewrites are
--     guarded: nothing is replaced unless the live definition is the one this file was written against
--     (or the one it writes), and the replaced definitions are saved in panfilo_rollback_20261030.
--
-- BEFORE APPLYING: md5(pg_get_functiondef(...)) of the live definitions this file replaces, read on
-- production on 2026-10-30 (each equal to its 20261017130000 body as the disposable database renders
-- it; hub_overview also accepts its 20260911120000 body, the first the disposable database gets):
--   booking_items(uuid[], uuid, text)  5102eed64a0ced9c618687a293dae833
--   hub_overview()                     9c992962d44d0da369cf4decca4adacc  (20260911120000: bd3112291b69f69c288d42bed30ed0cc)
--
-- ROLLBACK (as postgres, in one transaction; docs/runbooks/panfilo-mode.md gives the order):
--   do $$ declare d jsonb; begin for d in select definition from public.panfilo_rollback_20261030 loop execute d #>> '{}'; end loop; end $$;
--   drop function if exists public.panfilo_adjustment_keep(uuid), public.panfilo_adjustment_ask(uuid, numeric, integer, boolean),
--     public.panfilo_quote_accept(uuid, timestamptz, text), public.panfilo_quote_terms(uuid, timestamptz);
--   drop table if exists public.panfilo_rollback_20261030;
--   delete from supabase_migrations.schema_migrations where version = '20261030101000';

set local lock_timeout = '5s';

-- ── 0. Nothing someone changed since is overwritten; what is overwritten is saved first ────────
do $$
declare
  v_fn record;
begin
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found
      from (values
        -- the definition this was written against, then the one this file writes
        ('public.booking_items(uuid[], uuid, text)', array['5102eed64a0ced9c618687a293dae833', '15d876dd01e6d865bdec920668837d0a']),
        ('public.hub_overview()', array['9c992962d44d0da369cf4decca4adacc', 'bd3112291b69f69c288d42bed30ed0cc', '37911250cb8eff7c9d3d888b81e24aaa'])
      ) as f(signature, accepted)
  loop
    if v_fn.found is null or not (v_fn.found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261030101000 was written against (md5 %), refusing to replace it',
        v_fn.signature, v_fn.found;
    end if;
  end loop;
end;
$$;

-- The definitions as they were, for the rollback. The project's default privileges give new tables
-- to the client roles: undone, postgres alone reads it. The definition is kept as jsonb, not text:
-- production's event trigger (inherit_platform_table_security) puts a 2,000-character guard on
-- every new text column, and a function body is longer than that.
create table if not exists public.panfilo_rollback_20261030 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.panfilo_rollback_20261030 enable row level security;
revoke all on public.panfilo_rollback_20261030 from public, anon, authenticated, service_role;
insert into public.panfilo_rollback_20261030 (signature, definition)
select f.sig, to_jsonb(pg_get_functiondef(to_regprocedure(f.sig)))
  from (values ('public.booking_items(uuid[], uuid, text)'), ('public.hub_overview()')) as f(sig)
on conflict (signature) do nothing;

-- ── 1. booking_items: the proposal a booking came from ─────────────────────────────────────────
-- The live body (20261017130000), plus 'panfilo' after 'service' and the three joins that find it.
-- CREATE OR REPLACE with the same signature keeps the live privileges (postgres, service_role).
create or replace function public.booking_items(p_booking_ids uuid[], p_viewer uuid, p_viewer_role text default null)
returns table (id uuid, starts_at timestamptz, item jsonb)
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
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
           'panfilo', case when q.id is not null then jsonb_build_object('quote_id', q.id, 'request_ref', pr.ref, 'title', pr.title) end,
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
    left join public.panfilo_quotes q on q.booking_id = b.id
    left join public.panfilo_request_recipients qr on qr.id = q.recipient_id
    left join public.panfilo_requests pr on pr.id = qr.request_id
    cross join lateral (
      select coalesce(p_viewer_role, case when b.user_id = p_viewer then 'customer' else 'specialist' end) as viewer_role,
             b.starts_at > now() as future,
             case when x.expired then 'cancelled' else b.status end as status,
             case when x.expired then 'system' else b.cancelled_by end as cancelled_by,
             case when x.expired then 'expired' else b.cancel_reason end as cancel_reason
        from (select b.status = 'pending' and b.starts_at <= now() as expired) x
    ) r
   where b.id = any (p_booking_ids);
$function$;

-- ── 2. hub_overview: the requests waiting, and a title for a booking without a service ─────────
-- The live body (20261017130000), plus 'panfilo_open' and service_title falling back to the request's
-- title. hub_require_business() and its 42501 stay: the Hub handles them.
create or replace function public.hub_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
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
    'panfilo_open', (
      select count(*) from public.panfilo_request_recipients r
       where r.business_id = v_business_id and r.status in ('sent', 'seen', 'adjustment_requested')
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
                 coalesce(s.title, pr.title) as service_title
            from public.bookings b
            left join public.profiles p on p.id = b.user_id
            left join public.services s on s.id = b.service_id
            left join public.panfilo_quotes q on q.booking_id = b.id
            left join public.panfilo_request_recipients qr on qr.id = q.recipient_id
            left join public.panfilo_requests pr on pr.id = qr.request_id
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

-- ── 3. The member's functions ──────────────────────────────────────────────────────────────────

-- What accepting this proposal at this time would book, for the card: the specialist, the time, the
-- length, the frozen price, how the booking is confirmed, and whether the slot is still free. Every
-- refusal the acceptance raises is raised here first, with the same hint, so a card is never drawn
-- for a proposal that cannot be accepted: not the caller's (404), replaced, expired or closed (409),
-- a time the specialist did not propose or too soon (422), a page that no longer takes bookings or
-- a block either way (404, told apart from nothing), video while video is closed (422).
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

  return jsonb_build_object(
    'quote_id', v_q.id, 'request_id', v_req.id, 'request_ref', v_req.ref, 'title', v_req.title,
    'business_id', v_r.business_id, 'business_name', coalesce(nullif(v_bp.business_name, ''), nullif(v_bp.name, '')), 'owner_id', v_bp.owner_id,
    'time_zone', v_q.time_zone, 'starts_at', p_starts_at, 'ends_at', p_starts_at + make_interval(mins => v_q.duration_minutes),
    'minutes', v_q.duration_minutes, 'price', v_q.price, 'currency', v_q.currency, 'price_includes_taxes', v_q.price_includes_taxes,
    'mode', v_q.mode, 'confirmation', case when v_q.panfilo_may_book then 'auto' else 'manual' end,
    'valid_until', v_q.valid_until, 'version', v_q.version,
    'slot_free', not exists (
      select 1 from public.bookings b
       where b.business_id = v_r.business_id
         and b.status in ('pending', 'approved')
         and tstzrange(b.starts_at, b.busy_until, '[)')
             && tstzrange(p_starts_at, p_starts_at + make_interval(mins => v_q.duration_minutes + v_settings.buffer_minutes), '[)')));
end;
$$;
revoke all on function public.panfilo_quote_terms(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.panfilo_quote_terms(uuid, timestamptz) to authenticated, service_role;

-- The member accepts a proposal at one of its times: an ordinary booking, with the quote's terms.
-- In order: the request row (lock 1), the proposal read again — already accepted, its booking is the
-- answer, before any other check; the member's gates; every check of panfilo_quote_terms with the
-- same hints; the recipient row (lock 2); the agenda's lock (lock 4) with booking_create's four caps
-- and overlap check; the insert, the exclusion constraint as the last guard; the states and the
-- trail; the request booked and the other specialists told. bookings_notify then writes the usual
-- booking notifications, as for any booking.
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

-- One round of adjustment per specialist, with no free text: a target price in the proposal's own
-- currency (never on a free one), a target length, other times — at least one. The same targets
-- asked again answer the state as it is; different ones after the round are refused. The specialist
-- gets 48 hours again; the proposal stands meanwhile.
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

-- ── 4. The specialist's function ───────────────────────────────────────────────────────────────
-- The specialist keeps the proposal as it is; the member hears it. Never gated. A new proposal is
-- panfilo_quote_send (version 2); a refusal is panfilo_recipient_decline. Kept, the one round closes,
-- so what is kept must still be acceptable: not about to expire, and with a proposed time still free.
-- Refused for either, the round stays open and the specialist sends a new proposal instead.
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
  if v_r.adj_answer = 'expired' then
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

-- ── 5. What this migration promises, checked where it ran ──────────────────────────────────────
do $check$
declare
  v_bad text;
  v_callers text[];
begin
  select string_agg(f.sig, ', ') into v_bad
    from (values
      ('public.panfilo_quote_terms(uuid, timestamptz)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_quote_accept(uuid, timestamptz, text)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_adjustment_ask(uuid, numeric, integer, boolean)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_adjustment_keep(uuid)', array['authenticated', 'postgres', 'service_role']),
      ('public.booking_items(uuid[], uuid, text)', array['postgres', 'service_role'])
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

  -- hub_overview keeps its live callers (the Hub calls it) and its live mode.
  select array_agg(distinct coalesce(r.rolname::text, 'public') order by coalesce(r.rolname::text, 'public')) into v_callers
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    left join pg_roles r on r.oid = a.grantee
   where p.oid = 'public.hub_overview()'::regprocedure and a.privilege_type = 'EXECUTE';
  if not ('authenticated' = any (v_callers)) or 'anon' = any (v_callers) or 'public' = any (v_callers)
     or not (select p.prosecdef from pg_proc p where p.oid = 'public.hub_overview()'::regprocedure) then
    raise exception 'hub_overview lost its callers or its mode: %', v_callers;
  end if;

  -- The rollback holds both definitions and is closed to clients.
  if (select count(*) from public.panfilo_rollback_20261030) <> 2
     or has_table_privilege('anon', 'public.panfilo_rollback_20261030', 'select')
     or has_table_privilege('authenticated', 'public.panfilo_rollback_20261030', 'select')
     or has_table_privilege('service_role', 'public.panfilo_rollback_20261030', 'select') then
    raise exception 'panfilo_rollback_20261030 is not the two closed definitions';
  end if;
end
$check$;

notify pgrst, 'reload schema';
