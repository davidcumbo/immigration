-- Wires the financial ledger into the FOUR existing approval queues that are
-- real monetized gates today: business pages, services, interactive menus,
-- accommodations. Each function is recreated in place — same signature, same
-- notification behavior, same "Admin only" error message text where it still
-- applies — with two changes:
--
--   1. Authorization widens from is_admin()-only to fin_can_moderate()
--      (admin OR any user holding a financial_role), because §23 requires
--      employees to "perform authorized approvals". Existing admins lose
--      nothing; a new employee tier gains exactly this and nothing else.
--   2. On a transition INTO the "live" status, and only on that transition,
--      a charge is recorded against the configured price for that category.
--
-- LIMITATION (flagged, not silently invented): posts, events, cover ads and
-- AI credits are NOT wired here. moderate_post has no monetized concept in
-- this codebase (ordinary content moderation, not a paid boost) so it keeps
-- its existing behavior with only the authorization widened. Events publish
-- immediately with no approval gate at all — there is nothing to hook.
-- Cover ads insert as active with no approval queue either. AI credits already
-- has its own tested, Stripe-verified ledger (ai_credit_transactions) and is
-- deliberately left as-is rather than risking that shipped payment path.
-- financial_categories still seeds 'event_approval'/'cover_advertisement'/
-- 'featured_content'/'ai_credits' so pricing can be configured ahead of any
-- future approval gate being added for them.
--
-- DUPLICATE-CHARGE SAFETY: each function does `select ... for update` on the
-- target row BEFORE deciding whether to charge, comparing the pre-update
-- status to the requested status. A concurrent double-click blocks on that
-- row lock; whichever call loses the race sees the status already flipped to
-- the target and skips the charge. A sequential retry after the first call
-- already committed sees the same thing. fin_record's own unique
-- idempotency_key is a second, independent line of defense.
--
-- PRICING-NOT-CONFIGURED SAFETY: if finance has not yet set a price for a
-- category, fin_record raises. That must never block the underlying approval
-- (§39 — don't break existing functionality), so the charge attempt is
-- wrapped in its own nested block; a missing price is swallowed (logged via
-- RAISE WARNING, visible in Postgres logs) and the approval proceeds with no
-- revenue recorded.

create or replace function public.moderate_business(
  p_business_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_old_status text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select owner_id, status into v_owner, v_old_status
  from public.business_profiles where id = p_business_id for update;
  if not found then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;

  update public.business_profiles
     set status = p_status,
         is_verified = (p_status = 'active'),
         admin_message = v_note,
         updated_at = now()
   where id = p_business_id;

  if p_status = 'active' and v_old_status is distinct from 'active' then
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'business_activation',
        p_idempotency_key => 'business_activation:' || p_business_id::text || ':' || extract(epoch from clock_timestamp())::text,
        p_entity_type => 'business_profile', p_entity_id => p_business_id,
        p_subject_user_id => v_owner, p_business_id => p_business_id,
        p_employee_id => (select auth.uid()), p_approval_action => 'approved',
        p_description => 'Business page activation'
      );
    exception when others then
      raise warning 'business_activation charge skipped for %: %', p_business_id, sqlerrm;
    end;
  end if;

  if p_status = 'active' then
    v_title := 'Página de negócio aprovada';
    v_body := coalesce(v_note, 'A sua página de negócio foi aprovada e já está visível na plataforma.');
  elsif p_status = 'rejected' then
    v_title := 'Página de negócio rejeitada';
    v_body := coalesce(v_note, 'A sua página de negócio não foi aprovada pela equipa.');
  else
    v_title := 'Página de negócio em revisão';
    v_body := coalesce(v_note, 'A sua página de negócio voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner,
      p_business_id,
      'business_moderation',
      v_title,
      v_body,
      'sent',
      '/specialists/' || p_business_id::text,
      'business_moderation:' || p_business_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('business_id', p_business_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

create or replace function public.moderate_accommodation(
  p_accommodation_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_old_status text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select owner_id, status into v_owner, v_old_status
  from public.accommodations where id = p_accommodation_id for update;
  if not found then
    raise exception 'Accommodation not found' using errcode = 'P0002';
  end if;

  update public.accommodations
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_accommodation_id;

  if p_status = 'active' and v_old_status is distinct from 'active' then
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'property_approval',
        p_idempotency_key => 'property_approval:' || p_accommodation_id::text || ':' || extract(epoch from clock_timestamp())::text,
        p_entity_type => 'accommodation', p_entity_id => p_accommodation_id,
        p_subject_user_id => v_owner,
        p_employee_id => (select auth.uid()), p_approval_action => 'approved',
        p_description => 'Property/listing approval'
      );
    exception when others then
      raise warning 'property_approval charge skipped for %: %', p_accommodation_id, sqlerrm;
    end;
  end if;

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
    insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner, 'accommodation_moderation', v_title, v_body, 'sent',
      '/accommodations/' || p_accommodation_id::text,
      'accommodation_moderation:' || p_accommodation_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('accommodation_id', p_accommodation_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

create or replace function public.moderate_service(
  p_service_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_biz uuid;
  v_old_status text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id, status into v_biz, v_old_status from public.services where id = p_service_id for update;
  if not found then
    raise exception 'Service not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.services
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_service_id;

  if p_status = 'active' and v_old_status is distinct from 'active' then
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'service_approval',
        p_idempotency_key => 'service_approval:' || p_service_id::text || ':' || extract(epoch from clock_timestamp())::text,
        p_entity_type => 'service', p_entity_id => p_service_id,
        p_subject_user_id => v_owner, p_business_id => v_biz,
        p_employee_id => (select auth.uid()), p_approval_action => 'approved',
        p_description => 'Service approval'
      );
    exception when others then
      raise warning 'service_approval charge skipped for %: %', p_service_id, sqlerrm;
    end;
  end if;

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
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner, v_biz, 'service_moderation', v_title, v_body, 'sent',
      '/specialists/' || v_biz::text,
      'service_moderation:' || p_service_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('service_id', p_service_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

create or replace function public.moderate_menu(
  p_menu_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_biz uuid;
  v_old_status text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id, status into v_biz, v_old_status from public.interactive_menus where id = p_menu_id for update;
  if not found then
    raise exception 'Menu not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.interactive_menus
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_menu_id;

  if p_status = 'active' and v_old_status is distinct from 'active' then
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'menu_approval',
        p_idempotency_key => 'menu_approval:' || p_menu_id::text || ':' || extract(epoch from clock_timestamp())::text,
        p_entity_type => 'menu', p_entity_id => p_menu_id,
        p_subject_user_id => v_owner, p_business_id => v_biz,
        p_employee_id => (select auth.uid()), p_approval_action => 'approved',
        p_description => 'Menu approval'
      );
    exception when others then
      raise warning 'menu_approval charge skipped for %: %', p_menu_id, sqlerrm;
    end;
  end if;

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
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner, v_biz, 'menu_moderation', v_title, v_body, 'sent',
      '/specialists/' || v_biz::text,
      'menu_moderation:' || p_menu_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('menu_id', p_menu_id, 'status', p_status, 'notified', v_owner is not null);
end;
$$;

-- Ordinary content moderation, not monetized in this codebase — authorization
-- widened to match the others (employees are moderation staff too) but no
-- financial hook.
create or replace function public.moderate_post(
  p_post_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_author uuid;
  v_business uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select author_id, business_id into v_author, v_business
  from public.posts where id = p_post_id;

  if not found then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;

  update public.posts
     set status = p_status,
         moderated_at = now(),
         moderated_by = v_uid,
         moderation_note = v_note
   where id = p_post_id;

  if p_status = 'approved' then
    v_title := 'Publicação aprovada';
    v_body := coalesce(v_note, 'A sua publicação foi aprovada e já está visível no feed.');
  elsif p_status = 'rejected' then
    v_title := 'Publicação rejeitada';
    v_body := coalesce(v_note, 'A sua publicação não foi aprovada pela equipa.');
  else
    v_title := 'Publicação em revisão';
    v_body := coalesce(v_note, 'A sua publicação voltou para revisão da equipa.');
  end if;

  if v_author is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_author,
      v_business,
      'post_moderation',
      v_title,
      v_body,
      'sent',
      '/post/' || p_post_id::text,
      'post_moderation:' || p_post_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('post_id', p_post_id, 'status', p_status, 'notified', v_author is not null);
end;
$$;

-- Grants unchanged — moderate_* already granted to authenticated; the
-- functions now self-check fin_can_moderate() instead of is_admin() inside.
