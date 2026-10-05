-- HIMMIH Business — phase 3 (HIMMIH Ads integration) and phase 4 (HIMMIH Partners V1).
--
-- ADS. HIMMIH Ads stays its own product (ads.immitrip.com) with its own account-specific roles.
-- An organization can now OWN advertiser accounts:
--   * ad_accounts.organization_id — nullable, additive. Nothing about existing accounts changes:
--     ownership and access keep coming from ad_account_members exactly as before.
--   * Linking needs an owner on BOTH sides (Ads OWNER of the account + Business OWNER/ADMIN of the
--     organization). Linking grants nobody any Ads permission: Business membership never implies
--     access to an advertiser account (and Ads membership never implies Business membership).
--   * Business sees aggregates only (accounts, active campaigns, spend this month) — never
--     campaigns, creatives, audiences or billing detail, which stay in Ads.
--   * "Promote with HIMMIH Ads": the Ads campaign builder may ask for a Talent job reference;
--     ads_talent_job_reference() checks the caller can write campaigns on that account, the account
--     belongs to the job's organization, the caller is a member of that organization, and the job
--     is open. It returns public job facts only — never candidate data.
--
-- PARTNERS V1. A verified organization applies once (short form), HIMMIH staff review it; an
-- approved partner creates offers, each reviewed before it is published. Technical integration
-- (APIs, webhooks, commissions) is not collected here: it is arranged after approval.
--
-- All writes go through SECURITY DEFINER RPCs that re-check the caller's role in the organization
-- (business_require) and the product flag; the new tables are RLS-enabled with no client grants.

-- ---------------------------------------------------------------------------
-- 1. HIMMIH Ads: organization ownership (staged, non-destructive)
-- ---------------------------------------------------------------------------

alter table public.ad_accounts add column if not exists organization_id uuid
  references public.organizations(id) on delete set null;
create index if not exists ad_accounts_organization_idx on public.ad_accounts (organization_id)
  where organization_id is not null;

/** business_require + the Ads integration flag (staff may test it while it is off). */
create or replace function public.business_ads_require(p_org_id uuid, p_perm text)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, p_perm);
begin
  if not (public.business_flag('business.adsIntegration.enabled') or public.business_is_staff()) then
    raise exception 'business: HIMMIH Ads is not connected to Business yet' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.business_ads_require(uuid, text) from public, anon, authenticated;

/**
 * The organization's HIMMIH Ads at a glance: linked advertiser accounts with aggregates, and the
 * accounts the caller could link (those they OWN in Ads and that no organization owns yet).
 */
create or replace function public.business_ads_overview(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_month date := date_trunc('month', now())::date;
begin
  perform public.business_ads_require(p_org_id, 'ads.link');
  return jsonb_build_object(
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'status', a.status, 'verification_level', a.verification_level,
        'currency', a.currency, 'tier', a.tier,
        'my_role', (select m.role from public.ad_account_members m where m.ad_account_id = a.id and m.user_id = auth.uid()),
        'active_campaigns', (select count(*) from public.ad_campaigns c where c.ad_account_id = a.id and c.status = 'ACTIVE'),
        'spend_month_cents', coalesce((select sum(d.spend_cents) from public.ad_daily_metrics d
                                       where d.ad_account_id = a.id and d.day >= v_month), 0)
      ) order by a.name)
      from public.ad_accounts a
      where a.organization_id = p_org_id and a.status <> 'closed'), '[]'::jsonb),
    'linkable', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'currency', a.currency) order by a.name)
      from public.ad_accounts a
      join public.ad_account_members m on m.ad_account_id = a.id and m.user_id = auth.uid() and m.role = 'OWNER'
      where a.organization_id is null and a.status <> 'closed'), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_ads_overview(uuid) from public, anon;
grant execute on function public.business_ads_overview(uuid) to authenticated;

/** Links an advertiser account to the organization: Ads OWNER of the account + Business OWNER/ADMIN. */
create or replace function public.business_ads_link_account(p_org_id uuid, p_account_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account public.ad_accounts%rowtype;
begin
  perform public.business_ads_require(p_org_id, 'ads.link');
  select * into v_account from public.ad_accounts a where a.id = p_account_id for update;
  -- Not an owner in Ads looks exactly like an unknown account: ids cannot be probed.
  if v_account.id is null or public.ads_member_role(p_account_id) is distinct from 'OWNER' then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_account.status = 'closed' then
    raise exception 'business: this advertiser account is closed' using errcode = '42501';
  end if;
  if v_account.organization_id = p_org_id then
    return jsonb_build_object('ok', true);
  end if;
  if v_account.organization_id is not null then
    raise exception 'business: this advertiser account already belongs to another organization' using errcode = '23505';
  end if;
  update public.ad_accounts set organization_id = p_org_id, updated_at = now() where id = p_account_id;
  perform public.business_audit('ads.account_linked', p_org_id, 'ad_account', p_account_id, jsonb_build_object('name', v_account.name));
  perform public.ads_audit('account.organization_linked', p_account_id, 'organization', p_org_id, '{}'::jsonb, 'advertiser');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_ads_link_account(uuid, uuid) from public, anon;
grant execute on function public.business_ads_link_account(uuid, uuid) to authenticated;

/** Unlinks: the account's Ads OWNER, or the organization's OWNER. Ads access is untouched either way. */
create or replace function public.business_ads_unlink_account(p_org_id uuid, p_account_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_ads_require(p_org_id, 'ads.link');
  v_account public.ad_accounts%rowtype;
begin
  select * into v_account from public.ad_accounts a where a.id = p_account_id and a.organization_id = p_org_id for update;
  if v_account.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_role <> 'OWNER' and public.ads_member_role(p_account_id) is distinct from 'OWNER' then
    raise exception 'business: only the organization owner or the account owner can unlink it' using errcode = '42501';
  end if;
  update public.ad_accounts set organization_id = null, updated_at = now() where id = p_account_id;
  perform public.business_audit('ads.account_unlinked', p_org_id, 'ad_account', p_account_id, jsonb_build_object('name', v_account.name));
  perform public.ads_audit('account.organization_unlinked', p_account_id, 'organization', p_org_id, '{}'::jsonb, 'advertiser');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_ads_unlink_account(uuid, uuid) from public, anon;
grant execute on function public.business_ads_unlink_account(uuid, uuid) to authenticated;

/**
 * For a recruiter's "Promote with HIMMIH Ads": the organization's advertiser accounts on which the
 * CALLER can already write campaigns in Ads. Nothing here grants access; it only lists it.
 */
create or replace function public.business_ads_promote_targets(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'talent.manage');
  if not (public.business_flag('business.adsIntegration.enabled') or public.business_is_staff()) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by a.name)
    from public.ad_accounts a
    join public.ad_account_members m on m.ad_account_id = a.id and m.user_id = auth.uid()
    where a.organization_id = p_org_id and a.status = 'active'
      and public.ads_role_allows(m.role, 'campaigns.write')), '[]'::jsonb);
end;
$$;

revoke all on function public.business_ads_promote_targets(uuid) from public, anon;
grant execute on function public.business_ads_promote_targets(uuid) to authenticated;

/**
 * Ads side (ads.immitrip.com): the public facts of a Talent job to prefill a recruitment campaign.
 * Every link of the chain is checked here; nothing about candidates is ever returned.
 */
create or replace function public.ads_talent_job_reference(p_account_id uuid, p_job_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_job public.talent_jobs%rowtype;
  v_org_id uuid;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select a.organization_id into v_org_id from public.ad_accounts a where a.id = p_account_id;
  select * into v_job from public.talent_jobs j where j.id = p_job_id;
  if v_org_id is null or v_job.id is null or v_job.organization_id <> v_org_id
     or public.business_member_role(v_org_id) is null
     or not public.talent_job_publicly_open(v_job.organization_id, v_job.status, v_job.closes_at) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', v_job.id, 'title', v_job.title, 'city', v_job.city, 'country_code', v_job.country_code,
    'organization', (select o.name from public.organizations o where o.id = v_org_id),
    'path', '/jobs/' || v_job.id::text
  );
end;
$$;

revoke all on function public.ads_talent_job_reference(uuid, uuid) from public, anon;
grant execute on function public.ads_talent_job_reference(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. HIMMIH Partners V1: tables
-- ---------------------------------------------------------------------------

create table if not exists public.partner_profiles (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  partner_type text not null check (partner_type in ('provider', 'reseller', 'platform')),
  offering_name text not null check (char_length(btrim(offering_name)) between 2 and 120),
  category text not null check (category in (
    'travel_agency', 'hotel', 'airline', 'transport', 'insurance', 'esim', 'education', 'relocation',
    'immigration_services', 'legal', 'financial', 'recruitment', 'other')),
  country_codes text[] not null check (cardinality(country_codes) between 1 and 60),
  website_url text check (website_url is null or (char_length(website_url) <= 300 and website_url ~ '^https://[^/?#@\s]+\.[^/?#@\s]+')),
  commercial_model text not null check (commercial_model in (
    'commission_sale', 'commission_lead', 'commission_booking', 'revenue_share', 'api_integration', 'member_offer')),
  status text not null default 'PENDING_REVIEW' check (status in ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED')),
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists partner_profiles_pending_idx on public.partner_profiles (submitted_at) where status = 'PENDING_REVIEW';

create table if not exists public.partner_offers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.partner_profiles(organization_id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 3 and 120),
  category text not null check (category in (
    'travel_agency', 'hotel', 'airline', 'transport', 'insurance', 'esim', 'education', 'relocation',
    'immigration_services', 'legal', 'financial', 'recruitment', 'other')),
  description text not null check (char_length(btrim(description)) between 10 and 500),
  price_cents bigint check (price_cents is null or price_cents between 0 and 100000000),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  discount_text text check (discount_text is null or char_length(discount_text) <= 60),
  country_codes text[] not null default '{}' check (cardinality(country_codes) <= 60),
  destination_url text check (destination_url is null or (char_length(destination_url) <= 500 and destination_url ~ '^https://[^/?#@\s]+\.[^/?#@\s]+')),
  image_url text check (image_url is null or image_url ~ '^/media/partner-offers/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  expires_at timestamptz,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'PAUSED')),
  -- Set when staff approve; cleared by any edit, so "resume" can only bring back reviewed content.
  approved_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  created_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (price_cents is null or currency is not null)
);

create index if not exists partner_offers_org_idx on public.partner_offers (organization_id, updated_at desc);
create index if not exists partner_offers_pending_idx on public.partner_offers (submitted_at) where status = 'PENDING_REVIEW';

alter table public.partner_profiles enable row level security;
alter table public.partner_offers enable row level security;
revoke all on public.partner_profiles, public.partner_offers from anon, authenticated;
grant select, insert, update, delete on public.partner_profiles, public.partner_offers to service_role;

-- ---------------------------------------------------------------------------
-- 3. HIMMIH Partners V1: organization API
-- ---------------------------------------------------------------------------

create or replace function public.business_partners_require(p_org_id uuid, p_perm text)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, p_perm);
begin
  if not (public.business_flag('business.partners.enabled') or public.business_is_staff()) then
    raise exception 'business: HIMMIH Partners is not open yet' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.business_partners_require(uuid, text) from public, anon, authenticated;

create or replace function public.partner_codes(p_value jsonb, p_min integer, p_max integer)
returns text[] language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text[];
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    v := '{}';
  elsif jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > p_max then
    raise exception 'business: choose countries from the list' using errcode = '22023';
  else
    select coalesce(array_agg(distinct x order by x), '{}') into v from jsonb_array_elements_text(p_value) x;
  end if;
  if cardinality(v) < p_min or exists (select 1 from unnest(v) c where c !~ '^[A-Z]{2}$') then
    raise exception 'business: choose countries from the list' using errcode = '22023';
  end if;
  return v;
end;
$$;

revoke all on function public.partner_codes(jsonb, integer, integer) from public, anon, authenticated;

create or replace function public.partner_text(p_value jsonb, p_min integer, p_max integer, p_message text)
returns text language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text;
begin
  if p_value is not null and jsonb_typeof(p_value) not in ('string', 'null') then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  v := nullif(btrim(coalesce(p_value #>> '{}', '')), '');
  if (v is null and p_min > 0) or (v is not null and char_length(v) not between greatest(p_min, 1) and p_max) then
    raise exception '%', 'business: ' || p_message using errcode = '22023';
  end if;
  return v;
end;
$$;

revoke all on function public.partner_text(jsonb, integer, integer, text) from public, anon, authenticated;

create or replace function public.partner_offer_json(o public.partner_offers)
returns jsonb language sql stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', o.id, 'name', o.name, 'category', o.category, 'description', o.description,
    'price_cents', o.price_cents, 'currency', o.currency, 'discount_text', o.discount_text,
    'country_codes', to_jsonb(o.country_codes), 'destination_url', o.destination_url, 'image_url', o.image_url,
    'expires_at', o.expires_at, 'status', o.status, 'approved', o.approved_at is not null,
    'expired', o.expires_at is not null and o.expires_at <= now(),
    'review_note', o.review_note, 'submitted_at', o.submitted_at, 'reviewed_at', o.reviewed_at, 'updated_at', o.updated_at);
$$;

revoke all on function public.partner_offer_json(public.partner_offers) from public, anon, authenticated;

/** Partners home: the application (if any), offer counts, and whether the organization may apply. */
create or replace function public.business_partner_overview(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  p public.partner_profiles%rowtype;
begin
  perform public.business_partners_require(p_org_id, 'partners.read');
  select * into p from public.partner_profiles where organization_id = p_org_id;
  return jsonb_build_object(
    'verified', (select o.verification_status = 'VERIFIED' from public.organizations o where o.id = p_org_id),
    'profile', case when p.organization_id is null then null else jsonb_build_object(
      'partner_type', p.partner_type, 'offering_name', p.offering_name, 'category', p.category,
      'country_codes', to_jsonb(p.country_codes), 'website_url', p.website_url, 'commercial_model', p.commercial_model,
      'status', p.status, 'review_note', p.review_note, 'submitted_at', p.submitted_at, 'reviewed_at', p.reviewed_at) end,
    'offers', jsonb_build_object(
      'total', (select count(*) from public.partner_offers o where o.organization_id = p_org_id),
      'live', (select count(*) from public.partner_offers o where o.organization_id = p_org_id and o.status = 'APPROVED'
                 and (o.expires_at is null or o.expires_at > now())),
      'pending', (select count(*) from public.partner_offers o where o.organization_id = p_org_id and o.status = 'PENDING_REVIEW'))
  );
end;
$$;

revoke all on function public.business_partner_overview(uuid) from public, anon;
grant execute on function public.business_partner_overview(uuid) to authenticated;

/** The short activation form. Verified organizations only; a rejected application may be resent. */
create or replace function public.business_partner_apply(p_org_id uuid, p_profile jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.partner_profiles%rowtype;
  v_type text := p_profile ->> 'partner_type';
  v_category text := p_profile ->> 'category';
  v_model text := p_profile ->> 'commercial_model';
  v_name text;
  v_site text;
  v_countries text[];
begin
  perform public.business_partners_require(p_org_id, 'partners.manage');
  if p_profile is null or jsonb_typeof(p_profile) <> 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  if (select o.verification_status from public.organizations o where o.id = p_org_id) <> 'VERIFIED' then
    raise exception 'business: verify your organization before applying to HIMMIH Partners' using errcode = '42501';
  end if;
  if v_type is null or v_type not in ('provider', 'reseller', 'platform') then
    raise exception 'business: choose a partner type' using errcode = '22023';
  end if;
  if v_category is null or v_category not in ('travel_agency', 'hotel', 'airline', 'transport', 'insurance', 'esim', 'education',
                                               'relocation', 'immigration_services', 'legal', 'financial', 'recruitment', 'other') then
    raise exception 'business: choose a category' using errcode = '22023';
  end if;
  if v_model is null or v_model not in ('commission_sale', 'commission_lead', 'commission_booking', 'revenue_share', 'api_integration', 'member_offer') then
    raise exception 'business: choose a commercial model' using errcode = '22023';
  end if;
  v_name := public.partner_text(p_profile -> 'offering_name', 2, 120, 'the service name must be 2 to 120 characters');
  v_site := public.partner_text(p_profile -> 'website_url', 0, 300, 'the website must be an https:// address');
  if v_site is not null and v_site !~ '^https://[^/?#@\s]+\.[^/?#@\s]+' then
    raise exception 'business: the website must be an https:// address' using errcode = '22023';
  end if;
  v_countries := public.partner_codes(p_profile -> 'country_codes', 1, 60);

  select * into v_existing from public.partner_profiles where organization_id = p_org_id for update;
  if v_existing.status in ('APPROVED', 'SUSPENDED') then
    raise exception 'business: this partnership is already reviewed; contact HIMMIH to change it' using errcode = '42501';
  end if;

  insert into public.partner_profiles (organization_id, partner_type, offering_name, category, country_codes, website_url,
                                       commercial_model, status, review_note, submitted_by, submitted_at, reviewed_by, reviewed_at)
  values (p_org_id, v_type, v_name, v_category, v_countries, v_site, v_model, 'PENDING_REVIEW', null, auth.uid(), now(), null, null)
  on conflict (organization_id) do update set
    partner_type = excluded.partner_type, offering_name = excluded.offering_name, category = excluded.category,
    country_codes = excluded.country_codes, website_url = excluded.website_url, commercial_model = excluded.commercial_model,
    status = 'PENDING_REVIEW', review_note = null, submitted_by = excluded.submitted_by, submitted_at = now(),
    reviewed_by = null, reviewed_at = null, updated_at = now();
  perform public.business_audit('partners.applied', p_org_id, 'organization', p_org_id, jsonb_build_object('category', v_category));
  return jsonb_build_object('status', 'PENDING_REVIEW');
end;
$$;

revoke all on function public.business_partner_apply(uuid, jsonb) from public, anon;
grant execute on function public.business_partner_apply(uuid, jsonb) to authenticated;

create or replace function public.business_partner_list_offers(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_partners_require(p_org_id, 'partners.read');
  return coalesce((select jsonb_agg(public.partner_offer_json(o) order by o.updated_at desc)
                   from public.partner_offers o where o.organization_id = p_org_id), '[]'::jsonb);
end;
$$;

revoke all on function public.business_partner_list_offers(uuid) from public, anon;
grant execute on function public.business_partner_list_offers(uuid) to authenticated;

/**
 * Creates or edits an offer (approved partners only). Every save takes the offer out of
 * publication: p_submit sends it for review, otherwise it stays a draft.
 */
create or replace function public.business_partner_save_offer(p_org_id uuid, p_offer_id uuid, p_offer jsonb, p_submit boolean default false)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_offer public.partner_offers%rowtype;
  v_category text := p_offer ->> 'category';
  v_name text;
  v_description text;
  v_discount text;
  v_url text;
  v_image text;
  v_currency text;
  v_price bigint;
  v_expires timestamptz;
  v_countries text[];
  v_status text := case when coalesce(p_submit, false) then 'PENDING_REVIEW' else 'DRAFT' end;
begin
  perform public.business_partners_require(p_org_id, 'partners.manage');
  if (select p.status from public.partner_profiles p where p.organization_id = p_org_id) is distinct from 'APPROVED' then
    raise exception 'business: offers open once HIMMIH approves your partnership' using errcode = '42501';
  end if;
  if p_offer is null or jsonb_typeof(p_offer) <> 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  if v_category is null or v_category not in ('travel_agency', 'hotel', 'airline', 'transport', 'insurance', 'esim', 'education',
                                               'relocation', 'immigration_services', 'legal', 'financial', 'recruitment', 'other') then
    raise exception 'business: choose a category' using errcode = '22023';
  end if;
  v_name := public.partner_text(p_offer -> 'name', 3, 120, 'the offer name must be 3 to 120 characters');
  v_description := public.partner_text(p_offer -> 'description', 10, 500, 'the description must be 10 to 500 characters');
  v_discount := public.partner_text(p_offer -> 'discount_text', 0, 60, 'the member discount must be 60 characters or fewer');
  v_url := public.partner_text(p_offer -> 'destination_url', 0, 500, 'the link must be an https:// address');
  if v_url is not null and v_url !~ '^https://[^/?#@\s]+\.[^/?#@\s]+' then
    raise exception 'business: the link must be an https:// address' using errcode = '22023';
  end if;
  v_image := public.partner_text(p_offer -> 'image_url', 0, 200, 'upload the image again');
  -- An image must be one uploaded for THIS organization (worker /api/biz/partners/image).
  if v_image is not null and v_image !~ ('^/media/partner-offers/' || p_org_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
    raise exception 'business: upload the image again' using errcode = '22023';
  end if;
  begin
    v_price := case when jsonb_typeof(p_offer -> 'price_cents') = 'number' then (p_offer ->> 'price_cents')::numeric::bigint end;
    v_expires := nullif(p_offer ->> 'expires_at', '')::timestamptz;
  exception when others then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end;
  v_currency := nullif(upper(btrim(coalesce(p_offer ->> 'currency', ''))), '');
  if v_price is not null and (v_price < 0 or v_price > 100000000 or v_currency is null or v_currency !~ '^[A-Z]{3}$') then
    raise exception 'business: check the price and currency' using errcode = '22023';
  end if;
  if v_expires is not null and (v_expires <= now() or v_expires > now() + interval '2 years') then
    raise exception 'business: choose an expiry date in the next two years' using errcode = '22023';
  end if;
  v_countries := public.partner_codes(p_offer -> 'country_codes', 0, 60);

  if p_offer_id is null then
    if (select count(*) from public.partner_offers o where o.organization_id = p_org_id) >= 50 then
      raise exception 'business: this organization has reached its limit of offers' using errcode = '54000';
    end if;
    insert into public.partner_offers (organization_id, name, category, description, price_cents, currency, discount_text,
                                       country_codes, destination_url, image_url, expires_at, status, created_by, submitted_at)
    values (p_org_id, v_name, v_category, v_description, v_price, case when v_price is null then null else v_currency end, v_discount,
            v_countries, v_url, v_image, v_expires, v_status, auth.uid(), case when v_status = 'PENDING_REVIEW' then now() end)
    returning * into v_offer;
    perform public.business_audit('partners.offer_created', p_org_id, 'partner_offer', v_offer.id, jsonb_build_object('status', v_status));
  else
    select * into v_offer from public.partner_offers o where o.id = p_offer_id and o.organization_id = p_org_id for update;
    if v_offer.id is null then
      raise exception 'business: not found' using errcode = 'P0002';
    end if;
    update public.partner_offers set
      name = v_name, category = v_category, description = v_description, price_cents = v_price,
      currency = case when v_price is null then null else v_currency end, discount_text = v_discount, country_codes = v_countries,
      destination_url = v_url, image_url = v_image, expires_at = v_expires, status = v_status, approved_at = null,
      review_note = null, submitted_at = case when v_status = 'PENDING_REVIEW' then now() else null end,
      reviewed_by = null, reviewed_at = null, updated_at = now()
    where id = v_offer.id
    returning * into v_offer;
    perform public.business_audit('partners.offer_updated', p_org_id, 'partner_offer', v_offer.id, jsonb_build_object('status', v_status));
  end if;
  return public.partner_offer_json(v_offer);
end;
$$;

revoke all on function public.business_partner_save_offer(uuid, uuid, jsonb, boolean) from public, anon;
grant execute on function public.business_partner_save_offer(uuid, uuid, jsonb, boolean) to authenticated;

/** pause (APPROVED → PAUSED), resume (PAUSED → APPROVED, reviewed content only) or delete. */
create or replace function public.business_partner_offer_action(p_org_id uuid, p_offer_id uuid, p_action text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_offer public.partner_offers%rowtype;
begin
  perform public.business_partners_require(p_org_id, 'partners.manage');
  select * into v_offer from public.partner_offers o where o.id = p_offer_id and o.organization_id = p_org_id for update;
  if v_offer.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if p_action = 'pause' and v_offer.status = 'APPROVED' then
    update public.partner_offers set status = 'PAUSED', updated_at = now() where id = v_offer.id;
  elsif p_action = 'resume' and v_offer.status = 'PAUSED' and v_offer.approved_at is not null
        and (select p.status from public.partner_profiles p where p.organization_id = p_org_id) = 'APPROVED' then
    update public.partner_offers set status = 'APPROVED', updated_at = now() where id = v_offer.id;
  elsif p_action = 'delete' then
    delete from public.partner_offers where id = v_offer.id;
  else
    raise exception 'business: this offer cannot change to that status' using errcode = '22023';
  end if;
  perform public.business_audit(case p_action when 'pause' then 'partners.offer_paused' when 'resume' then 'partners.offer_resumed'
                                else 'partners.offer_deleted' end, p_org_id, 'partner_offer', v_offer.id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_partner_offer_action(uuid, uuid, text) from public, anon;
grant execute on function public.business_partner_offer_action(uuid, uuid, text) to authenticated;

/** For the Worker's image upload: may the caller add images to this organization's offers? */
create or replace function public.business_partner_can_upload(p_org_id uuid)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_partners_require(p_org_id, 'partners.manage');
  if (select p.status from public.partner_profiles p where p.organization_id = p_org_id) is distinct from 'APPROVED' then
    raise exception 'business: offers open once HIMMIH approves your partnership' using errcode = '42501';
  end if;
  return true;
end;
$$;

revoke all on function public.business_partner_can_upload(uuid) from public, anon;
grant execute on function public.business_partner_can_upload(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. HIMMIH staff review
-- ---------------------------------------------------------------------------

create or replace function public.business_admin_partner_queue()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require_staff();
  return jsonb_build_object(
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object(
        'organization_id', p.organization_id, 'organization', o.name, 'verification_status', o.verification_status,
        'partner_type', p.partner_type, 'offering_name', p.offering_name, 'category', p.category,
        'country_codes', to_jsonb(p.country_codes), 'website_url', p.website_url, 'commercial_model', p.commercial_model,
        'submitted_at', p.submitted_at) order by p.submitted_at)
      from public.partner_profiles p join public.organizations o on o.id = p.organization_id
      where p.status = 'PENDING_REVIEW'), '[]'::jsonb),
    'offers', coalesce((
      select jsonb_agg(public.partner_offer_json(f) || jsonb_build_object('organization_id', f.organization_id, 'organization', o.name)
             order by f.submitted_at)
      from public.partner_offers f join public.organizations o on o.id = f.organization_id
      where f.status = 'PENDING_REVIEW'), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_admin_partner_queue() from public, anon;
grant execute on function public.business_admin_partner_queue() to authenticated;

create or replace function public.business_admin_review_partner(p_org_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_profile public.partner_profiles%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.business_require_staff();
  if p_decision not in ('APPROVED', 'REJECTED', 'SUSPENDED') then
    raise exception 'business: invalid status' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'business: the note must be 1000 characters or fewer' using errcode = '22023';
  end if;
  if p_decision in ('REJECTED', 'SUSPENDED') and v_note is null then
    raise exception 'business: give a reason of 3 to 500 characters' using errcode = '22023';
  end if;
  select * into v_profile from public.partner_profiles where organization_id = p_org_id for update;
  if v_profile.organization_id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  update public.partner_profiles set status = p_decision, review_note = v_note, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where organization_id = p_org_id;
  -- A suspended partner's offers leave publication with it.
  if p_decision = 'SUSPENDED' then
    update public.partner_offers set status = 'PAUSED', updated_at = now() where organization_id = p_org_id and status = 'APPROVED';
  end if;
  perform public.business_audit('partners.reviewed', p_org_id, 'organization', p_org_id, jsonb_build_object('decision', p_decision), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_admin_review_partner(uuid, text, text) from public, anon;
grant execute on function public.business_admin_review_partner(uuid, text, text) to authenticated;

create or replace function public.business_admin_review_offer(p_offer_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_offer public.partner_offers%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.business_require_staff();
  if p_decision not in ('APPROVED', 'REJECTED') then
    raise exception 'business: invalid status' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'business: the note must be 1000 characters or fewer' using errcode = '22023';
  end if;
  if p_decision = 'REJECTED' and v_note is null then
    raise exception 'business: give a reason of 3 to 500 characters' using errcode = '22023';
  end if;
  select * into v_offer from public.partner_offers where id = p_offer_id for update;
  if v_offer.id is null or v_offer.status <> 'PENDING_REVIEW' then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  update public.partner_offers set status = p_decision, review_note = v_note, reviewed_by = auth.uid(), reviewed_at = now(),
    approved_at = case when p_decision = 'APPROVED' then now() end, updated_at = now()
  where id = p_offer_id;
  perform public.business_audit('partners.offer_reviewed', v_offer.organization_id, 'partner_offer', p_offer_id,
                                jsonb_build_object('decision', p_decision), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_admin_review_offer(uuid, text, text) from public, anon;
grant execute on function public.business_admin_review_offer(uuid, text, text) to authenticated;

NOTIFY pgrst, 'reload schema';
