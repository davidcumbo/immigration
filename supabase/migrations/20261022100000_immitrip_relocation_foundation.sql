-- Immitrip relocation foundation (2026-10-22): the action plan, milestones, planned budget, the
-- AI immigration assessment with its provenance, the registry of official sources, the member's
-- own audit trail, server-side entitlements and the one read the Intelligent Immigration
-- Dashboard makes. Everything is ADDITIVE: no column is removed or renamed, every existing
-- policy and grant is untouched, and the journey page keeps working exactly as before.
--
-- WHAT IS REUSED. The journey profile (journey_profiles) IS the relocation plan: one row per
-- member with origin, destination, purpose, visa type, budget and the 11-stage current_stage.
-- journey_tasks IS the action plan; it only lacked a status, a priority, a stage and an origin.
-- journey_documents and journey_expenses are the document centre and the real spend. Nothing
-- here duplicates them.
--
-- BACKWARD COMPATIBILITY OF journey_tasks. The journey page inserts {title, is_completed:false}
-- and toggles is_completed. A trigger keeps is_completed and the new status column in step in
-- BOTH directions: is_completed → true sets status 'done'; status 'done' sets is_completed; a
-- task that leaves 'done' is not completed any more. Old rows get status from is_completed.
--
-- PRIVILEGES. This project grants new tables and functions to client roles by default (ALTER
-- DEFAULT PRIVILEGES), so every object below carries an explicit REVOKE, then the one grant it
-- needs. Members read and write only their own rows (RLS); staff-only writes go through
-- SECURITY DEFINER functions that check ai_can_manage(); the assessment can be recorded only
-- with the Worker's HMAC signature (the same Vault key as the signed document verdicts), so no
-- client can forge an "AI assessment" or its sources.
--
-- NOTHING IS INVENTED BY THE DATABASE. The official sources seeded below are the public portals
-- of the authorities they name; verified_at stays NULL until staff confirm each one, and the
-- assessment keeps a cost or a timeline only when it cites one of these ids.

-- ---------------------------------------------------------------------------
-- 0. The 11 canonical stages, as one function (journey_profiles.current_stage CHECK has them)
-- ---------------------------------------------------------------------------
create or replace function public.immitrip_stage_valid(p_stage text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select p_stage is null or p_stage in (
    'planning', 'passport', 'gather_documents', 'apply_visa', 'interview_biometrics', 'consular_review',
    'receive_visa', 'prepare_trip', 'checkin_boarding', 'immigration_destination', 'country_entry'
  );
$$;
revoke all on function public.immitrip_stage_valid(text) from public, anon;
grant execute on function public.immitrip_stage_valid(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. journey_tasks → the action plan
-- ---------------------------------------------------------------------------
alter table public.journey_tasks
  add column if not exists status text not null default 'todo',
  add column if not exists priority text not null default 'normal',
  add column if not exists stage text,
  add column if not exists category text not null default 'other',
  add column if not exists description text,
  add column if not exists source text not null default 'member',
  add column if not exists source_ref uuid,
  add column if not exists sort_order integer not null default 0,
  add column if not exists completed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table public.journey_tasks drop constraint if exists journey_tasks_status_check;
alter table public.journey_tasks add constraint journey_tasks_status_check
  check (status in ('todo', 'in_progress', 'blocked', 'done'));
alter table public.journey_tasks drop constraint if exists journey_tasks_priority_check;
alter table public.journey_tasks add constraint journey_tasks_priority_check
  check (priority in ('low', 'normal', 'high', 'urgent'));
alter table public.journey_tasks drop constraint if exists journey_tasks_stage_check;
alter table public.journey_tasks add constraint journey_tasks_stage_check
  check (public.immitrip_stage_valid(stage));
alter table public.journey_tasks drop constraint if exists journey_tasks_category_check;
alter table public.journey_tasks add constraint journey_tasks_category_check
  check (category in ('documents', 'legal', 'finance', 'housing', 'work', 'study', 'health', 'travel', 'family', 'integration', 'other'));
alter table public.journey_tasks drop constraint if exists journey_tasks_source_check;
alter table public.journey_tasks add constraint journey_tasks_source_check
  check (source in ('member', 'panfilo', 'assessment', 'system'));
alter table public.journey_tasks drop constraint if exists journey_tasks_title_length;
alter table public.journey_tasks add constraint journey_tasks_title_length
  check (char_length(title) between 1 and 200);
alter table public.journey_tasks drop constraint if exists journey_tasks_description_length;
alter table public.journey_tasks add constraint journey_tasks_description_length
  check (description is null or char_length(description) <= 2000);

-- Existing rows: the status their is_completed already says.
update public.journey_tasks set status = 'done', completed_at = coalesce(completed_at, created_at, now())
 where is_completed is true and status <> 'done';

create index if not exists journey_tasks_user_status_idx on public.journey_tasks (user_id, status, sort_order, due_date);

create or replace function public.journey_tasks_sync_status()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    -- The page inserts is_completed only; the tools insert status only. Either decides the other.
    if new.is_completed is true and new.status <> 'done' then
      new.status := 'done';
    elsif new.status = 'done' then
      new.is_completed := true;
    else
      new.is_completed := false;
    end if;
  else
    if new.status is distinct from old.status then
      new.is_completed := (new.status = 'done');
    elsif new.is_completed is distinct from old.is_completed then
      new.status := case when new.is_completed is true then 'done' else 'todo' end;
    end if;
    new.updated_at := now();
  end if;
  new.completed_at := case when new.status = 'done' then coalesce(new.completed_at, now()) else null end;
  return new;
end;
$$;
revoke all on function public.journey_tasks_sync_status() from public, anon, authenticated;

drop trigger if exists journey_tasks_sync_status_trigger on public.journey_tasks;
create trigger journey_tasks_sync_status_trigger
  before insert or update on public.journey_tasks
  for each row execute function public.journey_tasks_sync_status();

-- ---------------------------------------------------------------------------
-- 2. Task dependencies (a task that waits for another)
-- ---------------------------------------------------------------------------
create table if not exists public.journey_task_dependencies (
  task_id uuid not null references public.journey_tasks(id) on delete cascade,
  depends_on_task_id uuid not null references public.journey_tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id)
);
create index if not exists journey_task_dependencies_user_idx on public.journey_task_dependencies (user_id);

alter table public.journey_task_dependencies enable row level security;
revoke all on public.journey_task_dependencies from public, anon, authenticated;
grant select, insert, delete on public.journey_task_dependencies to authenticated;

drop policy if exists journey_task_dependencies_own on public.journey_task_dependencies;
create policy journey_task_dependencies_own on public.journey_task_dependencies
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.journey_tasks t where t.id = task_id and t.user_id = (select auth.uid()))
    and exists (select 1 from public.journey_tasks t where t.id = depends_on_task_id and t.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 3. Milestones
-- ---------------------------------------------------------------------------
create table if not exists public.journey_milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text check (description is null or char_length(description) <= 1000),
  stage text check (public.immitrip_stage_valid(stage)),
  target_date date,
  reached_at timestamptz,
  source text not null default 'member' check (source in ('member', 'panfilo', 'assessment', 'system')),
  source_ref uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists journey_milestones_user_idx on public.journey_milestones (user_id, reached_at, target_date);

alter table public.journey_milestones enable row level security;
revoke all on public.journey_milestones from public, anon, authenticated;
grant select, insert, update, delete on public.journey_milestones to authenticated;

drop policy if exists journey_milestones_own on public.journey_milestones;
create policy journey_milestones_own on public.journey_milestones
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Planned budget items (journey_expenses stays the real spend)
-- ---------------------------------------------------------------------------
create table if not exists public.journey_budget_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 160),
  category text not null default 'other' check (category in (
    'visa_fees', 'documents', 'translation', 'travel', 'housing', 'insurance', 'education', 'living', 'legal', 'other'
  )),
  planned_amount numeric(12, 2) not null check (planned_amount >= 0 and planned_amount <= 100000000),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  stage text check (public.immitrip_stage_valid(stage)),
  notes text check (notes is null or char_length(notes) <= 1000),
  source text not null default 'member' check (source in ('member', 'panfilo', 'assessment', 'system')),
  source_ref uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists journey_budget_items_user_idx on public.journey_budget_items (user_id, category);

alter table public.journey_budget_items enable row level security;
revoke all on public.journey_budget_items from public, anon, authenticated;
grant select, insert, update, delete on public.journey_budget_items to authenticated;

drop policy if exists journey_budget_items_own on public.journey_budget_items;
create policy journey_budget_items_own on public.journey_budget_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. The member's own audit trail (append-only; written only through journey_audit_write)
-- ---------------------------------------------------------------------------
create table if not exists public.journey_audit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor text not null check (actor in ('member', 'panfilo', 'system', 'staff')),
  action text not null check (action ~ '^[a-z0-9_.]{3,80}$'),
  entity text not null check (entity ~ '^[a-z_]{3,40}$'),
  entity_id uuid,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 4096),
  created_at timestamptz not null default now()
);
create index if not exists journey_audit_events_user_idx on public.journey_audit_events (user_id, created_at desc);

alter table public.journey_audit_events enable row level security;
revoke all on public.journey_audit_events from public, anon, authenticated;
grant select on public.journey_audit_events to authenticated;

drop policy if exists journey_audit_events_select_own on public.journey_audit_events;
create policy journey_audit_events_select_own on public.journey_audit_events
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.journey_audit_write(
  p_actor text,
  p_action text,
  p_entity text,
  p_entity_id uuid default null,
  p_details jsonb default '{}'::jsonb
)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  -- A member may record what they or Panfilo did; "system" and "staff" are never a client's claim.
  if p_actor not in ('member', 'panfilo') then
    raise exception 'Ator inválido.' using errcode = '22023';
  end if;
  insert into public.journey_audit_events (user_id, actor, action, entity, entity_id, details)
  values (v_uid, p_actor, p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.journey_audit_write(text, text, text, uuid, jsonb) from public, anon;
grant execute on function public.journey_audit_write(text, text, text, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Writes the tools and the dashboard make: validated in one place, audited in the same transaction
-- ---------------------------------------------------------------------------
create or replace function public.immitrip_text(p_value jsonb, p_min integer, p_max integer, p_what text)
returns text language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    v := null;
  elsif jsonb_typeof(p_value) <> 'string' then
    raise exception '% inválido.', p_what using errcode = '22023';
  else
    v := nullif(btrim(p_value #>> '{}'), '');
  end if;
  if v is null then
    if p_min > 0 then
      raise exception '% em falta.', p_what using errcode = '22023';
    end if;
    return null;
  end if;
  if char_length(v) < p_min or char_length(v) > p_max then
    raise exception '% deve ter entre % e % caracteres.', p_what, p_min, p_max using errcode = '22023';
  end if;
  return v;
end;
$$;
-- A pure validator with no data access: the SECURITY INVOKER writers below run it as the member.
revoke all on function public.immitrip_text(jsonb, integer, integer, text) from public, anon;
grant execute on function public.immitrip_text(jsonb, integer, integer, text) to authenticated, service_role;

/** Creates or updates one of the caller's tasks from a JSON object; returns the row. */
create or replace function public.journey_task_upsert(p_task jsonb, p_actor text default 'member')
returns jsonb language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_row public.journey_tasks%rowtype;
  v_status text;
  v_priority text;
  v_category text;
  v_stage text;
  v_due date;
  v_source text;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_task is null or jsonb_typeof(p_task) <> 'object' then
    raise exception 'Tarefa inválida.' using errcode = '22023';
  end if;
  if p_actor not in ('member', 'panfilo') then
    raise exception 'Ator inválido.' using errcode = '22023';
  end if;
  v_id := case when p_task ? 'id' and jsonb_typeof(p_task -> 'id') = 'string' then (p_task ->> 'id')::uuid end;
  v_status := coalesce(p_task ->> 'status', 'todo');
  v_priority := coalesce(p_task ->> 'priority', 'normal');
  v_category := coalesce(p_task ->> 'category', 'other');
  v_stage := nullif(p_task ->> 'stage', '');
  v_source := coalesce(p_task ->> 'source', case when p_actor = 'panfilo' then 'panfilo' else 'member' end);
  begin
    v_due := case when p_task ? 'due_date' and jsonb_typeof(p_task -> 'due_date') = 'string' then (p_task ->> 'due_date')::date end;
  exception when others then
    raise exception 'Data limite inválida.' using errcode = '22023';
  end;

  if v_id is null then
    insert into public.journey_tasks (user_id, title, description, status, priority, category, stage, due_date, source, source_ref, sort_order)
    values (
      v_uid,
      public.immitrip_text(p_task -> 'title', 1, 200, 'O título'),
      public.immitrip_text(p_task -> 'description', 0, 2000, 'A descrição'),
      v_status, v_priority, v_category, v_stage, v_due, v_source,
      case when p_task ? 'source_ref' and jsonb_typeof(p_task -> 'source_ref') = 'string' then (p_task ->> 'source_ref')::uuid end,
      coalesce((p_task ->> 'sort_order')::integer, 0)
    )
    returning * into v_row;
    perform public.journey_audit_write(p_actor, 'task.created', 'journey_task', v_row.id,
      jsonb_build_object('title', v_row.title, 'status', v_row.status, 'source', v_row.source));
  else
    update public.journey_tasks t
       set title = coalesce(public.immitrip_text(p_task -> 'title', 0, 200, 'O título'), t.title),
           description = case when p_task ? 'description' then public.immitrip_text(p_task -> 'description', 0, 2000, 'A descrição') else t.description end,
           status = case when p_task ? 'status' then v_status else t.status end,
           priority = case when p_task ? 'priority' then v_priority else t.priority end,
           category = case when p_task ? 'category' then v_category else t.category end,
           stage = case when p_task ? 'stage' then v_stage else t.stage end,
           due_date = case when p_task ? 'due_date' then v_due else t.due_date end,
           sort_order = coalesce((p_task ->> 'sort_order')::integer, t.sort_order)
     where t.id = v_id and t.user_id = v_uid
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Tarefa não encontrada.' using errcode = 'P0002';
    end if;
    perform public.journey_audit_write(p_actor, 'task.updated', 'journey_task', v_row.id,
      jsonb_build_object('status', v_row.status, 'priority', v_row.priority));
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.journey_task_upsert(jsonb, text) from public, anon;
grant execute on function public.journey_task_upsert(jsonb, text) to authenticated;

create or replace function public.journey_milestone_upsert(p_milestone jsonb, p_actor text default 'member')
returns jsonb language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_row public.journey_milestones%rowtype;
  v_target date;
  v_reached timestamptz;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_milestone is null or jsonb_typeof(p_milestone) <> 'object' or p_actor not in ('member', 'panfilo') then
    raise exception 'Marco inválido.' using errcode = '22023';
  end if;
  v_id := case when p_milestone ? 'id' and jsonb_typeof(p_milestone -> 'id') = 'string' then (p_milestone ->> 'id')::uuid end;
  begin
    v_target := case when p_milestone ? 'target_date' and jsonb_typeof(p_milestone -> 'target_date') = 'string' then (p_milestone ->> 'target_date')::date end;
  exception when others then
    raise exception 'Data alvo inválida.' using errcode = '22023';
  end;
  v_reached := case when (p_milestone ->> 'reached')::boolean is true then now() end;

  if v_id is null then
    insert into public.journey_milestones (user_id, title, description, stage, target_date, reached_at, source, source_ref)
    values (
      v_uid,
      public.immitrip_text(p_milestone -> 'title', 1, 160, 'O título'),
      public.immitrip_text(p_milestone -> 'description', 0, 1000, 'A descrição'),
      nullif(p_milestone ->> 'stage', ''), v_target, v_reached,
      coalesce(p_milestone ->> 'source', case when p_actor = 'panfilo' then 'panfilo' else 'member' end),
      case when p_milestone ? 'source_ref' and jsonb_typeof(p_milestone -> 'source_ref') = 'string' then (p_milestone ->> 'source_ref')::uuid end
    )
    returning * into v_row;
    perform public.journey_audit_write(p_actor, 'milestone.created', 'journey_milestone', v_row.id, jsonb_build_object('title', v_row.title));
  else
    update public.journey_milestones m
       set title = coalesce(public.immitrip_text(p_milestone -> 'title', 0, 160, 'O título'), m.title),
           description = case when p_milestone ? 'description' then public.immitrip_text(p_milestone -> 'description', 0, 1000, 'A descrição') else m.description end,
           stage = case when p_milestone ? 'stage' then nullif(p_milestone ->> 'stage', '') else m.stage end,
           target_date = case when p_milestone ? 'target_date' then v_target else m.target_date end,
           reached_at = case when p_milestone ? 'reached' then v_reached else m.reached_at end,
           updated_at = now()
     where m.id = v_id and m.user_id = v_uid
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Marco não encontrado.' using errcode = 'P0002';
    end if;
    perform public.journey_audit_write(p_actor, 'milestone.updated', 'journey_milestone', v_row.id,
      jsonb_build_object('reached', v_row.reached_at is not null));
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.journey_milestone_upsert(jsonb, text) from public, anon;
grant execute on function public.journey_milestone_upsert(jsonb, text) to authenticated;

create or replace function public.journey_budget_item_upsert(p_item jsonb, p_actor text default 'member')
returns jsonb language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_row public.journey_budget_items%rowtype;
  v_amount numeric(12, 2);
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_item is null or jsonb_typeof(p_item) <> 'object' or p_actor not in ('member', 'panfilo') then
    raise exception 'Item de orçamento inválido.' using errcode = '22023';
  end if;
  v_id := case when p_item ? 'id' and jsonb_typeof(p_item -> 'id') = 'string' then (p_item ->> 'id')::uuid end;
  if p_item ? 'planned_amount' then
    if jsonb_typeof(p_item -> 'planned_amount') <> 'number' then
      raise exception 'Montante inválido.' using errcode = '22023';
    end if;
    v_amount := round((p_item ->> 'planned_amount')::numeric, 2);
  end if;

  if v_id is null then
    insert into public.journey_budget_items (user_id, label, category, planned_amount, currency, stage, notes, source, source_ref)
    values (
      v_uid,
      public.immitrip_text(p_item -> 'label', 1, 160, 'A descrição'),
      coalesce(p_item ->> 'category', 'other'),
      coalesce(v_amount, 0),
      upper(coalesce(nullif(btrim(p_item ->> 'currency'), ''), 'EUR')),
      nullif(p_item ->> 'stage', ''),
      public.immitrip_text(p_item -> 'notes', 0, 1000, 'As notas'),
      coalesce(p_item ->> 'source', case when p_actor = 'panfilo' then 'panfilo' else 'member' end),
      case when p_item ? 'source_ref' and jsonb_typeof(p_item -> 'source_ref') = 'string' then (p_item ->> 'source_ref')::uuid end
    )
    returning * into v_row;
    perform public.journey_audit_write(p_actor, 'budget_item.created', 'journey_budget_item', v_row.id,
      jsonb_build_object('label', v_row.label, 'planned_amount', v_row.planned_amount, 'currency', v_row.currency));
  else
    update public.journey_budget_items b
       set label = coalesce(public.immitrip_text(p_item -> 'label', 0, 160, 'A descrição'), b.label),
           category = coalesce(p_item ->> 'category', b.category),
           planned_amount = coalesce(v_amount, b.planned_amount),
           currency = upper(coalesce(nullif(btrim(p_item ->> 'currency'), ''), b.currency)),
           stage = case when p_item ? 'stage' then nullif(p_item ->> 'stage', '') else b.stage end,
           notes = case when p_item ? 'notes' then public.immitrip_text(p_item -> 'notes', 0, 1000, 'As notas') else b.notes end,
           updated_at = now()
     where b.id = v_id and b.user_id = v_uid
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Item não encontrado.' using errcode = 'P0002';
    end if;
    perform public.journey_audit_write(p_actor, 'budget_item.updated', 'journey_budget_item', v_row.id,
      jsonb_build_object('planned_amount', v_row.planned_amount, 'currency', v_row.currency));
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.journey_budget_item_upsert(jsonb, text) from public, anon;
grant execute on function public.journey_budget_item_upsert(jsonb, text) to authenticated;

/**
 * The relocation plan itself: the journey profile's plan fields (a whitelist), written as the
 * member, audited; the first time, a few starter tasks so the action plan is never empty. The
 * starter tasks name steps every process has (passport, identification documents, a budget, the
 * legal routes to research) — no law, cost or deadline is asserted.
 */
create or replace function public.journey_plan_upsert(p_plan jsonb, p_actor text default 'member')
returns jsonb language plpgsql security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.journey_profiles%rowtype;
  v_stage text;
  v_travel date;
  v_created integer := 0;
  v_destination text;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' or p_actor not in ('member', 'panfilo') then
    raise exception 'Plano inválido.' using errcode = '22023';
  end if;
  v_stage := nullif(p_plan ->> 'current_stage', '');
  if not public.immitrip_stage_valid(v_stage) then
    raise exception 'Etapa inválida.' using errcode = '22023';
  end if;
  begin
    v_travel := case when p_plan ? 'travel_date' and jsonb_typeof(p_plan -> 'travel_date') = 'string' then (p_plan ->> 'travel_date')::date end;
  exception when others then
    raise exception 'Data de viagem inválida.' using errcode = '22023';
  end;
  v_destination := public.immitrip_text(p_plan -> 'destination_country', 0, 80, 'O destino');

  insert into public.journey_profiles (id, destination_country, origin_country, purpose, goal_type, visa_type, timeline, travel_date, current_stage, initial_budget, budget_currency, planning_stage, updated_at)
  values (
    v_uid, v_destination,
    public.immitrip_text(p_plan -> 'origin_country', 0, 80, 'A origem'),
    public.immitrip_text(p_plan -> 'purpose', 0, 200, 'O motivo'),
    public.immitrip_text(p_plan -> 'goal_type', 0, 80, 'O objetivo'),
    public.immitrip_text(p_plan -> 'visa_type', 0, 120, 'O visto'),
    public.immitrip_text(p_plan -> 'timeline', 0, 80, 'O prazo'),
    v_travel, coalesce(v_stage, 'planning'),
    case when jsonb_typeof(p_plan -> 'initial_budget') = 'number' then (p_plan ->> 'initial_budget')::numeric end,
    nullif(upper(btrim(coalesce(p_plan ->> 'budget_currency', ''))), ''),
    'has_plans', now()
  )
  on conflict (id) do update set
    destination_country = coalesce(excluded.destination_country, public.journey_profiles.destination_country),
    origin_country = coalesce(excluded.origin_country, public.journey_profiles.origin_country),
    purpose = coalesce(excluded.purpose, public.journey_profiles.purpose),
    goal_type = coalesce(excluded.goal_type, public.journey_profiles.goal_type),
    visa_type = coalesce(excluded.visa_type, public.journey_profiles.visa_type),
    timeline = coalesce(excluded.timeline, public.journey_profiles.timeline),
    travel_date = coalesce(excluded.travel_date, public.journey_profiles.travel_date),
    current_stage = case when p_plan ? 'current_stage' then excluded.current_stage else coalesce(public.journey_profiles.current_stage, 'planning') end,
    initial_budget = coalesce(excluded.initial_budget, public.journey_profiles.initial_budget),
    budget_currency = coalesce(excluded.budget_currency, public.journey_profiles.budget_currency),
    planning_stage = coalesce(public.journey_profiles.planning_stage, 'has_plans'),
    updated_at = now()
  returning * into v_row;

  if coalesce((p_plan ->> 'seed_tasks')::boolean, true) and not exists (select 1 from public.journey_tasks t where t.user_id = v_uid) then
    insert into public.journey_tasks (user_id, title, status, priority, stage, category, source, sort_order)
    values
      (v_uid, 'Verificar a validade do passaporte', 'todo', 'high', 'passport', 'documents', 'system', 1),
      (v_uid, 'Reunir os documentos de identificação', 'todo', 'normal', 'gather_documents', 'documents', 'system', 2),
      (v_uid, 'Definir o orçamento inicial da mudança', 'todo', 'normal', 'planning', 'finance', 'system', 3),
      (v_uid, 'Pesquisar as vias legais para ' || coalesce(v_row.destination_country, 'o destino'), 'todo', 'high', 'planning', 'legal', 'system', 4);
    get diagnostics v_created = row_count;
  end if;

  perform public.journey_audit_write(p_actor, 'plan.updated', 'journey_profile', v_uid,
    jsonb_build_object('destination', v_row.destination_country, 'stage', v_row.current_stage, 'starter_tasks', v_created));
  return jsonb_build_object(
    'destination_country', v_row.destination_country, 'origin_country', v_row.origin_country, 'purpose', v_row.purpose,
    'goal_type', v_row.goal_type, 'visa_type', v_row.visa_type, 'timeline', v_row.timeline, 'travel_date', v_row.travel_date,
    'current_stage', v_row.current_stage, 'initial_budget', v_row.initial_budget, 'budget_currency', v_row.budget_currency,
    'starter_tasks', v_created
  );
end;
$$;
revoke all on function public.journey_plan_upsert(jsonb, text) from public, anon;
grant execute on function public.journey_plan_upsert(jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Official sources: the registry the assessment may cite
-- ---------------------------------------------------------------------------
create table if not exists public.official_sources (
  id uuid primary key default gen_random_uuid(),
  -- 'XX' is the row for sources that apply to every country (EU portal, IOM, UNHCR…).
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  topic text not null check (topic in (
    'immigration_authority', 'visa', 'residence', 'work', 'study', 'family', 'citizenship', 'consular', 'recognition', 'general'
  )),
  authority text not null check (char_length(authority) between 2 and 160),
  title text not null check (char_length(title) between 2 and 200),
  source_url text not null check (source_url ~ '^https://[a-z0-9.-]+\.[a-z]{2,63}(/[^\s]*)?$' and char_length(source_url) <= 400),
  language text not null default 'local' check (language ~ '^[a-z]{2,5}(-[A-Za-z]{2,4})?$' or language = 'local'),
  notes text check (notes is null or char_length(notes) <= 500),
  is_active boolean not null default true,
  verified_at timestamptz,
  verified_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (country_code, source_url)
);
create index if not exists official_sources_country_topic_idx on public.official_sources (country_code, topic) where is_active;

alter table public.official_sources enable row level security;
revoke all on public.official_sources from public, anon, authenticated;
grant select on public.official_sources to authenticated;

drop policy if exists official_sources_read_active on public.official_sources;
create policy official_sources_read_active on public.official_sources
  for select to authenticated
  using (is_active);

/** Staff only (ai_can_manage): add or correct a source; a changed address loses its verification. */
create or replace function public.official_sources_admin_upsert(p_source jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_row public.official_sources%rowtype;
  v_verified boolean := coalesce((p_source ->> 'verified')::boolean, false);
begin
  if auth.uid() is null or not public.ai_can_manage() then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_source is null or jsonb_typeof(p_source) <> 'object' then
    raise exception 'Fonte inválida.' using errcode = '22023';
  end if;
  v_id := case when p_source ? 'id' and jsonb_typeof(p_source -> 'id') = 'string' then (p_source ->> 'id')::uuid end;
  if v_id is null then
    insert into public.official_sources (country_code, topic, authority, title, source_url, language, notes, is_active, verified_at, verified_by)
    values (
      upper(public.immitrip_text(p_source -> 'country_code', 2, 2, 'O país')),
      public.immitrip_text(p_source -> 'topic', 3, 40, 'O tema'),
      public.immitrip_text(p_source -> 'authority', 2, 160, 'A autoridade'),
      public.immitrip_text(p_source -> 'title', 2, 200, 'O título'),
      public.immitrip_text(p_source -> 'source_url', 12, 400, 'O endereço'),
      coalesce(nullif(btrim(p_source ->> 'language'), ''), 'local'),
      public.immitrip_text(p_source -> 'notes', 0, 500, 'As notas'),
      coalesce((p_source ->> 'is_active')::boolean, true),
      case when v_verified then now() end,
      case when v_verified then auth.uid() end
    )
    returning * into v_row;
  else
    update public.official_sources s
       set topic = coalesce(public.immitrip_text(p_source -> 'topic', 0, 40, 'O tema'), s.topic),
           authority = coalesce(public.immitrip_text(p_source -> 'authority', 0, 160, 'A autoridade'), s.authority),
           title = coalesce(public.immitrip_text(p_source -> 'title', 0, 200, 'O título'), s.title),
           source_url = coalesce(public.immitrip_text(p_source -> 'source_url', 0, 400, 'O endereço'), s.source_url),
           language = coalesce(nullif(btrim(p_source ->> 'language'), ''), s.language),
           notes = case when p_source ? 'notes' then public.immitrip_text(p_source -> 'notes', 0, 500, 'As notas') else s.notes end,
           is_active = coalesce((p_source ->> 'is_active')::boolean, s.is_active),
           verified_at = case
             when p_source ? 'source_url' and (p_source ->> 'source_url') is distinct from s.source_url and not v_verified then null
             when v_verified then now()
             when p_source ? 'verified' then null
             else s.verified_at end,
           verified_by = case when v_verified then auth.uid() when p_source ? 'verified' then null else s.verified_by end,
           updated_at = now()
     where s.id = v_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Fonte não encontrada.' using errcode = 'P0002';
    end if;
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.official_sources_admin_upsert(jsonb) from public, anon;
grant execute on function public.official_sources_admin_upsert(jsonb) to authenticated;

-- The public portals of the authorities named. Not yet verified by staff (verified_at NULL):
-- the assessment cites them as "official source", and the page shows the verification state.
insert into public.official_sources (country_code, topic, authority, title, source_url, language) values
  ('XX', 'general', 'European Commission', 'EU Immigration Portal', 'https://immigration-portal.ec.europa.eu', 'en'),
  ('XX', 'general', 'European Union', 'Your Europe — residence and work in another EU country', 'https://europa.eu/youreurope/citizens/index_en.htm', 'en'),
  ('XX', 'work', 'European Commission', 'EURES — the European job mobility portal', 'https://eures.europa.eu', 'en'),
  ('XX', 'recognition', 'ENIC-NARIC networks', 'Recognition of foreign qualifications', 'https://www.enic-naric.net', 'en'),
  ('XX', 'general', 'International Organization for Migration', 'IOM — UN Migration', 'https://www.iom.int', 'en'),
  ('XX', 'general', 'UNHCR', 'UNHCR — help for refugees and asylum seekers', 'https://help.unhcr.org', 'en'),
  ('PT', 'immigration_authority', 'AIMA — Agência para a Integração, Migrações e Asilo', 'AIMA (Portugal)', 'https://aima.gov.pt', 'pt'),
  ('PT', 'visa', 'Ministério dos Negócios Estrangeiros', 'Portal dos Vistos — Portugal', 'https://vistos.mne.gov.pt', 'pt'),
  ('PT', 'general', 'Governo de Portugal', 'ePortugal — serviços públicos', 'https://eportugal.gov.pt', 'pt'),
  ('PT', 'recognition', 'DGES', 'Reconhecimento de graus e diplomas estrangeiros', 'https://www.dges.gov.pt', 'pt'),
  ('ES', 'immigration_authority', 'Ministerio de Inclusión, Seguridad Social y Migraciones', 'Portal de Inmigración (Espanha)', 'https://www.inclusion.gob.es', 'es'),
  ('ES', 'residence', 'Administración General del Estado', 'Sede electrónica — extranjería', 'https://sede.administracionespublicas.gob.es', 'es'),
  ('ES', 'visa', 'Ministerio de Asuntos Exteriores', 'Vistos para Espanha', 'https://www.exteriores.gob.es', 'es'),
  ('FR', 'visa', 'République française', 'France-Visas', 'https://france-visas.gouv.fr', 'fr'),
  ('FR', 'residence', 'Ministère de l''Intérieur', 'ANEF — administration numérique pour les étrangers en France', 'https://administration-etrangers-en-france.interieur.gouv.fr', 'fr'),
  ('FR', 'general', 'République française', 'Service-Public.fr — étrangers en France', 'https://www.service-public.fr', 'fr'),
  ('FR', 'study', 'Campus France', 'Estudar em França', 'https://www.campusfrance.org', 'fr'),
  ('DE', 'work', 'Federal Government of Germany', 'Make it in Germany', 'https://www.make-it-in-germany.com', 'en'),
  ('DE', 'visa', 'Auswärtiges Amt', 'Visa information — Federal Foreign Office', 'https://www.auswaertiges-amt.de', 'de'),
  ('DE', 'immigration_authority', 'BAMF', 'Bundesamt für Migration und Flüchtlinge', 'https://www.bamf.de', 'de'),
  ('DE', 'study', 'DAAD', 'Estudar na Alemanha', 'https://www.daad.de', 'en'),
  ('IT', 'visa', 'Ministero degli Affari Esteri', 'Il visto per l''Italia', 'https://vistoperitalia.esteri.it', 'it'),
  ('IT', 'residence', 'Ministero dell''Interno', 'Portale Immigrazione', 'https://www.portaleimmigrazione.it', 'it'),
  ('IT', 'residence', 'Polizia di Stato', 'Permesso di soggiorno', 'https://www.poliziadistato.it', 'it'),
  ('BE', 'immigration_authority', 'Office des étrangers / Dienst Vreemdelingenzaken', 'Immigration Office (Belgium)', 'https://dofi.ibz.be', 'fr'),
  ('BE', 'visa', 'SPF Affaires étrangères', 'Vistos para a Bélgica', 'https://diplomatie.belgium.be', 'fr'),
  ('NL', 'immigration_authority', 'IND', 'Immigratie- en Naturalisatiedienst', 'https://ind.nl', 'nl'),
  ('NL', 'visa', 'Government of the Netherlands', 'Netherlands Worldwide — visas', 'https://www.netherlandsworldwide.nl', 'en'),
  ('LU', 'general', 'Gouvernement du Luxembourg', 'Guichet.lu — immigration', 'https://guichet.public.lu', 'fr'),
  ('CH', 'immigration_authority', 'SEM', 'Staatssekretariat für Migration', 'https://www.sem.admin.ch', 'de'),
  ('GB', 'immigration_authority', 'UK Home Office', 'GOV.UK — visas and immigration', 'https://www.gov.uk/browse/visas-immigration', 'en'),
  ('IE', 'immigration_authority', 'Department of Justice', 'Irish Immigration Service', 'https://www.irishimmigration.ie', 'en'),
  ('IE', 'visa', 'Department of Foreign Affairs', 'Visas for Ireland', 'https://www.ireland.ie/en/dfa/visas/', 'en'),
  ('CA', 'immigration_authority', 'IRCC', 'Immigration, Refugees and Citizenship Canada', 'https://www.canada.ca/en/immigration-refugees-citizenship.html', 'en'),
  ('CA', 'general', 'Gouvernement du Québec', 'Immigrer au Québec', 'https://www.quebec.ca/immigration', 'fr'),
  ('US', 'immigration_authority', 'USCIS', 'U.S. Citizenship and Immigration Services', 'https://www.uscis.gov', 'en'),
  ('US', 'visa', 'U.S. Department of State', 'U.S. Visas — travel.state.gov', 'https://travel.state.gov', 'en'),
  ('BR', 'visa', 'Ministério das Relações Exteriores', 'Portal Consular — vistos para o Brasil', 'https://www.gov.br/mre/pt-br/assuntos/portal-consular', 'pt'),
  ('BR', 'immigration_authority', 'Polícia Federal', 'Imigração — Polícia Federal', 'https://www.gov.br/pf/pt-br/assuntos/imigracao', 'pt'),
  ('AO', 'immigration_authority', 'Serviço de Migração e Estrangeiros', 'SME — Angola', 'https://www.sme.gov.ao', 'pt'),
  ('AU', 'immigration_authority', 'Department of Home Affairs', 'Immigration and citizenship — Australia', 'https://immi.homeaffairs.gov.au', 'en'),
  ('NZ', 'immigration_authority', 'Immigration New Zealand', 'Immigration New Zealand', 'https://www.immigration.govt.nz', 'en'),
  ('AE', 'immigration_authority', 'ICP', 'Federal Authority for Identity, Citizenship, Customs and Port Security', 'https://icp.gov.ae', 'en'),
  ('AE', 'residence', 'GDRFA Dubai', 'General Directorate of Residency and Foreigners Affairs — Dubai', 'https://www.gdrfad.gov.ae', 'en'),
  ('QA', 'immigration_authority', 'Ministry of Interior', 'MOI Qatar — visas and residency', 'https://portal.moi.gov.qa', 'en'),
  ('ZA', 'immigration_authority', 'Department of Home Affairs', 'Home Affairs — South Africa', 'https://www.dha.gov.za', 'en'),
  ('MA', 'general', 'Royaume du Maroc', 'Service-Public.ma', 'https://www.service-public.ma', 'fr')
on conflict (country_code, source_url) do nothing;

-- ---------------------------------------------------------------------------
-- 8. The AI immigration assessment, with its provenance
-- ---------------------------------------------------------------------------
create table if not exists public.immigration_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  origin_country text check (origin_country is null or char_length(origin_country) <= 80),
  destination_country text not null check (char_length(destination_country) between 2 and 80),
  destination_code text check (destination_code is null or destination_code ~ '^[A-Z]{2}$'),
  purpose text check (purpose is null or char_length(purpose) <= 80),
  summary text not null check (char_length(summary) between 1 and 4000),
  profile_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(profile_snapshot) = 'object'),
  next_actions jsonb not null default '[]'::jsonb check (jsonb_typeof(next_actions) = 'array' and jsonb_array_length(next_actions) <= 12),
  source_ids uuid[] not null default '{}'::uuid[],
  disclaimer text not null check (char_length(disclaimer) between 1 and 600),
  model_id text not null check (char_length(model_id) between 3 and 120),
  prompt_version text not null check (char_length(prompt_version) between 3 and 64),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  issued_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists immigration_assessments_user_idx on public.immigration_assessments (user_id, created_at desc);

create table if not exists public.immigration_assessment_pathways (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.immigration_assessments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rank smallint not null check (rank between 1 and 6),
  name text not null check (char_length(name) between 2 and 160),
  eligibility text not null check (eligibility in ('likely', 'possible', 'unlikely', 'unknown')),
  summary text not null check (char_length(summary) between 1 and 2000),
  requirements jsonb not null default '[]'::jsonb check (jsonb_typeof(requirements) = 'array' and jsonb_array_length(requirements) <= 20),
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 20),
  risks jsonb not null default '[]'::jsonb check (jsonb_typeof(risks) = 'array' and jsonb_array_length(risks) <= 10),
  -- Kept only when they cite an active official source (see immigration_assessment_record).
  estimated_cost jsonb check (estimated_cost is null or jsonb_typeof(estimated_cost) = 'object'),
  estimated_timeline jsonb check (estimated_timeline is null or jsonb_typeof(estimated_timeline) = 'object'),
  source_ids uuid[] not null default '{}'::uuid[],
  unique (assessment_id, rank)
);
create index if not exists immigration_assessment_pathways_user_idx on public.immigration_assessment_pathways (user_id, assessment_id);

alter table public.immigration_assessments enable row level security;
alter table public.immigration_assessment_pathways enable row level security;
revoke all on public.immigration_assessments from public, anon, authenticated;
revoke all on public.immigration_assessment_pathways from public, anon, authenticated;
grant select, delete on public.immigration_assessments to authenticated;
grant select on public.immigration_assessment_pathways to authenticated;

drop policy if exists immigration_assessments_own on public.immigration_assessments;
create policy immigration_assessments_own on public.immigration_assessments
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists immigration_assessment_pathways_own on public.immigration_assessment_pathways;
create policy immigration_assessment_pathways_own on public.immigration_assessment_pathways
  for select to authenticated
  using (user_id = (select auth.uid()));

/**
 * Records one assessment, only with the Worker's signature over exactly these bytes:
 *   'immitrip-assessment-v1' | user_id | issued_at_ms | p_assessment
 * with the Vault key 'journey_ai_review_signing_key' (the same secret as AI_REVIEW_SIGNING_KEY).
 * The JSON was already validated by the Worker; here the rules that protect the member are
 * applied once more: every cited source must exist and be active, and a cost or a timeline
 * that cites no such source is dropped — never shown as a fact.
 */
create or replace function public.immigration_assessment_record(
  p_issued_at_ms bigint,
  p_assessment text,
  p_signature text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_expected text;
  v_doc jsonb;
  v_id uuid;
  v_now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_pathways jsonb;
  v_pathway jsonb;
  v_rank integer := 0;
  v_cited uuid[] := '{}'::uuid[];
  v_all_cited uuid[] := '{}'::uuid[];
  v_cost jsonb;
  v_timeline jsonb;
  v_source uuid;
  v_raw text;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_signature is null or p_signature !~ '^[0-9a-f]{64}$' or p_assessment is null or octet_length(p_assessment) > 60000 then
    raise exception 'Avaliação inválida.' using errcode = '22023';
  end if;
  if p_issued_at_ms is null or p_issued_at_ms < v_now_ms - 300000 or p_issued_at_ms > v_now_ms + 60000 then
    raise exception 'Avaliação expirada.' using errcode = '22023';
  end if;

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'journey_ai_review_signing_key' limit 1;
  if v_key is null or char_length(v_key) < 32 then
    raise exception 'Assinatura de avaliações não configurada.' using errcode = '55000';
  end if;
  v_expected := encode(extensions.hmac(
    convert_to(concat_ws('|', 'immitrip-assessment-v1', v_uid::text, p_issued_at_ms::text, p_assessment), 'UTF8'),
    convert_to(v_key, 'UTF8'), 'sha256'), 'hex');
  if v_expected <> p_signature then
    raise exception 'Assinatura inválida.' using errcode = '42501';
  end if;

  v_doc := p_assessment::jsonb;
  if jsonb_typeof(v_doc) <> 'object' or jsonb_typeof(v_doc -> 'pathways') <> 'array' then
    raise exception 'Avaliação inválida.' using errcode = '22023';
  end if;
  v_pathways := v_doc -> 'pathways';
  if jsonb_array_length(v_pathways) between 1 and 6 is not true then
    raise exception 'Avaliação sem vias.' using errcode = '22023';
  end if;

  insert into public.immigration_assessments (
    user_id, origin_country, destination_country, destination_code, purpose, summary, profile_snapshot,
    next_actions, disclaimer, model_id, prompt_version, input_tokens, output_tokens, issued_at
  ) values (
    v_uid,
    left(v_doc ->> 'origin_country', 80),
    left(v_doc ->> 'destination_country', 80),
    nullif(upper(left(v_doc ->> 'destination_code', 2)), ''),
    left(v_doc ->> 'purpose', 80),
    left(v_doc ->> 'summary', 4000),
    coalesce(v_doc -> 'profile_snapshot', '{}'::jsonb),
    coalesce(v_doc -> 'next_actions', '[]'::jsonb),
    left(v_doc ->> 'disclaimer', 600),
    v_doc ->> 'model_id',
    v_doc ->> 'prompt_version',
    (v_doc ->> 'input_tokens')::integer,
    (v_doc ->> 'output_tokens')::integer,
    to_timestamp(p_issued_at_ms / 1000.0)
  ) returning id into v_id;

  for v_pathway in select * from jsonb_array_elements(v_pathways) loop
    v_rank := v_rank + 1;
    v_cited := '{}'::uuid[];
    -- Only ids of active sources survive; anything else the model wrote is not provenance.
    for v_raw in select value #>> '{}' from jsonb_array_elements(coalesce(v_pathway -> 'source_ids', '[]'::jsonb)) loop
      begin
        v_source := v_raw::uuid;
      exception when others then
        continue;
      end;
      if exists (select 1 from public.official_sources s where s.id = v_source and s.is_active) and not (v_source = any (v_cited)) then
        v_cited := v_cited || v_source;
      end if;
    end loop;
    v_all_cited := v_all_cited || v_cited;

    v_cost := v_pathway -> 'estimated_cost';
    if v_cost is null or jsonb_typeof(v_cost) <> 'object' then
      v_cost := null;
    else
      begin
        v_source := (v_cost ->> 'source_id')::uuid;
      exception when others then
        v_source := null;
      end;
      if v_source is null or not (v_source = any (v_cited)) then v_cost := null; end if;
    end if;

    v_timeline := v_pathway -> 'estimated_timeline';
    if v_timeline is null or jsonb_typeof(v_timeline) <> 'object' then
      v_timeline := null;
    else
      begin
        v_source := (v_timeline ->> 'source_id')::uuid;
      exception when others then
        v_source := null;
      end;
      if v_source is null or not (v_source = any (v_cited)) then v_timeline := null; end if;
    end if;

    insert into public.immigration_assessment_pathways (
      assessment_id, user_id, rank, name, eligibility, summary, requirements, steps, risks, estimated_cost, estimated_timeline, source_ids
    ) values (
      v_id, v_uid, v_rank,
      left(v_pathway ->> 'name', 160),
      coalesce(v_pathway ->> 'eligibility', 'unknown'),
      left(v_pathway ->> 'summary', 2000),
      coalesce(v_pathway -> 'requirements', '[]'::jsonb),
      coalesce(v_pathway -> 'steps', '[]'::jsonb),
      coalesce(v_pathway -> 'risks', '[]'::jsonb),
      v_cost, v_timeline, v_cited
    );
  end loop;

  select coalesce(array_agg(distinct s), '{}'::uuid[]) into v_all_cited from unnest(v_all_cited) s;
  update public.immigration_assessments set source_ids = v_all_cited where id = v_id;

  perform public.journey_audit_write('panfilo', 'assessment.recorded', 'immigration_assessment', v_id,
    jsonb_build_object('destination', left(v_doc ->> 'destination_country', 80), 'pathways', v_rank));

  return jsonb_build_object('success', true, 'id', v_id, 'pathways', v_rank, 'sources', coalesce(array_length(v_all_cited, 1), 0));
end;
$$;
revoke all on function public.immigration_assessment_record(bigint, text, text) from public, anon;
grant execute on function public.immigration_assessment_record(bigint, text, text) to authenticated;

/** One assessment with its pathways and the sources it cites, as the owner reads it. */
create or replace function public.immigration_assessment_get(p_id uuid default null)
returns jsonb language plpgsql stable security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_a public.immigration_assessments%rowtype;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if p_id is null then
    select * into v_a from public.immigration_assessments a where a.user_id = v_uid order by a.created_at desc limit 1;
  else
    select * into v_a from public.immigration_assessments a where a.id = p_id and a.user_id = v_uid;
  end if;
  if v_a.id is null then
    return null;
  end if;
  return to_jsonb(v_a) || jsonb_build_object(
    'pathways', coalesce((
      select jsonb_agg(to_jsonb(p) - 'user_id' order by p.rank)
      from public.immigration_assessment_pathways p where p.assessment_id = v_a.id
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'country_code', s.country_code, 'topic', s.topic, 'authority', s.authority, 'title', s.title,
        'source_url', s.source_url, 'language', s.language, 'verified', s.verified_at is not null
      ) order by s.country_code, s.topic)
      from public.official_sources s where s.id = any (v_a.source_ids) and s.is_active
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.immigration_assessment_get(uuid) from public, anon;
grant execute on function public.immigration_assessment_get(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Entitlements: which Immitrip tier a member has, computed on the server from real rows
-- ---------------------------------------------------------------------------
create table if not exists public.immitrip_plan_tiers (
  plan_code text primary key,
  tier text not null check (tier in ('plus', 'premium'))
);
alter table public.immitrip_plan_tiers enable row level security;
revoke all on public.immitrip_plan_tiers from public, anon, authenticated;
insert into public.immitrip_plan_tiers (plan_code, tier) values ('passaporte', 'plus'), ('visa', 'premium')
on conflict (plan_code) do nothing;

create table if not exists public.immitrip_tier_features (
  tier text primary key check (tier in ('free', 'plus', 'premium', 'business')),
  assessments_per_month integer not null check (assessments_per_month between 0 and 1000),
  ai_briefing boolean not null default true,
  job_matching boolean not null default true,
  dashboard_assistant boolean not null default true
);
alter table public.immitrip_tier_features enable row level security;
revoke all on public.immitrip_tier_features from public, anon, authenticated;
insert into public.immitrip_tier_features (tier, assessments_per_month, ai_briefing, job_matching, dashboard_assistant) values
  ('free', 1, true, true, true),
  ('plus', 5, true, true, true),
  ('premium', 20, true, true, true),
  ('business', 20, true, true, true)
on conflict (tier) do nothing;

create or replace function public.immitrip_entitlements()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_plan_code text;
  v_tier text := 'free';
  v_orgs integer := 0;
  v_features public.immitrip_tier_features%rowtype;
  v_used integer := 0;
  v_period_end timestamptz;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  select p.code, s.current_period_end into v_plan_code, v_period_end
    from public.ai_subscriptions s join public.ai_plans p on p.id = s.plan_id
   where s.user_id = v_uid and s.status = 'active' and s.current_period_end > now()
   order by s.current_period_end desc limit 1;
  select count(*) into v_orgs
    from public.organization_members m join public.organizations o on o.id = m.organization_id
   where m.user_id = v_uid and o.status = 'active';
  if v_plan_code is not null then
    select t.tier into v_tier from public.immitrip_plan_tiers t where t.plan_code = v_plan_code;
    v_tier := coalesce(v_tier, 'free');
  end if;
  if v_tier = 'free' and v_orgs > 0 then
    v_tier := 'business';
  end if;
  select * into v_features from public.immitrip_tier_features f where f.tier = v_tier;
  select count(*) into v_used from public.immigration_assessments a
   where a.user_id = v_uid and a.created_at >= date_trunc('month', now());
  return jsonb_build_object(
    'tier', v_tier,
    'plan_code', v_plan_code,
    'period_end', v_period_end,
    'business_member', v_orgs > 0,
    'features', jsonb_build_object(
      'assessments_per_month', coalesce(v_features.assessments_per_month, 1),
      'ai_briefing', coalesce(v_features.ai_briefing, true),
      'job_matching', coalesce(v_features.job_matching, true),
      'dashboard_assistant', coalesce(v_features.dashboard_assistant, true)
    ),
    'usage', jsonb_build_object('assessments_this_month', v_used)
  );
end;
$$;
revoke all on function public.immitrip_entitlements() from public, anon;
grant execute on function public.immitrip_entitlements() to authenticated;

-- ---------------------------------------------------------------------------
-- 10. The dashboard, in one read, from the member's own rows (RLS applies: security invoker)
-- ---------------------------------------------------------------------------
create or replace function public.relocation_dashboard_v1()
returns jsonb language plpgsql stable security invoker
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile jsonb;
  v_tasks jsonb;
  v_documents jsonb;
  v_budget jsonb;
  v_milestones jsonb;
  v_notifications jsonb;
  v_assessment jsonb;
  v_activity jsonb;
  v_total integer;
  v_done integer;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'full_name', p.full_name, 'origin_country', p.origin_country, 'destination_country', p.destination_country,
    'nationality', p.nationality, 'purpose', p.purpose, 'goal_type', p.goal_type, 'visa_type', p.visa_type,
    'current_stage', p.current_stage, 'planning_stage', p.planning_stage, 'timeline', p.timeline,
    'travel_date', p.travel_date, 'initial_budget', p.initial_budget, 'budget_currency', p.budget_currency,
    'updated_at', p.updated_at
  ) into v_profile from public.journey_profiles p where p.id = v_uid;

  select count(*), count(*) filter (where t.status = 'done') into v_total, v_done
    from public.journey_tasks t where t.user_id = v_uid;
  select jsonb_build_object(
    'total', v_total,
    'done', v_done,
    'todo', count(*) filter (where t.status = 'todo'),
    'in_progress', count(*) filter (where t.status = 'in_progress'),
    'blocked', count(*) filter (where t.status = 'blocked'),
    'overdue', count(*) filter (where t.status <> 'done' and t.due_date is not null and t.due_date < current_date),
    'progress_percent', case when v_total = 0 then 0 else round(100.0 * v_done / v_total) end,
    'next', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'title', n.title, 'status', n.status, 'priority', n.priority, 'due_date', n.due_date,
        'stage', n.stage, 'category', n.category, 'source', n.source
      ) order by n.ord)
      from (
        select x.*, row_number() over (
          order by case x.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
                   x.due_date nulls last, x.sort_order, x.created_at
        ) as ord
        from public.journey_tasks x where x.user_id = v_uid and x.status <> 'done'
      ) n where n.ord <= 8
    ), '[]'::jsonb)
  ) into v_tasks from public.journey_tasks t where t.user_id = v_uid;
  v_tasks := coalesce(v_tasks, jsonb_build_object('total', 0, 'done', 0, 'todo', 0, 'in_progress', 0, 'blocked', 0, 'overdue', 0, 'progress_percent', 0, 'next', '[]'::jsonb));

  select jsonb_build_object(
    'total', count(*),
    'uploaded', count(*) filter (where d.storage_key is not null or d.image_url is not null),
    'approved', count(*) filter (where d.status = 'approved' or d.is_completed is true),
    'needs_correction', count(*) filter (where d.status in ('needs_correction', 'rejected')),
    'pending', count(*) filter (where d.is_completed is not true and coalesce(d.status, 'pending') not in ('approved', 'needs_correction', 'rejected')),
    'next', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'title', n.title, 'level', n.level, 'status', coalesce(n.status, 'pending'),
        'uploaded', n.storage_key is not null or n.image_url is not null, 'ai_verified', n.ai_verified
      ) order by n.level, n.created_at)
      from (select x.* from public.journey_documents x where x.user_id = v_uid and x.is_completed is not true order by x.level, x.created_at limit 5) n
    ), '[]'::jsonb)
  ) into v_documents from public.journey_documents d where d.user_id = v_uid;

  select jsonb_build_object(
    'items', (select count(*) from public.journey_budget_items b where b.user_id = v_uid),
    'planned', coalesce((
      select jsonb_agg(jsonb_build_object('currency', s.currency, 'total', s.total) order by s.total desc)
      from (select b.currency, sum(b.planned_amount) as total from public.journey_budget_items b where b.user_id = v_uid group by b.currency) s
    ), '[]'::jsonb),
    'spent', coalesce((
      select jsonb_agg(jsonb_build_object('currency', s.currency, 'total', s.total) order by s.total desc)
      from (select coalesce(e.currency, 'EUR') as currency, sum(e.amount) as total from public.journey_expenses e where e.user_id = v_uid group by coalesce(e.currency, 'EUR')) s
    ), '[]'::jsonb),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', s.category, 'currency', s.currency, 'total', s.total) order by s.total desc)
      from (select b.category, b.currency, sum(b.planned_amount) as total from public.journey_budget_items b where b.user_id = v_uid group by b.category, b.currency) s
    ), '[]'::jsonb)
  ) into v_budget;

  select jsonb_build_object(
    'reached', count(*) filter (where m.reached_at is not null),
    'total', count(*),
    'upcoming', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'stage', n.stage, 'target_date', n.target_date, 'reached_at', n.reached_at) order by n.target_date nulls last, n.created_at)
      from (select x.* from public.journey_milestones x where x.user_id = v_uid and x.reached_at is null order by x.target_date nulls last, x.created_at limit 5) n
    ), '[]'::jsonb)
  ) into v_milestones from public.journey_milestones m where m.user_id = v_uid;

  select jsonb_build_object(
    'unread', count(*) filter (where n.is_read is not true),
    'latest', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'type', l.type, 'title', l.title, 'content', left(l.content, 200), 'link_path', l.link_path, 'is_read', l.is_read, 'created_at', l.created_at) order by l.created_at desc)
      from (select x.* from public.notifications x where x.user_id = v_uid order by x.created_at desc limit 5) l
    ), '[]'::jsonb)
  ) into v_notifications from public.notifications n where n.user_id = v_uid;

  select jsonb_build_object(
    'id', a.id, 'destination_country', a.destination_country, 'destination_code', a.destination_code, 'created_at', a.created_at,
    'summary', left(a.summary, 400),
    'pathways', (select count(*) from public.immigration_assessment_pathways p where p.assessment_id = a.id),
    'top', (select jsonb_build_object('name', p.name, 'eligibility', p.eligibility) from public.immigration_assessment_pathways p where p.assessment_id = a.id order by p.rank limit 1)
  ) into v_assessment from public.immigration_assessments a where a.user_id = v_uid order by a.created_at desc limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'actor', e.actor, 'action', e.action, 'entity', e.entity, 'entity_id', e.entity_id, 'details', e.details, 'created_at', e.created_at) order by e.created_at desc), '[]'::jsonb)
    into v_activity
    from (select x.* from public.journey_audit_events x where x.user_id = v_uid order by x.created_at desc limit 8) e;

  return jsonb_build_object(
    'generated_at', now(),
    'profile', v_profile,
    'tasks', v_tasks,
    'documents', coalesce(v_documents, jsonb_build_object('total', 0, 'uploaded', 0, 'approved', 0, 'needs_correction', 0, 'pending', 0, 'next', '[]'::jsonb)),
    'budget', v_budget,
    'milestones', coalesce(v_milestones, jsonb_build_object('reached', 0, 'total', 0, 'upcoming', '[]'::jsonb)),
    'notifications', coalesce(v_notifications, jsonb_build_object('unread', 0, 'latest', '[]'::jsonb)),
    'assessment', v_assessment,
    'activity', v_activity
  );
end;
$$;
revoke all on function public.relocation_dashboard_v1() from public, anon;
grant execute on function public.relocation_dashboard_v1() to authenticated;

notify pgrst, 'reload schema';
