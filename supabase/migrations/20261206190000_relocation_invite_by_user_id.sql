-- Advocacia @ search already returns the person's id. Invite by that id so
-- Guardar never fails with "enter a HIMMIH username" after a successful pick.
-- Username remains an optional fallback for older clients / tests.

drop function if exists public.business_relocation_invite_employee(uuid, uuid, text);
drop function if exists public.business_relocation_invite_employee(uuid, uuid, text, uuid);

create function public.business_relocation_invite_employee(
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

  -- Prefer the id from @ search; strip a leading @ if username is the only key.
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

  select o.name into v_org_name from public.organizations o where o.id = p_org_id;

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
    v_org_name || ' quer acompanhar a tua relocação',
    'A organização ' || v_org_name || ' convidou-te a partilhar o progresso do teu plano (etapa e tarefas concluídas). Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres.',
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

-- PostgREST also resolves the 3-arg call shape via defaults; keep an explicit
-- grant path for (uuid,uuid,text) if the catalog still exposes it after replace.
do $$
begin
  if to_regprocedure('public.business_relocation_invite_employee(uuid,uuid,text)') is not null then
    revoke all on function public.business_relocation_invite_employee(uuid, uuid, text) from public, anon;
    grant execute on function public.business_relocation_invite_employee(uuid, uuid, text) to authenticated;
  end if;
end $$;
