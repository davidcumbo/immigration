-- What the platform test database lacks for supabase/tests/staff_second_factor.sql, AS PRODUCTION HAS IT (pg_catalog and
-- pg_get_functiondef, 2026-11-07). Loaded by run_staff_second_factor_db_tests.sh inside the suite's transaction, after the
-- member second-factor migration and before the extracts of 20261107193000. Never applied anywhere else.

-- Columns production has and the platform shim does not.
alter table public.user_roles add column if not exists ads_role text, add column if not exists business_role text;
alter table public.profiles add column if not exists deactivation_reason text;

-- auth.sessions and auth.mfa_amr_claims, with the columns the functions under test read (production: aal is the enum
-- auth.aal_level, compared as text).
create table if not exists auth.sessions (
  id uuid primary key,
  user_id uuid not null,
  aal text,
  not_after timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists auth.mfa_amr_claims (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references auth.sessions(id) on delete cascade,
  authentication_method text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, authentication_method)
);

-- auth.identities and auth.mfa_factors.created_at, which request_mfa_reset() of 20261107191000 reads.
alter table auth.mfa_factors add column if not exists created_at timestamptz not null default now();
create table if not exists auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  provider text not null,
  created_at timestamptz not null default now()
);

-- The HIMMIH Business and HIMMIH Ads handoff grants (20261004200000, 20260924120000).
create table if not exists public.platform_sso_grants (
  code_hash text primary key,
  audience text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  challenge text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 minute',
  used_at timestamptz
);
create index if not exists platform_sso_grants_user_idx on public.platform_sso_grants (user_id, audience, created_at desc);
alter table public.platform_sso_grants enable row level security;
revoke all on public.platform_sso_grants from anon, authenticated;
create table if not exists public.ads_sso_grants (
  code_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  challenge text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 minute',
  used_at timestamptz
);
create index if not exists ads_sso_grants_user_idx on public.ads_sso_grants (user_id, created_at desc);
alter table public.ads_sso_grants enable row level security;
revoke all on public.ads_sso_grants from anon, authenticated;

-- The finance audit and the security codes (20260813100000, 20261008110000).
create table if not exists public.financial_audit_logs (
  id bigserial primary key,
  actor_id uuid, actor_role text, action text not null, entity_type text not null, entity_id uuid,
  metadata jsonb not null default '{}'::jsonb, ip_address text, user_agent text, created_at timestamptz not null default now()
);
alter table public.financial_audit_logs enable row level security;
revoke all on public.financial_audit_logs from anon, authenticated;
create table if not exists public.platform_security_codes (key text primary key, code_hash text not null, updated_at timestamptz not null default now());
create table if not exists public.platform_security_attempts (
  id bigserial primary key, key text not null, user_id uuid, succeeded boolean not null, created_at timestamptz not null default now()
);
alter table public.platform_security_codes enable row level security;
alter table public.platform_security_attempts enable row level security;
revoke all on public.platform_security_codes, public.platform_security_attempts from anon, authenticated;

-- journey_ai_instructions and its policies (production drift: no migration defines them).
create table if not exists public.journey_ai_instructions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text, category text, content text, is_active boolean not null default true, metadata jsonb
);
alter table public.journey_ai_instructions enable row level security;
revoke all on public.journey_ai_instructions from anon;
grant select, insert, update, delete on public.journey_ai_instructions to authenticated;
create policy journey_ai_instructions_admin_select on public.journey_ai_instructions for select to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'admin'));
create policy journey_ai_instructions_admin_insert on public.journey_ai_instructions for insert to authenticated
  with check (exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'admin'));
create policy journey_ai_instructions_admin_update on public.journey_ai_instructions for update to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'admin'))
  with check (exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'admin'));
create policy journey_ai_instructions_admin_delete on public.journey_ai_instructions for delete to authenticated
  using (exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'admin'));
create policy journey_ai_instructions_select_active on public.journey_ai_instructions for select to authenticated using (is_active = true);
create policy journey_ai_instructions_select_worker on public.journey_ai_instructions for select to authenticated
  using (public.worker_has_permission('panfiloai'));

-- profiles: row security and the policies production has.
alter table public.profiles enable row level security;
grant select, update on public.profiles to authenticated;
create policy admins_can_manage_all_profiles on public.profiles for all to authenticated
  using ((exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'admin')) or (select auth.uid()) = id)
  with check ((exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role = 'admin')) or (select auth.uid()) = id);
create policy profiles_select_public on public.profiles for select to authenticated using (true);
create policy users_can_manage_own_profile on public.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Production reads business_settings and business_is_staff(); the switch is open for this suite.
create or replace function public.business_is_open() returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$ select true $$;

-- The production definitions the migration composes or replaces, verbatim (pg_get_functiondef, 2026-11-07): the drift
-- check of 20261107194000 compares their md5 with the production one.
CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND ur.role = 'admin'
  );
$function$
;

CREATE OR REPLACE FUNCTION public.fin_can_manage()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select coalesce((select public.fin_role_rank(ur.financial_role) >= 2
                   from public.user_roles ur where ur.user_id = auth.uid()), false);
$function$
;

CREATE OR REPLACE FUNCTION public.fin_is_ceo()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select coalesce((select ur.financial_role = 'ceo'
                   from public.user_roles ur where ur.user_id = auth.uid()), false);
$function$
;

CREATE OR REPLACE FUNCTION public.fin_can_view()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select public.is_admin() or public.fin_my_rank() >= 1;
$function$
;

CREATE OR REPLACE FUNCTION public.fin_can_moderate()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select public.is_admin() or public.fin_my_rank() >= 1 or public.worker_has_permission('approvals');
$function$
;

CREATE OR REPLACE FUNCTION public.worker_is_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select exists (select 1 from public.workers where id = auth.uid() and is_active);
$function$
;

CREATE OR REPLACE FUNCTION public.is_active_worker()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select exists (
    select 1 from public.workers w where w.id = auth.uid() and w.is_active
  );
$function$
;

CREATE OR REPLACE FUNCTION public.ads_is_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.ads_role in ('reviewer', 'admin'));
$function$
;

CREATE OR REPLACE FUNCTION public.ads_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.ads_role = 'admin');
$function$
;

CREATE OR REPLACE FUNCTION public.business_is_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.business_role in ('reviewer', 'admin'));
$function$
;

CREATE OR REPLACE FUNCTION public.business_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.business_role = 'admin');
$function$
;

CREATE OR REPLACE FUNCTION public.ads_sso_issue(p_code_hash text, p_challenge text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  if p_code_hash !~ '^[0-9a-f]{64}$' or p_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'ads: invalid handoff request' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and (coalesce(p.is_banned, false) or p.status in ('deactivated', 'banned'))) then
    raise exception 'ads: this account cannot use HIMMIH Ads' using errcode = '42501';
  end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified')
     and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'ads: complete two-factor verification on HIMMIH first' using errcode = '42501';
  end if;
  -- Backstop to the Worker's rate limit: a handful of handoffs per ten minutes is plenty.
  if (select count(*) from public.ads_sso_grants g
      where g.user_id = v_uid and g.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'ads: too many sign-in attempts, try again shortly' using errcode = '54000';
  end if;

  insert into public.ads_sso_grants (code_hash, user_id, challenge) values (p_code_hash, v_uid, p_challenge);
  return jsonb_build_object('ok', true, 'expires_in', 60);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_sso_issue(p_audience text, p_code_hash text, p_challenge text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if p_audience is distinct from 'business' or p_code_hash !~ '^[0-9a-f]{64}$' or p_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'business: invalid handoff request' using errcode = '22023';
  end if;
  if public.business_account_blocked(v_uid) then
    raise exception 'business: this account cannot use HIMMIH Business' using errcode = '42501';
  end if;
  if not public.business_is_open() then
    raise exception 'business: HIMMIH Business is not open yet' using errcode = '42501';
  end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified')
     and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'business: complete two-factor verification on HIMMIH first' using errcode = '42501';
  end if;
  if (select count(*) from public.platform_sso_grants g
      where g.user_id = v_uid and g.audience = p_audience and g.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'business: too many sign-in attempts, try again shortly' using errcode = '54000';
  end if;

  insert into public.platform_sso_grants (code_hash, audience, user_id, challenge)
  values (p_code_hash, p_audience, v_uid, p_challenge);
  return jsonb_build_object('ok', true, 'expires_in', 60);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fin_audit(p_action text, p_entity_type text, p_entity_id uuid, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  insert into public.financial_audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    coalesce((select ur.financial_role from public.user_roles ur where ur.user_id = auth.uid()),
             case when public.is_admin() then 'admin' else 'user' end),
    p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb)
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_check_security_code(p_key text, p_code text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_failures integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('security_code:' || coalesce(p_key, ''), 0));
  select count(*) into v_failures from public.platform_security_attempts a
   where a.key = p_key and not a.succeeded and a.created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return 'locked';
  end if;
  select c.code_hash into v_hash from public.platform_security_codes c where c.key = p_key;
  if v_hash is null then
    return 'no_code';
  end if;
  if p_code is null or v_hash <> extensions.crypt(p_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded) values (p_key, v_uid, false);
    return 'invalid_code';
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded) values (p_key, v_uid, true);
  return null;
end;
$function$
;

-- Production privileges of the functions above.
revoke all on function public.is_admin(), public.fin_can_manage(), public.fin_is_ceo(), public.fin_can_view(), public.fin_can_moderate(),
  public.worker_is_active(), public.is_active_worker(), public.ads_is_staff(), public.ads_is_admin(), public.business_is_staff(),
  public.business_is_admin(), public.ads_sso_issue(text, text), public.platform_sso_issue(text, text, text) from public, anon;
grant execute on function public.is_admin(), public.fin_can_manage(), public.fin_is_ceo(), public.fin_can_view(), public.fin_can_moderate(),
  public.worker_is_active(), public.is_active_worker(), public.ads_is_staff(), public.ads_is_admin(), public.business_is_staff(),
  public.business_is_admin(), public.ads_sso_issue(text, text), public.platform_sso_issue(text, text, text) to authenticated, service_role;
revoke all on function public.fin_audit(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_audit(text, text, uuid, jsonb) to service_role;
revoke all on function public.platform_check_security_code(text, text) from public, anon, authenticated, service_role;
-- worker_log_action is internal in production (postgres, service_role).
revoke all on function public.worker_log_action(text, text, text, uuid) from public, anon, authenticated;
