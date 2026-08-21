-- Community Management — state-changing operations.
--
-- Every mutation below is the ONLY way its data can change from a session: the
-- underlying tables grant SELECT and nothing else, and profiles' leadership
-- columns stay behind the enforce_admin_status_changes trigger, widened here by
-- exactly one narrow, scope-checked case (a Country Leader managing City Leaders
-- inside their own country) and nothing more.

-- ---------------------------------------------------------------------------
-- 1. Leadership-column trigger: one narrow, scoped widening
-- ---------------------------------------------------------------------------

create or replace function public.community_may_change_leadership(
  p_old_role text, p_old_country uuid, p_old_city text,
  p_new_role text, p_new_country uuid, p_new_city text
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_country uuid;
begin
  -- Only a Country Leader gains anything here. Admins and workers holding the
  -- 'leadership' permission are already allowed by the tiers around this call,
  -- and every other role must fall through to a refusal.
  if public.community_role() <> 'country_leader' then
    return false;
  end if;

  v_country := public.community_scope_country();
  if v_country is null then
    return false;
  end if;

  -- A Country Leader may never create, modify or remove another Country Leader,
  -- and may never touch a profile that currently holds that role. This is the
  -- line that stops city_leader -> country_leader -> global_admin escalation.
  if coalesce(p_old_role, '') = 'leader' or coalesce(p_new_role, '') = 'leader' then
    return false;
  end if;

  if p_new_role = 'coordinator' then
    return p_new_country = v_country
       and nullif(btrim(coalesce(p_new_city, '')), '') is not null
       and (coalesce(p_old_role, 'user') <> 'coordinator' or p_old_country = v_country);
  end if;

  if p_new_role = 'user' then
    return coalesce(p_old_role, '') = 'coordinator' and p_old_country = v_country;
  end if;

  return false;
end;
$$;

revoke all on function public.community_may_change_leadership(text, uuid, text, text, uuid, text)
  from public, anon, authenticated;

-- Tiers 1 and 3 are unchanged from 20260813160000_workers_users_and_leadership_bridge.
-- Tier 2 gains exactly one extra allowance, itself fully scope-checked.
create or replace function public.enforce_admin_status_changes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- Tier 1: identity/privilege fields. Admin only, no worker permission and no
  -- community role ever widens this — it is the one column set that could mint
  -- a new admin.
  if (NEW.role  is distinct from OLD.role
   or NEW.email is distinct from OLD.email)
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only an admin can change privileged profile fields (role/email).';
  end if;

  -- Tier 2: leadership assignment fields. Admin, a worker holding the
  -- 'leadership' permission, or a Country Leader acting on a City Leader inside
  -- their own country (see community_may_change_leadership).
  if (NEW.platform_role         is distinct from OLD.platform_role
   or NEW.leadership_country_id is distinct from OLD.leadership_country_id
   or NEW.leadership_city       is distinct from OLD.leadership_city
   or NEW.appointed_at          is distinct from OLD.appointed_at
   or NEW.appointed_by          is distinct from OLD.appointed_by)
     and auth.uid() is not null
     and not (
       public.is_admin()
       or public.worker_has_permission('leadership')
       or public.community_may_change_leadership(
            OLD.platform_role, OLD.leadership_country_id, OLD.leadership_city,
            NEW.platform_role, NEW.leadership_country_id, NEW.leadership_city)
     ) then
    raise exception 'Only an admin or an authorized worker can change leadership fields.';
  end if;

  -- Tier 3: moderation status fields. Admin, or a worker holding the 'users'
  -- permission. Community-level discipline lives in community_member_status and
  -- deliberately does NOT reach these columns.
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
-- 2. profiles -> assignment ledger sync (so the two can never drift)
-- ---------------------------------------------------------------------------

-- profiles stays the live source of truth for leader/coordinator; this keeps the
-- normalized ledger's history in step no matter which surface made the change —
-- Community Management, the admin Leadership tab, or a direct admin RPC.
create or replace function public.community_sync_role_ledger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_new_role text;
  v_city text;
begin
  if tg_op = 'UPDATE'
     and NEW.platform_role         is not distinct from OLD.platform_role
     and NEW.leadership_country_id is not distinct from OLD.leadership_country_id
     and NEW.leadership_city       is not distinct from OLD.leadership_city then
    return null;
  end if;

  update public.community_role_assignments a
     set status = 'revoked', revoked_at = now(), revoked_by = auth.uid()
   where a.user_id = NEW.id
     and a.status = 'active'
     and a.role in ('country_leader', 'city_leader');

  v_city := nullif(btrim(coalesce(NEW.leadership_city, '')), '');
  v_new_role := case NEW.platform_role
                  when 'leader' then 'country_leader'
                  when 'coordinator' then 'city_leader'
                  else null end;

  -- A coordinator with no city cannot satisfy the ledger's scope constraint;
  -- skip the row rather than blocking the profiles write, and let the audit
  -- record show the gap.
  if v_new_role = 'city_leader' and v_city is null then
    v_new_role := null;
  end if;

  if v_new_role is not null and NEW.leadership_country_id is not null then
    insert into public.community_role_assignments
      (user_id, role, country_id, city, assigned_by, assigned_at, metadata)
    values (
      NEW.id, v_new_role, NEW.leadership_country_id,
      case when v_new_role = 'city_leader' then v_city end,
      coalesce(NEW.appointed_by, auth.uid()), coalesce(NEW.appointed_at, now()),
      jsonb_build_object('source', 'profiles_sync')
    );
  end if;

  perform public.community_audit_write(
    'role_' || case when v_new_role is null then 'revoked' else 'assigned' end,
    'success', NEW.id, 'community_role', null,
    coalesce(NEW.leadership_country_id, case when tg_op = 'UPDATE' then OLD.leadership_country_id end),
    coalesce(v_city, case when tg_op = 'UPDATE' then OLD.leadership_city end), null,
    case when tg_op = 'UPDATE' then jsonb_build_object(
      'platform_role', OLD.platform_role, 'country_id', OLD.leadership_country_id,
      'city', OLD.leadership_city) end,
    jsonb_build_object(
      'platform_role', NEW.platform_role, 'country_id', NEW.leadership_country_id,
      'city', NEW.leadership_city)
  );

  return null;
end;
$$;

drop trigger if exists trg_community_sync_role_ledger on public.profiles;
create trigger trg_community_sync_role_ledger
  after insert or update of platform_role, leadership_country_id, leadership_city
  on public.profiles
  for each row execute function public.community_sync_role_ledger();

-- Backfill the ledger for leaders/coordinators appointed before this module existed.
insert into public.community_role_assignments
  (user_id, role, country_id, city, assigned_by, assigned_at, metadata)
select p.id,
       case p.platform_role when 'leader' then 'country_leader' else 'city_leader' end,
       p.leadership_country_id,
       case when p.platform_role = 'coordinator'
            then nullif(btrim(coalesce(p.leadership_city, '')), '') end,
       p.appointed_by,
       coalesce(p.appointed_at, now()),
       jsonb_build_object('source', 'backfill')
  from public.profiles p
 where p.platform_role in ('leader', 'coordinator')
   and p.leadership_country_id is not null
   and (p.platform_role = 'leader'
        or nullif(btrim(coalesce(p.leadership_city, '')), '') is not null)
   and not exists (
     select 1 from public.community_role_assignments a
      where a.user_id = p.id and a.status = 'active'
        and a.role in ('country_leader', 'city_leader'));

-- ---------------------------------------------------------------------------
-- 3. Role assignment / revocation
-- ---------------------------------------------------------------------------

create or replace function public.community_assign_role(
  p_user_id uuid,
  p_role text,
  p_country_id uuid default null,
  p_city text default null,
  p_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_event record;
  v_perm text;
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_assignment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Explicit allowlist. 'global_admin'/'admin' are not merely absent from the
  -- matrix — they are refused here and audited, because platform admin is
  -- granted through user_roles and must never be reachable from this surface.
  if p_role is null or p_role not in ('country_leader', 'city_leader', 'organizer') then
    perform public.community_audit_write(
      'role_assignment_denied', 'denied', p_user_id, 'community_role', null,
      p_country_id, p_city, p_event_id, null, jsonb_build_object('requested_role', p_role));
    raise exception 'Unsupported role' using errcode = '22023';
  end if;

  if p_user_id is null or not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;

  perform public.community_rate_limit('role.assign', 30, 3600);

  v_perm := case p_role
    when 'country_leader' then 'community.country_leaders.assign'
    when 'city_leader'    then 'community.city_leaders.assign'
    else 'community.organizers.assign' end;

  if p_role = 'organizer' then
    select e.id, e.country_id, e.city into v_event from public.events e where e.id = p_event_id;
    if v_event.id is null then
      raise exception 'Not authorized' using errcode = '42501';  -- never confirm existence
    end if;
    if not public.community_can(v_perm, v_event.country_id, v_event.city, v_event.id) then
      perform public.community_audit_write(
        'role_assignment_denied', 'denied', p_user_id, 'community_role', null,
        v_event.country_id, v_event.city, v_event.id);
      raise exception 'Not authorized' using errcode = '42501';
    end if;
  else
    if p_country_id is null then
      raise exception 'A country is required' using errcode = '22023';
    end if;
    if p_role = 'city_leader' and v_city is null then
      raise exception 'A city is required' using errcode = '22023';
    end if;
    select * into v_scope from public.community_resolve_scope(v_perm, p_country_id, v_city);

    -- Never let a lower role act on someone who outranks it.
    if p_user_id = auth.uid() then
      raise exception 'You cannot assign a leadership role to yourself' using errcode = '42501';
    end if;
    if exists (select 1 from public.user_roles ur where ur.user_id = p_user_id and ur.role = 'admin') then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    if public.community_role() <> 'global_admin'
       and exists (select 1 from public.profiles p where p.id = p_user_id and p.platform_role = 'leader') then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
  end if;

  if p_role = 'country_leader' then
    -- Reuse the existing appointment RPC so its "one National Leader per
    -- country" invariant and its own audit trail keep applying.
    perform public.appoint_national_leader(p_country_id, p_user_id);

  elsif p_role = 'city_leader' then
    if public.is_admin() or public.worker_has_permission('leadership') then
      perform public.add_coordinator(p_country_id, p_user_id, v_city);
    else
      -- Country Leader path: add_coordinator() would refuse them. The write is
      -- still gated by enforce_admin_status_changes, which re-derives the
      -- caller's scope independently of anything checked above.
      update public.profiles
         set platform_role = 'coordinator',
             leadership_country_id = p_country_id,
             leadership_city = v_city,
             appointed_at = now(),
             appointed_by = auth.uid()
       where id = p_user_id;
    end if;

  else
    insert into public.community_role_assignments
      (user_id, role, country_id, event_id, assigned_by, metadata)
    values (p_user_id, 'organizer', v_event.country_id, v_event.id, auth.uid(),
            jsonb_build_object('source', 'community_management'))
    on conflict do nothing
    returning id into v_assignment_id;
  end if;

  -- Leader/city-leader ledger rows and their audit entries are written by the
  -- profiles sync trigger; only the organizer path needs its own record here.
  if p_role = 'organizer' then
    perform public.community_audit_write(
      'role_assigned', 'success', p_user_id, 'community_role', v_assignment_id,
      v_event.country_id, v_event.city, v_event.id, null,
      jsonb_build_object('role', 'organizer'));
  end if;

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'role', p_role,
                            'assignment_id', v_assignment_id);
end;
$$;

revoke all on function public.community_assign_role(uuid, text, uuid, text, uuid) from public, anon;
grant execute on function public.community_assign_role(uuid, text, uuid, text, uuid) to authenticated;

create or replace function public.community_revoke_role(
  p_user_id uuid,
  p_role text,
  p_country_id uuid default null,
  p_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_event record;
  v_perm text;
  v_current record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_role is null or p_role not in ('country_leader', 'city_leader', 'organizer') then
    raise exception 'Unsupported role' using errcode = '22023';
  end if;

  perform public.community_rate_limit('role.revoke', 30, 3600);

  v_perm := case p_role
    when 'country_leader' then 'community.country_leaders.assign'
    when 'city_leader'    then 'community.city_leaders.assign'
    else 'community.organizers.assign' end;

  if p_role = 'organizer' then
    select e.id, e.country_id, e.city into v_event from public.events e where e.id = p_event_id;
    if v_event.id is null or not public.community_can(v_perm, v_event.country_id, v_event.city, v_event.id) then
      perform public.community_audit_write(
        'role_revocation_denied', 'denied', p_user_id, 'community_role', null,
        p_country_id, null, p_event_id);
      raise exception 'Not authorized' using errcode = '42501';
    end if;

    update public.community_role_assignments
       set status = 'revoked', revoked_at = now(), revoked_by = auth.uid()
     where user_id = p_user_id and role = 'organizer'
       and event_id = v_event.id and status = 'active';

    perform public.community_audit_write(
      'role_revoked', 'success', p_user_id, 'community_role', null,
      v_event.country_id, v_event.city, v_event.id,
      jsonb_build_object('role', 'organizer'), null);

    return jsonb_build_object('ok', true, 'user_id', p_user_id, 'role', p_role);
  end if;

  select p.platform_role, p.leadership_country_id, p.leadership_city
    into v_current from public.profiles p where p.id = p_user_id;
  if v_current.platform_role is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;

  select * into v_scope
    from public.community_resolve_scope(v_perm, coalesce(p_country_id, v_current.leadership_country_id),
                                        case when p_role = 'city_leader' then v_current.leadership_city end);

  if v_current.leadership_country_id is distinct from v_scope.country_id then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_role = 'country_leader' then
    if v_current.platform_role <> 'leader' then
      raise exception 'Member is not a Country Leader' using errcode = 'P0002';
    end if;
    perform public.remove_national_leader(v_scope.country_id);
  else
    if v_current.platform_role <> 'coordinator' then
      raise exception 'Member is not a City Leader' using errcode = 'P0002';
    end if;
    if public.is_admin() or public.worker_has_permission('leadership') then
      perform public.remove_coordinator(p_user_id);
    else
      update public.profiles
         set platform_role = 'user', leadership_country_id = null, leadership_city = null,
             appointed_at = null, appointed_by = null
       where id = p_user_id;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'role', p_role);
end;
$$;

revoke all on function public.community_revoke_role(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.community_revoke_role(uuid, text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Community-level member status (never the global account status)
-- ---------------------------------------------------------------------------

create or replace function public.community_set_member_status(
  p_user_id uuid,
  p_status text,
  p_reason text default null,
  p_country_id uuid default null,
  p_city text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_city_key text;
  v_previous text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'Unsupported status' using errcode = '22023';
  end if;
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own community status' using errcode = '42501';
  end if;

  select * into v_scope from public.community_resolve_scope('community.members.manage', p_country_id, p_city);
  v_city_key := public.community_city_key(v_scope.city);

  perform public.community_rate_limit('members.status', 60, 3600);

  if not exists (select 1 from public.community_member_ids(v_scope.country_id, v_city_key) m
                  where m.user_id = p_user_id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', p_user_id, 'community_member_status', null,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  -- Leaders and admins are out of reach of local community discipline.
  if exists (select 1 from public.user_roles ur where ur.user_id = p_user_id and ur.role = 'admin')
     or (public.community_role() <> 'global_admin'
         and exists (select 1 from public.profiles p
                      where p.id = p_user_id and p.platform_role in ('leader', 'coordinator'))) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select status into v_previous from public.community_member_status where user_id = p_user_id;

  -- This suspends participation in local community activity only. The global
  -- account lifecycle (profiles.status / is_banned) stays with the platform
  -- moderation system and is untouched here by design.
  insert into public.community_member_status
    (user_id, status, reason, country_id, city, set_by, set_at)
  values (p_user_id, p_status, nullif(btrim(coalesce(p_reason, '')), ''),
          v_scope.country_id, v_scope.city, auth.uid(), now())
  on conflict (user_id) do update
    set status = excluded.status, reason = excluded.reason,
        country_id = excluded.country_id, city = excluded.city,
        set_by = excluded.set_by, set_at = excluded.set_at;

  perform public.community_audit_write(
    'community_status_changed', 'success', p_user_id, 'community_member_status', null,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', coalesce(v_previous, 'active')),
    jsonb_build_object('status', p_status));

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'status', p_status);
end;
$$;

revoke all on function public.community_set_member_status(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.community_set_member_status(uuid, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Incidents
-- ---------------------------------------------------------------------------

create or replace function public.community_create_incident(
  p_category text,
  p_title text,
  p_description text,
  p_country_id uuid,
  p_city text default null,
  p_severity text default 'medium',
  p_subject_user_id uuid default null,
  p_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_city_key text;
  v_event record;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.incidents.manage', p_country_id, p_city);
  v_city_key := public.community_city_key(v_scope.city);

  perform public.community_rate_limit('incidents.create', 30, 3600);

  if p_event_id is not null then
    select e.id, e.country_id, e.city into v_event from public.events e where e.id = p_event_id;
    if v_event.id is null
       or not public.community_can('community.incidents.manage', v_event.country_id, v_event.city, v_event.id) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
  end if;

  if p_subject_user_id is not null
     and not exists (select 1 from public.community_member_ids(v_scope.country_id, v_city_key) m
                      where m.user_id = p_subject_user_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  -- Only the fields below are ever taken from the caller; status, reporter and
  -- every timestamp are set here.
  insert into public.community_incidents
    (category, severity, title, description, reported_by, subject_user_id,
     country_id, city, event_id, status)
  values (p_category,
          case when p_severity in ('low', 'medium', 'high') then p_severity else 'medium' end,
          btrim(p_title), btrim(p_description), auth.uid(), p_subject_user_id,
          v_scope.country_id, coalesce(v_scope.city, nullif(btrim(coalesce(p_city, '')), '')),
          p_event_id, 'open')
  returning id into v_id;

  insert into public.community_incident_updates (incident_id, author_id, new_status, note)
  values (v_id, auth.uid(), 'open', null);

  perform public.community_audit_write(
    'incident_opened', 'success', p_subject_user_id, 'community_incident', v_id,
    v_scope.country_id, v_scope.city, p_event_id, null,
    jsonb_build_object('category', p_category, 'status', 'open'));

  return jsonb_build_object('ok', true, 'incident_id', v_id);
end;
$$;

revoke all on function public.community_create_incident(text, text, text, uuid, text, text, uuid, uuid) from public, anon;
grant execute on function public.community_create_incident(text, text, text, uuid, text, text, uuid, uuid) to authenticated;

create or replace function public.community_update_incident(
  p_incident_id uuid,
  p_status text,
  p_note text default null,
  p_resolution text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_incident record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_status not in ('open', 'under_review', 'resolved', 'escalated', 'dismissed') then
    raise exception 'Unsupported status' using errcode = '22023';
  end if;

  select i.* into v_incident from public.community_incidents i where i.id = p_incident_id;
  if v_incident.id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if not public.community_can('community.incidents.manage',
                              v_incident.country_id, v_incident.city, v_incident.event_id) then
    perform public.community_audit_write(
      'incident_update_denied', 'denied', v_incident.subject_user_id, 'community_incident',
      p_incident_id, v_incident.country_id, v_incident.city, v_incident.event_id);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  -- Once a case is escalated only a Global Admin may move it again, so a local
  -- leader cannot quietly close an escalation raised against their own area.
  if v_incident.status = 'escalated' and public.community_role() <> 'global_admin' then
    raise exception 'Escalated incidents can only be changed by a platform administrator'
      using errcode = '42501';
  end if;

  perform public.community_rate_limit('incidents.update', 120, 3600);

  update public.community_incidents
     set status = p_status,
         resolution = case when p_status in ('resolved', 'dismissed')
                           then nullif(btrim(coalesce(p_resolution, '')), '') else resolution end,
         resolved_by = case when p_status in ('resolved', 'dismissed') then auth.uid() else resolved_by end,
         resolved_at = case when p_status in ('resolved', 'dismissed') then now() else resolved_at end,
         updated_at = now()
   where id = p_incident_id;

  insert into public.community_incident_updates
    (incident_id, author_id, previous_status, new_status, note)
  values (p_incident_id, auth.uid(), v_incident.status, p_status,
          nullif(btrim(coalesce(p_note, '')), ''));

  perform public.community_audit_write(
    case when p_status = 'escalated' then 'incident_escalation' else 'incident_' || p_status end,
    'success', v_incident.subject_user_id, 'community_incident', p_incident_id,
    v_incident.country_id, v_incident.city, v_incident.event_id,
    jsonb_build_object('status', v_incident.status),
    jsonb_build_object('status', p_status));

  return jsonb_build_object('ok', true, 'incident_id', p_incident_id, 'status', p_status);
end;
$$;

revoke all on function public.community_update_incident(uuid, text, text, text) from public, anon;
grant execute on function public.community_update_incident(uuid, text, text, text) to authenticated;

create or replace function public.community_incidents_list(
  p_country_id uuid,
  p_city text default null,
  p_status text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  incident_id uuid, category text, severity text, title text, description text,
  status text, city text, event_id uuid, event_title text,
  subject_user_id uuid, subject_name text, reporter_name text,
  resolution text, created_at timestamptz, updated_at timestamptz, total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;
  select * into v_scope from public.community_resolve_scope('community.incidents.read', p_country_id, p_city);
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select i.* from public.community_incidents i
     where i.country_id = v_scope.country_id
       and (v_city_key is null or i.city_key = v_city_key)
       and (p_status is null or i.status = p_status)
  ), counted as (select count(*) as n from base)
  select b.id, b.category, b.severity, b.title, b.description, b.status, b.city,
         b.event_id, e.title, b.subject_user_id, sp.full_name, rp.full_name,
         b.resolution, b.created_at, b.updated_at, c.n
    from base b cross join counted c
    left join public.events e on e.id = b.event_id
    left join public.profiles sp on sp.id = b.subject_user_id
    left join public.profiles rp on rp.id = b.reported_by
   order by b.created_at desc
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_incidents_list(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.community_incidents_list(uuid, text, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Operational reports
-- ---------------------------------------------------------------------------

create or replace function public.community_create_report(
  p_report_type text,
  p_title text,
  p_country_id uuid,
  p_city text default null,
  p_period_start date default null,
  p_period_end date default null,
  p_problems text default null,
  p_needs text default null,
  p_feedback text default null,
  p_challenges text default null,
  p_recommendations text default null,
  p_priorities text default null,
  p_submit boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_stats jsonb;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_report_type not in ('monthly_country', 'city_activity', 'event_followup', 'community_growth') then
    raise exception 'Unsupported report type' using errcode = '22023';
  end if;
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.reports.create', p_country_id, p_city);
  perform public.community_rate_limit('reports.create', 20, 3600);

  -- Statistics are snapshotted from live data rather than typed in by hand, so
  -- a report can never disagree with the events/attendance it describes.
  v_stats := public.community_overview(v_scope.country_id, v_scope.city);

  insert into public.community_reports
    (report_type, title, country_id, city, period_start, period_end,
     problems, needs, feedback, challenges, recommendations, priorities,
     stats, status, created_by, submitted_at)
  values (p_report_type, btrim(p_title), v_scope.country_id, v_scope.city,
          p_period_start, p_period_end,
          nullif(btrim(coalesce(p_problems, '')), ''),
          nullif(btrim(coalesce(p_needs, '')), ''),
          nullif(btrim(coalesce(p_feedback, '')), ''),
          nullif(btrim(coalesce(p_challenges, '')), ''),
          nullif(btrim(coalesce(p_recommendations, '')), ''),
          nullif(btrim(coalesce(p_priorities, '')), ''),
          v_stats,
          case when p_submit then 'submitted' else 'draft' end,
          auth.uid(),
          case when p_submit then now() end)
  returning id into v_id;

  perform public.community_audit_write(
    case when p_submit then 'report_submitted' else 'report_created' end,
    'success', null, 'community_report', v_id,
    v_scope.country_id, v_scope.city, null, null,
    jsonb_build_object('report_type', p_report_type));

  return jsonb_build_object('ok', true, 'report_id', v_id);
end;
$$;

revoke all on function public.community_create_report(text, text, uuid, text, date, date, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.community_create_report(text, text, uuid, text, date, date, text, text, text, text, text, text, boolean) to authenticated;

create or replace function public.community_reports_list(
  p_country_id uuid,
  p_city text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  report_id uuid, report_type text, title text, city text,
  period_start date, period_end date, status text,
  author_name text, stats jsonb, problems text, needs text, feedback text,
  challenges text, recommendations text, priorities text,
  created_at timestamptz, submitted_at timestamptz, total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;
  select * into v_scope from public.community_resolve_scope('community.reports.read', p_country_id, p_city);
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select r.* from public.community_reports r
     where r.country_id = v_scope.country_id
       and (v_city_key is null or r.city_key = v_city_key)
  ), counted as (select count(*) as n from base)
  select b.id, b.report_type, b.title, b.city, b.period_start, b.period_end, b.status,
         ap.full_name, b.stats, b.problems, b.needs, b.feedback, b.challenges,
         b.recommendations, b.priorities, b.created_at, b.submitted_at, c.n
    from base b cross join counted c
    left join public.profiles ap on ap.id = b.created_by
   order by b.created_at desc
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_reports_list(uuid, text, integer, integer) from public, anon;
grant execute on function public.community_reports_list(uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Scoped communications (delivery reuses public.notifications)
-- ---------------------------------------------------------------------------

create or replace function public.community_send_communication(
  p_scope text,
  p_subject text,
  p_body text,
  p_country_id uuid default null,
  p_city text default null,
  p_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  -- Scalars rather than a record: a not-yet-assigned record has an
  -- indeterminate tuple structure, so even a guarded `v_event.id` inside a CASE
  -- raises 55000 on the country/city paths where no event is ever loaded.
  v_event_id uuid;
  v_event_country uuid;
  v_event_city text;
  v_city_key text;
  v_country uuid;
  v_city text;
  v_id uuid;
  v_count integer := 0;
  v_subject text := nullif(btrim(coalesce(p_subject, '')), '');
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_scope not in ('country', 'city', 'event') then
    raise exception 'Unsupported scope' using errcode = '22023';
  end if;
  if v_subject is null or v_body is null then
    raise exception 'A subject and a message are required' using errcode = '22023';
  end if;
  if length(v_subject) > 200 or length(v_body) > 4000 then
    raise exception 'Message is too long' using errcode = '22023';
  end if;

  -- Deliberately strict: bulk messaging is the most abusable action here.
  perform public.community_rate_limit('communications.send', 5, 3600);

  if p_scope = 'event' then
    select e.id, e.country_id, e.city into v_event_id, v_event_country, v_event_city
      from public.events e where e.id = p_event_id;
    if v_event_id is null
       or not public.community_can('community.communications.send', v_event_country, v_event_city, v_event_id) then
      perform public.community_audit_write(
        'communication_denied', 'denied', null, 'community_communication', null,
        p_country_id, p_city, p_event_id);
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    v_country := v_event_country;
    v_city := v_event_city;
  else
    if p_country_id is null then
      raise exception 'A country is required' using errcode = '22023';
    end if;
    select * into v_scope
      from public.community_resolve_scope('community.communications.send', p_country_id,
                                          case when p_scope = 'city' then p_city end);
    v_country := v_scope.country_id;
    v_city := v_scope.city;
    if p_scope = 'city' and v_city is null then
      raise exception 'A city is required' using errcode = '22023';
    end if;
    if v_country is null then
      -- The global scope has no recipient set; a Global Admin still picks a country.
      raise exception 'A country is required' using errcode = '22023';
    end if;
  end if;

  v_city_key := public.community_city_key(v_city);

  insert into public.community_communications
    (actor_id, scope, country_id, city, event_id, subject, body)
  values (auth.uid(), p_scope, v_country,
          case when p_scope = 'country' then null else v_city end,
          v_event_id,
          v_subject, v_body)
  returning id into v_id;

  -- Delivered through the platform's existing notification pipeline; in-app only
  -- (email_status 'skip'), exactly like notify_new_event(). The recipient list is
  -- never returned to the caller.
  with recipients as (
    select m.user_id from public.community_member_ids(
             v_country, case when p_scope = 'city' then v_city_key end) m
     where p_scope <> 'event'
    union
    select ep.user_id from public.event_participants ep
     where p_scope = 'event' and ep.event_id = v_event_id and ep.status <> 'cancelou'
  ), inserted as (
    insert into public.notifications
      (user_id, type, title, content, status, email_status, link_path, scheduled_for, is_read, dedupe_key)
    select r.user_id, 'community_message', v_subject, v_body, 'pending', 'skip',
           '/notifications', now(), false, 'community_msg_' || v_id::text || '_' || r.user_id::text
      from recipients r
     where r.user_id <> auth.uid()
     limit 5000
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*)::integer into v_count from inserted;

  update public.community_communications set recipient_count = v_count where id = v_id;

  perform public.community_audit_write(
    'communication_sent', 'success', null, 'community_communication', v_id,
    v_country, v_city, v_event_id, null,
    jsonb_build_object('scope', p_scope, 'recipients', v_count));

  return jsonb_build_object('ok', true, 'communication_id', v_id, 'recipients', v_count);
end;
$$;

revoke all on function public.community_send_communication(text, text, text, uuid, text, uuid) from public, anon;
grant execute on function public.community_send_communication(text, text, text, uuid, text, uuid) to authenticated;

create or replace function public.community_communications_list(
  p_country_id uuid,
  p_city text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  communication_id uuid, scope text, city text, event_id uuid, event_title text,
  subject text, body text, recipient_count integer, actor_name text,
  created_at timestamptz, total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if p_country_id is null then
    raise exception 'A country is required' using errcode = '22023';
  end if;
  select * into v_scope from public.community_resolve_scope('community.communications.send', p_country_id, p_city);
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select cc.* from public.community_communications cc
     where cc.country_id = v_scope.country_id
       and (v_city_key is null or cc.city_key = v_city_key or cc.city_key is null)
  ), counted as (select count(*) as n from base)
  select b.id, b.scope, b.city, b.event_id, e.title, b.subject, b.body,
         b.recipient_count, ap.full_name, b.created_at, c.n
    from base b cross join counted c
    left join public.events e on e.id = b.event_id
    left join public.profiles ap on ap.id = b.actor_id
   order by b.created_at desc
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_communications_list(uuid, text, integer, integer) from public, anon;
grant execute on function public.community_communications_list(uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Audit history reader
-- ---------------------------------------------------------------------------

create or replace function public.community_audit_list(
  p_country_id uuid default null,
  p_city text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  audit_id bigint, actor_id uuid, actor_name text, actor_role text, action text,
  target_user_id uuid, target_name text, target_resource text, target_id uuid,
  city text, event_id uuid, previous_state jsonb, new_state jsonb, outcome text,
  created_at timestamptz, total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select * into v_scope from public.community_resolve_scope('community.audit.read', p_country_id, p_city);
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select al.* from public.community_audit_log al
     where (v_scope.country_id is null or al.country_id = v_scope.country_id)
       and (v_city_key is null or al.city_key = v_city_key)
  ), counted as (select count(*) as n from base)
  select b.id, b.actor_id, ap.full_name, b.actor_role, b.action, b.target_user_id,
         tp.full_name, b.target_resource, b.target_id, b.city, b.event_id,
         b.previous_state, b.new_state, b.outcome, b.created_at, c.n
    from base b cross join counted c
    left join public.profiles ap on ap.id = b.actor_id
    left join public.profiles tp on tp.id = b.target_user_id
   order by b.created_at desc
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_audit_list(uuid, text, integer, integer) from public, anon;
grant execute on function public.community_audit_list(uuid, text, integer, integer) to authenticated;
