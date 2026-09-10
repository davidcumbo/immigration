-- Community Help -- read RPCs + column-grant hardening.
--
-- community_help_requests currently grants ALL its columns to `authenticated`
-- at the table level. Combined with the SELECT RLS policy (owner OR public
-- active/goal_reached OR leader-in-scope), that means anyone who can see a
-- ROW at all can also read rejection_reason/suspension_reason/leader_note/
-- reviewed_by directly -- e.g. any member reading a public ACTIVE request's
-- private leader_note. Narrow the table grant to the intentionally-public
-- columns; the 4 sensitive columns become reachable only through the RPCs
-- below, which apply per-viewer field visibility (owner sees rejection/
-- suspension reasons on their own request; only a leader sees leader_note).

revoke select on public.community_help_requests from authenticated;
grant select (
  id, community_id, local_chapter_id, requester_id, title, category, description, objective,
  currency, target_amount, status, submitted_at, reviewed_at, closed_at, created_at, updated_at
) on public.community_help_requests to authenticated;

-- ---------------------------------------------------------------------------
-- Public list -- for the /community "Community Help" section. Only ever
-- selects intentionally-public columns/aggregates; never leader_note,
-- rejection_reason, suspension_reason, reviewed_by, or any moderation data.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_public_list(
  p_country_id uuid default null,
  p_local_chapter_id uuid default null,
  p_category text default null,
  p_limit integer default 12,
  p_offset integer default 0
)
returns table (
  id uuid, title text, category text, description text,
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
    b.id, b.title, b.category, b.description,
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

-- ---------------------------------------------------------------------------
-- Detail -- mixed visibility in one call: public gets the public DTO only
-- for active/goal_reached; the owner and an in-scope leader additionally get
-- rejection/suspension reasons; only the leader gets leader_note.
-- Re-implements the SAME visibility predicate as the SELECT RLS policy
-- (owner OR public-active/goal_reached OR leader-in-scope) since this
-- function is SECURITY DEFINER and therefore bypasses RLS -- keep both in
-- sync if either changes.
-- ---------------------------------------------------------------------------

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
    'id', v_row.id, 'title', v_row.title, 'category', v_row.category,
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

-- ---------------------------------------------------------------------------
-- Leader queue -- every non-draft status, full leader-visible detail, scoped
-- via community_resolve_scope exactly like community_pending_participations/
-- community_contributions_list already do.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_leader_queue(
  p_country_id uuid default null,
  p_city text default null,
  p_status text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid, title text, category text, description text, objective text,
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
    b.id, b.title, b.category, b.description, b.objective,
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

-- ---------------------------------------------------------------------------
-- Leader-side pending Community Help contributions (mirrors
-- community_pending_participations, but for help-request donations).
-- ---------------------------------------------------------------------------

create or replace function public.community_help_pending_contributions(
  p_country_id uuid default null,
  p_city text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  contribution_id uuid, help_request_id uuid, help_request_title text,
  user_id uuid, full_name text, username text, avatar_url text,
  amount numeric, currency text, declared_at timestamptz, total_count bigint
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
    select cc.*, r.title as r_title
      from public.community_contributions cc
      join public.community_help_requests r on r.id = cc.help_request_id
     where cc.status = 'pending'
       and (v_country is null or cc.country_id = v_country)
       and (v_city_key is null or cc.city_key = v_city_key)
  ), counted as (select count(*) as n from base)
  select b.id, b.help_request_id, b.r_title, b.user_id, p.full_name, p.username, p.avatar_url,
         b.amount, b.currency, b.declared_at, cnt.n
    from base b cross join counted cnt
    join public.profiles p on p.id = b.user_id
   order by b.declared_at
   limit v_limit offset v_offset;
end;
$$;

-- ---------------------------------------------------------------------------
-- Member's own requests (any status, including drafts) for /profile/community.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_my_requests()
returns table (
  id uuid, title text, category text, status text,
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
  select r.id, r.title, r.category, r.status, r.currency, r.target_amount,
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

-- ---------------------------------------------------------------------------
-- Member's own combined community-participation stats (event + help,
-- confirmed only) for /profile/community.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_my_participation()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_event_confirmed integer;
  v_help_confirmed integer;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select count(*) filter (where source_type = 'event'), count(*) filter (where source_type = 'community_help')
    into v_event_confirmed, v_help_confirmed
    from public.community_contributions
   where user_id = auth.uid() and status = 'confirmed';

  return jsonb_build_object(
    'event_contributions_confirmed', coalesce(v_event_confirmed, 0),
    'help_contributions_confirmed', coalesce(v_help_confirmed, 0),
    'total_confirmed', coalesce(v_event_confirmed, 0) + coalesce(v_help_confirmed, 0)
  );
end;
$$;

do $$
declare fn text;
begin
  foreach fn in array array[
    'public.community_help_public_list(uuid, uuid, text, integer, integer)',
    'public.community_help_detail(uuid)',
    'public.community_help_leader_queue(uuid, text, text, integer, integer)',
    'public.community_help_pending_contributions(uuid, text, integer, integer)',
    'public.community_help_my_requests()',
    'public.community_help_my_participation()'
  ] loop
    execute format('revoke execute on function %s from public', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;
