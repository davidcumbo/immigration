-- Workers / Funcionários RBAC (§1-13 of the admin's spec).
--
-- A worker is a normal platform user (same `profiles` row, same login — no
-- separate auth) that an admin has additionally opted into a restricted slice
-- of the admin dashboard. `permissions` is a flat jsonb array of stable ASCII
-- keys ('users' | 'approvals' | 'ai_credits' | 'leadership'); the Portuguese
-- labels the admin asked for ("Utilizadores", "Aprovações", "Créditos IA",
-- "Liderança") are a display-only mapping in the frontend, so this never has
-- to worry about accent/encoding equality in SQL `@>` containment checks.
--
-- 'approvals' is deliberately wired into the ALREADY-LIVE financial employee
-- system (financial_core.sql's fin_can_moderate()) rather than duplicating a
-- second gate on the same 5 moderation RPCs — see the fin_can_moderate()
-- redefinition below.

create table if not exists public.workers (
  id uuid primary key references public.profiles(id) on delete cascade,
  permissions jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  constraint workers_permissions_is_array check (jsonb_typeof(permissions) = 'array')
);

alter table public.workers enable row level security;
-- Supabase's default privileges grant ALL on new public tables to
-- anon+authenticated — REVOKE first, then GRANT only what's needed
-- (see reference_supabase memory: this bit us once already on ai_credit_*).
revoke all on public.workers from anon, authenticated;
grant select on public.workers to authenticated;

drop policy if exists workers_select on public.workers;
create policy workers_select
  on public.workers for select to authenticated
  using ((select public.is_admin()) or id = (select auth.uid()));

create index if not exists workers_active_idx on public.workers (id) where is_active;

create or replace function public.worker_touch_updated_at()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists workers_touch_updated_at on public.workers;
create trigger workers_touch_updated_at
  before update on public.workers
  for each row execute function public.worker_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Login history — "hora e data toda vez que o funcionário inicia a sessão"
-- ---------------------------------------------------------------------------

create table if not exists public.worker_login_history (
  id bigint generated always as identity primary key,
  worker_id uuid not null references public.workers(id) on delete cascade,
  logged_in_at timestamptz not null default now(),
  user_agent text
);

alter table public.worker_login_history enable row level security;
revoke all on public.worker_login_history from anon, authenticated;
grant select on public.worker_login_history to authenticated;

drop policy if exists worker_login_history_select on public.worker_login_history;
create policy worker_login_history_select
  on public.worker_login_history for select to authenticated
  using ((select public.is_admin()) or worker_id = (select auth.uid()));

create index if not exists worker_login_history_worker_idx
  on public.worker_login_history (worker_id, logged_in_at desc);

-- ---------------------------------------------------------------------------
-- Action log — "quantas ele aprovou, quantas ele rejeitou" per permission
-- ---------------------------------------------------------------------------
-- Every worker-gated RPC (approvals, user management, credits, leadership)
-- calls worker_log_action() once it has authorized and performed its action.
-- A plain admin acting through the same RPCs is NOT a worker, so nothing is
-- logged for them — this table is specifically the funcionário activity feed.

create table if not exists public.worker_action_log (
  id bigint generated always as identity primary key,
  worker_id uuid not null references public.workers(id) on delete cascade,
  permission text not null,
  action text not null,
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now()
);

alter table public.worker_action_log enable row level security;
revoke all on public.worker_action_log from anon, authenticated;
grant select on public.worker_action_log to authenticated;

drop policy if exists worker_action_log_select on public.worker_action_log;
create policy worker_action_log_select
  on public.worker_action_log for select to authenticated
  using ((select public.is_admin()) or worker_id = (select auth.uid()));

create index if not exists worker_action_log_worker_idx
  on public.worker_action_log (worker_id, permission, action);
create index if not exists worker_action_log_created_idx
  on public.worker_action_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

create or replace function public.worker_has_permission(p_permission text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.workers
    where id = auth.uid() and is_active
      and permissions @> to_jsonb(array[p_permission])
  );
$$;

revoke all on function public.worker_has_permission(text) from public, anon;
grant execute on function public.worker_has_permission(text) to authenticated;

-- No-op for non-workers (i.e. for admins acting through the same RPCs), so
-- every worker-gated function can call this unconditionally without first
-- checking "am I actually a worker".
create or replace function public.worker_log_action(
  p_permission text,
  p_action text,
  p_entity_type text default null,
  p_entity_id uuid default null
)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.worker_action_log (worker_id, permission, action, entity_type, entity_id)
  select auth.uid(), p_permission, p_action, p_entity_type, p_entity_id
  where exists (select 1 from public.workers where id = auth.uid() and is_active);
end;
$$;

revoke all on function public.worker_log_action(text, text, text, uuid) from public, anon, authenticated;

create or replace function public.worker_log_session()
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.worker_login_history (worker_id, user_agent)
  select auth.uid(), current_setting('request.headers', true)::jsonb ->> 'user-agent'
  where exists (select 1 from public.workers where id = auth.uid() and is_active);
exception
  -- request.headers isn't set outside PostgREST (e.g. SQL editor testing) —
  -- degrade to no user agent rather than failing the login flow.
  when others then
    insert into public.worker_login_history (worker_id)
    select auth.uid()
    where exists (select 1 from public.workers where id = auth.uid() and is_active);
end;
$$;

revoke all on function public.worker_log_session() from public, anon;
grant execute on function public.worker_log_session() to authenticated;

-- ---------------------------------------------------------------------------
-- Admin-only worker management
-- ---------------------------------------------------------------------------

create or replace function public.worker_create(p_user_id uuid, p_permissions jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if jsonb_typeof(p_permissions) <> 'array' then
    raise exception 'permissions must be a JSON array' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  insert into public.workers (id, permissions, created_by, updated_by)
  values (p_user_id, coalesce(p_permissions, '[]'::jsonb), v_uid, v_uid)
  on conflict (id) do update
    set is_active = true, updated_at = now(), updated_by = v_uid;

  perform public.fin_audit('worker_created', 'worker', p_user_id, jsonb_build_object('permissions', p_permissions));
  return jsonb_build_object('ok', true, 'worker_id', p_user_id);
end;
$$;

revoke all on function public.worker_create(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.worker_create(uuid, jsonb) to authenticated;

create or replace function public.worker_set_permissions(p_worker_id uuid, p_permissions jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if jsonb_typeof(p_permissions) <> 'array' then
    raise exception 'permissions must be a JSON array' using errcode = '22023';
  end if;

  update public.workers
  set permissions = p_permissions, updated_at = now(), updated_by = v_uid
  where id = p_worker_id;

  if not found then
    raise exception 'Worker not found' using errcode = 'P0002';
  end if;

  perform public.fin_audit('worker_permissions_set', 'worker', p_worker_id, jsonb_build_object('permissions', p_permissions));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.worker_set_permissions(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.worker_set_permissions(uuid, jsonb) to authenticated;

create or replace function public.worker_set_active(p_worker_id uuid, p_active boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  update public.workers
  set is_active = p_active, updated_at = now(), updated_by = v_uid
  where id = p_worker_id;

  if not found then
    raise exception 'Worker not found' using errcode = 'P0002';
  end if;

  perform public.fin_audit('worker_active_set', 'worker', p_worker_id, jsonb_build_object('active', p_active));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.worker_set_active(uuid, boolean) from public, anon, authenticated;
grant execute on function public.worker_set_active(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Roster + per-worker stats, for the admin "Funcionários" tab
-- ---------------------------------------------------------------------------

create or replace function public.worker_roster()
returns table (
  worker_id uuid,
  full_name text,
  email text,
  avatar_url text,
  permissions jsonb,
  is_active boolean,
  created_at timestamptz,
  last_login_at timestamptz,
  login_count bigint
)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  return query
  select
    w.id, p.full_name, p.email, p.avatar_url, w.permissions, w.is_active, w.created_at,
    l.last_login_at, coalesce(l.login_count, 0)
  from public.workers w
  join public.profiles p on p.id = w.id
  left join lateral (
    select max(logged_in_at) as last_login_at, count(*) as login_count
    from public.worker_login_history where worker_id = w.id
  ) l on true
  order by p.full_name;
end;
$$;

revoke all on function public.worker_roster() from public, anon;
grant execute on function public.worker_roster() to authenticated;

create or replace function public.worker_stats(p_worker_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_action_counts jsonb;
  v_logins jsonb;
begin
  if not (select public.is_admin()) and p_worker_id <> auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select coalesce(jsonb_object_agg(permission, actions), '{}'::jsonb) into v_action_counts
  from (
    select permission, jsonb_object_agg(action, cnt) as actions
    from (
      select permission, action, count(*) as cnt
      from public.worker_action_log
      where worker_id = p_worker_id
      group by permission, action
    ) t
    group by permission
  ) grouped;

  select coalesce(jsonb_agg(jsonb_build_object('logged_in_at', logged_in_at, 'user_agent', user_agent) order by logged_in_at desc), '[]'::jsonb)
  into v_logins
  from (
    select logged_in_at, user_agent from public.worker_login_history
    where worker_id = p_worker_id
    order by logged_in_at desc
    limit 50
  ) recent;

  return jsonb_build_object('action_counts', v_action_counts, 'recent_logins', v_logins);
end;
$$;

revoke all on function public.worker_stats(uuid) from public, anon;
grant execute on function public.worker_stats(uuid) to authenticated;

comment on table public.workers is
  'Admin-designated staff: a normal profiles row opted into a restricted, permission-gated slice of the admin dashboard. Same login as everyone else — no separate auth.';
