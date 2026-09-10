-- Widen Community Help categories with immigration-specific situations, and
-- let 'other' carry a short free-text label instead of forcing everything
-- non-standard into one opaque bucket. category itself stays a closed
-- enum (used for filtering/scoring) -- category_other is a separate,
-- length-limited column, populated only when category = 'other'.

alter table public.community_help_requests drop constraint community_help_requests_category_check;
alter table public.community_help_requests add constraint community_help_requests_category_check
  check (category in (
    'medical', 'housing', 'education', 'legal', 'funeral', 'emergency', 'business_recovery',
    'travel', 'documentation', 'immigration_process', 'other'
  ));

alter table public.community_help_requests
  add column if not exists category_other text;

alter table public.community_help_requests
  add constraint community_help_requests_category_other_check
  check (
    (category = 'other' and category_other is not null and btrim(category_other) <> '')
    or (category <> 'other' and category_other is null)
  );

grant select (category_other) on public.community_help_requests to authenticated;

drop trigger if exists enforce_platform_text_safety_trigger on public.community_help_requests;
create trigger enforce_platform_text_safety_trigger
  before insert or update on public.community_help_requests
  for each row execute function public.enforce_platform_text_safety(
    'title', '200',
    'category', '100',
    'category_other', '100',
    'description', '5000',
    'objective', '2000',
    'currency', '10',
    'status', '100',
    'rejection_reason', '1000',
    'suspension_reason', '1000',
    'leader_note', '2000'
  );

-- ---------------------------------------------------------------------------
-- Mutations: accept + validate p_category_other.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_create_draft(
  p_country_id uuid,
  p_local_chapter_id uuid,
  p_title text,
  p_category text,
  p_description text,
  p_objective text,
  p_currency text,
  p_target_amount numeric,
  p_category_other text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_community_id uuid;
  v_target numeric;
  v_category_other text := nullif(btrim(coalesce(p_category_other, '')), '');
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

  if p_category = 'other' and v_category_other is null then
    raise exception 'Indique a categoria' using errcode = '22023';
  end if;
  if p_category <> 'other' then
    v_category_other := null;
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
    community_id, local_chapter_id, requester_id, title, category, category_other,
    description, objective, currency, target_amount, status
  ) values (
    v_community_id, p_local_chapter_id, auth.uid(), p_title, p_category, v_category_other,
    p_description, p_objective, p_currency, v_target, 'draft'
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
  p_target_amount numeric,
  p_category_other text default null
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
  v_category_other text := nullif(btrim(coalesce(p_category_other, '')), '');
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

-- ---------------------------------------------------------------------------
-- Reads: surface category_other everywhere category is shown. CREATE OR
-- REPLACE cannot change a RETURNS TABLE column set for an existing signature,
-- so these three are dropped first.
-- ---------------------------------------------------------------------------

drop function if exists public.community_help_public_list(uuid, uuid, text, integer, integer);
drop function if exists public.community_help_leader_queue(uuid, text, text, integer, integer);
drop function if exists public.community_help_my_requests();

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
  contributor_count bigint, status text,
  country_name text, city text,
  requester_id uuid, requester_name text, requester_username text, requester_avatar_url text,
  requester_trust_count bigint,
  reviewed_at timestamptz, created_at timestamptz, total_count bigint
)
language plpgsql
stable
security definer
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
       and (p_country_id is null or cm.country_id = p_country_id)
       and (p_local_chapter_id is null or r.local_chapter_id = p_local_chapter_id)
       and (p_category is null or r.category = p_category)
  ), counted as (select count(*) as n from base)
  select
    b.id, b.title, b.category, b.category_other, b.description,
    b.currency, b.target_amount, coalesce(cc.gross, 0),
    round(least(100, coalesce(cc.gross, 0) / b.target_amount * 100), 2),
    coalesce(cc.contributors, 0), b.status,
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
  contributor_count bigint, status text,
  country_name text, city text,
  requester_id uuid, requester_name text, requester_username text, requester_avatar_url text,
  requester_trust_count bigint,
  rejection_reason text, suspension_reason text, leader_note text,
  reviewed_by_name text, submitted_at timestamptz, reviewed_at timestamptz, created_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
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
       and (v_country is null or cm.country_id = v_country)
       and (v_city_key is null or ch.city_key = v_city_key)
       and (p_status is null or r.status = p_status)
  ), counted as (select count(*) as n from base)
  select
    b.id, b.title, b.category, b.category_other, b.description, b.objective,
    b.currency, b.target_amount, coalesce(cc.gross, 0),
    round(least(100, coalesce(cc.gross, 0) / b.target_amount * 100), 2),
    coalesce(cc.contributors, 0), b.status,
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

create or replace function public.community_help_my_requests()
returns table (
  id uuid, title text, category text, category_other text, status text,
  currency text, target_amount numeric, confirmed_gross numeric, progress_pct numeric,
  contributor_count bigint, country_name text, city text,
  rejection_reason text, suspension_reason text,
  created_at timestamptz, submitted_at timestamptz, reviewed_at timestamptz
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
  select r.id, r.title, r.category, r.category_other, r.status, r.currency, r.target_amount,
         coalesce(cc.gross, 0), round(least(100, coalesce(cc.gross, 0) / r.target_amount * 100), 2),
         coalesce(cc.contributors, 0), c.name::text, ch.city,
         r.rejection_reason, r.suspension_reason,
         r.created_at, r.submitted_at, r.reviewed_at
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

create or replace function public.community_help_detail(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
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
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id;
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

  select jsonb_build_object(
    'id', v_row.id, 'title', v_row.title, 'category', v_row.category, 'category_other', v_row.category_other,
    'description', v_row.description, 'objective', v_row.objective,
    'currency', v_row.currency, 'target_amount', v_row.target_amount,
    'confirmed_gross', v_gross, 'progress_pct', round(least(100, v_gross / v_row.target_amount * 100), 2),
    'contributor_count', v_contributors, 'status', v_row.status,
    'country_name', v_country_name, 'city', v_city,
    'requester_id', v_row.requester_id, 'requester_trust_count', v_trust,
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

do $$
declare fn text;
begin
  foreach fn in array array[
    'public.community_help_create_draft(uuid, uuid, text, text, text, text, text, numeric, text)',
    'public.community_help_update_draft(uuid, uuid, uuid, text, text, text, text, text, numeric, text)',
    'public.community_help_public_list(uuid, uuid, text, integer, integer)',
    'public.community_help_leader_queue(uuid, text, text, integer, integer)',
    'public.community_help_my_requests()'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;

-- The old 8-arg overloads are superseded by the 9-arg versions above (new
-- trailing optional p_category_other); drop them so there is exactly one
-- signature per name and PostgREST cannot pick the wrong overload.
drop function if exists public.community_help_create_draft(uuid, uuid, text, text, text, text, text, numeric);
drop function if exists public.community_help_update_draft(uuid, uuid, uuid, text, text, text, text, text, numeric);
