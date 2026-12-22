-- Two strikes remove the badge (20261222190000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000f001'),
  ('00000000-0000-0000-0000-00000000f0ad');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000f001', 'Specialist', 'user'),
  ('00000000-0000-0000-0000-00000000f0ad', 'Admin', 'admin');
insert into public.user_roles (user_id, role)
values ('00000000-0000-0000-0000-00000000f0ad', 'admin')
on conflict (user_id) do update set role = 'admin';
insert into public.trust_levels (user_id, level, points, strikes)
values ('00000000-0000-0000-0000-00000000f001', 4, 0, 0)
on conflict (user_id) do update set level = 4, strikes = 0;
insert into public.business_profiles (owner_id, business_name, status, is_verified)
values ('00000000-0000-0000-0000-00000000f001', 'Pagina', 'active', false);
select set_config('app.specialist_verification_writer', 'on', true);
update public.business_profiles set is_verified = true
 where owner_id = '00000000-0000-0000-0000-00000000f001';
select set_config('app.specialist_verification_writer', 'off', true);

do $$
declare
  v jsonb;
  v_verified boolean;
  v_level integer;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000f001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000f001', 'role', 'authenticated')::text, true);
  begin
    perform public.trust_apply_strike('00000000-0000-0000-0000-00000000f001', 'spam');
    raise exception 'member must not apply a strike';
  exception when sqlstate 'PGRST' then
    null;
  when insufficient_privilege then
    null;
  end;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000f0ad', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000f0ad', 'role', 'authenticated')::text, true);
  perform public.trust_apply_strike('00000000-0000-0000-0000-00000000f001', 'primeiro');
  v := public.trust_apply_strike('00000000-0000-0000-0000-00000000f001', 'segundo');
  if (v->>'badge_removed') is distinct from 'true' then
    raise exception 'second strike must remove the badge, got %', v;
  end if;

  select is_verified into v_verified from public.business_profiles
   where owner_id = '00000000-0000-0000-0000-00000000f001';
  if v_verified is distinct from false then
    raise exception 'badge must be off';
  end if;
  select level into v_level from public.trust_levels
   where user_id = '00000000-0000-0000-0000-00000000f001';
  if v_level is distinct from 3 then
    raise exception 'L4 must drop to L3, got %', v_level;
  end if;
end $$;

do $$ begin raise notice 'PASSED badge_strike_loss'; end $$;
rollback;
