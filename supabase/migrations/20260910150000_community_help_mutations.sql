-- Community Help -- mutation RPCs.
--
-- Every function below follows the exact pattern already proven by
-- community_review_participation()/community_void_contribution(): lock the
-- row(s) FOR UPDATE, resolve trusted scope, call community_can(), re-check
-- current status inside the lock, mutate, audit, notify. A not-found row and
-- an out-of-scope row raise the SAME generic error so probing IDs never
-- reveals whether an id exists outside the caller's authority.
--
-- Lock ordering (deadlock avoidance): whenever both a help request and one of
-- its contributions must be locked, community_help_requests is always locked
-- BEFORE community_contributions, consistently, in every function below.

-- ---------------------------------------------------------------------------
-- The financial split -- the ONE place gross->platform/beneficiary is computed.
-- The creation-form preview and the confirmation RPC both call this, so the
-- preview can never drift from the authoritative result: it IS the result.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_calculate_split(p_gross_amount numeric, p_fee_bps integer default null)
returns table (platform_fee_bps integer, platform_amount numeric, beneficiary_amount numeric)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_bps integer;
  v_platform numeric(14,2);
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_gross_amount is null or p_gross_amount = 'NaN'::numeric or p_gross_amount <= 0 then
    raise exception 'Valor inválido' using errcode = '22023';
  end if;

  v_bps := coalesce(p_fee_bps, (select s.platform_fee_bps from public.community_help_settings s where s.id = 1));
  if v_bps is null or v_bps < 0 or v_bps > 10000 then
    raise exception 'Invalid fee configuration' using errcode = '22023';
  end if;

  -- Deterministic NUMERIC math, one rounding step, beneficiary derived by
  -- subtraction so platform+beneficiary=gross always holds exactly.
  v_platform := round(p_gross_amount * v_bps / 10000.0, 2);

  platform_fee_bps := v_bps;
  platform_amount := v_platform;
  beneficiary_amount := p_gross_amount - v_platform;
  return next;
end;
$$;

revoke execute on function public.community_help_calculate_split(numeric, integer) from public;
grant execute on function public.community_help_calculate_split(numeric, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Internal notification helpers -- never directly callable by clients (same
-- posture as community_audit_write). Failure to notify never blocks the
-- underlying state change: wrapped in their own exception handler so a
-- notifications-table hiccup can't roll back a financial transition.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_notify_user(
  p_user_id uuid, p_type text, p_title text, p_content text, p_link text, p_dedupe_key text
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  insert into public.notifications (user_id, type, title, content, link_path, dedupe_key, email_status)
  values (p_user_id, p_type, p_title, p_content, p_link, p_dedupe_key, 'skip')
  on conflict (dedupe_key) do nothing;
exception when others then
  null;
end;
$$;

revoke all on function public.community_help_notify_user(uuid, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.community_help_notify_leaders(
  p_country_id uuid, p_city text, p_type text, p_title text, p_content text, p_link text, p_dedupe_prefix text
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_city_key text := public.community_city_key(p_city);
  r record;
begin
  for r in
    select p.id from public.profiles p
     where p.leadership_country_id = p_country_id
       and coalesce(p.status, 'active') = 'active'
       and coalesce(p.is_banned, false) = false
       and (
         p.platform_role = 'leader'
         or (p.platform_role = 'coordinator' and v_city_key is not null
             and public.community_city_key(p.leadership_city) = v_city_key)
       )
  loop
    perform public.community_help_notify_user(
      r.id, p_type, p_title, p_content, p_link, p_dedupe_prefix || ':' || r.id::text
    );
  end loop;
exception when others then
  null;
end;
$$;

revoke all on function public.community_help_notify_leaders(uuid, text, text, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Draft creation / editing -- member-owned, private, not yet visible to
-- anyone else. Country/currency/target are validated against trusted server
-- data; nothing about scope or money is ever taken from the client as-is
-- without resolving it against communities/community_local_chapters/
-- financial_currencies/community_help_currency_limits first.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_validate_target(p_currency text, p_target_amount numeric)
returns void
language plpgsql
stable
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_min numeric(14,2);
  v_max numeric(14,2);
begin
  select l.min_target_amount, l.max_target_amount into v_min, v_max
    from public.community_help_currency_limits l where l.currency = p_currency;

  if v_min is null then
    select s.default_min_target, s.default_max_target into v_min, v_max
      from public.community_help_settings s where s.id = 1;
  end if;

  if p_target_amount is null or p_target_amount = 'NaN'::numeric or p_target_amount < v_min or p_target_amount > v_max then
    raise exception 'O valor do objetivo deve estar entre % e % %',
      trim(to_char(v_min, 'FM999999999.00')), trim(to_char(v_max, 'FM999999999.00')), p_currency
      using errcode = '22023';
  end if;
end;
$$;

create or replace function public.community_help_create_draft(
  p_country_id uuid,
  p_local_chapter_id uuid,
  p_title text,
  p_category text,
  p_description text,
  p_objective text,
  p_currency text,
  p_target_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_community_id uuid;
  v_target numeric(14,2) := round(p_target_amount, 2);
  v_request_id uuid;
  v_split record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_request_draft', 20, 3600);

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

  insert into public.community_help_requests (
    community_id, local_chapter_id, requester_id, title, category, description, objective, currency, target_amount, status
  ) values (
    v_community_id, p_local_chapter_id, auth.uid(), p_title, p_category, p_description, p_objective, p_currency, v_target, 'draft'
  ) returning id into v_request_id;

  perform public.community_audit_write(
    'help_request_created', 'success', auth.uid(), 'help_request', v_request_id, p_country_id, p_local_chapter_id::text,
    null, null, jsonb_build_object('status', 'draft', 'currency', p_currency, 'target_amount', v_target)
  );

  select * into v_split from public.community_help_calculate_split(v_target);

  return jsonb_build_object(
    'id', v_request_id, 'status', 'draft',
    'target_amount', v_target, 'currency', p_currency,
    'platform_fee_bps', v_split.platform_fee_bps,
    'platform_amount', v_split.platform_amount,
    'beneficiary_amount', v_split.beneficiary_amount
  );
end;
$$;

create or replace function public.community_help_update_draft(
  p_request_id uuid,
  p_country_id uuid,
  p_local_chapter_id uuid,
  p_title text,
  p_category text,
  p_description text,
  p_objective text,
  p_currency text,
  p_target_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_community_id uuid;
  v_target numeric(14,2) := round(p_target_amount, 2);
  v_split record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found or v_row.requester_id <> auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if v_row.status <> 'draft' then
    raise exception 'Este pedido já foi submetido' using errcode = 'P0001';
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
    title = p_title, category = p_category, description = p_description, objective = p_objective,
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

-- ---------------------------------------------------------------------------
-- Submit -- the request becomes visible to leaders (still not public). Cap
-- and cooldown are configurable business policy (community_help_settings),
-- enforced inside a per-caller advisory lock so two concurrent submits from
-- the SAME member can't both slip past the "how many do I already have" count.
-- ---------------------------------------------------------------------------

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

  select * into v_row from public.community_help_requests where id = p_request_id for update;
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

-- ---------------------------------------------------------------------------
-- Review -- the actual leadership gate. community_can() resolves the caller's
-- trusted role/scope from profiles server-side; nothing here trusts a role,
-- country or city supplied by the client.
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Suspend / restore -- same leader gate, active|goal_reached <-> suspended.
-- ---------------------------------------------------------------------------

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

  perform public.community_rate_limit('help_request_suspend', 200, 3600);

  if v_row.status not in ('active', 'goal_reached') then
    raise exception 'Este pedido não pode ser suspenso no estado atual' using errcode = 'P0001';
  end if;

  update public.community_help_requests set status = 'suspended', suspension_reason = v_reason where id = p_request_id;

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

  if v_row.status <> 'suspended' then
    raise exception 'Este pedido não está suspenso' using errcode = 'P0001';
  end if;

  select coalesce(sum(amount), 0) into v_total from public.community_contributions
   where help_request_id = p_request_id and status = 'confirmed';
  v_new_status := case when v_total >= v_row.target_amount then 'goal_reached' else 'active' end;

  update public.community_help_requests
     set status = v_new_status, suspension_reason = null
   where id = p_request_id;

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

-- ---------------------------------------------------------------------------
-- Cancel / close -- the requester can end their own campaign; a leader can
-- too, through the same permission as review/suspend.
-- ---------------------------------------------------------------------------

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

  select * into v_row from public.community_help_requests where id = p_request_id for update;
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

  select * into v_row from public.community_help_requests where id = p_request_id for update;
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

  perform public.community_audit_write(
    'help_request_closed', 'success', v_row.requester_id, 'help_request', p_request_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'closed'));

  return jsonb_build_object('ok', true, 'status', 'closed');
end;
$$;

-- ---------------------------------------------------------------------------
-- Contribute -- any authenticated member. Idempotent by construction: the
-- FIRST thing this does is look up the caller-supplied idempotency key, and
-- if a row already exists for it, that row is returned as-is with no further
-- validation or side effects -- a retried "donate" click cannot create a
-- second pending contribution, a second notification or a second audit row.
-- ---------------------------------------------------------------------------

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
  v_amount numeric(14,2) := round(p_amount, 2);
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

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if v_row.status <> 'active' then
    raise exception 'Este pedido não está a aceitar contribuições neste momento' using errcode = 'P0001';
  end if;

  if v_amount is null or v_amount = 'NaN'::numeric or v_amount <= 0 or v_amount > 999999999.99 then
    raise exception 'Indique um valor de contribuição válido' using errcode = '22023';
  end if;

  perform public.community_rate_limit('help_contribution_create', 30, 3600);

  select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);

  insert into public.community_contributions (
    help_request_id, user_id, amount, currency, status, country_id, city, declared_at, idempotency_key
  ) values (
    p_request_id, auth.uid(), v_amount, v_row.currency, 'pending', v_scope.country_id, v_scope.city, now(), p_idempotency_key
  )
  on conflict (idempotency_key) do nothing
  returning id into v_new_id;

  if v_new_id is null then
    -- Lost a race against a concurrent identical retry; return the winner's row.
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

-- ---------------------------------------------------------------------------
-- Confirm / reject contribution -- leader-only. This is the atomic financial
-- transaction: lock parent then child, re-check both are still in a
-- confirmable state, compute the split, persist it, recompute the live
-- confirmed total, derive goal_reached, audit, notify -- all in one
-- transaction. A second confirm attempt on the same row (double-click, retry,
-- or two leaders racing) finds status <> 'pending' after acquiring the lock
-- and raises without touching money a second time.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_confirm_contribution(p_contribution_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_hr_id uuid;
  v_request record;
  v_contrib record;
  v_scope record;
  v_split record;
  v_total numeric(14,2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'Nota demasiado longa' using errcode = '22023';
  end if;

  select help_request_id into v_hr_id from public.community_contributions where id = p_contribution_id;
  if v_hr_id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_request from public.community_help_requests where id = v_hr_id for update;
  select * into v_contrib from public.community_contributions where id = p_contribution_id for update;

  if v_contrib.help_request_id is distinct from v_request.id then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_request.community_id, v_request.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_contrib.user_id, 'help_contribution', p_contribution_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_contribution_confirm', 200, 3600);

  if v_contrib.status <> 'pending' then
    raise exception 'Esta contribuição já foi decidida' using errcode = 'P0001';
  end if;
  if v_request.status not in ('active', 'goal_reached') then
    raise exception 'Este pedido de ajuda não está ativo' using errcode = 'P0001';
  end if;

  select * into v_split from public.community_help_calculate_split(v_contrib.amount);

  update public.community_contributions set
    status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(),
    platform_fee_bps = v_split.platform_fee_bps, platform_amount = v_split.platform_amount,
    beneficiary_amount = v_split.beneficiary_amount, note = v_note
  where id = p_contribution_id;

  select coalesce(sum(amount), 0) into v_total from public.community_contributions
   where help_request_id = v_request.id and status = 'confirmed';

  if v_total >= v_request.target_amount and v_request.status = 'active' then
    update public.community_help_requests set status = 'goal_reached' where id = v_request.id;
  end if;

  perform public.community_audit_write(
    'help_contribution_confirmed', 'success', v_contrib.user_id, 'help_contribution', p_contribution_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'confirmed', 'gross_amount', v_contrib.amount, 'currency', v_contrib.currency,
                       'platform_fee_bps', v_split.platform_fee_bps, 'platform_amount', v_split.platform_amount,
                       'beneficiary_amount', v_split.beneficiary_amount, 'confirmed_total', v_total));

  perform public.community_help_notify_user(
    v_contrib.user_id, 'community_help_contribution_confirmed', 'Contribuição confirmada', v_request.title,
    '/community?help=' || v_request.id::text, 'help_contrib_confirmed:' || p_contribution_id::text);

  if v_total >= v_request.target_amount and v_request.status = 'active' then
    perform public.community_help_notify_user(
      v_request.requester_id, 'community_help_goal_reached', 'Objetivo atingido!', v_request.title,
      '/community?help=' || v_request.id::text, 'help_goal_reached:' || v_request.id::text);
  end if;

  return jsonb_build_object(
    'ok', true, 'status', 'confirmed', 'confirmed_total', v_total, 'target_amount', v_request.target_amount,
    'request_status', case when v_total >= v_request.target_amount then 'goal_reached' else v_request.status end,
    'platform_amount', v_split.platform_amount, 'beneficiary_amount', v_split.beneficiary_amount
  );
end;
$$;

create or replace function public.community_help_reject_contribution(p_contribution_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_hr_id uuid;
  v_request record;
  v_contrib record;
  v_scope record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'Indique o motivo da rejeição' using errcode = '22023';
  end if;

  select help_request_id into v_hr_id from public.community_contributions where id = p_contribution_id;
  if v_hr_id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_request from public.community_help_requests where id = v_hr_id for update;
  select * into v_contrib from public.community_contributions where id = p_contribution_id for update;

  if v_contrib.help_request_id is distinct from v_request.id then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_scope from public.community_scope_of(v_request.community_id, v_request.local_chapter_id);
  if not public.community_can('community.help.manage', v_scope.country_id, v_scope.city, null) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_contrib.user_id, 'help_contribution', p_contribution_id,
      v_scope.country_id, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_contribution_reject', 200, 3600);

  if v_contrib.status <> 'pending' then
    raise exception 'Esta contribuição já foi decidida' using errcode = 'P0001';
  end if;

  update public.community_contributions
     set status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), rejection_reason = v_reason
   where id = p_contribution_id;

  perform public.community_audit_write(
    'help_contribution_rejected', 'success', v_contrib.user_id, 'help_contribution', p_contribution_id,
    v_scope.country_id, v_scope.city, null,
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'rejected', 'reason', v_reason));

  perform public.community_help_notify_user(
    v_contrib.user_id, 'community_help_contribution_rejected', 'Contribuição não confirmada', v_request.title,
    '/community?help=' || v_request.id::text, 'help_contrib_rejected:' || p_contribution_id::text);

  return jsonb_build_object('ok', true, 'status', 'rejected');
end;
$$;

-- ---------------------------------------------------------------------------
-- Extend the existing void RPC (same signature, still works unmodified for
-- event contributions) to also cover Community Help rows, gated by the new
-- community.help.manage permission instead of community.contributions.manage.
-- ---------------------------------------------------------------------------

create or replace function public.community_void_contribution(p_contribution_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_permission text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_reason is null or length(v_reason) > 500 then
    raise exception 'Indique o motivo da anulação' using errcode = '22023';
  end if;

  select * into v_row from public.community_contributions where id = p_contribution_id for update;

  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_permission := case when v_row.help_request_id is not null
                        then 'community.help.manage' else 'community.contributions.manage' end;

  if not public.community_can(v_permission, v_row.country_id, v_row.city, v_row.event_id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.user_id, 'contribution_void',
      p_contribution_id, v_row.country_id, v_row.city, v_row.event_id);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status <> 'confirmed' then
    raise exception 'Esta contribuição já foi anulada' using errcode = 'P0001';
  end if;

  perform public.community_rate_limit('contribution_void', 50, 3600);

  update public.community_contributions
     set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = v_reason
   where id = p_contribution_id;

  perform public.community_audit_write(
    'contribution_voided', 'success', v_row.user_id, 'contribution_void',
    p_contribution_id, v_row.country_id, v_row.city, v_row.event_id,
    jsonb_build_object('status', 'confirmed', 'amount', v_row.amount, 'currency', v_row.currency),
    jsonb_build_object('status', 'voided', 'reason', v_reason));

  if v_row.help_request_id is not null then
    perform public.community_help_notify_user(
      v_row.user_id, 'community_help_contribution_voided', 'Contribuição anulada', null,
      '/community?help=' || v_row.help_request_id::text, 'help_contrib_voided:' || p_contribution_id::text);
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin-only configuration RPCs -- platform-wide financial policy, not a
-- community-scoped action, so gated by is_admin() rather than community_can().
-- ---------------------------------------------------------------------------

create or replace function public.community_help_admin_update_settings(
  p_platform_fee_bps integer,
  p_default_min_target numeric,
  p_default_max_target numeric,
  p_max_active_requests_per_member integer,
  p_creation_cooldown_hours integer
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  update public.community_help_settings set
    platform_fee_bps = p_platform_fee_bps,
    default_min_target = p_default_min_target,
    default_max_target = p_default_max_target,
    max_active_requests_per_member = p_max_active_requests_per_member,
    creation_cooldown_hours = p_creation_cooldown_hours,
    updated_at = now(), updated_by = auth.uid()
  where id = 1;

  perform public.community_audit_write(
    'help_settings_updated', 'success', null, 'help_settings', null, null, null, null, null,
    jsonb_build_object('platform_fee_bps', p_platform_fee_bps, 'max_active_requests_per_member', p_max_active_requests_per_member));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.community_help_admin_set_currency_limit(
  p_currency text, p_min_target_amount numeric, p_max_target_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_min_target_amount is null or p_min_target_amount <= 0 or p_max_target_amount <= p_min_target_amount then
    raise exception 'Invalid limits' using errcode = '22023';
  end if;
  if not exists (select 1 from public.financial_currencies where code = p_currency) then
    raise exception 'Moeda inválida' using errcode = '22023';
  end if;

  insert into public.community_help_currency_limits (currency, min_target_amount, max_target_amount, updated_at)
  values (p_currency, p_min_target_amount, p_max_target_amount, now())
  on conflict (currency) do update set
    min_target_amount = excluded.min_target_amount,
    max_target_amount = excluded.max_target_amount,
    updated_at = now();

  perform public.community_audit_write(
    'help_currency_limit_updated', 'success', null, 'help_currency_limit', null, null, null, null, null,
    jsonb_build_object('currency', p_currency, 'min', p_min_target_amount, 'max', p_max_target_amount));

  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants -- revoke PUBLIC's default EXECUTE explicitly (it is not removed by
-- revoking from anon/authenticated alone), then grant only to authenticated.
-- Admin RPCs are still callable by any authenticated user at the PostgREST
-- layer -- is_admin() inside the function body is what actually gates them.
-- ---------------------------------------------------------------------------

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.community_help_validate_target(text, numeric)',
    'public.community_help_create_draft(uuid, uuid, text, text, text, text, text, numeric)',
    'public.community_help_update_draft(uuid, uuid, uuid, text, text, text, text, text, numeric)',
    'public.community_help_submit(uuid)',
    'public.community_help_review(uuid, text, text)',
    'public.community_help_suspend(uuid, text)',
    'public.community_help_restore(uuid)',
    'public.community_help_cancel(uuid, text)',
    'public.community_help_close(uuid)',
    'public.community_help_contribute(uuid, numeric, uuid)',
    'public.community_help_confirm_contribution(uuid, text)',
    'public.community_help_reject_contribution(uuid, text)',
    'public.community_help_admin_update_settings(integer, numeric, numeric, integer, integer)',
    'public.community_help_admin_set_currency_limit(text, numeric, numeric)'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
