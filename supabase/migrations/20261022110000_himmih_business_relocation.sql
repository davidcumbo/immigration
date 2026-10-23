-- Relocation — employee relocation cases (the HIMMIH Business product "Relocação"; named "Immitrip for Business" until 2026-10-22).
--
-- An organization opens a CASE per person it is relocating (a hire, a transferred employee):
-- destination, target date, the budget it set aside, its own checklist and a private timeline.
-- The person may be a HIMMIH member. When they are, the organization INVITES them by username
-- and, only after they ACCEPT on immitrip.com, sees the PROGRESS of their own journey (stage and
-- task counts) — never their documents, notes, budget or assessment. Either side can end the link.
--
-- Security model: as 20261004200000_himmih_business_core.sql — no client writes, RLS on every
-- table, SECURITY DEFINER RPCs that derive the actor from auth.uid() and re-check membership and
-- role (business_require), plus the product switch business.relocation.enabled (OFF). Tenant
-- isolation is the database's: every row carries organization_id and every function filters by
-- it; a case of another organization answers "not found", never "forbidden".
--
-- Depends on 20261022100000_immitrip_relocation_foundation.sql (journey_tasks.status) for the
-- progress an employee consents to share. Additive: no existing object changes except the
-- business_role_allows permission map, replaced whole (its UI mirror is src/business/permissions.ts,
-- kept in step by src/business/permissions.test.ts).

-- ---------------------------------------------------------------------------
-- 1. The switch and the permissions
-- ---------------------------------------------------------------------------
insert into public.business_settings (key, value, is_public, description) values
  ('business.relocation.enabled', 'false', true, 'Relocation: employee relocation cases, checklists and consented progress.')
on conflict (key) do nothing;

create or replace function public.business_role_allows(p_role text, p_perm text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select case p_perm
    when 'org.read'            then p_role is not null
    when 'members.read'        then p_role is not null
    when 'org.manage'          then p_role in ('OWNER', 'ADMIN')
    when 'org.close'           then p_role = 'OWNER'
    when 'members.manage'      then p_role in ('OWNER', 'ADMIN')
    when 'taxid.reveal'        then p_role in ('OWNER', 'ADMIN')
    when 'taxid.manage'        then p_role = 'OWNER'
    when 'verification.manage' then p_role in ('OWNER', 'ADMIN')
    when 'audit.read'          then p_role in ('OWNER', 'ADMIN')
    when 'talent.read'         then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'talent.manage'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER')
    when 'talent.review'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'partners.read'       then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER', 'ANALYST')
    when 'partners.manage'     then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER')
    when 'billing.read'        then p_role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
    when 'analytics.read'      then p_role in ('OWNER', 'ADMIN', 'ANALYST')
    when 'ads.link'            then p_role in ('OWNER', 'ADMIN')
    when 'market.read'         then p_role in ('OWNER', 'ADMIN', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST')
    when 'market.manage'       then p_role in ('OWNER', 'ADMIN', 'SALES_MANAGER')
    -- Relocation: the people who hire and move people run it; money and numbers read it.
    when 'relocation.read'     then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'BILLING_MANAGER', 'ANALYST')
    when 'relocation.manage'   then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    else false
  end;
$$;

/** Every relocation read and write in Business passes here: Business open, member, role, switch, account. */
create or replace function public.business_relocation_require(p_org_id uuid, p_perm text)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, p_perm);
begin
  if not (public.business_flag('business.relocation.enabled') or public.business_is_staff()) then
    raise exception 'business: Relocation is not open yet' using errcode = '42501';
  end if;
  if public.business_account_blocked(auth.uid()) then
    raise exception 'business: this account cannot use HIMMIH Business' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.business_relocation_require(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.organization_relocation_cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_name text not null check (char_length(btrim(employee_name)) between 2 and 120),
  role_title text check (role_title is null or char_length(role_title) <= 120),
  origin_country text check (origin_country is null or origin_country ~ '^[A-Z]{2}$'),
  destination_country text not null check (destination_country ~ '^[A-Z]{2}$'),
  destination_city text check (destination_city is null or char_length(destination_city) <= 120),
  stage text not null default 'intake' check (stage in ('intake', 'assessment', 'visa', 'relocation', 'arrived')),
  status text not null default 'open' check (status in ('open', 'on_hold', 'closed')),
  target_date date,
  budget_amount numeric(12, 2) check (budget_amount is null or budget_amount between 0 and 9999999999.99),
  budget_currency text check (budget_currency is null or budget_currency ~ '^[A-Z]{3}$'),
  -- Internal to the organization: never shown to the person being relocated.
  notes text check (notes is null or char_length(notes) <= 5000),
  -- The HIMMIH member being relocated: set by an invitation, confirmed only by their acceptance.
  employee_user_id uuid references auth.users(id) on delete set null,
  link_status text not null default 'none' check (link_status in ('none', 'invited', 'linked', 'declined', 'revoked')),
  invited_at timestamptz,
  linked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint relocation_cases_budget_complete check (budget_amount is null or budget_currency is not null),
  constraint relocation_cases_link_consistent check (link_status <> 'none' or employee_user_id is null),
  -- The name and the role are labels, not a channel: no links, no e-mail addresses.
  constraint relocation_cases_no_contact check (
    (employee_name || ' ' || coalesce(role_title, '')) !~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})'
  )
);

create index if not exists relocation_cases_org_idx on public.organization_relocation_cases (organization_id, status, updated_at desc);
create index if not exists relocation_cases_employee_idx on public.organization_relocation_cases (employee_user_id) where employee_user_id is not null;

create table if not exists public.organization_relocation_tasks (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.organization_relocation_cases(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 160),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  due_date date,
  assignee_user_id uuid references auth.users(id) on delete set null,
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists relocation_tasks_case_idx on public.organization_relocation_tasks (case_id, status, sort_order);
create index if not exists relocation_tasks_org_open_idx on public.organization_relocation_tasks (organization_id, due_date) where status <> 'done';

create table if not exists public.organization_relocation_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.organization_relocation_cases(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('member', 'employee', 'system')),
  kind text not null check (kind in (
    'created', 'updated', 'stage_changed', 'status_changed', 'task_added', 'task_updated', 'note',
    'invited', 'linked', 'declined', 'unlinked'
  )),
  from_value text check (from_value is null or char_length(from_value) <= 120),
  to_value text check (to_value is null or char_length(to_value) <= 120),
  note text check (note is null or char_length(note) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists relocation_events_case_idx on public.organization_relocation_events (case_id, id);

alter table public.organization_relocation_cases enable row level security;
alter table public.organization_relocation_tasks enable row level security;
alter table public.organization_relocation_events enable row level security;

revoke all on public.organization_relocation_cases, public.organization_relocation_tasks, public.organization_relocation_events from anon, authenticated;
grant select on public.organization_relocation_cases, public.organization_relocation_tasks, public.organization_relocation_events to authenticated;
grant select, insert, update, delete on public.organization_relocation_cases, public.organization_relocation_tasks to service_role;
grant select, insert on public.organization_relocation_events to service_role;

-- Members of the organization read; the person being relocated reads only through the member RPCs
-- (a direct SELECT would expose the organization's private notes).
drop policy if exists relocation_cases_member_read on public.organization_relocation_cases;
create policy relocation_cases_member_read on public.organization_relocation_cases
  for select to authenticated using ((select public.business_can(organization_id, 'relocation.read')));

drop policy if exists relocation_tasks_member_read on public.organization_relocation_tasks;
create policy relocation_tasks_member_read on public.organization_relocation_tasks
  for select to authenticated using ((select public.business_can(organization_id, 'relocation.read')));

drop policy if exists relocation_events_member_read on public.organization_relocation_events;
create policy relocation_events_member_read on public.organization_relocation_events
  for select to authenticated using ((select public.business_can(organization_id, 'relocation.read')));

-- The timeline is append-only (account erasure may null actor_id; a cascade may delete).
drop trigger if exists relocation_events_immutable on public.organization_relocation_events;
create trigger relocation_events_immutable
  before update or delete on public.organization_relocation_events
  for each row execute function public.business_guard_append_only('actor_id');

-- ---------------------------------------------------------------------------
-- 3. Internal helpers (never callable by clients)
-- ---------------------------------------------------------------------------
create or replace function public.business_relocation_event(
  p_case_id uuid, p_org_id uuid, p_kind text, p_from text default null, p_to text default null,
  p_note text default null, p_actor_kind text default 'member'
)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.organization_relocation_events (case_id, organization_id, actor_id, actor_kind, kind, from_value, to_value, note)
  values (p_case_id, p_org_id, auth.uid(), p_actor_kind, p_kind, left(p_from, 120), left(p_to, 120), p_note);
$$;

revoke all on function public.business_relocation_event(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;

/** A HIMMIH notification on immitrip.com (the person) or for a member of the organization. */
create or replace function public.business_relocation_notify(p_user_id uuid, p_title text, p_body text, p_link text, p_dedupe text)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  values (p_user_id, 'relocation_case', left(p_title, 200), left(p_body, 500), 'sent', p_link, p_dedupe)
  on conflict (dedupe_key) do nothing;
$$;

revoke all on function public.business_relocation_notify(uuid, text, text, text, text) from public, anon, authenticated;

/** A case as the organization reads it; the private notes only when one case is opened (p_full). */
create or replace function public.business_relocation_case_json(c public.organization_relocation_cases, p_full boolean default false)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', c.id,
    'organization_id', c.organization_id,
    'employee_name', c.employee_name,
    'role_title', c.role_title,
    'origin_country', c.origin_country,
    'destination_country', c.destination_country,
    'destination_city', c.destination_city,
    'stage', c.stage,
    'status', c.status,
    'target_date', c.target_date,
    'budget_amount', c.budget_amount,
    'budget_currency', c.budget_currency,
    'link_status', c.link_status,
    'employee', case when c.employee_user_id is not null and c.link_status in ('invited', 'linked') then (
      select jsonb_build_object('id', p.id, 'name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url)
      from public.profiles p where p.id = c.employee_user_id) end,
    'tasks_total', (select count(*) from public.organization_relocation_tasks t where t.case_id = c.id),
    'tasks_open', (select count(*) from public.organization_relocation_tasks t where t.case_id = c.id and t.status <> 'done'),
    'created_at', c.created_at,
    'updated_at', c.updated_at,
    'closed_at', c.closed_at
  ) || case when p_full then jsonb_build_object('notes', c.notes) else '{}'::jsonb end;
$$;

revoke all on function public.business_relocation_case_json(public.organization_relocation_cases, boolean) from public, anon, authenticated;

/**
 * What a LINKED person shares: the stage of their journey and the count of their action-plan
 * tasks. Nothing else of the journey is readable from Business — not a title, not a document.
 */
create or replace function public.business_relocation_employee_progress(c public.organization_relocation_cases)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_total integer := 0;
  v_done integer := 0;
  v_overdue integer := 0;
  v_stage text;
  v_updated timestamptz;
begin
  if c.employee_user_id is null or c.link_status <> 'linked' then
    return null;
  end if;
  select count(*), count(*) filter (where t.status = 'done'),
         count(*) filter (where t.status <> 'done' and t.due_date is not null and t.due_date < current_date)
    into v_total, v_done, v_overdue
    from public.journey_tasks t
   where t.user_id = c.employee_user_id;
  select jp.current_stage, jp.updated_at into v_stage, v_updated
    from public.journey_profiles jp where jp.id = c.employee_user_id;
  return jsonb_build_object(
    'stage', v_stage,
    'tasks_total', v_total,
    'tasks_done', v_done,
    'tasks_overdue', v_overdue,
    'progress_percent', case when v_total = 0 then 0 else round(100.0 * v_done / v_total) end,
    'updated_at', v_updated
  );
end;
$$;

revoke all on function public.business_relocation_employee_progress(public.organization_relocation_cases) from public, anon, authenticated;

/** The text of a case field: a string of bounded length, or an error the UI translates. */
create or replace function public.business_relocation_text(p_value jsonb, p_min integer, p_max integer, p_message text)
returns text language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    v := '';
  elsif jsonb_typeof(p_value) <> 'string' then
    raise exception using message = 'business: ' || p_message, errcode = '22023';
  else
    v := btrim(regexp_replace(regexp_replace(p_value #>> '{}', '[ \t\r\f\v]+', ' ', 'g'), '\n{3,}', E'\n\n', 'g'));
  end if;
  if char_length(v) < p_min or char_length(v) > p_max then
    raise exception using message = 'business: ' || p_message, errcode = '22023';
  end if;
  return v;
end;
$$;

revoke all on function public.business_relocation_text(jsonb, integer, integer, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The organization's reads
-- ---------------------------------------------------------------------------
create or replace function public.business_relocation_summary(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_currency text;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.read');
  -- The budget is summed in the currency most cases use; the rest are counted, not converted.
  select c.budget_currency into v_currency
    from public.organization_relocation_cases c
   where c.organization_id = p_org_id and c.status <> 'closed' and c.budget_currency is not null
   group by c.budget_currency order by count(*) desc, c.budget_currency limit 1;
  return jsonb_build_object(
    'cases', coalesce((select jsonb_object_agg(s.status, s.n) from (
       select c.status, count(*) n from public.organization_relocation_cases c where c.organization_id = p_org_id group by c.status) s), '{}'::jsonb),
    'stages', coalesce((select jsonb_object_agg(s.stage, s.n) from (
       select c.stage, count(*) n from public.organization_relocation_cases c where c.organization_id = p_org_id and c.status = 'open' group by c.stage) s), '{}'::jsonb),
    'linked', (select count(*) from public.organization_relocation_cases c where c.organization_id = p_org_id and c.link_status = 'linked' and c.status <> 'closed'),
    'invited', (select count(*) from public.organization_relocation_cases c where c.organization_id = p_org_id and c.link_status = 'invited' and c.status <> 'closed'),
    'open_tasks', (select count(*) from public.organization_relocation_tasks t where t.organization_id = p_org_id and t.status <> 'done'),
    'overdue_tasks', (select count(*) from public.organization_relocation_tasks t
                       where t.organization_id = p_org_id and t.status <> 'done' and t.due_date is not null and t.due_date < current_date),
    'budget', jsonb_build_object(
      'currency', v_currency,
      'total', coalesce((select sum(c.budget_amount) from public.organization_relocation_cases c
                          where c.organization_id = p_org_id and c.status <> 'closed' and c.budget_currency = v_currency), 0),
      'other_currencies', (select count(*) from public.organization_relocation_cases c
                            where c.organization_id = p_org_id and c.status <> 'closed' and c.budget_currency is not null and c.budget_currency <> v_currency)),
    'upcoming', coalesce((select jsonb_agg(jsonb_build_object(
         'id', c.id, 'employee_name', c.employee_name, 'destination_country', c.destination_country, 'target_date', c.target_date, 'stage', c.stage)
         order by c.target_date, c.employee_name)
       from (select * from public.organization_relocation_cases c2
              where c2.organization_id = p_org_id and c2.status = 'open' and c2.target_date is not null and c2.target_date >= current_date
              order by c2.target_date, c2.employee_name limit 5) c), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_relocation_summary(uuid) from public, anon;
grant execute on function public.business_relocation_summary(uuid) to authenticated;

create or replace function public.business_relocation_list_cases(p_org_id uuid, p_status text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_relocation_require(p_org_id, 'relocation.read');
  return coalesce((
    select jsonb_agg(public.business_relocation_case_json(c, false)
           order by case c.status when 'open' then 0 when 'on_hold' then 1 else 2 end, c.target_date nulls last, c.updated_at desc)
      from public.organization_relocation_cases c
     where c.organization_id = p_org_id and (p_status is null or c.status = p_status)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_relocation_list_cases(uuid, text) from public, anon;
grant execute on function public.business_relocation_list_cases(uuid, text) to authenticated;

create or replace function public.business_relocation_get_case(p_org_id uuid, p_case_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.read');
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  return public.business_relocation_case_json(v_case, true) || jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'status', t.status, 'due_date', t.due_date, 'sort_order', t.sort_order,
        'assignee', (select jsonb_build_object('id', p.id, 'name', p.full_name) from public.profiles p where p.id = t.assignee_user_id),
        'completed_at', t.completed_at, 'created_at', t.created_at)
        order by case t.status when 'done' then 1 else 0 end, t.sort_order, t.created_at)
      from public.organization_relocation_tasks t where t.case_id = v_case.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'kind', e.kind, 'from_value', e.from_value, 'to_value', e.to_value, 'note', e.note, 'actor_kind', e.actor_kind,
        'actor_name', (select p.full_name from public.profiles p where p.id = e.actor_id), 'created_at', e.created_at)
        order by e.id desc)
      from (select * from public.organization_relocation_events e2 where e2.case_id = v_case.id order by e2.id desc limit 100) e), '[]'::jsonb),
    'employee_progress', public.business_relocation_employee_progress(v_case)
  );
end;
$$;

revoke all on function public.business_relocation_get_case(uuid, uuid) from public, anon;
grant execute on function public.business_relocation_get_case(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The organization's writes
-- ---------------------------------------------------------------------------
create or replace function public.business_relocation_save_case(p_org_id uuid, p_case_id uuid, p_case jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.organization_relocation_cases%rowtype;
  v_name text;
  v_role text;
  v_city text;
  v_notes text;
  v_origin text := nullif(upper(btrim(coalesce(p_case ->> 'origin_country', ''))), '');
  v_destination text := nullif(upper(btrim(coalesce(p_case ->> 'destination_country', ''))), '');
  v_currency text := nullif(upper(btrim(coalesce(p_case ->> 'budget_currency', ''))), '');
  v_amount numeric(12, 2);
  v_target date;
  v_id uuid;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if p_case is null or jsonb_typeof(p_case) <> 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  v_name := public.business_relocation_text(p_case -> 'employee_name', 2, 120, 'the person''s name must be 2 to 120 characters');
  v_role := nullif(public.business_relocation_text(p_case -> 'role_title', 0, 120, 'the role must be 120 characters or fewer'), '');
  v_city := nullif(public.business_relocation_text(p_case -> 'destination_city', 0, 120, 'the city must be 120 characters or fewer'), '');
  v_notes := nullif(public.business_relocation_text(p_case -> 'notes', 0, 5000, 'the notes must be 5000 characters or fewer'), '');
  if (v_name || ' ' || coalesce(v_role, '')) ~* '(https?://|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})' then
    raise exception 'business: the name and the role cannot contain links or e-mail addresses' using errcode = '22023';
  end if;
  if v_destination is null or v_destination !~ '^[A-Z]{2}$' then
    raise exception 'business: choose the destination country' using errcode = '22023';
  end if;
  if v_origin is not null and v_origin !~ '^[A-Z]{2}$' then
    raise exception 'business: choose a country' using errcode = '22023';
  end if;
  begin
    v_amount := case when jsonb_typeof(p_case -> 'budget_amount') = 'number' then round((p_case ->> 'budget_amount')::numeric, 2) end;
    v_target := case when jsonb_typeof(p_case -> 'target_date') = 'string' and (p_case ->> 'target_date') <> '' then (p_case ->> 'target_date')::date end;
  exception when others then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end;
  if v_amount is not null and (v_amount < 0 or v_amount > 9999999999.99) then
    raise exception 'business: check the budget' using errcode = '22023';
  end if;
  if v_amount is not null and (v_currency is null or v_currency !~ '^[A-Z]{3}$') then
    raise exception 'business: check the budget currency' using errcode = '22023';
  end if;
  if v_amount is null then
    v_currency := null;
  end if;

  if p_case_id is null then
    insert into public.organization_relocation_cases (
      organization_id, employee_name, role_title, origin_country, destination_country, destination_city,
      target_date, budget_amount, budget_currency, notes, created_by)
    values (p_org_id, v_name, v_role, v_origin, v_destination, v_city, v_target, v_amount, v_currency, v_notes, auth.uid())
    returning id into v_id;
    perform public.business_relocation_event(v_id, p_org_id, 'created', null, v_destination);
    perform public.business_audit('relocation.case_created', p_org_id, 'relocation_case', v_id, jsonb_build_object('destination', v_destination));
  else
    select * into v_existing from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id for update;
    if v_existing.id is null then
      raise exception 'business: not found' using errcode = 'P0002';
    end if;
    if v_existing.status = 'closed' then
      raise exception 'business: this case is closed' using errcode = '22023';
    end if;
    update public.organization_relocation_cases
       set employee_name = v_name, role_title = v_role, origin_country = v_origin, destination_country = v_destination,
           destination_city = v_city, target_date = v_target, budget_amount = v_amount, budget_currency = v_currency,
           notes = v_notes, updated_at = now()
     where id = v_existing.id;
    v_id := v_existing.id;
    perform public.business_relocation_event(v_id, p_org_id, 'updated');
    perform public.business_audit('relocation.case_updated', p_org_id, 'relocation_case', v_id, '{}'::jsonb);
  end if;
  return public.business_relocation_get_case(p_org_id, v_id);
end;
$$;

revoke all on function public.business_relocation_save_case(uuid, uuid, jsonb) from public, anon;
grant execute on function public.business_relocation_save_case(uuid, uuid, jsonb) to authenticated;

create or replace function public.business_relocation_set_stage(p_org_id uuid, p_case_id uuid, p_stage text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if p_stage is null or p_stage not in ('intake', 'assessment', 'visa', 'relocation', 'arrived') then
    raise exception 'business: choose a stage' using errcode = '22023';
  end if;
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.status = 'closed' then
    raise exception 'business: this case is closed' using errcode = '22023';
  end if;
  if v_case.stage <> p_stage then
    update public.organization_relocation_cases set stage = p_stage, updated_at = now() where id = v_case.id;
    perform public.business_relocation_event(v_case.id, p_org_id, 'stage_changed', v_case.stage, p_stage);
    perform public.business_audit('relocation.stage_changed', p_org_id, 'relocation_case', v_case.id, jsonb_build_object('from', v_case.stage, 'to', p_stage));
  end if;
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_set_stage(uuid, uuid, text) from public, anon;
grant execute on function public.business_relocation_set_stage(uuid, uuid, text) to authenticated;

create or replace function public.business_relocation_set_status(p_org_id uuid, p_case_id uuid, p_status text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if p_status is null or p_status not in ('open', 'on_hold', 'closed') then
    raise exception 'business: choose a status' using errcode = '22023';
  end if;
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.status <> p_status then
    update public.organization_relocation_cases
       set status = p_status, updated_at = now(),
           closed_at = case when p_status = 'closed' then now() else null end
     where id = v_case.id;
    perform public.business_relocation_event(v_case.id, p_org_id, 'status_changed', v_case.status, p_status);
    perform public.business_audit('relocation.status_changed', p_org_id, 'relocation_case', v_case.id, jsonb_build_object('from', v_case.status, 'to', p_status));
  end if;
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_set_status(uuid, uuid, text) from public, anon;
grant execute on function public.business_relocation_set_status(uuid, uuid, text) to authenticated;

create or replace function public.business_relocation_save_task(p_org_id uuid, p_case_id uuid, p_task_id uuid, p_task jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
  v_task public.organization_relocation_tasks%rowtype;
  v_title text;
  v_due date;
  v_assignee uuid;
  v_order integer;
  v_id uuid;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if p_task is null or jsonb_typeof(p_task) <> 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.status = 'closed' then
    raise exception 'business: this case is closed' using errcode = '22023';
  end if;
  v_title := public.business_relocation_text(p_task -> 'title', 3, 160, 'the task must be 3 to 160 characters');
  begin
    v_due := case when jsonb_typeof(p_task -> 'due_date') = 'string' and (p_task ->> 'due_date') <> '' then (p_task ->> 'due_date')::date end;
    v_assignee := case when jsonb_typeof(p_task -> 'assignee_user_id') = 'string' and (p_task ->> 'assignee_user_id') <> '' then (p_task ->> 'assignee_user_id')::uuid end;
    v_order := case when jsonb_typeof(p_task -> 'sort_order') = 'number' then (p_task ->> 'sort_order')::numeric::integer end;
  exception when others then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end;
  -- An assignee is a member of THIS organization; anyone else is silently not assigned.
  if v_assignee is not null and not exists (
    select 1 from public.organization_members m where m.organization_id = p_org_id and m.user_id = v_assignee) then
    raise exception 'business: the assignee must be a member of the organization' using errcode = '22023';
  end if;

  if p_task_id is null then
    insert into public.organization_relocation_tasks (case_id, organization_id, title, due_date, assignee_user_id, sort_order, created_by)
    values (v_case.id, p_org_id, v_title, v_due, v_assignee,
            coalesce(v_order, (select coalesce(max(t.sort_order), 0) + 1 from public.organization_relocation_tasks t where t.case_id = v_case.id)), auth.uid())
    returning id into v_id;
    perform public.business_relocation_event(v_case.id, p_org_id, 'task_added', null, v_title);
    perform public.business_audit('relocation.task_saved', p_org_id, 'relocation_task', v_id, jsonb_build_object('case_id', v_case.id, 'new', true));
  else
    select * into v_task from public.organization_relocation_tasks t where t.id = p_task_id and t.case_id = v_case.id and t.organization_id = p_org_id for update;
    if v_task.id is null then
      raise exception 'business: not found' using errcode = 'P0002';
    end if;
    update public.organization_relocation_tasks
       set title = v_title, due_date = v_due, assignee_user_id = v_assignee, sort_order = coalesce(v_order, sort_order), updated_at = now()
     where id = v_task.id;
    v_id := v_task.id;
    perform public.business_relocation_event(v_case.id, p_org_id, 'task_updated', v_task.title, v_title);
    perform public.business_audit('relocation.task_saved', p_org_id, 'relocation_task', v_id, jsonb_build_object('case_id', v_case.id, 'new', false));
  end if;
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_save_task(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.business_relocation_save_task(uuid, uuid, uuid, jsonb) to authenticated;

create or replace function public.business_relocation_set_task_status(p_org_id uuid, p_task_id uuid, p_status text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_task public.organization_relocation_tasks%rowtype;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if p_status is null or p_status not in ('todo', 'in_progress', 'done') then
    raise exception 'business: choose a status' using errcode = '22023';
  end if;
  select * into v_task from public.organization_relocation_tasks t where t.id = p_task_id and t.organization_id = p_org_id for update;
  if v_task.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.organization_relocation_cases c where c.id = v_task.case_id and c.status = 'closed') then
    raise exception 'business: this case is closed' using errcode = '22023';
  end if;
  if v_task.status <> p_status then
    update public.organization_relocation_tasks
       set status = p_status, updated_at = now(),
           completed_at = case when p_status = 'done' then now() else null end
     where id = v_task.id;
    perform public.business_relocation_event(v_task.case_id, p_org_id, 'task_updated', v_task.status, p_status, v_task.title);
    perform public.business_audit('relocation.task_status_changed', p_org_id, 'relocation_task', v_task.id, jsonb_build_object('from', v_task.status, 'to', p_status));
  end if;
  return public.business_relocation_get_case(p_org_id, v_task.case_id);
end;
$$;

revoke all on function public.business_relocation_set_task_status(uuid, uuid, text) from public, anon;
grant execute on function public.business_relocation_set_task_status(uuid, uuid, text) to authenticated;

create or replace function public.business_relocation_add_note(p_org_id uuid, p_case_id uuid, p_note text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
  v_note text := btrim(regexp_replace(coalesce(p_note, ''), '[ \t\r\f\v]+', ' ', 'g'));
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if char_length(v_note) < 1 or char_length(v_note) > 2000 then
    raise exception 'business: the note must be 1 to 2000 characters' using errcode = '22023';
  end if;
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.business_relocation_event(v_case.id, p_org_id, 'note', null, null, v_note);
  update public.organization_relocation_cases set updated_at = now() where id = v_case.id;
  perform public.business_audit('relocation.note_added', p_org_id, 'relocation_case', v_case.id, '{}'::jsonb);
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_add_note(uuid, uuid, text) from public, anon;
grant execute on function public.business_relocation_add_note(uuid, uuid, text) to authenticated;

/**
 * Invites a HIMMIH member, by username, to share the progress of their journey with this case.
 * Nothing is shared until they accept on immitrip.com; the invitation names the organization.
 */
create or replace function public.business_relocation_invite_employee(p_org_id uuid, p_case_id uuid, p_username text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
  v_username text := lower(btrim(coalesce(p_username, '')));
  v_user uuid;
  v_org_name text;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  if v_username !~ '^[a-z0-9_.]{2,40}$' then
    raise exception 'business: enter a HIMMIH username' using errcode = '22023';
  end if;
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.status = 'closed' then
    raise exception 'business: this case is closed' using errcode = '22023';
  end if;
  if v_case.link_status in ('invited', 'linked') then
    raise exception 'business: this case is already linked to a HIMMIH account' using errcode = '22023';
  end if;
  select p.id into v_user from public.profiles p
   where lower(p.username) = v_username and not coalesce(p.is_banned, false) and coalesce(p.status, 'active') = 'active';
  if v_user is null then
    raise exception 'business: no HIMMIH account with that username' using errcode = 'P0002';
  end if;
  select o.name into v_org_name from public.organizations o where o.id = p_org_id;

  update public.organization_relocation_cases
     set employee_user_id = v_user, link_status = 'invited', invited_at = now(), linked_at = null, updated_at = now()
   where id = v_case.id;
  perform public.business_relocation_event(v_case.id, p_org_id, 'invited', null, v_username);
  perform public.business_relocation_notify(
    v_user,
    v_org_name || ' quer acompanhar a tua relocação',
    'A organização ' || v_org_name || ' convidou-te a partilhar o progresso do teu plano (etapa e tarefas concluídas). Nada é partilhado até aceitares; podes recusar ou revogar quando quiseres.',
    '/relocation',
    'relocation-invite:' || v_case.id::text || ':' || gen_random_uuid()::text);
  perform public.business_audit('relocation.employee_invited', p_org_id, 'relocation_case', v_case.id, jsonb_build_object('user_id', v_user));
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_invite_employee(uuid, uuid, text) from public, anon;
grant execute on function public.business_relocation_invite_employee(uuid, uuid, text) to authenticated;

/** Ends the link (or withdraws the invitation). The person is told; their data was never copied. */
create or replace function public.business_relocation_unlink_employee(p_org_id uuid, p_case_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_case public.organization_relocation_cases%rowtype;
  v_org_name text;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');
  select * into v_case from public.organization_relocation_cases c where c.id = p_case_id and c.organization_id = p_org_id for update;
  if v_case.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_case.link_status not in ('invited', 'linked') then
    return public.business_relocation_get_case(p_org_id, v_case.id);
  end if;
  select o.name into v_org_name from public.organizations o where o.id = p_org_id;
  if v_case.employee_user_id is not null then
    perform public.business_relocation_notify(
      v_case.employee_user_id,
      v_org_name || ' deixou de acompanhar a tua relocação',
      'A organização ' || v_org_name || ' terminou a ligação ao teu plano. Nada do teu plano ficou com ela.',
      '/relocation',
      'relocation-unlink:' || v_case.id::text || ':' || gen_random_uuid()::text);
  end if;
  update public.organization_relocation_cases
     set employee_user_id = null, link_status = 'revoked', linked_at = null, updated_at = now()
   where id = v_case.id;
  perform public.business_relocation_event(v_case.id, p_org_id, 'unlinked', v_case.link_status, 'revoked');
  perform public.business_audit('relocation.employee_unlinked', p_org_id, 'relocation_case', v_case.id, '{}'::jsonb);
  return public.business_relocation_get_case(p_org_id, v_case.id);
end;
$$;

revoke all on function public.business_relocation_unlink_employee(uuid, uuid) from public, anon;
grant execute on function public.business_relocation_unlink_employee(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The person's side (immitrip.com, through the Worker): see and answer invitations
-- ---------------------------------------------------------------------------
/** The organizations that invited the caller, or that the caller is sharing progress with. */
create or replace function public.relocation_case_invitations()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id,
           'organization', jsonb_build_object('id', o.id, 'name', o.name, 'verified', o.verification_status = 'VERIFIED'),
           'destination_country', c.destination_country,
           'role_title', c.role_title,
           'status', c.link_status,
           'invited_at', c.invited_at,
           'linked_at', c.linked_at)
         order by c.invited_at desc nulls last), '[]'::jsonb)
    from public.organization_relocation_cases c
    join public.organizations o on o.id = c.organization_id
   where c.employee_user_id = auth.uid()
     and c.link_status in ('invited', 'linked')
     and c.status <> 'closed'
     and o.status = 'active';
$$;

revoke all on function public.relocation_case_invitations() from public, anon;
grant execute on function public.relocation_case_invitations() to authenticated;

/** Accepts an invitation (progress becomes readable) or ends the sharing — the person's call, always. */
create or replace function public.relocation_case_respond(p_case_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_case public.organization_relocation_cases%rowtype;
  v_name text;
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
    update public.organization_relocation_cases set link_status = 'linked', linked_at = now(), updated_at = now() where id = v_case.id;
    perform public.business_relocation_event(v_case.id, v_case.organization_id, 'linked', null, null, null, 'employee');
    perform public.business_audit('relocation.employee_accepted', v_case.organization_id, 'relocation_case', v_case.id, '{}'::jsonb, 'member');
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
      '/relocation',
      'relocation-response:' || v_case.id::text || ':' || gen_random_uuid()::text);
  end if;
  return jsonb_build_object('ok', true, 'status', case when coalesce(p_accept, false) then 'linked' else 'declined' end);
end;
$$;

revoke all on function public.relocation_case_respond(uuid, boolean) from public, anon;
grant execute on function public.relocation_case_respond(uuid, boolean) to authenticated;
