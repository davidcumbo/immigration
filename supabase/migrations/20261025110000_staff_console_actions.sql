-- The staff console's decisions as server functions (the owner, 2026-10-25: every admin and
-- employee page must work properly).
--
-- The console wrote reports, activation requests, business pages and profiles straight from the
-- browser. Row security lets only some administrators make those writes, so a worker's click
-- changed nothing while the page said it had: an activation "approved" left the account
-- deactivated, a report "resolved with a ban" banned nobody. Each function below makes one
-- decision whole, inside one transaction, checks who may make it, refuses a decision already
-- taken, and logs it the way worker_manage_user does.
--
-- Every one needs a second-factor session (aal2), as every staff console session has.
--
-- Who may do what (the same rules the tables already hold):
--   reports      an administrator, or a worker with 'reports'; banning the reported person is
--                worker_manage_user's own power (an administrator, or a worker who also has 'users').
--   activations  an administrator, or a worker with 'activations', decides a request; reactivating
--                the account itself also takes worker_manage_user's power ('users', as the profiles
--                guard enforce_admin_status_changes holds), and turning a business page back on stays
--                an administrator's decision (business_moderation_guard).
--   businesses   an administrator, or a worker with 'businesses', may deactivate a page; only an
--                administrator reactivates or deletes one.

create or replace function public.staff_resolve_report(p_report_id uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_report public.reports%rowtype;
  v_status text;
begin
  if not (public.is_admin() or public.worker_has_permission('reports'))
     or coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('resolve', 'dismiss', 'ban') then
    raise exception 'Invalid action' using errcode = '22023';
  end if;
  select * into v_report from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found' using errcode = 'P0002';
  end if;
  if v_report.status is distinct from 'pending' then
    raise exception 'Report already decided' using errcode = '55000';
  end if;

  if p_action = 'ban' then
    if v_report.reported_user_id is null then
      raise exception 'Nobody to ban' using errcode = '22023';
    end if;
    perform public.worker_manage_user(v_report.reported_user_id, 'ban', 'report ' || p_report_id::text, null);
  end if;

  v_status := case when p_action = 'dismiss' then 'dismissed' else 'resolved' end;
  update public.reports set status = v_status where id = p_report_id;
  perform public.worker_log_action('reports', p_action, 'report', p_report_id);
  perform public.fin_audit('staff_report_action', 'report', p_report_id, jsonb_build_object('action', p_action));
  return jsonb_build_object('ok', true, 'report_id', p_report_id, 'status', v_status);
end;
$$;

create or replace function public.staff_review_activation(p_request_id uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_request public.activation_requests%rowtype;
  v_status text;
  v_banned boolean;
begin
  if not (public.is_admin() or public.worker_has_permission('activations'))
     or coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('approve', 'reject') then
    raise exception 'Invalid action' using errcode = '22023';
  end if;
  select * into v_request from public.activation_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
  if v_request.status is distinct from 'pending' then
    raise exception 'Request already decided' using errcode = '55000';
  end if;

  if p_action = 'approve' then
    if v_request.business_id is not null then
      if not public.is_admin() then
        raise exception 'Only an admin can reactivate a business' using errcode = '42501';
      end if;
      select status into v_status from public.business_profiles where id = v_request.business_id for update;
      if not found then
        raise exception 'Business not found' using errcode = 'P0002';
      end if;
      if v_status = 'deactivated' then
        update public.business_profiles
           set status = 'active', deactivated_until = null, deactivation_reason = null
         where id = v_request.business_id;
      elsif v_status is distinct from 'active' then
        -- A page waiting for approval goes through Aprovações, not through a reactivation.
        raise exception 'Business is not deactivated' using errcode = '55000';
      end if;
    else
      select status, coalesce(is_banned, false) into v_status, v_banned
        from public.profiles where id = v_request.user_id for update;
      if not found then
        raise exception 'User not found' using errcode = 'P0002';
      end if;
      -- Lifts a deactivation only: a ban is not undone from a request.
      if v_banned or v_status = 'banned' then
        raise exception 'Banned account' using errcode = '55000';
      end if;
      -- Changing an account's status is worker_manage_user's power (an administrator, or a worker
      -- with 'users'), the rule the profiles guard enforce_admin_status_changes holds.
      if v_status = 'deactivated' then
        perform public.worker_manage_user(v_request.user_id, 'activate', null, null);
      end if;
    end if;
  end if;

  -- 'approved', as activation_requests_status_check allows (the console used to write 'active',
  -- which the check refused: approving never worked).
  v_status := case when p_action = 'approve' then 'approved' else 'rejected' end;
  update public.activation_requests set status = v_status, updated_at = now() where id = p_request_id;
  perform public.worker_log_action('activations', p_action, 'activation_request', p_request_id);
  perform public.fin_audit('staff_activation_action', 'activation_request', p_request_id, jsonb_build_object('action', p_action));
  return jsonb_build_object('ok', true, 'request_id', p_request_id, 'status', v_status);
end;
$$;

create or replace function public.staff_set_business_status(p_business_id uuid, p_action text, p_reason text default null, p_months integer default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_admin boolean := public.is_admin();
  v_status text;
begin
  if not (v_admin or public.worker_has_permission('businesses'))
     or coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('activate', 'deactivate', 'delete') then
    raise exception 'Invalid action' using errcode = '22023';
  end if;
  if p_action in ('activate', 'delete') and not v_admin then
    raise exception 'Only an admin can reactivate or delete a business' using errcode = '42501';
  end if;
  if p_action = 'deactivate' and p_months is not null and (p_months < 1 or p_months > 120) then
    raise exception 'Invalid period' using errcode = '22023';
  end if;
  select status into v_status from public.business_profiles where id = p_business_id for update;
  if not found then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;

  if p_action = 'delete' then
    delete from public.business_profiles where id = p_business_id;
  elsif p_action = 'activate' then
    -- Pages waiting for approval are approved in Aprovações, where the decision is recorded.
    if v_status is distinct from 'deactivated' then
      raise exception 'Business is not deactivated' using errcode = '55000';
    end if;
    update public.business_profiles
       set status = 'active', deactivated_until = null, deactivation_reason = null
     where id = p_business_id;
  else
    update public.business_profiles
       set status = 'deactivated',
           deactivated_until = now() + make_interval(months => coalesce(p_months, 1)),
           deactivation_reason = nullif(btrim(p_reason), '')
     where id = p_business_id;
  end if;

  perform public.worker_log_action('businesses', p_action, 'business', p_business_id);
  perform public.fin_audit('staff_business_action', 'business', p_business_id, jsonb_build_object('action', p_action));
  return jsonb_build_object('ok', true, 'business_id', p_business_id, 'action', p_action);
end;
$$;

revoke all on function public.staff_resolve_report(uuid, text) from public, anon;
revoke all on function public.staff_review_activation(uuid, text) from public, anon;
revoke all on function public.staff_set_business_status(uuid, text, text, integer) from public, anon;
grant execute on function public.staff_resolve_report(uuid, text) to authenticated;
grant execute on function public.staff_review_activation(uuid, text) to authenticated;
grant execute on function public.staff_set_business_status(uuid, text, text, integer) to authenticated;
