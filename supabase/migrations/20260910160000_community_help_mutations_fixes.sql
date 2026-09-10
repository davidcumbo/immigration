-- Fixes found by behavioral testing of the mutation RPCs (see completion report):
--
-- 1. community_help_requests was missing its base SELECT grant, so the SELECT
--    RLS policy written for it (owner/public/leader) was unreachable -- GRANT
--    is checked before RLS, so a blanket "permission denied" preceded RLS ever
--    running. community_contributions already carries this grant+policy pair;
--    this brings community_help_requests in line with that established shape.
-- 2. community_help_contribute()'s ON CONFLICT (idempotency_key) did not match
--    the partial unique index (... WHERE idempotency_key IS NOT NULL) -- ON
--    CONFLICT inference requires an EXACT match including the predicate, so
--    every contribution attempt failed with "no unique or exclusion constraint
--    matching the ON CONFLICT specification".
-- 3. Several functions assigned raw user input directly into a numeric(14,2)-
--    typed local variable. Postgres enforces that precision at ASSIGNMENT time,
--    so an oversized amount overflowed with the raw internal error "numeric
--    field overflow" before the function's own friendly range check ever ran --
--    an internal detail leaking past the intended generic validation error.
--    Fixed by widening those locals to unconstrained `numeric` and always
--    range-checking the raw value before it is ever written to a numeric(14,2)
--    column (the column's own precision is reached only after that check
--    guarantees the value fits).

grant select on public.community_help_requests to authenticated;

create or replace function public.community_help_calculate_split(p_gross_amount numeric, p_fee_bps integer default null)
returns table (platform_fee_bps integer, platform_amount numeric, beneficiary_amount numeric)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_bps integer;
  v_platform numeric;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_gross_amount is null or p_gross_amount = 'NaN'::numeric or p_gross_amount <= 0 or p_gross_amount > 999999999.99 then
    raise exception 'Valor inválido' using errcode = '22023';
  end if;

  v_bps := coalesce(p_fee_bps, (select s.platform_fee_bps from public.community_help_settings s where s.id = 1));
  if v_bps is null or v_bps < 0 or v_bps > 10000 then
    raise exception 'Invalid fee configuration' using errcode = '22023';
  end if;

  v_platform := round(p_gross_amount * v_bps / 10000.0, 2);

  platform_fee_bps := v_bps;
  platform_amount := v_platform;
  beneficiary_amount := p_gross_amount - v_platform;
  return next;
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
  v_target numeric;
  v_request_id uuid;
  v_split record;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_target_amount is null or p_target_amount = 'NaN'::numeric or p_target_amount <= 0 or p_target_amount > 999999999.99 then
    raise exception 'Valor de objetivo inválido' using errcode = '22023';
  end if;
  v_target := round(p_target_amount, 2);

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
  v_target numeric;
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

  if p_target_amount is null or p_target_amount = 'NaN'::numeric or p_target_amount <= 0 or p_target_amount > 999999999.99 then
    raise exception 'Valor de objetivo inválido' using errcode = '22023';
  end if;
  v_target := round(p_target_amount, 2);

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

  select * into v_row from public.community_help_requests where id = p_request_id for update;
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
