-- The face-to-face (video) switch an admin turns off — and back on — from the console.
--
-- WHY. The owner, 2026-10-17: "ative para todos especialista da plataforma" and then "ponha um botão
-- no admin onde pode desligar". The Worker's MENTORING_VIDEO decides whether the video routes exist;
-- turning them off there takes a code change and a deploy. The database already mirrors the switch
-- (platform_settings.mentoring_video_bookings, read by video_bookings_open): this makes that one key
-- the off switch for EVERYTHING video, with no deploy:
--   * new video bookings and the face-to-face options (booking_create, booking_menu, service_save,
--     service_list_mine — they already read video_bookings_open);
--   * every session gate: mentoring_booking_facts.eligible (the join ticket, the on-demand claim, the
--     cron's materialize, the "upcoming" list and its Entrar button all read it);
--   * the provider spend: mentoring_provision_claim prepares no room while it is off.
-- Turning it off is the safe direction: an admin does it at once, with a confirmation. Turning it on
-- spends the platform's money, so it takes the security code of platform_security_codes (the same
-- brake as the post-moderation switch: five wrong codes lock it for 15 minutes). Who changed it and
-- when are kept on the setting row.
--
-- ROLLBACK. Turning the key on restores today's behaviour; the two rewrites below only add the key to
-- their gates (bodies otherwise as 20261017130000 wrote them).

set local lock_timeout = '5s';

-- 1. The session gate reads the switch.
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
          and not public.users_are_blocked(b.user_id, bp.owner_id)
          and public.video_bookings_open(b.business_id) is true)
    from public.bookings b
    left join public.business_profiles bp on bp.id = b.business_id
   where b.id = p_booking_id;
$function$;

-- 2. No room is prepared while the switch is off (the provider is paid per room).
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
       and exists (select 1 from public.bookings b
                    where b.id = s.booking_id and b.status = 'approved' and b.mode = 'video'
                      and public.video_bookings_open(b.business_id) is true)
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

-- 3. What the console shows: the switch, whether a security code exists, how many businesses a pilot
--    limits it to (0 = every business), and the last change. Admins only.
create function public.admin_mentoring_video_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if (select public.is_admin()) is distinct from true then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'enabled', coalesce(ps.bool_value, false),
      'has_code', exists (select 1 from public.platform_security_codes c where c.key = 'mentoring_video_bookings'),
      'pilot_businesses', (select count(*) from public.mentoring_video_pilot),
      'updated_at', ps.updated_at,
      'updated_by_name', (select p.full_name from public.profiles p where p.id = ps.updated_by))
      from (select 1) as one
      left join public.platform_settings ps on ps.key = 'mentoring_video_bookings');
end;
$$;
revoke all on function public.admin_mentoring_video_state() from public, anon, authenticated;
grant execute on function public.admin_mentoring_video_state() to authenticated, service_role;

-- 4. The switch. Off: an admin, at once. On: an admin with the security code.
create function public.admin_set_mentoring_video(p_enabled boolean, p_code text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_hash text;
  v_failures integer;
begin
  if (select public.is_admin()) is distinct from true then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'p_enabled is required' using errcode = '22023';
  end if;

  if p_enabled then
    select count(*) into v_failures
      from public.platform_security_attempts
     where key = 'mentoring_video_bookings' and not succeeded and created_at > now() - interval '15 minutes';
    if v_failures >= 5 then
      return jsonb_build_object('ok', false, 'reason', 'locked');
    end if;
    select code_hash into v_hash from public.platform_security_codes where key = 'mentoring_video_bookings';
    if v_hash is null then
      return jsonb_build_object('ok', false, 'reason', 'no_code');
    end if;
    if p_code is null or v_hash <> extensions.crypt(p_code, v_hash) then
      insert into public.platform_security_attempts (key, user_id, succeeded) values ('mentoring_video_bookings', v_uid, false);
      return jsonb_build_object('ok', false, 'reason', 'invalid_code');
    end if;
    insert into public.platform_security_attempts (key, user_id, succeeded) values ('mentoring_video_bookings', v_uid, true);
  end if;

  insert into public.platform_settings (key, bool_value, updated_at, updated_by)
  values ('mentoring_video_bookings', p_enabled, now(), v_uid)
  on conflict (key) do update
    set bool_value = excluded.bool_value, updated_at = now(), updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'enabled', p_enabled);
end;
$$;
revoke all on function public.admin_set_mentoring_video(boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_mentoring_video(boolean, text) to authenticated, service_role;
