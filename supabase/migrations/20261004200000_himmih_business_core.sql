-- HIMMIH Business — core: organizations, members, invitations, tax IDs, verification, audit,
-- rollout flags and the immitrip.com -> business.immitrip.com sign-in handoff.
--
-- HIMMIH Business (business.immitrip.com) is a separate PRODUCT SURFACE on the SAME platform:
-- same Supabase project, same auth.users identity, same Worker, same Pages project. Nothing here
-- creates a second user or password store. A person is always the canonical auth.users row; an
-- organization is something existing users become MEMBERS of.
--
--   auth.users ──< organization_members >── organizations ──< organization_* ...
--
-- Organizations are NOT business_profiles. A business_profiles row is a public HIMMIH page with
-- one owner; an organization is the legal entity behind a team (tax ID, verification, members,
-- roles). An organization may link one of its owner's pages (business_page_id), never required.
--
-- Organizations are also NOT Ads accounts. Business membership grants nothing in HIMMIH Ads;
-- the staged link between the two products is a later migration and needs owners on both sides.
--
-- Security model (the same one the Ads migrations use, stated once):
--   * No client role holds INSERT/UPDATE/DELETE on any business table. Every write is a
--     SECURITY DEFINER RPC that derives the actor from auth.uid() and re-checks membership and
--     role in its own body; the organization id a client sends is only ever a lookup key.
--   * SELECT is granted only where a membership-scoped RLS policy exists. Non-members get zero
--     rows or "not found", never a different error for "exists but not yours".
--   * Tax IDs live in their own table with NO client access at all. RPCs return them masked;
--     revealing the full value is an owner/admin action and is written to the audit log.
--   * Staff power is a separate column (user_roles.business_role), like ads_role.
--   * Everything is behind rollout flags that start OFF. Staff can test while the public sees
--     a "not open yet" page.
--
-- Errors meant for the user are prefixed "business: ". The Worker forwards only those and
-- replaces anything else with a generic message.

-- ---------------------------------------------------------------------------
-- 1. Staff roles
-- ---------------------------------------------------------------------------

alter table public.user_roles
  add column if not exists business_role text;

alter table public.user_roles
  drop constraint if exists user_roles_business_role_check;
alter table public.user_roles
  add constraint user_roles_business_role_check
    check (business_role is null or business_role in ('reviewer', 'admin'));

create or replace function public.business_is_staff()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.business_role in ('reviewer', 'admin'));
$$;

create or replace function public.business_is_admin()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.business_role = 'admin');
$$;

revoke all on function public.business_is_staff() from public, anon;
revoke all on function public.business_is_admin() from public, anon;
grant execute on function public.business_is_staff() to authenticated, service_role;
grant execute on function public.business_is_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Rollout flags (all OFF)
-- ---------------------------------------------------------------------------

create table if not exists public.business_settings (
  key text primary key check (key ~ '^[A-Za-z0-9_.]{1,64}$'),
  value jsonb not null,
  is_public boolean not null default false,
  description text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.business_settings enable row level security;
revoke all on public.business_settings from anon, authenticated;
grant select, insert, update, delete on public.business_settings to service_role;

insert into public.business_settings (key, value, is_public, description) values
  ('business.enabled',                'false', true, 'HIMMIH Business open to every signed-in user (staff always have access).'),
  ('business.talent.enabled',         'false', true, 'HIMMIH Talent: jobs, applications and hiring pipeline.'),
  ('business.partners.enabled',       'false', true, 'HIMMIH Partners V1.'),
  ('business.adsIntegration.enabled', 'false', true, 'Link organizations to HIMMIH Ads accounts and promote from Business.')
on conflict (key) do nothing;

create or replace function public.business_flag(p_key text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select s.value = 'true'::jsonb from public.business_settings s where s.key = p_key), false);
$$;

revoke all on function public.business_flag(text) from public, anon, authenticated;
grant execute on function public.business_flag(text) to service_role;

/** Business is usable by this caller: the product is open, or the caller is staff. */
create or replace function public.business_is_open()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select public.business_flag('business.enabled') or public.business_is_staff();
$$;

revoke all on function public.business_is_open() from public, anon, authenticated;
grant execute on function public.business_is_open() to service_role;

create or replace function public.business_account_blocked(p_user_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.profiles p
                 where p.id = p_user_id
                   and (coalesce(p.is_banned, false) or p.status in ('deactivated', 'banned')));
$$;

revoke all on function public.business_account_blocked(uuid) from public, anon, authenticated;
grant execute on function public.business_account_blocked(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Product sign-in grants (immitrip.com -> business.immitrip.com)
-- ---------------------------------------------------------------------------
-- The same one-time, 60-second, PKCE-bound grant as ads_sso_grants, with an AUDIENCE: a code
-- issued for one product can never be redeemed by another (the redeem function requires the
-- audience it is called for). ads_sso_grants is left exactly as it is.

create table if not exists public.platform_sso_grants (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  audience text not null check (audience in ('business')),
  user_id uuid not null references auth.users(id) on delete cascade,
  challenge text not null check (challenge ~ '^[A-Za-z0-9_-]{43}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 seconds',
  used_at timestamptz
);

create index if not exists platform_sso_grants_user_idx on public.platform_sso_grants (user_id, audience, created_at desc);
create index if not exists platform_sso_grants_expires_idx on public.platform_sso_grants (expires_at);

alter table public.platform_sso_grants enable row level security;
revoke all on public.platform_sso_grants from anon, authenticated;
grant select, insert, update, delete on public.platform_sso_grants to service_role;

/**
 * Issues a handoff grant for the CALLER (auth.uid(), never an argument), called by the Worker
 * with the user's own immitrip.com token. Same assurance rule as Ads: an account with verified
 * MFA factors must hand off from an aal2 session.
 */
create or replace function public.platform_sso_issue(p_audience text, p_code_hash text, p_challenge text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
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
$$;

revoke all on function public.platform_sso_issue(text, text, text) from public, anon;
grant execute on function public.platform_sso_issue(text, text, text) to authenticated;

/**
 * Redeems a grant for ONE audience. SERVICE ROLE ONLY. Burns the code first, so a wrong
 * verifier or the wrong audience still consumes it. Returns user id + confirmed email, or null.
 */
create or replace function public.platform_sso_redeem(p_audience text, p_code_hash text, p_verifier_challenge text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_grant public.platform_sso_grants%rowtype;
  v_email text;
begin
  if p_code_hash !~ '^[0-9a-f]{64}$' or p_verifier_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;

  update public.platform_sso_grants g
     set used_at = now()
   where g.code_hash = p_code_hash and g.used_at is null
  returning * into v_grant;

  if v_grant.code_hash is null
     or v_grant.audience is distinct from p_audience
     or v_grant.expires_at <= now()
     or v_grant.challenge <> p_verifier_challenge then
    return null;
  end if;
  if public.business_account_blocked(v_grant.user_id) then
    return null;
  end if;

  select u.email into v_email from auth.users u
  where u.id = v_grant.user_id and u.email_confirmed_at is not null;
  if v_email is null then
    return null;
  end if;
  return jsonb_build_object('user_id', v_grant.user_id, 'email', v_email);
end;
$$;

revoke all on function public.platform_sso_redeem(text, text, text) from public, anon, authenticated;
grant execute on function public.platform_sso_redeem(text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Organizations, members, invitations, tax IDs, verification, audit
-- ---------------------------------------------------------------------------

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 200),
  org_type text not null check (org_type in (
    'COMPANY', 'STARTUP', 'RECRUITMENT_AGENCY', 'IMMIGRATION_AGENCY', 'TRAVEL_AGENCY', 'UNIVERSITY',
    'SCHOOL', 'TRAINING_CENTER', 'NGO', 'PUBLIC_INSTITUTION', 'OTHER'
  )),
  industry text check (industry is null or char_length(industry) <= 80),
  size_band text check (size_band is null or size_band in ('1-10', '11-50', '51-200', '201-1000', '1001+')),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  city text check (city is null or char_length(city) <= 120),
  website_url text check (website_url is null or website_url ~ '^https://[^/?#@\s]+'),
  description text check (description is null or char_length(description) <= 2000),
  status text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  verification_status text not null default 'UNVERIFIED'
    check (verification_status in ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED')),
  -- Optional link to one of the owner's public HIMMIH pages. Never required.
  business_page_id uuid references public.business_profiles(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists organizations_created_by_idx on public.organizations (created_by);
create index if not exists organizations_verification_idx on public.organizations (verification_status, created_at desc);
create index if not exists organizations_page_idx on public.organizations (business_page_id) where business_page_id is not null;

create table if not exists public.organization_tax_ids (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  -- Normalized: upper-case letters and digits only (business_normalize_tax_id).
  tax_id text not null check (tax_id ~ '^[A-Z0-9]{4,30}$'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- One organization per tax ID per country. The message a duplicate gets names no organization.
create unique index if not exists organization_tax_ids_unique on public.organization_tax_ids (country_code, tax_id);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in (
    'OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'
  )),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index if not exists organization_members_user_idx on public.organization_members (user_id);
create index if not exists organization_members_role_idx on public.organization_members (organization_id, role);

create table if not exists public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invitee_user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in (
    'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'
  )),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  invited_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  responded_at timestamptz
);

create unique index if not exists organization_invitations_one_pending
  on public.organization_invitations (organization_id, invitee_user_id) where status = 'pending';
create index if not exists organization_invitations_invitee_idx
  on public.organization_invitations (invitee_user_id, status);
create index if not exists organization_invitations_org_idx
  on public.organization_invitations (organization_id, status, created_at desc);

create table if not exists public.organization_verifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 200),
  registration_number text check (registration_number is null or char_length(registration_number) <= 80),
  website_url text check (website_url is null or website_url ~ '^https://[^/?#@\s]+'),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text check (review_note is null or char_length(review_note) <= 2000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create unique index if not exists organization_verifications_one_pending
  on public.organization_verifications (organization_id) where status = 'PENDING';
create index if not exists organization_verifications_queue_idx
  on public.organization_verifications (status, created_at);
create index if not exists organization_verifications_org_idx
  on public.organization_verifications (organization_id, created_at desc);

create table if not exists public.organization_audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('member', 'staff', 'system')),
  action text not null check (action ~ '^[a-z_.]{3,64}$'),
  target_type text not null check (target_type ~ '^[a-z_]{2,40}$'),
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb check (octet_length(metadata::text) <= 8192),
  created_at timestamptz not null default now()
);

create index if not exists organization_audit_logs_org_idx on public.organization_audit_logs (organization_id, id desc);
create index if not exists organization_audit_logs_actor_idx on public.organization_audit_logs (actor_id, created_at desc);

/**
 * Append-only, like fin_block_mutation — with the one exception account erasure needs. A direct
 * UPDATE or DELETE always fails. Inside a referential action (pg_trigger_depth() > 1: the row's
 * user or parent was deleted), a DELETE cascades and an UPDATE may only null the listed
 * foreign-key columns (ON DELETE SET NULL); any other change is still refused. Without this,
 * deleting the account of anyone who ever appears in the log would be impossible.
 */
create or replace function public.business_guard_append_only()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_nullable text[] := coalesce(tg_argv::text[], '{}');
begin
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      return old;
    end if;
    if (to_jsonb(new) - v_nullable) = (to_jsonb(old) - v_nullable)
       and not exists (select 1 from unnest(v_nullable) c where to_jsonb(new) ->> c is not null and to_jsonb(new) -> c is distinct from to_jsonb(old) -> c) then
      return new;
    end if;
  end if;
  raise exception '% is append-only; % is not permitted', tg_table_name, tg_op using errcode = '42501';
end;
$$;

revoke all on function public.business_guard_append_only() from public, anon, authenticated;

drop trigger if exists organization_audit_logs_immutable on public.organization_audit_logs;
create trigger organization_audit_logs_immutable
  before update or delete on public.organization_audit_logs
  for each row execute function public.business_guard_append_only('actor_id', 'organization_id');

-- ---------------------------------------------------------------------------
-- 5. Roles, permissions and guards
-- ---------------------------------------------------------------------------

create or replace function public.business_role_allows(p_role text, p_perm text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select case p_perm
    when 'org.read'            then p_role is not null
    when 'members.read'        then p_role is not null
    when 'org.manage'          then p_role in ('OWNER', 'ADMIN')
    when 'org.close'           then p_role = 'OWNER'
    when 'members.manage'      then p_role in ('OWNER', 'ADMIN')
    when 'taxid.reveal'        then p_role in ('OWNER', 'ADMIN')
    when 'taxid.manage'        then p_role = 'OWNER'
    when 'verification.manage' then p_role in ('OWNER', 'ADMIN')
    when 'audit.read'          then p_role in ('OWNER', 'ADMIN')
    when 'talent.read'         then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'talent.manage'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER')
    when 'talent.review'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'partners.read'       then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER', 'ANALYST')
    when 'partners.manage'     then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER')
    when 'billing.read'        then p_role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
    when 'analytics.read'      then p_role in ('OWNER', 'ADMIN', 'ANALYST')
    when 'ads.link'            then p_role in ('OWNER', 'ADMIN')
    else false
  end;
$$;

create or replace function public.business_member_role(p_org_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, public
as $$
  select m.role from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = auth.uid();
$$;

/** Read checks for RLS policies. Staff may read (for review), never write through this. */
create or replace function public.business_can(p_org_id uuid, p_perm text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select public.business_role_allows(public.business_member_role(p_org_id), p_perm)
      or public.business_is_staff();
$$;

/**
 * Write-path guard. Raises instead of returning false, so an RPC cannot forget to check the
 * result. A non-member gets "not found" so organization ids cannot be probed. Staff are not
 * admitted here: staff act only through the audited business_admin_* functions.
 */
create or replace function public.business_require(p_org_id uuid, p_perm text)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if not public.business_is_open() then
    raise exception 'business: HIMMIH Business is not open yet' using errcode = '42501';
  end if;
  v_role := public.business_member_role(p_org_id);
  if v_role is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if not public.business_role_allows(v_role, p_perm) then
    raise exception 'business: your role in this organization does not allow this action' using errcode = '42501';
  end if;
  select o.status into v_status from public.organizations o where o.id = p_org_id;
  if v_status = 'closed' then
    raise exception 'business: this organization is closed' using errcode = '42501';
  end if;
  if v_status = 'suspended' and p_perm not in ('org.read', 'members.read', 'audit.read', 'talent.read', 'partners.read', 'billing.read', 'analytics.read') then
    raise exception 'business: this organization is suspended' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.business_role_allows(text, text) from public, anon;
revoke all on function public.business_member_role(uuid) from public, anon;
revoke all on function public.business_can(uuid, text) from public, anon;
revoke all on function public.business_require(uuid, text) from public, anon, authenticated;
grant execute on function public.business_role_allows(text, text) to authenticated, service_role;
grant execute on function public.business_member_role(uuid) to authenticated, service_role;
grant execute on function public.business_can(uuid, text) to authenticated, service_role;

create or replace function public.business_audit(
  p_action text,
  p_org_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_metadata jsonb default '{}'::jsonb,
  p_actor_kind text default null
)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.organization_audit_logs (organization_id, actor_id, actor_kind, action, target_type, target_id, metadata)
  values (
    p_org_id,
    auth.uid(),
    coalesce(p_actor_kind, case when auth.uid() is null then 'system' else 'member' end),
    p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.business_audit(text, uuid, text, uuid, jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Tax ID helpers
-- ---------------------------------------------------------------------------

/**
 * Upper-case letters and digits only. A leading copy of the country code is dropped when what
 * follows starts with a digit ("PT 123 456 789" and "123456789" are the same Portuguese NIF).
 */
create or replace function public.business_normalize_tax_id(p_country text, p_value text)
returns text language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text := upper(regexp_replace(coalesce(p_value, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if p_country is not null and left(v, 2) = p_country and substring(v from 3 for 1) ~ '[0-9]' and char_length(v) >= 6 then
    v := substring(v from 3);
  end if;
  return v;
end;
$$;

/** Format checks. Portugal (HIMMIH's home market) is verified with the NIF check digit. */
create or replace function public.business_tax_id_valid(p_country text, p_tax_id text)
returns boolean language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v_sum integer := 0;
  v_check integer;
  i integer;
begin
  if p_tax_id is null or p_tax_id !~ '^[A-Z0-9]{4,30}$' then
    return false;
  end if;
  if p_country = 'PT' then
    if p_tax_id !~ '^[0-9]{9}$' then
      return false;
    end if;
    for i in 1..8 loop
      v_sum := v_sum + substring(p_tax_id from i for 1)::integer * (10 - i);
    end loop;
    v_check := 11 - (v_sum % 11);
    if v_check >= 10 then
      v_check := 0;
    end if;
    return v_check = substring(p_tax_id from 9 for 1)::integer;
  end if;
  return true;
end;
$$;

/** "•••• 6789": enough to recognize, never enough to reuse. */
create or replace function public.business_mask_tax_id(p_tax_id text)
returns text language sql immutable
set search_path = pg_catalog
as $$
  select case when p_tax_id is null then null else '•••• ' || right(p_tax_id, 4) end;
$$;

revoke all on function public.business_normalize_tax_id(text, text) from public, anon;
revoke all on function public.business_tax_id_valid(text, text) from public, anon;
revoke all on function public.business_mask_tax_id(text) from public, anon;
grant execute on function public.business_normalize_tax_id(text, text) to authenticated, service_role;
grant execute on function public.business_tax_id_valid(text, text) to authenticated, service_role;
grant execute on function public.business_mask_tax_id(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Row-level security
-- ---------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.organization_tax_ids enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.organization_verifications enable row level security;
alter table public.organization_audit_logs enable row level security;

revoke all on public.organizations, public.organization_tax_ids, public.organization_members,
              public.organization_invitations, public.organization_verifications,
              public.organization_audit_logs from anon, authenticated;
-- organization_tax_ids: no client grant at all, on purpose.
grant select on public.organizations, public.organization_members, public.organization_invitations,
               public.organization_verifications, public.organization_audit_logs to authenticated;
grant select, insert, update, delete on public.organizations, public.organization_tax_ids,
               public.organization_members, public.organization_invitations,
               public.organization_verifications to service_role;
grant select, insert on public.organization_audit_logs to service_role;

drop policy if exists organizations_member_read on public.organizations;
create policy organizations_member_read on public.organizations
  for select to authenticated using ((select public.business_can(id, 'org.read')));

drop policy if exists organization_members_member_read on public.organization_members;
create policy organization_members_member_read on public.organization_members
  for select to authenticated using ((select public.business_can(organization_id, 'members.read')));

drop policy if exists organization_invitations_read on public.organization_invitations;
create policy organization_invitations_read on public.organization_invitations
  for select to authenticated using (
    invitee_user_id = (select auth.uid())
    or (select public.business_can(organization_id, 'members.manage'))
  );

drop policy if exists organization_verifications_read on public.organization_verifications;
create policy organization_verifications_read on public.organization_verifications
  for select to authenticated using ((select public.business_can(organization_id, 'verification.manage')));

drop policy if exists organization_audit_logs_read on public.organization_audit_logs;
create policy organization_audit_logs_read on public.organization_audit_logs
  for select to authenticated using (
    (select public.business_is_staff())
    or (organization_id is not null and (select public.business_can(organization_id, 'audit.read')))
  );

-- ---------------------------------------------------------------------------
-- 8. API: bootstrap and organizations
-- ---------------------------------------------------------------------------

/**
 * Everything the Business app needs to render its first screen, for the CALLER only.
 * Never returns non-public settings or another user's data.
 */
create or replace function public.business_bootstrap()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_staff boolean;
  v_open boolean;
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  v_staff := public.business_is_staff();
  v_open := public.business_flag('business.enabled') or v_staff;

  return jsonb_build_object(
    'access', jsonb_build_object(
      'user_id', v_uid,
      'display_name', (select p.full_name from public.profiles p where p.id = v_uid),
      'avatar_url', (select p.avatar_url from public.profiles p where p.id = v_uid),
      'is_staff', v_staff,
      'is_business_admin', public.business_is_admin(),
      'business_enabled', public.business_flag('business.enabled'),
      'is_open', v_open,
      'blocked', public.business_account_blocked(v_uid),
      'can_create_organization', v_open and not public.business_account_blocked(v_uid)
    ),
    'flags', coalesce((select jsonb_object_agg(s.key, s.value) from public.business_settings s where s.is_public), '{}'::jsonb),
    'organizations', case when v_open then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', o.name, 'org_type', o.org_type, 'country_code', o.country_code,
        'status', o.status, 'verification_status', o.verification_status, 'role', m.role
      ) order by o.name)
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id
      where m.user_id = v_uid and o.status <> 'closed'
    ), '[]'::jsonb) else '[]'::jsonb end,
    'invitations', case when v_open then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'organization_name', o.name, 'role', i.role, 'expires_at', i.expires_at,
        'invited_by', (select p.full_name from public.profiles p where p.id = i.invited_by)
      ) order by i.created_at desc)
      from public.organization_invitations i
      join public.organizations o on o.id = i.organization_id
      where i.invitee_user_id = v_uid and i.status = 'pending' and i.expires_at > now() and o.status = 'active'
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

revoke all on function public.business_bootstrap() from public, anon;
grant execute on function public.business_bootstrap() to authenticated;

create or replace function public.business_validate_profile(
  p_name text, p_org_type text, p_industry text, p_size_band text, p_city text, p_website_url text, p_description text
)
returns void language plpgsql immutable
set search_path = pg_catalog
as $$
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'business: the organization name must be 2 to 120 characters' using errcode = '22023';
  end if;
  if p_org_type is null or p_org_type not in (
    'COMPANY', 'STARTUP', 'RECRUITMENT_AGENCY', 'IMMIGRATION_AGENCY', 'TRAVEL_AGENCY', 'UNIVERSITY',
    'SCHOOL', 'TRAINING_CENTER', 'NGO', 'PUBLIC_INSTITUTION', 'OTHER') then
    raise exception 'business: choose an organization type' using errcode = '22023';
  end if;
  if p_industry is not null and char_length(p_industry) > 80 then
    raise exception 'business: the industry must be 80 characters or fewer' using errcode = '22023';
  end if;
  if p_size_band is not null and p_size_band not in ('1-10', '11-50', '51-200', '201-1000', '1001+') then
    raise exception 'business: choose a company size' using errcode = '22023';
  end if;
  if p_city is not null and char_length(p_city) > 120 then
    raise exception 'business: the city must be 120 characters or fewer' using errcode = '22023';
  end if;
  if p_website_url is not null and btrim(p_website_url) <> ''
     and (p_website_url !~ '^https://[^/?#@\s]+' or char_length(p_website_url) > 300) then
    raise exception 'business: the website must be an https:// address' using errcode = '22023';
  end if;
  if p_description is not null and char_length(p_description) > 2000 then
    raise exception 'business: the description must be 2000 characters or fewer' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.business_validate_profile(text, text, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.business_create_organization(
  p_name text,
  p_legal_name text,
  p_org_type text,
  p_country_code text,
  p_tax_id text,
  p_industry text default null,
  p_size_band text default null,
  p_city text default null,
  p_website_url text default null,
  p_description text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_tax text;
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if not public.business_is_open() then
    raise exception 'business: HIMMIH Business is not open yet' using errcode = '42501';
  end if;
  if public.business_account_blocked(v_uid) then
    raise exception 'business: this account cannot use HIMMIH Business' using errcode = '42501';
  end if;
  perform public.business_validate_profile(p_name, p_org_type, p_industry, p_size_band, p_city, p_website_url, p_description);
  if char_length(btrim(coalesce(p_legal_name, ''))) not between 2 and 200 then
    raise exception 'business: the legal name must be 2 to 200 characters' using errcode = '22023';
  end if;
  if p_country_code is null or p_country_code !~ '^[A-Z]{2}$' then
    raise exception 'business: choose a country' using errcode = '22023';
  end if;
  v_tax := public.business_normalize_tax_id(p_country_code, p_tax_id);
  if not public.business_tax_id_valid(p_country_code, v_tax) then
    raise exception 'business: enter a valid tax ID for the selected country' using errcode = '22023';
  end if;
  if (select count(*) from public.organizations o where o.created_by = v_uid and o.status <> 'closed') >= 5 then
    raise exception 'business: you have reached the limit of organizations' using errcode = '54000';
  end if;
  if exists (select 1 from public.organization_tax_ids t where t.country_code = p_country_code and t.tax_id = v_tax) then
    raise exception 'business: an organization with this tax ID is already on HIMMIH Business; ask its administrators to invite you' using errcode = '23505';
  end if;

  insert into public.organizations (name, legal_name, org_type, industry, size_band, country_code, city, website_url, description, created_by)
  values (btrim(p_name), btrim(p_legal_name), p_org_type, nullif(btrim(coalesce(p_industry, '')), ''), p_size_band,
          p_country_code, nullif(btrim(coalesce(p_city, '')), ''), nullif(btrim(coalesce(p_website_url, '')), ''),
          nullif(btrim(coalesce(p_description, '')), ''), v_uid)
  returning id into v_id;

  insert into public.organization_tax_ids (organization_id, country_code, tax_id, updated_by)
  values (v_id, p_country_code, v_tax, v_uid);

  insert into public.organization_members (organization_id, user_id, role, added_by)
  values (v_id, v_uid, 'OWNER', v_uid);

  -- The audit entry never carries the tax ID itself.
  perform public.business_audit('organization.created', v_id, 'organization', v_id,
    jsonb_build_object('org_type', p_org_type, 'country_code', p_country_code));
  return jsonb_build_object('id', v_id);
exception
  when unique_violation then
    raise exception 'business: an organization with this tax ID is already on HIMMIH Business; ask its administrators to invite you' using errcode = '23505';
end;
$$;

revoke all on function public.business_create_organization(text, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.business_create_organization(text, text, text, text, text, text, text, text, text, text) to authenticated;

create or replace function public.business_get_organization(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, 'org.read');
  v_org public.organizations%rowtype;
  v_tax public.organization_tax_ids%rowtype;
begin
  select * into v_org from public.organizations o where o.id = p_org_id;
  select * into v_tax from public.organization_tax_ids t where t.organization_id = p_org_id;
  return jsonb_build_object(
    'id', v_org.id, 'name', v_org.name, 'legal_name', v_org.legal_name, 'org_type', v_org.org_type,
    'industry', v_org.industry, 'size_band', v_org.size_band, 'country_code', v_org.country_code,
    'city', v_org.city, 'website_url', v_org.website_url, 'description', v_org.description,
    'status', v_org.status, 'verification_status', v_org.verification_status,
    'created_at', v_org.created_at, 'role', v_role,
    'tax_id', jsonb_build_object('country_code', v_tax.country_code, 'masked', public.business_mask_tax_id(v_tax.tax_id)),
    'member_count', (select count(*) from public.organization_members m where m.organization_id = p_org_id),
    'page', (select jsonb_build_object('id', b.id, 'name', coalesce(b.business_name, b.name))
             from public.business_profiles b where b.id = v_org.business_page_id),
    'latest_verification', (
      select jsonb_build_object('id', v.id, 'status', v.status, 'created_at', v.created_at,
                                'reviewed_at', v.reviewed_at, 'review_note', v.review_note)
      from public.organization_verifications v
      where v.organization_id = p_org_id and public.business_role_allows(v_role, 'verification.manage')
      order by v.created_at desc limit 1
    )
  );
end;
$$;

revoke all on function public.business_get_organization(uuid) from public, anon;
grant execute on function public.business_get_organization(uuid) to authenticated;

/**
 * Profile edits. Legal name and country are part of what verification checked: once an
 * organization is VERIFIED (or under review) they can no longer change here.
 */
create or replace function public.business_update_organization(
  p_org_id uuid,
  p_name text,
  p_legal_name text,
  p_org_type text,
  p_industry text default null,
  p_size_band text default null,
  p_city text default null,
  p_website_url text default null,
  p_description text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_org public.organizations%rowtype;
begin
  perform public.business_require(p_org_id, 'org.manage');
  perform public.business_validate_profile(p_name, p_org_type, p_industry, p_size_band, p_city, p_website_url, p_description);
  if char_length(btrim(coalesce(p_legal_name, ''))) not between 2 and 200 then
    raise exception 'business: the legal name must be 2 to 200 characters' using errcode = '22023';
  end if;
  select * into v_org from public.organizations o where o.id = p_org_id for update;
  if v_org.verification_status in ('VERIFIED', 'PENDING') and btrim(p_legal_name) is distinct from v_org.legal_name then
    raise exception 'business: the legal name of a verified organization can only be changed by HIMMIH support' using errcode = '42501';
  end if;

  update public.organizations
     set name = btrim(p_name), legal_name = btrim(p_legal_name), org_type = p_org_type,
         industry = nullif(btrim(coalesce(p_industry, '')), ''), size_band = p_size_band,
         city = nullif(btrim(coalesce(p_city, '')), ''), website_url = nullif(btrim(coalesce(p_website_url, '')), ''),
         description = nullif(btrim(coalesce(p_description, '')), ''), updated_at = now()
   where id = p_org_id;
  perform public.business_audit('organization.updated', p_org_id, 'organization', p_org_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_update_organization(uuid, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.business_update_organization(uuid, text, text, text, text, text, text, text, text) to authenticated;

/** The full tax ID, for an owner or administrator who needs it. Every reveal is audited. */
create or replace function public.business_reveal_tax_id(p_org_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_tax public.organization_tax_ids%rowtype;
begin
  perform public.business_require(p_org_id, 'taxid.reveal');
  select * into v_tax from public.organization_tax_ids t where t.organization_id = p_org_id;
  perform public.business_audit('tax_id.revealed', p_org_id, 'organization', p_org_id, '{}'::jsonb);
  return jsonb_build_object('country_code', v_tax.country_code, 'tax_id', v_tax.tax_id);
end;
$$;

revoke all on function public.business_reveal_tax_id(uuid) from public, anon;
grant execute on function public.business_reveal_tax_id(uuid) to authenticated;

/** Owner-only. A new tax ID invalidates the verification that checked the old one. */
create or replace function public.business_update_tax_id(p_org_id uuid, p_country_code text, p_tax_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_tax text;
begin
  perform public.business_require(p_org_id, 'taxid.manage');
  if p_country_code is null or p_country_code !~ '^[A-Z]{2}$' then
    raise exception 'business: choose a country' using errcode = '22023';
  end if;
  v_tax := public.business_normalize_tax_id(p_country_code, p_tax_id);
  if not public.business_tax_id_valid(p_country_code, v_tax) then
    raise exception 'business: enter a valid tax ID for the selected country' using errcode = '22023';
  end if;
  perform 1 from public.organizations o where o.id = p_org_id for update;
  if exists (select 1 from public.organization_tax_ids t
             where t.organization_id = p_org_id and t.country_code = p_country_code and t.tax_id = v_tax) then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;
  if exists (select 1 from public.organization_tax_ids t
             where t.country_code = p_country_code and t.tax_id = v_tax and t.organization_id <> p_org_id) then
    raise exception 'business: an organization with this tax ID is already on HIMMIH Business; ask its administrators to invite you' using errcode = '23505';
  end if;

  update public.organization_tax_ids
     set country_code = p_country_code, tax_id = v_tax, updated_by = auth.uid(), updated_at = now()
   where organization_id = p_org_id;
  update public.organization_verifications set status = 'WITHDRAWN', reviewed_at = now()
   where organization_id = p_org_id and status = 'PENDING';
  update public.organizations
     set country_code = p_country_code, verification_status = 'UNVERIFIED', updated_at = now()
   where id = p_org_id;
  perform public.business_audit('tax_id.changed', p_org_id, 'organization', p_org_id,
    jsonb_build_object('country_code', p_country_code));
  return jsonb_build_object('ok', true, 'changed', true);
exception
  when unique_violation then
    raise exception 'business: an organization with this tax ID is already on HIMMIH Business; ask its administrators to invite you' using errcode = '23505';
end;
$$;

revoke all on function public.business_update_tax_id(uuid, text, text) from public, anon;
grant execute on function public.business_update_tax_id(uuid, text, text) to authenticated;

/** Links one of the CALLER's own active HIMMIH pages (or unlinks with null). */
create or replace function public.business_link_page(p_org_id uuid, p_page_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'org.manage');
  if p_page_id is not null and not exists (
    select 1 from public.business_profiles b where b.id = p_page_id and b.owner_id = auth.uid() and b.status = 'active'
  ) then
    raise exception 'business: choose one of your own active HIMMIH pages' using errcode = '42501';
  end if;
  update public.organizations set business_page_id = p_page_id, updated_at = now() where id = p_org_id;
  perform public.business_audit(case when p_page_id is null then 'page.unlinked' else 'page.linked' end,
    p_org_id, 'business_page', p_page_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_link_page(uuid, uuid) from public, anon;
grant execute on function public.business_link_page(uuid, uuid) to authenticated;

/** The caller's own active pages, offered by the link control. */
create or replace function public.business_my_pages()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', coalesce(b.business_name, b.name)) order by b.name), '[]'::jsonb)
  from public.business_profiles b
  where b.owner_id = auth.uid() and b.status = 'active';
$$;

revoke all on function public.business_my_pages() from public, anon;
grant execute on function public.business_my_pages() to authenticated;

/** Owner-only, soft: the organization and its history stay; nobody can act in it any more. */
create or replace function public.business_close_organization(p_org_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'org.close');
  update public.organization_invitations set status = 'revoked', responded_at = now()
   where organization_id = p_org_id and status = 'pending';
  update public.organizations set status = 'closed', updated_at = now() where id = p_org_id;
  perform public.business_audit('organization.closed', p_org_id, 'organization', p_org_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_close_organization(uuid) from public, anon;
grant execute on function public.business_close_organization(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. API: members and invitations
-- ---------------------------------------------------------------------------

/** Members see each other's HIMMIH name and photo — never e-mail addresses. */
create or replace function public.business_list_members(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, 'members.read');
begin
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'role', m.role, 'created_at', m.created_at,
        'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
        'is_self', m.user_id = auth.uid()
      ) order by case m.role when 'OWNER' then 0 when 'ADMIN' then 1 else 2 end, p.full_name nulls last)
      from public.organization_members m
      left join public.profiles p on p.id = m.user_id
      where m.organization_id = p_org_id
    ), '[]'::jsonb),
    'invitations', case when public.business_role_allows(v_role, 'members.manage') then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'role', i.role, 'created_at', i.created_at, 'expires_at', i.expires_at,
        'full_name', p.full_name, 'username', p.username
      ) order by i.created_at desc)
      from public.organization_invitations i
      left join public.profiles p on p.id = i.invitee_user_id
      where i.organization_id = p_org_id and i.status = 'pending' and i.expires_at > now()
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

revoke all on function public.business_list_members(uuid) from public, anon;
grant execute on function public.business_list_members(uuid) to authenticated;

/**
 * Invites an existing HIMMIH account by e-mail. The answer is the same whether or not the address
 * belongs to anyone, so the form cannot be used to discover who has a HIMMIH account.
 */
create or replace function public.business_invite_member(p_org_id uuid, p_email text, p_role text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_role text := public.business_require(p_org_id, 'members.manage');
  v_invitee uuid;
  v_invitation uuid;
  v_org_name text;
begin
  if p_role is null or p_role not in ('ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER') then
    raise exception 'business: invalid role' using errcode = '22023';
  end if;
  if p_role = 'ADMIN' and v_actor_role <> 'OWNER' then
    raise exception 'business: only an owner can invite administrators' using errcode = '42501';
  end if;
  if p_email is null or char_length(p_email) > 320 or p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'business: enter a valid email address' using errcode = '22023';
  end if;
  if (select count(*) from public.organization_members m where m.organization_id = p_org_id) >= 500 then
    raise exception 'business: this organization has reached its member limit' using errcode = '54000';
  end if;
  if (select count(*) from public.organization_invitations i
      where i.organization_id = p_org_id and i.created_at > now() - interval '1 hour') >= 50 then
    raise exception 'business: too many invitations, try again later' using errcode = '54000';
  end if;

  select u.id into v_invitee from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;

  if v_invitee is not null
     and not public.business_account_blocked(v_invitee)
     and not exists (select 1 from public.organization_members m where m.organization_id = p_org_id and m.user_id = v_invitee) then
    insert into public.organization_invitations (organization_id, invitee_user_id, role, invited_by)
    values (p_org_id, v_invitee, p_role, auth.uid())
    on conflict (organization_id, invitee_user_id) where status = 'pending'
    do update set role = excluded.role, invited_by = excluded.invited_by, expires_at = now() + interval '14 days'
    returning id into v_invitation;

    select o.name into v_org_name from public.organizations o where o.id = p_org_id;
    insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    values (v_invitee, 'business_invitation', 'Convite para o HIMMIH Business',
            left(v_org_name, 120) || ' convidou-o para a equipa no HIMMIH Business.', 'sent',
            '/business-sso', 'business_invitation:' || v_invitation::text)
    on conflict (dedupe_key) do nothing;

    perform public.business_audit('member.invited', p_org_id, 'organization_invitation', v_invitation,
      jsonb_build_object('role', p_role));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_invite_member(uuid, text, text) from public, anon;
grant execute on function public.business_invite_member(uuid, text, text) to authenticated;

create or replace function public.business_respond_invitation(p_invitation_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_inv public.organization_invitations%rowtype;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if not public.business_is_open() then
    raise exception 'business: HIMMIH Business is not open yet' using errcode = '42501';
  end if;
  select * into v_inv from public.organization_invitations i
  where i.id = p_invitation_id and i.invitee_user_id = auth.uid()
  for update;
  if v_inv.id is null or v_inv.status <> 'pending' then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_inv.expires_at <= now() then
    update public.organization_invitations set status = 'expired', responded_at = now() where id = v_inv.id;
    raise exception 'business: this invitation has expired' using errcode = '22023';
  end if;
  select o.status into v_status from public.organizations o where o.id = v_inv.organization_id;
  if p_accept and v_status <> 'active' then
    raise exception 'business: this organization is not accepting new members' using errcode = '42501';
  end if;

  update public.organization_invitations
     set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where id = v_inv.id;
  if p_accept then
    insert into public.organization_members (organization_id, user_id, role, added_by)
    values (v_inv.organization_id, auth.uid(), v_inv.role, v_inv.invited_by)
    on conflict (organization_id, user_id) do nothing;
  end if;
  perform public.business_audit(case when p_accept then 'member.joined' else 'member.declined' end,
    v_inv.organization_id, 'organization_invitation', v_inv.id, jsonb_build_object('role', v_inv.role));
  return jsonb_build_object('ok', true, 'organization_id', v_inv.organization_id);
end;
$$;

revoke all on function public.business_respond_invitation(uuid, boolean) from public, anon;
grant execute on function public.business_respond_invitation(uuid, boolean) to authenticated;

create or replace function public.business_revoke_invitation(p_org_id uuid, p_invitation_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'members.manage');
  update public.organization_invitations set status = 'revoked', responded_at = now()
  where id = p_invitation_id and organization_id = p_org_id and status = 'pending';
  if not found then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.business_audit('member.invitation_revoked', p_org_id, 'organization_invitation', p_invitation_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_revoke_invitation(uuid, uuid) from public, anon;
grant execute on function public.business_revoke_invitation(uuid, uuid) to authenticated;

/**
 * Role changes and removal (p_role null). Same rules as Ads:
 *   only an OWNER grants/removes OWNER or ADMIN; an ADMIN manages roles below ADMIN;
 *   the last OWNER is never demoted or removed; nobody changes their own role.
 * The organization row is locked so two concurrent demotions cannot both see "another owner".
 */
create or replace function public.business_set_member_role(p_org_id uuid, p_user_id uuid, p_role text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_role text := public.business_require(p_org_id, 'members.manage');
  v_current text;
begin
  if p_role is not null and p_role not in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER') then
    raise exception 'business: invalid role' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'business: you cannot change your own role' using errcode = '42501';
  end if;

  perform 1 from public.organizations o where o.id = p_org_id for update;

  select m.role into v_current from public.organization_members m
  where m.organization_id = p_org_id and m.user_id = p_user_id;
  if v_current is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_actor_role <> 'OWNER' and (v_current in ('OWNER', 'ADMIN') or p_role in ('OWNER', 'ADMIN')) then
    raise exception 'business: only an owner can change owners and administrators' using errcode = '42501';
  end if;
  if v_current = 'OWNER' and (p_role is null or p_role <> 'OWNER')
     and (select count(*) from public.organization_members m where m.organization_id = p_org_id and m.role = 'OWNER') <= 1 then
    raise exception 'business: an organization must keep at least one owner' using errcode = '22023';
  end if;

  if p_role is null then
    delete from public.organization_members where organization_id = p_org_id and user_id = p_user_id;
    perform public.business_audit('member.removed', p_org_id, 'user', p_user_id, jsonb_build_object('previous_role', v_current));
  else
    update public.organization_members set role = p_role where organization_id = p_org_id and user_id = p_user_id;
    perform public.business_audit('member.role_changed', p_org_id, 'user', p_user_id,
      jsonb_build_object('from', v_current, 'to', p_role));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.business_set_member_role(uuid, uuid, text) to authenticated;

create or replace function public.business_leave_organization(p_org_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_member_role(p_org_id);
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if v_role is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform 1 from public.organizations o where o.id = p_org_id for update;
  if v_role = 'OWNER' and (select count(*) from public.organization_members m
                           where m.organization_id = p_org_id and m.role = 'OWNER') <= 1 then
    raise exception 'business: transfer ownership before leaving' using errcode = '22023';
  end if;
  delete from public.organization_members where organization_id = p_org_id and user_id = auth.uid();
  perform public.business_audit('member.left', p_org_id, 'user', auth.uid(), jsonb_build_object('role', v_role));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_leave_organization(uuid) from public, anon;
grant execute on function public.business_leave_organization(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. API: verification and audit
-- ---------------------------------------------------------------------------

create or replace function public.business_request_verification(
  p_org_id uuid,
  p_legal_name text,
  p_registration_number text,
  p_website_url text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_org public.organizations%rowtype;
  v_id uuid;
begin
  perform public.business_require(p_org_id, 'verification.manage');
  select * into v_org from public.organizations o where o.id = p_org_id for update;
  if v_org.verification_status = 'VERIFIED' then
    raise exception 'business: this organization is already verified' using errcode = '22023';
  end if;
  if exists (select 1 from public.organization_verifications v where v.organization_id = p_org_id and v.status = 'PENDING') then
    raise exception 'business: a verification request is already under review' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_legal_name, ''))) not between 2 and 200 then
    raise exception 'business: the legal name must be 2 to 200 characters' using errcode = '22023';
  end if;
  if p_registration_number is not null and char_length(p_registration_number) > 80 then
    raise exception 'business: the registration number must be 80 characters or fewer' using errcode = '22023';
  end if;
  if p_website_url is not null and btrim(p_website_url) <> '' and p_website_url !~ '^https://[^/?#@\s]+' then
    raise exception 'business: the website must be an https:// address' using errcode = '22023';
  end if;

  insert into public.organization_verifications
    (organization_id, legal_name, registration_number, website_url, country_code, submitted_by)
  values (p_org_id, btrim(p_legal_name), nullif(btrim(coalesce(p_registration_number, '')), ''),
          nullif(btrim(coalesce(p_website_url, '')), ''), v_org.country_code, auth.uid())
  returning id into v_id;
  update public.organizations set verification_status = 'PENDING', legal_name = btrim(p_legal_name), updated_at = now()
   where id = p_org_id;
  perform public.business_audit('verification.requested', p_org_id, 'organization_verification', v_id, '{}'::jsonb);
  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.business_request_verification(uuid, text, text, text) from public, anon;
grant execute on function public.business_request_verification(uuid, text, text, text) to authenticated;

/** Keyset-paginated: pass the smallest id already shown as p_before. */
create or replace function public.business_list_audit(p_org_id uuid, p_before bigint default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'audit.read');
  return coalesce((
    select jsonb_agg(row_to_json(e)::jsonb order by e.id desc)
    from (
      select a.id, a.action, a.actor_kind, a.target_type, a.target_id, a.metadata, a.created_at,
             p.full_name as actor_name
      from public.organization_audit_logs a
      left join public.profiles p on p.id = a.actor_id
      where a.organization_id = p_org_id and (p_before is null or a.id < p_before)
      order by a.id desc
      limit least(greatest(coalesce(p_limit, 50), 1), 100)
    ) e
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_list_audit(uuid, bigint, integer) from public, anon;
grant execute on function public.business_list_audit(uuid, bigint, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Staff
-- ---------------------------------------------------------------------------

create or replace function public.business_require_staff(p_admin boolean default false)
returns void language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null or not (case when p_admin then public.business_is_admin() else public.business_is_staff() end) then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.business_require_staff(boolean) from public, anon, authenticated;

/** Verification queue. Staff see the full tax ID to check it; each queue read is audited. */
create or replace function public.business_admin_queue()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  perform public.business_require_staff(false);
  select coalesce(jsonb_agg(q.item order by q.created_at), '[]'::jsonb)
    into v_result
  from (
    select v.created_at, jsonb_build_object(
      'id', v.id, 'organization_id', o.id, 'organization_name', o.name, 'org_type', o.org_type,
      'legal_name', v.legal_name, 'registration_number', v.registration_number, 'website_url', v.website_url,
      'country_code', v.country_code, 'tax_id', t.tax_id, 'created_at', v.created_at,
      'submitted_by', (select p.full_name from public.profiles p where p.id = v.submitted_by)
    ) as item
    from public.organization_verifications v
    join public.organizations o on o.id = v.organization_id
    left join public.organization_tax_ids t on t.organization_id = o.id
    where v.status = 'PENDING'
    order by v.created_at
    limit 200
  ) q;
  perform public.business_audit('staff.queue_viewed', null, 'organization_verification', null, '{}'::jsonb, 'staff');
  return jsonb_build_object(
    'verifications', v_result,
    'settings', (select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'value', s.value, 'description', s.description) order by s.key), '[]'::jsonb)
                 from public.business_settings s)
  );
end;
$$;

revoke all on function public.business_admin_queue() from public, anon;
grant execute on function public.business_admin_queue() to authenticated;

create or replace function public.business_admin_review_verification(p_verification_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_ver public.organization_verifications%rowtype;
begin
  perform public.business_require_staff(false);
  if p_note is not null and char_length(p_note) > 2000 then
    raise exception 'business: the note must be 2000 characters or fewer' using errcode = '22023';
  end if;
  select * into v_ver from public.organization_verifications v where v.id = p_verification_id for update;
  if v_ver.id is null or v_ver.status <> 'PENDING' then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  update public.organization_verifications
     set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = v_ver.id;
  update public.organizations
     set verification_status = case when p_approve then 'VERIFIED' else 'REJECTED' end, updated_at = now()
   where id = v_ver.organization_id;
  perform public.business_audit(case when p_approve then 'verification.approved' else 'verification.rejected' end,
    v_ver.organization_id, 'organization_verification', v_ver.id, '{}'::jsonb, 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_admin_review_verification(uuid, boolean, text) from public, anon;
grant execute on function public.business_admin_review_verification(uuid, boolean, text) to authenticated;

create or replace function public.business_admin_set_status(p_org_id uuid, p_status text, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require_staff(true);
  if p_status not in ('active', 'suspended') then
    raise exception 'business: invalid status' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'business: give a reason of 3 to 500 characters' using errcode = '22023';
  end if;
  update public.organizations set status = p_status, updated_at = now() where id = p_org_id and status <> 'closed';
  if not found then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.business_audit('organization.status_changed', p_org_id, 'organization', p_org_id,
    jsonb_build_object('status', p_status, 'reason', btrim(p_reason)), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_admin_set_status(uuid, text, text) from public, anon;
grant execute on function public.business_admin_set_status(uuid, text, text) to authenticated;

/** Updates an EXISTING flag (never invents keys) and keeps it boolean. Business admins only. */
create or replace function public.business_admin_update_setting(p_key text, p_value jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_old jsonb;
begin
  perform public.business_require_staff(true);
  select s.value into v_old from public.business_settings s where s.key = p_key for update;
  if v_old is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_value) is distinct from jsonb_typeof(v_old) then
    raise exception 'business: the value must keep its type' using errcode = '22023';
  end if;
  update public.business_settings set value = p_value, updated_by = auth.uid(), updated_at = now() where key = p_key;
  perform public.business_audit('setting.updated', null, 'business_setting', null,
    jsonb_build_object('key', p_key, 'from', v_old, 'to', p_value), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_admin_update_setting(text, jsonb) from public, anon;
grant execute on function public.business_admin_update_setting(text, jsonb) to authenticated;

NOTIFY pgrst, 'reload schema';
