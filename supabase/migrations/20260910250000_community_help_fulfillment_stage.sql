-- Community Help -- fulfillment stage tracker.
--
-- A second, independent state machine from `status` (the leader-approval
-- lifecycle). `status` answers "is this request publicly visible/fundable";
-- `fulfillment_stage` answers "how is the requester's actual situation
-- going", and is visible to every user precisely because it carries no
-- financial authority of its own -- it never touches progress, amounts or
-- contribution confirmation.
--
-- Four stages, not three: received -> resolving -> pending_confirmation ->
-- resolved. The requester can only ever self-report as far as
-- pending_confirmation ("I say this is resolved") -- the final resolved
-- stamp requires the SAME City/National Leader who already approves,
-- suspends and restores this request to independently confirm it, via
-- community_can('community.help.manage', ...), the identical gate every
-- other leader action in this feature already uses. A requester marking
-- their own request resolved with no check would make the public trust
-- signal worthless; this keeps it verified the same way money already is.

alter table public.community_help_requests
  add column if not exists fulfillment_stage text not null default 'received'
    check (fulfillment_stage in ('received', 'resolving', 'pending_confirmation', 'resolved'));

alter table public.community_help_requests
  add column if not exists fulfillment_stage_updated_at timestamptz;

grant select (fulfillment_stage, fulfillment_stage_updated_at) on public.community_help_requests to authenticated;

-- ---------------------------------------------------------------------------
-- Mutation 1: the requester self-reports progress, forward-only, and can
-- never reach 'resolved' directly -- 'pending_confirmation' is the ceiling
-- this function will accept as a target for them.
-- ---------------------------------------------------------------------------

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

  -- 'resolved' is a valid STORED value but never a valid TARGET for this
  -- function -- only community_help_confirm_resolution() may set it.
  if v_stage not in ('received', 'resolving', 'pending_confirmation') then
    raise exception 'Etapa inválida' using errcode = '22023';
  end if;

  select * into v_row from public.community_help_requests where id = p_request_id for update;
  -- Same shape as every other owner-only mutation here: "not found" and "not
  -- yours" return the identical error, so probing an id you don't own can
  -- never distinguish an ID that doesn't exist from one that isn't yours.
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

revoke all on function public.community_help_update_stage(uuid, text) from public;
grant execute on function public.community_help_update_stage(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Mutation 2: leader-only confirmation of a resolution claim. Approve stamps
-- 'resolved'; reject sends it back to 'resolving' so the requester can
-- self-report again once the situation genuinely is resolved. Same
-- authorization shape as community_help_review() -- IDOR-safe via
-- community_scope_of() + community_can(), never trusting a client-supplied
-- country/city.
-- ---------------------------------------------------------------------------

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
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_decision not in ('approve', 'reject') then
    raise exception 'Decisão inválida' using errcode = '22023';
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

  return jsonb_build_object(
    'ok', true,
    'fulfillment_stage', case when v_decision = 'approve' then 'resolved' else 'resolving' end);
end;
$$;

revoke all on function public.community_help_confirm_resolution(uuid, text) from public;
grant execute on function public.community_help_confirm_resolution(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Reads: surface fulfillment_stage everywhere status is already shown.
-- CREATE OR REPLACE cannot change a RETURNS TABLE column set, so the three
-- table-returning functions are dropped first (community_help_detail returns
-- jsonb and is fine with plain CREATE OR REPLACE).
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
  contributor_count bigint, status text, fulfillment_stage text,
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

create or replace function public.community_help_my_requests()
returns table (
  id uuid, title text, category text, category_other text, status text, fulfillment_stage text,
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
  select r.id, r.title, r.category, r.category_other, r.status, r.fulfillment_stage, r.currency, r.target_amount,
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
  v_requester_name text;
  v_requester_username text;
  v_requester_avatar text;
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

do $$
declare fn text;
begin
  foreach fn in array array[
    'public.community_help_public_list(uuid, uuid, text, integer, integer)',
    'public.community_help_leader_queue(uuid, text, text, integer, integer)',
    'public.community_help_my_requests()'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
