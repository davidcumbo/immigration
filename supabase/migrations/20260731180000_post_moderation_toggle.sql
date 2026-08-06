-- Kill switch for the post approval queue.
--
-- When moderation is OFF, new posts publish straight to the feed. That is a
-- platform-wide relaxation of a safety control, so flipping it is guarded by a
-- security code that only the database can validate:
--
--   * the code is stored as a bcrypt hash — never in the app, never in the repo;
--   * verification happens inside a SECURITY DEFINER function, so the hash is
--     never readable by any client (the table denies SELECT to everyone);
--   * every attempt is logged, and 5 failures in 15 minutes lock the switch for
--     15 minutes, so the code cannot be brute-forced;
--   * the caller must still be an admin — the code is a second factor, not a
--     replacement for authorization.

create table if not exists public.platform_settings (
  key text primary key,
  bool_value boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table public.platform_settings enable row level security;

-- Readable by signed-in users (the composer needs to know whether to promise
-- "pending approval"); writable only through the guarded RPC below.
drop policy if exists platform_settings_select on public.platform_settings;
create policy platform_settings_select
  on public.platform_settings for select
  to anon, authenticated
  using (true);

revoke all on public.platform_settings from anon, authenticated;
grant select on public.platform_settings to anon, authenticated;

insert into public.platform_settings (key, bool_value)
values ('post_moderation_enabled', true)
on conflict (key) do nothing;

-- The security code. No SELECT for anyone: only SECURITY DEFINER functions read it.
create table if not exists public.platform_security_codes (
  key text primary key,
  code_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.platform_security_codes enable row level security;
revoke all on public.platform_security_codes from anon, authenticated;
-- Deliberately no policy: even with RLS on, no client role can read or write it.

create table if not exists public.platform_security_attempts (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  user_id uuid,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);

alter table public.platform_security_attempts enable row level security;
revoke all on public.platform_security_attempts from anon, authenticated;

create index if not exists platform_security_attempts_key_time_idx
  on public.platform_security_attempts (key, created_at desc);

-- IMPORTANT — why failures RETURN instead of RAISE:
-- a RAISE EXCEPTION rolls the whole statement back, and that rollback takes the
-- audit INSERT with it. The first version of these functions raised on a bad
-- code, so the failed attempt was never persisted, the counter stayed at zero and
-- the lockout never engaged (caught by a behavioural test: 5 wrong codes then the
-- correct one still succeeded). Authorization failures still raise — there is
-- nothing to rate-limit about a non-admin, and they must not write audit rows.

-- The hash table denies SELECT to every client role, so the admin UI cannot ask it
-- directly whether a code exists. This returns only that boolean — never the hash.
create or replace function public.admin_has_security_code(p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  return exists (select 1 from public.platform_security_codes where key = p_key);
end;
$$;

revoke all on function public.admin_has_security_code(text) from public, anon;
grant execute on function public.admin_has_security_code(text) to authenticated;

-- Seeds or rotates the code. Admin-only; rotating requires the current code
-- unless none has been set yet (first-time setup).
create or replace function public.admin_set_security_code(
  p_key text,
  p_new_code text,
  p_current_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_existing text;
  v_failures integer;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_new_code is null or char_length(btrim(p_new_code)) < 8 then
    return jsonb_build_object('ok', false, 'reason', 'too_short');
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = p_key and not succeeded and created_at > now() - interval '15 minutes';

  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_existing from public.platform_security_codes where key = p_key;

  if v_existing is not null then
    if p_current_code is null or v_existing <> extensions.crypt(p_current_code, v_existing) then
      insert into public.platform_security_attempts (key, user_id, succeeded)
      values (p_key, (select auth.uid()), false);
      return jsonb_build_object('ok', false, 'reason', 'invalid_current_code', 'failures', v_failures + 1);
    end if;
  end if;

  insert into public.platform_security_codes (key, code_hash, updated_at)
  values (p_key, extensions.crypt(btrim(p_new_code), extensions.gen_salt('bf', 10)), now())
  on conflict (key) do update
    set code_hash = excluded.code_hash, updated_at = now();

  insert into public.platform_security_attempts (key, user_id, succeeded)
  values (p_key, (select auth.uid()), true);

  return jsonb_build_object('ok', true, 'rotated', v_existing is not null);
end;
$$;

revoke all on function public.admin_set_security_code(text, text, text) from public, anon;
grant execute on function public.admin_set_security_code(text, text, text) to authenticated;

-- Flips the approval queue on or off. Requires admin + the security code.
create or replace function public.admin_set_post_moderation(
  p_enabled boolean,
  p_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_hash text;
  v_failures integer;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  -- Brute-force brake: recent failures lock the switch regardless of who is asking.
  select count(*) into v_failures
  from public.platform_security_attempts
  where key = 'post_moderation_enabled'
    and not succeeded
    and created_at > now() - interval '15 minutes';

  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash
  from public.platform_security_codes
  where key = 'post_moderation_enabled';

  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;

  if p_code is null or v_hash <> extensions.crypt(p_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded)
    values ('post_moderation_enabled', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;

  insert into public.platform_security_attempts (key, user_id, succeeded)
  values ('post_moderation_enabled', v_uid, true);

  insert into public.platform_settings (key, bool_value, updated_at, updated_by)
  values ('post_moderation_enabled', p_enabled, now(), v_uid)
  on conflict (key) do update
    set bool_value = excluded.bool_value, updated_at = now(), updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'post_moderation_enabled', p_enabled);
end;
$$;

revoke all on function public.admin_set_post_moderation(boolean, text) from public, anon;
grant execute on function public.admin_set_post_moderation(boolean, text) to authenticated;

-- With moderation off, a new post is born approved. The decision is made here, in
-- the database, so a tampered client cannot opt itself in or out either way.
create or replace function public.enforce_post_moderation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_moderation_on boolean;
begin
  if (select public.is_admin()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    select coalesce(bool_value, true) into v_moderation_on
    from public.platform_settings where key = 'post_moderation_enabled';

    new.status := case when coalesce(v_moderation_on, true) then 'pending' else 'approved' end;
    new.moderated_at := null;
    new.moderated_by := null;
    new.moderation_note := null;
    return new;
  end if;

  new.status := old.status;
  new.moderated_at := old.moderated_at;
  new.moderated_by := old.moderated_by;
  new.moderation_note := old.moderation_note;
  return new;
end;
$$;

revoke all on function public.enforce_post_moderation() from public, anon, authenticated;
