-- Trust cron: expire restrictions, decay strikes (90 days clean), auto level-up L0→L1 / L1→L2.
-- Driven by Worker scheduled() via TRUST_JOBS (born off). Never edit 20261215190000.

create or replace function public.trust_jobs_tick(p_batch integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_batch integer := greatest(1, least(coalesce(p_batch, 200), 500));
  v_expired_restrictions integer := 0;
  v_strikes_cleared integer := 0;
  v_promoted_l1 integer := 0;
  v_promoted_l2 integer := 0;
begin
  -- Execute granted only to service_role (Worker cron). Members cannot call this.

  -- 1) Expire feature locks whose until has passed.
  with doomed as (
    delete from public.restrictions
     where until <= now()
     returning 1
  )
  select count(*)::integer into v_expired_restrictions from doomed;

  -- 2) Clear strikes after 90 days with no new violation.
  with cleared as (
    update public.trust_levels t
       set strikes = 0,
           updated_at = now()
     where t.strikes > 0
       and (
         t.last_violation_at is null
         or t.last_violation_at <= now() - interval '90 days'
       )
     returning 1
  )
  select count(*)::integer into v_strikes_cleared from cleared;

  -- 3) L0 → L1: email confirmed + profile photo.
  -- Signup never stores a phone (auth gateway refuses it), so photo + confirmed email
  -- is the Basic Verified gate the live account path can actually meet.
  with candidates as (
    select t.user_id
      from public.trust_levels t
      join public.profiles p on p.id = t.user_id
      join auth.users u on u.id = t.user_id
     where t.level = 0
       and t.strikes = 0
       and u.email_confirmed_at is not null
       and nullif(btrim(coalesce(p.avatar_url, '')), '') is not null
     order by t.updated_at nulls first, t.user_id
     limit v_batch
  ),
  promoted as (
    update public.trust_levels t
       set level = 1,
           updated_at = now()
      from candidates c
     where t.user_id = c.user_id
     returning 1
  )
  select count(*)::integer into v_promoted_l1 from promoted;

  -- 4) L1 → L2: 30 days without strike + 10 approved posts.
  with candidates as (
    select t.user_id
      from public.trust_levels t
      join public.profiles p on p.id = t.user_id
     where t.level = 1
       and t.strikes = 0
       and (t.last_violation_at is null or t.last_violation_at <= now() - interval '30 days')
       and coalesce(p.created_at, t.updated_at) <= now() - interval '30 days'
       and (
         select count(*)::integer
           from public.posts po
          where po.author_id = t.user_id
            and po.status = 'approved'
       ) >= 10
     order by t.updated_at nulls first, t.user_id
     limit v_batch
  ),
  promoted as (
    update public.trust_levels t
       set level = 2,
           updated_at = now()
      from candidates c
     where t.user_id = c.user_id
     returning 1
  )
  select count(*)::integer into v_promoted_l2 from promoted;

  return jsonb_build_object(
    'expired_restrictions', v_expired_restrictions,
    'strikes_cleared', v_strikes_cleared,
    'promoted_l1', v_promoted_l1,
    'promoted_l2', v_promoted_l2
  );
end;
$$;

revoke all on function public.trust_jobs_tick(integer) from public, anon, authenticated;
grant execute on function public.trust_jobs_tick(integer) to service_role;

comment on function public.trust_jobs_tick(integer) is
  'Worker cron (TRUST_JOBS): expire restrictions, clear 90-day-old strikes, promote L0→L1 and L1→L2.';
