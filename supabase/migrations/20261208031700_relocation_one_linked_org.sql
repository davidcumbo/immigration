-- A member may share the Painel de Viagem with at most one organization at a
-- time. Accepting a second invitation must fail until they end the current share.
-- UI asks them to terminate first; this is the database backstop.

create unique index if not exists organization_relocation_cases_one_linked_employee
  on public.organization_relocation_cases (employee_user_id)
  where link_status = 'linked' and employee_user_id is not null;

create or replace function public.relocation_case_respond(p_case_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_case public.organization_relocation_cases%rowtype;
  v_name text;
  v_other uuid;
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
    -- Soft lock peers so a double-accept cannot race past the unique index.
    perform 1 from public.organization_relocation_cases c
      where c.employee_user_id = v_uid and c.link_status = 'linked' and c.id <> v_case.id
      for update;
    select c.id into v_other
      from public.organization_relocation_cases c
     where c.employee_user_id = v_uid
       and c.link_status = 'linked'
       and c.id <> v_case.id
     limit 1;
    if v_other is not null then
      raise exception 'business: already_sharing'
        using errcode = 'P0003';
    end if;
    update public.organization_relocation_cases set link_status = 'linked', linked_at = now(), updated_at = now() where id = v_case.id;
    perform public.business_relocation_event(v_case.id, v_case.organization_id, 'linked', null, null, null, 'employee');
    perform public.business_audit('relocation.employee_accepted', v_case.organization_id, 'relocation_case', v_case.id, '{}'::jsonb, 'member');
    begin
      perform public.business_relocation_sync_visible_fields_from_journey(v_case.id);
    exception when others then
      raise warning 'relocation sync after accept failed for %: %', v_case.id, sqlerrm;
    end;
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
      '/conexoes/casos/' || v_case.id::text,
      'relocation-response:' || v_case.id::text || ':' || gen_random_uuid()::text);
  end if;
  return jsonb_build_object('ok', true, 'status', case when coalesce(p_accept, false) then 'linked' else 'declined' end);
end;
$$;

revoke all on function public.relocation_case_respond(uuid, boolean) from public, anon;
grant execute on function public.relocation_case_respond(uuid, boolean) to authenticated;
