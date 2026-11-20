-- Users can accompany any HIMMIH organization from /organization/:id.
-- That edge feeds Advocacia @ search (business_relocation_search_people) so the
-- firm finds people who already accompany it.

create table if not exists public.organization_followers (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index if not exists organization_followers_user_idx
  on public.organization_followers (user_id, created_at desc);

create index if not exists organization_followers_org_created_idx
  on public.organization_followers (organization_id, created_at desc);

alter table public.organizations
  add column if not exists companions_count integer not null default 0;

alter table public.organization_followers enable row level security;

revoke all on table public.organization_followers from public, anon, authenticated;
-- Reads go through security definer RPCs; clients never SELECT the table.
grant select on table public.organization_followers to service_role;

create or replace function public.sync_organization_companions_count()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    update public.organizations
       set companions_count = companions_count + 1
     where id = new.organization_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.organizations
       set companions_count = greatest(companions_count - 1, 0)
     where id = old.organization_id;
    return old;
  end if;
  return null;
end;
$$;

revoke all on function public.sync_organization_companions_count() from public, anon, authenticated;

drop trigger if exists organization_followers_count_sync on public.organization_followers;
create trigger organization_followers_count_sync
  after insert or delete on public.organization_followers
  for each row execute function public.sync_organization_companions_count();

-- Backfill counter for any rows that might already exist (none expected).
update public.organizations o
   set companions_count = (
     select count(*)::integer from public.organization_followers f where f.organization_id = o.id
   )
 where o.companions_count is distinct from (
     select count(*)::integer from public.organization_followers f where f.organization_id = o.id
   );

create or replace function public.follow_organization(p_org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_rows integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_org_id is null then
    raise exception 'Invalid target' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.organizations o
     where o.id = p_org_id and o.status = 'active'
  ) then
    raise exception 'Invalid target' using errcode = '22023';
  end if;
  -- Members already belong; accompanying the firm they staff is not the product.
  if public.business_member_role(p_org_id) is not null then
    raise exception 'Invalid target' using errcode = '22023';
  end if;
  if not public.rec_rate_limit('org_follow', 300, 3600) then
    raise exception 'Too many requests. Please wait and try again.' using errcode = '53400';
  end if;

  insert into public.organization_followers (organization_id, user_id)
  values (p_org_id, v_uid)
  on conflict (organization_id, user_id) do nothing;
  get diagnostics v_rows = row_count;

  return jsonb_build_object('ok', true, 'accompanying', true, 'created', v_rows > 0);
end;
$$;

revoke all on function public.follow_organization(uuid) from public, anon;
grant execute on function public.follow_organization(uuid) to authenticated;

create or replace function public.unfollow_organization(p_org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  delete from public.organization_followers
   where organization_id = p_org_id and user_id = v_uid;
  return jsonb_build_object('ok', true, 'accompanying', false);
end;
$$;

revoke all on function public.unfollow_organization(uuid) from public, anon;
grant execute on function public.unfollow_organization(uuid) to authenticated;

-- Page payload: whether this viewer accompanies the org + public companion count.
create or replace function public.org_public_page(
  p_org_id uuid,
  p_query text default null,
  p_subcategory text default null,
  p_offset integer default 0
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_org public.organizations%rowtype;
  v_uid uuid := auth.uid();
  v_query text := nullif(btrim(left(coalesce(p_query, ''), 80)), '');
  v_sub text := nullif(btrim(coalesce(p_subcategory, '')), '');
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 10000);
  v_shop boolean;
  v_jobs boolean := public.business_flag('business.talent.enabled');
  v_products jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_member boolean;
  v_accompanying boolean := false;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  select * into v_org from public.organizations o where o.id = p_org_id and o.status = 'active';
  if not found then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_sub is not null and not public.market_subcategory_valid(v_sub) then
    v_sub := null;
  end if;
  v_shop := public.business_flag('business.market.enabled') and v_org.verification_status = 'VERIFIED';
  v_member := public.business_member_role(v_org.id) is not null;
  if not v_member then
    v_accompanying := exists (
      select 1 from public.organization_followers f
       where f.organization_id = v_org.id and f.user_id = v_uid
    );
  end if;

  if v_shop then
    select coalesce(jsonb_agg(x.item order by x.k desc, x.id desc), '[]'::jsonb) into v_products
      from (
        select m.id, coalesce(m.published_at, m.created_at) as k,
               public.market_listing_json(m, v_org, false)
                 || jsonb_build_object('is_mine', public.business_member_role(m.organization_id) is not null) as item
          from public.market_items m
         where m.organization_id = v_org.id and m.status = 'active'
           and (v_sub is null or m.subcategory = v_sub)
           and (v_query is null or strpos(lower(m.name), lower(v_query)) > 0)
         order by k desc, m.id desc
        offset v_offset
         limit 25
      ) x;
    if jsonb_array_length(v_products) > 24 then
      v_has_more := true;
      v_products := v_products - 24;
    end if;
  end if;

  return jsonb_build_object(
    'organization', jsonb_build_object(
      'id', v_org.id, 'name', v_org.name, 'org_type', v_org.org_type, 'industry', v_org.industry,
      'size_band', v_org.size_band, 'country_code', v_org.country_code, 'city', v_org.city,
      'website_url', v_org.website_url, 'description', v_org.description,
      'verified', v_org.verification_status = 'VERIFIED',
      'logo_url', v_org.logo_url, 'cover_url', v_org.cover_url,
      'companions_count', coalesce(v_org.companions_count, 0)
    ),
    'viewer_is_member', v_member,
    'viewer_accompanying', v_accompanying,
    'shop_open', v_shop,
    'stats', jsonb_build_object(
      'sales', case when v_shop then (select coalesce(sum(m.sales_count), 0) from public.market_items m where m.organization_id = v_org.id) else 0 end,
      'products', case when v_shop then (select count(*) from public.market_items m where m.organization_id = v_org.id and m.status = 'active') else 0 end,
      'open_jobs', case when v_jobs then (select count(*) from public.talent_jobs j where j.organization_id = v_org.id and public.talent_job_is_public(j, v_org)) else 0 end
    ),
    'categories', case when v_shop then coalesce((
      select jsonb_agg(jsonb_build_object('id', c.subcategory, 'count', c.n) order by c.n desc, c.subcategory)
        from (select m.subcategory, count(*) as n from public.market_items m
               where m.organization_id = v_org.id and m.status = 'active' group by m.subcategory) c
    ), '[]'::jsonb) else '[]'::jsonb end,
    'products', v_products,
    'has_more', v_has_more,
    'jobs', case when v_jobs then coalesce((
      select jsonb_agg(x.item order by x.published_at desc)
        from (select j.published_at, public.talent_public_job_json(j, v_org) as item
                from public.talent_jobs j
               where j.organization_id = v_org.id and public.talent_job_is_public(j, v_org)
               order by j.published_at desc
               limit 20) x
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

revoke all on function public.org_public_page(uuid, text, text, integer) from public, anon;
grant execute on function public.org_public_page(uuid, text, text, integer) to authenticated;

-- Advocacia @ search: people who accompany THIS org rank first.
create or replace function public.business_relocation_search_people(
  p_org_id uuid,
  p_query text,
  p_limit integer default 8
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_q text := lower(btrim(coalesce(p_query, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 12);
  v_uid uuid := auth.uid();
  v_page_id uuid;
  v_org_owner uuid;
begin
  perform public.business_relocation_require(p_org_id, 'relocation.manage');

  select o.business_page_id, bp.owner_id
    into v_page_id, v_org_owner
    from public.organizations o
    left join public.business_profiles bp
      on bp.id = o.business_page_id
     and coalesce(bp.status, 'active') = 'active'
   where o.id = p_org_id;

  if left(v_q, 1) = '@' then
    v_q := substr(v_q, 2);
  end if;
  if char_length(v_q) < 1 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'full_name', p.full_name,
      'avatar_url', p.avatar_url,
      'relation', p.relation
    ) order by p.rel_rank, p.name_rank, p.username)
    from (
      select
        p2.id,
        p2.username,
        p2.full_name,
        p2.avatar_url,
        case
          when exists (
                 select 1 from public.organization_followers ofw
                  where ofw.organization_id = p_org_id and ofw.user_id = p2.id
               )
            then 'org'
          when v_org_owner is not null
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = v_org_owner and f.followed_id = p2.id
               )
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = p2.id and f.followed_id = v_org_owner
               )
            then 'mutual'
          when (
                 v_org_owner is not null and (
                   exists (
                     select 1 from public.user_follows f
                      where f.follower_id = p2.id and f.followed_id = v_org_owner
                   )
                   or exists (
                     select 1 from public.user_follows f
                      where f.follower_id = v_org_owner and f.followed_id = p2.id
                   )
                 )
               )
            or (
                 v_page_id is not null and exists (
                   select 1 from public.business_followers bf
                    where bf.business_id = v_page_id and bf.user_id = p2.id
                 )
               )
            then 'org'
          when v_uid is not null
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = v_uid and f.followed_id = p2.id
               )
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = p2.id and f.followed_id = v_uid
               )
            then 'mutual'
          when v_uid is not null and (
                 exists (
                   select 1 from public.user_follows f
                    where f.follower_id = v_uid and f.followed_id = p2.id
                 )
                 or exists (
                   select 1 from public.user_follows f
                    where f.follower_id = p2.id and f.followed_id = v_uid
                 )
               )
            then 'you'
          else null
        end as relation,
        case
          when exists (
                 select 1 from public.organization_followers ofw
                  where ofw.organization_id = p_org_id and ofw.user_id = p2.id
               )
            then 0
          when v_org_owner is not null
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = v_org_owner and f.followed_id = p2.id
               )
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = p2.id and f.followed_id = v_org_owner
               )
            then 1
          when (
                 v_org_owner is not null and (
                   exists (
                     select 1 from public.user_follows f
                      where f.follower_id = p2.id and f.followed_id = v_org_owner
                   )
                   or exists (
                     select 1 from public.user_follows f
                      where f.follower_id = v_org_owner and f.followed_id = p2.id
                   )
                 )
               )
            or (
                 v_page_id is not null and exists (
                   select 1 from public.business_followers bf
                    where bf.business_id = v_page_id and bf.user_id = p2.id
                 )
               )
            then 2
          when v_uid is not null
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = v_uid and f.followed_id = p2.id
               )
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = p2.id and f.followed_id = v_uid
               )
            then 3
          when v_uid is not null and (
                 exists (
                   select 1 from public.user_follows f
                    where f.follower_id = v_uid and f.followed_id = p2.id
                 )
                 or exists (
                   select 1 from public.user_follows f
                    where f.follower_id = p2.id and f.followed_id = v_uid
                 )
               )
            then 4
          else 5
        end as rel_rank,
        case when lower(p2.username) = v_q then 0
             when lower(p2.username) like v_q || '%' then 1
             else 2 end as name_rank
        from public.profiles p2
       where coalesce(p2.status, 'active') = 'active'
         and not coalesce(p2.is_banned, false)
         and p2.username is not null
         and btrim(p2.username) <> ''
         and (v_uid is null or p2.id <> v_uid)
         and (
           lower(p2.username) like v_q || '%'
           or lower(coalesce(p2.full_name, '')) like '%' || v_q || '%'
         )
       order by 6, 7, p2.username
       limit v_limit
    ) p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_relocation_search_people(uuid, text, integer) from public, anon;
grant execute on function public.business_relocation_search_people(uuid, text, integer) to authenticated;
