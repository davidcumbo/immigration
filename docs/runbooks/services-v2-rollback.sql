-- ROLLBACK of services & scheduling v2 (20261017130000 + 20261017131000). Built from production as it
-- was before the release (rollback-capture.json). Run in ONE transaction, only with the owner's go.
begin;
set local lock_timeout = '5s';
drop trigger if exists services_derive_duration on public.services;
drop trigger if exists bookings_derive_legacy_datetime on public.bookings;
drop trigger if exists bookings_enforce_transition on public.bookings;
drop trigger if exists bookings_notify_ins on public.bookings;
drop trigger if exists bookings_notify_upd on public.bookings;
alter table public.services drop constraint if exists services_session_minutes_check;
alter table public.services drop constraint if exists services_turnaround_unit_check;
alter table public.services drop constraint if exists services_turnaround_pair_check;
alter table public.services drop constraint if exists services_turnaround_value_check;
alter table public.services drop constraint if exists services_price_check;
alter table public.services drop constraint if exists services_price_currency_check;
alter table public.services drop constraint if exists services_currency_fkey;
alter table public.bookings drop constraint if exists bookings_window_check;
alter table public.bookings drop constraint if exists bookings_duration_check;
alter table public.bookings drop constraint if exists bookings_currency_check;
alter table public.bookings drop constraint if exists bookings_decision_reason_check;
alter table public.bookings drop constraint if exists bookings_cancelled_by_check;
alter table public.bookings drop constraint if exists bookings_cancel_reason_check;
alter table public.bookings drop constraint if exists bookings_no_overlap;
CREATE OR REPLACE FUNCTION public.booking_refuse(p_status integer, p_hint text, p_message text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  raise sqlstate 'PGRST' using
    message = json_build_object('code', p_status::text, 'message', p_message, 'hint', p_hint)::text,
    detail  = json_build_object('status', p_status, 'headers', json_build_object())::text;
end;
$function$;
revoke all on function public.booking_refuse(integer, text, text) from public, anon, authenticated;
grant execute on function public.booking_refuse(integer, text, text) to service_role;
CREATE OR REPLACE FUNCTION public.booking_taken_slots(p_service_id uuid, p_date date)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(array_agg(to_char(b.booking_time, 'HH24:MI') order by b.booking_time), '{}'::text[])
    from public.bookings b
   where auth.uid() is not null
     and b.service_id = p_service_id
     and b.booking_date = p_date
     and b.status in ('approved', 'completed');
$function$;
revoke all on function public.booking_taken_slots(uuid, date) from public, anon, authenticated;
grant execute on function public.booking_taken_slots(uuid, date) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.bookings_guard_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
revoke all on function public.bookings_guard_insert() from public, anon, authenticated;
grant execute on function public.bookings_guard_insert() to service_role;
CREATE OR REPLACE FUNCTION public.bookings_guard_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
revoke all on function public.bookings_guard_update() from public, anon, authenticated;
grant execute on function public.bookings_guard_update() to service_role;
CREATE OR REPLACE FUNCTION public.hub_set_timezone(p_time_zone text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_zone        text := btrim(coalesce(p_time_zone, ''));
begin
  -- The per-user fixed-window throttle the community RPCs use, at the Worker's own figure (10
  -- an hour): it holds when the Worker is bypassed and PostgREST is called directly.
  perform public.community_rate_limit('mentoring.timezone', 10, 3600);

  if v_zone = '' or char_length(v_zone) > 64
     or not exists (select 1 from pg_timezone_names z where z.name = v_zone) then
    perform public.mentoring_refuse(400, 'timezone_invalid', 'mentoring: unknown time zone');
  end if;

  update public.business_profiles bp
     set timezone = v_zone, updated_at = now()
   where bp.id = v_business_id;

  update public.mentoring_sessions s
     set starts_at = public.mentoring_starts_at(b.booking_date, b.booking_time, v_zone),
         ends_at   = public.mentoring_starts_at(b.booking_date, b.booking_time, v_zone)
                     + make_interval(mins => s.duration_minutes),
         time_zone = v_zone,
         updated_at = now()
    from public.bookings b
   where b.id = s.booking_id
     and s.business_id = v_business_id
     and s.status = 'scheduled'
     and s.starts_at > now();
end;
$function$;
revoke all on function public.hub_set_timezone(text) from public, anon, authenticated;
grant execute on function public.hub_set_timezone(text) to service_role, authenticated;
CREATE OR REPLACE FUNCTION public.mentoring_duration_minutes(p_duration text)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_match   text[];
  v_minutes numeric;
begin
  -- Anchored at both ends: the whole text is the number and the unit (a trailing period
  -- allowed), so "3 mois" cannot be read as 3 m(inutes) and "1h30" is not 1 h.
  v_match := regexp_match(lower(btrim(coalesce(p_duration, ''))),
    '^(\d+(?:[.,]\d+)?)\s*(minutos|minutes|minuto|minute|mins|min|m|horas|hours|heures|heure|hora|hour|hrs|hr|h)\.?$');
  if v_match is null then
    return 60;
  end if;
  v_minutes := replace(v_match[1], ',', '.')::numeric
               * case when left(v_match[2], 1) = 'h' then 60 else 1 end;
  return least(180, greatest(15, round(v_minutes)))::integer;
end;
$function$;
revoke all on function public.mentoring_duration_minutes(text) from public, anon, authenticated;
grant execute on function public.mentoring_duration_minutes(text) to service_role;
CREATE OR REPLACE FUNCTION public.mentoring_starts_at(p_date date, p_time time without time zone, p_time_zone text)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select case
    when p_date is null or p_time is null or p_time_zone is null then null
    else (p_date + p_time) at time zone p_time_zone
  end;
$function$;
revoke all on function public.mentoring_starts_at(date, time without time zone, text) from public, anon, authenticated;
grant execute on function public.mentoring_starts_at(date, time without time zone, text) to service_role;
CREATE OR REPLACE FUNCTION public.notify_owner_pending_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_owner_id uuid;
  v_business_name text;
  v_service_title text;
  v_customer_name text;
BEGIN
  IF NEW.status <> 'pending' THEN
    RETURN NEW;
  END IF;

  SELECT owner_id, business_name INTO v_owner_id, v_business_name
  FROM public.business_profiles WHERE id = NEW.business_id;

  SELECT title INTO v_service_title FROM public.services WHERE id = NEW.service_id;
  SELECT full_name INTO v_customer_name FROM public.profiles WHERE id = NEW.user_id;

  IF v_owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id, business_id, booking_id, type, title, content,
      status, email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
    )
    VALUES (
      v_owner_id, NEW.business_id, NEW.id, 'booking_request',
      'Novo Pedido de Reserva',
      COALESCE(v_customer_name, 'Um cliente') || ' pediu uma reserva de ' ||
        COALESCE(v_service_title, 'um serviço') || ' em ' || COALESCE(v_business_name, 'o seu negócio') ||
        '. Aceite ou recuse no seu Dashboard.',
      'pending', 'pending',
      jsonb_build_object('kind', 'booking_request', 'customer_name', v_customer_name, 'service_title', v_service_title, 'business_name', v_business_name),
      '/dashboard?tab=professional&sub=bookings',
      now(), false,
      'booking_request_' || NEW.id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$function$;
revoke all on function public.notify_owner_pending_booking() from public, anon, authenticated;
grant execute on function public.notify_owner_pending_booking() to service_role;
CREATE OR REPLACE FUNCTION public.create_booking_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_reminder_1h INTERVAL := interval '1 hour';
  v_reminder_24h INTERVAL := interval '24 hours';
BEGIN
  PERFORM set_config('search_path', 'public,auth,extensions,pg_catalog', true);

  -- Customer: 1 hour out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'Sua reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' começa em 1 hora!',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_1h_customer', 'service_title', s.title, 'business_name', bp.business_name),
    '/reservations',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_1h),
    false, ('reminder_1h_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  WHERE b.status = 'approved'
    AND (b.booking_date::timestamptz + b.booking_time) > now()
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_1h
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Owner: 1 hour out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' começa em 1 hora.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_1h_owner', 'customer_name', p.full_name, 'service_title', s.title),
    '/dashboard?tab=professional&sub=bookings',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_1h),
    false, ('reminder_1h_owner_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  LEFT JOIN public.profiles p ON p.id = b.user_id
  WHERE b.status = 'approved'
    AND bp.owner_id IS NOT NULL
    AND (b.booking_date::timestamptz + b.booking_time) > now()
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_1h
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Customer: 24 hours out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'Você tem uma reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' amanhã.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_24h_customer', 'service_title', s.title, 'business_name', bp.business_name),
    '/reservations',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_24h),
    false, ('reminder_24h_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  WHERE b.status = 'approved'
    AND (b.booking_date::timestamptz + b.booking_time) > now() + v_reminder_1h
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_24h
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Owner: 24 hours out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' é amanhã.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_24h_owner', 'customer_name', p.full_name, 'service_title', s.title),
    '/dashboard?tab=professional&sub=bookings',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_24h),
    false, ('reminder_24h_owner_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  LEFT JOIN public.profiles p ON p.id = b.user_id
  WHERE b.status = 'approved'
    AND bp.owner_id IS NOT NULL
    AND (b.booking_date::timestamptz + b.booking_time) > now() + v_reminder_1h
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_24h
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$function$;
revoke all on function public.create_booking_reminders() from public, anon, authenticated;
grant execute on function public.create_booking_reminders() to service_role;
CREATE OR REPLACE FUNCTION public.dispatch_notification_email(p_notification_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  SELECT n.id, n.email_params, n.link_path, p.email AS recipient_email, p.preferred_language
  INTO v_row
  FROM public.notifications n
  JOIN public.profiles p ON p.id = n.user_id
  WHERE n.id = p_notification_id;

  IF v_key IS NULL OR v_row.recipient_email IS NULL OR v_row.email_params IS NULL THEN
    UPDATE public.notifications SET email_status = 'failed' WHERE id = p_notification_id;
    RETURN;
  END IF;

  SELECT * INTO v_rendered
  FROM public.render_notification_email(v_row.email_params->>'kind', v_row.preferred_language, v_row.email_params);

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
      'subject', v_rendered.subject,
      'html',
        '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a">' ||
        '<p>' || v_rendered.body || '</p>' ||
        '<p style="margin-top:24px"><a href="https://immitrip.com' || COALESCE(v_row.link_path, '/notifications') || '" style="color:#0f766e">' || v_rendered.cta_text || '</a></p>' ||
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
revoke all on function public.dispatch_notification_email(uuid) from public, anon, authenticated;
grant execute on function public.dispatch_notification_email(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.enforce_service_moderation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if (select public.is_admin()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.moderated_at := null;
    new.moderated_by := null;
    new.admin_message := null;
    return new;
  end if;

  new.status := old.status;
  new.moderated_at := old.moderated_at;
  new.moderated_by := old.moderated_by;
  new.admin_message := old.admin_message;
  return new;
end;
$function$;
revoke all on function public.enforce_service_moderation() from public, anon, authenticated;
grant execute on function public.enforce_service_moderation() to service_role;
CREATE OR REPLACE FUNCTION public.fin_pending_approval_modules()
 RETURNS TABLE(module text, pending_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  select 'accommodations'::text, count(*) from public.accommodations where status = 'pending'
  union all
  select 'businesses'::text, count(*) from public.business_profiles where status = 'pending'
  union all
  select 'services'::text, count(*) from public.services where status = 'pending'
  union all
  select 'menus'::text, count(*) from public.interactive_menus where status = 'pending'
  union all
  select 'posts'::text, count(*) from public.posts where status = 'pending';
end;
$function$;
revoke all on function public.fin_pending_approval_modules() from public, anon, authenticated;
grant execute on function public.fin_pending_approval_modules() to authenticated, service_role;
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
    where b.id <> p_business_id and b.status = 'active'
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
    where s.business_id in (select id from source_businesses) and s.status = 'active'
  )
  select jsonb_build_object(
    'specialists', specialists.value,
    'communities', communities.value,
    'services', suggested_services.value
  )
  from specialists, communities, suggested_services;
$function$;
revoke all on function public.get_cached_business_suggestions(uuid) from public, anon, authenticated;
grant execute on function public.get_cached_business_suggestions(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.get_cached_short_hub(p_short_id uuid, p_semantic jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_short public.shorts;
  t public.path_content_tags;

  c_types constant text[] := ARRAY['job','business','service','accommodation','community_group',
                                   'blog_post','post','event','scholarship','short'];
  -- Types whose `country` column is the DESTINATION (a code or a name). community_group's
  -- is the ORIGIN of its members and is matched separately.
  c_struct_types constant text[] := ARRAY['job','accommodation','event','scholarship','short'];
  c_lex_types constant text[] := ARRAY['community_group','business','service','blog_post','post','short'];
  c_sem_floor constant numeric := 3.6;   -- of 8: a semantic hit alone counts as related above this

  v_dest uuid;
  v_dest_from text;
  v_dest_scale numeric := 1.0;
  v_dest_code text;
  v_dest_names text[] := '{}';
  v_dest_forms text[] := '{}';
  v_dest_tsq tsquery;
  v_origin uuid;
  v_origin_code text;
  v_city text;
  v_topics text[];
  v_pub_topics text[];
  v_eff_topics text[];
  v_topic_scale numeric := 1.0;
  v_basis text;
  v_terms text[];
  v_terms_tsq tsquery;
  v_sem_strong boolean := false;
  v_sections jsonb;
  v_publisher jsonb;
  v_path jsonb;
  v_name text;
  q tsquery;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_short_id IS NULL THEN RETURN jsonb_build_object('found', false); END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled OR NOT s.contextual_paths_enabled THEN
    RETURN jsonb_build_object('found', false, 'reason', 'disabled');
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND
     OR v_short.status <> 'published'
     OR v_short.moderation_status <> 'approved'
     OR v_short.deleted_at IS NOT NULL
     OR v_short.visibility <> 'public' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false, 'reason', 'unclassified'); END IF;

  -- ---- context ----------------------------------------------------------------------
  v_topics := COALESCE(t.topics, '{}'::text[]);
  v_pub_topics := COALESCE(t.publisher_topics, '{}'::text[]);
  v_city := NULLIF(btrim(COALESCE(t.city, '')), '');

  IF t.country_id IS NOT NULL THEN
    v_dest := t.country_id; v_dest_from := 'video';
  ELSIF t.publisher_country_id IS NOT NULL THEN
    v_dest := t.publisher_country_id; v_dest_from := 'publisher'; v_dest_scale := 0.7;
  END IF;

  IF cardinality(v_topics) > 0 THEN
    v_eff_topics := v_topics;
  ELSE
    v_eff_topics := v_pub_topics; v_topic_scale := 0.5;
  END IF;

  v_basis := CASE
    WHEN t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN 'video'
    WHEN v_dest IS NOT NULL OR cardinality(v_pub_topics) > 0 THEN 'publisher'
    ELSE 'popular'
  END;

  IF v_dest IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_dest_code FROM public.path_country_codes pc WHERE pc.country_id = v_dest;
    SELECT COALESCE(array_agg(DISTINCT f), '{}'::text[]) INTO v_dest_names
    FROM (
      SELECT public.paths_normalize_text(c.name::text) AS f FROM public.countries c WHERE c.id = v_dest
      UNION
      SELECT public.paths_normalize_text(k.keyword) FROM public.path_keywords k
       WHERE k.country_id = v_dest AND k.is_active
    ) x
    WHERE length(f) >= 3;
    v_dest_forms := v_dest_names || CASE WHEN v_dest_code IS NULL THEN '{}'::text[] ELSE ARRAY[v_dest_code] END;
    FOREACH v_name IN ARRAY v_dest_names LOOP
      q := phraseto_tsquery('simple', v_name);
      CONTINUE WHEN q IS NULL OR numnode(q) = 0;
      v_dest_tsq := CASE WHEN v_dest_tsq IS NULL THEN q ELSE v_dest_tsq || q END;
    END LOOP;
  END IF;

  v_origin := t.origin_country_id;
  IF v_origin IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_origin_code FROM public.path_country_codes pc WHERE pc.country_id = v_origin;
  END IF;

  v_terms := public.paths_caption_terms(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, '') || ' ' ||
      array_to_string(COALESCE(v_short.hashtags, '{}'::text[]), ' ') || ' ' || COALESCE(v_short.route_phrase, ''), v_dest_names);
  FOREACH v_name IN ARRAY v_terms LOOP
    q := plainto_tsquery('simple', v_name);
    CONTINUE WHEN q IS NULL OR numnode(q) = 0;
    v_terms_tsq := CASE WHEN v_terms_tsq IS NULL THEN q ELSE v_terms_tsq || q END;
  END LOOP;

  -- ---- the publishing page (public row only) ------------------------------------------
  IF v_short.business_page_id IS NOT NULL THEN
    SELECT jsonb_build_object(
             'id', b.id,
             'name', COALESCE(NULLIF(btrim(b.business_name), ''), b.name),
             'logo', b.logo_url,
             'category', COALESCE(b.category, b.categories[1]),
             'verified', COALESCE(b.is_verified, false),
             'link', '/specialists/' || b.id::text,
             'owner', b.owner_id)
      INTO v_publisher
      FROM public.business_profiles b
     WHERE b.id = v_short.business_page_id
       AND b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now());
  END IF;

  -- ---- the Path (same rule as the contextual card) -----------------------------------
  v_path := public.paths_match_for_tags(t.country_id, t.intent_types, t.industry);

  -- ---- candidates → score → sections --------------------------------------------------
  WITH sem AS (
    SELECT (e ->> 't') AS entity_type, (e ->> 'id')::uuid AS entity_id,
           least(8, greatest(0, (e ->> 's')::numeric)) AS s, ord
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END)
         WITH ORDINALITY AS x(e, ord)
    WHERE ord <= 40
      AND jsonb_typeof(e) = 'object'
      AND (e ->> 't') = ANY (c_types)
      AND (e ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
  ),
  c_sem AS (
    SELECT entity_type, entity_id FROM sem
  ),
  c_dest_struct AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_struct_types) AS ty, unnest(v_dest_forms) AS f,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND public.paths_normalize_text(COALESCE(d.country, '')) = f
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 25
    ) d
    WHERE v_dest IS NOT NULL
  ),
  c_dest_lex AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_lex_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_dest_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 40
    ) d
    WHERE v_dest_tsq IS NOT NULL
  ),
  c_biz AS (
    SELECT 'business'::text AS entity_type, b.id AS entity_id
    FROM public.business_profiles b
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest AND b.status = 'active'
    ORDER BY b.is_verified DESC NULLS LAST, b.created_at DESC
    LIMIT 30
  ),
  c_biz_services AS (
    SELECT 'service'::text AS entity_type, sv.id AS entity_id
    FROM public.services sv
    JOIN public.business_profiles b ON b.id = sv.business_id
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest AND b.status = 'active' AND sv.status = 'active'
    ORDER BY sv.created_at DESC
    LIMIT 30
  ),
  c_origin_groups AS (
    SELECT d.entity_type, d.entity_id
    FROM public.search_documents d
    WHERE v_origin_code IS NOT NULL
      AND d.entity_type = 'community_group'
      AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code
      AND d.deleted_at IS NULL AND d.visibility = 'public'
    ORDER BY d.source_created_at DESC
    LIMIT 20
  ),
  c_terms AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_terms_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 20
    ) d
    WHERE v_terms_tsq IS NOT NULL
  ),
  affinity AS (
    -- Which document types a topic points at, and how strongly (0..2).
    SELECT a.topic, a.entity_type, a.w
    FROM (VALUES
      ('jobs','job',2.0), ('cv','job',2.0), ('interviews','job',2.0), ('salaries','job',2.0),
      ('jobs','business',0.5), ('salaries','blog_post',0.5),
      ('accommodation','accommodation',2.0), ('neighbourhoods','accommodation',2.0),
      ('contracts','accommodation',2.0), ('cost_of_living','accommodation',1.5),
      ('visa','business',2.0), ('visa','service',1.5), ('visa','blog_post',0.5),
      ('documents','business',2.0), ('documents','service',1.5), ('documents','blog_post',0.5),
      ('legal','business',2.0), ('legal','service',1.5),
      ('taxes','business',1.0), ('banking','business',1.0), ('health','business',1.0), ('health','blog_post',0.5),
      ('business','business',1.5), ('business','service',1.0),
      ('universities','scholarship',2.0), ('scholarships','scholarship',2.0), ('student_life','scholarship',1.5),
      ('universities','blog_post',0.5), ('scholarships','blog_post',0.5),
      ('community','community_group',2.0), ('culture','community_group',1.0), ('culture','event',1.5),
      ('language','community_group',1.0), ('language','service',1.0),
      ('community','event',1.5), ('getting_started','blog_post',1.0), ('getting_started','business',1.0),
      ('getting_started','community_group',0.5), ('travel','accommodation',1.0), ('travel','event',1.0),
      ('travel','business',1.0), ('transport','blog_post',0.5)
    ) AS a(topic, entity_type, w)
    WHERE a.topic = ANY (v_eff_topics)
  ),
  type_affinity AS (
    SELECT entity_type, least(2.0, max(w)) * v_topic_scale AS w FROM affinity GROUP BY entity_type
  ),
  c_topic_latest AS (
    -- Only when the video names no destination: the newest documents of the types the
    -- topics point at. With a destination these would fail the relation gate anyway.
    SELECT d.entity_type, d.entity_id
    FROM type_affinity ta,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ta.entity_type
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 12
    ) d
    WHERE v_dest IS NULL AND ta.w > 0
  ),
  c_popular AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(ARRAY['job','business','accommodation','community_group','blog_post','event','scholarship','short']) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 6
    ) d
    WHERE v_basis = 'popular'
  ),
  cand AS (
    SELECT entity_type, entity_id FROM c_sem
    UNION SELECT entity_type, entity_id FROM c_dest_struct
    UNION SELECT entity_type, entity_id FROM c_dest_lex
    UNION SELECT entity_type, entity_id FROM c_biz
    UNION SELECT entity_type, entity_id FROM c_biz_services
    UNION SELECT entity_type, entity_id FROM c_origin_groups
    UNION SELECT entity_type, entity_id FROM c_terms
    UNION SELECT entity_type, entity_id FROM c_topic_latest
    UNION SELECT entity_type, entity_id FROM c_popular
  ),
  hydrated AS (
    SELECT d.entity_type, d.entity_id, d.owner_id, d.title, d.summary, d.category, d.country, d.city,
           d.thumbnail, d.link_path, d.source_created_at,
           public.paths_normalize_text(COALESCE(d.country, '')) AS country_norm,
           -- The country a structured-country document is about, in canonical form. For a
           -- group it is the members' ORIGIN, so it is not read as "about".
           CASE WHEN d.entity_type = ANY (c_struct_types) AND d.country IS NOT NULL
                THEN public.paths_resolve_country(d.country) END AS item_country,
           (v_dest IS NOT NULL AND d.entity_type = ANY (c_struct_types)
              AND public.paths_normalize_text(COALESCE(d.country, '')) = ANY (v_dest_forms)) AS dest_struct,
           -- Named anywhere in the indexed text …
           (v_dest_tsq IS NOT NULL AND d.lexeme @@ v_dest_tsq) AS dest_lex_any,
           -- … and named in the title or summary. A long article mentions many countries in
           -- passing; only the head of the document says what it is ABOUT.
           (v_dest_tsq IS NOT NULL
              AND to_tsvector('simple', d.title_norm || ' ' || public.paths_normalize_text(COALESCE(d.summary, ''))) @@ v_dest_tsq) AS dest_lex_head,
           (v_dest IS NOT NULL AND (
                 (d.entity_type = 'business' AND EXISTS (SELECT 1 FROM c_biz x WHERE x.entity_id = d.entity_id))
              OR (d.entity_type = 'service'  AND EXISTS (SELECT 1 FROM c_biz_services x WHERE x.entity_id = d.entity_id))
           )) AS biz_country,
           (v_origin_code IS NOT NULL AND d.entity_type = 'community_group'
              AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code) AS origin_match,
           (v_city IS NOT NULL AND public.paths_normalize_text(COALESCE(d.city, '')) = public.paths_normalize_text(v_city)) AS city_match,
           CASE WHEN v_terms_tsq IS NOT NULL THEN COALESCE(ts_rank_cd(d.lexeme, v_terms_tsq), 0) ELSE 0 END AS term_rank,
           (SELECT count(*) FROM unnest(v_terms) tm WHERE d.lexeme @@ plainto_tsquery('simple', tm)) AS term_hits,
           COALESCE((SELECT max(sm.s) FROM sem sm WHERE sm.entity_type = d.entity_type AND sm.entity_id = d.entity_id), 0) AS sem_s,
           COALESCE((SELECT ta.w FROM type_affinity ta WHERE ta.entity_type = d.entity_type), 0) AS affinity
    FROM cand c
    JOIN public.search_documents d ON d.entity_type = c.entity_type AND d.entity_id = c.entity_id
    WHERE d.deleted_at IS NULL
      AND d.visibility = 'public'
      AND d.entity_type = ANY (c_types)
      AND NOT (d.entity_type = 'short' AND d.entity_id = p_short_id)
      AND (d.entity_type <> 'business' OR v_short.business_page_id IS NULL OR d.entity_id <> v_short.business_page_id)
  ),
  judged AS (
    SELECT h.*,
      -- "About the destination": structurally, by location, or named in the head of the
      -- document. For short texts (a group's name, a specialist's page, a caption) any
      -- mention counts; for articles and posts only the head does.
      (h.dest_struct OR h.biz_country OR h.dest_lex_head
        OR (h.dest_lex_any AND h.entity_type NOT IN ('blog_post', 'post'))) AS dest_hit,
      -- A document that is plainly about ANOTHER country than the one the video names is
      -- not related to it, whatever words they share: a job in Angola is not "trabalho em
      -- Portugal". Only when the destination comes from the video itself — the publisher's
      -- location is a hint, not a statement.
      (v_dest_from = 'video' AND (
           (h.item_country IS NOT NULL AND h.item_country <> v_dest)
        OR (h.entity_type = 'community_group' AND NOT h.dest_lex_any)
      )) AS conflict
    FROM hydrated h
  ),
  scored AS (
    SELECT j.*,
      (CASE WHEN j.dest_struct THEN 3.0
            WHEN j.biz_country THEN 2.5
            WHEN j.entity_type = 'community_group' AND j.dest_lex_any THEN 3.0
            WHEN j.dest_lex_head THEN 2.0
            WHEN j.dest_lex_any THEN (CASE WHEN j.entity_type IN ('blog_post', 'post') THEN 0.8 ELSE 2.0 END)
            ELSE 0 END) * v_dest_scale
      + CASE WHEN j.origin_match THEN (CASE WHEN j.dest_hit THEN 1.5 ELSE 0.8 END) ELSE 0 END
      + CASE WHEN j.city_match THEN 1.0 ELSE 0 END
      + j.affinity
      + least(1.0, j.term_rank * 10) * 1.5
      + (j.sem_s / 8.0) * 3.0
      + 0.5 * exp(-ln(2) * greatest(0, extract(epoch FROM (now() - COALESCE(j.source_created_at, now()))) / 86400.0) / 90.0)
      AS score,
      (NOT j.conflict AND (
           j.dest_hit
        OR j.origin_match
        OR j.sem_s >= c_sem_floor
        -- Shared words: two of them when the video names a destination the document does
        -- not, one when there is no destination to disagree with.
        OR j.term_hits >= (CASE WHEN v_dest_from = 'video' THEN 2 ELSE 1 END)
        OR (j.affinity > 0 AND v_dest IS NULL)
      )) AS related,
      CASE WHEN j.dest_hit THEN 'destination'
           WHEN j.origin_match THEN 'origin'
           WHEN j.sem_s >= c_sem_floor THEN 'semantic'
           WHEN j.term_hits > 0 THEN 'terms'
           WHEN j.affinity > 0 THEN 'topic'
           ELSE 'popular' END AS why
    FROM judged j
  ),
  capped AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY sc.entity_type ORDER BY sc.score DESC, sc.source_created_at DESC, sc.entity_id) AS rn
    FROM scored sc
    WHERE (v_basis = 'popular' AND NOT sc.conflict) OR sc.related
  ),
  items AS (
    SELECT c.*
    FROM capped c
    WHERE c.rn <= CASE c.entity_type
      WHEN 'community_group' THEN 8
      WHEN 'job' THEN 4 WHEN 'business' THEN 4 WHEN 'accommodation' THEN 4
      WHEN 'blog_post' THEN 4 WHEN 'post' THEN 4 WHEN 'short' THEN 4
      WHEN 'service' THEN 3 WHEN 'event' THEN 3 WHEN 'scholarship' THEN 3
      ELSE 0 END
  ),
  sections AS (
    SELECT i.entity_type,
           max(i.score) AS top,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             't', i.entity_type,
             'id', i.entity_id,
             'title', left(i.title, 140),
             'summary', NULLIF(left(btrim(regexp_replace(regexp_replace(
                 replace(replace(replace(COALESCE(i.summary, ''), '&nbsp;', ' '), '&amp;', '&'), '&quot;', '"'),
                 '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')), 140), ''),
             'category', NULLIF(left(i.category, 60), ''),
             -- For a group the stored country is its members' ORIGIN, so it is sent as
             -- `origin` (the code) and never as the place the group is about.
             'country', CASE WHEN i.item_country IS NOT NULL
                             THEN (SELECT c.name FROM public.countries c WHERE c.id = i.item_country) END,
             'city', NULLIF(left(i.city, 60), ''),
             'thumbnail', i.thumbnail,
             'link', i.link_path,
             'owner', i.owner_id,
             'why', i.why,
             'origin', CASE WHEN i.entity_type = 'community_group' THEN i.country_norm END,
             'created', i.source_created_at
           )) ORDER BY i.score DESC, i.source_created_at DESC, i.entity_id) AS items
    FROM items i
    GROUP BY i.entity_type
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('key', s2.entity_type, 'items', s2.items)
           ORDER BY s2.top DESC,
                    array_position(ARRAY['job','business','accommodation','community_group','blog_post',
                                         'service','event','scholarship','post','short'], s2.entity_type)),
         '[]'::jsonb)
    INTO v_sections
  FROM sections s2;

  -- A strong semantic hit is a relation to the video's meaning even when no keyword fired.
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END) e
    WHERE jsonb_typeof(e) = 'object'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
      AND (e ->> 's')::numeric >= c_sem_floor
  ) INTO v_sem_strong;
  IF v_basis = 'popular' AND v_sem_strong AND v_sections <> '[]'::jsonb THEN v_basis := 'video'; END IF;

  RETURN jsonb_build_object(
    'found', true,
    'v', 1,
    'basis', v_basis,
    'short', jsonb_build_object('id', v_short.id, 'author', v_short.author_user_id),
    'context', jsonb_build_object(
      'destination', CASE WHEN v_dest IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_dest, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_dest),
        'iso2', upper(v_dest_code), 'from', v_dest_from, 'link', '/countries/' || v_dest::text) END,
      'origin', CASE WHEN v_origin IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_origin, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_origin),
        'iso2', upper(v_origin_code)) END,
      'city', v_city,
      'topics', to_jsonb(v_topics),
      'publisher_topics', to_jsonb(v_pub_topics)
    ),
    'path', v_path,
    'publisher', v_publisher,
    'sections', v_sections,
    'generated_at', now()
  );
END;
$function$;
revoke all on function public.get_cached_short_hub(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.get_cached_short_hub(uuid, jsonb) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hub_analytics()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_business_id uuid := public.hub_require_business();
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
        select to_char(date_trunc('month', b.booking_date::date), 'YYYY-MM') as month,
               count(*) as total,
               count(*) filter (where b.status in ('approved', 'completed')) as approved
          from public.bookings b
         where b.business_id = v_business_id
           and b.booking_date is not null
           and b.booking_date::date >= (now() at time zone 'utc')::date - interval '6 months'
         group by 1 order by 1
      ) x
    ), '[]'::jsonb)
  );
end;
$function$;
revoke all on function public.hub_analytics() from public, anon, authenticated;
grant execute on function public.hub_analytics() to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hub_client_detail(p_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
        'booking_date', b.booking_date, 'booking_time', b.booking_time,
        'service_title', s.title, 'service_price', s.price, 'service_currency', s.currency,
        'created_at', b.created_at
      ) order by b.booking_date desc nulls last)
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
revoke all on function public.hub_client_detail(uuid) from public, anon, authenticated;
grant execute on function public.hub_client_detail(uuid) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hub_clients(p_stage text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(client_id uuid, full_name text, avatar_url text, stage text, bookings_total bigint, bookings_pending bigint, next_appointment_at timestamp with time zone, last_interaction_at timestamp with time zone, note_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
      -- bookings store a naive date + time; anchor them to UTC so the result
      -- matches the timestamptz this function declares (and so the comparison
      -- against now() is timestamptz-to-timestamptz, not a silent coercion).
      min(
        (((b.booking_date::date) + coalesce(b.booking_time::time, '00:00'::time)) at time zone 'utc')
      ) filter (
        where b.status = 'approved'
          and (((b.booking_date::date) + coalesce(b.booking_time::time, '00:00'::time)) at time zone 'utc') >= now()
      ) as next_appointment_at,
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
revoke all on function public.hub_clients(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.hub_clients(text, text, integer, integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hub_finance_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_month_start date := date_trunc('month', now() at time zone 'utc')::date;
begin
  return jsonb_build_object(
    'currency_totals', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select coalesce(s.currency, 'Euro') as currency,
               sum(s.price) filter (
                 where b.booking_date::date >= v_month_start
               ) as month_total,
               sum(s.price) as all_time_total,
               count(b.id) filter (where b.booking_date::date >= v_month_start) as month_bookings
          from public.bookings b
          join public.services s on s.id = b.service_id
         where b.business_id = v_business_id
           and b.status in ('approved', 'completed')
           and s.price is not null
         group by coalesce(s.currency, 'Euro')
      ) x
    ), '[]'::jsonb),
    -- Bookings whose service was deleted or never carried a price. Surfaced so
    -- the total can be read as "of N bookings, M are priced" rather than
    -- silently under-reporting.
    'unpriced_bookings', (
      select count(*) from public.bookings b
        left join public.services s on s.id = b.service_id
       where b.business_id = v_business_id
         and b.status in ('approved', 'completed')
         and (s.id is null or s.price is null)
    ),
    'pending_requests', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'recent', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select b.id, b.booking_date, b.status,
               s.title as service_title, s.price as service_price,
               coalesce(s.currency, 'Euro') as currency,
               p.full_name as client_name
          from public.bookings b
          left join public.services s on s.id = b.service_id
          left join public.profiles p on p.id = b.user_id
         where b.business_id = v_business_id
           and b.status in ('approved', 'completed')
         order by b.booking_date desc nulls last
         limit 10
      ) x
    ), '[]'::jsonb)
  );
end;
$function$;
revoke all on function public.hub_finance_summary() from public, anon, authenticated;
grant execute on function public.hub_finance_summary() to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hub_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_today date := (now() at time zone 'utc')::date;
begin
  return jsonb_build_object(
    'business_id', v_business_id,
    'today_appointments', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id
         and b.status = 'approved'
         and b.booking_date::date = v_today
    ),
    'pending_requests', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'upcoming_appointments', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select b.id, b.booking_date, b.booking_time, b.status,
               p.full_name as client_name, p.avatar_url as client_avatar,
               b.user_id as client_id, s.title as service_title
          from public.bookings b
          left join public.profiles p on p.id = b.user_id
          left join public.services s on s.id = b.service_id
         where b.business_id = v_business_id
           and b.status in ('pending', 'approved')
           and b.booking_date::date >= v_today
         order by b.booking_date asc, b.booking_time asc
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
      select count(*) from public.services s where s.business_id = v_business_id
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
revoke all on function public.hub_overview() from public, anon, authenticated;
grant execute on function public.hub_overview() to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.mentoring_booking_facts(p_booking_id uuid)
 RETURNS TABLE(booking_id uuid, business_id uuid, mentor_id uuid, client_id uuid, booking_status text, time_zone text, starts_at timestamp with time zone, ends_at timestamp with time zone, duration_minutes integer, eligible boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select b.id, b.business_id, bp.owner_id, b.user_id, b.status,
         bp.timezone, w.starts_at, w.starts_at + make_interval(mins => w.minutes), w.minutes,
         (bp.owner_id is not null
          and bp.timezone is not null
          and w.starts_at is not null
          and bp.owner_id <> b.user_id
          and exists (select 1 from public.profiles pm where pm.id = bp.owner_id)
          and not public.business_account_blocked(bp.owner_id)
          and not public.business_account_blocked(b.user_id)
          and not public.users_are_blocked(b.user_id, bp.owner_id))
    from public.bookings b
    left join public.business_profiles bp on bp.id = b.business_id
    left join public.services sv on sv.id = b.service_id
    cross join lateral (
      select public.mentoring_starts_at(b.booking_date, b.booking_time, bp.timezone) as starts_at,
             public.mentoring_duration_minutes(sv.duration) as minutes
    ) w
   where b.id = p_booking_id;
$function$;
revoke all on function public.mentoring_booking_facts(uuid) from public, anon, authenticated;
grant execute on function public.mentoring_booking_facts(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.mentoring_materialize_due(p_horizon_hours integer, p_business_ids uuid[], p_limit integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
     and b.booking_date between ((now() - interval '30 minutes') at time zone 'UTC')::date - 1
                            and ((now() + v_horizon) at time zone 'UTC')::date + 1
     and (p_business_ids is null or b.business_id = any (p_business_ids))
     and not exists (select 1 from public.mentoring_sessions s where s.booking_id = b.id and s.status = 'scheduled')
     and f.eligible
     and f.starts_at between now() - interval '30 minutes' and now() + v_horizon
   order by f.starts_at, b.id
   limit v_limit
  on conflict (booking_id) where status = 'scheduled' do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
revoke all on function public.mentoring_materialize_due(integer, uuid[], integer) from public, anon, authenticated;
grant execute on function public.mentoring_materialize_due(integer, uuid[], integer) to service_role;
CREATE OR REPLACE FUNCTION public.mentoring_provision_claim(p_limit integer, p_lease_seconds integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
       and exists (select 1 from public.bookings b where b.id = s.booking_id and b.status = 'approved')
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
$function$;
revoke all on function public.mentoring_provision_claim(integer, integer) from public, anon, authenticated;
grant execute on function public.mentoring_provision_claim(integer, integer) to service_role;
CREATE OR REPLACE FUNCTION public.mentoring_upcoming()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  with mine as (
    -- Bookings by day first (the partial index), the exact instant below: a local day is at
    -- most one UTC day away from its instant.
    select b.id, 'client'::text as role
      from public.bookings b
     where b.user_id = auth.uid()
       and b.status = 'approved'
       and b.booking_date between ((now() - interval '3 hours') at time zone 'UTC')::date - 1
                              and ((now() + interval '72 hours') at time zone 'UTC')::date + 1
    union all
    select b.id, 'mentor'::text
      from public.business_profiles bp
      join public.bookings b on b.business_id = bp.id
     where bp.owner_id = auth.uid()
       and b.status = 'approved'
       and b.booking_date between ((now() - interval '3 hours') at time zone 'UTC')::date - 1
                              and ((now() + interval '72 hours') at time zone 'UTC')::date + 1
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
revoke all on function public.mentoring_upcoming() from public, anon, authenticated;
grant execute on function public.mentoring_upcoming() to service_role, authenticated;
CREATE OR REPLACE FUNCTION public.moderate_service(p_service_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_biz uuid;
  v_old_status text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id, status into v_biz, v_old_status from public.services where id = p_service_id for update;
  if not found then
    raise exception 'Service not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.services
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_service_id;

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
revoke all on function public.moderate_service(uuid, text, text) from public, anon, authenticated;
grant execute on function public.moderate_service(uuid, text, text) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.rec_surface_services(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_author integer;
  v_personalized boolean; v_items jsonb;
  v_fatigued uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'services', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  -- Diversity by provider: one business must not fill a services rail.
  v_per_author := greatest(1, COALESCE((lim->>'max_per_author')::integer, 2));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'services')::boolean, true);

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'service' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT sv.id, sv.title, sv.name, sv.price, sv.amount, sv.currency, sv.duration,
           sv.business_id, sv.created_at,
           b.business_name, b.logo_url, b.is_verified, b.owner_id, b.country_id,
           t.topics AS topics, t.language AS lang
      FROM public.services sv
      JOIN public.business_profiles b ON b.id = sv.business_id
      LEFT JOIN public.path_content_tags t ON t.kind = 'service' AND t.target_id = sv.id
     WHERE sv.status = 'active'
       AND b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now())
       -- Already booked (approved or pending — a rejected booking never received the
       -- service, so it does not suppress). A one-off consultation the viewer already has
       -- an active booking for is not a useful "you might want this" suggestion; the
       -- entity can still surface through other surfaces (e.g. the specialist's own page).
       AND NOT EXISTS (
         SELECT 1 FROM public.bookings bk
          WHERE bk.service_id = sv.id AND bk.user_id = v_uid
            AND bk.status IN ('approved', 'pending')
       )
     ORDER BY sv.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 3.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.0, 0, 20)
          * public.rec_dim_match(p, 'language', c.lang)
        ELSE 0 END)
      + public.paths_knob(w, 'w_provider_trust', 2.0, 0, 20)
        * (CASE WHEN c.is_verified THEN 1 ELSE 0.35 END)
      + public.paths_knob(w, 'w_freshness', 1.0, 0, 20)
        * public.rec_freshness(c.created_at, 720) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  ),
  ranked AS (
    SELECT sc.*, row_number() OVER (
             PARTITION BY sc.business_id ORDER BY sc.score DESC, sc.created_at DESC
           ) AS provider_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'service', r.topics, r.country_id,
                                           r.owner_id, r.business_id, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', COALESCE(r.title, r.name),
                 'price', COALESCE(r.price, r.amount), 'currency', r.currency,
                 'duration', r.duration, 'businessId', r.business_id,
                 'businessName', r.business_name, 'businessLogo', r.logo_url,
                 'isVerified', r.is_verified)
             ) AS obj,
             (r.provider_rank <= v_per_author) AS diverse,
             r.score, r.created_at
        FROM ranked r
       ORDER BY diverse DESC, r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'services',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;
revoke all on function public.rec_surface_services(integer, integer) from public, anon, authenticated;
grant execute on function public.rec_surface_services(integer, integer) to authenticated, service_role;
CREATE OR REPLACE FUNCTION public.render_notification_email(p_kind text, p_lang text, p_params jsonb)
 RETURNS TABLE(subject text, body text, cta_text text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_lang text := CASE WHEN p_lang IN ('en','pt','fr','es') THEN p_lang ELSE 'en' END;
  v_customer text := NULLIF(p_params->>'customer_name', '');
  v_service text := NULLIF(p_params->>'service_title', '');
  v_business text := NULLIF(p_params->>'business_name', '');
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
  v_business := COALESCE(v_business, CASE v_lang WHEN 'pt' THEN 'o negócio' WHEN 'fr' THEN 'l''entreprise' WHEN 'es' THEN 'el negocio' ELSE 'the business' END);
  v_event := COALESCE(v_event, CASE v_lang WHEN 'pt' THEN 'o evento' WHEN 'fr' THEN 'l''événement' WHEN 'es' THEN 'el evento' ELSE 'the event' END);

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
        WHEN 'pt' THEN subject := 'Novo Pedido de Reserva'; body := v_customer || ' pediu uma reserva de ' || v_service || ' em ' || v_business || '. Aceite ou recuse no seu Dashboard.';
        WHEN 'fr' THEN subject := 'Nouvelle demande de réservation'; body := v_customer || ' a demandé une réservation pour ' || v_service || ' chez ' || v_business || '. Acceptez ou refusez depuis votre tableau de bord.';
        WHEN 'es' THEN subject := 'Nueva solicitud de reserva'; body := v_customer || ' solicitó una reserva de ' || v_service || ' en ' || v_business || '. Acepte o rechace desde su Panel.';
        ELSE subject := 'New Booking Request'; body := v_customer || ' requested a booking for ' || v_service || ' at ' || v_business || '. Accept or decline from your Dashboard.';
      END CASE;
    WHEN 'reminder_1h_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: 1 Hora'; body := 'A sua reserva de ' || v_service || ' em ' || v_business || ' começa em 1 hora!';
        WHEN 'fr' THEN subject := 'Rappel : 1 heure'; body := 'Votre réservation pour ' || v_service || ' chez ' || v_business || ' commence dans 1 heure !';
        WHEN 'es' THEN subject := 'Recordatorio: 1 hora'; body := 'Su reserva de ' || v_service || ' en ' || v_business || ' comienza en 1 hora.';
        ELSE subject := 'Reminder: 1 Hour'; body := 'Your booking for ' || v_service || ' at ' || v_business || ' starts in 1 hour!';
      END CASE;
    WHEN 'reminder_24h_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: Amanhã'; body := 'Tem uma reserva de ' || v_service || ' em ' || v_business || ' amanhã.';
        WHEN 'fr' THEN subject := 'Rappel : Demain'; body := 'Vous avez une réservation pour ' || v_service || ' chez ' || v_business || ' demain.';
        WHEN 'es' THEN subject := 'Recordatorio: Mañana'; body := 'Tiene una reserva de ' || v_service || ' en ' || v_business || ' mañana.';
        ELSE subject := 'Reminder: Tomorrow'; body := 'You have a booking for ' || v_service || ' at ' || v_business || ' tomorrow.';
      END CASE;
    WHEN 'reminder_1h_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: 1 Hora'; body := 'A reserva de ' || v_customer || ' para ' || v_service || ' começa em 1 hora.';
        WHEN 'fr' THEN subject := 'Rappel : 1 heure'; body := 'La réservation de ' || v_customer || ' pour ' || v_service || ' commence dans 1 heure.';
        WHEN 'es' THEN subject := 'Recordatorio: 1 hora'; body := 'La reserva de ' || v_customer || ' para ' || v_service || ' comienza en 1 hora.';
        ELSE subject := 'Reminder: 1 Hour'; body := v_customer || E'’s booking for ' || v_service || ' starts in 1 hour.';
      END CASE;
    WHEN 'reminder_24h_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: Amanhã'; body := 'A reserva de ' || v_customer || ' para ' || v_service || ' é amanhã.';
        WHEN 'fr' THEN subject := 'Rappel : Demain'; body := 'La réservation de ' || v_customer || ' pour ' || v_service || ' est demain.';
        WHEN 'es' THEN subject := 'Recordatorio: Mañana'; body := 'La reserva de ' || v_customer || ' para ' || v_service || ' es mañana.';
        ELSE subject := 'Reminder: Tomorrow'; body := v_customer || E'’s booking for ' || v_service || ' is tomorrow.';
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
revoke all on function public.render_notification_email(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.render_notification_email(text, text, jsonb) to service_role;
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
       AND bp.status = 'active'
       AND (bp.deactivated_until IS NULL OR bp.deactivated_until < now())

    UNION ALL
    SELECT 'service', s.id, coalesce(nullif(btrim(s.title), ''), s.name), s.description,
           NULL, '/specialists/' || coalesce(s.business_id::text, '') || '?tab=menu',
           NULL, NULL, s.created_at, bp2.owner_id,
           '{}'::jsonb,
           jsonb_build_object('price', s.price, 'currency', s.currency,
                              'duration', s.duration, 'businessId', s.business_id)
      FROM public.services s
      LEFT JOIN public.business_profiles bp2 ON bp2.id = s.business_id
      CROSS JOIN bucket b
     WHERE s.id = ANY (coalesce(b.service_ids, '{}'::uuid[]))
       AND s.status = 'active'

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
revoke all on function public.search_hydrate_v1(jsonb) from public, anon, authenticated;
grant execute on function public.search_hydrate_v1(jsonb) to authenticated, service_role;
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
      SELECT b.owner_id, s.status = 'active',
             coalesce(nullif(btrim(s.title), ''), s.name), s.description,
             concat_ws(' ', s.duration, coalesce(b.business_name, b.name)),
             '/specialists/' || coalesce(s.business_id::text, '') || '?tab=menu',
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
revoke all on function public.search_project_entity(text, uuid) from public, anon, authenticated;
grant execute on function public.search_project_entity(text, uuid) to service_role;
CREATE OR REPLACE FUNCTION public.validate_business_timezone()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if new.timezone is not null then
    new.timezone := btrim(new.timezone);
    if new.timezone = '' then
      new.timezone := null;
    elsif not exists (select 1 from pg_timezone_names z where z.name = new.timezone) then
      raise exception 'Fuso horário inválido: %', new.timezone using errcode = '22023';
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.validate_business_timezone() from public, anon, authenticated;
grant execute on function public.validate_business_timezone() to service_role;
drop trigger if exists bookings_guard_insert on public.bookings;
CREATE TRIGGER bookings_guard_insert BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION bookings_guard_insert();
drop trigger if exists bookings_guard_update on public.bookings;
CREATE TRIGGER bookings_guard_update BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION bookings_guard_update();
drop trigger if exists business_moderation_guard on public.business_profiles;
CREATE TRIGGER business_moderation_guard BEFORE INSERT OR UPDATE ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION enforce_business_moderation();
drop trigger if exists business_profiles_verification_guard on public.business_profiles;
CREATE TRIGGER business_profiles_verification_guard BEFORE INSERT OR UPDATE OF is_verified ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION business_profiles_verification_guard();
drop trigger if exists enforce_platform_text_safety_trigger on public.services;
CREATE TRIGGER enforce_platform_text_safety_trigger BEFORE INSERT OR UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION enforce_platform_text_safety('title', '500', 'description', '20000', 'currency', '100', 'duration', '2000', 'name', '500', 'status', '100', 'admin_message', '6000');
drop trigger if exists enforce_platform_text_safety_trigger on public.business_profiles;
CREATE TRIGGER enforce_platform_text_safety_trigger BEFORE INSERT OR UPDATE ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION enforce_platform_text_safety('name', '500', 'category', '2000', 'address', '2000', 'bio', '20000', 'business_name', '500', 'cover_url', '4096', 'logo_url', '4096', 'status', '100', 'admin_message', '6000', 'email', '320', 'phone', '64', 'deactivation_reason', '20000', 'public_id', '2000', 'cover_background_id', '2000', 'timezone', '2000');
drop trigger if exists enforce_platform_text_safety_trigger on public.bookings;
CREATE TRIGGER enforce_platform_text_safety_trigger BEFORE INSERT OR UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION enforce_platform_text_safety('status', '100');
drop trigger if exists enforce_service_moderation_trg on public.services;
CREATE TRIGGER enforce_service_moderation_trg BEFORE INSERT OR UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION enforce_service_moderation();
drop trigger if exists rate_limit_booking_insert on public.bookings;
CREATE TRIGGER rate_limit_booking_insert BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION enforce_write_rate_limit('booking_insert', '20', '3600');
drop trigger if exists search_sync_business_profiles on public.business_profiles;
CREATE TRIGGER search_sync_business_profiles AFTER INSERT OR DELETE OR UPDATE OF business_name, name, bio, category, categories, address, public_id, logo_url, status, deactivated_until, updated_at ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION search_sync_row();
drop trigger if exists search_sync_business_services on public.business_profiles;
CREATE TRIGGER search_sync_business_services AFTER UPDATE OF business_name, name ON public.business_profiles FOR EACH ROW WHEN (((old.business_name IS DISTINCT FROM new.business_name) OR (old.name IS DISTINCT FROM new.name))) EXECUTE FUNCTION search_sync_business_services();
drop trigger if exists search_sync_services on public.services;
CREATE TRIGGER search_sync_services AFTER INSERT OR DELETE OR UPDATE OF title, name, description, duration, business_id, status, moderated_at ON public.services FOR EACH ROW EXECUTE FUNCTION search_sync_row();
drop trigger if exists set_business_public_id_trigger on public.business_profiles;
CREATE TRIGGER set_business_public_id_trigger BEFORE INSERT ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION trg_set_business_public_id();
drop trigger if exists trg_business_profiles_validate_timezone on public.business_profiles;
CREATE TRIGGER trg_business_profiles_validate_timezone BEFORE INSERT OR UPDATE OF timezone ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION validate_business_timezone();
drop trigger if exists trg_fin_on_business_activated on public.business_profiles;
CREATE TRIGGER trg_fin_on_business_activated AFTER UPDATE ON public.business_profiles FOR EACH ROW EXECUTE FUNCTION fin_on_business_activated();
drop trigger if exists trg_notify_owner_pending_booking on public.bookings;
CREATE TRIGGER trg_notify_owner_pending_booking AFTER INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION notify_owner_pending_booking();
drop policy if exists bookings_delete_allowed on public.bookings;
create policy bookings_delete_allowed on public.bookings as permissive for delete to public using (((( SELECT auth.uid() AS uid) = user_id) OR (( SELECT auth.uid() AS uid) = business_id)));
drop policy if exists bookings_insert_user on public.bookings;
create policy bookings_insert_user on public.bookings as permissive for insert to public with check ((( SELECT auth.uid() AS uid) = user_id));
drop policy if exists bookings_select_member on public.bookings;
create policy bookings_select_member on public.bookings as permissive for select to authenticated using (((business_id IN ( SELECT bp.id
   FROM business_profiles bp
  WHERE (bp.owner_id = ( SELECT auth.uid() AS uid)))) OR ( SELECT is_admin() AS is_admin) OR ( SELECT worker_has_permission('geral'::text) AS worker_has_permission)));
drop policy if exists bookings_select_public on public.bookings;
create policy bookings_select_public on public.bookings as permissive for select to public using (((user_id = ( SELECT auth.uid() AS uid)) OR (business_id = ( SELECT auth.uid() AS uid))));
drop policy if exists bookings_update on public.bookings;
create policy bookings_update on public.bookings as permissive for update to public using (((user_id = ( SELECT auth.uid() AS uid)) OR (business_id = ( SELECT auth.uid() AS uid)) OR (business_id IN ( SELECT bp.id
   FROM business_profiles bp
  WHERE (bp.owner_id = ( SELECT auth.uid() AS uid)))))) with check (((user_id = ( SELECT auth.uid() AS uid)) OR (business_id = ( SELECT auth.uid() AS uid)) OR (business_id IN ( SELECT bp.id
   FROM business_profiles bp
  WHERE (bp.owner_id = ( SELECT auth.uid() AS uid))))));
drop policy if exists compliance_gate_insert_bookings on public.bookings;
create policy compliance_gate_insert_bookings on public.bookings as restrictive for insert to authenticated with check ((NOT ( SELECT has_pending_compliance() AS has_pending_compliance)));
drop policy if exists compliance_gate_update_bookings on public.bookings;
create policy compliance_gate_update_bookings on public.bookings as restrictive for update to authenticated using ((NOT ( SELECT has_pending_compliance() AS has_pending_compliance)));
drop policy if exists business_profiles_insert on public.business_profiles;
create policy business_profiles_insert on public.business_profiles as permissive for insert to public with check (((owner_id = ( SELECT auth.uid() AS uid)) OR (id = ( SELECT auth.uid() AS uid))));
drop policy if exists business_profiles_select_public on public.business_profiles;
create policy business_profiles_select_public on public.business_profiles as permissive for select to public using (((status = 'active'::text) OR (owner_id = ( SELECT auth.uid() AS uid)) OR ( SELECT is_admin() AS is_admin)));
drop policy if exists business_profiles_select_staff on public.business_profiles;
create policy business_profiles_select_staff on public.business_profiles as permissive for select to authenticated using ((( SELECT worker_has_permission('geral'::text) AS worker_has_permission) OR ( SELECT worker_has_permission('businesses'::text) AS worker_has_permission) OR ( SELECT worker_has_permission('deactivated'::text) AS worker_has_permission) OR ( SELECT worker_has_permission('approvals'::text) AS worker_has_permission)));
drop policy if exists business_profiles_update on public.business_profiles;
create policy business_profiles_update on public.business_profiles as permissive for update to public using (((owner_id = ( SELECT auth.uid() AS uid)) OR (id = ( SELECT auth.uid() AS uid)) OR ( SELECT is_admin() AS is_admin))) with check (((owner_id = ( SELECT auth.uid() AS uid)) OR (id = ( SELECT auth.uid() AS uid)) OR ( SELECT is_admin() AS is_admin)));
drop policy if exists compliance_gate_insert_services on public.services;
create policy compliance_gate_insert_services on public.services as restrictive for insert to authenticated with check ((NOT ( SELECT has_pending_compliance() AS has_pending_compliance)));
drop policy if exists compliance_gate_update_services on public.services;
create policy compliance_gate_update_services on public.services as restrictive for update to authenticated using ((NOT ( SELECT has_pending_compliance() AS has_pending_compliance)));
drop policy if exists services_delete_owner on public.services;
create policy services_delete_owner on public.services as permissive for delete to public using ((EXISTS ( SELECT 1
   FROM business_profiles bp
  WHERE ((bp.id = services.business_id) AND (bp.owner_id = ( SELECT auth.uid() AS uid))))));
drop policy if exists services_insert_owner on public.services;
create policy services_insert_owner on public.services as permissive for insert to public with check ((EXISTS ( SELECT 1
   FROM business_profiles bp
  WHERE ((bp.id = services.business_id) AND (bp.owner_id = ( SELECT auth.uid() AS uid))))));
drop policy if exists services_select_public on public.services;
create policy services_select_public on public.services as permissive for select to public using (((status = 'active'::text) OR (EXISTS ( SELECT 1
   FROM business_profiles bp
  WHERE ((bp.id = services.business_id) AND (bp.owner_id = ( SELECT auth.uid() AS uid))))) OR ( SELECT is_admin() AS is_admin)));
drop policy if exists services_select_staff on public.services;
create policy services_select_staff on public.services as permissive for select to authenticated using ((( SELECT worker_has_permission('approvals'::text) AS worker_has_permission) OR ( SELECT worker_has_permission('geral'::text) AS worker_has_permission)));
drop policy if exists services_update_owner on public.services;
create policy services_update_owner on public.services as permissive for update to public using ((EXISTS ( SELECT 1
   FROM business_profiles bp
  WHERE ((bp.id = services.business_id) AND (bp.owner_id = ( SELECT auth.uid() AS uid)))))) with check ((EXISTS ( SELECT 1
   FROM business_profiles bp
  WHERE ((bp.id = services.business_id) AND (bp.owner_id = ( SELECT auth.uid() AS uid))))));
grant delete on public.bookings to authenticated;
grant insert on public.bookings to authenticated;
grant select on public.bookings to authenticated;
grant update on public.bookings to authenticated;
grant delete on public.bookings to service_role;
grant insert on public.bookings to service_role;
grant references on public.bookings to service_role;
grant select on public.bookings to service_role;
grant trigger on public.bookings to service_role;
grant truncate on public.bookings to service_role;
grant update on public.bookings to service_role;
grant delete on public.services to authenticated;
grant insert on public.services to authenticated;
grant select on public.services to authenticated;
grant update on public.services to authenticated;
grant delete on public.services to service_role;
grant insert on public.services to service_role;
grant references on public.services to service_role;
grant select on public.services to service_role;
grant trigger on public.services to service_role;
grant truncate on public.services to service_role;
grant update on public.services to service_role;
notify pgrst, 'reload schema';
commit;
