-- HIMMIH Business — Talent: an internal applicant tracking system (ATS).
--
-- Organizations post jobs; HIMMIH members apply with their own HIMMIH account on immitrip.com;
-- the organization's recruiters and hiring managers move applications through a fixed pipeline,
-- keep private notes and schedule interviews in business.immitrip.com.
--
-- There is NO external application path, by construction:
--   * no URL or e-mail column exists on a job;
--   * job titles and descriptions may not contain links or e-mail addresses (CHECK constraints),
--     so "apply at https://…" or "send your CV to …@…" cannot be published;
--   * the only way to apply is talent_apply(), which records the application in HIMMIH.
--
-- Same security model as 20261004200000_himmih_business_core.sql: no client writes, RLS on
-- every table, SECURITY DEFINER RPCs that derive the actor from auth.uid() and re-check
-- membership/role (business_require) — plus the business.talent.enabled flag, OFF.
--
-- Candidate privacy: recruiters see what the candidate chose to send (cover letter, CV) and the
-- public parts of their HIMMIH profile — never their e-mail, phone or other applications.
-- Team notes are never visible to the candidate. Every CV download is recorded.
--
-- This migration does not touch the legacy public.jobs table except to stop new writes to it;
-- its retirement (search, recommendations, sitemap, saved items) is a separate migration.

-- ---------------------------------------------------------------------------
-- 0. Stop new writes to the legacy jobs board (the table is empty; reads keep working)
-- ---------------------------------------------------------------------------

revoke insert, update, delete on public.jobs from anon, authenticated;
drop policy if exists "Authenticated users can create jobs" on public.jobs;
drop policy if exists "Owners can update jobs" on public.jobs;
drop policy if exists "Owners can delete jobs" on public.jobs;
drop policy if exists compliance_gate_insert_jobs on public.jobs;
drop policy if exists compliance_gate_update_jobs on public.jobs;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.talent_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null check (char_length(btrim(description)) between 30 and 10000),
  employment_type text not null check (employment_type in ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERNSHIP', 'VOLUNTEER')),
  workplace text not null check (workplace in ('ONSITE', 'HYBRID', 'REMOTE')),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  city text check (city is null or char_length(city) <= 120),
  salary_min integer check (salary_min is null or salary_min between 0 and 100000000),
  salary_max integer check (salary_max is null or salary_max between 0 and 100000000),
  salary_currency text check (salary_currency is null or salary_currency ~ '^[A-Z]{3}$'),
  salary_period text check (salary_period is null or salary_period in ('HOUR', 'MONTH', 'YEAR')),
  visa_sponsorship boolean not null default false,
  relocation_support boolean not null default false,
  status text not null default 'DRAFT' check (status in ('DRAFT', 'OPEN', 'PAUSED', 'CLOSED')),
  applications_count integer not null default 0 check (applications_count >= 0),
  created_by uuid references auth.users(id) on delete set null,
  published_at timestamptz,
  closes_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint talent_jobs_salary_range check (salary_min is null or salary_max is null or salary_min <= salary_max),
  constraint talent_jobs_salary_complete check (
    (salary_min is null and salary_max is null) or (salary_currency is not null and salary_period is not null)
  ),
  -- No external application path: no links, no e-mail addresses in what a job publishes.
  constraint talent_jobs_no_external_apply check (
    (title || ' ' || description) !~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})'
  )
);

create index if not exists talent_jobs_org_idx on public.talent_jobs (organization_id, status, updated_at desc);
create index if not exists talent_jobs_open_idx on public.talent_jobs (published_at desc, id) where status = 'OPEN';
create index if not exists talent_jobs_open_country_idx on public.talent_jobs (country_code, published_at desc) where status = 'OPEN';

create table if not exists public.talent_applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.talent_jobs(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  applicant_id uuid not null references auth.users(id) on delete cascade,
  stage text not null default 'APPLIED' check (stage in ('APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED', 'WITHDRAWN')),
  cover_letter text check (cover_letter is null or char_length(cover_letter) <= 5000),
  -- Private R2 object uploaded by the applicant through /api/upload (bucket talent-cv).
  cv_key text check (cv_key is null or cv_key ~ '^private/talent-cv/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  stage_changed_at timestamptz not null default now(),
  unique (job_id, applicant_id)
);

create index if not exists talent_applications_job_idx on public.talent_applications (job_id, stage, created_at desc);
create index if not exists talent_applications_org_idx on public.talent_applications (organization_id, stage, updated_at desc);
create index if not exists talent_applications_applicant_idx on public.talent_applications (applicant_id, created_at desc);

create table if not exists public.talent_application_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.talent_applications(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('member', 'applicant', 'system')),
  kind text not null check (kind in ('APPLIED', 'STAGE_CHANGED', 'NOTE_ADDED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_CANCELLED', 'CV_VIEWED', 'WITHDRAWN')),
  from_stage text,
  to_stage text,
  created_at timestamptz not null default now()
);

create index if not exists talent_application_events_app_idx on public.talent_application_events (application_id, id desc);

drop trigger if exists talent_application_events_immutable on public.talent_application_events;
create trigger talent_application_events_immutable
  before update or delete on public.talent_application_events
  for each row execute function public.business_guard_append_only('actor_id');

create table if not exists public.talent_notes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.talent_applications(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists talent_notes_app_idx on public.talent_notes (application_id, created_at desc);

create table if not exists public.talent_interviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.talent_applications(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  scheduled_at timestamptz not null,
  duration_minutes integer not null default 45 check (duration_minutes between 10 and 480),
  mode text not null check (mode in ('VIDEO', 'PHONE', 'ONSITE')),
  -- Shown to the candidate: where or how to join. Plain text, never rendered as HTML.
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'SCHEDULED' check (status in ('SCHEDULED', 'CANCELLED', 'DONE')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists talent_interviews_app_idx on public.talent_interviews (application_id, scheduled_at);
create index if not exists talent_interviews_org_idx on public.talent_interviews (organization_id, scheduled_at) where status = 'SCHEDULED';

-- ---------------------------------------------------------------------------
-- 2. RLS: members with Talent roles read their organization's rows; candidates read their own
--    applications (never notes). No client writes anywhere.
-- ---------------------------------------------------------------------------

alter table public.talent_jobs enable row level security;
alter table public.talent_applications enable row level security;
alter table public.talent_application_events enable row level security;
alter table public.talent_notes enable row level security;
alter table public.talent_interviews enable row level security;

revoke all on public.talent_jobs, public.talent_applications, public.talent_application_events,
              public.talent_notes, public.talent_interviews from anon, authenticated;
grant select on public.talent_jobs, public.talent_applications, public.talent_application_events,
               public.talent_notes, public.talent_interviews to authenticated;
grant select, insert, update, delete on public.talent_jobs, public.talent_applications,
               public.talent_notes, public.talent_interviews to service_role;
grant select, insert on public.talent_application_events to service_role;

drop policy if exists talent_jobs_member_read on public.talent_jobs;
create policy talent_jobs_member_read on public.talent_jobs
  for select to authenticated using ((select public.business_can(organization_id, 'talent.read')));

drop policy if exists talent_applications_read on public.talent_applications;
create policy talent_applications_read on public.talent_applications
  for select to authenticated using (
    applicant_id = (select auth.uid())
    or (select public.business_can(organization_id, 'talent.read'))
  );

drop policy if exists talent_application_events_read on public.talent_application_events;
create policy talent_application_events_read on public.talent_application_events
  for select to authenticated using ((select public.business_can(organization_id, 'talent.read')));

drop policy if exists talent_notes_read on public.talent_notes;
create policy talent_notes_read on public.talent_notes
  for select to authenticated using ((select public.business_can(organization_id, 'talent.review')));

drop policy if exists talent_interviews_read on public.talent_interviews;
create policy talent_interviews_read on public.talent_interviews
  for select to authenticated using (
    (select public.business_can(organization_id, 'talent.read'))
    or exists (select 1 from public.talent_applications a where a.id = application_id and a.applicant_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 3. Guards and helpers
-- ---------------------------------------------------------------------------

/** Talent is usable: the Talent flag is on (staff excepted), on top of business_require. */
create or replace function public.business_talent_require(p_org_id uuid, p_perm text)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, p_perm);
begin
  if not (public.business_flag('business.talent.enabled') or public.business_is_staff()) then
    raise exception 'business: HIMMIH Talent is not open yet' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.business_talent_require(uuid, text) from public, anon, authenticated;

create or replace function public.talent_event(p_application_id uuid, p_org_id uuid, p_kind text, p_from text default null, p_to text default null, p_actor_kind text default 'member')
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.talent_application_events (application_id, organization_id, actor_id, actor_kind, kind, from_stage, to_stage)
  values (p_application_id, p_org_id, auth.uid(), p_actor_kind, p_kind, p_from, p_to);
$$;

revoke all on function public.talent_event(uuid, uuid, text, text, text, text) from public, anon, authenticated;

/** A HIMMIH notification to the candidate, linking to their applications on immitrip.com. */
create or replace function public.talent_notify(p_user_id uuid, p_title text, p_body text, p_dedupe text)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  values (p_user_id, 'talent_application', left(p_title, 200), left(p_body, 500), 'sent', '/jobs/applications', p_dedupe)
  on conflict (dedupe_key) do nothing;
$$;

revoke all on function public.talent_notify(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.talent_validate_job(
  p_title text, p_description text, p_employment_type text, p_workplace text, p_country_code text, p_city text,
  p_salary_min integer, p_salary_max integer, p_salary_currency text, p_salary_period text, p_closes_at timestamptz
)
returns void language plpgsql immutable
set search_path = pg_catalog
as $$
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 120 then
    raise exception 'business: the job title must be 3 to 120 characters' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_description, ''))) not between 30 and 10000 then
    raise exception 'business: the job description must be 30 to 10000 characters' using errcode = '22023';
  end if;
  if (coalesce(p_title, '') || ' ' || coalesce(p_description, '')) ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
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
$$;

revoke all on function public.talent_validate_job(text, text, text, text, text, text, integer, integer, text, text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Read model for immitrip.com/jobs (signed-in members, like the rest of HIMMIH since
--    20260827104755): open jobs of active organizations, only while business.talent.enabled.
--    Organization data shown is name, type and verification only.
-- ---------------------------------------------------------------------------

create or replace function public.talent_public_job_json(j public.talent_jobs, o public.organizations)
returns jsonb language sql stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', j.id, 'title', j.title, 'employment_type', j.employment_type, 'workplace', j.workplace,
    'country_code', j.country_code, 'city', j.city,
    'salary_min', j.salary_min, 'salary_max', j.salary_max, 'salary_currency', j.salary_currency, 'salary_period', j.salary_period,
    'visa_sponsorship', j.visa_sponsorship, 'relocation_support', j.relocation_support,
    'published_at', j.published_at, 'closes_at', j.closes_at,
    'organization', jsonb_build_object('id', o.id, 'name', o.name, 'org_type', o.org_type, 'verified', o.verification_status = 'VERIFIED')
  );
$$;

revoke all on function public.talent_public_job_json(public.talent_jobs, public.organizations) from public, anon, authenticated;

create or replace function public.talent_job_is_public(j public.talent_jobs, o public.organizations)
returns boolean language sql stable
set search_path = pg_catalog, public
as $$
  select j.status = 'OPEN' and o.status = 'active' and (j.closes_at is null or j.closes_at > now());
$$;

revoke all on function public.talent_job_is_public(public.talent_jobs, public.organizations) from public, anon, authenticated;

/** Keyset-paginated list of open jobs. p_query matches title words; filters are optional. */
create or replace function public.talent_list_open_jobs(
  p_country text default null,
  p_workplace text default null,
  p_query text default null,
  p_before timestamptz default null,
  p_limit integer default 20
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_query text := nullif(btrim(left(coalesce(p_query, ''), 80)), '');
begin
  if not public.business_flag('business.talent.enabled') then
    return jsonb_build_object('enabled', false, 'jobs', '[]'::jsonb);
  end if;
  return jsonb_build_object('enabled', true, 'jobs', coalesce((
    select jsonb_agg(x.item order by x.published_at desc)
    from (
      select j.published_at, public.talent_public_job_json(j, o) as item
      from public.talent_jobs j
      join public.organizations o on o.id = j.organization_id
      where public.talent_job_is_public(j, o)
        and (p_country is null or j.country_code = p_country)
        and (p_workplace is null or j.workplace = p_workplace)
        and (v_query is null or j.title ilike '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%')
        and (p_before is null or j.published_at < p_before)
      order by j.published_at desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) x
  ), '[]'::jsonb));
end;
$$;

revoke all on function public.talent_list_open_jobs(text, text, text, timestamptz, integer) from public, anon;
grant execute on function public.talent_list_open_jobs(text, text, text, timestamptz, integer) to authenticated, service_role;

/** One public job with its description, plus the caller's own application if signed in. */
create or replace function public.talent_get_public_job(p_job_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_job public.talent_jobs%rowtype;
  v_org public.organizations%rowtype;
begin
  if not public.business_flag('business.talent.enabled') then
    return null;
  end if;
  select * into v_job from public.talent_jobs j where j.id = p_job_id;
  select * into v_org from public.organizations o where o.id = v_job.organization_id;
  if v_job.id is null or not public.talent_job_is_public(v_job, v_org) then
    return null;
  end if;
  return public.talent_public_job_json(v_job, v_org) || jsonb_build_object(
    'description', v_job.description,
    'organization', public.talent_public_job_json(v_job, v_org) -> 'organization' || jsonb_build_object('city', v_org.city, 'country_code', v_org.country_code),
    'my_application', case when auth.uid() is null then null else (
      select jsonb_build_object('id', a.id, 'stage', a.stage, 'created_at', a.created_at)
      from public.talent_applications a where a.job_id = p_job_id and a.applicant_id = auth.uid()
    ) end
  );
end;
$$;

-- Like public_job before it, one open job is public content (the /jobs/:id SEO page, served to
-- logged-out visitors through the Worker's /api/public/job). The LIST stays signed-in only.
revoke all on function public.talent_get_public_job(uuid) from public;
grant execute on function public.talent_get_public_job(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Candidate API (immitrip.com, the candidate's own HIMMIH session)
-- ---------------------------------------------------------------------------

create or replace function public.talent_apply(p_job_id uuid, p_cover_letter text default null, p_cv_key text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_job public.talent_jobs%rowtype;
  v_org public.organizations%rowtype;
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
  -- The CV must be the caller's own private upload; anyone else's key is refused.
  if p_cv_key is not null and (p_cv_key !~ '^private/talent-cv/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'
                               or split_part(p_cv_key, '/', 3) <> v_uid::text) then
    raise exception 'business: upload your CV again' using errcode = '22023';
  end if;
  if (select count(*) from public.talent_applications a where a.applicant_id = v_uid and a.created_at > now() - interval '1 day') >= 30 then
    raise exception 'business: you have sent many applications today; try again tomorrow' using errcode = '54000';
  end if;

  insert into public.talent_applications (job_id, organization_id, applicant_id, cover_letter, cv_key)
  values (p_job_id, v_job.organization_id, v_uid, nullif(btrim(coalesce(p_cover_letter, '')), ''), p_cv_key)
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

/** The caller's own applications, with upcoming interviews. Never team notes. */
create or replace function public.talent_my_applications()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'stage', a.stage, 'created_at', a.created_at, 'stage_changed_at', a.stage_changed_at,
    'job', jsonb_build_object('id', j.id, 'title', j.title, 'city', j.city, 'country_code', j.country_code, 'status', j.status),
    'organization', jsonb_build_object('name', o.name, 'verified', o.verification_status = 'VERIFIED'),
    'interviews', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'scheduled_at', i.scheduled_at, 'duration_minutes', i.duration_minutes,
                                          'mode', i.mode, 'details', i.details, 'status', i.status) order by i.scheduled_at)
      from public.talent_interviews i where i.application_id = a.id and i.status <> 'CANCELLED'
    ), '[]'::jsonb)
  ) order by a.created_at desc), '[]'::jsonb)
  from public.talent_applications a
  join public.talent_jobs j on j.id = a.job_id
  join public.organizations o on o.id = a.organization_id
  where a.applicant_id = auth.uid();
$$;

revoke all on function public.talent_my_applications() from public, anon;
grant execute on function public.talent_my_applications() to authenticated;

create or replace function public.talent_withdraw_application(p_application_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.talent_applications%rowtype;
begin
  select * into v_app from public.talent_applications a
  where a.id = p_application_id and a.applicant_id = auth.uid() for update;
  if v_app.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_app.stage in ('HIRED', 'REJECTED', 'WITHDRAWN') then
    raise exception 'business: this application is already closed' using errcode = '22023';
  end if;
  update public.talent_applications set stage = 'WITHDRAWN', updated_at = now(), stage_changed_at = now() where id = v_app.id;
  update public.talent_interviews set status = 'CANCELLED' where application_id = v_app.id and status = 'SCHEDULED';
  perform public.talent_event(v_app.id, v_app.organization_id, 'WITHDRAWN', v_app.stage, 'WITHDRAWN', 'applicant');
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.talent_withdraw_application(uuid) from public, anon;
grant execute on function public.talent_withdraw_application(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Business API: jobs
-- ---------------------------------------------------------------------------

create or replace function public.business_talent_list_jobs(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_talent_require(p_org_id, 'talent.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', j.id, 'title', j.title, 'status', j.status, 'employment_type', j.employment_type, 'workplace', j.workplace,
      'country_code', j.country_code, 'city', j.city, 'published_at', j.published_at, 'closes_at', j.closes_at,
      'updated_at', j.updated_at, 'applications_count', j.applications_count,
      'stage_counts', coalesce((select jsonb_object_agg(s.stage, s.n) from (
        select a.stage, count(*) as n from public.talent_applications a where a.job_id = j.id group by a.stage) s), '{}'::jsonb)
    ) order by case j.status when 'OPEN' then 0 when 'PAUSED' then 1 when 'DRAFT' then 2 else 3 end, j.updated_at desc)
    from public.talent_jobs j where j.organization_id = p_org_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_talent_list_jobs(uuid) from public, anon;
grant execute on function public.business_talent_list_jobs(uuid) to authenticated;

create or replace function public.business_talent_get_job(p_org_id uuid, p_job_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_job public.talent_jobs%rowtype;
begin
  perform public.business_talent_require(p_org_id, 'talent.read');
  select * into v_job from public.talent_jobs j where j.id = p_job_id and j.organization_id = p_org_id;
  if v_job.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  return to_jsonb(v_job) - 'created_by';
end;
$$;

revoke all on function public.business_talent_get_job(uuid, uuid) from public, anon;
grant execute on function public.business_talent_get_job(uuid, uuid) to authenticated;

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
  p_closes_at timestamptz default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  perform public.business_talent_require(p_org_id, 'talent.manage');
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
  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.business_talent_save_job(uuid, uuid, text, text, text, text, text, text, integer, integer, text, text, boolean, boolean, timestamptz) from public, anon;
grant execute on function public.business_talent_save_job(uuid, uuid, text, text, text, text, text, text, integer, integer, text, text, boolean, boolean, timestamptz) to authenticated;

/**
 * DRAFT → OPEN (publish), OPEN ⇄ PAUSED, any → CLOSED (final). Publishing needs a verified
 * organization: candidates only ever see jobs from organizations HIMMIH has checked.
 */
create or replace function public.business_talent_set_job_status(p_org_id uuid, p_job_id uuid, p_status text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_job public.talent_jobs%rowtype;
  v_verified boolean;
begin
  perform public.business_talent_require(p_org_id, 'talent.manage');
  select * into v_job from public.talent_jobs j where j.id = p_job_id and j.organization_id = p_org_id for update;
  if v_job.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if not (
       (v_job.status = 'DRAFT' and p_status in ('OPEN', 'CLOSED'))
    or (v_job.status = 'OPEN' and p_status in ('PAUSED', 'CLOSED'))
    or (v_job.status = 'PAUSED' and p_status in ('OPEN', 'CLOSED'))) then
    raise exception 'business: this job cannot change to that status' using errcode = '22023';
  end if;
  if p_status = 'OPEN' then
    select o.verification_status = 'VERIFIED' into v_verified from public.organizations o where o.id = p_org_id;
    if not v_verified then
      raise exception 'business: verify your organization before publishing jobs' using errcode = '42501';
    end if;
    if v_job.closes_at is not null and v_job.closes_at <= now() then
      raise exception 'business: the closing date has passed; change it before publishing' using errcode = '22023';
    end if;
  end if;
  update public.talent_jobs
     set status = p_status, updated_at = now(),
         published_at = case when p_status = 'OPEN' and published_at is null then now() else published_at end
   where id = p_job_id;
  perform public.business_audit('talent.job_status_changed', p_org_id, 'talent_job', p_job_id,
    jsonb_build_object('from', v_job.status, 'to', p_status));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_talent_set_job_status(uuid, uuid, text) from public, anon;
grant execute on function public.business_talent_set_job_status(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Business API: applications, pipeline, notes, interviews
-- ---------------------------------------------------------------------------

create or replace function public.business_talent_list_applications(p_org_id uuid, p_job_id uuid default null, p_stage text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_talent_require(p_org_id, 'talent.read');
  return coalesce((
    select jsonb_agg(x.item order by x.created_at desc)
    from (
      select a.created_at, jsonb_build_object(
        'id', a.id, 'stage', a.stage, 'created_at', a.created_at, 'stage_changed_at', a.stage_changed_at,
        'job', jsonb_build_object('id', j.id, 'title', j.title),
        'candidate', jsonb_build_object('full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
                                        'current_city', p.current_city, 'country', p.country, 'profession', p.profession),
        'has_cv', a.cv_key is not null
      ) as item
      from public.talent_applications a
      join public.talent_jobs j on j.id = a.job_id
      left join public.profiles p on p.id = a.applicant_id
      where a.organization_id = p_org_id
        and (p_job_id is null or a.job_id = p_job_id)
        and (p_stage is null or a.stage = p_stage)
      order by a.created_at desc
      limit 500
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_talent_list_applications(uuid, uuid, text) from public, anon;
grant execute on function public.business_talent_list_applications(uuid, uuid, text) to authenticated;

/** One application for the team. Notes only for roles that review. */
create or replace function public.business_talent_get_application(p_org_id uuid, p_application_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_talent_require(p_org_id, 'talent.read');
  v_app public.talent_applications%rowtype;
begin
  select * into v_app from public.talent_applications a where a.id = p_application_id and a.organization_id = p_org_id;
  if v_app.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', v_app.id, 'stage', v_app.stage, 'created_at', v_app.created_at, 'stage_changed_at', v_app.stage_changed_at,
    'cover_letter', v_app.cover_letter, 'has_cv', v_app.cv_key is not null,
    'job', (select jsonb_build_object('id', j.id, 'title', j.title, 'status', j.status) from public.talent_jobs j where j.id = v_app.job_id),
    'candidate', (select jsonb_build_object('full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
                                            'current_city', p.current_city, 'country', p.country, 'profession', p.profession,
                                            'spoken_languages', p.spoken_languages)
                  from public.profiles p where p.id = v_app.applicant_id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'from_stage', e.from_stage, 'to_stage', e.to_stage,
                                                            'actor_kind', e.actor_kind, 'created_at', e.created_at,
                                                            'actor_name', case when e.actor_kind = 'member' then (select p.full_name from public.profiles p where p.id = e.actor_id) end)
                                         order by e.id desc)
                        from public.talent_application_events e where e.application_id = v_app.id), '[]'::jsonb),
    'notes', case when public.business_role_allows(v_role, 'talent.review') then coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'created_at', n.created_at,
                                          'author_name', (select p.full_name from public.profiles p where p.id = n.author_id),
                                          'is_mine', n.author_id = auth.uid()) order by n.created_at desc)
      from public.talent_notes n where n.application_id = v_app.id), '[]'::jsonb) else '[]'::jsonb end,
    'interviews', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'scheduled_at', i.scheduled_at, 'duration_minutes', i.duration_minutes,
                                                                'mode', i.mode, 'details', i.details, 'status', i.status) order by i.scheduled_at)
                            from public.talent_interviews i where i.application_id = v_app.id), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_talent_get_application(uuid, uuid) from public, anon;
grant execute on function public.business_talent_get_application(uuid, uuid) to authenticated;

/** Pipeline moves. WITHDRAWN belongs to the candidate; HIRED and REJECTED are final. */
create or replace function public.business_talent_move_application(p_org_id uuid, p_application_id uuid, p_stage text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.talent_applications%rowtype;
  v_title text;
  v_org_name text;
begin
  perform public.business_talent_require(p_org_id, 'talent.review');
  if p_stage is null or p_stage not in ('APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED') then
    raise exception 'business: invalid stage' using errcode = '22023';
  end if;
  select * into v_app from public.talent_applications a where a.id = p_application_id and a.organization_id = p_org_id for update;
  if v_app.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_app.stage in ('HIRED', 'REJECTED', 'WITHDRAWN') then
    raise exception 'business: this application is already closed' using errcode = '22023';
  end if;
  if v_app.stage = p_stage then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;
  update public.talent_applications set stage = p_stage, updated_at = now(), stage_changed_at = now() where id = v_app.id;
  if p_stage in ('HIRED', 'REJECTED') then
    update public.talent_interviews set status = 'CANCELLED' where application_id = v_app.id and status = 'SCHEDULED' and scheduled_at > now();
  end if;
  perform public.talent_event(v_app.id, p_org_id, 'STAGE_CHANGED', v_app.stage, p_stage);

  -- The candidate hears about outcomes and offers, not about every internal step.
  if p_stage in ('OFFER', 'HIRED', 'REJECTED') then
    select j.title into v_title from public.talent_jobs j where j.id = v_app.job_id;
    select o.name into v_org_name from public.organizations o where o.id = p_org_id;
    perform public.talent_notify(v_app.applicant_id,
      case p_stage when 'OFFER' then 'Tem uma proposta' when 'HIRED' then 'Parabéns!' else 'Atualização da sua candidatura' end,
      case p_stage
        when 'OFFER' then left(v_org_name, 120) || ' quer fazer-lhe uma proposta para ' || left(v_title, 120) || '.'
        when 'HIRED' then left(v_org_name, 120) || ' confirmou a sua contratação para ' || left(v_title, 120) || '.'
        else left(v_org_name, 120) || ' não vai avançar com a sua candidatura a ' || left(v_title, 120) || '.'
      end,
      'talent_stage:' || v_app.id::text || ':' || p_stage);
  end if;
  return jsonb_build_object('ok', true, 'changed', true);
end;
$$;

revoke all on function public.business_talent_move_application(uuid, uuid, text) from public, anon;
grant execute on function public.business_talent_move_application(uuid, uuid, text) to authenticated;

create or replace function public.business_talent_add_note(p_org_id uuid, p_application_id uuid, p_body text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  perform public.business_talent_require(p_org_id, 'talent.review');
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 4000 then
    raise exception 'business: notes must be 1 to 4000 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from public.talent_applications a where a.id = p_application_id and a.organization_id = p_org_id) then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  insert into public.talent_notes (application_id, organization_id, author_id, body)
  values (p_application_id, p_org_id, auth.uid(), btrim(p_body))
  returning id into v_id;
  perform public.talent_event(p_application_id, p_org_id, 'NOTE_ADDED');
  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.business_talent_add_note(uuid, uuid, text) from public, anon;
grant execute on function public.business_talent_add_note(uuid, uuid, text) to authenticated;

create or replace function public.business_talent_schedule_interview(
  p_org_id uuid, p_application_id uuid, p_scheduled_at timestamptz, p_duration_minutes integer, p_mode text, p_details text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.talent_applications%rowtype;
  v_id uuid;
  v_title text;
begin
  perform public.business_talent_require(p_org_id, 'talent.manage');
  select * into v_app from public.talent_applications a where a.id = p_application_id and a.organization_id = p_org_id for update;
  if v_app.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_app.stage in ('HIRED', 'REJECTED', 'WITHDRAWN') then
    raise exception 'business: this application is already closed' using errcode = '22023';
  end if;
  if p_scheduled_at is null or p_scheduled_at < now() or p_scheduled_at > now() + interval '180 days' then
    raise exception 'business: choose a date in the next 180 days' using errcode = '22023';
  end if;
  if p_duration_minutes is null or p_duration_minutes not between 10 and 480 then
    raise exception 'business: the duration must be 10 to 480 minutes' using errcode = '22023';
  end if;
  if p_mode is null or p_mode not in ('VIDEO', 'PHONE', 'ONSITE') then
    raise exception 'business: choose how the interview happens' using errcode = '22023';
  end if;
  if p_details is not null and char_length(p_details) > 500 then
    raise exception 'business: the details must be 500 characters or fewer' using errcode = '22023';
  end if;
  insert into public.talent_interviews (application_id, organization_id, scheduled_at, duration_minutes, mode, details, created_by)
  values (p_application_id, p_org_id, p_scheduled_at, p_duration_minutes, p_mode, nullif(btrim(coalesce(p_details, '')), ''), auth.uid())
  returning id into v_id;
  if v_app.stage in ('APPLIED', 'SCREENING') then
    update public.talent_applications set stage = 'INTERVIEW', updated_at = now(), stage_changed_at = now() where id = v_app.id;
    perform public.talent_event(v_app.id, p_org_id, 'STAGE_CHANGED', v_app.stage, 'INTERVIEW');
  end if;
  perform public.talent_event(v_app.id, p_org_id, 'INTERVIEW_SCHEDULED');
  select j.title into v_title from public.talent_jobs j where j.id = v_app.job_id;
  perform public.talent_notify(v_app.applicant_id, 'Entrevista marcada',
    'Tem uma entrevista marcada para a vaga ' || left(v_title, 120) || '. Veja os detalhes nas suas candidaturas.',
    'talent_interview:' || v_id::text);
  return jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.business_talent_schedule_interview(uuid, uuid, timestamptz, integer, text, text) from public, anon;
grant execute on function public.business_talent_schedule_interview(uuid, uuid, timestamptz, integer, text, text) to authenticated;

create or replace function public.business_talent_cancel_interview(p_org_id uuid, p_interview_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_int public.talent_interviews%rowtype;
begin
  perform public.business_talent_require(p_org_id, 'talent.manage');
  update public.talent_interviews set status = 'CANCELLED'
   where id = p_interview_id and organization_id = p_org_id and status = 'SCHEDULED'
  returning * into v_int;
  if v_int.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.talent_event(v_int.application_id, p_org_id, 'INTERVIEW_CANCELLED');
  perform public.talent_notify((select a.applicant_id from public.talent_applications a where a.id = v_int.application_id),
    'Entrevista cancelada', 'Uma entrevista foi cancelada. Veja os detalhes nas suas candidaturas.',
    'talent_interview_cancelled:' || v_int.id::text);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_talent_cancel_interview(uuid, uuid) from public, anon;
grant execute on function public.business_talent_cancel_interview(uuid, uuid) to authenticated;

/**
 * The private CV key for the Worker to stream to a reviewer. Every call is recorded on the
 * application's history, so a candidate's CV is never read without a trace.
 */
create or replace function public.business_talent_cv_key(p_org_id uuid, p_application_id uuid)
returns text language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app public.talent_applications%rowtype;
begin
  perform public.business_talent_require(p_org_id, 'talent.review');
  select * into v_app from public.talent_applications a where a.id = p_application_id and a.organization_id = p_org_id;
  if v_app.id is null or v_app.cv_key is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.talent_event(v_app.id, p_org_id, 'CV_VIEWED');
  return v_app.cv_key;
end;
$$;

revoke all on function public.business_talent_cv_key(uuid, uuid) from public, anon;
grant execute on function public.business_talent_cv_key(uuid, uuid) to authenticated;

/** Counts for the Talent home: jobs by status, applications by stage, upcoming interviews. */
create or replace function public.business_talent_summary(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_talent_require(p_org_id, 'talent.read');
  return jsonb_build_object(
    'jobs', coalesce((select jsonb_object_agg(s.status, s.n) from (select j.status, count(*) n from public.talent_jobs j where j.organization_id = p_org_id group by j.status) s), '{}'::jsonb),
    'applications', coalesce((select jsonb_object_agg(s.stage, s.n) from (select a.stage, count(*) n from public.talent_applications a where a.organization_id = p_org_id group by a.stage) s), '{}'::jsonb),
    'upcoming_interviews', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'application_id', i.application_id, 'scheduled_at', i.scheduled_at, 'mode', i.mode,
                                          'candidate', (select p.full_name from public.talent_applications a join public.profiles p on p.id = a.applicant_id where a.id = i.application_id),
                                          'job', (select j.title from public.talent_applications a join public.talent_jobs j on j.id = a.job_id where a.id = i.application_id))
                       order by i.scheduled_at)
      from (select * from public.talent_interviews i2 where i2.organization_id = p_org_id and i2.status = 'SCHEDULED' and i2.scheduled_at > now()
            order by i2.scheduled_at limit 10) i
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_talent_summary(uuid) from public, anon;
grant execute on function public.business_talent_summary(uuid) to authenticated;

NOTIFY pgrst, 'reload schema';
