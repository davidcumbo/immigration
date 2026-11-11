-- Panfilo Social: member actions the journey assistant may propose (confirm on a card).
-- All SECURITY DEFINER functions run as the member (auth.uid()); never cross accounts.

-- ── Saved jobs / accommodations ──────────────────────────────────────────────

create or replace function public.member_save_item(p_item_type text, p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_item_id is null or p_item_type is null or p_item_type not in ('job', 'accommodation') then
    raise exception 'invalid item' using errcode = '22023';
  end if;
  if p_item_type = 'job' then
    if not exists (select 1 from public.talent_jobs j where j.id = p_item_id and upper(j.status) in ('OPEN', 'PUBLISHED', 'ACTIVE')) then
      raise exception 'not found' using errcode = 'P0002';
    end if;
    select id into v_id from public.saved_items
      where user_id = v_uid and item_type = 'job' and job_id = p_item_id limit 1;
    if v_id is null then
      insert into public.saved_items (user_id, item_type, job_id)
      values (v_uid, 'job', p_item_id) returning id into v_id;
    end if;
  else
    if not exists (
      select 1 from public.accommodations a
      where a.id = p_item_id and lower(coalesce(a.status, '')) in ('published', 'active', 'approved', 'open')
    ) then
      raise exception 'not found' using errcode = 'P0002';
    end if;
    select id into v_id from public.saved_items
      where user_id = v_uid and item_type = 'accommodation' and accommodation_id = p_item_id limit 1;
    if v_id is null then
      insert into public.saved_items (user_id, item_type, accommodation_id)
      values (v_uid, 'accommodation', p_item_id) returning id into v_id;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'item_type', p_item_type, 'item_id', p_item_id, 'saved', true);
end;
$$;
revoke all on function public.member_save_item(text, uuid) from public, anon;
grant execute on function public.member_save_item(text, uuid) to authenticated;

create or replace function public.member_unsave_item(p_item_type text, p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_n integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_item_id is null or p_item_type is null or p_item_type not in ('job', 'accommodation') then
    raise exception 'invalid item' using errcode = '22023';
  end if;
  if p_item_type = 'job' then
    delete from public.saved_items where user_id = v_uid and item_type = 'job' and job_id = p_item_id;
  else
    delete from public.saved_items where user_id = v_uid and item_type = 'accommodation' and accommodation_id = p_item_id;
  end if;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'item_type', p_item_type, 'item_id', p_item_id, 'saved', false, 'removed', v_n > 0);
end;
$$;
revoke all on function public.member_unsave_item(text, uuid) from public, anon;
grant execute on function public.member_unsave_item(text, uuid) to authenticated;

-- ── Public groups join / leave ───────────────────────────────────────────────

create or replace function public.member_join_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_group_id is null then
    raise exception 'invalid group' using errcode = '22023';
  end if;
  select name into v_name from public.community_groups g where g.id = p_group_id;
  if v_name is null then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.group_members m where m.group_id = p_group_id and m.user_id = v_uid) then
    return jsonb_build_object('ok', true, 'group_id', p_group_id, 'name', left(v_name, 120), 'joined', true, 'already', true);
  end if;
  insert into public.group_members (group_id, user_id) values (p_group_id, v_uid);
  return jsonb_build_object('ok', true, 'group_id', p_group_id, 'name', left(v_name, 120), 'joined', true, 'already', false);
exception
  when unique_violation then
    return jsonb_build_object('ok', true, 'group_id', p_group_id, 'name', left(coalesce(v_name, ''), 120), 'joined', true, 'already', true);
  when others then
    if SQLERRM ilike '%20%' or SQLSTATE = 'P0001' then
      raise exception 'group limit reached' using errcode = '22023';
    end if;
    raise;
end;
$$;
revoke all on function public.member_join_group(uuid) from public, anon;
grant execute on function public.member_join_group(uuid) to authenticated;

create or replace function public.member_leave_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_n integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  delete from public.group_members where group_id = p_group_id and user_id = v_uid;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('ok', true, 'group_id', p_group_id, 'joined', false);
end;
$$;
revoke all on function public.member_leave_group(uuid) from public, anon;
grant execute on function public.member_leave_group(uuid) to authenticated;

-- ── Arrival checklist ────────────────────────────────────────────────────────

create or replace function public.journey_arrival_checklist_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'step', c.step, 'is_completed', c.is_completed, 'created_at', c.created_at
    ) order by c.created_at)
    from public.journey_arrival_checklist c where c.user_id = v_uid
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.journey_arrival_checklist_list() from public, anon;
grant execute on function public.journey_arrival_checklist_list() to authenticated;

create or replace function public.journey_arrival_checklist_set(p_step text, p_completed boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_step text := left(btrim(coalesce(p_step, '')), 160);
  v_row public.journey_arrival_checklist%rowtype;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if v_step = '' then
    raise exception 'invalid step' using errcode = '22023';
  end if;
  select * into v_row from public.journey_arrival_checklist
    where user_id = v_uid and step = v_step limit 1;
  if v_row.id is null then
    insert into public.journey_arrival_checklist (user_id, step, is_completed)
    values (v_uid, v_step, coalesce(p_completed, false))
    returning * into v_row;
  else
    update public.journey_arrival_checklist
      set is_completed = coalesce(p_completed, v_row.is_completed)
      where id = v_row.id
      returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'step', v_row.step, 'is_completed', v_row.is_completed);
end;
$$;
revoke all on function public.journey_arrival_checklist_set(text, boolean) from public, anon;
grant execute on function public.journey_arrival_checklist_set(text, boolean) to authenticated;

-- Seed standard 30/90-day steps (idempotent). Does not mark completed.
create or replace function public.journey_seed_post_arrival_plan(p_horizon text default '90')
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_steps text[];
  v_step text;
  v_added integer := 0;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_horizon is distinct from '30' and p_horizon is distinct from '90' then
    raise exception 'invalid horizon' using errcode = '22023';
  end if;
  v_steps := array[
    'Register tax ID / NIF (or local equivalent)',
    'Register for public health coverage',
    'Open a local bank account',
    'Confirm housing address and contract',
    'Find local community groups on HIMMIH'
  ];
  if p_horizon = '90' then
    v_steps := v_steps || array[
      'School / childcare for dependents (if any)',
      'Renew temporary documents before they expire',
      'Integration event or language class'
    ];
  end if;
  foreach v_step in array v_steps loop
    if not exists (select 1 from public.journey_arrival_checklist c where c.user_id = v_uid and c.step = v_step) then
      insert into public.journey_arrival_checklist (user_id, step, is_completed) values (v_uid, v_step, false);
      v_added := v_added + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'horizon', p_horizon, 'added', v_added, 'steps', public.journey_arrival_checklist_list());
end;
$$;
revoke all on function public.journey_seed_post_arrival_plan(text) from public, anon;
grant execute on function public.journey_seed_post_arrival_plan(text) to authenticated;

-- ── Dependents (no DOB / names of minors beyond label; age_band only) ─────────

create table if not exists public.journey_dependents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  relationship text not null check (relationship in ('partner', 'child', 'parent', 'other')),
  label text not null check (char_length(btrim(label)) between 1 and 40),
  age_band text not null check (age_band in ('under_6', '6_11', '12_17', '18_plus', 'unknown')),
  needs_school boolean not null default false,
  needs_visa boolean not null default true,
  notes text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists journey_dependents_user_idx on public.journey_dependents (user_id);
alter table public.journey_dependents enable row level security;
revoke all on public.journey_dependents from public, anon, authenticated;

drop policy if exists journey_dependents_own on public.journey_dependents;
create policy journey_dependents_own on public.journey_dependents
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, update, delete on public.journey_dependents to authenticated;

create or replace function public.journey_dependents_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'relationship', d.relationship, 'label', d.label,
      'age_band', d.age_band, 'needs_school', d.needs_school, 'needs_visa', d.needs_visa
    ) order by d.created_at)
    from public.journey_dependents d where d.user_id = v_uid
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.journey_dependents_list() from public, anon;
grant execute on function public.journey_dependents_list() to authenticated;

create or replace function public.journey_dependent_upsert(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_row public.journey_dependents%rowtype;
  v_rel text;
  v_label text;
  v_band text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'invalid payload' using errcode = '22023';
  end if;
  v_rel := nullif(btrim(coalesce(p_payload ->> 'relationship', '')), '');
  v_label := left(btrim(coalesce(p_payload ->> 'label', '')), 40);
  v_band := nullif(btrim(coalesce(p_payload ->> 'age_band', '')), '');
  if v_rel is null or v_rel not in ('partner', 'child', 'parent', 'other')
     or v_label is null or v_label = ''
     or v_band is null or v_band not in ('under_6', '6_11', '12_17', '18_plus', 'unknown') then
    raise exception 'invalid dependent' using errcode = '22023';
  end if;
  begin
    v_id := nullif(p_payload ->> 'id', '')::uuid;
  exception when others then
    v_id := null;
  end;
  if v_id is not null then
    update public.journey_dependents d set
      relationship = v_rel,
      label = v_label,
      age_band = v_band,
      needs_school = coalesce((p_payload ->> 'needs_school')::boolean, d.needs_school),
      needs_visa = coalesce((p_payload ->> 'needs_visa')::boolean, d.needs_visa),
      notes = nullif(left(btrim(coalesce(p_payload ->> 'notes', '')), 200), ''),
      updated_at = now()
    where d.id = v_id and d.user_id = v_uid
    returning * into v_row;
    if v_row.id is null then
      raise exception 'not found' using errcode = 'P0002';
    end if;
  else
    if (select count(*) from public.journey_dependents d where d.user_id = v_uid) >= 12 then
      raise exception 'too many dependents' using errcode = '22023';
    end if;
    insert into public.journey_dependents (user_id, relationship, label, age_band, needs_school, needs_visa, notes)
    values (
      v_uid, v_rel, v_label, v_band,
      coalesce((p_payload ->> 'needs_school')::boolean, false),
      coalesce((p_payload ->> 'needs_visa')::boolean, true),
      nullif(left(btrim(coalesce(p_payload ->> 'notes', '')), 200), '')
    ) returning * into v_row;
  end if;
  update public.journey_profiles
    set number_of_dependents = (select count(*)::int from public.journey_dependents d where d.user_id = v_uid),
        updated_at = now()
    where id = v_uid;
  return jsonb_build_object(
    'id', v_row.id, 'relationship', v_row.relationship, 'label', v_row.label,
    'age_band', v_row.age_band, 'needs_school', v_row.needs_school, 'needs_visa', v_row.needs_visa
  );
end;
$$;
revoke all on function public.journey_dependent_upsert(jsonb) from public, anon;
grant execute on function public.journey_dependent_upsert(jsonb) to authenticated;

create or replace function public.journey_dependent_remove(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_n integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  delete from public.journey_dependents where id = p_id and user_id = v_uid;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  update public.journey_profiles
    set number_of_dependents = (select count(*)::int from public.journey_dependents d where d.user_id = v_uid),
        updated_at = now()
    where id = v_uid;
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;
revoke all on function public.journey_dependent_remove(uuid) from public, anon;
grant execute on function public.journey_dependent_remove(uuid) to authenticated;

-- ── Attach validated journey documents to an open Modo PANFILO request ────────
-- Specialists see titles only (no storage keys / file bytes through this table).

create table if not exists public.panfilo_request_documents (
  request_id uuid not null references public.panfilo_requests (id) on delete cascade,
  document_id uuid not null references public.journey_documents (id) on delete cascade,
  title text not null,
  attached_at timestamptz not null default now(),
  primary key (request_id, document_id)
);
alter table public.panfilo_request_documents enable row level security;
revoke all on public.panfilo_request_documents from public, anon, authenticated;

create or replace function public.panfilo_request_attach_documents(p_request_id uuid, p_document_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.panfilo_requests%rowtype;
  v_id uuid;
  v_title text;
  v_attached integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_request_id is null or p_document_ids is null or cardinality(p_document_ids) < 1 or cardinality(p_document_ids) > 5 then
    raise exception 'invalid documents' using errcode = '22023';
  end if;
  select * into v_req from public.panfilo_requests r where r.id = p_request_id and r.member_id = v_uid;
  if v_req.id is null then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if v_req.status is distinct from 'open' or v_req.redacted_at is not null then
    raise exception 'request closed' using errcode = '22023';
  end if;
  foreach v_id in array p_document_ids loop
    select d.title into v_title
    from public.journey_documents d
    where d.id = v_id and d.user_id = v_uid
      and d.status = 'approved' and coalesce(d.ai_verified, false) = true;
    if v_title is null then
      raise exception 'document not ready' using errcode = '22023';
    end if;
    insert into public.panfilo_request_documents (request_id, document_id, title)
    values (p_request_id, v_id, left(v_title, 120))
    on conflict (request_id, document_id) do update set title = excluded.title, attached_at = now();
    v_attached := v_attached + 1;
    v_items := v_items || jsonb_build_array(jsonb_build_object('document_id', v_id, 'title', left(v_title, 120)));
  end loop;
  return jsonb_build_object('ok', true, 'request_id', p_request_id, 'attached', v_attached, 'documents', v_items);
end;
$$;
revoke all on function public.panfilo_request_attach_documents(uuid, uuid[]) from public, anon;
grant execute on function public.panfilo_request_attach_documents(uuid, uuid[]) to authenticated;

-- Member + specialist (recipient of open request) may list titles only.
create or replace function public.panfilo_request_documents_list(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_ok boolean := false;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select true into v_ok from public.panfilo_requests r
    where r.id = p_request_id and r.member_id = v_uid;
  if not coalesce(v_ok, false) then
    select true into v_ok
    from public.panfilo_request_recipients rec
    where rec.request_id = p_request_id and rec.owner_id = v_uid;
  end if;
  if not coalesce(v_ok, false) then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('document_id', d.document_id, 'title', d.title, 'attached_at', d.attached_at) order by d.attached_at)
    from public.panfilo_request_documents d where d.request_id = p_request_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.panfilo_request_documents_list(uuid) from public, anon;
grant execute on function public.panfilo_request_documents_list(uuid) to authenticated;

-- ── Reschedule = cancel + create in one audited call ─────────────────────────

create or replace function public.booking_reschedule(
  p_booking_id uuid,
  p_service_id uuid,
  p_starts_at timestamptz,
  p_mode text default 'standard',
  p_note text default null,
  p_customer_time_zone text default null,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_cancel jsonb;
  v_create jsonb;
begin
  v_cancel := public.booking_cancel(p_booking_id, coalesce(nullif(btrim(p_reason), ''), 'reschedule'));
  v_create := public.booking_create(p_service_id, p_starts_at, coalesce(p_mode, 'standard'), p_note, p_customer_time_zone);
  return jsonb_build_object(
    'ok', true,
    'cancelled_booking_id', p_booking_id,
    'booking', v_create
  );
end;
$$;
revoke all on function public.booking_reschedule(uuid, uuid, timestamptz, text, text, text, text) from public, anon;
grant execute on function public.booking_reschedule(uuid, uuid, timestamptz, text, text, text, text) to authenticated;
