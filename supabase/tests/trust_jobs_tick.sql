-- Trust cron tick (20261215200000). Transaction rolled back; greps PASSED.
begin;

insert into auth.users (id, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000b001', now()),
  ('00000000-0000-4000-8000-00000000b002', null);
insert into public.profiles (id, full_name, role, avatar_url, created_at) values
  ('00000000-0000-4000-8000-00000000b001', 'Ready L1', 'user', 'https://example.invalid/a.jpg', now() - interval '40 days'),
  ('00000000-0000-4000-8000-00000000b002', 'Unconfirmed', 'user', 'https://example.invalid/b.jpg', now());

insert into public.trust_levels (user_id, level, points, strikes, last_violation_at)
values
  ('00000000-0000-4000-8000-00000000b001', 0, 0, 1, now() - interval '91 days'),
  ('00000000-0000-4000-8000-00000000b002', 0, 0, 0, null)
on conflict (user_id) do update
  set level = excluded.level,
      strikes = excluded.strikes,
      last_violation_at = excluded.last_violation_at;

insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000b001', 'dm', now() - interval '1 hour', 'expired lock');

do $$
declare
  v jsonb;
  v_level integer;
  v_strikes integer;
  v_locks integer;
begin
  -- Members cannot run the tick (EXECUTE is service_role only; a member call must fail).
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000b001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000b001', 'role', 'authenticated')::text, true);
  begin
    perform public.trust_jobs_tick(50);
    raise exception 'member must not execute trust_jobs_tick';
  exception
    when insufficient_privilege then
      null;
    when sqlstate 'PGRST' then
      null;
  end;

  reset role;
  set local role service_role;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  v := public.trust_jobs_tick(50);

  select level, strikes into v_level, v_strikes
    from public.trust_levels
   where user_id = '00000000-0000-4000-8000-00000000b001';
  if v_strikes is distinct from 0 then
    raise exception '90-day strike decay failed, strikes=%', v_strikes;
  end if;
  if v_level is distinct from 1 then
    raise exception 'confirmed email + photo must promote L0 to L1, got %', v_level;
  end if;

  select level into v_level
    from public.trust_levels
   where user_id = '00000000-0000-4000-8000-00000000b002';
  if v_level is distinct from 0 then
    raise exception 'unconfirmed email must stay L0, got %', v_level;
  end if;

  select count(*) into v_locks
    from public.restrictions
   where user_id = '00000000-0000-4000-8000-00000000b001';
  if v_locks <> 0 then
    raise exception 'expired restriction was not deleted';
  end if;
end $$;

do $$ begin raise notice 'PASSED trust_jobs_tick'; end $$;

rollback;
