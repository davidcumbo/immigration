-- A specialist with a confirmed service still to be performed cannot delete or deactivate the account.
--
-- THE RULE (the owner, 2026-11-06): "um especialista com serviço confirmado e ainda não realizado não pode eliminar nem desativar a
-- conta; deve esperar o serviço terminar (o tempo da última mentoria)". A confirmed service is a booking in status 'approved' —
-- the specialist approved it, or the service confirms by itself — whose end is still ahead. The account is held until the LAST of
-- them has ended. A request still pending, and a booking cancelled, rejected, completed or already over, hold nothing. Banning
-- stays free for the staff (an emergency tool), and so does a specialist who simply has nothing booked.
--
-- WHY HERE AND NOT ONLY ON THE SCREEN. Leaving clears business_profiles.owner_id (ON DELETE SET NULL) and booking_housekeeping() then
-- cancels every future booking of a business with no owner ('specialist_unavailable') and tells the customers: today a specialist who
-- deletes the account has the system cancel the sessions they confirmed. account_delete_self is executable by every signed-in member
-- through PostgREST, so a screen can be walked around; the control is in the function and the screens only explain it.
--
-- WHAT CHANGES
--   account_exit_hold(uuid)       NEW, internal (no client may execute it): { count, until } of the confirmed services still to be
--                                 performed by the owner of a business — the one definition of the rule.
--   account_exit_hold_self()      NEW, no argument, for the signed-in member: the same answer about themself, so the Settings screens
--                                 (through the Worker) can say why before the member tries.
--   account_delete_self()         the native app's function, unchanged apart from the guard: it refuses with HTTP 409 'confirmed_services'
--                                 (public.booking_refuse, the bookings feature's refusal) before anything is touched.
--   worker_manage_user(...)       the staff's function, unchanged apart from the guard: 'deactivate' and 'delete' are refused the same way;
--                                 'ban' and 'activate' are not. (Member deactivation is not self-service: the Settings screen sends the
--                                 member to the staff, who use this function.)
-- Both redefined functions are the live ones, verbatim, with the guard inserted (tools/build-exit-guard-migration.mjs --verify proves it).
-- Privileges and security mode are stated again so a fresh database gets the live ones; on production they change nothing.
--
-- KNOWN AND ACCEPTED. A customer's automatic confirmation that commits in the same instant as the deletion can slip past the check;
-- the booking is then cancelled and the customer told, which is today's behaviour for every deletion.
--
-- REHEARSE before applying: inside BEGIN … ROLLBACK (supabase/tests/account_exit_guard_live.mjs), then the live suites (AGENTS.md).

create or replace function public.account_exit_hold(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object('count', count(*), 'until', max(b.ends_at))
    from public.business_profiles bp
    join public.bookings b on b.business_id = bp.id
   where bp.owner_id = p_user_id
     and b.status = 'approved'
     and b.ends_at > now()
$$;
revoke all on function public.account_exit_hold(uuid) from public, anon, authenticated, service_role;
comment on function public.account_exit_hold(uuid) is
  'How many confirmed (approved) bookings of the business this person owns are still to be performed, and when the last one ends: {count, until}. The one definition of the rule that holds a specialist''s account (account_delete_self, worker_manage_user). Internal: no client role may execute it.';

create or replace function public.account_exit_hold_self()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  return public.account_exit_hold(v_uid);
end;
$$;
revoke all on function public.account_exit_hold_self() from public, anon;
grant execute on function public.account_exit_hold_self() to authenticated;
comment on function public.account_exit_hold_self() is
  'account_exit_hold for the signed-in member only: {count, until} of the confirmed services they still have to perform. Lets the Settings screens explain why deleting or deactivating the account is held.';

create or replace function public.account_delete_self()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_prev_sub text := current_setting('request.jwt.claim.sub', true);
  v_prev_claims text := current_setting('request.jwt.claims', true);
  v_cleared integer := 0;
  v_kept integer := 0;
  v_hold jsonb;
  v_tombstone text;
  r record;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.account_deletions where user_id = v_uid) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  -- A specialist with a confirmed service still to be performed cannot leave (the header of this migration): refused here,
  -- before the claims are set aside and before a single row changes. The refusal is an error, never an answer, so the Worker
  -- route reads it as a failure and does not touch the member's files.
  v_hold := public.account_exit_hold(v_uid);
  if (v_hold ->> 'count')::integer > 0 then
    perform public.booking_refuse(409, 'confirmed_services', 'Confirmed services must finish first.', v_hold::text);
  end if;

  -- From here the function is the trusted server-side path (see THE GUARDS); v_uid is all it uses.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- (1) What a hard delete would have done, from the catalogue: single-column foreign keys of
  --     public tables to profiles or auth.users. Deletes first, then the references cleared.
  --     Besides the cascades, the member's own private modules (see WHAT GOES) are deleted.
  for r in
    select k.tbl, k.col, k.act
      from (
        select con.conrelid::regclass as tbl, att.attname as col,
               case
                 when con.confdeltype = 'c' then 'delete'
                 when con.confdeltype = 'n' then 'clear'
                 when rel.relname like 'journey\_%' or rel.relname = 'publicity_screens' then 'delete'
               end as act
          from pg_constraint con
          join pg_class rel on rel.oid = con.conrelid
          join pg_namespace nsp on nsp.oid = rel.relnamespace
          join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
         where con.contype = 'f'
           and array_length(con.conkey, 1) = 1
           and nsp.nspname = 'public'
           and con.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
           and con.conrelid <> 'public.profiles'::regclass
           and con.conrelid <> 'public.account_deletions'::regclass
      ) k
     where k.act is not null
     order by case k.act when 'delete' then 0 else 1 end, k.tbl::text
  loop
    begin
      if r.act = 'delete' then
        execute format('delete from %s where %I = $1', r.tbl, r.col) using v_uid;
      else
        execute format('update %s set %I = null where %I = $1', r.tbl, r.col, r.col) using v_uid;
      end if;
      v_cleared := v_cleared + 1;
    exception when insufficient_privilege or foreign_key_violation then
      -- (a) An append-only ledger or audit trail (financial_*, ad_*, organization_audit_logs,
      -- community contributions…): the guard that makes it append-only answers 42501 to this
      -- statement as it would to any other. (b) A row a kept record still points at — an advertiser's
      -- creative on the media asset the member uploaded, a contribution on the event they organised —
      -- answers 23503, as a hard delete would. Either way the rows stay, pointing at a profile with
      -- nothing of the person left in it, like the references below. Any other error ends the call
      -- and leaves the account whole.
      v_kept := v_kept + 1;
    end;
    -- Everything else with 'r' (restrict), 'a' (no action) or 'd' (set default) is kept, as a hard
    -- delete would have refused: the ledgers, help requests, advertiser and organisation records.
  end loop;

  -- (2) The profile stays for the ledgers that point at it, with nothing of the person in it.
  update public.profiles
     set full_name = 'Conta eliminada',
         username = null,
         email = null,
         avatar_url = null,
         poster_url = null,
         poster_background_id = null,
         bio = null,
         birth_date = null,
         gender = null,
         profession = null,
         interests = '{}',
         spoken_languages = '{}',
         language = null,
         preferred_language = null,
         continent = null,
         country = null,
         country_code = null,
         current_city = null,
         current_city_id = null,
         origin_continent = null,
         origin_country = null,
         origin_country_code = null,
         origin_city = null,
         origin_city_id = null,
         destination_country = null,
         destination_country_code = null,
         leadership_city = null,
         leadership_country_id = null,
         platform_role = 'user',
         appointed_at = null,
         appointed_by = null,
         status = 'deactivated',
         deactivated_until = '9999-12-31 00:00:00+00'::timestamptz,
         deactivation_reason = 'account_deleted'
   where id = v_uid;

  -- (3) The sign-in identity ends. The e-mail is freed, the password gone, every provider link,
  --     session, refresh token and MFA factor removed, and sign-in refused for good.
  v_tombstone := 'deleted-' || replace(v_uid::text, '-', '') || '@deleted.invalid';
  for r in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'auth' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
     order by c.table_name
  loop
    execute format('delete from auth.%I where user_id::text = $1', r.table_name) using v_uid::text;
  end loop;
  update auth.users
     set email = v_tombstone,
         encrypted_password = null,
         email_change = '',
         email_change_token_new = '',
         email_change_token_current = '',
         phone = null,
         phone_change = '',
         raw_user_meta_data = '{}'::jsonb,
         raw_app_meta_data = jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'deleted_at', now()),
         banned_until = '9999-12-31 00:00:00+00'::timestamptz,
         updated_at = now()
   where id = v_uid;

  insert into public.account_deletions (user_id, references_cleared) values (v_uid, v_cleared);
  perform set_config('request.jwt.claim.sub', coalesce(v_prev_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);
  return jsonb_build_object('ok', true, 'cleared', v_cleared, 'kept', v_kept);
end;
$$;
revoke all on function public.account_delete_self() from public, anon;
grant execute on function public.account_delete_self() to authenticated;
comment on function public.account_delete_self() is
  'The signed-in member deletes their own account: rows a hard delete would cascade are deleted, references it would clear are cleared (from the catalogue), the Painel de Viagem and publicity screens are deleted, the profile is anonymised, the auth identity tombstoned and banned, every GoTrue row of the account removed. Idempotent. REFUSED (409 confirmed_services) while the member owns a business with a confirmed service still to be performed. Called by the Worker (worker/account/delete.ts) after a fresh session check.';

create or replace function public.worker_manage_user(
  p_user_id uuid,
  p_action text,
  p_reason text default null,
  p_months integer default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_is_admin boolean := public.is_admin();
  v_until timestamptz;
  v_hold jsonb;
begin
  if not (v_is_admin or public.worker_has_permission('users')) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_action not in ('ban', 'activate', 'deactivate', 'delete') then
    raise exception 'Invalid action' using errcode = '22023';
  end if;
  if p_action = 'delete' and not v_is_admin then
    raise exception 'Only an admin can delete a user' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  -- The same rule for the staff: deactivating or deleting a specialist who has confirmed services to perform strands the customers.
  -- Ban and activate stay free (an emergency tool). The message is the console's, in Portuguese.
  if p_action in ('deactivate', 'delete') then
    v_hold := public.account_exit_hold(p_user_id);
    if (v_hold ->> 'count')::integer > 0 then
      perform public.booking_refuse(409, 'confirmed_services',
        'Este especialista tem serviços confirmados por realizar; o último termina em '
        || to_char((v_hold ->> 'until')::timestamptz at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC. '
        || 'Só pode ser desativado ou eliminado depois disso (banir continua possível numa emergência).',
        v_hold::text);
    end if;
  end if;

  if p_action = 'delete' then
    delete from public.profiles where id = p_user_id;
  elsif p_action = 'ban' then
    update public.profiles set status = 'banned', is_banned = true where id = p_user_id;
  elsif p_action = 'activate' then
    update public.profiles set status = 'active', is_banned = false, deactivated_until = null where id = p_user_id;
  elsif p_action = 'deactivate' then
    v_until := now() + make_interval(months => coalesce(p_months, 1));
    update public.profiles
    set status = 'deactivated', deactivated_until = v_until, deactivation_reason = p_reason
    where id = p_user_id;
  end if;

  perform public.worker_log_action('users', p_action, 'profile', p_user_id);
  perform public.fin_audit('worker_user_action', 'profile', p_user_id, jsonb_build_object('action', p_action));

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'action', p_action);
end;
$$;
revoke all on function public.worker_manage_user(uuid, text, text, integer) from public, anon;
grant execute on function public.worker_manage_user(uuid, text, text, integer) to authenticated;
