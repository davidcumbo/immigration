-- HIMMIH Talent: reopen a CLOSED job with a fresh closes_at (2026-12-09).
--
-- Owner: closed jobs need an «Abrir esta Vaga» path — set a new closing date (or none) and
-- confirm. Previously CLOSED had no status transition, and closeConfirm said it could not reopen.
--
-- 1. business_talent_set_job_status: CLOSED → OPEN (same verification / closes_at guards as PAUSED).
-- 2. business_talent_reopen_job(p_org_id, p_job_id, p_closes_at): one call that writes closes_at
--    then opens — what the Business dialog uses.

set local lock_timeout = '5s';

create or replace function public.business_talent_set_job_status(p_org_id uuid, p_job_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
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
    or (v_job.status = 'PAUSED' and p_status in ('OPEN', 'CLOSED'))
    or (v_job.status = 'CLOSED' and p_status = 'OPEN')) then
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

create or replace function public.business_talent_reopen_job(
  p_org_id uuid,
  p_job_id uuid,
  p_closes_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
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
  if v_job.status <> 'CLOSED' then
    raise exception 'business: this job cannot change to that status' using errcode = '22023';
  end if;
  select o.verification_status = 'VERIFIED' into v_verified from public.organizations o where o.id = p_org_id;
  if not v_verified then
    raise exception 'business: verify your organization before publishing jobs' using errcode = '42501';
  end if;
  if p_closes_at is not null and p_closes_at <= now() then
    raise exception 'business: the closing date has passed; change it before publishing' using errcode = '22023';
  end if;
  if p_closes_at is not null and p_closes_at > now() + interval '366 days' then
    raise exception 'business: a job can stay open for at most one year' using errcode = '22023';
  end if;

  update public.talent_jobs
     set closes_at = p_closes_at,
         status = 'OPEN',
         updated_at = now(),
         published_at = coalesce(published_at, now())
   where id = p_job_id;

  perform public.business_audit(
    'talent.job_status_changed',
    p_org_id,
    'talent_job',
    p_job_id,
    jsonb_build_object('from', 'CLOSED', 'to', 'OPEN', 'closes_at', p_closes_at)
  );
  return jsonb_build_object('ok', true, 'id', p_job_id, 'status', 'OPEN');
end;
$$;

revoke all on function public.business_talent_reopen_job(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.business_talent_reopen_job(uuid, uuid, timestamptz) to authenticated;

do $$
begin
  if to_regprocedure('public.business_talent_reopen_job(uuid,uuid,timestamptz)') is null then
    raise exception 'business_talent_reopen_job missing';
  end if;
  if position('CLOSED' in pg_get_functiondef('public.business_talent_set_job_status(uuid,uuid,text)'::regprocedure)) = 0 then
    raise exception 'set_job_status must allow CLOSED reopen';
  end if;
end $$;
