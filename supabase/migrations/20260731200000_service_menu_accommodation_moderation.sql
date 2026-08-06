-- Extends moderation to three more business-created listings: services, the
-- interactive service menu, and accommodation listings.
--
-- REAL GAPS FOUND AND FIXED HERE:
--   * `services_select_public` was `USING (true)` for every client role, with no
--     status column at all — a newly created service was public the instant it
--     was inserted, no review possible.
--   * `interactive_menus`' "Menus são públicos" policy was the same `USING (true)`
--     gap — same as above.
--   * `accommodations` already had a correct pending/active gate and RLS (verified
--     separately), but no admin_message/notification — approving or rejecting a
--     listing told the owner nothing.
--   * The admin "Alojamentos" tab that reviews accommodations was, separately,
--     completely dead: nothing in AdminPage.tsx ever fetched into its `accommodations`
--     state, so it always rendered empty. Replaced by AdminAccommodationApprovals.

-- ── services ────────────────────────────────────────────────────────────────
-- Backfill existing services as 'active' (nothing disappears), THEN flip the
-- default to 'pending' so only new services enter the queue — same two-step used
-- for posts.
alter table public.services
  add column if not exists status text not null default 'active',
  add column if not exists admin_message text,
  add column if not exists moderated_at timestamptz,
  add column if not exists moderated_by uuid;

alter table public.services alter column status set default 'pending';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'services_status_check') then
    alter table public.services
      add constraint services_status_check check (status in ('pending', 'active', 'rejected'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'services_admin_message_len') then
    alter table public.services
      add constraint services_admin_message_len check (admin_message is null or char_length(admin_message) <= 2000);
  end if;
end $$;

create index if not exists services_status_idx on public.services (status);

drop policy if exists services_select_public on public.services;
create policy services_select_public
  on public.services for select
  to anon, authenticated
  using (
    status = 'active'
    or exists (
      select 1 from public.business_profiles bp
      where bp.id = services.business_id and bp.owner_id = (select auth.uid())
    )
    or (select public.is_admin())
  );

create or replace function public.enforce_service_moderation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select public.is_admin()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.moderated_at := null;
    new.moderated_by := null;
    new.admin_message := null;
    return new;
  end if;

  new.status := old.status;
  new.moderated_at := old.moderated_at;
  new.moderated_by := old.moderated_by;
  new.admin_message := old.admin_message;
  return new;
end;
$$;

revoke all on function public.enforce_service_moderation() from public, anon, authenticated;

drop trigger if exists enforce_service_moderation_trg on public.services;
create trigger enforce_service_moderation_trg
  before insert or update on public.services
  for each row execute function public.enforce_service_moderation();

create or replace function public.moderate_service(p_service_id uuid, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_biz uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id into v_biz from public.services where id = p_service_id;
  if not found then
    raise exception 'Service not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.services
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_service_id;

  if p_status = 'active' then
    v_title := 'Serviço aprovado';
    v_body := coalesce(v_note, 'O seu serviço foi aprovado e já está visível.');
  elsif p_status = 'rejected' then
    v_title := 'Serviço rejeitado';
    v_body := coalesce(v_note, 'O seu serviço não foi aprovado pela equipa.');
  else
    v_title := 'Serviço em revisão';
    v_body := coalesce(v_note, 'O seu serviço voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, dedupe_key)
    values (
      v_owner, v_biz, 'service_moderation', v_title, v_body, 'sent',
      'service_moderation:' || p_service_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('service_id', p_service_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

revoke all on function public.moderate_service(uuid, text, text) from public, anon;
grant execute on function public.moderate_service(uuid, text, text) to authenticated;

-- ── interactive_menus (the business's "service menu" widget) ─────────────────
alter table public.interactive_menus
  add column if not exists status text not null default 'active',
  add column if not exists admin_message text,
  add column if not exists moderated_at timestamptz,
  add column if not exists moderated_by uuid;

alter table public.interactive_menus alter column status set default 'pending';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'interactive_menus_status_check') then
    alter table public.interactive_menus
      add constraint interactive_menus_status_check check (status in ('pending', 'active', 'rejected'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'interactive_menus_admin_message_len') then
    alter table public.interactive_menus
      add constraint interactive_menus_admin_message_len check (admin_message is null or char_length(admin_message) <= 2000);
  end if;
end $$;

create index if not exists interactive_menus_status_idx on public.interactive_menus (status);

drop policy if exists "Menus são públicos" on public.interactive_menus;
create policy interactive_menus_select_public
  on public.interactive_menus for select
  to anon, authenticated
  using (
    status = 'active'
    or exists (
      select 1 from public.business_profiles bp
      where bp.id = interactive_menus.business_id and bp.owner_id = (select auth.uid())
    )
    or (select public.is_admin())
  );

create or replace function public.enforce_menu_moderation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select public.is_admin()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.moderated_at := null;
    new.moderated_by := null;
    new.admin_message := null;
    return new;
  end if;

  new.status := old.status;
  new.moderated_at := old.moderated_at;
  new.moderated_by := old.moderated_by;
  new.admin_message := old.admin_message;
  return new;
end;
$$;

revoke all on function public.enforce_menu_moderation() from public, anon, authenticated;

drop trigger if exists enforce_menu_moderation_trg on public.interactive_menus;
create trigger enforce_menu_moderation_trg
  before insert or update on public.interactive_menus
  for each row execute function public.enforce_menu_moderation();

create or replace function public.moderate_menu(p_menu_id uuid, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_biz uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id into v_biz from public.interactive_menus where id = p_menu_id;
  if not found then
    raise exception 'Menu not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.interactive_menus
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_menu_id;

  if p_status = 'active' then
    v_title := 'Menu de serviços aprovado';
    v_body := coalesce(v_note, 'O seu menu de serviços foi aprovado e já está visível.');
  elsif p_status = 'rejected' then
    v_title := 'Menu de serviços rejeitado';
    v_body := coalesce(v_note, 'O seu menu de serviços não foi aprovado pela equipa.');
  else
    v_title := 'Menu de serviços em revisão';
    v_body := coalesce(v_note, 'O seu menu de serviços voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, dedupe_key)
    values (
      v_owner, v_biz, 'menu_moderation', v_title, v_body, 'sent',
      'menu_moderation:' || p_menu_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('menu_id', p_menu_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

revoke all on function public.moderate_menu(uuid, text, text) from public, anon;
grant execute on function public.moderate_menu(uuid, text, text) to authenticated;

-- ── accommodations ────────────────────────────────────────────────────────
-- Status + RLS already correct (pending/active gate verified separately). Adding
-- only the message/audit columns and the notifying RPC, for parity with the rest.
alter table public.accommodations
  add column if not exists admin_message text,
  add column if not exists moderated_at timestamptz,
  add column if not exists moderated_by uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'accommodations_admin_message_len') then
    alter table public.accommodations
      add constraint accommodations_admin_message_len check (admin_message is null or char_length(admin_message) <= 2000);
  end if;
end $$;

create or replace function public.moderate_accommodation(p_accommodation_id uuid, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select owner_id into v_owner from public.accommodations where id = p_accommodation_id;
  if not found then
    raise exception 'Accommodation not found' using errcode = 'P0002';
  end if;

  update public.accommodations
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_accommodation_id;

  if p_status = 'active' then
    v_title := 'Alojamento aprovado';
    v_body := coalesce(v_note, 'O seu anúncio de alojamento foi aprovado e já está visível.');
  elsif p_status = 'rejected' then
    v_title := 'Alojamento rejeitado';
    v_body := coalesce(v_note, 'O seu anúncio de alojamento não foi aprovado pela equipa.');
  else
    v_title := 'Alojamento em revisão';
    v_body := coalesce(v_note, 'O seu anúncio de alojamento voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, type, title, content, status, dedupe_key)
    values (
      v_owner, 'accommodation_moderation', v_title, v_body, 'sent',
      'accommodation_moderation:' || p_accommodation_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('accommodation_id', p_accommodation_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

revoke all on function public.moderate_accommodation(uuid, text, text) from public, anon;
grant execute on function public.moderate_accommodation(uuid, text, text) to authenticated;
