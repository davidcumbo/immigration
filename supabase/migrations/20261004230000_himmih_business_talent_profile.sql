-- HIMMIH Talent — Talent Profile ("Perfil Profissional"): a member's reusable, structured CV.
--
-- One profile per HIMMIH account (the same auth.users identity; no second login). Content is
-- STRUCTURED rows — never an image, a PDF or an HTML string — and CV templates only decide how
-- the same rows are presented (template_id + accent + photo shape + hidden sections).
--
-- Almost everything is optional: a profile row needs only its owner. Each list entry needs just
-- enough to mean something (an experience needs a title or a company, and so on).
--
-- Privacy:
--   * profile visibility: private | recruiters (default) | public (signed-in HIMMIH members with
--     the link; never anonymous, like the rest of HIMMIH since 20260827104755);
--   * phone, e-mail and address each have their own visibility: hidden (default) | recruiters |
--     public; references: hidden (default) | recruiters — third-party data is never public;
--   * nothing is copied from the social profile on the server: the editor offers the member's own
--     social fields as a starting point, and only what the member saves is stored here.
--
-- Recruiters see a profile only through the Business RPCs, and only:
--   * the snapshot taken when the candidate applied to THEIR organization's job (it never changes
--     afterwards, even if the profile does or is deleted), or
--   * the current version of an applicant's profile, if its visibility is recruiters/public.
-- Fields are filtered by audience INSIDE the database (talent_profile_json); no client decides.
--
-- Writes: one RPC, talent_profile_save, with optimistic concurrency (version). The editor sends
-- the header plus only the sections that changed; a stale write is refused, never merged blindly.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.talent_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'active' check (status in ('draft', 'active', 'hidden')),
  visibility text not null default 'recruiters' check (visibility in ('private', 'recruiters', 'public')),
  -- Header
  full_name text check (full_name is null or char_length(full_name) <= 120),
  headline text check (headline is null or char_length(headline) <= 100),
  summary text check (summary is null or char_length(summary) <= 2000),
  photo_source text not null default 'none' check (photo_source in ('none', 'himmih', 'upload')),
  photo_url text check (photo_url is null or photo_url ~ '^/media/talent-photos/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'),
  -- Contact (each with its own visibility)
  phone text check (phone is null or phone ~ '^\+?[0-9 ()./-]{5,30}$'),
  phone_visibility text not null default 'hidden' check (phone_visibility in ('hidden', 'recruiters', 'public')),
  professional_email text check (professional_email is null or (char_length(professional_email) <= 254 and professional_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')),
  email_visibility text not null default 'hidden' check (email_visibility in ('hidden', 'recruiters', 'public')),
  address text check (address is null or char_length(address) <= 200),
  address_visibility text not null default 'hidden' check (address_visibility in ('hidden', 'recruiters', 'public')),
  city text check (city is null or char_length(city) <= 120),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  linkedin_url text check (linkedin_url is null or (char_length(linkedin_url) <= 300 and linkedin_url ~* '^https://([a-z]{2,3}\.)?linkedin\.com/[^\s@]*$')),
  portfolio_url text check (portfolio_url is null or (char_length(portfolio_url) <= 300 and portfolio_url ~ '^https://[^/?#@\s]+\.[^/?#@\s]+')),
  driving_license text check (driving_license is null or char_length(driving_license) <= 40),
  -- International mobility
  target_country_codes text[] not null default '{}' check (cardinality(target_country_codes) <= 20),
  open_to_relocation boolean,
  remote_availability text check (remote_availability is null or remote_availability in ('onsite', 'hybrid', 'remote', 'any')),
  needs_visa_sponsorship boolean,
  work_authorization_country_codes text[] not null default '{}' check (cardinality(work_authorization_country_codes) <= 20),
  -- Additional information
  availability_date date,
  references_on_request boolean not null default false,
  references_visibility text not null default 'hidden' check (references_visibility in ('hidden', 'recruiters')),
  -- Presentation only
  template_id text not null default 'classic_sidebar' check (template_id in ('classic_sidebar', 'modern', 'minimal', 'executive')),
  accent text not null default 'blue' check (accent in ('blue', 'graphite', 'navy', 'teal')),
  photo_shape text not null default 'circle' check (photo_shape in ('circle', 'rounded', 'square')),
  hidden_sections text[] not null default '{}' check (hidden_sections <@ array[
    'summary', 'experience', 'education', 'certificates', 'skills', 'languages', 'mobility',
    'characteristics', 'interests', 'references', 'additional'
  ]::text[]),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prepared for recruiter search later (discoverable profiles by target country).
create index if not exists talent_profiles_discoverable_idx on public.talent_profiles using gin (target_country_codes)
  where visibility in ('recruiters', 'public') and status = 'active';

create table if not exists public.talent_profile_experiences (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  sort_order smallint not null default 0,
  job_title text check (job_title is null or char_length(job_title) <= 120),
  company text check (company is null or char_length(company) <= 120),
  city text check (city is null or char_length(city) <= 120),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  start_month smallint check (start_month is null or start_month between 1 and 12),
  start_year smallint check (start_year is null or start_year between 1950 and 2100),
  end_month smallint check (end_month is null or end_month between 1 and 12),
  end_year smallint check (end_year is null or end_year between 1950 and 2100),
  is_current boolean not null default false,
  description text check (description is null or char_length(description) <= 2000),
  achievements text check (achievements is null or char_length(achievements) <= 2000),
  check (coalesce(btrim(job_title), '') <> '' or coalesce(btrim(company), '') <> '')
);

create table if not exists public.talent_profile_education (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  sort_order smallint not null default 0,
  qualification text check (qualification is null or char_length(qualification) <= 150),
  field_of_study text check (field_of_study is null or char_length(field_of_study) <= 150),
  institution text check (institution is null or char_length(institution) <= 150),
  city text check (city is null or char_length(city) <= 120),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  start_month smallint check (start_month is null or start_month between 1 and 12),
  start_year smallint check (start_year is null or start_year between 1950 and 2100),
  end_month smallint check (end_month is null or end_month between 1 and 12),
  end_year smallint check (end_year is null or end_year between 1950 and 2100),
  is_current boolean not null default false,
  description text check (description is null or char_length(description) <= 1500),
  check (coalesce(btrim(qualification), '') <> '' or coalesce(btrim(institution), '') <> '')
);

create table if not exists public.talent_profile_certificates (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  sort_order smallint not null default 0,
  name text not null check (char_length(btrim(name)) between 1 and 150),
  issuer text check (issuer is null or char_length(issuer) <= 150),
  issue_month smallint check (issue_month is null or issue_month between 1 and 12),
  issue_year smallint check (issue_year is null or issue_year between 1950 and 2100),
  expires_month smallint check (expires_month is null or expires_month between 1 and 12),
  expires_year smallint check (expires_year is null or expires_year between 1950 and 2100),
  credential_id text check (credential_id is null or char_length(credential_id) <= 100),
  credential_url text check (credential_url is null or (char_length(credential_url) <= 500 and credential_url ~ '^https://[^/?#@\s]+\.[^/?#@\s]+')),
  description text check (description is null or char_length(description) <= 1000)
);

create table if not exists public.talent_profile_skills (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  sort_order smallint not null default 0,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- 1 beginner, 2 basic, 3 intermediate, 4 advanced, 5 expert. Templates choose how to draw it.
  level smallint check (level is null or level between 1 and 5)
);

create table if not exists public.talent_profile_languages (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  sort_order smallint not null default 0,
  language text not null check (char_length(btrim(language)) between 1 and 60),
  level text check (level is null or level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'NATIVE'))
);

create table if not exists public.talent_profile_tags (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  kind text not null check (kind in ('characteristic', 'interest')),
  sort_order smallint not null default 0,
  label text not null check (char_length(btrim(label)) between 1 and 40)
);

create table if not exists public.talent_profile_references (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  sort_order smallint not null default 0,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  position text check (position is null or char_length(position) <= 120),
  company text check (company is null or char_length(company) <= 120),
  phone text check (phone is null or phone ~ '^\+?[0-9 ()./-]{5,30}$'),
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')),
  note text check (note is null or char_length(note) <= 300)
);

create index if not exists talent_profile_experiences_idx on public.talent_profile_experiences (profile_id, sort_order);
create index if not exists talent_profile_education_idx on public.talent_profile_education (profile_id, sort_order);
create index if not exists talent_profile_certificates_idx on public.talent_profile_certificates (profile_id, sort_order);
create index if not exists talent_profile_skills_idx on public.talent_profile_skills (profile_id, sort_order);
create index if not exists talent_profile_languages_idx on public.talent_profile_languages (profile_id, sort_order);
create index if not exists talent_profile_tags_idx on public.talent_profile_tags (profile_id, kind, sort_order);
create index if not exists talent_profile_references_idx on public.talent_profile_references (profile_id, sort_order);

-- Created / visibility changed / deleted. Not every edit: the profile itself is the record.
create table if not exists public.talent_profile_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  kind text not null check (kind in ('CREATED', 'VISIBILITY_CHANGED', 'DELETED')),
  detail jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 1024),
  created_at timestamptz not null default now()
);

create index if not exists talent_profile_events_user_idx on public.talent_profile_events (user_id, id desc);

drop trigger if exists talent_profile_events_immutable on public.talent_profile_events;
create trigger talent_profile_events_immutable
  before update or delete on public.talent_profile_events
  for each row execute function public.business_guard_append_only();

-- The application snapshot: what the candidate sent, as recruiters saw it at that moment.
alter table public.talent_applications add column if not exists profile_snapshot jsonb
  check (profile_snapshot is null or octet_length(profile_snapshot::text) <= 200000);
alter table public.talent_applications add column if not exists profile_version integer;

-- ---------------------------------------------------------------------------
-- 2. RLS: the owner reads their own rows; nobody writes directly; recruiters go through RPCs
-- ---------------------------------------------------------------------------

alter table public.talent_profiles enable row level security;
alter table public.talent_profile_experiences enable row level security;
alter table public.talent_profile_education enable row level security;
alter table public.talent_profile_certificates enable row level security;
alter table public.talent_profile_skills enable row level security;
alter table public.talent_profile_languages enable row level security;
alter table public.talent_profile_tags enable row level security;
alter table public.talent_profile_references enable row level security;
alter table public.talent_profile_events enable row level security;

revoke all on public.talent_profiles, public.talent_profile_experiences, public.talent_profile_education,
              public.talent_profile_certificates, public.talent_profile_skills, public.talent_profile_languages,
              public.talent_profile_tags, public.talent_profile_references, public.talent_profile_events
  from anon, authenticated;
grant select on public.talent_profiles, public.talent_profile_experiences, public.talent_profile_education,
               public.talent_profile_certificates, public.talent_profile_skills, public.talent_profile_languages,
               public.talent_profile_tags, public.talent_profile_references, public.talent_profile_events
  to authenticated;
grant select, insert, update, delete on public.talent_profiles, public.talent_profile_experiences,
               public.talent_profile_education, public.talent_profile_certificates, public.talent_profile_skills,
               public.talent_profile_languages, public.talent_profile_tags, public.talent_profile_references
  to service_role;
grant select, insert on public.talent_profile_events to service_role;

create or replace function public.talent_profile_owned(p_profile_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.talent_profiles p where p.id = p_profile_id and p.user_id = auth.uid());
$$;

revoke all on function public.talent_profile_owned(uuid) from public, anon;
grant execute on function public.talent_profile_owned(uuid) to authenticated, service_role;

drop policy if exists talent_profiles_owner_read on public.talent_profiles;
create policy talent_profiles_owner_read on public.talent_profiles
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists talent_profile_events_owner_read on public.talent_profile_events;
create policy talent_profile_events_owner_read on public.talent_profile_events
  for select to authenticated using (user_id = (select auth.uid()));

do $$
declare
  t text;
begin
  foreach t in array array['talent_profile_experiences', 'talent_profile_education', 'talent_profile_certificates',
                           'talent_profile_skills', 'talent_profile_languages', 'talent_profile_tags', 'talent_profile_references'] loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.talent_profile_owned(profile_id)))',
                   t || '_owner_read', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. One JSON shape, filtered by audience in ONE place
-- ---------------------------------------------------------------------------

/**
 * The profile as one document. p_audience:
 *   'owner'      everything (the member's own editor and preview);
 *   'recruiter'  contact fields whose visibility is recruiters/public; references only if
 *                references_visibility = 'recruiters';
 *   'member'     contact fields whose visibility is public; never references.
 * The HIMMIH photo is resolved from the member's own avatar only when photo_source = 'himmih'.
 */
create or replace function public.talent_profile_json(p_profile_id uuid, p_audience text)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  p public.talent_profiles%rowtype;
  v_owner boolean := p_audience = 'owner';
  v_recruiter boolean := p_audience = 'recruiter';
  v_photo text;
  v_show_refs boolean;
begin
  if p_audience not in ('owner', 'recruiter', 'member') then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  select * into p from public.talent_profiles where id = p_profile_id;
  if p.id is null then
    return null;
  end if;
  v_photo := case p.photo_source
    when 'upload' then p.photo_url
    when 'himmih' then (select pr.avatar_url from public.profiles pr where pr.id = p.user_id)
    else null end;
  v_show_refs := v_owner or (v_recruiter and p.references_visibility = 'recruiters');

  return jsonb_build_object(
    'id', p.id, 'status', p.status, 'visibility', p.visibility, 'version', p.version, 'updated_at', p.updated_at,
    'full_name', p.full_name, 'headline', p.headline, 'summary', p.summary,
    'photo_source', p.photo_source, 'photo_url', case when v_owner then p.photo_url else null end, 'photo', v_photo,
    'phone', case when v_owner or (p.phone_visibility = 'public') or (v_recruiter and p.phone_visibility = 'recruiters') then p.phone end,
    'professional_email', case when v_owner or (p.email_visibility = 'public') or (v_recruiter and p.email_visibility = 'recruiters') then p.professional_email end,
    'address', case when v_owner or (p.address_visibility = 'public') or (v_recruiter and p.address_visibility = 'recruiters') then p.address end,
    'phone_visibility', case when v_owner then p.phone_visibility end,
    'email_visibility', case when v_owner then p.email_visibility end,
    'address_visibility', case when v_owner then p.address_visibility end,
    'references_visibility', case when v_owner then p.references_visibility end,
    'city', p.city, 'country_code', p.country_code, 'linkedin_url', p.linkedin_url, 'portfolio_url', p.portfolio_url,
    'driving_license', p.driving_license,
    'target_country_codes', to_jsonb(p.target_country_codes), 'open_to_relocation', p.open_to_relocation,
    'remote_availability', p.remote_availability, 'needs_visa_sponsorship', p.needs_visa_sponsorship,
    'work_authorization_country_codes', to_jsonb(p.work_authorization_country_codes),
    'availability_date', p.availability_date, 'references_on_request', p.references_on_request,
    'template_id', p.template_id, 'accent', p.accent, 'photo_shape', p.photo_shape, 'hidden_sections', to_jsonb(p.hidden_sections),
    'experiences', coalesce((select jsonb_agg(to_jsonb(e) - 'profile_id' order by e.sort_order, e.id) from public.talent_profile_experiences e where e.profile_id = p.id), '[]'::jsonb),
    'education', coalesce((select jsonb_agg(to_jsonb(e) - 'profile_id' order by e.sort_order, e.id) from public.talent_profile_education e where e.profile_id = p.id), '[]'::jsonb),
    'certificates', coalesce((select jsonb_agg(to_jsonb(c) - 'profile_id' order by c.sort_order, c.id) from public.talent_profile_certificates c where c.profile_id = p.id), '[]'::jsonb),
    'skills', coalesce((select jsonb_agg(to_jsonb(s) - 'profile_id' order by s.sort_order, s.id) from public.talent_profile_skills s where s.profile_id = p.id), '[]'::jsonb),
    'languages', coalesce((select jsonb_agg(to_jsonb(l) - 'profile_id' order by l.sort_order, l.id) from public.talent_profile_languages l where l.profile_id = p.id), '[]'::jsonb),
    'characteristics', coalesce((select jsonb_agg(to_jsonb(t) - 'profile_id' - 'kind' order by t.sort_order, t.id) from public.talent_profile_tags t where t.profile_id = p.id and t.kind = 'characteristic'), '[]'::jsonb),
    'interests', coalesce((select jsonb_agg(to_jsonb(t) - 'profile_id' - 'kind' order by t.sort_order, t.id) from public.talent_profile_tags t where t.profile_id = p.id and t.kind = 'interest'), '[]'::jsonb),
    'references', case when v_show_refs then coalesce((select jsonb_agg(to_jsonb(r) - 'profile_id' order by r.sort_order, r.id) from public.talent_profile_references r where r.profile_id = p.id), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

revoke all on function public.talent_profile_json(uuid, text) from public, anon, authenticated;
grant execute on function public.talent_profile_json(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Member API (immitrip.com, the member's own session)
-- ---------------------------------------------------------------------------

create or replace function public.talent_profile_get_mine()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  select p.id into v_id from public.talent_profiles p where p.user_id = auth.uid();
  return case when v_id is null then null else public.talent_profile_json(v_id, 'owner') end;
end;
$$;

revoke all on function public.talent_profile_get_mine() from public, anon;
grant execute on function public.talent_profile_get_mine() to authenticated;

create or replace function public.talent_profile_text(p_value jsonb, p_max integer)
returns text language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'string' then
    raise exception 'business: some profile information is not valid' using errcode = '22023';
  end if;
  v := nullif(btrim(p_value #>> '{}'), '');
  if v is not null and char_length(v) > p_max then
    raise exception 'business: some profile text is too long' using errcode = '22023';
  end if;
  return v;
end;
$$;

create or replace function public.talent_profile_int(p_value jsonb)
returns smallint language plpgsql immutable
set search_path = pg_catalog
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric not between -32768 and 32767 then
    raise exception 'business: some profile information is not valid' using errcode = '22023';
  end if;
  return (p_value #>> '{}')::numeric::smallint;
end;
$$;

create or replace function public.talent_profile_codes(p_value jsonb)
returns text[] language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text[];
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return '{}';
  end if;
  if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 20 then
    raise exception 'business: some profile information is not valid' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x), '{}') into v from jsonb_array_elements_text(p_value) x;
  if exists (select 1 from unnest(v) c where c !~ '^[A-Z]{2}$') then
    raise exception 'business: choose countries from the list' using errcode = '22023';
  end if;
  return v;
end;
$$;

revoke all on function public.talent_profile_text(jsonb, integer) from public, anon, authenticated;
revoke all on function public.talent_profile_int(jsonb) from public, anon, authenticated;
revoke all on function public.talent_profile_codes(jsonb) from public, anon, authenticated;

/** An array of section entries, bounded in count. */
create or replace function public.talent_profile_entries(p_sections jsonb, p_key text, p_max integer)
returns setof jsonb language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v jsonb := p_sections -> p_key;
begin
  if jsonb_typeof(v) <> 'array' then
    raise exception 'business: some profile information is not valid' using errcode = '22023';
  end if;
  if jsonb_array_length(v) > p_max then
    raise exception 'business: this section has too many entries' using errcode = '22023';
  end if;
  return query select e from jsonb_array_elements(v) e;
end;
$$;

revoke all on function public.talent_profile_entries(jsonb, text, integer) from public, anon, authenticated;

/**
 * Creates or updates the caller's profile.
 *   p_expected_version  the version the editor last loaded/saved (null to create);
 *   p_profile           the header fields (always sent: small);
 *   p_sections          only the sections that changed, each a complete replacement list.
 * Only named keys are read (no mass assignment); unknown keys are ignored.
 */
create or replace function public.talent_profile_save(p_expected_version integer, p_profile jsonb, p_sections jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.talent_profiles%rowtype;
  v_id uuid;
  v_photo_source text := coalesce(p_profile ->> 'photo_source', 'none');
  v_photo_url text := public.talent_profile_text(p_profile -> 'photo_url', 200);
  v_linkedin text := public.talent_profile_text(p_profile -> 'linkedin_url', 300);
  v_portfolio text := public.talent_profile_text(p_profile -> 'portfolio_url', 300);
  v_visibility text := coalesce(p_profile ->> 'visibility', 'recruiters');
  e jsonb;
  i integer;
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if public.business_account_blocked(v_uid) then
    raise exception 'business: this account cannot use HIMMIH Talent' using errcode = '42501';
  end if;
  if not (public.business_flag('business.talent.enabled') or public.business_is_staff()) then
    raise exception 'business: HIMMIH Talent is not open yet' using errcode = '42501';
  end if;
  if p_profile is null or jsonb_typeof(p_profile) <> 'object' or (p_sections is not null and jsonb_typeof(p_sections) <> 'object') then
    raise exception 'business: some profile information is not valid' using errcode = '22023';
  end if;
  if octet_length(p_profile::text) + octet_length(coalesce(p_sections, '{}'::jsonb)::text) > 150000 then
    raise exception 'business: this profile is too large' using errcode = '54000';
  end if;
  if v_photo_source not in ('none', 'himmih', 'upload') then
    raise exception 'business: some profile information is not valid' using errcode = '22023';
  end if;
  -- An uploaded photo must be the caller's own upload.
  if v_photo_source = 'upload' and (v_photo_url is null or v_photo_url !~ ('^/media/talent-photos/' || v_uid::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')) then
    raise exception 'business: upload the photo again' using errcode = '22023';
  end if;
  if v_linkedin is not null and v_linkedin !~* '^https://([a-z]{2,3}\.)?linkedin\.com/[^\s@]*$' then
    raise exception 'business: the LinkedIn address must be an https://linkedin.com link' using errcode = '22023';
  end if;
  if v_portfolio is not null and v_portfolio !~ '^https://[^/?#@\s]+\.[^/?#@\s]+' then
    raise exception 'business: the website must be an https:// address' using errcode = '22023';
  end if;

  select * into v_profile from public.talent_profiles p where p.user_id = v_uid for update;
  -- Creating needs p_expected_version null and no profile; updating needs the current version. A
  -- save based on a profile deleted meanwhile (another window, a late autosave) is refused, never
  -- silently recreates it.
  if p_expected_version is distinct from v_profile.version then
    raise exception 'business: your profile changed in another window; reload to continue' using errcode = '40001';
  end if;

  begin
    if v_profile.id is null then
      insert into public.talent_profiles (user_id) values (v_uid) returning * into v_profile;
      insert into public.talent_profile_events (user_id, kind, detail) values (v_uid, 'CREATED', jsonb_build_object('visibility', v_visibility));
    elsif v_profile.visibility is distinct from v_visibility then
      insert into public.talent_profile_events (user_id, kind, detail)
      values (v_uid, 'VISIBILITY_CHANGED', jsonb_build_object('from', v_profile.visibility, 'to', v_visibility));
    end if;
    v_id := v_profile.id;

    update public.talent_profiles set
      status = coalesce(p_profile ->> 'status', 'active'),
      visibility = v_visibility,
      full_name = public.talent_profile_text(p_profile -> 'full_name', 120),
      headline = public.talent_profile_text(p_profile -> 'headline', 100),
      summary = public.talent_profile_text(p_profile -> 'summary', 2000),
      photo_source = v_photo_source,
      photo_url = case when v_photo_source = 'upload' then v_photo_url end,
      phone = public.talent_profile_text(p_profile -> 'phone', 30),
      phone_visibility = coalesce(p_profile ->> 'phone_visibility', 'hidden'),
      professional_email = public.talent_profile_text(p_profile -> 'professional_email', 254),
      email_visibility = coalesce(p_profile ->> 'email_visibility', 'hidden'),
      address = public.talent_profile_text(p_profile -> 'address', 200),
      address_visibility = coalesce(p_profile ->> 'address_visibility', 'hidden'),
      city = public.talent_profile_text(p_profile -> 'city', 120),
      country_code = public.talent_profile_text(p_profile -> 'country_code', 2),
      linkedin_url = v_linkedin,
      portfolio_url = v_portfolio,
      driving_license = public.talent_profile_text(p_profile -> 'driving_license', 40),
      target_country_codes = public.talent_profile_codes(p_profile -> 'target_country_codes'),
      open_to_relocation = case jsonb_typeof(p_profile -> 'open_to_relocation') when 'boolean' then (p_profile ->> 'open_to_relocation')::boolean end,
      remote_availability = nullif(p_profile ->> 'remote_availability', ''),
      needs_visa_sponsorship = case jsonb_typeof(p_profile -> 'needs_visa_sponsorship') when 'boolean' then (p_profile ->> 'needs_visa_sponsorship')::boolean end,
      work_authorization_country_codes = public.talent_profile_codes(p_profile -> 'work_authorization_country_codes'),
      availability_date = nullif(p_profile ->> 'availability_date', '')::date,
      references_on_request = coalesce((p_profile ->> 'references_on_request')::boolean, false),
      references_visibility = coalesce(p_profile ->> 'references_visibility', 'hidden'),
      template_id = coalesce(p_profile ->> 'template_id', 'classic_sidebar'),
      accent = coalesce(p_profile ->> 'accent', 'blue'),
      photo_shape = coalesce(p_profile ->> 'photo_shape', 'circle'),
      hidden_sections = coalesce((select array_agg(distinct x) from jsonb_array_elements_text(
                          case jsonb_typeof(p_profile -> 'hidden_sections') when 'array' then p_profile -> 'hidden_sections' else '[]'::jsonb end) x), '{}'),
      version = version + 1,
      updated_at = now()
    where id = v_id
    returning * into v_profile;

    if p_sections ? 'experiences' then
      delete from public.talent_profile_experiences where profile_id = v_id;
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'experiences', 30) loop
        insert into public.talent_profile_experiences (profile_id, sort_order, job_title, company, city, country_code,
          start_month, start_year, end_month, end_year, is_current, description, achievements)
        values (v_id, i, public.talent_profile_text(e -> 'job_title', 120), public.talent_profile_text(e -> 'company', 120),
          public.talent_profile_text(e -> 'city', 120), public.talent_profile_text(e -> 'country_code', 2),
          public.talent_profile_int(e -> 'start_month'), public.talent_profile_int(e -> 'start_year'),
          public.talent_profile_int(e -> 'end_month'), public.talent_profile_int(e -> 'end_year'),
          coalesce((e ->> 'is_current')::boolean, false),
          public.talent_profile_text(e -> 'description', 2000), public.talent_profile_text(e -> 'achievements', 2000));
        i := i + 1;
      end loop;
    end if;

    if p_sections ? 'education' then
      delete from public.talent_profile_education where profile_id = v_id;
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'education', 20) loop
        insert into public.talent_profile_education (profile_id, sort_order, qualification, field_of_study, institution, city, country_code,
          start_month, start_year, end_month, end_year, is_current, description)
        values (v_id, i, public.talent_profile_text(e -> 'qualification', 150), public.talent_profile_text(e -> 'field_of_study', 150),
          public.talent_profile_text(e -> 'institution', 150), public.talent_profile_text(e -> 'city', 120),
          public.talent_profile_text(e -> 'country_code', 2),
          public.talent_profile_int(e -> 'start_month'), public.talent_profile_int(e -> 'start_year'),
          public.talent_profile_int(e -> 'end_month'), public.talent_profile_int(e -> 'end_year'),
          coalesce((e ->> 'is_current')::boolean, false), public.talent_profile_text(e -> 'description', 1500));
        i := i + 1;
      end loop;
    end if;

    if p_sections ? 'certificates' then
      delete from public.talent_profile_certificates where profile_id = v_id;
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'certificates', 30) loop
        if public.talent_profile_text(e -> 'credential_url', 500) is not null
           and public.talent_profile_text(e -> 'credential_url', 500) !~ '^https://[^/?#@\s]+\.[^/?#@\s]+' then
          raise exception 'business: the credential link must be an https:// address' using errcode = '22023';
        end if;
        insert into public.talent_profile_certificates (profile_id, sort_order, name, issuer, issue_month, issue_year,
          expires_month, expires_year, credential_id, credential_url, description)
        values (v_id, i, public.talent_profile_text(e -> 'name', 150), public.talent_profile_text(e -> 'issuer', 150),
          public.talent_profile_int(e -> 'issue_month'), public.talent_profile_int(e -> 'issue_year'),
          public.talent_profile_int(e -> 'expires_month'), public.talent_profile_int(e -> 'expires_year'),
          public.talent_profile_text(e -> 'credential_id', 100), public.talent_profile_text(e -> 'credential_url', 500),
          public.talent_profile_text(e -> 'description', 1000));
        i := i + 1;
      end loop;
    end if;

    if p_sections ? 'skills' then
      delete from public.talent_profile_skills where profile_id = v_id;
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'skills', 40) loop
        insert into public.talent_profile_skills (profile_id, sort_order, name, level)
        values (v_id, i, public.talent_profile_text(e -> 'name', 60), public.talent_profile_int(e -> 'level'));
        i := i + 1;
      end loop;
    end if;

    if p_sections ? 'languages' then
      delete from public.talent_profile_languages where profile_id = v_id;
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'languages', 15) loop
        insert into public.talent_profile_languages (profile_id, sort_order, language, level)
        values (v_id, i, public.talent_profile_text(e -> 'language', 60), nullif(e ->> 'level', ''));
        i := i + 1;
      end loop;
    end if;

    if p_sections ? 'characteristics' then
      delete from public.talent_profile_tags where profile_id = v_id and kind = 'characteristic';
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'characteristics', 15) loop
        insert into public.talent_profile_tags (profile_id, kind, sort_order, label)
        values (v_id, 'characteristic', i, public.talent_profile_text(e -> 'label', 40));
        i := i + 1;
      end loop;
    end if;

    if p_sections ? 'interests' then
      delete from public.talent_profile_tags where profile_id = v_id and kind = 'interest';
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'interests', 15) loop
        insert into public.talent_profile_tags (profile_id, kind, sort_order, label)
        values (v_id, 'interest', i, public.talent_profile_text(e -> 'label', 40));
        i := i + 1;
      end loop;
    end if;

    if p_sections ? 'references' then
      delete from public.talent_profile_references where profile_id = v_id;
      i := 0;
      for e in select * from public.talent_profile_entries(p_sections, 'references', 5) loop
        insert into public.talent_profile_references (profile_id, sort_order, name, position, company, phone, email, note)
        values (v_id, i, public.talent_profile_text(e -> 'name', 120), public.talent_profile_text(e -> 'position', 120),
          public.talent_profile_text(e -> 'company', 120), public.talent_profile_text(e -> 'phone', 30),
          public.talent_profile_text(e -> 'email', 254), public.talent_profile_text(e -> 'note', 300));
        i := i + 1;
      end loop;
    end if;
  exception
    when check_violation or not_null_violation or invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
      raise exception 'business: some profile information is not valid' using errcode = '22023';
  end;

  return jsonb_build_object('id', v_profile.id, 'version', v_profile.version, 'updated_at', v_profile.updated_at);
end;
$$;

revoke all on function public.talent_profile_save(integer, jsonb, jsonb) from public, anon;
grant execute on function public.talent_profile_save(integer, jsonb, jsonb) to authenticated;

/** Deletes the caller's profile and its sections. Snapshots already sent with applications stay. */
create or replace function public.talent_profile_delete()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  delete from public.talent_profiles where user_id = auth.uid();
  if found then
    insert into public.talent_profile_events (user_id, kind) values (auth.uid(), 'DELETED');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.talent_profile_delete() from public, anon;
grant execute on function public.talent_profile_delete() to authenticated;

/** A public professional profile, for signed-in HIMMIH members (never anonymous). */
create or replace function public.talent_profile_get_public(p_profile_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_profile public.talent_profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  select * into v_profile from public.talent_profiles p where p.id = p_profile_id;
  if v_profile.id is null then
    return null;
  end if;
  if v_profile.user_id = auth.uid() then
    return public.talent_profile_json(v_profile.id, 'owner');
  end if;
  if v_profile.visibility <> 'public' or v_profile.status <> 'active' or public.business_account_blocked(v_profile.user_id) then
    return null;
  end if;
  return public.talent_profile_json(v_profile.id, 'member');
end;
$$;

revoke all on function public.talent_profile_get_public(uuid) from public, anon;
grant execute on function public.talent_profile_get_public(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Applying with the profile (replaces talent_apply from 20261004210000)
-- ---------------------------------------------------------------------------

create or replace function public.talent_apply(p_job_id uuid, p_cover_letter text default null, p_cv_key text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_job public.talent_jobs%rowtype;
  v_org public.organizations%rowtype;
  v_profile public.talent_profiles%rowtype;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if not public.business_flag('business.talent.enabled') then
    raise exception 'business: HIMMIH Talent is not open yet' using errcode = '42501';
  end if;
  if public.business_account_blocked(v_uid) then
    raise exception 'business: this account cannot apply to jobs' using errcode = '42501';
  end if;
  select * into v_profile from public.talent_profiles p where p.user_id = v_uid;
  if v_profile.id is null then
    raise exception 'business: create your Professional Profile before applying' using errcode = '22023';
  end if;
  select * into v_job from public.talent_jobs j where j.id = p_job_id for update;
  select * into v_org from public.organizations o where o.id = v_job.organization_id;
  if v_job.id is null or not public.talent_job_is_public(v_job, v_org) then
    raise exception 'business: this job is no longer accepting applications' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.organization_members m where m.organization_id = v_job.organization_id and m.user_id = v_uid) then
    raise exception 'business: you cannot apply to a job of your own organization' using errcode = '42501';
  end if;
  if p_cover_letter is not null and char_length(p_cover_letter) > 5000 then
    raise exception 'business: the cover letter must be 5000 characters or fewer' using errcode = '22023';
  end if;
  if p_cv_key is not null and (p_cv_key !~ '^private/talent-cv/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'
                               or split_part(p_cv_key, '/', 3) <> v_uid::text) then
    raise exception 'business: upload your CV again' using errcode = '22023';
  end if;
  if (select count(*) from public.talent_applications a where a.applicant_id = v_uid and a.created_at > now() - interval '1 day') >= 30 then
    raise exception 'business: you have sent many applications today; try again tomorrow' using errcode = '54000';
  end if;

  -- The snapshot is the profile as a recruiter may see it NOW: the candidate's visibility choices
  -- at the moment of applying travel with it, and later edits or deletion never change it.
  insert into public.talent_applications (job_id, organization_id, applicant_id, cover_letter, cv_key, profile_snapshot, profile_version)
  values (p_job_id, v_job.organization_id, v_uid, nullif(btrim(coalesce(p_cover_letter, '')), ''), p_cv_key,
          public.talent_profile_json(v_profile.id, 'recruiter') - 'version' - 'visibility' - 'status', v_profile.version)
  on conflict (job_id, applicant_id) do nothing
  returning id into v_id;
  if v_id is null then
    raise exception 'business: you have already applied to this job' using errcode = '23505';
  end if;
  update public.talent_jobs set applications_count = applications_count + 1 where id = p_job_id;
  perform public.talent_event(v_id, v_job.organization_id, 'APPLIED', null, 'APPLIED', 'applicant');
  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.talent_apply(uuid, text, text) from public, anon;
grant execute on function public.talent_apply(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Recruiter API (business.immitrip.com)
-- ---------------------------------------------------------------------------

/**
 * The applicant's Professional Profile for a reviewer of THAT organization:
 *   p_current = false   the snapshot sent with the application (always available);
 *   p_current = true    the profile as it is now — only if the candidate keeps it visible to
 *                       recruiters (or public) and active; otherwise null.
 */
create or replace function public.business_talent_application_profile(p_org_id uuid, p_application_id uuid, p_current boolean default false)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.talent_applications%rowtype;
  v_profile public.talent_profiles%rowtype;
begin
  perform public.business_talent_require(p_org_id, 'talent.read');
  select * into v_app from public.talent_applications a where a.id = p_application_id and a.organization_id = p_org_id;
  if v_app.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if not coalesce(p_current, false) then
    return v_app.profile_snapshot;
  end if;
  select * into v_profile from public.talent_profiles p where p.user_id = v_app.applicant_id;
  if v_profile.id is null or v_profile.status <> 'active' or v_profile.visibility not in ('recruiters', 'public') then
    return null;
  end if;
  return public.talent_profile_json(v_profile.id, 'recruiter') - 'version' - 'visibility' - 'status';
end;
$$;

revoke all on function public.business_talent_application_profile(uuid, uuid, boolean) from public, anon;
grant execute on function public.business_talent_application_profile(uuid, uuid, boolean) to authenticated;

NOTIFY pgrst, 'reload schema';
