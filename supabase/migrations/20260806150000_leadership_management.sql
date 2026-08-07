-- Leadership management: platform_role, leadership_country_id, leadership_city,
-- appointed_at, appointed_by on profiles. One country has at most one leader
-- (partial unique index); coordinators are unlimited, each tied to a country
-- + a free-text city.

alter table public.profiles
  add column if not exists platform_role text not null default 'user',
  add column if not exists leadership_country_id uuid references public.countries(id),
  add column if not exists leadership_city text,
  add column if not exists appointed_at timestamptz,
  add column if not exists appointed_by uuid references public.profiles(id) on delete set null;

alter table public.profiles
  add constraint profiles_platform_role_check
    check (platform_role in ('user','leader','coordinator')),
  add constraint profiles_platform_role_consistency_check
    check (
      (platform_role = 'user' and leadership_country_id is null and leadership_city is null)
      or (platform_role = 'leader' and leadership_country_id is not null and leadership_city is null)
      or (platform_role = 'coordinator' and leadership_country_id is not null
          and leadership_city is not null and btrim(leadership_city) <> '')
    );

create unique index if not exists profiles_one_leader_per_country
  on public.profiles (leadership_country_id) where platform_role = 'leader';

create index if not exists idx_profiles_coordinators_by_country
  on public.profiles (leadership_country_id) where platform_role = 'coordinator';

create index if not exists idx_profiles_leadership_country_id
  on public.profiles (leadership_country_id);

create index if not exists idx_profiles_appointed_by
  on public.profiles (appointed_by);

-- Extend the existing self-protection trigger to also cover leadership fields.
create or replace function public.enforce_admin_status_changes()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if (NEW.role                  is distinct from OLD.role
   or NEW.status                is distinct from OLD.status
   or NEW.is_banned             is distinct from OLD.is_banned
   or NEW.email                 is distinct from OLD.email
   or NEW.platform_role         is distinct from OLD.platform_role
   or NEW.leadership_country_id is distinct from OLD.leadership_country_id
   or NEW.leadership_city       is distinct from OLD.leadership_city
   or NEW.appointed_at          is distinct from OLD.appointed_at
   or NEW.appointed_by          is distinct from OLD.appointed_by)
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only an admin can change privileged profile fields (role/status/is_banned/email/platform_role/leadership).';
  end if;
  return NEW;
end;
$function$;

create or replace function public.appoint_national_leader(p_country_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_existing_leader uuid;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if not exists (select 1 from public.countries where id = p_country_id) then
    raise exception 'Country not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  select id into v_existing_leader
  from public.profiles
  where leadership_country_id = p_country_id and platform_role = 'leader'
  for update;

  if v_existing_leader is not null and v_existing_leader <> p_user_id then
    raise exception 'This country already has a National Leader. Use Replace instead.' using errcode = 'P0001';
  end if;

  update public.profiles
  set platform_role = 'leader',
      leadership_country_id = p_country_id,
      leadership_city = null,
      appointed_at = now(),
      appointed_by = auth.uid()
  where id = p_user_id;

  return jsonb_build_object('user_id', p_user_id, 'country_id', p_country_id, 'platform_role', 'leader');
end;
$$;

create or replace function public.replace_national_leader(p_country_id uuid, p_new_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_current_leader uuid;
  v_result jsonb;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if not exists (select 1 from public.countries where id = p_country_id) then
    raise exception 'Country not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_new_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  select id into v_current_leader
  from public.profiles
  where leadership_country_id = p_country_id and platform_role = 'leader'
  for update;

  if v_current_leader is not null and v_current_leader <> p_new_user_id then
    update public.profiles
    set platform_role = 'user', leadership_country_id = null, leadership_city = null,
        appointed_at = null, appointed_by = null
    where id = v_current_leader;
  end if;

  select public.appoint_national_leader(p_country_id, p_new_user_id) into v_result;
  return v_result;
end;
$$;

create or replace function public.remove_national_leader(p_country_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_leader uuid;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  select id into v_leader
  from public.profiles
  where leadership_country_id = p_country_id and platform_role = 'leader'
  for update;

  if v_leader is null then
    raise exception 'No leader assigned to this country' using errcode = 'P0002';
  end if;

  update public.profiles
  set platform_role = 'user', leadership_country_id = null, leadership_city = null,
      appointed_at = null, appointed_by = null
  where id = v_leader;

  return jsonb_build_object('country_id', p_country_id, 'removed_user_id', v_leader);
end;
$$;

create or replace function public.add_coordinator(p_country_id uuid, p_user_id uuid, p_city text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if v_city is null then
    raise exception 'City is required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.countries where id = p_country_id) then
    raise exception 'Country not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  update public.profiles
  set platform_role = 'coordinator',
      leadership_country_id = p_country_id,
      leadership_city = v_city,
      appointed_at = now(),
      appointed_by = auth.uid()
  where id = p_user_id;

  return jsonb_build_object('user_id', p_user_id, 'country_id', p_country_id, 'city', v_city, 'platform_role', 'coordinator');
end;
$$;

create or replace function public.update_coordinator_city(p_user_id uuid, p_new_city text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_city text := nullif(btrim(coalesce(p_new_city, '')), '');
  v_role text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if v_city is null then
    raise exception 'City is required' using errcode = '22023';
  end if;

  select platform_role into v_role from public.profiles where id = p_user_id for update;
  if v_role is null then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_role <> 'coordinator' then
    raise exception 'User is not a coordinator' using errcode = 'P0002';
  end if;

  update public.profiles set leadership_city = v_city where id = p_user_id;

  return jsonb_build_object('user_id', p_user_id, 'city', v_city);
end;
$$;

create or replace function public.remove_coordinator(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  select platform_role into v_role from public.profiles where id = p_user_id for update;
  if v_role is null then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_role <> 'coordinator' then
    raise exception 'User is not a coordinator' using errcode = 'P0002';
  end if;

  update public.profiles
  set platform_role = 'user', leadership_country_id = null, leadership_city = null,
      appointed_at = null, appointed_by = null
  where id = p_user_id;

  return jsonb_build_object('user_id', p_user_id, 'removed', true);
end;
$$;

revoke all on function public.appoint_national_leader(uuid, uuid) from public, anon;
grant execute on function public.appoint_national_leader(uuid, uuid) to authenticated;

revoke all on function public.replace_national_leader(uuid, uuid) from public, anon;
grant execute on function public.replace_national_leader(uuid, uuid) to authenticated;

revoke all on function public.remove_national_leader(uuid) from public, anon;
grant execute on function public.remove_national_leader(uuid) to authenticated;

revoke all on function public.add_coordinator(uuid, uuid, text) from public, anon;
grant execute on function public.add_coordinator(uuid, uuid, text) to authenticated;

revoke all on function public.update_coordinator_city(uuid, text) from public, anon;
grant execute on function public.update_coordinator_city(uuid, text) to authenticated;

revoke all on function public.remove_coordinator(uuid) from public, anon;
grant execute on function public.remove_coordinator(uuid) to authenticated;
