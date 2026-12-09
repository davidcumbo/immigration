-- HIMMIH Talent: close OPEN jobs whose closes_at has passed (2026-12-09).
--
-- Symptom: /jobs showed «Nenhuma vaga aberta» while Business still listed OPEN jobs.
-- Cause: talent_job_is_public / talent_list_open_jobs correctly hide rows with
-- closes_at <= now(), but nothing moved those rows out of OPEN — orgs kept seeing them
-- as open, candidates saw an empty board.
--
-- Fix: talent_close_expired_jobs() sets those rows to CLOSED (audit talent.job_expired).
-- Wired into worker/jobs/dbJobs.ts (was: 'none'). Idempotent; service_role only.
--
-- Production already cleared closes_at on the five OPEN jobs that had expired on
-- 2026-11-30 so they list again; this function covers future expiries only.

set local lock_timeout = '5s';

create or replace function public.talent_close_expired_jobs()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_closed integer := 0;
  r record;
begin
  for r in
    select j.id, j.organization_id, j.status
      from public.talent_jobs j
     where j.status = 'OPEN'
       and j.closes_at is not null
       and j.closes_at <= now()
     for update of j skip locked
  loop
    update public.talent_jobs
       set status = 'CLOSED', updated_at = now()
     where id = r.id and status = 'OPEN';
    if found then
      v_closed := v_closed + 1;
      perform public.business_audit(
        'talent.job_expired',
        r.organization_id,
        'talent_job',
        r.id,
        jsonb_build_object('from', 'OPEN', 'to', 'CLOSED', 'reason', 'closes_at'),
        'system'
      );
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'closed', v_closed);
end;
$$;

revoke all on function public.talent_close_expired_jobs() from public, anon, authenticated;
grant execute on function public.talent_close_expired_jobs() to service_role;

do $$
begin
  if to_regprocedure('public.talent_close_expired_jobs()') is null then
    raise exception 'talent_close_expired_jobs missing';
  end if;
end $$;
