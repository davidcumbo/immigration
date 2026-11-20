-- Prefix search for HIMMIH profiles so Advocacia can pick a person with an @-style UI
-- (Business-local; social MentionSuggest stays out of the Business bundle).
-- Rank: mutual accompany with the org's linked social page owner → one-way with that
-- page/owner → accompany with the staff caller → plain name match.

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

  -- Strip a leading @ like the social mention composers.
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
          when v_org_owner is not null
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = v_org_owner and f.followed_id = p2.id
               )
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = p2.id and f.followed_id = v_org_owner
               )
            then 0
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
            then 1
          when v_uid is not null
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = v_uid and f.followed_id = p2.id
               )
           and exists (
                 select 1 from public.user_follows f
                  where f.follower_id = p2.id and f.followed_id = v_uid
               )
            then 2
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
            then 3
          else 4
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
