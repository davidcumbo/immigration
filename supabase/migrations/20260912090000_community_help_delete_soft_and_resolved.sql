-- Broadens leader deletion: "os líderes podem eliminar os pedidos que já
-- tem contribuições e com status RESOLVIDO, pois somente os logs ficam no
-- membro" -- a request that already has money attached can now be deleted
-- too, but ONLY once fulfillment_stage = 'resolved' (the leader-confirmed
-- "Resolvido" state -- independent of the financial `status` column, same
-- distinction the stage timeline/stepper already draws throughout this
-- feature). A request with contributions that is NOT yet resolved is still
-- refused, same as before -- suspend/reject/close remain the tools for that.
--
-- The previous hard-DELETE design (20260911170000) only ever had to handle
-- the zero-contribution case, where physically removing the row and relying
-- on community_audit_log for the "log stays with the member" requirement
-- was safe. It cannot extend to a resolved-with-contributions request:
-- community_contributions.help_request_id is ON DELETE RESTRICT specifically
-- to protect the immutable financial ledger, and there is no safe way to
-- detach a CONFIRMED contribution from its request (the ledger's own
-- immutability trigger explicitly forbids changing help_request_id on any
-- existing contribution row, confirmed via pg_get_functiondef on
-- community_contribution_immutable() before touching any of this).
--
-- So this switches the mechanism to a SOFT delete: community_help_requests
-- gains deleted_at/deleted_by/delete_reason, and community_help_delete() now
-- UPDATEs those columns instead of removing the row. The FK is never
-- exercised at all (no DELETE happens), so the ledger is untouched by
-- construction, not by a business-rule promise. Every read-facing RPC is
-- updated to treat a deleted_at row as gone (excluded from public/leader
-- listings and the detail page; every remaining mutation RPC's row lookup
-- also excludes it, so a deleted row is fully inert). The one exception is
-- the requester's own community_help_my_requests(), which now returns
-- deleted_at/delete_reason instead of omitting deleted rows -- this IS the
-- log the member keeps seeing, so the separate audit-log-snapshot RPC from
-- 20260911170000 (community_help_my_deleted_requests) is retired: with the
-- live row itself preserved, that JSON-snapshot read-back is now redundant
-- and less accurate (it could never reflect a real amount_raised; the live
-- table always can, since contributions still point at a real row).

alter table public.community_help_requests
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null,
  add column if not exists delete_reason text;

drop trigger if exists enforce_platform_text_safety_trigger on public.community_help_requests;
create trigger enforce_platform_text_safety_trigger before insert or update on public.community_help_requests
  for each row execute function public.enforce_platform_text_safety(
    'title', '500', 'category', '2000', 'description', '20000', 'objective', '2000', 'currency', '100',
    'status', '100', 'rejection_reason', '20000', 'suspension_reason', '20000', 'leader_note', '2000',
    'category_other', '2000', 'fulfillment_stage', '2000', 'delete_reason', '20000');

-- ---------------------------------------------------------------------------
-- community_help_delete(): soft delete, broadened business rule.
-- ---------------------------------------------------------------------------
create or replace function public.community_help_delete(p_request_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_has_contrib boolean;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.deleted_at is not null then
    raise exception 'Este pedido já foi eliminado' using errcode = 'P0001';
  end if;

  v_has_contrib := exists (select 1 from public.community_contributions c where c.help_request_id = p_request_id);
  if v_has_contrib and v_row.fulfillment_stage <> 'resolved' then
    raise exception 'Este pedido tem contribuições associadas e ainda não foi resolvido; suspenda, rejeite ou feche em vez de eliminar' using errcode = 'P0001';
  end if;

  perform public.community_rate_limit('help_request_delete', 100, 3600);

  update public.community_help_requests
     set deleted_at = now(), deleted_by = auth.uid(), delete_reason = v_reason
   where id = p_request_id;

  -- Feed/Story distribution surfaces are not part of the financial ledger --
  -- safe to actually remove them, unlike the request row itself.
  delete from public.path_content_tags where kind = 'help_request' and target_id = p_request_id;
  delete from public.path_content_tags t
   using public.turismo_posts tp
   where t.kind = 'story' and t.target_id = tp.id and tp.help_request_id = p_request_id;
  delete from public.turismo_posts where help_request_id = p_request_id;

  perform public.community_audit_write(
    'help_request_deleted', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status, 'fulfillment_stage', v_row.fulfillment_stage),
    jsonb_build_object('deleted', true, 'reason', v_reason));

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.community_help_delete(uuid, text) from public;
grant execute on function public.community_help_delete(uuid, text) to authenticated;

-- Retired: the live row now IS the log (see community_help_my_requests below).
drop function if exists public.community_help_my_deleted_requests();

-- ---------------------------------------------------------------------------
-- community_help_my_requests(): now includes deleted_at/delete_reason and
-- does NOT filter deleted rows out -- this is exactly the "log stays with
-- the member" surface. The frontend renders a deleted row read-only.
-- ---------------------------------------------------------------------------
drop function if exists public.community_help_my_requests();
create function public.community_help_my_requests()
returns table (
  id uuid, title text, category text, category_other text, status text, fulfillment_stage text,
  currency text, target_amount numeric, confirmed_gross numeric, progress_pct numeric,
  contributor_count bigint, country_name text, city text,
  rejection_reason text, suspension_reason text,
  created_at timestamptz, submitted_at timestamptz, reviewed_at timestamptz,
  deleted_at timestamptz, delete_reason text
)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  return query
  select r.id, r.title, r.category, r.category_other, r.status, r.fulfillment_stage, r.currency, r.target_amount,
         coalesce(cc.gross, 0), round(least(100, coalesce(cc.gross, 0) / r.target_amount * 100), 2),
         coalesce(cc.contributors, 0), c.name::text, ch.city,
         r.rejection_reason, r.suspension_reason,
         r.created_at, r.submitted_at, r.reviewed_at,
         r.deleted_at, r.delete_reason
    from public.community_help_requests r
    join public.communities cm on cm.id = r.community_id
    join public.countries c on c.id = cm.country_id
    left join public.community_local_chapters ch on ch.id = r.local_chapter_id
    left join lateral (
      select coalesce(sum(cc2.amount), 0) as gross, count(*) as contributors
        from public.community_contributions cc2
       where cc2.help_request_id = r.id and cc2.status = 'confirmed'
    ) cc on true
   where r.requester_id = auth.uid()
   order by r.created_at desc;
end;
$$;

revoke all on function public.community_help_my_requests() from public;
grant execute on function public.community_help_my_requests() to authenticated;

-- ---------------------------------------------------------------------------
-- Every other read/mutation RPC: a deleted row is fully inert and invisible
-- to everyone except the requester's own list above. Each edit below is the
-- minimal one -- an added `deleted_at is null` predicate -- against the body
-- pulled fresh from pg_get_functiondef immediately before writing this
-- migration, per the standing rule after the rec_record_events incident.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_detail(p_request_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_is_owner boolean;
  v_is_leader boolean;
  v_gross numeric;
  v_contributors integer;
  v_trust integer;
  v_country_name text;
  v_city text;
  v_reviewer_name text;
  v_requester_name text;
  v_requester_username text;
  v_requester_avatar text;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null;
  if not found then
    raise exception 'Not found' using errcode = '42501';
  end if;

  v_is_owner := v_row.requester_id = auth.uid();
  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
  v_is_leader := public.community_can('community.help.read', v_scope.country_id, v_scope.city, null);

  if not v_is_owner and not v_is_leader and v_row.status not in ('active', 'goal_reached') then
    raise exception 'Not found' using errcode = '42501';
  end if;

  select coalesce(sum(amount), 0), count(*) into v_gross, v_contributors
    from public.community_contributions where help_request_id = p_request_id and status = 'confirmed';
  select count(*) into v_trust from public.community_contributions
   where user_id = v_row.requester_id and status = 'confirmed';
  select c.name::text into v_country_name from public.countries c where c.id = v_scope.country_id;
  v_city := v_scope.city;
  if v_row.reviewed_by is not null then
    select full_name into v_reviewer_name from public.profiles where id = v_row.reviewed_by;
  end if;
  select full_name, username, avatar_url into v_requester_name, v_requester_username, v_requester_avatar
    from public.profiles where id = v_row.requester_id;

  select jsonb_build_object(
    'id', v_row.id, 'title', v_row.title, 'category', v_row.category, 'category_other', v_row.category_other,
    'description', v_row.description, 'objective', v_row.objective,
    'currency', v_row.currency, 'target_amount', v_row.target_amount,
    'confirmed_gross', v_gross, 'progress_pct', round(least(100, v_gross / v_row.target_amount * 100), 2),
    'contributor_count', v_contributors, 'status', v_row.status, 'fulfillment_stage', v_row.fulfillment_stage,
    'country_name', v_country_name, 'city', v_city,
    'requester_id', v_row.requester_id, 'requester_trust_count', v_trust,
    'requester_name', v_requester_name, 'requester_username', v_requester_username,
    'requester_avatar_url', v_requester_avatar,
    'created_at', v_row.created_at, 'submitted_at', v_row.submitted_at, 'reviewed_at', v_row.reviewed_at,
    'is_owner', v_is_owner, 'is_leader', v_is_leader
  ) into v_result;

  if v_is_owner or v_is_leader then
    v_result := v_result || jsonb_build_object(
      'rejection_reason', v_row.rejection_reason, 'suspension_reason', v_row.suspension_reason);
  end if;
  if v_is_leader then
    v_result := v_result || jsonb_build_object('leader_note', v_row.leader_note, 'reviewed_by_name', v_reviewer_name);
  end if;

  return v_result;
end;
$$;

create or replace function public.community_help_public_list(
  p_country_id uuid default null,
  p_local_chapter_id uuid default null,
  p_category text default null,
  p_limit integer default 12,
  p_offset integer default 0
)
returns table (
  id uuid, title text, category text, category_other text, description text,
  currency text, target_amount numeric, confirmed_gross numeric, progress_pct numeric,
  contributor_count bigint, status text, fulfillment_stage text,
  country_name text, city text,
  requester_id uuid, requester_name text, requester_username text, requester_avatar_url text,
  requester_trust_count bigint,
  reviewed_at timestamptz, created_at timestamptz, total_count bigint
)
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  return query
  with base as (
    select r.*
      from public.community_help_requests r
      join public.communities cm on cm.id = r.community_id
     where r.status in ('active', 'goal_reached')
       and r.deleted_at is null
       and (p_country_id is null or cm.country_id = p_country_id)
       and (p_local_chapter_id is null or r.local_chapter_id = p_local_chapter_id)
       and (p_category is null or r.category = p_category)
  ), counted as (select count(*) as n from base)
  select
    b.id, b.title, b.category, b.category_other, b.description,
    b.currency, b.target_amount, coalesce(cc.gross, 0),
    round(least(100, coalesce(cc.gross, 0) / b.target_amount * 100), 2),
    coalesce(cc.contributors, 0), b.status, b.fulfillment_stage,
    c.name::text, ch.city,
    b.requester_id, p.full_name, p.username, p.avatar_url,
    coalesce(tc.trust, 0),
    b.reviewed_at, b.created_at, cnt.n
    from base b
    cross join counted cnt
    join public.communities cm on cm.id = b.community_id
    join public.countries c on c.id = cm.country_id
    left join public.community_local_chapters ch on ch.id = b.local_chapter_id
    join public.profiles p on p.id = b.requester_id
    left join lateral (
      select coalesce(sum(cc2.amount), 0) as gross, count(*) as contributors
        from public.community_contributions cc2
       where cc2.help_request_id = b.id and cc2.status = 'confirmed'
    ) cc on true
    left join lateral (
      select count(*) as trust from public.community_contributions cc3
       where cc3.user_id = b.requester_id and cc3.status = 'confirmed'
    ) tc on true
   order by b.reviewed_at desc nulls last, b.created_at desc
   limit v_limit offset v_offset;
end;
$$;

create or replace function public.community_help_leader_queue(
  p_country_id uuid default null,
  p_city text default null,
  p_status text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid, title text, category text, category_other text, description text, objective text,
  currency text, target_amount numeric, confirmed_gross numeric, progress_pct numeric,
  contributor_count bigint, status text, fulfillment_stage text,
  country_name text, city text,
  requester_id uuid, requester_name text, requester_username text, requester_avatar_url text,
  requester_trust_count bigint,
  rejection_reason text, suspension_reason text, leader_note text, reviewed_by_name text,
  submitted_at timestamptz, reviewed_at timestamptz, created_at timestamptz, total_count bigint
)
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select * into v_scope from public.community_resolve_scope('community.help.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select r.*, cm.country_id as r_country_id, coalesce(ch.city_key, null) as r_city_key
      from public.community_help_requests r
      join public.communities cm on cm.id = r.community_id
      left join public.community_local_chapters ch on ch.id = r.local_chapter_id
     where r.status <> 'draft'
       and r.deleted_at is null
       and (v_country is null or cm.country_id = v_country)
       and (v_city_key is null or ch.city_key = v_city_key)
       and (p_status is null or r.status = p_status)
  ), counted as (select count(*) as n from base)
  select
    b.id, b.title, b.category, b.category_other, b.description, b.objective,
    b.currency, b.target_amount, coalesce(cc.gross, 0),
    round(least(100, coalesce(cc.gross, 0) / b.target_amount * 100), 2),
    coalesce(cc.contributors, 0), b.status, b.fulfillment_stage,
    c.name::text, ch.city,
    b.requester_id, p.full_name, p.username, p.avatar_url,
    coalesce(tc.trust, 0),
    b.rejection_reason, b.suspension_reason, b.leader_note,
    rb.full_name, b.submitted_at, b.reviewed_at, b.created_at, cnt.n
    from base b
    cross join counted cnt
    join public.countries c on c.id = b.r_country_id
    left join public.community_local_chapters ch on ch.id = b.local_chapter_id
    join public.profiles p on p.id = b.requester_id
    left join public.profiles rb on rb.id = b.reviewed_by
    left join lateral (
      select coalesce(sum(cc2.amount), 0) as gross, count(*) as contributors
        from public.community_contributions cc2
       where cc2.help_request_id = b.id and cc2.status = 'confirmed'
    ) cc on true
    left join lateral (
      select count(*) as trust from public.community_contributions cc3
       where cc3.user_id = b.requester_id and cc3.status = 'confirmed'
    ) tc on true
   order by
     case b.status when 'pending_review' then 0 else 1 end,
     b.submitted_at desc nulls last, b.created_at desc
   limit v_limit offset v_offset;
end;
$$;

create or replace function public.community_help_cancel(p_request_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_is_owner boolean;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_is_owner := v_row.requester_id = auth.uid();
  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  if not v_is_owner and not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status not in ('draft', 'pending_review', 'active') then
    raise exception 'Este pedido não pode ser cancelado no estado atual' using errcode = 'P0001';
  end if;

  update public.community_help_requests
     set status = 'cancelled', closed_at = now(),
         suspension_reason = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), suspension_reason)
   where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_cancelled', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'cancelled'));

  if not v_is_owner then
    perform public.community_help_notify_user(
      v_row.requester_id, 'community_help_cancelled', 'Pedido de ajuda cancelado', v_row.title,
      '/community?help=' || p_request_id::text, 'help_cancelled:' || p_request_id::text);
  end if;

  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$$;

create or replace function public.community_help_close(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_is_owner boolean;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_is_owner := v_row.requester_id = auth.uid();
  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  if not v_is_owner and not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status not in ('active', 'goal_reached') then
    raise exception 'Este pedido não pode ser encerrado no estado atual' using errcode = 'P0001';
  end if;

  update public.community_help_requests set status = 'closed', closed_at = now() where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_closed', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'closed'));

  return jsonb_build_object('ok', true, 'status', 'closed');
end;
$$;

create or replace function public.community_help_confirm_resolution(p_request_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_contributor record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_decision not in ('approve', 'reject') then
    raise exception 'Decisão inválida' using errcode = '22023';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.fulfillment_stage <> 'pending_confirmation' then
    raise exception 'Este pedido não aguarda confirmação de resolução' using errcode = 'P0001';
  end if;

  perform public.community_rate_limit('help_stage_confirm', 200, 3600);

  update public.community_help_requests
     set fulfillment_stage = case when v_decision = 'approve' then 'resolved' else 'resolving' end,
         fulfillment_stage_updated_at = now()
   where id = p_request_id;

  perform public.community_audit_write(
    'help_request_resolution_' || case when v_decision = 'approve' then 'confirmed' else 'rejected' end,
    'success', v_row.requester_id, 'help_request', p_request_id, v_scope.country_id, v_scope.city, null,
    jsonb_build_object('fulfillment_stage', 'pending_confirmation'),
    jsonb_build_object('fulfillment_stage', case when v_decision = 'approve' then 'resolved' else 'resolving' end));

  if v_decision = 'approve' then
    for v_contributor in
      select distinct c.user_id
        from public.community_contributions c
       where c.help_request_id = p_request_id and c.status = 'confirmed'
    loop
      perform public.community_help_notify_user(
        v_contributor.user_id, 'community_help_resolved',
        'Pedido resolvido',
        'O problema de "' || v_row.title || '" que você contribuiu finalmente já foi resolvido, muito obrigado!',
        '/ajuda-comunidade/' || p_request_id::text,
        'help_resolved:' || p_request_id::text || ':' || v_contributor.user_id::text);
    end loop;
  end if;

  return jsonb_build_object(
    'ok', true,
    'fulfillment_stage', case when v_decision = 'approve' then 'resolved' else 'resolving' end);
end;
$$;

create or replace function public.community_help_contribute(p_request_id uuid, p_amount numeric, p_idempotency_key uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_existing record;
  v_row record;
  v_scope record;
  v_amount numeric;
  v_new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'Missing idempotency key' using errcode = '22023';
  end if;

  select id, help_request_id, user_id, amount, currency, status into v_existing
    from public.community_contributions where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.help_request_id <> p_request_id or v_existing.user_id <> auth.uid() then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    return jsonb_build_object(
      'id', v_existing.id, 'status', v_existing.status,
      'amount', v_existing.amount, 'currency', v_existing.currency, 'replay', true);
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if v_row.status <> 'active' then
    raise exception 'Este pedido não está a aceitar contribuições neste momento' using errcode = 'P0001';
  end if;

  if p_amount is null or p_amount = 'NaN'::numeric or p_amount <= 0 or p_amount > 999999999.99 then
    raise exception 'Indique um valor de contribuição válido' using errcode = '22023';
  end if;
  v_amount := round(p_amount, 2);

  perform public.community_rate_limit('help_contribution_create', 30, 3600);

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  insert into public.community_contributions (
    help_request_id, user_id, amount, currency, status, country_id, city, declared_at, idempotency_key
  ) values (
    p_request_id, auth.uid(), v_amount, v_row.currency, 'pending', v_scope.country_id, v_scope.city, now(), p_idempotency_key
  )
  on conflict (idempotency_key) where idempotency_key is not null do nothing
  returning id into v_new_id;

  if v_new_id is null then
    select id into v_new_id from public.community_contributions where idempotency_key = p_idempotency_key;
  else
    perform public.community_audit_write(
      'help_contribution_created', 'success', auth.uid(), 'help_contribution', v_new_id,
      v_scope.country_id, v_scope.city, null,
      null, jsonb_build_object('help_request_id', p_request_id, 'amount', v_amount, 'currency', v_row.currency));

    perform public.community_help_notify_leaders(
      v_scope.country_id, v_scope.city, 'community_help_contribution_pending',
      'Contribuição aguarda confirmação', v_row.title, '/community?help=' || p_request_id::text,
      'help_contrib_pending:' || v_new_id::text);
  end if;

  return jsonb_build_object('id', v_new_id, 'status', 'pending', 'amount', v_amount, 'currency', v_row.currency);
end;
$$;

create or replace function public.community_help_restore(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_total numeric(14,2);
  v_new_status text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status <> 'suspended' then
    raise exception 'Este pedido não está suspenso' using errcode = 'P0001';
  end if;

  select coalesce(sum(amount), 0) into v_total from public.community_contributions
   where help_request_id = p_request_id and status = 'confirmed';
  v_new_status := case when v_total >= v_row.target_amount then 'goal_reached' else 'active' end;

  update public.community_help_requests
     set status = v_new_status, suspension_reason = null
   where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_restored', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', 'suspended'), jsonb_build_object('status', v_new_status));

  perform public.community_help_notify_user(
    v_row.requester_id, 'community_help_restored', 'Pedido de ajuda reativado', v_row.title,
    '/community?help=' || p_request_id::text, 'help_restored:' || p_request_id::text || ':' || now()::text);

  return jsonb_build_object('ok', true, 'status', v_new_status);
end;
$$;

create or replace function public.community_help_review(p_request_id uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_decision not in ('approve', 'reject') then
    raise exception 'Decisão inválida' using errcode = '22023';
  end if;
  if v_decision = 'reject' and v_note is null then
    raise exception 'Indique o motivo da rejeição' using errcode = '22023';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_request_review', 200, 3600);

  if v_row.status <> 'pending_review' then
    raise exception 'Este pedido já foi decidido' using errcode = 'P0001';
  end if;

  if v_decision = 'reject' then
    update public.community_help_requests
       set status = 'rejected', rejection_reason = v_note, reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_request_id;

    perform public.community_audit_write(
      'help_request_rejected', 'success', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city, null,
      jsonb_build_object('status', 'pending_review'), jsonb_build_object('status', 'rejected', 'reason', v_note));

    perform public.community_help_notify_user(
      v_row.requester_id, 'community_help_rejected', 'Pedido de ajuda rejeitado', v_row.title,
      '/community?help=' || p_request_id::text, 'help_reviewed:' || p_request_id::text);

    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;

  update public.community_help_requests
     set status = 'active', leader_note = v_note, reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_approved', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', 'pending_review'), jsonb_build_object('status', 'active'));

  perform public.community_help_notify_user(
    v_row.requester_id, 'community_help_approved', 'Pedido de ajuda aprovado', v_row.title,
    '/community?help=' || p_request_id::text, 'help_reviewed:' || p_request_id::text);

  return jsonb_build_object('ok', true, 'status', 'active');
end;
$$;

create or replace function public.community_help_submit(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_settings record;
  v_active_count integer;
  v_last_submitted timestamptz;
  v_scope record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('community_help_submit:' || auth.uid()::text));

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found or v_row.requester_id <> auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if v_row.status <> 'draft' then
    raise exception 'Este pedido já foi submetido' using errcode = 'P0001';
  end if;

  select * into v_settings from public.community_help_settings where id = 1;

  select count(*) into v_active_count from public.community_help_requests
   where requester_id = auth.uid() and status in ('pending_review', 'active') and id <> p_request_id;
  if v_active_count >= v_settings.max_active_requests_per_member then
    raise exception 'Já tem % pedido(s) de ajuda em curso. Aguarde a conclusão antes de submeter outro.',
      v_settings.max_active_requests_per_member using errcode = 'P0001';
  end if;

  select max(submitted_at) into v_last_submitted from public.community_help_requests
   where requester_id = auth.uid() and submitted_at is not null;
  if v_last_submitted is not null and now() < v_last_submitted + make_interval(hours => v_settings.creation_cooldown_hours) then
    raise exception 'Aguarde antes de submeter um novo pedido de ajuda' using errcode = 'P0001';
  end if;

  perform public.community_help_validate_target(v_row.currency, v_row.target_amount);
  perform public.community_rate_limit('help_request_submit', 10, 86400);

  update public.community_help_requests set status = 'pending_review', submitted_at = now() where id = p_request_id;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  perform public.community_audit_write(
    'help_request_submitted', 'success', auth.uid(), 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'pending_review')
  );

  perform public.community_help_notify_leaders(
    v_scope.country_id, v_scope.city, 'community_help_submitted',
    'Novo pedido de ajuda da comunidade', v_row.title, '/community?help=' || p_request_id::text,
    'help_submitted:' || p_request_id::text
  );

  return jsonb_build_object('ok', true, 'status', 'pending_review');
end;
$$;

create or replace function public.community_help_suspend(p_request_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Indique o motivo da suspensão' using errcode = '22023';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.requester_id, 'help_request', p_request_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_request_suspend', 200, 3600);

  if v_row.status not in ('active', 'goal_reached') then
    raise exception 'Este pedido não pode ser suspenso no estado atual' using errcode = 'P0001';
  end if;

  update public.community_help_requests set status = 'suspended', suspension_reason = v_reason where id = p_request_id;

  perform public.community_help_sync_content_tag(p_request_id);

  perform public.community_audit_write(
    'help_request_suspended', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'suspended', 'reason', v_reason));

  perform public.community_help_notify_user(
    v_row.requester_id, 'community_help_suspended', 'Pedido de ajuda suspenso', v_row.title,
    '/community?help=' || p_request_id::text, 'help_suspended:' || p_request_id::text || ':' || now()::text);

  return jsonb_build_object('ok', true, 'status', 'suspended');
end;
$$;

create or replace function public.community_help_update_draft(p_request_id uuid, p_country_id uuid, p_local_chapter_id uuid, p_title text, p_category text, p_description text, p_objective text, p_currency text, p_target_amount numeric, p_category_other text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_community_id uuid;
  v_target numeric;
  v_category_other text := nullif(btrim(coalesce(p_category_other, '')), '');
  v_split record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found or v_row.requester_id <> auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if v_row.status <> 'draft' then
    raise exception 'Este pedido já foi submetido' using errcode = 'P0001';
  end if;

  if p_target_amount is null or p_target_amount = 'NaN'::numeric or p_target_amount <= 0 or p_target_amount > 999999999.99 then
    raise exception 'Valor de objetivo inválido' using errcode = '22023';
  end if;
  v_target := round(p_target_amount, 2);

  if p_category = 'other' and v_category_other is null then
    raise exception 'Indique a categoria' using errcode = '22023';
  end if;
  if p_category <> 'other' then
    v_category_other := null;
  end if;

  v_community_id := public.community_id_for_country(p_country_id);
  if v_community_id is null then
    raise exception 'País inválido' using errcode = '22023';
  end if;

  if p_local_chapter_id is not null and not exists (
    select 1 from public.community_local_chapters c
     where c.id = p_local_chapter_id and c.community_id = v_community_id and c.status = 'active'
  ) then
    raise exception 'Cidade inválida para este país' using errcode = '22023';
  end if;

  if not exists (select 1 from public.financial_currencies f where f.code = p_currency and f.is_active) then
    raise exception 'Moeda inválida' using errcode = '22023';
  end if;

  perform public.community_help_validate_target(p_currency, v_target);

  update public.community_help_requests set
    community_id = v_community_id, local_chapter_id = p_local_chapter_id,
    title = p_title, category = p_category, category_other = v_category_other,
    description = p_description, objective = p_objective,
    currency = p_currency, target_amount = v_target
  where id = p_request_id;

  select * into v_split from public.community_help_calculate_split(v_target);

  return jsonb_build_object(
    'id', p_request_id, 'status', 'draft',
    'target_amount', v_target, 'currency', p_currency,
    'platform_fee_bps', v_split.platform_fee_bps,
    'platform_amount', v_split.platform_amount,
    'beneficiary_amount', v_split.beneficiary_amount
  );
end;
$$;

create or replace function public.community_help_update_stage(p_request_id uuid, p_stage text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_stage text := lower(btrim(coalesce(p_stage, '')));
  v_rank constant jsonb :=
    '{"received": 0, "resolving": 1, "pending_confirmation": 2, "resolved": 3}'::jsonb;
  v_current_rank integer;
  v_next_rank integer;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_stage not in ('received', 'resolving', 'pending_confirmation') then
    raise exception 'Etapa inválida' using errcode = '22023';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id and deleted_at is null for update;
  if not found or v_row.requester_id <> auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status not in ('active', 'goal_reached') then
    raise exception 'Este pedido não está ativo' using errcode = 'P0001';
  end if;

  v_current_rank := (v_rank -> v_row.fulfillment_stage)::text::integer;
  v_next_rank := (v_rank -> v_stage)::text::integer;
  if v_next_rank <= v_current_rank then
    raise exception 'A etapa só pode avançar' using errcode = 'P0001';
  end if;

  perform public.community_rate_limit('help_stage_update', 60, 3600);

  update public.community_help_requests
     set fulfillment_stage = v_stage, fulfillment_stage_updated_at = now()
   where id = p_request_id;

  perform public.community_audit_write(
    'help_request_stage_updated', 'success', auth.uid(), 'help_request', p_request_id,
    null, null, null,
    jsonb_build_object('fulfillment_stage', v_row.fulfillment_stage),
    jsonb_build_object('fulfillment_stage', v_stage));

  return jsonb_build_object('ok', true, 'fulfillment_stage', v_stage);
end;
$$;

-- ---------------------------------------------------------------------------
-- community_member_detail(): help_requests no longer UNIONs a community_
-- audit_log snapshot for the deleted branch -- the live row IS the log now
-- (r.deleted_at is not null), so a single query covers both live and deleted.
-- ---------------------------------------------------------------------------
create or replace function public.community_member_detail(
  p_user_id uuid,
  p_country_id uuid,
  p_city text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_profile record;
  v_stats record;
  v_history jsonb;
  v_recent jsonb;
  v_target_is_admin boolean;
  v_contributions bigint;
  v_totals jsonb;
  v_recent_contributions jsonb;
  v_can_see_money boolean;
  v_can_see_help boolean;
  v_help_requests jsonb;
  v_counts constant text[] := array['inscrito', 'presente', 'nao_compareceu'];
begin
  if p_country_id is null or p_user_id is null then
    raise exception 'A country and a member are required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.members.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  perform public.community_rate_limit('members.detail', 120, 60);

  if not exists (select 1 from public.community_member_ids(v_country, v_city_key) m where m.user_id = p_user_id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', p_user_id, 'community_member', null, v_country, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_target_is_admin := exists (select 1 from public.user_roles ur where ur.user_id = p_user_id and ur.role = 'admin');
  if v_target_is_admin and public.community_role() <> 'global_admin' then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', p_user_id, 'community_member', null, v_country, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select p.id, p.full_name, p.username, p.avatar_url, p.country, p.current_city,
         p.created_at, p.community_visas, p.platform_role, p.leadership_city,
         p.leadership_country_id
    into v_profile
    from public.profiles p where p.id = p_user_id;

  select count(*) as events_joined,
         count(*) filter (where ep.status = any(v_counts)) as confirmed,
         count(*) filter (where ep.status = 'presente') as attended,
         count(*) filter (where ep.status = 'nao_compareceu') as no_shows,
         max(greatest(ep.registered_at, coalesce(ep.checkin_at, ep.registered_at))) as last_activity
    into v_stats
    from public.event_participants ep
    join public.events e on e.id = ep.event_id
   where ep.user_id = p_user_id
     and e.country_id = v_country
     and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

  v_can_see_money := public.community_can('community.contributions.read', v_country, v_scope.city);

  if v_can_see_money then
    select count(*) into v_contributions
      from public.community_contributions cc
     where cc.user_id = p_user_id and cc.status = 'confirmed'
       and cc.country_id = v_country
       and (v_city_key is null or cc.city_key = v_city_key);

    select coalesce(jsonb_agg(x order by x->>'currency'), '[]'::jsonb) into v_totals from (
      select jsonb_build_object('currency', cc.currency, 'total', sum(cc.amount), 'count', count(*)) as x
        from public.community_contributions cc
       where cc.user_id = p_user_id and cc.status = 'confirmed'
         and cc.country_id = v_country
         and (v_city_key is null or cc.city_key = v_city_key)
       group by cc.currency
    ) s;

    select coalesce(jsonb_agg(x order by x->>'confirmed_at' desc), '[]'::jsonb) into v_recent_contributions from (
      select jsonb_build_object(
               'event_id', cc.event_id, 'title', e.title, 'amount', cc.amount,
               'currency', cc.currency, 'confirmed_at', cc.confirmed_at
             ) as x
        from public.community_contributions cc
        join public.events e on e.id = cc.event_id
       where cc.user_id = p_user_id and cc.status = 'confirmed'
         and cc.country_id = v_country
         and (v_city_key is null or cc.city_key = v_city_key)
       order by cc.confirmed_at desc
       limit 20
    ) t;
  end if;

  v_can_see_help := public.community_can('community.help.read', v_country, v_scope.city, null);

  if v_can_see_help then
    select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) into v_help_requests
    from (
      select jsonb_build_object(
               'id', r.id, 'title', r.title, 'objective', r.objective,
               'created_at', r.created_at, 'status', r.status,
               'amount_raised', coalesce((
                 select sum(cc.amount) from public.community_contributions cc
                  where cc.help_request_id = r.id and cc.status = 'confirmed'), 0),
               'currency', r.currency, 'deleted', r.deleted_at is not null
             ) as x
        from public.community_help_requests r
        join public.communities cm on cm.id = r.community_id
        left join public.community_local_chapters ch on ch.id = r.local_chapter_id
       where r.requester_id = p_user_id
         and cm.country_id = v_country
         and (v_city_key is null or ch.city_key = v_city_key)
    ) combined;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'role', a.role, 'city', a.city, 'event_id', a.event_id,
           'status', a.status, 'assigned_at', a.assigned_at, 'revoked_at', a.revoked_at
         ) order by a.assigned_at desc), '[]'::jsonb)
    into v_history
    from public.community_role_assignments a
   where a.user_id = p_user_id and a.country_id = v_country;

  select coalesce(jsonb_agg(x order by x->>'event_date' desc), '[]'::jsonb) into v_recent
  from (
    select jsonb_build_object(
             'event_id', e.id, 'title', e.title, 'city', e.city,
             'event_date', e.event_date, 'status', ep.status,
             'checkin_at', ep.checkin_at) as x
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where ep.user_id = p_user_id
       and e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
     order by e.event_date desc
     limit 20
  ) t;

  return jsonb_build_object(
    'user_id', v_profile.id,
    'full_name', v_profile.full_name,
    'username', v_profile.username,
    'avatar_url', v_profile.avatar_url,
    'country', v_profile.country,
    'city', v_profile.current_city,
    'member_since', v_profile.created_at,
    'community_visas', v_profile.community_visas,
    'community_role', case
      when v_target_is_admin then 'global_admin'
      when v_profile.platform_role = 'leader' and v_profile.leadership_country_id = v_country then 'country_leader'
      when v_profile.platform_role = 'coordinator' and v_profile.leadership_country_id = v_country then 'city_leader'
      when exists (select 1 from public.community_role_assignments a
                    join public.events e2 on e2.id = a.event_id
                   where a.user_id = v_profile.id and a.role = 'organizer'
                     and a.status = 'active' and e2.country_id = v_country)
        then 'organizer'
      when exists (select 1 from public.events e3 where e3.organizer_id = v_profile.id and e3.country_id = v_country)
        then 'organizer'
      else 'member' end,
    'leadership_city', v_profile.leadership_city,
    'events_joined', coalesce(v_stats.events_joined, 0),
    'confirmed_participations', coalesce(v_stats.confirmed, 0),
    'qr_attendances', coalesce(v_stats.attended, 0),
    'no_shows', coalesce(v_stats.no_shows, 0),
    'confirmed_contributions', case when v_can_see_money then coalesce(v_contributions, 0) end,
    'contribution_totals', case when v_can_see_money then coalesce(v_totals, '[]'::jsonb) end,
    'recent_contributions', case when v_can_see_money then coalesce(v_recent_contributions, '[]'::jsonb) end,
    'contributions_tracked', v_can_see_money,
    'help_requests', case when v_can_see_help then coalesce(v_help_requests, '[]'::jsonb) end,
    'help_requests_tracked', v_can_see_help,
    'last_community_activity', v_stats.last_activity,
    'community_status', coalesce(
      (select s.status from public.community_member_status s where s.user_id = p_user_id), 'active'),
    'community_status_reason',
      (select s.reason from public.community_member_status s where s.user_id = p_user_id),
    'role_history', v_history,
    'recent_events', v_recent
  );
end;
$$;
