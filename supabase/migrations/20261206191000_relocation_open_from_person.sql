-- @-invite opens a case without the manual form. Person fields stay tied to the
-- linked HIMMIH TRIP plan (live on every get); the organization only fills what
-- the plan does not carry (budget, internal notes, checklist, etc.).

-- Destination may be unknown until the person fills their plan (or the org adds it).
alter table public.organization_relocation_cases
  alter column destination_country drop not null;

alter table public.organization_relocation_cases
  drop constraint if exists organization_relocation_cases_destination_country_check;

alter table public.organization_relocation_cases
  add constraint organization_relocation_cases_destination_country_check
  check (destination_country is null or destination_country ~ '^[A-Z]{2}$');

-- Always mirror journey → case for person-owned fields when linked (gaps stay for the org).
create or replace function public.business_relocation_sync_visible_fields_from_journey(p_case_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  c public.organization_relocation_cases%rowtype;
  jp public.journey_profiles%rowtype;
  v_name text;
  v_origin text;
  v_dest text;
  v_city text;
  v_role text;
  v_n integer := 0;
begin
  select * into c from public.organization_relocation_cases where id = p_case_id for update;
  if c.id is null or c.link_status <> 'linked' or c.employee_user_id is null or c.status = 'closed' then
    return false;
  end if;
  select * into jp from public.journey_profiles where id = c.employee_user_id;
  if jp.id is null then
    return false;
  end if;

  select coalesce(nullif(btrim(jp.full_name), ''), nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''))
    into v_name
    from public.profiles p where p.id = c.employee_user_id;

  v_origin := public.paths_resolve_country(jp.origin_country);
  v_dest := public.paths_resolve_country(jp.destination_country);
  v_city := left(nullif(btrim(jp.current_city), ''), 120);
  v_role := left(nullif(btrim(jp.current_job_title), ''), 120);
  if v_name is not null and v_name ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
    v_name := null;
  end if;
  if v_role is not null and v_role ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
    v_role := null;
  end if;

  update public.organization_relocation_cases set
    employee_name = case
      when v_name is not null and char_length(v_name) between 2 and 120 then v_name
      else employee_name
    end,
    origin_country = coalesce(v_origin, origin_country),
    destination_country = coalesce(v_dest, destination_country),
    destination_city = coalesce(v_city, destination_city),
    target_date = coalesce(jp.travel_date, target_date),
    role_title = coalesce(v_role, role_title),
    updated_at = now()
  where id = c.id
    and (
      (v_name is not null and char_length(v_name) between 2 and 120 and employee_name is distinct from v_name)
      or (v_origin is not null and origin_country is distinct from v_origin)
      or (v_dest is not null and destination_country is distinct from v_dest)
      or (v_city is not null and destination_city is distinct from v_city)
      or (jp.travel_date is not null and target_date is distinct from jp.travel_date)
      or (v_role is not null and role_title is distinct from v_role)
    );

  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform public.business_relocation_event(c.id, c.organization_id, 'updated', null, null, 'synced_from_journey', 'system');
  end if;
  return v_n > 0;
end;
$$;

revoke all on function public.business_relocation_sync_visible_fields_from_journey(uuid) from public, anon, authenticated;

-- Shared invite gates: blocks, self, duplicates, quotas (keeps the desk from flooding).
create or replace function public.business_relocation_invite_guard(
  p_org_id uuid,
  p_user_id uuid,
  p_creating_case boolean default false
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_user_id is null then
    raise exception 'business: enter a HIMMIH username' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'business: you cannot invite yourself' using errcode = '22023';
  end if;
  if public.users_are_blocked(auth.uid(), p_user_id)
     or public.business_account_blocked(p_user_id) then
    raise exception 'business: this person cannot be invited' using errcode = '42501';
  end if;
  -- Serialize create+invite for the same org+person so double-clicks cannot open two cases.
  perform pg_advisory_xact_lock(hashtext('biz-reloc-invite'), hashtext(p_org_id::text || ':' || p_user_id::text));

  if coalesce(p_creating_case, false)
     and (select count(*) from public.organization_relocation_cases c
            where c.organization_id = p_org_id and c.status <> 'closed') >= 200 then
    raise exception 'business: this organization has reached its open case limit' using errcode = '54000';
  end if;
  if (select count(*) from public.organization_relocation_cases c
        where c.organization_id = p_org_id
          and c.invited_at is not null
          and c.invited_at > now() - interval '1 hour') >= 30 then
    raise exception 'business: too many invitations, try again later' using errcode = '54000';
  end if;
  if exists (
    select 1 from public.organization_relocation_cases c
     where c.organization_id = p_org_id
       and c.employee_user_id = p_user_id
       and c.link_status in ('invited', 'linked')
       and c.status <> 'closed'
  ) then
    raise exception 'business: this person already has an open case' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.business_relocation_invite_guard(uuid, uuid, boolean) from public, anon, authenticated;

-- Create case from a HIMMIH person + send the invite in one step (no form).
create or replace function public.business_relocation_open_from_person(
  p_org_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid;
  v_username text;
  v_name text;
  jp public.journey_profiles%rowtype;
  v_origin text;
  v_dest text;
  v_city text;
  v_role text;
  v_target date;
  v_case_id uuid;
  v_org_name text;
  v_has_journey boolean := false;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  perform public.business_relocation_invite_guard(p_org_id, p_user_id, true);

  select p.id, lower(p.username),
         coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.username), ''))
    into v_user, v_username, v_name
    from public.profiles p
   where p.id = p_user_id
     and not coalesce(p.is_banned, false)
     and coalesce(p.status, 'active') = 'active';
  if v_user is null then
    raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
  end if;

  -- Labels only: never store links or e-mail addresses (table check + safe fallback).
  if v_name is null or char_length(v_name) < 2
     or (v_name ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})') then
    v_name := coalesce(nullif(v_username, ''), 'Member');
  end if;
  v_name := left(v_name, 120);

  select * into jp from public.journey_profiles where id = v_user;
  v_has_journey := found;
  if v_has_journey then
    v_origin := public.paths_resolve_country(jp.origin_country);
    v_dest := public.paths_resolve_country(jp.destination_country);
    v_city := left(nullif(btrim(jp.current_city), ''), 120);
    v_role := left(nullif(btrim(jp.current_job_title), ''), 120);
    v_target := jp.travel_date;
    if nullif(btrim(jp.full_name), '') is not null
       and nullif(btrim(jp.full_name), '') !~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
      v_name := left(nullif(btrim(jp.full_name), ''), 120);
    end if;
    if v_role is not null and v_role ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
      v_role := null;
    end if;
  end if;

  insert into public.organization_relocation_cases (
    organization_id, employee_name, role_title, origin_country, destination_country, destination_city,
    target_date, employee_user_id, link_status, invited_at, created_by
  ) values (
    p_org_id, v_name, v_role, v_origin, v_dest, v_city,
    v_target, v_user, 'invited', now(), auth.uid()
  )
  returning id into v_case_id;

  perform public.business_relocation_event(v_case_id, p_org_id, 'created', null, coalesce(v_dest, ''));
  perform public.business_relocation_event(v_case_id, p_org_id, 'invited', null, coalesce(v_username, v_user::text));
  perform public.business_audit(
    'relocation.case_created', p_org_id, 'relocation_case', v_case_id,
    jsonb_build_object('via', 'open_from_person', 'user_id', v_user)
  );
  perform public.business_audit(
    'relocation.employee_invited', p_org_id, 'relocation_case', v_case_id,
    jsonb_build_object('user_id', v_user)
  );

  select left(o.name, 120) into v_org_name from public.organizations o where o.id = p_org_id;
  perform public.business_relocation_notify(
    v_user,
    coalesce(v_org_name, 'Organization') || ' quer acompanhar a tua relocação',
    'A organização ' || coalesce(v_org_name, '') || ' convidou-te a partilhar o progresso do teu plano (etapa e tarefas concluídas). Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres.',
    '/relocation',
    'relocation-invite:' || v_case_id::text || ':' || gen_random_uuid()::text
  );

  return public.business_relocation_get_case(p_org_id, v_case_id);
end;
$$;

revoke all on function public.business_relocation_open_from_person(uuid, uuid) from public, anon;
grant execute on function public.business_relocation_open_from_person(uuid, uuid) to authenticated;

-- Manual save still requires a destination; edits may keep a null dest until the plan or org fills it.
create or replace function public.business_relocation_save_case(p_org_id uuid, p_case_id uuid, p_case jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.organization_relocation_cases%rowtype;
  v_name text;
  v_role text;
  v_city text;
  v_notes text;
  v_origin text := nullif(upper(btrim(coalesce(p_case ->> 'origin_country', ''))), '');
  v_destination text := nullif(upper(btrim(coalesce(p_case ->> 'destination_country', ''))), '');
  v_currency text := nullif(upper(btrim(coalesce(p_case ->> 'budget_currency', ''))), '');
  v_amount numeric(12, 2);
  v_target date;
  v_id uuid;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if p_case is null or jsonb_typeof(p_case) <> 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  v_name := public.business_relocation_text(p_case -> 'employee_name', 2, 120, 'the person''s name must be 2 to 120 characters');
  v_role := nullif(public.business_relocation_text(p_case -> 'role_title', 0, 120, 'the role must be 120 characters or fewer'), '');
  v_city := nullif(public.business_relocation_text(p_case -> 'destination_city', 0, 120, 'the city must be 120 characters or fewer'), '');
  v_notes := nullif(public.business_relocation_text(p_case -> 'notes', 0, 5000, 'the notes must be 5000 characters or fewer'), '');
  if (v_name || ' ' || coalesce(v_role, '')) ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
    raise exception 'business: the name and the role cannot contain links or e-mail addresses' using errcode = '22023';
  end if;
  -- New manual cases still need a destination; edits of linked/invite cases may leave it empty.
  if p_case_id is null and (v_destination is null or v_destination !~ '^[A-Z]{2}$') then
    raise exception 'business: choose the destination country' using errcode = '22023';
  end if;
  if v_destination is not null and v_destination !~ '^[A-Z]{2}$' then
    raise exception 'business: choose the destination country' using errcode = '22023';
  end if;
  if v_origin is not null and v_origin !~ '^[A-Z]{2}$' then
    raise exception 'business: choose a country' using errcode = '22023';
  end if;
  begin
    v_amount := case when jsonb_typeof(p_case -> 'budget_amount') = 'number' then round((p_case ->> 'budget_amount')::numeric, 2) end;
    v_target := case when jsonb_typeof(p_case -> 'target_date') = 'string' and (p_case ->> 'target_date') <> '' then (p_case ->> 'target_date')::date end;
  exception when others then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end;
  if v_amount is not null and (v_amount < 0 or v_amount > 9999999999.99) then
    raise exception 'business: check the budget' using errcode = '22023';
  end if;
  if v_amount is not null and (v_currency is null or v_currency !~ '^[A-Z]{3}$') then
    raise exception 'business: check the budget currency' using errcode = '22023';
  end if;
  if v_amount is null then
    v_currency := null;
  end if;

  if p_case_id is null then
    insert into public.organization_relocation_cases (
      organization_id, employee_name, role_title, origin_country, destination_country, destination_city,
      target_date, budget_amount, budget_currency, notes, created_by)
    values (p_org_id, v_name, v_role, v_origin, v_destination, v_city, v_target, v_amount, v_currency, v_notes, auth.uid())
    returning id into v_id;
    perform public.business_relocation_event(v_id, p_org_id, 'created', null, v_destination);
    perform public.business_audit('relocation.case_created', p_org_id, 'relocation_case', v_id, jsonb_build_object('destination', v_destination));
  else
    select * into v_existing from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id for update;
    if v_existing.id is null then
      raise exception 'business: not found' using errcode = 'P0002';
    end if;
    if v_existing.status = 'closed' then
      raise exception 'business: this case is closed' using errcode = '22023';
    end if;
    -- While linked, person-owned fields stay with the HIMMIH plan; org edits budget/notes/gaps only.
    if v_existing.link_status = 'linked' then
      update public.organization_relocation_cases
         set origin_country = case when v_origin is null then origin_country else v_origin end,
             destination_country = case when v_destination is null then destination_country else v_destination end,
             destination_city = case when v_city is null then destination_city else v_city end,
             target_date = coalesce(v_target, target_date),
             role_title = case when v_role is null then role_title else v_role end,
             budget_amount = v_amount,
             budget_currency = v_currency,
             notes = v_notes,
             updated_at = now()
       where id = v_existing.id;
    else
      update public.organization_relocation_cases
         set employee_name = v_name, role_title = v_role, origin_country = v_origin, destination_country = v_destination,
             destination_city = v_city, target_date = v_target, budget_amount = v_amount, budget_currency = v_currency,
             notes = v_notes, updated_at = now()
       where id = v_existing.id;
    end if;
    v_id := v_existing.id;
    perform public.business_relocation_event(v_id, p_org_id, 'updated');
    perform public.business_audit('relocation.case_updated', p_org_id, 'relocation_case', v_id, '{}'::jsonb);
  end if;
  return public.business_relocation_get_case(p_org_id, v_id);
end;
$$;

revoke all on function public.business_relocation_save_case(uuid, uuid, jsonb) from public, anon;
grant execute on function public.business_relocation_save_case(uuid, uuid, jsonb) to authenticated;

-- Desk list stays read-only and lock-free (live sync runs on get_case only) so the
-- list never stalls under FOR UPDATE while many linked cases refresh.
create or replace function public.business_relocation_list_cases(p_org_id uuid, p_status text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_relocation_require(p_org_id, 'relocation.read');
  if p_status is not null and p_status <> all (array['open', 'on_hold', 'closed']) then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(public.business_relocation_case_json(c, false)
           order by case c.status when 'open' then 0 when 'on_hold' then 1 else 2 end, c.target_date nulls last, c.updated_at desc)
      from public.organization_relocation_cases c
     where c.organization_id = p_org_id and (p_status is null or c.status = p_status)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_relocation_list_cases(uuid, text) from public, anon;
grant execute on function public.business_relocation_list_cases(uuid, text) to authenticated;

-- Harden invite-on-existing-case with the same gates (no new case quota).
create or replace function public.business_relocation_invite_employee(
  p_org_id uuid,
  p_case_id uuid,
  p_username text default null,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_user uuid;
  v_org_name text;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');

  if left(v_username, 1) = '@' then
    v_username := substr(v_username, 2);
  end if;

  if p_user_id is not null then
    select p.id, lower(p.username)
      into v_user, v_username
      from public.profiles p
     where p.id = p_user_id
       and not coalesce(p.is_banned, false)
       and coalesce(p.status, 'active') = 'active';
    if v_user is null then
      raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
    end if;
  else
    if v_username !~ '^[a-z0-9_.]{2,40}$' then
      raise exception 'business: enter a HIMMIH username' using errcode = '22023';
    end if;
    select p.id into v_user
      from public.profiles p
     where lower(p.username) = v_username
       and not coalesce(p.is_banned, false)
       and coalesce(p.status, 'active') = 'active';
    if v_user is null then
      raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
    end if;
  end if;

  perform public.business_relocation_invite_guard(p_org_id, v_user, false);

  select * into v_case
    from public.organization_relocation_cases c
   where c.id = p_case_id and c.organization_id = p_org_id
   for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.status = 'closed' then
    raise exception 'business: this case is closed' using errcode = '22023';
  end if;
  if v_case.link_status in ('invited', 'linked') then
    raise exception 'business: this case is already linked to a HIMMIH account' using errcode = '22023';
  end if;

  select left(o.name, 120) into v_org_name from public.organizations o where o.id = p_org_id;

  update public.organization_relocation_cases
     set employee_user_id = v_user,
         link_status = 'invited',
         invited_at = now(),
         linked_at = null,
         updated_at = now()
   where id = v_case.id;

  perform public.business_relocation_event(
    v_case.id, p_org_id, 'invited', null, coalesce(nullif(v_username, ''), v_user::text)
  );
  perform public.business_relocation_notify(
    v_user,
    coalesce(v_org_name, 'Organization') || ' quer acompanhar a tua relocação',
    'A organização ' || coalesce(v_org_name, '') || ' convidou-te a partilhar o progresso do teu plano (etapa e tarefas concluídas). Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres.',
    '/relocation',
    'relocation-invite:' || v_case.id::text || ':' || gen_random_uuid()::text
  );
  perform public.business_audit(
    'relocation.employee_invited',
    p_org_id,
    'relocation_case',
    v_case.id,
    jsonb_build_object('user_id', v_user)
  );
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_invite_employee(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.business_relocation_invite_employee(uuid, uuid, text, uuid) to authenticated;
