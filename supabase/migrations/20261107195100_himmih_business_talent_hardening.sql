-- HIMMIH Business talent: jobs of verified organizations only, and no way out of talent_apply()
-- (2026-11-07 HIMMIH Ads / Business audit). HIMMIH Ads money and inventory are in 20261107195000.
--
-- Every gap below was confirmed against the live catalog on 2026-11-07. Each CREATE OR REPLACE starts
-- from the PRODUCTION body (pg_get_functiondef, identical to the local test database) and changes only
-- what the gap needs; signatures, owners, SECURITY DEFINER, search_path and grants are kept.
--
-- 1. Jobs stayed public after the organization lost its verification (BTMR-1). Publishing requires
--    verification_status 'VERIFIED' (business_talent_set_job_status), but the two public predicates,
--    talent_job_publicly_open() and talent_job_is_public(), checked only the job's status, the
--    organization's status and the closing date. After a staff rejection (business_admin_review_
--    verification) or a tax-ID change (business_update_tax_id → 'UNVERIFIED') the jobs stayed listed on
--    /jobs, in search, recommendations, the sitemap and the organization page, and candidates kept sending
--    applications (profile snapshots, CVs) to an organization HIMMIH no longer vouches for. Now:
--      * both predicates also require verification_status = 'VERIFIED' — every public surface and the
--        talent_jobs_public_read policy read them, so all follow at once;
--      * a trigger on organizations (AFTER UPDATE OF verification_status, when it leaves 'VERIFIED')
--        pauses the organization's OPEN jobs, which also resyncs the search projection; audited as
--        'verification.jobs_paused'. Whatever function changes the status — the two above or a future
--        one — the jobs follow;
--      * OPEN jobs of an organization that is not verified today are paused once, below (none expected).
--    The organization's members keep reading and editing their jobs (talent_jobs_member_read,
--    business_talent_list_jobs) and re-open them after verification through business_talent_set_job_status,
--    which already requires 'VERIFIED'. Verified organizations are not affected. business_plan_guard_job_open
--    returns early for transitions away from OPEN, so the pause never meets the plan check.
--
-- 2. The no-external-apply rule was bypassed by bare domains and messaging links (BTMR-2): the pattern
--    caught only a scheme, 'www.' or an e-mail address, so 'careers.acme.com/jobs', 'wa.me/351912345678'
--    or 't.me/acmejobs' were published. talent_text_has_external_contact(text) is now the one pattern,
--    used by talent_validate_job() (title and description) and talent_job_details() (skills). It also
--    catches a bare host followed by a path, and the common short-link and messaging hosts, with no word
--    boundary escape (PostgreSQL's \b is a backspace, not a boundary), so the Worker's JavaScript copy can
--    be byte-identical. It does not refuse 'ASP.NET and C#', 'ASP.NET/C#', 'Node.js/Express' or
--    'Lisboa.Pt'; it does refuse a host-like word followed by a word after a slash ('ASP.NET/Core',
--    'Lisboa.Pt/Porto'), which the recruiter writes with a space instead. It remains a deterrent, not a boundary: a bare host without a path, a phone number or
--    'acme dot com' still pass; the control is that talent_apply() is the only application path.
--    The table's CHECK talent_jobs_no_external_apply keeps its original pattern on purpose: no client
--    writes talent_jobs directly (all writes are SECURITY DEFINER functions that call the validators),
--    and a stricter CHECK would have to be validated against every stored job, or (NOT VALID) would make
--    the pause in section 1 fail on an old job whose text matches the new pattern.
--
-- ROLLBACK: re-apply talent_job_publicly_open from 20261004220000, talent_job_is_public and
-- talent_validate_job from 20261004210000, talent_job_details from 20261005300000, then
--   drop trigger if exists organizations_verification_jobs on public.organizations;
--   drop function if exists public.talent_pause_jobs_on_verification_loss();
--   drop function if exists public.talent_text_has_external_contact(text);
-- (jobs paused by this file stay paused; their organizations re-open them once verified).

set local lock_timeout = '5s';

-- 2. One pattern for links and contacts in job text (defined first: the validators below call it) ------

create or replace function public.talent_text_has_external_contact(p_text text)
returns boolean
language sql
immutable
set search_path to 'pg_catalog'
as $function$
  select coalesce(p_text, '') ~* ('(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
    || '|(^|[^a-z0-9.@/-])([a-z0-9-]+\.)+(com|net|org|io|co|me|pt|br|fr|es|de|uk|us|info|biz|app|site|online|link|xyz|ly|gl|ee|gy|gd)/[a-z0-9-]{2,}'
    || '|(^|[^a-z0-9.@/-])(t\.me|wa\.me|telegram\.me|bit\.ly|tinyurl\.com|linktr\.ee|cutt\.ly|rb\.gy|is\.gd|forms\.gle)(/|[^a-z0-9.-]|$))');
$function$;

revoke all on function public.talent_text_has_external_contact(text) from public, anon, authenticated;
grant execute on function public.talent_text_has_external_contact(text) to service_role;

CREATE OR REPLACE FUNCTION public.talent_validate_job(p_title text, p_description text, p_employment_type text, p_workplace text, p_country_code text, p_city text, p_salary_min integer, p_salary_max integer, p_salary_currency text, p_salary_period text, p_closes_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 120 then
    raise exception 'business: the job title must be 3 to 120 characters' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_description, ''))) not between 30 and 10000 then
    raise exception 'business: the job description must be 30 to 10000 characters' using errcode = '22023';
  end if;
  if public.talent_text_has_external_contact(coalesce(p_title, '') || ' ' || coalesce(p_description, '')) then
    raise exception 'business: jobs cannot contain links or e-mail addresses; candidates apply through HIMMIH' using errcode = '22023';
  end if;
  if p_employment_type is null or p_employment_type not in ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERNSHIP', 'VOLUNTEER') then
    raise exception 'business: choose an employment type' using errcode = '22023';
  end if;
  if p_workplace is null or p_workplace not in ('ONSITE', 'HYBRID', 'REMOTE') then
    raise exception 'business: choose where the work happens' using errcode = '22023';
  end if;
  if p_country_code is null or p_country_code !~ '^[A-Z]{2}$' then
    raise exception 'business: choose a country' using errcode = '22023';
  end if;
  if p_city is not null and char_length(p_city) > 120 then
    raise exception 'business: the city must be 120 characters or fewer' using errcode = '22023';
  end if;
  if (p_salary_min is not null or p_salary_max is not null) and (
       p_salary_currency is null or p_salary_currency !~ '^[A-Z]{3}$'
       or p_salary_period is null or p_salary_period not in ('HOUR', 'MONTH', 'YEAR')
       or coalesce(p_salary_min, 0) < 0 or coalesce(p_salary_max, 0) < 0
       or coalesce(p_salary_min, 0) > 100000000 or coalesce(p_salary_max, 0) > 100000000
       or (p_salary_min is not null and p_salary_max is not null and p_salary_min > p_salary_max)) then
    raise exception 'business: check the salary range, currency and period' using errcode = '22023';
  end if;
  if p_closes_at is not null and p_closes_at > now() + interval '366 days' then
    raise exception 'business: a job can stay open for at most one year' using errcode = '22023';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.talent_job_details(p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
      if public.talent_text_has_external_contact(v_text) then
        raise exception 'business: jobs cannot contain links or e-mail addresses; candidates apply through HIMMIH' using errcode = '22023';
      end if;
      if not exists (select 1 from unnest(v_skills) s where lower(s) = lower(v_text)) then v_skills := v_skills || v_text; end if;
    end loop;
  end if;

  return jsonb_build_object('accepts_foreign_candidates', v_foreign, 'origin_country_codes', to_jsonb(v_origins),
    'min_experience_years', v_years, 'min_education', v_education, 'languages', v_languages, 'skills', to_jsonb(v_skills));
end;
$function$;


-- 1. Jobs of verified organizations only ----------------------------------------------------------

create or replace function public.talent_job_publicly_open(p_org_id uuid, p_status text, p_closes_at timestamp with time zone)
 returns boolean
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public'
as $function$
  select p_status = 'OPEN'
     and (p_closes_at is null or p_closes_at > now())
     and public.business_flag('business.talent.enabled')
     and exists (select 1 from public.organizations o
                 where o.id = p_org_id and o.status = 'active' and o.verification_status = 'VERIFIED');
$function$;

create or replace function public.talent_job_is_public(j talent_jobs, o organizations)
 returns boolean
 language sql
 stable
 set search_path to 'pg_catalog', 'public'
as $function$
  select j.status = 'OPEN' and o.status = 'active' and o.verification_status = 'VERIFIED'
     and (j.closes_at is null or j.closes_at > now());
$function$;

create or replace function public.talent_pause_jobs_on_verification_loss()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_paused integer;
begin
  update public.talent_jobs set status = 'PAUSED', updated_at = now()
   where organization_id = new.id and status = 'OPEN';
  get diagnostics v_paused = row_count;
  if v_paused > 0 then
    perform public.business_audit('verification.jobs_paused', new.id, 'organization', new.id,
      jsonb_build_object('jobs', v_paused, 'verification_status', new.verification_status), 'system');
  end if;
  return null;
end;
$function$;

revoke all on function public.talent_pause_jobs_on_verification_loss() from public, anon, authenticated;

drop trigger if exists organizations_verification_jobs on public.organizations;
create trigger organizations_verification_jobs
  after update of verification_status on public.organizations
  for each row
  when (old.verification_status = 'VERIFIED' and new.verification_status is distinct from 'VERIFIED')
  execute function public.talent_pause_jobs_on_verification_loss();

-- Once: OPEN jobs of an organization that is not verified today (none expected in production).
do $once$
declare
  v_org record;
begin
  for v_org in
    select j.organization_id, count(*) as jobs
      from public.talent_jobs j join public.organizations o on o.id = j.organization_id
     where j.status = 'OPEN' and o.verification_status is distinct from 'VERIFIED'
     group by j.organization_id
  loop
    update public.talent_jobs set status = 'PAUSED', updated_at = now()
     where organization_id = v_org.organization_id and status = 'OPEN';
    perform public.business_audit('verification.jobs_paused', v_org.organization_id, 'organization', v_org.organization_id,
      jsonb_build_object('jobs', v_org.jobs, 'reason', 'not_verified'), 'system');
  end loop;
end
$once$;

-- Self-check: the migration aborts unless every gap is closed.
do $check$
declare
  v_src text;
begin
  select prosrc into v_src from pg_proc where oid = 'public.talent_job_publicly_open(uuid,text,timestamp with time zone)'::regprocedure;
  if v_src !~ 'verification_status = ''VERIFIED''' then
    raise exception 'talent hardening: talent_job_publicly_open ignores verification';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.talent_job_is_public(public.talent_jobs,public.organizations)'::regprocedure;
  if v_src !~ 'verification_status = ''VERIFIED''' then
    raise exception 'talent hardening: talent_job_is_public ignores verification';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.organizations'::regclass
                 and tgname = 'organizations_verification_jobs' and tgenabled <> 'D') then
    raise exception 'talent hardening: losing verification does not pause the jobs';
  end if;
  if exists (select 1 from public.talent_jobs j join public.organizations o on o.id = j.organization_id
             where j.status = 'OPEN' and o.verification_status is distinct from 'VERIFIED') then
    raise exception 'talent hardening: an unverified organization still has an open job';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.talent_validate_job(text,text,text,text,text,text,integer,integer,text,text,timestamp with time zone)'::regprocedure;
  if v_src !~ 'talent_text_has_external_contact' then
    raise exception 'talent hardening: talent_validate_job uses the old pattern';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.talent_job_details(jsonb)'::regprocedure;
  if v_src !~ 'talent_text_has_external_contact' then
    raise exception 'talent hardening: talent_job_details uses the old pattern';
  end if;
  if not public.talent_text_has_external_contact('Apply at careers.acme.com/jobs today')
     or not public.talent_text_has_external_contact('Send your CV via wa.me/351912345678')
     or not public.talent_text_has_external_contact('Join t.me/acmejobs')
     or not public.talent_text_has_external_contact('see https://acme.example')
     or not public.talent_text_has_external_contact('jobs@acme.pt')
     or public.talent_text_has_external_contact('Experience with ASP.NET and C# required for this role')
     or public.talent_text_has_external_contact('Node.js/Express, ASP.NET/C#, based in Lisboa.Pt') then
    raise exception 'talent hardening: the external-contact pattern does not behave as specified';
  end if;
  if has_function_privilege('authenticated', 'public.talent_text_has_external_contact(text)', 'execute')
     or has_function_privilege('authenticated', 'public.talent_pause_jobs_on_verification_loss()', 'execute') then
    raise exception 'talent hardening: internal functions are executable by clients';
  end if;
end
$check$;
