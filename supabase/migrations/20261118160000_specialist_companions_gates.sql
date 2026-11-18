-- Specialist & services: companion thresholds (owner, 2026-11-18).
-- Become specialist: ≥ 15 real companions (user_follows edges where followed_id = caller).
-- Create a service: ≥ 100 companions.
-- Counts come from user_follows (authoritative graph). profiles.companions_count is
-- trigger-maintained and client-immutable (pin_engagement_counters) but is NOT trusted
-- alone for these gates — a drifted counter cannot open registration or service create.

create or replace function public.member_companions_count(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((
    select count(*)::integer
      from public.user_follows f
     where f.followed_id = p_user_id
  ), 0);
$$;
-- Not callable from the client: only security-definer callers (register / service_save) use it.
revoke all on function public.member_companions_count(uuid) from public, anon, authenticated;
grant execute on function public.member_companions_count(uuid) to service_role;

comment on function public.member_companions_count(uuid) is
  'Authoritative companion count for authorization: edges in user_follows, never a client-supplied number.';

-- ---------------------------------------------------------------------------
-- specialist_register: identity + ≥ 15 companions
-- ---------------------------------------------------------------------------
create or replace function public.specialist_register(
  p_categories text[],
  p_continent_id uuid,
  p_country_id uuid,
  p_address text,
  p_email text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_full_name text;
  v_avatar text;
  v_companions integer;
  v_patch jsonb;
  v_id uuid;
  v_status text;
begin
  if v_uid is null then
    raise exception 'specialist: authentication required' using errcode = '42501';
  end if;
  if not public.rec_rate_limit('specialist_register', 5, 86400) then
    raise exception 'specialist: too many attempts, try again tomorrow' using errcode = '53400', hint = 'rate_limited';
  end if;

  -- Decision 8: no anonymous specialist. The profile's name and photo are the page's.
  select p.full_name, p.avatar_url into v_full_name, v_avatar from public.profiles p where p.id = v_uid;
  if not found or coalesce(btrim(v_full_name), '') = '' or coalesce(btrim(v_avatar), '') = '' then
    raise exception 'specialist: complete your profile (name and photo) first' using errcode = '22023', hint = 'profile_incomplete';
  end if;

  -- Companions gate: real edges only (≥ 15). Fail closed.
  v_companions := public.member_companions_count(v_uid);
  if v_companions < 15 then
    raise exception 'specialist: need at least 15 companions'
      using errcode = '22023',
            hint = 'companions_insufficient',
            detail = v_companions::text;
  end if;

  if exists (select 1 from public.business_profiles b where b.owner_id = v_uid) then
    raise exception 'specialist: this profile already has a page' using errcode = '22023', hint = 'already_registered';
  end if;
  if p_continent_id is null or p_country_id is null then
    raise exception 'specialist: choose a continent and a country' using errcode = '22023', hint = 'invalid_location';
  end if;

  v_patch := public.specialist_validate_patch(jsonb_build_object(
    'categories', to_jsonb(coalesce(p_categories, '{}'::text[])),
    'continent_id', p_continent_id,
    'country_id', p_country_id,
    'address', p_address,
    'email', p_email,
    'phone', p_phone
  ));

  insert into public.business_profiles (owner_id, categories, continent_id, country_id, address, email, phone, status)
  values (
    v_uid,
    array(select jsonb_array_elements_text(v_patch->'categories')),
    (v_patch->>'continent_id')::uuid,
    (v_patch->>'country_id')::uuid,
    v_patch->>'address',
    v_patch->>'email',
    v_patch->>'phone',
    'pending'
  )
  returning id, status into v_id, v_status;

  return jsonb_build_object('id', v_id, 'status', v_status);
exception
  when unique_violation then
    -- Two registrations at the same moment: business_profiles_one_per_owner settles it.
    raise exception 'specialist: this profile already has a page' using errcode = '22023', hint = 'already_registered';
end;
$$;
revoke all on function public.specialist_register(text[], uuid, uuid, text, text, text) from public, anon;
grant execute on function public.specialist_register(text[], uuid, uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- service_save: on CREATE only, require ≥ 100 companions
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_def text;
  v_sig regprocedure := 'public.service_save(jsonb, uuid)'::regprocedure;
  v_needle text := $n$
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
$n$;
  v_insert text := $i$
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
    -- Create only: editing an existing service stays available; new catalogue rows need 100 companions.
    if public.member_companions_count(v_uid) < 100 then
      perform public.booking_refuse(403, 'companions_insufficient_services',
        'You need at least 100 companions before creating a service.');
    end if;
$i$;
begin
  if v_sig is null then
    raise exception 'service_save not found';
  end if;
  v_def := pg_get_functiondef(v_sig);
  if position('companions_insufficient_services' in v_def) > 0 then
    raise notice 'service_save already gates companions';
    return;
  end if;
  if position(v_needle in v_def) = 0 then
    raise exception 'service_save: create-branch needle not found — refuse to patch blindly';
  end if;
  v_def := replace(v_def, v_needle, v_insert);
  -- pg_get_functiondef returns CREATE OR REPLACE … AS $function$ … $function$
  execute v_def;
end
$patch$;
