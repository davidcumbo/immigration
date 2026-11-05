-- Deleting one's own account (Settings › Account › Delete account; the Privacy page's "Erasure"
-- right; required of the native app by both stores — docs/mobile-app.md).
--
-- WHAT GOES. Everything a hard delete of the account would take with it goes now, read from the
-- catalogue rather than from a list kept by hand, so a table added later is covered without a
-- change here: every row of a table whose foreign key to profiles / auth.users says ON DELETE
-- CASCADE is deleted; every reference that says ON DELETE SET NULL is cleared. What a hard delete
-- would have refused — references with RESTRICT or NO ACTION: the community contributions
-- ledger, help requests, the oldest chat rows — stays, pointing at a profile with nothing of
-- the person left in it (the Privacy page: "except what we must keep by law or for security").
--
-- WHAT ENDS. The sign-in identity: the e-mail is replaced by a tombstone (so it can be used for
-- a new account), the password removed, every provider link (Google, Apple), session, refresh
-- token and MFA factor deleted, and the user banned for good. The auth row itself stays, because
-- profiles → auth.users cascades and the ledgers above forbid deleting the profile.
--
-- Idempotent: a second call for an already deleted account answers at once. Runs as the
-- function's owner (postgres), which may touch the auth schema; callable only by the signed-in
-- member, only for themself. The Worker route (worker/account/delete.ts) confirms the session
-- with Supabase Auth before calling, then removes the member's files from R2.
--
-- REHEARSE before applying: inside BEGIN … ROLLBACK on a throwaway account, then the
-- live-database suites (AGENTS.md).

create table if not exists public.account_deletions (
  user_id uuid primary key,
  requested_at timestamptz not null default now(),
  references_cleared integer not null default 0
);

alter table public.account_deletions enable row level security;
revoke all on table public.account_deletions from public, anon, authenticated;

comment on table public.account_deletions is
  'Accounts their owners deleted (account_delete_self): the id and the moment, nothing else. Makes a second request a no-op.';

create or replace function public.account_delete_self()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cleared integer := 0;
  v_tombstone text;
  r record;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.account_deletions where user_id = v_uid) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  -- (1) What a hard delete would have done, from the catalogue: single-column foreign keys of
  --     public tables to profiles or auth.users. Deletes first, then the references cleared.
  for r in
    select con.conrelid::regclass as tbl, att.attname as col, con.confdeltype as deltype
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
     where con.contype = 'f'
       and array_length(con.conkey, 1) = 1
       and nsp.nspname = 'public'
       and con.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
       and con.conrelid not in ('public.profiles'::regclass, 'public.account_deletions'::regclass)
     order by case con.confdeltype when 'c' then 0 when 'n' then 1 else 2 end, con.conrelid::regclass::text
  loop
    if r.deltype = 'c' then
      execute format('delete from %s where %I = $1', r.tbl, r.col) using v_uid;
      v_cleared := v_cleared + 1;
    elsif r.deltype = 'n' then
      execute format('update %s set %I = null where %I = $1', r.tbl, r.col, r.col) using v_uid;
      v_cleared := v_cleared + 1;
    end if;
    -- 'r' (restrict), 'a' (no action), 'd' (set default): kept, as a hard delete would have refused.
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
         appointed_at = null,
         appointed_by = null,
         status = 'deleted',
         deactivated_until = '9999-12-31 00:00:00+00'::timestamptz,
         deactivation_reason = 'account_deleted'
   where id = v_uid;

  -- (3) The sign-in identity ends. The e-mail is freed, the password gone, every provider link,
  --     session, refresh token and MFA factor removed, and sign-in refused for good.
  v_tombstone := 'deleted-' || replace(v_uid::text, '-', '') || '@deleted.invalid';
  delete from auth.mfa_factors where user_id = v_uid;
  delete from auth.identities where user_id = v_uid;
  delete from auth.refresh_tokens where user_id = v_uid::text;
  delete from auth.sessions where user_id = v_uid;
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
  return jsonb_build_object('ok', true, 'cleared', v_cleared);
end;
$$;

revoke all on function public.account_delete_self() from public, anon;
grant execute on function public.account_delete_self() to authenticated;

comment on function public.account_delete_self() is
  'The signed-in member deletes their own account: rows a hard delete would cascade are deleted, references it would clear are cleared (from the catalogue), the profile is anonymised, the auth identity tombstoned and banned, sessions and provider links removed. Idempotent. Called by the Worker (worker/account/delete.ts) after a fresh session check.';
