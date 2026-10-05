-- HIMMIH Business — verification review page, creation location, policies, account preferences.
--
-- 1. Policies staff can adjust (business_settings, changed only through
--    business_admin_update_setting, audited): GPS location required to create an organization,
--    organizations per account, registration number / website required to ask for verification.
-- 2. organization_creation_locations: where an organization was created — the device's GPS fix
--    (latitude, longitude, accuracy, time of the fix) and the country/city the HIMMIH gateway saw
--    the request come from. Fail-closed under RLS, no client grants: only HIMMIH staff read it,
--    through business_admin_verification_detail, and every read is audited.
-- 3. business_create_organization gains the location parameters (all default null, so the editor
--    still deployed keeps working); the location is required once the policy is switched on.
-- 4. business_admin_verification_detail: one verification request with everything a reviewer
--    needs — organization, tax ID, linked HIMMIH page, the creating account, members, location
--    and earlier requests.
-- 5. Website addresses must have a real host ("https://:example.com" was accepted before).
-- 6. Account preferences: business_bootstrap returns the account's theme and language
--    (profiles.theme / profiles.preferred_language, the same columns immitrip.com uses), and
--    business_set_preferences saves a change made in Business back to the account.
-- Nothing existing is deleted; no row is changed.

-- ---------------------------------------------------------------------------
-- 1. Policies
-- ---------------------------------------------------------------------------
insert into public.business_settings (key, value, is_public, description) values
  ('business.organizations.requireLocation', 'false', true,
   'Creating an organization requires the creator''s current location (GPS). Seen only by HIMMIH staff.'),
  ('business.organizations.maxPerAccount', '5', false,
   'Most organizations one account may create (closed ones do not count). 1 to 50.'),
  ('business.verification.requireRegistrationNumber', 'false', true,
   'A verification request must include the company registration number.'),
  ('business.verification.requireWebsite', 'false', true,
   'A verification request must include the organization''s https:// website.')
on conflict (key) do nothing;

create or replace function public.business_setting_int(p_key text, p_default integer, p_min integer, p_max integer)
returns integer language sql stable security definer
set search_path = pg_catalog, public
as $$
  select least(greatest(coalesce(
    (select case when jsonb_typeof(s.value) = 'number' then (s.value #>> '{}')::numeric::integer end
       from public.business_settings s where s.key = p_key),
    p_default), p_min), p_max);
$$;

revoke all on function public.business_setting_int(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.business_setting_int(text, integer, integer, integer) to service_role;

-- A numeric policy keeps a sensible range whoever changes it.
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
  if p_key = 'business.organizations.maxPerAccount'
     and ((p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric) or (p_value #>> '{}')::numeric not between 1 and 50) then
    raise exception 'business: choose a whole number from 1 to 50' using errcode = '22023';
  end if;
  update public.business_settings set value = p_value, updated_by = auth.uid(), updated_at = now() where key = p_key;
  perform public.business_audit('setting.updated', null, 'business_setting', null,
    jsonb_build_object('key', p_key, 'from', v_old, 'to', p_value), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_admin_update_setting(text, jsonb) from public, anon;
grant execute on function public.business_admin_update_setting(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Website addresses: https:// and a real host name
-- ---------------------------------------------------------------------------
create or replace function public.business_website_valid(p_url text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select p_url is not null and char_length(p_url) <= 300
     and p_url ~ '^https://[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$';
$$;

revoke all on function public.business_website_valid(text) from public, anon, authenticated;
grant execute on function public.business_website_valid(text) to service_role;

create or replace function public.business_validate_profile(
  p_name text, p_org_type text, p_industry text, p_size_band text, p_city text, p_website_url text, p_description text
)
returns void language plpgsql immutable
set search_path = pg_catalog, public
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
  if p_website_url is not null and btrim(p_website_url) <> '' and not public.business_website_valid(btrim(p_website_url)) then
    raise exception 'business: the website must be an https:// address' using errcode = '22023';
  end if;
  if p_description is not null and char_length(p_description) > 2000 then
    raise exception 'business: the description must be 2000 characters or fewer' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.business_validate_profile(text, text, text, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Where an organization was created
-- ---------------------------------------------------------------------------
create table if not exists public.organization_creation_locations (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision check (accuracy_m is null or accuracy_m between 0 and 1000000),
  located_at timestamptz,
  network_country text check (network_country is null or network_country ~ '^[A-Z]{2}$'),
  network_city text check (network_city is null or char_length(network_city) <= 120),
  recorded_by uuid references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now()
);

alter table public.organization_creation_locations enable row level security;
revoke all on public.organization_creation_locations from public, anon, authenticated;
grant select, insert, update, delete on public.organization_creation_locations to service_role;

-- ---------------------------------------------------------------------------
-- 3. Creating an organization, with its location
-- ---------------------------------------------------------------------------
drop function if exists public.business_create_organization(text, text, text, text, text, text, text, text, text, text);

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
  p_description text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null,
  p_located_at timestamptz default null,
  p_network_country text default null,
  p_network_city text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_tax text;
  v_has_location boolean := p_latitude is not null and p_longitude is not null;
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

  -- Location: a fix from this device, taken just now.
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'business: share your current location to create an organization' using errcode = '22023';
  end if;
  if not v_has_location and public.business_flag('business.organizations.requireLocation') then
    raise exception 'business: share your current location to create an organization' using errcode = '22023';
  end if;
  if v_has_location then
    if p_latitude not between -90 and 90 or p_longitude not between -180 and 180
       or p_latitude <> p_latitude or p_longitude <> p_longitude
       or (p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 1000000 or p_accuracy_m <> p_accuracy_m)) then
      raise exception 'business: share your current location to create an organization' using errcode = '22023';
    end if;
    if p_located_at is null or p_located_at < now() - interval '15 minutes' or p_located_at > now() + interval '5 minutes' then
      raise exception 'business: the location is out of date; share it again' using errcode = '22023';
    end if;
  end if;

  if (select count(*) from public.organizations o where o.created_by = v_uid and o.status <> 'closed')
     >= public.business_setting_int('business.organizations.maxPerAccount', 5, 1, 50) then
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

  if v_has_location then
    insert into public.organization_creation_locations
      (organization_id, latitude, longitude, accuracy_m, located_at, network_country, network_city, recorded_by)
    values (v_id, round(p_latitude::numeric, 6)::double precision, round(p_longitude::numeric, 6)::double precision,
            round(p_accuracy_m::numeric, 1)::double precision, p_located_at,
            case when p_network_country ~ '^[A-Z]{2}$' then p_network_country end,
            nullif(left(btrim(coalesce(p_network_city, '')), 120), ''), v_uid);
  end if;

  -- The audit entry never carries the tax ID or the coordinates.
  perform public.business_audit('organization.created', v_id, 'organization', v_id,
    jsonb_build_object('org_type', p_org_type, 'country_code', p_country_code, 'location_recorded', v_has_location));
  return jsonb_build_object('id', v_id);
exception
  when unique_violation then
    raise exception 'business: an organization with this tax ID is already on HIMMIH Business; ask its administrators to invite you' using errcode = '23505';
end;
$$;

revoke all on function public.business_create_organization(text, text, text, text, text, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz, text, text) from public, anon;
grant execute on function public.business_create_organization(text, text, text, text, text, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Verification requests follow the verification policies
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
  if btrim(coalesce(p_registration_number, '')) = '' and public.business_flag('business.verification.requireRegistrationNumber') then
    raise exception 'business: enter the company registration number' using errcode = '22023';
  end if;
  if p_website_url is not null and btrim(p_website_url) <> '' and not public.business_website_valid(btrim(p_website_url)) then
    raise exception 'business: the website must be an https:// address' using errcode = '22023';
  end if;
  if btrim(coalesce(p_website_url, '')) = '' and public.business_flag('business.verification.requireWebsite') then
    raise exception 'business: enter the website of the organization' using errcode = '22023';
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

-- ---------------------------------------------------------------------------
-- 4. One verification request, in full, for HIMMIH staff
-- ---------------------------------------------------------------------------
create or replace function public.business_admin_verification_detail(p_verification_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_ver public.organization_verifications%rowtype;
  v_org public.organizations%rowtype;
  v_result jsonb;
begin
  perform public.business_require_staff(false);
  select * into v_ver from public.organization_verifications v where v.id = p_verification_id;
  if v_ver.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  select * into v_org from public.organizations o where o.id = v_ver.organization_id;

  v_result := jsonb_build_object(
    'verification', jsonb_build_object(
      'id', v_ver.id, 'status', v_ver.status, 'legal_name', v_ver.legal_name,
      'registration_number', v_ver.registration_number, 'website_url', v_ver.website_url,
      'country_code', v_ver.country_code, 'created_at', v_ver.created_at, 'reviewed_at', v_ver.reviewed_at,
      'review_note', v_ver.review_note,
      'submitted_by', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url)
                         from public.profiles p where p.id = v_ver.submitted_by),
      'reviewed_by', (select p.full_name from public.profiles p where p.id = v_ver.reviewed_by)
    ),
    'organization', jsonb_build_object(
      'id', v_org.id, 'name', v_org.name, 'legal_name', v_org.legal_name, 'org_type', v_org.org_type,
      'industry', v_org.industry, 'size_band', v_org.size_band, 'country_code', v_org.country_code,
      'city', v_org.city, 'website_url', v_org.website_url, 'description', v_org.description,
      'status', v_org.status, 'verification_status', v_org.verification_status,
      'created_at', v_org.created_at, 'updated_at', v_org.updated_at,
      'tax_id', (select jsonb_build_object('country_code', t.country_code, 'tax_id', t.tax_id)
                   from public.organization_tax_ids t where t.organization_id = v_org.id),
      'page', (select jsonb_build_object('id', b.id, 'name', coalesce(b.business_name, b.name), 'logo_url', b.logo_url)
                 from public.business_profiles b where b.id = v_org.business_page_id),
      'members_count', (select count(*) from public.organization_members m where m.organization_id = v_org.id),
      'members', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'full_name', p.full_name, 'username', p.username,
                                            'avatar_url', p.avatar_url, 'role', m.role, 'created_at', m.created_at)
                         order by m.created_at)
        from (select * from public.organization_members m where m.organization_id = v_org.id order by m.created_at limit 50) m
        left join public.profiles p on p.id = m.user_id
      ), '[]'::jsonb)
    ),
    'creator', (
      select jsonb_build_object(
        'id', u.id, 'email', u.email, 'account_created_at', u.created_at,
        'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
        'country', p.country, 'city', p.current_city,
        'blocked', public.business_account_blocked(u.id),
        'organizations_created', (select count(*) from public.organizations o where o.created_by = u.id)
      )
      from auth.users u left join public.profiles p on p.id = u.id
      where u.id = v_org.created_by
    ),
    'location', (
      select jsonb_build_object('latitude', l.latitude, 'longitude', l.longitude, 'accuracy_m', l.accuracy_m,
                                'located_at', l.located_at, 'network_country', l.network_country,
                                'network_city', l.network_city, 'recorded_at', l.recorded_at)
      from public.organization_creation_locations l where l.organization_id = v_org.id
    ),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'status', h.status, 'created_at', h.created_at,
                                          'reviewed_at', h.reviewed_at, 'review_note', h.review_note)
                       order by h.created_at desc)
      from (select * from public.organization_verifications h
             where h.organization_id = v_org.id and h.id <> v_ver.id
             order by h.created_at desc limit 20) h
    ), '[]'::jsonb)
  );
  perform public.business_audit('staff.verification_viewed', v_org.id, 'organization_verification', v_ver.id, '{}'::jsonb, 'staff');
  return v_result;
end;
$$;

revoke all on function public.business_admin_verification_detail(uuid) from public, anon;
grant execute on function public.business_admin_verification_detail(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The account's theme and language
-- ---------------------------------------------------------------------------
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
    'preferences', (
      select jsonb_build_object(
        'theme', case when p.theme in ('dark', 'light') then p.theme end,
        'language', case when p.preferred_language in ('en', 'pt', 'es', 'fr') then p.preferred_language end)
      from public.profiles p where p.id = v_uid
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

/** Saves a theme or language picked in Business to the caller's own HIMMIH account. */
create or replace function public.business_set_preferences(p_theme text default null, p_language text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if (p_theme is not null and p_theme not in ('dark', 'light'))
     or (p_language is not null and p_language not in ('en', 'pt', 'es', 'fr')) then
    raise exception 'business: invalid request' using errcode = '22023';
  end if;
  update public.profiles
     set theme = coalesce(p_theme, theme),
         preferred_language = coalesce(p_language, preferred_language)
   where id = v_uid;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_set_preferences(text, text) from public, anon;
grant execute on function public.business_set_preferences(text, text) to authenticated;

NOTIFY pgrst, 'reload schema';
