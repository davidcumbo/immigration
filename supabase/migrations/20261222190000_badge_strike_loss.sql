-- Two strikes remove the verified badge for 30 days and drop L4 to L3.
-- Staff record a strike; members cannot.

create or replace function public.trust_apply_strike(p_user_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_strikes integer;
  v_level integer;
begin
  if not (
    coalesce(public.is_admin(), false)
    or coalesce(public.worker_has_permission('reports'), false)
    or coalesce(public.worker_has_permission('verifications'), false)
  ) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Forbidden.","hint":"trust_strike_forbidden"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  if p_user_id is null or v_reason is null or char_length(v_reason) > 500 then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"A strike needs a reason.","hint":"trust_strike_reason"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  perform public.trust_ensure_row(p_user_id);
  update public.trust_levels
     set strikes = strikes + 1,
         last_violation_at = now(),
         updated_at = now()
   where user_id = p_user_id
   returning strikes, level into v_strikes, v_level;

  insert into public.moderation_actions (user_id, target_type, target_id, action, reason, points, created_by)
  values (p_user_id, 'account', p_user_id, 'strike', v_reason, 0, auth.uid());

  if v_strikes >= 2 then
    perform set_config('app.specialist_verification_writer', 'on', true);
    update public.business_profiles
       set is_verified = false, updated_at = now()
     where owner_id = p_user_id
       and is_verified is true;
    perform set_config('app.specialist_verification_writer', 'off', true);

    insert into public.restrictions (user_id, feature, until, reason)
    values (p_user_id, 'badge', now() + interval '30 days', v_reason)
    on conflict (user_id, feature) do update
      set until = excluded.until,
          reason = excluded.reason;

    if v_level >= 4 then
      update public.trust_levels set level = 3, updated_at = now() where user_id = p_user_id;
    end if;
  end if;

  return jsonb_build_object('strikes', v_strikes, 'badge_removed', v_strikes >= 2);
end;
$$;

revoke all on function public.trust_apply_strike(uuid, text) from public, anon;
grant execute on function public.trust_apply_strike(uuid, text) to authenticated;

create or replace function public.enforce_badge_hold()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if public.trust_feature_restricted('badge', new.submitted_by) then
    perform public.specialist_refuse(403, 'badge_held', 'specialist: the badge stays withdrawn for 30 days after two strikes');
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_badge_hold on public.specialist_verifications;
create trigger enforce_badge_hold
  before insert on public.specialist_verifications
  for each row execute function public.enforce_badge_hold();
