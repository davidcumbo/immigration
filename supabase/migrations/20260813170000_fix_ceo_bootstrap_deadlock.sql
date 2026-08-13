-- Fixes a bootstrap deadlock in fin_set_employee_role found during behavioral
-- testing: the function required fin_is_ceo() to appoint a CEO, but nobody
-- can ever be fin_is_ceo() before a first CEO is appointed — the outer
-- authorization already allows is_admin() OR fin_is_ceo(), so the platform's
-- existing admin (the only trusted party who can exist at t=0) must be able
-- to use that same outer authorization to appoint the first CEO.

create or replace function public.fin_set_employee_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_is_ceo()) and not (select public.is_admin()) then
    raise exception 'CEO or admin authority only' using errcode = '42501';
  end if;
  if p_role is not null and p_role not in ('employee', 'finance_admin', 'ceo') then
    raise exception 'Invalid financial role' using errcode = '22023';
  end if;

  insert into public.user_roles (user_id, financial_role)
  values (p_user_id, p_role)
  on conflict (user_id) do update set financial_role = excluded.financial_role, updated_at = now();

  perform public.fin_audit('employee_financial_role_set', 'user', p_user_id, jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'financial_role', p_role);
end;
$$;
