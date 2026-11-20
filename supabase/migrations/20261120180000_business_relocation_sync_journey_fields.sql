-- When a person accepts linking their HIMMIH TRIP plan to an org relocation case,
-- copy only organizational metadata they already filled on journey_profiles into
-- empty org case fields. Never copy notes, documents, task titles, or personal budget.

create or replace function public.business_relocation_linked_plan(c public.organization_relocation_cases)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  jp public.journey_profiles%rowtype;
  pf_name text;
begin
  if c.employee_user_id is null or c.link_status <> 'linked' then
    return null;
  end if;
  select * into jp from public.journey_profiles where id = c.employee_user_id;
  if jp.id is null then
    return null;
  end if;
  select p.full_name into pf_name from public.profiles p where p.id = c.employee_user_id;
  return jsonb_build_object(
    'full_name', coalesce(nullif(btrim(jp.full_name), ''), nullif(btrim(pf_name), '')),
    'origin_country', public.paths_resolve_country(jp.origin_country),
    'destination_country', public.paths_resolve_country(jp.destination_country),
    'destination_city', nullif(btrim(jp.current_city), ''),
    'target_date', jp.travel_date,
    'role_title', nullif(btrim(jp.current_job_title), ''),
    'goal_type', nullif(btrim(jp.goal_type), ''),
    'visa_type', nullif(btrim(jp.visa_type), ''),
    'timeline', nullif(btrim(jp.timeline), ''),
    'updated_at', jp.updated_at
  );
end;
$$;

revoke all on function public.business_relocation_linked_plan(public.organization_relocation_cases) from public, anon, authenticated;

create or replace function public.business_relocation_sync_visible_fields_from_journey(p_case_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  c public.organization_relocation_cases%rowtype;
  jp public.journey_profiles%rowtype;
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

  v_origin := public.paths_resolve_country(jp.origin_country);
  v_dest := public.paths_resolve_country(jp.destination_country);
  v_city := nullif(btrim(jp.current_city), '');
  v_role := nullif(btrim(jp.current_job_title), '');

  update public.organization_relocation_cases set
    origin_country = case when c.origin_country is null or btrim(c.origin_country) = '' then coalesce(v_origin, c.origin_country) else c.origin_country end,
    destination_country = case
      when (c.destination_country is null or btrim(c.destination_country) = '') and v_dest is not null then v_dest
      else c.destination_country
    end,
    destination_city = case when c.destination_city is null or btrim(c.destination_city) = '' then coalesce(v_city, c.destination_city) else c.destination_city end,
    target_date = coalesce(c.target_date, jp.travel_date),
    role_title = case when c.role_title is null or btrim(c.role_title) = '' then coalesce(v_role, c.role_title) else c.role_title end,
    updated_at = now()
  where id = c.id
    and (
      ((c.origin_country is null or btrim(c.origin_country) = '') and v_origin is not null)
      or ((c.destination_country is null or btrim(c.destination_country) = '') and v_dest is not null)
      or ((c.destination_city is null or btrim(c.destination_city) = '') and v_city is not null)
      or (c.target_date is null and jp.travel_date is not null)
      or ((c.role_title is null or btrim(c.role_title) = '') and v_role is not null)
    );

  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform public.business_relocation_event(c.id, c.organization_id, 'updated', null, null, 'synced_from_journey', 'system');
  end if;
  return v_n > 0;
end;
$$;

revoke all on function public.business_relocation_sync_visible_fields_from_journey(uuid) from public, anon, authenticated;

create or replace function public.relocation_case_respond(p_case_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_case public.organization_relocation_cases%rowtype;
  v_name text;
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.employee_user_id = v_uid for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  select p.full_name into v_name from public.profiles p where p.id = v_uid;
  if coalesce(p_accept, false) then
    if v_case.link_status <> 'invited' then
      raise exception 'business: this invitation is no longer open' using errcode = '22023';
    end if;
    update public.organization_relocation_cases set link_status = 'linked', linked_at = now(), updated_at = now() where id = v_case.id;
    perform public.business_relocation_event(v_case.id, v_case.organization_id, 'linked', null, null, null, 'employee');
    perform public.business_audit('relocation.employee_accepted', v_case.organization_id, 'relocation_case', v_case.id, '{}'::jsonb, 'member');
    perform public.business_relocation_sync_visible_fields_from_journey(v_case.id);
  else
    if v_case.link_status not in ('invited', 'linked') then
      raise exception 'business: this invitation is no longer open' using errcode = '22023';
    end if;
    update public.organization_relocation_cases
       set link_status = 'declined', employee_user_id = null, linked_at = null, updated_at = now()
     where id = v_case.id;
    perform public.business_relocation_event(v_case.id, v_case.organization_id, 'declined', v_case.link_status, 'declined', null, 'employee');
    perform public.business_audit('relocation.employee_declined', v_case.organization_id, 'relocation_case', v_case.id, '{}'::jsonb, 'member');
  end if;
  if v_case.created_by is not null then
    perform public.business_relocation_notify(
      v_case.created_by,
      case when coalesce(p_accept, false) then coalesce(v_name, 'A pessoa') || ' aceitou partilhar o progresso' else coalesce(v_name, 'A pessoa') || ' deixou de partilhar o progresso' end,
      'Caso de relocação de ' || v_case.employee_name || '.',
      '/advocacia/casos/' || v_case.id::text,
      'relocation-response:' || v_case.id::text || ':' || gen_random_uuid()::text);
  end if;
  return jsonb_build_object('ok', true, 'status', case when coalesce(p_accept, false) then 'linked' else 'declined' end);
end;
$$;

revoke all on function public.relocation_case_respond(uuid, boolean) from public, anon;
grant execute on function public.relocation_case_respond(uuid, boolean) to authenticated;

create or replace function public.business_relocation_get_case(p_org_id uuid, p_case_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.read');
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  -- Refresh empty org fields from the linked person's plan (fill-null only).
  if v_case.link_status = 'linked' then
    perform public.business_relocation_sync_visible_fields_from_journey(v_case.id);
    select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id;
  end if;
  return public.business_relocation_case_json(v_case, true) || jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'status', t.status, 'due_date', t.due_date, 'sort_order', t.sort_order,
        'assignee', (select jsonb_build_object('id', p.id, 'name', p.full_name) from public.profiles p where p.id = t.assignee_user_id),
        'completed_at', t.completed_at, 'created_at', t.created_at)
        order by case t.status when 'done' then 1 else 0 end, t.sort_order, t.created_at)
      from public.organization_relocation_tasks t where t.case_id = v_case.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'kind', e.kind, 'from_value', e.from_value, 'to_value', e.to_value, 'note', e.note, 'actor_kind', e.actor_kind,
        'actor_name', (select p.full_name from public.profiles p where p.id = e.actor_id), 'created_at', e.created_at)
        order by e.id desc)
      from (select * from public.organization_relocation_events e2 where e2.case_id = v_case.id order by e2.id desc limit 100) e), '[]'::jsonb),
    'employee_progress', public.business_relocation_employee_progress(v_case),
    'linked_plan', public.business_relocation_linked_plan(v_case)
  );
end;
$$;

revoke all on function public.business_relocation_get_case(uuid, uuid) from public, anon;
grant execute on function public.business_relocation_get_case(uuid, uuid) to authenticated;
