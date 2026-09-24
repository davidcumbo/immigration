-- HIMMIH Ads — core: advertiser accounts, RBAC, configuration, audit, SSO grants.
--
-- HIMMIH Ads (ads.immitrip.com) is a separate PRODUCT SURFACE on the SAME platform:
-- same Supabase project, same auth.users identity, same Worker, same Pages project.
-- Nothing here duplicates a user or a profile. An advertiser is an `ad_accounts` row that
-- existing users become MEMBERS of; the person is always the canonical auth.users row.
--
--   auth.users ──< ad_account_members >── ad_accounts ──< ad_campaigns ...
--
-- Security model, stated once because every table below follows it:
--
--   * No client role holds INSERT/UPDATE/DELETE on any ads table. Every write goes through a
--     SECURITY DEFINER RPC that derives the actor from auth.uid() and re-checks membership and
--     role inside its own body. A caller who skips the Ads Worker and calls PostgREST directly
--     with their social token meets exactly the same checks.
--   * SELECT is granted only where a membership-scoped RLS policy exists. Non-members get zero
--     rows, never an error that distinguishes "exists" from "not yours" (IDOR/BOLA).
--   * Membership helpers are SECURITY DEFINER + STABLE so policies do not recurse through RLS.
--   * Staff power is a SEPARATE column (user_roles.ads_role), exactly like financial_role:
--     widening user_roles.role would hand ad reviewers the whole admin panel.
--
-- Errors raised for the Ads API use messages prefixed with "ads:". The Worker forwards only
-- those messages to the browser and replaces anything else with a generic error, so internal
-- database detail never reaches a client.

-- ---------------------------------------------------------------------------
-- 1. Staff roles
-- ---------------------------------------------------------------------------

alter table public.user_roles
  add column if not exists ads_role text;

alter table public.user_roles
  drop constraint if exists user_roles_ads_role_check;
alter table public.user_roles
  add constraint user_roles_ads_role_check
    check (ads_role is null or ads_role in ('reviewer', 'admin'));

-- Reviewers moderate campaigns and verifications. Admins additionally move money (credits,
-- adjustments, refunds), suspend advertisers and change platform configuration.
create or replace function public.ads_is_staff()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.ads_role in ('reviewer', 'admin'));
$$;

create or replace function public.ads_is_admin()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.is_admin(), false)
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.ads_role = 'admin');
$$;

revoke all on function public.ads_is_staff() from public, anon;
revoke all on function public.ads_is_admin() from public, anon;
grant execute on function public.ads_is_staff() to authenticated, service_role;
grant execute on function public.ads_is_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Central configuration and feature flags
-- ---------------------------------------------------------------------------
-- Frequency, spacing and rollout flags are rows, not constants, so a staff member can turn a
-- placement off or widen ad spacing without a deploy. Only keys seeded here exist: the admin
-- RPC updates values, it never invents keys, and it keeps each value's JSON type.

create table if not exists public.ads_settings (
  key text primary key check (key ~ '^[a-z0-9_.]{1,64}$'),
  value jsonb not null,
  -- Public keys are served to every signed-in client by ads_config(); the rest stay server-side.
  is_public boolean not null default false,
  description text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.ads_settings enable row level security;
revoke all on public.ads_settings from anon, authenticated;
grant select, insert, update, delete on public.ads_settings to service_role;

insert into public.ads_settings (key, value, is_public, description) values
  -- Rollout flags. Everything starts OFF: staff can use Ads Manager for internal testing
  -- while the public sees a "coming soon" page, then the flags open it gradually.
  ('ads.enabled',          'false', true, 'Ads Manager open to eligible advertisers (staff always have access).'),
  ('ads.promote_post',     'false', true, 'Promote publication entry point inside HIMMIH.'),
  ('ads.feed',             'false', true, 'Deliver sponsored posts in the home feed.'),
  ('ads.shorts',           'false', true, 'Deliver sponsored Shorts.'),
  ('ads.stories',          'false', true, 'Deliver sponsored Stories.'),
  ('ads.explore',          'false', true, 'Deliver ads in Explore.'),
  ('ads.search',           'false', true, 'Deliver ads in Search.'),
  ('ads.panfilo',          'false', true, 'Show sponsored partners after completed Panfilo answers.'),
  ('ads.enterprise',       'false', true, 'Enterprise account features.'),
  -- Delivery frequency (consumed by the Phase 3 delivery engine; conservative defaults).
  ('delivery.feed_spacing_min',        '8',  true, 'Minimum organic feed items between ads.'),
  ('delivery.feed_spacing_max',        '12', true, 'Maximum organic feed items between ads.'),
  ('delivery.shorts_spacing_min',      '6',  true, 'Minimum Shorts between sponsored Shorts.'),
  ('delivery.shorts_spacing_max',      '10', true, 'Maximum Shorts between sponsored Shorts.'),
  ('delivery.stories_after_groups',    '4',  true, 'Story groups shown before a sponsored story.'),
  ('delivery.max_ads_per_session',     '12', true, 'Hard cap on ads per user session.'),
  ('delivery.max_ads_per_day',         '40', true, 'Hard cap on ads per user per day.'),
  ('delivery.new_user_grace_days',     '3',  true, 'Days after signup with no ads.'),
  ('creative.video_max_seconds',       '30', true, 'Maximum sponsored video duration.'),
  ('creative.image_max_bytes',   '5242880',  true, 'Maximum creative image size (5 MiB).'),
  -- Billing bounds, all in minor units of the account currency.
  ('billing.min_deposit_cents',     '2000', true, 'Smallest prepaid deposit.'),
  ('billing.max_deposit_cents',  '1000000', true, 'Largest single prepaid deposit.'),
  ('billing.min_daily_budget_cents', '500', true, 'Smallest daily spend a campaign may plan.'),
  ('billing.cpm_floor_cents',        '150', true, 'Minimum CPM bid.'),
  ('billing.cpc_floor_cents',         '10', true, 'Minimum CPC bid.')
on conflict (key) do nothing;

create or replace function public.ads_setting_int(p_key text, p_default bigint)
returns bigint language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select (s.value #>> '{}')::bigint from public.ads_settings s
                   where s.key = p_key and jsonb_typeof(s.value) = 'number'), p_default);
$$;

create or replace function public.ads_flag(p_key text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select s.value = 'true'::jsonb from public.ads_settings s where s.key = p_key), false);
$$;

revoke all on function public.ads_setting_int(text, bigint) from public, anon, authenticated;
revoke all on function public.ads_flag(text) from public, anon, authenticated;
grant execute on function public.ads_setting_int(text, bigint) to service_role;
grant execute on function public.ads_flag(text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Reference data: placements and the contextual taxonomy
-- ---------------------------------------------------------------------------
-- Placements are rows so a new surface is configuration, not a code path. `bookable` decides
-- whether advertisers can buy it; delivery additionally requires the matching ads.* flag.

create table if not exists public.ad_placements (
  code text primary key check (code ~ '^[A-Z_]{2,40}$'),
  label text not null,
  formats text[] not null,
  bookable boolean not null default false,
  sort_order integer not null default 100
);

alter table public.ad_placements enable row level security;
revoke all on public.ad_placements from anon, authenticated;
grant select on public.ad_placements to authenticated;
grant select, insert, update, delete on public.ad_placements to service_role;
drop policy if exists ad_placements_read on public.ad_placements;
create policy ad_placements_read on public.ad_placements for select to authenticated using (true);

insert into public.ad_placements (code, label, formats, bookable, sort_order) values
  ('FEED',              'Feed',               array['IMAGE', 'VIDEO'], true,  10),
  ('SHORTS',            'Shorts',             array['VIDEO'],          false, 20),
  ('STORIES',           'Stories',            array['IMAGE', 'VIDEO'], false, 30),
  ('EXPLORE',           'Explore',            array['IMAGE', 'VIDEO'], false, 40),
  ('SEARCH',            'Search',             array['IMAGE'],          false, 50),
  ('PANFILO_SPONSORED', 'Panfilo sponsored partners', array['IMAGE'],  false, 60)
on conflict (code) do nothing;

-- The ONLY vocabulary targeting may use. Targeting is validated against this allowlist, so a
-- sensitive attribute (health, religion, ethnicity, immigration distress...) cannot be targeted
-- simply because no such code exists. Adding a row is a policy review, not a feature toggle.
create table if not exists public.ad_context_categories (
  code text primary key check (code ~ '^[A-Z_]{2,40}$'),
  label text not null,
  panfilo_eligible boolean not null default false,
  -- High-risk verticals: advertisers need business verification before these go live.
  high_risk boolean not null default false,
  active boolean not null default true,
  policy_reviewed_at timestamptz not null default now()
);

alter table public.ad_context_categories enable row level security;
revoke all on public.ad_context_categories from anon, authenticated;
grant select on public.ad_context_categories to authenticated;
grant select, insert, update, delete on public.ad_context_categories to service_role;
drop policy if exists ad_context_categories_read on public.ad_context_categories;
create policy ad_context_categories_read on public.ad_context_categories for select to authenticated using (true);

insert into public.ad_context_categories (code, label, panfilo_eligible, high_risk) values
  ('FLIGHTS',                 'Flights',                  true,  false),
  ('ACCOMMODATION',           'Accommodation',            true,  true),
  ('TRAVEL_INSURANCE',        'Travel insurance',         true,  true),
  ('IMMIGRATION_SERVICES',    'Immigration services',     true,  true),
  ('INTERNATIONAL_EDUCATION', 'International education',  true,  true),
  ('LANGUAGE_COURSES',        'Language courses',         true,  false),
  ('TRAINING',                'Training',                 true,  false),
  ('TOURISM',                 'Tourism',                  true,  false),
  ('MONEY_TRANSFER',          'Money transfer',           true,  true),
  ('TELECOMMUNICATIONS',      'Telecommunications',       true,  false),
  ('TRANSPORT',               'Transport',                true,  false),
  ('TRAVEL_PLANNING',         'Travel planning',          false, false),
  ('STUDY_ABROAD',            'Study abroad',             false, true),
  ('WORK_ABROAD',             'Work abroad',              false, true),
  ('RELOCATION',              'Relocation',               false, false)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Advertiser accounts
-- ---------------------------------------------------------------------------

create table if not exists public.ad_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  advertiser_type text not null check (advertiser_type in (
    'INDIVIDUAL_PROFESSIONAL', 'IMMIGRATION_AGENCY', 'TRAVEL_AGENCY', 'AIRLINE',
    'INSURANCE_COMPANY', 'UNIVERSITY', 'SCHOOL', 'TRAINING_CENTER', 'HOTEL',
    'ACCOMMODATION_PROVIDER', 'TOURISM_ORGANIZATION', 'FINANCIAL_SERVICE', 'OTHER_BUSINESS'
  )),
  -- basic: professional (Promote Post + basic manager); business: full manager;
  -- enterprise: full manager + advanced features. Only staff raise a tier.
  tier text not null default 'basic' check (tier in ('basic', 'business', 'enterprise')),
  verification_level text not null default 'UNVERIFIED' check (verification_level in (
    'UNVERIFIED', 'BASIC_VERIFIED', 'BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED', 'RESTRICTED', 'SUSPENDED'
  )),
  status text not null default 'active' check (status in ('active', 'closed')),
  -- The professional page this account advertises for. Required: it is what makes a user
  -- eligible for Ads at all, and it is the public "advertiser" identity shown on ads.
  business_page_id uuid not null references public.business_profiles(id) on delete restrict,
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  -- Enterprise preparation. Nullable, staff-written only, unused by V1 logic.
  contract_ref text,
  sales_owner_id uuid references auth.users(id) on delete set null,
  invoice_terms_days integer check (invoice_terms_days is null or invoice_terms_days between 0 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ad_accounts_business_page_idx on public.ad_accounts (business_page_id);
create index if not exists ad_accounts_created_by_idx on public.ad_accounts (created_by);
create index if not exists ad_accounts_verification_idx on public.ad_accounts (verification_level, created_at desc);

create or replace function public.ads_type_is_high_risk(p_type text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select p_type in ('IMMIGRATION_AGENCY', 'UNIVERSITY', 'SCHOOL', 'TRAINING_CENTER',
                    'INSURANCE_COMPANY', 'FINANCIAL_SERVICE', 'ACCOMMODATION_PROVIDER');
$$;
revoke all on function public.ads_type_is_high_risk(text) from public, anon;
grant execute on function public.ads_type_is_high_risk(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Members and RBAC
-- ---------------------------------------------------------------------------

create table if not exists public.ad_account_members (
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in (
    'OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST', 'BILLING_MANAGER'
  )),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (ad_account_id, user_id)
);

create index if not exists ad_account_members_user_idx on public.ad_account_members (user_id);

-- The permission matrix, in one place. Every RPC asks for a capability, never a role name,
-- so changing who may do what is a one-line edit here rather than a hunt across functions.
create or replace function public.ads_role_allows(p_role text, p_perm text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select case p_perm
    when 'account.read'     then p_role is not null
    when 'campaigns.read'   then p_role is not null
    when 'account.manage'   then p_role in ('OWNER', 'ADMIN')
    when 'members.manage'   then p_role in ('OWNER', 'ADMIN')
    when 'campaigns.write'  then p_role in ('OWNER', 'ADMIN', 'CAMPAIGN_MANAGER')
    when 'creatives.write'  then p_role in ('OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER')
    when 'reports.read'     then p_role in ('OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST')
    when 'billing.read'     then p_role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
    when 'billing.write'    then p_role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
    when 'audit.read'       then p_role in ('OWNER', 'ADMIN')
    else false
  end;
$$;

create or replace function public.ads_member_role(p_account_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, public
as $$
  select m.role from public.ad_account_members m
  where m.ad_account_id = p_account_id and m.user_id = auth.uid();
$$;

-- RLS helper: may the caller read rows of this account under this capability?
create or replace function public.ads_can(p_account_id uuid, p_perm text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select public.ads_role_allows(public.ads_member_role(p_account_id), p_perm)
      or public.ads_is_staff();
$$;

/**
 * Write-path guard. Raises instead of returning false, so an RPC cannot forget to check the
 * result. A non-member gets "not found" (never "forbidden") so account ids cannot be probed.
 * Staff are deliberately NOT admitted here: staff act through the ads_admin_* RPCs, which
 * are audited as staff actions, never by silently impersonating an advertiser role.
 */
create or replace function public.ads_require(p_account_id uuid, p_perm text)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_level text;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  v_role := public.ads_member_role(p_account_id);
  if v_role is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if not public.ads_role_allows(v_role, p_perm) then
    raise exception 'ads: your role on this account does not allow this action' using errcode = '42501';
  end if;
  select a.verification_level, a.status into v_level, v_status
  from public.ad_accounts a where a.id = p_account_id;
  if v_status = 'closed' then
    raise exception 'ads: this advertiser account is closed' using errcode = '42501';
  end if;
  -- A suspended advertiser can still read (to see why) but cannot change anything.
  if v_level = 'SUSPENDED' and p_perm not in ('account.read', 'campaigns.read', 'reports.read', 'billing.read', 'audit.read') then
    raise exception 'ads: this advertiser account is suspended' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.ads_role_allows(text, text) from public, anon;
revoke all on function public.ads_member_role(uuid) from public, anon;
revoke all on function public.ads_can(uuid, text) from public, anon;
revoke all on function public.ads_require(uuid, text) from public, anon, authenticated;
grant execute on function public.ads_role_allows(text, text) to authenticated, service_role;
grant execute on function public.ads_member_role(uuid) to authenticated, service_role;
grant execute on function public.ads_can(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Invitations
-- ---------------------------------------------------------------------------
-- An invitation targets a resolved user id, never a free-text address. The inviter learns
-- nothing about whether an email is registered: the response is identical either way.

create table if not exists public.ad_account_invitations (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  invitee_user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST', 'BILLING_MANAGER')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  invited_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  responded_at timestamptz
);

create unique index if not exists ad_account_invitations_one_pending
  on public.ad_account_invitations (ad_account_id, invitee_user_id) where status = 'pending';
create index if not exists ad_account_invitations_invitee_idx
  on public.ad_account_invitations (invitee_user_id, status);

-- ---------------------------------------------------------------------------
-- 7. Advertiser verification requests
-- ---------------------------------------------------------------------------

create table if not exists public.ad_advertiser_verifications (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  requested_level text not null check (requested_level in ('BASIC_VERIFIED', 'BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED')),
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 200),
  registration_number text check (registration_number is null or char_length(registration_number) <= 80),
  website_url text,
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text check (review_note is null or char_length(review_note) <= 2000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create unique index if not exists ad_advertiser_verifications_one_pending
  on public.ad_advertiser_verifications (ad_account_id) where status = 'PENDING';
create index if not exists ad_advertiser_verifications_queue_idx
  on public.ad_advertiser_verifications (status, created_at);

-- ---------------------------------------------------------------------------
-- 8. Audit log (append-only)
-- ---------------------------------------------------------------------------

create table if not exists public.ad_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('advertiser', 'staff', 'system')),
  action text not null check (action ~ '^[a-z_.]{3,64}$'),
  ad_account_id uuid references public.ad_accounts(id) on delete set null,
  target_type text not null check (target_type ~ '^[a-z_]{2,40}$'),
  target_id uuid,
  -- Safe, structured detail only: ids, amounts, state transitions. Never tokens or free text
  -- copied from a request.
  metadata jsonb not null default '{}'::jsonb check (octet_length(metadata::text) <= 8192),
  created_at timestamptz not null default now()
);

create index if not exists ad_audit_logs_account_idx on public.ad_audit_logs (ad_account_id, created_at desc);
create index if not exists ad_audit_logs_actor_idx on public.ad_audit_logs (actor_id, created_at desc);
create index if not exists ad_audit_logs_created_idx on public.ad_audit_logs (created_at desc);

drop trigger if exists ad_audit_logs_immutable on public.ad_audit_logs;
create trigger ad_audit_logs_immutable
  before update or delete on public.ad_audit_logs
  for each row execute function public.fin_block_mutation();

create or replace function public.ads_audit(
  p_action text,
  p_account_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_metadata jsonb default '{}'::jsonb,
  p_actor_kind text default null
)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.ad_audit_logs (actor_id, actor_kind, action, ad_account_id, target_type, target_id, metadata)
  values (
    auth.uid(),
    coalesce(p_actor_kind, case when auth.uid() is null then 'system' else 'advertiser' end),
    p_action, p_account_id, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.ads_audit(text, uuid, text, uuid, jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. SSO grants for the immitrip.com -> ads.immitrip.com handoff
-- ---------------------------------------------------------------------------
-- A grant is a one-time, 60-second code bound to a PKCE challenge that only the Ads browser
-- tab holds. Only the SHA-256 of the code is stored, so a database read cannot replay one.
-- Redeeming burns the code whether or not the verifier matches, so it cannot be brute-forced.

create table if not exists public.ads_sso_grants (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  challenge text not null check (challenge ~ '^[A-Za-z0-9_-]{43}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 seconds',
  used_at timestamptz
);

create index if not exists ads_sso_grants_user_idx on public.ads_sso_grants (user_id, created_at desc);
create index if not exists ads_sso_grants_expires_idx on public.ads_sso_grants (expires_at);

alter table public.ads_sso_grants enable row level security;
revoke all on public.ads_sso_grants from anon, authenticated;
grant select, insert, update, delete on public.ads_sso_grants to service_role;

/**
 * Issues a handoff grant for the CALLER (auth.uid(), never an argument). Called by the Worker
 * with the user's own immitrip.com access token.
 *
 * Assurance: when the account has verified MFA factors, the social session must itself be
 * aal2. Otherwise the handoff would mint an Ads session stronger than the session it came from.
 */
create or replace function public.ads_sso_issue(p_code_hash text, p_challenge text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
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
$$;

revoke all on function public.ads_sso_issue(text, text) from public, anon;
grant execute on function public.ads_sso_issue(text, text) to authenticated;

/**
 * Redeems a grant. SERVICE ROLE ONLY: the Ads tab has no session yet, which is the point.
 * Returns the user id and email (needed to mint the separate Ads session) or null.
 */
create or replace function public.ads_sso_redeem(p_code_hash text, p_verifier_challenge text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_grant public.ads_sso_grants%rowtype;
  v_email text;
begin
  if p_code_hash !~ '^[0-9a-f]{64}$' or p_verifier_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;

  -- Burn first, check second: a wrong verifier still consumes the code.
  update public.ads_sso_grants g
     set used_at = now()
   where g.code_hash = p_code_hash and g.used_at is null
  returning * into v_grant;

  if v_grant.code_hash is null
     or v_grant.expires_at <= now()
     or v_grant.challenge <> p_verifier_challenge then
    return null;
  end if;

  if exists (select 1 from public.profiles p where p.id = v_grant.user_id and (coalesce(p.is_banned, false) or p.status in ('deactivated', 'banned'))) then
    return null;
  end if;

  -- Only confirmed addresses: minting the Ads session goes through a magic-link verification,
  -- which would otherwise mark an unconfirmed address as confirmed as a side effect.
  select u.email into v_email from auth.users u
  where u.id = v_grant.user_id and u.email_confirmed_at is not null;
  if v_email is null then
    return null;
  end if;
  return jsonb_build_object('user_id', v_grant.user_id, 'email', v_email);
end;
$$;

revoke all on function public.ads_sso_redeem(text, text) from public, anon, authenticated;
grant execute on function public.ads_sso_redeem(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 10. RLS policies for the tables above
-- ---------------------------------------------------------------------------

alter table public.ad_accounts enable row level security;
alter table public.ad_account_members enable row level security;
alter table public.ad_account_invitations enable row level security;
alter table public.ad_advertiser_verifications enable row level security;
alter table public.ad_audit_logs enable row level security;

-- Default privileges grant ALL on new tables to client roles; revoke, then grant SELECT only.
revoke all on public.ad_accounts, public.ad_account_members, public.ad_account_invitations,
              public.ad_advertiser_verifications, public.ad_audit_logs from anon, authenticated;
grant select on public.ad_accounts, public.ad_account_members, public.ad_account_invitations,
               public.ad_advertiser_verifications, public.ad_audit_logs to authenticated;
grant select, insert, update, delete on public.ad_accounts, public.ad_account_members,
               public.ad_account_invitations, public.ad_advertiser_verifications to service_role;
grant select, insert on public.ad_audit_logs to service_role;

drop policy if exists ad_accounts_member_read on public.ad_accounts;
create policy ad_accounts_member_read on public.ad_accounts
  for select to authenticated using ((select public.ads_can(id, 'account.read')));

drop policy if exists ad_account_members_member_read on public.ad_account_members;
create policy ad_account_members_member_read on public.ad_account_members
  for select to authenticated using ((select public.ads_can(ad_account_id, 'account.read')));

drop policy if exists ad_account_invitations_read on public.ad_account_invitations;
create policy ad_account_invitations_read on public.ad_account_invitations
  for select to authenticated using (
    invitee_user_id = (select auth.uid())
    or (select public.ads_can(ad_account_id, 'members.manage'))
  );

drop policy if exists ad_advertiser_verifications_read on public.ad_advertiser_verifications;
create policy ad_advertiser_verifications_read on public.ad_advertiser_verifications
  for select to authenticated using ((select public.ads_can(ad_account_id, 'account.manage')));

drop policy if exists ad_audit_logs_read on public.ad_audit_logs;
create policy ad_audit_logs_read on public.ad_audit_logs
  for select to authenticated using (
    (select public.ads_is_staff())
    or (ad_account_id is not null and (select public.ads_can(ad_account_id, 'audit.read')))
  );

-- ---------------------------------------------------------------------------
-- 11. Account and member RPCs
-- ---------------------------------------------------------------------------

/** Public configuration: flags and limits the client needs. Never returns non-public keys. */
create or replace function public.ads_config()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'settings', coalesce((select jsonb_object_agg(s.key, s.value) from public.ads_settings s where s.is_public), '{}'::jsonb),
    'placements', coalesce((select jsonb_agg(jsonb_build_object('code', p.code, 'label', p.label, 'formats', p.formats, 'bookable', p.bookable) order by p.sort_order) from public.ad_placements p), '[]'::jsonb),
    'contexts', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'high_risk', c.high_risk) order by c.label) from public.ad_context_categories c where c.active), '[]'::jsonb)
  );
$$;

revoke all on function public.ads_config() from public, anon;
grant execute on function public.ads_config() to authenticated;

/**
 * Who may open Ads Manager, decided server-side:
 *   staff                       -> always (internal testing and administration)
 *   member of any ad account    -> yes, while ads.enabled
 *   owns an active HIMMIH page  -> may create an advertiser account, while ads.enabled
 *   anyone else                 -> no (normal users do not get Ads Manager)
 */
create or replace function public.ads_access()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_staff boolean;
  v_enabled boolean := public.ads_flag('ads.enabled');
  v_member boolean;
  v_pages jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('signed_in', false);
  end if;
  v_staff := public.ads_is_staff();
  v_member := exists (select 1 from public.ad_account_members m where m.user_id = v_uid);
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]'::jsonb)
    into v_pages
  from public.business_profiles b
  where b.owner_id = v_uid and b.status = 'active';

  return jsonb_build_object(
    'signed_in', true,
    'user_id', v_uid,
    'display_name', (select p.full_name from public.profiles p where p.id = v_uid),
    'is_staff', v_staff,
    'is_ads_admin', public.ads_is_admin(),
    'ads_enabled', v_enabled,
    'can_open_manager', v_staff or (v_enabled and (v_member or jsonb_array_length(v_pages) > 0)),
    'can_create_account', (v_staff or v_enabled) and jsonb_array_length(v_pages) > 0,
    'eligible_pages', v_pages
  );
end;
$$;

revoke all on function public.ads_access() from public, anon;
grant execute on function public.ads_access() to authenticated;

create or replace function public.ads_create_account(
  p_name text,
  p_advertiser_type text,
  p_business_page_id uuid,
  p_country_code text default null,
  p_currency text default 'EUR'
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  if not (public.ads_flag('ads.enabled') or public.ads_is_staff()) then
    raise exception 'ads: HIMMIH Ads is not open yet' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and (coalesce(p.is_banned, false) or p.status in ('deactivated', 'banned'))) then
    raise exception 'ads: this account cannot use HIMMIH Ads' using errcode = '42501';
  end if;
  -- The page must be the caller's own, and live. This is what separates a professional from
  -- a normal user, and it is re-checked here rather than trusted from the client.
  if not exists (select 1 from public.business_profiles b
                 where b.id = p_business_page_id and b.owner_id = v_uid and b.status = 'active') then
    raise exception 'ads: choose one of your own active HIMMIH pages' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'ads: account name must be 2 to 120 characters' using errcode = '22023';
  end if;
  if p_advertiser_type is null or p_advertiser_type not in (
    'INDIVIDUAL_PROFESSIONAL', 'IMMIGRATION_AGENCY', 'TRAVEL_AGENCY', 'AIRLINE', 'INSURANCE_COMPANY',
    'UNIVERSITY', 'SCHOOL', 'TRAINING_CENTER', 'HOTEL', 'ACCOMMODATION_PROVIDER',
    'TOURISM_ORGANIZATION', 'FINANCIAL_SERVICE', 'OTHER_BUSINESS') then
    raise exception 'ads: invalid advertiser type' using errcode = '22023';
  end if;
  if p_currency is distinct from 'EUR' then
    -- One settlement currency until multi-currency billing is designed end to end.
    raise exception 'ads: only EUR accounts are supported' using errcode = '22023';
  end if;
  if p_country_code is not null and p_country_code !~ '^[A-Z]{2}$' then
    raise exception 'ads: invalid country' using errcode = '22023';
  end if;
  if (select count(*) from public.ad_accounts a where a.created_by = v_uid and a.status = 'active') >= 5 then
    raise exception 'ads: you have reached the limit of advertiser accounts' using errcode = '54000';
  end if;

  insert into public.ad_accounts (name, advertiser_type, business_page_id, country_code, currency, created_by)
  values (v_name, p_advertiser_type, p_business_page_id, p_country_code, 'EUR', v_uid)
  returning id into v_id;

  insert into public.ad_account_members (ad_account_id, user_id, role, added_by)
  values (v_id, v_uid, 'OWNER', v_uid);

  perform public.ads_audit('account.created', v_id, 'ad_account', v_id,
    jsonb_build_object('advertiser_type', p_advertiser_type, 'business_page_id', p_business_page_id));

  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.ads_create_account(text, text, uuid, text, text) from public, anon;
grant execute on function public.ads_create_account(text, text, uuid, text, text) to authenticated;

create or replace function public.ads_update_account(p_account_id uuid, p_name text, p_country_code text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  perform public.ads_require(p_account_id, 'account.manage');
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'ads: account name must be 2 to 120 characters' using errcode = '22023';
  end if;
  if p_country_code is not null and p_country_code !~ '^[A-Z]{2}$' then
    raise exception 'ads: invalid country' using errcode = '22023';
  end if;
  update public.ad_accounts set name = v_name, country_code = p_country_code, updated_at = now()
  where id = p_account_id;
  perform public.ads_audit('account.updated', p_account_id, 'ad_account', p_account_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.ads_update_account(uuid, text, text) from public, anon;
grant execute on function public.ads_update_account(uuid, text, text) to authenticated;

/** Members on higher tiers only: a basic (professional) account is a single-person account. */
create or replace function public.ads_invite_member(p_account_id uuid, p_email text, p_role text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_role text := public.ads_require(p_account_id, 'members.manage');
  v_tier text;
  v_invitee uuid;
  v_invitation uuid;
begin
  select a.tier into v_tier from public.ad_accounts a where a.id = p_account_id;
  if v_tier = 'basic' then
    raise exception 'ads: team members need a verified business advertiser account' using errcode = '42501';
  end if;
  if p_role not in ('ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST', 'BILLING_MANAGER') then
    raise exception 'ads: invalid role' using errcode = '22023';
  end if;
  -- Only an owner may create another administrator: no self-propagating escalation.
  if p_role = 'ADMIN' and v_actor_role <> 'OWNER' then
    raise exception 'ads: only an owner can invite administrators' using errcode = '42501';
  end if;
  if p_email is null or char_length(p_email) > 320 or p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'ads: enter a valid email address' using errcode = '22023';
  end if;
  if (select count(*) from public.ad_account_members m where m.ad_account_id = p_account_id) >= 50 then
    raise exception 'ads: this account has reached its member limit' using errcode = '54000';
  end if;

  select u.id into v_invitee from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;

  -- Same answer whether or not the address is registered or already a member.
  if v_invitee is not null
     and not exists (select 1 from public.ad_account_members m where m.ad_account_id = p_account_id and m.user_id = v_invitee) then
    insert into public.ad_account_invitations (ad_account_id, invitee_user_id, role, invited_by)
    values (p_account_id, v_invitee, p_role, auth.uid())
    on conflict (ad_account_id, invitee_user_id) where status = 'pending'
    do update set role = excluded.role, invited_by = excluded.invited_by, expires_at = now() + interval '14 days'
    returning id into v_invitation;
    perform public.ads_audit('member.invited', p_account_id, 'ad_account_invitation', v_invitation,
      jsonb_build_object('role', p_role));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.ads_invite_member(uuid, text, text) from public, anon;
grant execute on function public.ads_invite_member(uuid, text, text) to authenticated;

create or replace function public.ads_respond_invitation(p_invitation_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_inv public.ad_account_invitations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  select * into v_inv from public.ad_account_invitations i
  where i.id = p_invitation_id and i.invitee_user_id = auth.uid()
  for update;
  if v_inv.id is null or v_inv.status <> 'pending' then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_inv.expires_at <= now() then
    update public.ad_account_invitations set status = 'expired', responded_at = now() where id = v_inv.id;
    raise exception 'ads: this invitation has expired' using errcode = '22023';
  end if;

  update public.ad_account_invitations
     set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where id = v_inv.id;

  if p_accept then
    insert into public.ad_account_members (ad_account_id, user_id, role, added_by)
    values (v_inv.ad_account_id, auth.uid(), v_inv.role, v_inv.invited_by)
    on conflict (ad_account_id, user_id) do nothing;
  end if;
  perform public.ads_audit(case when p_accept then 'member.joined' else 'member.declined' end,
    v_inv.ad_account_id, 'ad_account_invitation', v_inv.id, jsonb_build_object('role', v_inv.role));
  return jsonb_build_object('ok', true, 'ad_account_id', v_inv.ad_account_id);
end;
$$;

revoke all on function public.ads_respond_invitation(uuid, boolean) from public, anon;
grant execute on function public.ads_respond_invitation(uuid, boolean) to authenticated;

create or replace function public.ads_revoke_invitation(p_account_id uuid, p_invitation_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'members.manage');
  update public.ad_account_invitations set status = 'revoked', responded_at = now()
  where id = p_invitation_id and ad_account_id = p_account_id and status = 'pending';
  if not found then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  perform public.ads_audit('member.invitation_revoked', p_account_id, 'ad_account_invitation', p_invitation_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.ads_revoke_invitation(uuid, uuid) from public, anon;
grant execute on function public.ads_revoke_invitation(uuid, uuid) to authenticated;

/**
 * Role changes and removal. Rules:
 *   - only an OWNER may grant or remove OWNER/ADMIN;
 *   - an ADMIN manages only roles below ADMIN;
 *   - the last OWNER can never be demoted or removed (the account would be orphaned);
 *   - nobody changes their own role (no self-escalation, no accidental self-lockout).
 * The account row is locked so two concurrent demotions cannot both see "another owner exists".
 */
create or replace function public.ads_set_member_role(p_account_id uuid, p_user_id uuid, p_role text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor_role text := public.ads_require(p_account_id, 'members.manage');
  v_current text;
  v_owners integer;
begin
  if p_role is not null and p_role not in ('OWNER', 'ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST', 'BILLING_MANAGER') then
    raise exception 'ads: invalid role' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'ads: you cannot change your own role' using errcode = '42501';
  end if;

  perform 1 from public.ad_accounts a where a.id = p_account_id for update;

  select m.role into v_current from public.ad_account_members m
  where m.ad_account_id = p_account_id and m.user_id = p_user_id;
  if v_current is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  if v_actor_role <> 'OWNER' and (v_current in ('OWNER', 'ADMIN') or p_role in ('OWNER', 'ADMIN')) then
    raise exception 'ads: only an owner can change owners and administrators' using errcode = '42501';
  end if;

  if v_current = 'OWNER' and (p_role is null or p_role <> 'OWNER') then
    select count(*) into v_owners from public.ad_account_members m
    where m.ad_account_id = p_account_id and m.role = 'OWNER';
    if v_owners <= 1 then
      raise exception 'ads: an account must keep at least one owner' using errcode = '22023';
    end if;
  end if;

  if p_role is null then
    delete from public.ad_account_members where ad_account_id = p_account_id and user_id = p_user_id;
    perform public.ads_audit('member.removed', p_account_id, 'user', p_user_id, jsonb_build_object('previous_role', v_current));
  else
    update public.ad_account_members set role = p_role where ad_account_id = p_account_id and user_id = p_user_id;
    perform public.ads_audit('member.role_changed', p_account_id, 'user', p_user_id,
      jsonb_build_object('from', v_current, 'to', p_role));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.ads_set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.ads_set_member_role(uuid, uuid, text) to authenticated;

/** A member may always leave, except the last owner. */
create or replace function public.ads_leave_account(p_account_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.ads_member_role(p_account_id);
begin
  if v_role is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  perform 1 from public.ad_accounts a where a.id = p_account_id for update;
  if v_role = 'OWNER' and (select count(*) from public.ad_account_members m
                           where m.ad_account_id = p_account_id and m.role = 'OWNER') <= 1 then
    raise exception 'ads: transfer ownership before leaving' using errcode = '22023';
  end if;
  delete from public.ad_account_members where ad_account_id = p_account_id and user_id = auth.uid();
  perform public.ads_audit('member.left', p_account_id, 'user', auth.uid(), jsonb_build_object('role', v_role));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.ads_leave_account(uuid) from public, anon;
grant execute on function public.ads_leave_account(uuid) to authenticated;

create or replace function public.ads_request_verification(
  p_account_id uuid,
  p_requested_level text,
  p_legal_name text,
  p_registration_number text,
  p_website_url text,
  p_country_code text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  perform public.ads_require(p_account_id, 'account.manage');
  if p_requested_level not in ('BASIC_VERIFIED', 'BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED') then
    raise exception 'ads: invalid verification level' using errcode = '22023';
  end if;
  if p_country_code is null or p_country_code !~ '^[A-Z]{2}$' then
    raise exception 'ads: invalid country' using errcode = '22023';
  end if;
  if p_website_url is not null and btrim(p_website_url) <> '' and p_website_url !~ '^https://[^/?#@\s]+' then
    raise exception 'ads: website must be an https:// address' using errcode = '22023';
  end if;
  if exists (select 1 from public.ad_advertiser_verifications v where v.ad_account_id = p_account_id and v.status = 'PENDING') then
    raise exception 'ads: a verification request is already under review' using errcode = '22023';
  end if;

  insert into public.ad_advertiser_verifications
    (ad_account_id, requested_level, legal_name, registration_number, website_url, country_code, submitted_by)
  values (p_account_id, p_requested_level, btrim(p_legal_name), nullif(btrim(coalesce(p_registration_number, '')), ''),
          nullif(btrim(coalesce(p_website_url, '')), ''), p_country_code, auth.uid())
  returning id into v_id;

  perform public.ads_audit('verification.requested', p_account_id, 'ad_advertiser_verification', v_id,
    jsonb_build_object('level', p_requested_level));
  return jsonb_build_object('id', v_id);
exception
  when check_violation then
    raise exception 'ads: check the legal name and registration number' using errcode = '22023';
end;
$$;

revoke all on function public.ads_request_verification(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.ads_request_verification(uuid, text, text, text, text, text) to authenticated;

NOTIFY pgrst, 'reload schema';
