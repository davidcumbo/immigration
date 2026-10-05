-- HIMMIH Talent — international mobility and requirements on a job.
--
-- New, optional job fields (every existing job keeps working, they start empty):
--   accepts_foreign_candidates  null = not said, true / false
--   origin_country_codes        countries candidates may come from; empty = any (only with foreign = true)
--   min_experience_years        0..40
--   min_education               NONE | SECONDARY | VOCATIONAL | BACHELOR | MASTER | DOCTORATE
--   required_languages          up to 5 {language, level}; level A1..C2 or NATIVE (optional)
--   skills                      up to 8 short tags
-- Salary (min, max, currency, period), visa support and relocation already exist. Benefits such as
-- flights, housing or family support stay in the description on purpose.
--
-- business_talent_save_job takes them as ONE optional jsonb (p_details): an editor that does not
-- send it (the one still deployed) leaves them as they are; the new editor always sends all of
-- them. Candidates see them through talent_public_job_json.

alter table public.talent_jobs
  add column if not exists accepts_foreign_candidates boolean,
  add column if not exists origin_country_codes text[] not null default '{}'
    check (cardinality(origin_country_codes) <= 60 and array_to_string(origin_country_codes, ',') ~ '^([A-Z]{2}(,[A-Z]{2})*)?$'),
  add column if not exists min_experience_years smallint check (min_experience_years is null or min_experience_years between 0 and 40),
  add column if not exists min_education text
    check (min_education is null or min_education in ('NONE', 'SECONDARY', 'VOCATIONAL', 'BACHELOR', 'MASTER', 'DOCTORATE')),
  add column if not exists required_languages jsonb not null default '[]'::jsonb
    check (jsonb_typeof(required_languages) = 'array' and jsonb_array_length(required_languages) <= 5),
  add column if not exists skills text[] not null default '{}' check (cardinality(skills) <= 8);

/** Validates and normalizes p_details; returns the clean object or raises. */
create or replace function public.talent_job_details(p_details jsonb)
returns jsonb language plpgsql immutable
set search_path = pg_catalog, public
as $$
declare
  v_foreign boolean;
  v_origins text[] := '{}';
  v_years integer;
  v_education text;
  v_languages jsonb := '[]'::jsonb;
  v_skills text[] := '{}';
  e jsonb;
  v_text text;
begin
  if p_details is null or jsonb_typeof(p_details) <> 'object' then
    raise exception 'business: check the international mobility and requirements' using errcode = '22023';
  end if;

  if p_details ? 'accepts_foreign_candidates' and jsonb_typeof(p_details -> 'accepts_foreign_candidates') <> 'null' then
    if jsonb_typeof(p_details -> 'accepts_foreign_candidates') <> 'boolean' then
      raise exception 'business: check the international mobility and requirements' using errcode = '22023';
    end if;
    v_foreign := (p_details ->> 'accepts_foreign_candidates')::boolean;
  end if;

  if jsonb_typeof(p_details -> 'origin_country_codes') = 'array' then
    if jsonb_array_length(p_details -> 'origin_country_codes') > 60 then
      raise exception 'business: choose at most 60 countries of origin' using errcode = '22023';
    end if;
    for e in select * from jsonb_array_elements(p_details -> 'origin_country_codes') loop
      if jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[A-Z]{2}$' then
        raise exception 'business: check the international mobility and requirements' using errcode = '22023';
      end if;
      if not (e #>> '{}') = any (v_origins) then v_origins := v_origins || (e #>> '{}'); end if;
    end loop;
  end if;
  -- Countries of origin only mean something when foreign candidates are accepted.
  if v_foreign is distinct from true then v_origins := '{}'; end if;

  if jsonb_typeof(p_details -> 'min_experience_years') = 'number' then
    if (p_details ->> 'min_experience_years')::numeric <> trunc((p_details ->> 'min_experience_years')::numeric)
       or (p_details ->> 'min_experience_years')::numeric not between 0 and 40 then
      raise exception 'business: the minimum experience must be 0 to 40 years' using errcode = '22023';
    end if;
    v_years := (p_details ->> 'min_experience_years')::integer;
  end if;

  v_education := nullif(p_details ->> 'min_education', '');
  if v_education is not null and v_education not in ('NONE', 'SECONDARY', 'VOCATIONAL', 'BACHELOR', 'MASTER', 'DOCTORATE') then
    raise exception 'business: check the international mobility and requirements' using errcode = '22023';
  end if;

  if jsonb_typeof(p_details -> 'languages') = 'array' then
    if jsonb_array_length(p_details -> 'languages') > 5 then
      raise exception 'business: list at most 5 languages' using errcode = '22023';
    end if;
    for e in select * from jsonb_array_elements(p_details -> 'languages') loop
      v_text := btrim(coalesce(e ->> 'language', ''));
      if jsonb_typeof(e) <> 'object' or char_length(v_text) not between 2 and 40
         or (e ->> 'level' is not null and e ->> 'level' not in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'NATIVE')) then
        raise exception 'business: check the languages' using errcode = '22023';
      end if;
      v_languages := v_languages || jsonb_build_array(jsonb_build_object('language', v_text, 'level', e ->> 'level'));
    end loop;
  end if;

  if jsonb_typeof(p_details -> 'skills') = 'array' then
    if jsonb_array_length(p_details -> 'skills') > 8 then
      raise exception 'business: list at most 8 main skills' using errcode = '22023';
    end if;
    for e in select * from jsonb_array_elements(p_details -> 'skills') loop
      v_text := btrim(coalesce(e #>> '{}', ''));
      if jsonb_typeof(e) <> 'string' or char_length(v_text) not between 1 and 40 then
        raise exception 'business: each skill must be 1 to 40 characters' using errcode = '22023';
      end if;
      if v_text ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
        raise exception 'business: jobs cannot contain links or e-mail addresses; candidates apply through HIMMIH' using errcode = '22023';
      end if;
      if not exists (select 1 from unnest(v_skills) s where lower(s) = lower(v_text)) then v_skills := v_skills || v_text; end if;
    end loop;
  end if;

  return jsonb_build_object('accepts_foreign_candidates', v_foreign, 'origin_country_codes', to_jsonb(v_origins),
    'min_experience_years', v_years, 'min_education', v_education, 'languages', v_languages, 'skills', to_jsonb(v_skills));
end;
$$;

revoke all on function public.talent_job_details(jsonb) from public, anon, authenticated;

drop function if exists public.business_talent_save_job(uuid, uuid, text, text, text, text, text, text, integer, integer, text, text, boolean, boolean, timestamptz);

/** Creates (p_job_id null) or edits a job. Publishing is a separate status change. */
create or replace function public.business_talent_save_job(
  p_org_id uuid,
  p_job_id uuid,
  p_title text,
  p_description text,
  p_employment_type text,
  p_workplace text,
  p_country_code text,
  p_city text default null,
  p_salary_min integer default null,
  p_salary_max integer default null,
  p_salary_currency text default null,
  p_salary_period text default null,
  p_visa_sponsorship boolean default false,
  p_relocation_support boolean default false,
  p_closes_at timestamptz default null,
  p_details jsonb default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  d jsonb;
begin
  perform public.business_talent_require(p_org_id, 'talent.manage');
  if p_details is not null then
    d := public.talent_job_details(p_details);
  end if;
  perform public.talent_validate_job(p_title, p_description, p_employment_type, p_workplace, p_country_code, p_city,
    p_salary_min, p_salary_max, p_salary_currency, p_salary_period, p_closes_at);

  if p_job_id is null then
    if (select count(*) from public.talent_jobs j where j.organization_id = p_org_id and j.status <> 'CLOSED') >= 200 then
      raise exception 'business: this organization has reached its limit of jobs' using errcode = '54000';
    end if;
    insert into public.talent_jobs (organization_id, title, description, employment_type, workplace, country_code, city,
      salary_min, salary_max, salary_currency, salary_period, visa_sponsorship, relocation_support, closes_at, created_by)
    values (p_org_id, btrim(p_title), btrim(p_description), p_employment_type, p_workplace, p_country_code, nullif(btrim(coalesce(p_city, '')), ''),
      p_salary_min, p_salary_max, case when p_salary_min is null and p_salary_max is null then null else p_salary_currency end,
      case when p_salary_min is null and p_salary_max is null then null else p_salary_period end,
      coalesce(p_visa_sponsorship, false), coalesce(p_relocation_support, false), p_closes_at, auth.uid())
    returning id into v_id;
    perform public.business_audit('talent.job_created', p_org_id, 'talent_job', v_id, '{}'::jsonb);
  else
    update public.talent_jobs
       set title = btrim(p_title), description = btrim(p_description), employment_type = p_employment_type, workplace = p_workplace,
           country_code = p_country_code, city = nullif(btrim(coalesce(p_city, '')), ''),
           salary_min = p_salary_min, salary_max = p_salary_max,
           salary_currency = case when p_salary_min is null and p_salary_max is null then null else p_salary_currency end,
           salary_period = case when p_salary_min is null and p_salary_max is null then null else p_salary_period end,
           visa_sponsorship = coalesce(p_visa_sponsorship, false), relocation_support = coalesce(p_relocation_support, false),
           closes_at = p_closes_at, updated_at = now()
     where id = p_job_id and organization_id = p_org_id and status <> 'CLOSED'
    returning id into v_id;
    if v_id is null then
      raise exception 'business: not found' using errcode = 'P0002';
    end if;
    perform public.business_audit('talent.job_updated', p_org_id, 'talent_job', v_id, '{}'::jsonb);
  end if;

  if d is not null then
    update public.talent_jobs
       set accepts_foreign_candidates = (d ->> 'accepts_foreign_candidates')::boolean,
           origin_country_codes = array(select jsonb_array_elements_text(d -> 'origin_country_codes')),
           min_experience_years = (d ->> 'min_experience_years')::smallint,
           min_education = d ->> 'min_education',
           required_languages = d -> 'languages',
           skills = array(select jsonb_array_elements_text(d -> 'skills'))
     where id = v_id;
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.business_talent_save_job(uuid, uuid, text, text, text, text, text, text, integer, integer, text, text, boolean, boolean, timestamptz, jsonb) from public, anon;
grant execute on function public.business_talent_save_job(uuid, uuid, text, text, text, text, text, text, integer, integer, text, text, boolean, boolean, timestamptz, jsonb) to authenticated;

-- Candidates see the new fields wherever a job is shown on immitrip.com.
create or replace function public.talent_public_job_json(j public.talent_jobs, o public.organizations)
returns jsonb language sql stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', j.id, 'title', j.title, 'employment_type', j.employment_type, 'workplace', j.workplace,
    'country_code', j.country_code, 'city', j.city,
    'salary_min', j.salary_min, 'salary_max', j.salary_max, 'salary_currency', j.salary_currency, 'salary_period', j.salary_period,
    'visa_sponsorship', j.visa_sponsorship, 'relocation_support', j.relocation_support,
    'accepts_foreign_candidates', j.accepts_foreign_candidates, 'origin_country_codes', to_jsonb(j.origin_country_codes),
    'min_experience_years', j.min_experience_years, 'min_education', j.min_education,
    'required_languages', j.required_languages, 'skills', to_jsonb(j.skills),
    'published_at', j.published_at, 'closes_at', j.closes_at,
    'organization', jsonb_build_object('id', o.id, 'name', o.name, 'org_type', o.org_type, 'verified', o.verification_status = 'VERIFIED')
  );
$$;

revoke all on function public.talent_public_job_json(public.talent_jobs, public.organizations) from public, anon, authenticated;

NOTIFY pgrst, 'reload schema';
