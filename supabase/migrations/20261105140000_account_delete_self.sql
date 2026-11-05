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
-- The append-only ledgers and audit trails (financial_*, ad_*, organization_audit_logs, community
-- contributions…) refuse the update that would clear their reference (SQLSTATE 42501), and a row
-- that a kept record still points at (an advertiser's creative, a contribution on an event) refuses
-- the delete (23503); those rows stay too, and the answer counts them as "kept".
-- Two private modules were built without the cascade although every row in them is the member's
-- own — the Painel de Viagem (journey_*: documents, notes, tasks, emergency contacts, expenses…)
-- and the member's publicity screens (name, picture, contact) — so those go too: nothing but the
-- ledgers above is left behind.
--
-- WHAT ENDS. The sign-in identity: the e-mail is replaced by a tombstone (so it can be used for
-- a new account), the password removed, every row GoTrue keeps for the account (provider links
-- such as Google and Apple, sessions, refresh and one-time tokens, MFA factors, passkeys…)
-- deleted — read from the auth schema's own catalogue — and the user banned for good. The auth row
-- itself stays, because profiles → auth.users cascades and the ledgers above forbid deleting the
-- profile.
--
-- THE GUARDS. The function acts for the member but on its own authority: while it runs, the
-- session's claims are set aside (and put back before it returns), so the table guards that
-- refuse a member changing their own e-mail, status or leadership fields
-- (enforce_admin_status_changes, profiles_specialist_identity_required, …) treat it as the trusted
-- server-side path — the path every one of those guards already names. It only ever touches the
-- row of the id it read from the session before setting the claims aside, and takes no argument.
-- A deleted profile is marked 'deactivated' for good (profiles.status accepts only active /
-- deactivated / banned).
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

comment on function public.account_delete_self() is
  'The signed-in member deletes their own account: rows a hard delete would cascade are deleted, references it would clear are cleared (from the catalogue), the Painel de Viagem and publicity screens are deleted, the profile is anonymised, the auth identity tombstoned and banned, every GoTrue row of the account removed. Idempotent. Called by the Worker (worker/account/delete.ts) after a fresh session check.';
