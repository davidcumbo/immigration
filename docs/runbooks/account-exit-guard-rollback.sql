-- Rollback of 20261106090000_account_exit_guard.sql: a specialist with a confirmed service may delete / be deactivated again.
-- The two redefined functions go back to exactly what they were (account_delete_self: 20261105140000; worker_manage_user: 20260813160000),
-- the two new functions are dropped. Nothing else changed in that migration, so nothing else needs undoing. Rehearsed inside BEGIN ... ROLLBACK
-- by supabase/tests/account_exit_guard_live.mjs. Apply it as one statement, then delete the row 20261106090000 from
-- supabase_migrations.schema_migrations in the same transaction.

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
  v_tombstone text;
  r record;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.account_deletions where user_id = v_uid) then
    return jsonb_build_object('ok', true, 'already', true);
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

drop function if exists public.account_exit_hold_self();
drop function if exists public.account_exit_hold(uuid);
