-- The rest of the codebase's admin checks (is_admin(), used by every other
-- RLS policy and RPC) read from public.user_roles, not profiles.role. The
-- events module's own admin checks were written against profiles.role
-- directly, which drifts from the canonical source of truth. Align them.

drop policy if exists events_insert on public.events;
create policy events_insert on public.events
  for insert to authenticated
  with check (
    organizer_id = (select auth.uid())
    and (
      (select public.is_admin())
      or (select platform_role from public.profiles where id = (select auth.uid())) in ('leader','coordinator')
    )
  );

create or replace function public.checkin_participant(p_registration_id uuid, p_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.event_participants%rowtype;
  v_organizer_id uuid;
  v_country_id uuid;
  v_caller_platform_role text;
  v_caller_leadership_country uuid;
begin
  select ep.* into v_row from public.event_participants ep where ep.id = p_registration_id for update;
  if not found then
    raise exception 'Inscrição não encontrada' using errcode = 'P0002';
  end if;

  select organizer_id, country_id into v_organizer_id, v_country_id
  from public.events where id = v_row.event_id;

  select platform_role, leadership_country_id
  into v_caller_platform_role, v_caller_leadership_country
  from public.profiles where id = (select auth.uid());

  if not (
    (select public.is_admin())
    or (select auth.uid()) = v_organizer_id
    or (v_caller_platform_role in ('leader', 'coordinator') and v_caller_leadership_country = v_country_id)
  ) then
    raise exception 'Sem permissão para fazer check-in neste evento' using errcode = '42501';
  end if;

  if p_code is not null and p_code <> v_row.qr_code then
    raise exception 'Código QR inválido' using errcode = '22023';
  end if;

  if v_row.status = 'presente' then
    raise exception 'Este código já foi utilizado' using errcode = 'P0001';
  end if;

  if v_row.status = 'cancelou' then
    raise exception 'Esta inscrição foi cancelada' using errcode = 'P0001';
  end if;

  update public.event_participants
  set status = 'presente', checkin_at = now(), checkin_by = (select auth.uid())
  where id = p_registration_id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.mark_no_show(p_registration_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.event_participants%rowtype;
  v_organizer_id uuid;
  v_country_id uuid;
  v_caller_platform_role text;
  v_caller_leadership_country uuid;
begin
  select ep.* into v_row from public.event_participants ep where ep.id = p_registration_id for update;
  if not found then
    raise exception 'Inscrição não encontrada' using errcode = 'P0002';
  end if;

  select organizer_id, country_id into v_organizer_id, v_country_id
  from public.events where id = v_row.event_id;

  select platform_role, leadership_country_id
  into v_caller_platform_role, v_caller_leadership_country
  from public.profiles where id = (select auth.uid());

  if not (
    (select public.is_admin())
    or (select auth.uid()) = v_organizer_id
    or (v_caller_platform_role in ('leader', 'coordinator') and v_caller_leadership_country = v_country_id)
  ) then
    raise exception 'Sem permissão para gerir este evento' using errcode = '42501';
  end if;

  if v_row.status <> 'inscrito' then
    raise exception 'Só é possível marcar como não compareceu quem estava inscrito' using errcode = 'P0001';
  end if;

  update public.event_participants set status = 'nao_compareceu' where id = p_registration_id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.checkin_participant(uuid, text) from public, anon;
revoke all on function public.mark_no_show(uuid) from public, anon;
grant execute on function public.checkin_participant(uuid, text) to authenticated;
grant execute on function public.mark_no_show(uuid) to authenticated;
