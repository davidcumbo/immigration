-- Snapshot fields the Worker mirrors into Redis:
--   user:{id}:can_post / can_comment, and content:{id}:reach when a comment is shadowbanned.

create or replace function public.trust_my_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.trust_levels%rowtype;
  v_restrictions jsonb;
begin
  if v_uid is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"401","message":"Sign in required.","hint":"auth_required"}',
      detail  = '{"status":401,"headers":{}}';
  end if;

  perform public.trust_ensure_row(v_uid);
  select * into v_row from public.trust_levels where user_id = v_uid;

  select coalesce(jsonb_agg(jsonb_build_object(
           'feature', r.feature,
           'until', r.until,
           'reason', r.reason
         ) order by r.until), '[]'::jsonb)
    into v_restrictions
    from public.restrictions r
   where r.user_id = v_uid
     and r.until > now();

  return jsonb_build_object(
    'level', v_row.level,
    'points', v_row.points,
    'strikes', v_row.strikes,
    'last_violation_at', v_row.last_violation_at,
    'updated_at', v_row.updated_at,
    'dm_hourly_cap', public.trust_dm_hourly_cap(v_row.level),
    'dm_day_cap', public.trust_dm_day_cap(v_row.level),
    'restricted_dm', public.trust_feature_restricted('dm', v_uid),
    'restricted_comment', public.trust_feature_restricted('comment', v_uid),
    'restricted_post', public.trust_feature_restricted('post', v_uid),
    'restrictions', coalesce(v_restrictions, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.trust_my_snapshot() from public, anon;
grant execute on function public.trust_my_snapshot() to authenticated;
