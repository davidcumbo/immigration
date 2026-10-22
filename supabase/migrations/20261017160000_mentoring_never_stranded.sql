-- Video mentoring: no provider failure strands a session, a provider that refuses the platform is
-- heard of, and the meeting and the call screen carry the service's title.
--
-- WHY. 2026-10-17, production: the Worker's REALTIMEKIT_API_TOKEN was a token RealtimeKit refused
-- (HTTP 401). The Worker read any non-429 4xx as the ROW's fault and reported it terminal, so
-- mentoring_provision_fail parked the session as 'failed', and mentoring_provision_claim, which took
-- only 'pending' rows, never looked at it again: a session stranded by a fault of the platform's
-- credentials. Nobody was told the credentials were broken.
--
-- WHAT.
--   1. platform_settings.jsonb_value: the structured value of a key that is more than a switch. The
--      key 'mentoring_provider_health' holds {ok, code, since, checked_at}. Members read the
--      switches (the composer, the booking screens) but not this key: the select policy leaves it
--      out, and the console reads it through admin_mentoring_video_state().
--   2. mentoring_provision_claim takes 'failed' rows as well as 'pending' ones, on the same other
--      conditions. 'failed' becomes a label for the operator (eight attempts, or a terminal report
--      from an older Worker), never a dead end.
--   3. mentoring_provision_fail never schedules a retry later than the moment the join opens: inside
--      or near the window a row is retried within a minute. p_terminal stays in the signature (the
--      deployed Worker sends it) and only sets the label.
--   4. mentoring_provider_health_record(p_ok, p_code), service_role only: the Worker's verdict on the
--      provider ('ok', 'auth_error', 'config_error'), written only when it changes. The healthy ->
--      failing transition gives every admin ONE in-app notification, at most one per admin, code and
--      UTC day, so a provider that flaps cannot flood them.
--   5. mentoring_claim_fields also returns service_title (the Worker creates the meeting with it, never
--      with an id); mentoring_join_ticket also returns service_title, counterpart_name (as
--      mentoring_upcoming names the other party) and counterpart_avatar_url whenever it carries a role.
--   6. admin_mentoring_video_state() also returns provider_health.
-- Every rewritten function keeps its live mode, search_path and grants (restated below and checked
-- at the end); the bodies are production's (20261015120000, 20261017140000) plus the edits above.
--
-- DEPLOY ORDER. Either. A Worker of this change against the old functions: the health call is refused
-- (logged, retried next tick, never fatal), meetings are titled HIMMIH and the call header is empty
-- until this file runs. The old Worker against this file: unchanged, except that the rows it parks
-- as 'failed' are claimed again.
--
-- ROLLBACK. Re-run the previous bodies (20261015120000: mentoring_claim_fields,
-- mentoring_provision_fail, mentoring_join_ticket; 20261017140000: mentoring_provision_claim,
-- admin_mentoring_video_state), then
--   drop function public.mentoring_provider_health_record(boolean, text);
--   delete from public.platform_settings where key = 'mentoring_provider_health';
--   alter policy platform_settings_select on public.platform_settings using (true);
--   alter table public.platform_settings drop column jsonb_value;

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. platform_settings: a structured value, and the health row kept from members
-- ---------------------------------------------------------------------------
alter table public.platform_settings add column if not exists jsonb_value jsonb;

comment on column public.platform_settings.jsonb_value is
  'The structured value of a key that is more than a switch (NULL for the switches). '
  'mentoring_provider_health: {ok, code, since, checked_at}, written only by mentoring_provider_health_record().';

alter policy platform_settings_select on public.platform_settings
  using (key <> 'mentoring_provider_health');

-- ---------------------------------------------------------------------------
-- 2. The claim fields carry the service's title
-- ---------------------------------------------------------------------------
create or replace function public.mentoring_claim_fields(p_session_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
           'session_id', s.id,
           'lease_token', s.lease_token,
           'booking_id', s.booking_id,
           'business_id', s.business_id,
           'mentor_id', s.mentor_id,
           'client_id', s.client_id,
           'mentor_name', coalesce(nullif(pm.full_name, ''), nullif(bp.business_name, ''), nullif(bp.name, '')),
           'client_name', nullif(pc.full_name, ''),
           'provider_meeting_id', s.provider_meeting_id,
           'mentor_participant_id', s.mentor_participant_id,
           'client_participant_id', s.client_participant_id,
           'has_mentor_token', s.mentor_token_sealed is not null,
           'has_client_token', s.client_token_sealed is not null,
           'starts_at', s.starts_at,
           'attempts', s.attempts,
           'last_error', s.last_error,
           -- The meeting is created with it (the call screen shows it), never with an id.
           'service_title', coalesce(nullif(btrim(sv.title), ''), nullif(btrim(sv.name), '')))
    from public.mentoring_sessions s
    left join public.profiles pm on pm.id = s.mentor_id
    left join public.profiles pc on pc.id = s.client_id
    left join public.business_profiles bp on bp.id = s.business_id
    left join public.bookings b on b.id = s.booking_id
    left join public.services sv on sv.id = b.service_id
   where s.id = p_session_id;
$$;

revoke all on function public.mentoring_claim_fields(uuid) from public, anon, authenticated;
grant execute on function public.mentoring_claim_fields(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. The claim takes failed rows back
-- ---------------------------------------------------------------------------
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
       -- 'pending' and 'failed' (the CHECK allows nothing else): a row once parked is retried like
       -- any other when due, so no provider failure strands a session (20261017160000).
       and s.provision_state <> 'ready'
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

revoke all on function public.mentoring_provision_claim(integer, integer) from public, anon, authenticated;
grant execute on function public.mentoring_provision_claim(integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. A failure never schedules past the opening of the join
-- ---------------------------------------------------------------------------
create or replace function public.mentoring_provision_fail(
  p_session_id uuid, p_lease uuid, p_retry_after_seconds integer, p_code text, p_terminal boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.mentoring_sessions s
     -- The Worker's retry, but never later than the moment the join opens: a person who arrives must
     -- find the row being retried, not parked behind a back-off that outlives the session. Inside or
     -- near the window that is within a minute; days ahead, the retry as asked.
     set next_attempt_at = least(now() + make_interval(secs => least(86400, greatest(1, coalesce(p_retry_after_seconds, 60)))),
                                 greatest(now() + interval '60 seconds', s.starts_at - interval '10 minutes')),
         last_error = left(regexp_replace(coalesce(p_code, 'unknown'), '[^A-Za-z0-9_.:-]', '', 'g'), 64),
         lease_token = null,
         lease_until = null,
         -- A label for the operator (a terminal report from an older Worker, or the eighth attempt):
         -- the claim takes failed rows back, so it is never a dead end.
         provision_state = case when coalesce(p_terminal, false) or s.attempts >= 8 then 'failed' else s.provision_state end,
         updated_at = now()
   where s.id = p_session_id
     and p_lease is not null
     and s.lease_token = p_lease;
end;
$$;

revoke all on function public.mentoring_provision_fail(uuid, uuid, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.mentoring_provision_fail(uuid, uuid, integer, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 5. The join ticket carries the call screen's header
-- ---------------------------------------------------------------------------
create or replace function public.mentoring_join_ticket(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid       uuid := auth.uid();
  v_f         record;
  v_s         record;
  v_c         record;
  v_role      text;
  v_starts_at timestamptz;
  v_ends_at   timestamptz;
  v_state     text;
  v_token     bytea;
  v_answer    jsonb;
begin
  if v_uid is null or p_booking_id is null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  select * into v_f from public.mentoring_booking_facts(p_booking_id);
  if v_f.booking_id is null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  -- The caller's role, before anything else is looked at: a stranger learns nothing further.
  if v_uid = v_f.client_id then
    v_role := 'client';
  elsif v_uid = v_f.mentor_id then
    v_role := 'mentor';
  else
    return jsonb_build_object('state', 'unavailable');
  end if;

  -- Fail closed: no zone, mentor = client, a banned party, or a block between them. IS DISTINCT
  -- FROM TRUE, never `not`: a NULL refuses too.
  if v_f.eligible is distinct from true then
    return jsonb_build_object('state', 'unavailable');
  end if;

  -- The booking's live session: its one scheduled row. A closed row of an earlier approval no
  -- longer speaks for the booking (see the partial unique index).
  select s.id, s.provision_state, s.starts_at, s.ends_at, s.provider_meeting_id,
         s.mentor_token_sealed, s.client_token_sealed, s.mentor_joined_at, s.client_joined_at
    into v_s
    from public.mentoring_sessions s
   where s.booking_id = v_f.booking_id
     and s.status = 'scheduled';

  -- The row's own clock once it exists (hub_set_timezone keeps future rows in step with the
  -- business's zone); the computed one until then.
  v_starts_at := coalesce(v_s.starts_at, v_f.starts_at);
  v_ends_at   := coalesce(v_s.ends_at, v_f.ends_at);
  v_token     := case v_role when 'mentor' then v_s.mentor_token_sealed else v_s.client_token_sealed end;

  if v_f.booking_status in ('pending', 'rejected', 'cancelled') then
    v_state := 'not_approved';
  elsif v_f.booking_status = 'completed' then
    v_state := 'ended';
  elsif v_f.booking_status is distinct from 'approved' then
    -- Anything else — a NULL included — is no booking to join.
    return jsonb_build_object('state', 'unavailable');
  elsif now() < v_starts_at - interval '10 minutes' then
    v_state := 'too_early';
  elsif now() > v_ends_at + interval '15 minutes' then
    v_state := 'ended';
  elsif v_s.id is not null and v_s.provision_state = 'ready' and v_token is not null then
    v_state := 'ready';
  else
    v_state := 'not_provisioned';
  end if;

  -- The call screen's header, for a caller who is a party: the service, and the other party as the
  -- upcoming list names them (mentoring_upcoming) — the business for the client, the client for the
  -- mentor — with their picture as stored: the business's logo, else its owner's avatar; the
  -- client's avatar. The Worker hands on only what the platform's URL rules allow.
  select coalesce(nullif(btrim(sv.title), ''), nullif(btrim(sv.name), '')) as service_title,
         case v_role
           when 'client' then coalesce(nullif(bp.business_name, ''), bp.name)
           else pc.full_name
         end as counterpart_name,
         case v_role
           when 'client' then coalesce(nullif(btrim(bp.logo_url), ''), nullif(btrim(pm.avatar_url), ''))
           else nullif(btrim(pc.avatar_url), '')
         end as counterpart_avatar_url
    into v_c
    from public.bookings b
    left join public.services sv on sv.id = b.service_id
    left join public.business_profiles bp on bp.id = v_f.business_id
    left join public.profiles pm on pm.id = v_f.mentor_id
    left join public.profiles pc on pc.id = v_f.client_id
   where b.id = v_f.booking_id;

  v_answer := jsonb_build_object(
    'state', v_state,
    'role', v_role,
    'session_id', v_s.id,
    'business_id', v_f.business_id,
    'provider_meeting_id', v_s.provider_meeting_id,
    'starts_at', v_starts_at,
    'ends_at', v_ends_at,
    'join_opens_at', v_starts_at - interval '10 minutes',
    'joined_recorded', (case v_role when 'mentor' then v_s.mentor_joined_at else v_s.client_joined_at end) is not null,
    'service_title', v_c.service_title,
    'counterpart_name', v_c.counterpart_name,
    'counterpart_avatar_url', v_c.counterpart_avatar_url);

  if v_state = 'ready' then
    -- encode() wraps base64 at 76 columns: one clean line here (the Worker's decoder, seal.ts,
    -- strips whitespace too — both sides are defensive).
    v_answer := v_answer || jsonb_build_object('token_sealed', replace(encode(v_token, 'base64'), E'\n', ''));
  end if;

  return v_answer;
end;
$$;

revoke all on function public.mentoring_join_ticket(uuid) from public, anon, authenticated;
grant execute on function public.mentoring_join_ticket(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. The provider's health, recorded when it changes; the admins hear of a refusal
-- ---------------------------------------------------------------------------
-- The Worker sends a verdict only when it differs from the last one it sent (its memory is KV, with
-- a TTL), so the common case is one primary-key read and no write. A change takes an advisory lock
-- on this key: the cron's probe and a join may report the same change at once, and only the first
-- may write it and tell the admins. Returns whether it wrote.
create function public.mentoring_provider_health_record(p_ok boolean, p_code text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_code text := btrim(coalesce(p_code, ''));
  v_old  jsonb;
  v_now  timestamptz := now();
begin
  -- Exactly the Worker's three verdicts, consistent with p_ok: it works, or it refuses the platform.
  if p_ok is null or v_code not in ('ok', 'auth_error', 'config_error') or p_ok <> (v_code = 'ok') then
    raise exception 'mentoring: a provider verdict is ok, auth_error or config_error' using errcode = '22023';
  end if;

  select ps.jsonb_value into v_old from public.platform_settings ps where ps.key = 'mentoring_provider_health';
  if v_old ->> 'code' is not distinct from v_code then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('mentoring_provider_health', 0));
  select ps.jsonb_value into v_old from public.platform_settings ps where ps.key = 'mentoring_provider_health';
  if v_old ->> 'code' is not distinct from v_code then
    return false;
  end if;

  insert into public.platform_settings (key, bool_value, jsonb_value, updated_at, updated_by)
  values ('mentoring_provider_health', p_ok,
          jsonb_build_object(
            'ok', p_ok,
            'code', v_code,
            -- Since when the platform has been healthy, or failing: a failure that changes its code
            -- (auth_error -> config_error) is the same outage.
            'since', case when (v_old ->> 'ok')::boolean is not distinct from p_ok then v_old -> 'since' else to_jsonb(v_now) end,
            'checked_at', v_now),
          v_now, null)
  on conflict (key) do update
    set bool_value = excluded.bool_value, jsonb_value = excluded.jsonb_value, updated_at = excluded.updated_at, updated_by = null;

  -- Healthy (or never recorded) -> failing: one notification for every admin (user_roles, as
  -- is_admin() reads it), in their language. The dedupe key holds the code and the UTC day.
  if not p_ok and coalesce((v_old ->> 'ok')::boolean, true) then
    insert into public.notifications (user_id, type, title, content, status, dedupe_key)
    select ur.user_id,
           'mentoring_provider_rejected',
           case l.lang
             when 'en' then 'Video calls at risk'
             when 'es' then 'Videollamadas en riesgo'
             when 'fr' then 'Appels vidéo menacés'
             else 'Videochamadas em risco'
           end,
           case l.lang || ':' || v_code
             when 'en:auth_error' then 'The video provider rejected the platform''s credentials (API token). No session can be prepared until this is fixed; see the video switch in the console.'
             when 'en:config_error' then 'The video provider rejected the platform''s configuration (app or presets). No session can be prepared until this is fixed; see the video switch in the console.'
             when 'es:auth_error' then 'El proveedor de vídeo rechazó las credenciales de la plataforma (token de la API). No se puede preparar ninguna sesión hasta corregirlo; consulte el interruptor de videollamadas en la consola.'
             when 'es:config_error' then 'El proveedor de vídeo rechazó la configuración de la plataforma (aplicación o presets). No se puede preparar ninguna sesión hasta corregirlo; consulte el interruptor de videollamadas en la consola.'
             when 'fr:auth_error' then 'Le fournisseur vidéo a refusé les identifiants de la plateforme (jeton d''API). Aucune session ne peut être préparée tant que ce n''est pas corrigé ; voir l''interrupteur des appels vidéo dans la console.'
             when 'fr:config_error' then 'Le fournisseur vidéo a refusé la configuration de la plateforme (application ou presets). Aucune session ne peut être préparée tant que ce n''est pas corrigé ; voir l''interrupteur des appels vidéo dans la console.'
             when 'pt:auth_error' then 'O fornecedor de vídeo recusou as credenciais da plataforma (token da API). Nenhuma sessão pode ser preparada até ser corrigido; veja o interruptor das videochamadas na consola.'
             else 'O fornecedor de vídeo recusou a configuração da plataforma (aplicação ou presets). Nenhuma sessão pode ser preparada até ser corrigido; veja o interruptor das videochamadas na consola.'
           end,
           'sent',
           'mentoring_provider:' || v_code || ':' || to_char(v_now at time zone 'UTC', 'YYYY-MM-DD') || ':' || ur.user_id::text
      from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
      cross join lateral (
        select case lower(left(coalesce(p.preferred_language, 'pt'), 2))
                 when 'en' then 'en' when 'es' then 'es' when 'fr' then 'fr' else 'pt'
               end as lang
      ) l
     where ur.role = 'admin'
    on conflict (dedupe_key) do nothing;
  end if;
  return true;
end;
$$;

revoke all on function public.mentoring_provider_health_record(boolean, text) from public, anon, authenticated;
grant execute on function public.mentoring_provider_health_record(boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. The console sees the provider's health
-- ---------------------------------------------------------------------------
create or replace function public.admin_mentoring_video_state()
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
      'updated_by_name', (select p.full_name from public.profiles p where p.id = ps.updated_by),
      -- {ok, code, since, checked_at} as the Worker last recorded it, or null until it first did.
      'provider_health', (select h.jsonb_value from public.platform_settings h where h.key = 'mentoring_provider_health'))
      from (select 1) as one
      left join public.platform_settings ps on ps.key = 'mentoring_video_bookings');
end;
$$;

revoke all on function public.admin_mentoring_video_state() from public, anon, authenticated;
grant execute on function public.admin_mentoring_video_state() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Fail loudly if the result is not what this file promises
-- ---------------------------------------------------------------------------
do $check$
declare
  f text;
begin
  foreach f in array array[
    'public.mentoring_claim_fields(uuid)', 'public.mentoring_provision_claim(integer, integer)',
    'public.mentoring_provision_fail(uuid, uuid, integer, text, boolean)', 'public.mentoring_provider_health_record(boolean, text)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')
       or not has_function_privilege('service_role', f, 'execute') then
      raise exception '% must be executable by service_role alone', f;
    end if;
  end loop;
  foreach f in array array['public.mentoring_join_ticket(uuid)', 'public.admin_mentoring_video_state()'] loop
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception '% must be executable by authenticated and not by anon', f;
    end if;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public'
                and p.proname in ('mentoring_claim_fields', 'mentoring_provision_claim', 'mentoring_provision_fail', 'mentoring_join_ticket',
                                  'mentoring_provider_health_record', 'admin_mentoring_video_state')
                and (not p.prosecdef or p.proconfig is distinct from array['search_path=pg_catalog, public'])) then
    raise exception 'a mentoring function lost SECURITY DEFINER or its search_path';
  end if;
end
$check$;

notify pgrst, 'reload schema';
