-- Mentoring post-session UX: expose completion / no-show fields on booking_item,
-- and allow reviews after specialist no-show.

create or replace function public.reviews_integrity_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_starts_at timestamptz;
  v_time_zone text;
begin
  if tg_op = 'UPDATE' then
    if new.business_id is distinct from old.business_id
       or new.user_id is distinct from old.user_id
       or new.booking_id is distinct from old.booking_id
       or new.session_month is distinct from old.session_month
       or new.created_at is distinct from old.created_at then
      raise exception 'reviews: the author, the specialist, the session and the date of a review never change'
        using errcode = '42501';
    end if;
    new.edited_at := case
      when (new.rating, new.comment) is distinct from (old.rating, old.comment) then now()
      else old.edited_at
    end;
    return new;
  end if;

  select b.starts_at, b.time_zone
    into v_starts_at, v_time_zone
    from public.bookings b
   where b.id = new.booking_id
     and b.user_id = new.user_id
     and b.business_id = new.business_id
     and (
       (b.status in ('approved', 'completed') and b.starts_at <= now())
       or (b.status = 'not_completed' and b.not_completed_reason = 'specialist_no_show' and b.ends_at <= now())
     );
  if v_starts_at is null then
    raise exception 'reviews: only a customer whose confirmed session has come can review this specialist'
      using errcode = '42501';
  end if;
  if exists (
    select 1 from public.business_profiles bp where bp.id = new.business_id and bp.owner_id = new.user_id
  ) then
    raise exception 'reviews: a specialist cannot review their own page' using errcode = '42501';
  end if;

  new.session_month := (date_trunc('month', v_starts_at at time zone v_time_zone))::date;
  new.created_at := now();
  new.edited_at := null;
  return new;
end;
$function$;

create or replace function public.review_submit(p_business_id uuid, p_rating integer, p_comment text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_comment text := btrim(coalesce(p_comment, ''));
  v_owner uuid;
  v_listed boolean;
  v_owner_banned boolean;
  v_booking uuid;
  v_next timestamptz;
  v_review_id uuid;
begin
  if v_uid is null then
    raise exception 'reviews: authentication required' using errcode = '42501';
  end if;

  if p_business_id is null or p_rating is null or p_rating not between 1 and 5 then
    return jsonb_build_object('ok', false, 'reason', 'review_invalid');
  end if;
  if char_length(v_comment) not between 10 and 1000 then
    return jsonb_build_object('ok', false, 'reason', 'review_comment_length');
  end if;
  if public.text_is_clean(v_comment) is distinct from true then
    return jsonb_build_object('ok', false, 'reason', 'review_comment_invalid');
  end if;
  if v_comment ~* '(https?://|www\.)' then
    return jsonb_build_object('ok', false, 'reason', 'review_links_not_allowed');
  end if;

  if not public.rec_rate_limit('review_submit', 10, 3600)
     or not public.rec_rate_limit('review_submit_daily', 30, 86400) then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  if (select public.has_pending_compliance()) then
    return jsonb_build_object('ok', false, 'reason', 'compliance_pending');
  end if;
  if exists (
    select 1 from public.profiles p
     where p.id = v_uid
       and (coalesce(p.is_banned, false) or (p.deactivated_until is not null and p.deactivated_until > now()))
  ) then
    return jsonb_build_object('ok', false, 'reason', 'account_restricted');
  end if;

  select bp.owner_id, public.business_is_listed(bp.status, bp.deactivated_until), coalesce(o.is_banned, false)
    into v_owner, v_listed, v_owner_banned
    from public.business_profiles bp
    left join public.profiles o on o.id = bp.owner_id
   where bp.id = p_business_id;
  if v_owner is null or not v_listed or v_owner_banned then
    return jsonb_build_object('ok', false, 'reason', 'specialist_unavailable');
  end if;
  if v_owner = v_uid then
    return jsonb_build_object('ok', false, 'reason', 'own_profile');
  end if;

  select b.id
    into v_booking
    from public.bookings b
   where b.user_id = v_uid
     and b.business_id = p_business_id
     and (
       (b.status in ('approved', 'completed') and b.starts_at <= now())
       or (b.status = 'not_completed' and b.not_completed_reason = 'specialist_no_show' and b.ends_at <= now())
     )
   order by b.starts_at desc
   limit 1;
  if v_booking is null then
    select min(b.starts_at)
      into v_next
      from public.bookings b
     where b.user_id = v_uid
       and b.business_id = p_business_id
       and b.status = 'approved'
       and b.starts_at > now();
    if v_next is not null then
      return jsonb_build_object('ok', false, 'reason', 'session_pending', 'available_at', v_next);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'booking_required');
  end if;

  insert into public.reviews as r (business_id, user_id, booking_id, rating, comment)
  values (p_business_id, v_uid, v_booking, p_rating, v_comment)
  on conflict (business_id, user_id) do update
     set rating = excluded.rating,
         comment = excluded.comment
  returning r.id into v_review_id;

  return jsonb_build_object('ok', true, 'review', public.review_json(v_review_id));
end;
$function$;

-- booking_items: session completion fields for post-session modal on cards.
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
           'completion_due_at', b.completion_due_at,
           'completion_confirmed_at', b.completion_confirmed_at,
           'not_completed_reason', b.not_completed_reason,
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