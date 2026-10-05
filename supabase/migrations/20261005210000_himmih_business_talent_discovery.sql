-- HIMMIH Business — Talents: verified organizations find members' Professional Profiles.
--
-- Business is where companies see talent. The jobs pipeline (formerly "Talent") becomes "Jobs";
-- this adds "Talents": a search over Professional Profiles whose owners chose to appear in it.
--
-- Consent: talent_profiles.discoverable. New profiles start discoverable (the editor says so at
-- creation and the member can switch it off); the profiles that existed before this migration
-- were created under "visible only to organizations I apply to" and are set NOT discoverable —
-- their owners opt in themselves. A private profile is never discoverable.
--
-- What an organization sees in Talents is the 'member' audience of talent_profile_json: contact
-- details the member marked "public" only (never the ones reserved for organizations they apply
-- to), and never references. Only VERIFIED organizations may search; every profile opened is
-- recorded (talent_profile_views), and the Worker rate-limits both calls.

alter table public.talent_profiles add column if not exists discoverable boolean;
-- Existing rows (consent given under the previous meaning): not discoverable until the member says so.
update public.talent_profiles set discoverable = false where discoverable is null;
alter table public.talent_profiles alter column discoverable set default true;
alter table public.talent_profiles alter column discoverable set not null;

create index if not exists talent_profiles_discovery_idx on public.talent_profiles (updated_at desc, id)
  where discoverable and status = 'active' and visibility in ('recruiters', 'public');

alter table public.talent_profile_events drop constraint if exists talent_profile_events_kind_check;
alter table public.talent_profile_events add constraint talent_profile_events_kind_check
  check (kind in ('CREATED', 'VISIBILITY_CHANGED', 'DISCOVERY_CHANGED', 'DELETED'));

create table if not exists public.talent_profile_views (
  profile_id uuid not null references public.talent_profiles(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  viewed_on date not null default current_date,
  viewed_by uuid references auth.users(id) on delete set null,
  viewed_at timestamptz not null default now(),
  primary key (profile_id, organization_id, viewed_on)
);

create index if not exists talent_profile_views_org_idx on public.talent_profile_views (organization_id, viewed_at desc);

alter table public.talent_profile_views enable row level security;
revoke all on public.talent_profile_views from anon, authenticated;
grant select, insert, update, delete on public.talent_profile_views to service_role;

-- ---------------------------------------------------------------------------
-- Profile JSON and save: the new `discoverable` field (owner-only in the JSON)
-- ---------------------------------------------------------------------------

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
    'discoverable', case when v_owner then p.discoverable end,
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
  -- Appearing in HIMMIH Business Talents search: never for a private profile.
  v_discoverable boolean := case jsonb_typeof(p_profile -> 'discoverable') when 'boolean' then (p_profile ->> 'discoverable')::boolean else null end;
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
      insert into public.talent_profile_events (user_id, kind, detail) values (v_uid, 'CREATED', jsonb_build_object('visibility', v_visibility, 'discoverable', coalesce(v_discoverable, true) and v_visibility <> 'private'));
    else
      if v_profile.visibility is distinct from v_visibility then
        insert into public.talent_profile_events (user_id, kind, detail)
        values (v_uid, 'VISIBILITY_CHANGED', jsonb_build_object('from', v_profile.visibility, 'to', v_visibility));
      end if;
      -- Becoming private is already recorded as VISIBILITY_CHANGED; this records the member's own choice.
      if v_discoverable is not null and v_visibility <> 'private' and v_profile.discoverable is distinct from v_discoverable then
        insert into public.talent_profile_events (user_id, kind, detail)
        values (v_uid, 'DISCOVERY_CHANGED', jsonb_build_object('to', v_discoverable));
      end if;
    end if;
    v_id := v_profile.id;

    update public.talent_profiles set
      status = coalesce(p_profile ->> 'status', 'active'),
      visibility = v_visibility,
      -- Not sent (an older editor): keep it. A new profile starts discoverable unless private.
      discoverable = coalesce(v_discoverable, discoverable) and v_visibility <> 'private',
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


-- ---------------------------------------------------------------------------
-- Talents search (business.immitrip.com)
-- ---------------------------------------------------------------------------

/** Talent read role + Talent flag + a VERIFIED organization: candidates are only shown to verified companies. */
create or replace function public.business_talents_require(p_org_id uuid)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_talent_require(p_org_id, 'talent.read');
begin
  if (select o.verification_status from public.organizations o where o.id = p_org_id) <> 'VERIFIED' then
    raise exception 'business: verify your organization to search for talent' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.business_talents_require(uuid) from public, anon, authenticated;

create or replace function public.talent_discoverable(p public.talent_profiles)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select p.discoverable and p.status = 'active' and p.visibility in ('recruiters', 'public')
     and not public.business_account_blocked(p.user_id);
$$;

revoke all on function public.talent_discoverable(public.talent_profiles) from public, anon, authenticated;

/**
 * Search cards (newest first, keyset by updated_at/id). Filters are optional:
 *   p_query    words in the name, headline, summary or a skill;
 *   p_country  where the member lives; p_target  where they want to work;
 *   p_language a language they speak (text); p_relocation  open to relocating.
 */
create or replace function public.business_talent_search(
  p_org_id uuid, p_query text default null, p_country text default null, p_target text default null,
  p_language text default null, p_relocation boolean default null,
  p_before_updated timestamptz default null, p_before_id uuid default null, p_limit integer default 20
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 40);
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_language text := nullif(btrim(coalesce(p_language, '')), '');
  v_like text;
  v_lang_like text;
begin
  perform public.business_talents_require(p_org_id);
  if (v_query is not null and char_length(v_query) > 80) or (v_language is not null and char_length(v_language) > 40)
     or (p_country is not null and p_country !~ '^[A-Z]{2}$') or (p_target is not null and p_target !~ '^[A-Z]{2}$') then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  -- LIKE metacharacters in the member's words are searched literally.
  v_like := '%' || replace(replace(replace(coalesce(v_query, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_lang_like := '%' || replace(replace(replace(coalesce(v_language, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return coalesce((
    select jsonb_agg(card order by q.updated_at desc, q.id desc)
    from (
      select p.id, p.updated_at, jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'headline', p.headline,
        'photo', case p.photo_source when 'upload' then p.photo_url
                                     when 'himmih' then (select pr.avatar_url from public.profiles pr where pr.id = p.user_id) end,
        'city', p.city, 'country_code', p.country_code,
        'target_country_codes', to_jsonb(p.target_country_codes), 'open_to_relocation', p.open_to_relocation,
        'needs_visa_sponsorship', p.needs_visa_sponsorship, 'remote_availability', p.remote_availability,
        'skills', coalesce((select jsonb_agg(s.name order by s.sort_order) from (select name, sort_order from public.talent_profile_skills where profile_id = p.id order by sort_order limit 6) s), '[]'::jsonb),
        'languages', coalesce((select jsonb_agg(jsonb_build_object('language', l.language, 'level', l.level) order by l.sort_order)
                               from (select language, level, sort_order from public.talent_profile_languages where profile_id = p.id order by sort_order limit 4) l), '[]'::jsonb),
        'experience', (select jsonb_build_object('job_title', e.job_title, 'company', e.company, 'is_current', e.is_current)
                       from public.talent_profile_experiences e where e.profile_id = p.id order by e.sort_order limit 1),
        'updated_at', p.updated_at) as card
      from public.talent_profiles p
      where public.talent_discoverable(p)
        and (p_country is null or p.country_code = p_country)
        and (p_target is null or p_target = any(p.target_country_codes))
        and (p_relocation is null or p.open_to_relocation = p_relocation)
        and (v_language is null or exists (select 1 from public.talent_profile_languages l where l.profile_id = p.id and l.language ilike v_lang_like))
        and (v_query is null or p.full_name ilike v_like or p.headline ilike v_like or p.summary ilike v_like
             or exists (select 1 from public.talent_profile_skills s where s.profile_id = p.id and s.name ilike v_like)
             or exists (select 1 from public.talent_profile_experiences e where e.profile_id = p.id and (e.job_title ilike v_like or e.company ilike v_like)))
        and (p_before_updated is null or (p.updated_at, p.id) < (p_before_updated, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
      order by p.updated_at desc, p.id desc
      limit v_limit
    ) q), '[]'::jsonb);
end;
$$;

revoke all on function public.business_talent_search(uuid, text, text, text, text, boolean, timestamptz, uuid, integer) from public, anon;
grant execute on function public.business_talent_search(uuid, text, text, text, text, boolean, timestamptz, uuid, integer) to authenticated;

/** One discoverable profile, as members see it (public contacts only, no references). Recorded. */
create or replace function public.business_talent_view_profile(p_org_id uuid, p_profile_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  p public.talent_profiles%rowtype;
begin
  perform public.business_talents_require(p_org_id);
  select * into p from public.talent_profiles t where t.id = p_profile_id;
  if p.id is null or not public.talent_discoverable(p) then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  insert into public.talent_profile_views (profile_id, organization_id, viewed_by)
  values (p.id, p_org_id, auth.uid())
  on conflict (profile_id, organization_id, viewed_on) do nothing;
  return (public.talent_profile_json(p.id, 'member') - 'version' - 'visibility' - 'status')
    || jsonb_build_object('member_id', p.user_id);
end;
$$;

revoke all on function public.business_talent_view_profile(uuid, uuid) from public, anon;
grant execute on function public.business_talent_view_profile(uuid, uuid) to authenticated;

NOTIFY pgrst, 'reload schema';
