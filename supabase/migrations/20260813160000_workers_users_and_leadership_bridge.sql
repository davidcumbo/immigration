-- Bridges the 'users', 'ai_credits' and 'leadership' worker permissions into
-- their respective existing admin-only gates.
--
-- enforce_admin_status_changes (Stage 0 security hardening, 20260724) blocks
-- ANY authenticated non-admin from changing a set of privileged `profiles`
-- columns — it fires on the table regardless of who issued the UPDATE, so
-- even a SECURITY DEFINER RPC calling into a worker-authorized action still
-- gets blocked by it (SECURITY DEFINER changes which role's *grants* apply,
-- it does NOT change what auth.uid() returns). It's split into three tiers
-- here instead of one blanket admin-only check, so granting a worker the
-- 'users' permission can never be used to also change `role`/`email`, and
-- granting 'leadership' can never be used to change account status/ban.

create or replace function public.enforce_admin_status_changes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- Tier 1: identity/privilege fields. Admin only, no worker permission ever
  -- widens this — this is the one column set that could mint a new admin.
  if (NEW.role  is distinct from OLD.role
   or NEW.email is distinct from OLD.email)
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only an admin can change privileged profile fields (role/email).';
  end if;

  -- Tier 2: leadership assignment fields. Admin, or a worker holding the
  -- 'leadership' permission (add_coordinator/appoint_national_leader/etc.).
  if (NEW.platform_role         is distinct from OLD.platform_role
   or NEW.leadership_country_id is distinct from OLD.leadership_country_id
   or NEW.leadership_city       is distinct from OLD.leadership_city
   or NEW.appointed_at          is distinct from OLD.appointed_at
   or NEW.appointed_by          is distinct from OLD.appointed_by)
     and auth.uid() is not null
     and not (public.is_admin() or public.worker_has_permission('leadership')) then
    raise exception 'Only an admin or an authorized worker can change leadership fields.';
  end if;

  -- Tier 3: moderation status fields. Admin, or a worker holding the 'users'
  -- permission (ban/activate/deactivate via worker_manage_user).
  if (NEW.status    is distinct from OLD.status
   or NEW.is_banned is distinct from OLD.is_banned)
     and auth.uid() is not null
     and not (public.is_admin() or public.worker_has_permission('users')) then
    raise exception 'Only an admin or an authorized worker can change status/ban fields.';
  end if;

  return NEW;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 'users' permission: the RPC handleUserAction/confirmDeactivation now call
-- instead of raw supabase.from('profiles').update(...). Admins keep every
-- action including delete; workers are scoped to ban/activate/deactivate.
-- ---------------------------------------------------------------------------

create or replace function public.worker_manage_user(
  p_user_id uuid,
  p_action text,
  p_reason text default null,
  p_months integer default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_is_admin boolean := public.is_admin();
  v_until timestamptz;
begin
  if not (v_is_admin or public.worker_has_permission('users')) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_action not in ('ban', 'activate', 'deactivate', 'delete') then
    raise exception 'Invalid action' using errcode = '22023';
  end if;
  if p_action = 'delete' and not v_is_admin then
    raise exception 'Only an admin can delete a user' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  if p_action = 'delete' then
    delete from public.profiles where id = p_user_id;
  elsif p_action = 'ban' then
    update public.profiles set status = 'banned', is_banned = true where id = p_user_id;
  elsif p_action = 'activate' then
    update public.profiles set status = 'active', is_banned = false, deactivated_until = null where id = p_user_id;
  elsif p_action = 'deactivate' then
    v_until := now() + make_interval(months => coalesce(p_months, 1));
    update public.profiles
    set status = 'deactivated', deactivated_until = v_until, deactivation_reason = p_reason
    where id = p_user_id;
  end if;

  perform public.worker_log_action('users', p_action, 'profile', p_user_id);
  perform public.fin_audit('worker_user_action', 'profile', p_user_id, jsonb_build_object('action', p_action));

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'action', p_action);
end;
$$;

revoke all on function public.worker_manage_user(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.worker_manage_user(uuid, text, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 'ai_credits' permission
-- ---------------------------------------------------------------------------

create or replace function public.admin_grant_credits(p_user_id uuid, p_amount integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_new_balance INT;
    v_transaction_id UUID;
    v_type TEXT;
BEGIN
    IF NOT (public.is_admin() OR public.worker_has_permission('ai_credits')) THEN
        RAISE EXCEPTION 'Apenas um administrador pode ajustar créditos.' USING ERRCODE = '42501';
    END IF;

    IF p_amount = 0 THEN
        RAISE EXCEPTION 'O valor do ajuste não pode ser zero.' USING ERRCODE = '22023';
    END IF;

    IF p_reason IS NULL OR char_length(trim(p_reason)) < 3 THEN
        RAISE EXCEPTION 'É necessário indicar um motivo para o ajuste.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    -- Clamped at 0, never forced negative — the requested amount is still logged in full below.
    UPDATE public.ai_credit_wallets
    SET balance = GREATEST(balance + p_amount, 0),
        lifetime_purchased = lifetime_purchased + GREATEST(p_amount, 0)
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    v_type := CASE WHEN p_amount > 0 THEN 'admin_grant' ELSE 'admin_adjustment' END;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, v_type, p_amount, v_new_balance, p_reason, auth.uid())
    RETURNING id INTO v_transaction_id;

    PERFORM public.worker_log_action('ai_credits', v_type, 'ai_credit_wallet', p_user_id);

    RETURN jsonb_build_object('success', true, 'new_balance', v_new_balance, 'transaction_id', v_transaction_id);
END;
$function$;

drop policy if exists "Admins can manage AI credit costs" on public.ai_credit_costs;
create policy "Admins can manage AI credit costs"
  on public.ai_credit_costs for all to authenticated
  using (public.is_admin() or public.worker_has_permission('ai_credits'))
  with check (public.is_admin() or public.worker_has_permission('ai_credits'));

drop policy if exists "Admins can manage AI credit packages" on public.ai_credit_packages;
create policy "Admins can manage AI credit packages"
  on public.ai_credit_packages for all to authenticated
  using (public.is_admin() or public.worker_has_permission('ai_credits'))
  with check (public.is_admin() or public.worker_has_permission('ai_credits'));

-- ---------------------------------------------------------------------------
-- 'leadership' permission
-- ---------------------------------------------------------------------------

create or replace function public.add_coordinator(p_country_id uuid, p_user_id uuid, p_city text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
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

  perform public.worker_log_action('leadership', 'coordinator_added', 'profile', p_user_id);

  return jsonb_build_object('user_id', p_user_id, 'country_id', p_country_id, 'city', v_city, 'platform_role', 'coordinator');
end;
$function$;

create or replace function public.remove_coordinator(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role text;
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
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

  perform public.worker_log_action('leadership', 'coordinator_removed', 'profile', p_user_id);

  return jsonb_build_object('user_id', p_user_id, 'removed', true);
end;
$function$;

create or replace function public.appoint_national_leader(p_country_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_existing_leader uuid;
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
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

  perform public.worker_log_action('leadership', 'leader_appointed', 'profile', p_user_id);

  return jsonb_build_object('user_id', p_user_id, 'country_id', p_country_id, 'platform_role', 'leader');
end;
$function$;

create or replace function public.remove_national_leader(p_country_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_leader uuid;
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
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

  perform public.worker_log_action('leadership', 'leader_removed', 'profile', v_leader);

  return jsonb_build_object('country_id', p_country_id, 'removed_user_id', v_leader);
end;
$function$;

create or replace function public.replace_national_leader(p_country_id uuid, p_new_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_current_leader uuid;
  v_result jsonb;
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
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

  perform public.worker_log_action('leadership', 'leader_replaced', 'profile', p_new_user_id);

  return v_result;
end;
$function$;

create or replace function public.update_coordinator_city(p_user_id uuid, p_new_city text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_city text := nullif(btrim(coalesce(p_new_city, '')), '');
  v_role text;
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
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

  perform public.worker_log_action('leadership', 'coordinator_city_updated', 'profile', p_user_id);

  return jsonb_build_object('user_id', p_user_id, 'city', v_city);
end;
$function$;
