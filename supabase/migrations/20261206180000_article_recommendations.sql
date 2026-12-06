-- Article recommendations (2026-12-06).
-- Readers answer "Recomendas este conteúdo?" with Sim/Não on specialist articles.
-- Yes votes from a reader's companions / acompanhados lift that specialist's posts,
-- Shorts and profile in those people's feeds. Client ratings on the specialist page
-- restrict the boost when the average is weak (even with many Sim).

create table if not exists public.article_recommendations (
  article_id uuid not null references public.blog_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  recommend boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (article_id, user_id)
);

create index if not exists article_recommendations_user_yes_idx
  on public.article_recommendations (user_id)
  where recommend = true;

create index if not exists article_recommendations_article_yes_idx
  on public.article_recommendations (article_id)
  where recommend = true;

alter table public.blog_posts
  add column if not exists recommend_yes_count integer not null default 0,
  add column if not exists recommend_no_count integer not null default 0;

alter table public.article_recommendations enable row level security;

-- No client policies: writes and reads go through SECURITY DEFINER RPCs (Worker-mediated).
revoke all on table public.article_recommendations from public, anon, authenticated;
grant select, insert, update, delete on table public.article_recommendations to service_role;

create or replace function public.article_recommendations_recount(p_article_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  update public.blog_posts bp
     set recommend_yes_count = (
           select count(*)::integer from public.article_recommendations ar
            where ar.article_id = p_article_id and ar.recommend = true
         ),
         recommend_no_count = (
           select count(*)::integer from public.article_recommendations ar
            where ar.article_id = p_article_id and ar.recommend = false
         )
   where bp.id = p_article_id;
end;
$$;

revoke all on function public.article_recommendations_recount(uuid) from public, anon, authenticated;
grant execute on function public.article_recommendations_recount(uuid) to service_role;

-- Average client rating for a specialist author (business_profiles.owner_id).
-- Returns null when there are fewer than 3 reviews (not enough to restrict yet).
create or replace function public.specialist_rating_gate(p_author_id uuid)
returns table(avg_rating numeric, reviews_count integer, allows_boost boolean)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  with stats as (
    select coalesce(round(avg(r.rating)::numeric, 1), 0) as avg_rating,
           count(*)::integer as reviews_count
      from public.reviews r
      join public.business_profiles bp on bp.id = r.business_id
     where bp.owner_id = p_author_id
       and r.rating is not null
  )
  select s.avg_rating,
         s.reviews_count,
         -- Fewer than 3 reviews: do not restrict. With 3+, average under 3.0 blocks boost.
         (s.reviews_count < 3 or s.avg_rating >= 3.0) as allows_boost
    from stats s;
$$;

revoke all on function public.specialist_rating_gate(uuid) from public, anon, authenticated;
grant execute on function public.specialist_rating_gate(uuid) to authenticated, service_role;

create or replace function public.article_recommend_set(p_article_id uuid, p_recommend boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_uid uuid := (select auth.uid());
  v_author uuid;
  v_is_news boolean;
  v_published boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_article_id is null then
    raise exception 'INVALID_INPUT' using errcode = '22023';
  end if;

  select bp.author_id, coalesce(bp.is_news, false), coalesce(bp.is_published, false)
    into v_author, v_is_news, v_published
    from public.blog_posts bp
   where bp.id = p_article_id;

  if not found or not v_published or v_is_news then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_author is not null and v_author = v_uid then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  insert into public.article_recommendations (article_id, user_id, recommend, created_at, updated_at)
  values (p_article_id, v_uid, p_recommend, now(), now())
  on conflict (article_id, user_id) do update
    set recommend = excluded.recommend,
        updated_at = now();

  perform public.article_recommendations_recount(p_article_id);

  return public.article_recommend_get(p_article_id);
end;
$$;

create or replace function public.article_recommend_clear(p_article_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  delete from public.article_recommendations
   where article_id = p_article_id and user_id = v_uid;
  if found then
    perform public.article_recommendations_recount(p_article_id);
  end if;
  return public.article_recommend_get(p_article_id);
end;
$$;

create or replace function public.article_recommend_get(p_article_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_uid uuid := (select auth.uid());
  v_yes integer := 0;
  v_no integer := 0;
  v_mine boolean;
  v_author uuid;
  v_is_news boolean;
  v_published boolean;
begin
  select bp.recommend_yes_count, bp.recommend_no_count, bp.author_id,
         coalesce(bp.is_news, false), coalesce(bp.is_published, false)
    into v_yes, v_no, v_author, v_is_news, v_published
    from public.blog_posts bp
   where bp.id = p_article_id;

  if not found or not v_published then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_uid is not null then
    select ar.recommend into v_mine
      from public.article_recommendations ar
     where ar.article_id = p_article_id and ar.user_id = v_uid;
  end if;

  return jsonb_build_object(
    'articleId', p_article_id,
    'yesCount', coalesce(v_yes, 0),
    'noCount', coalesce(v_no, 0),
    'mine', case when v_mine is null then null else v_mine end,
    'isNews', v_is_news,
    'authorId', v_author
  );
end;
$$;

revoke all on function public.article_recommend_set(uuid, boolean) from public, anon;
revoke all on function public.article_recommend_clear(uuid) from public, anon;
revoke all on function public.article_recommend_get(uuid) from public, anon;
grant execute on function public.article_recommend_set(uuid, boolean) to authenticated;
grant execute on function public.article_recommend_clear(uuid) to authenticated;
grant execute on function public.article_recommend_get(uuid) to authenticated;

-- Authors recommended (Sim) by people the viewer accompanies or who accompany the viewer,
-- excluding specialists whose client ratings restrict the boost.
create or replace function public.feed_viewer_vector()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_profile jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  v_profile := public.rec_viewer_profile(v_uid);
  return v_profile || jsonb_build_object(
    'seenPosts', coalesce((
      select jsonb_agg(x.entity_id order by x.last_seen_at desc)
        from (select entity_id, last_seen_at from public.recommendation_exposures
               where user_id = v_uid and entity_kind = 'post'
               order by last_seen_at desc limit 500) x), '[]'::jsonb),
    'seenStories', coalesce((
      select jsonb_agg(x.entity_id order by x.last_seen_at desc)
        from (select entity_id, last_seen_at from public.recommendation_exposures
               where user_id = v_uid and entity_kind = 'story'
               order by last_seen_at desc limit 500) x), '[]'::jsonb),
    'shortCategories', coalesce((
      select jsonb_agg(x.category order by x.n desc)
        from (select s2.category, count(*) as n
                from public.short_user_signals sig
                join public.shorts s2 on s2.id = sig.short_id
               where sig.user_id = v_uid
                 and (sig.liked or sig.saved or sig.completed or sig.max_percent >= 75)
                 and s2.category is not null
               group by s2.category
               order by count(*) desc limit 5) x), '[]'::jsonb),
    'shortsHidden', coalesce((
      select jsonb_agg(x.short_id)
        from (select sig.short_id from public.short_user_signals sig
               where sig.user_id = v_uid and (sig.not_interested or sig.reported)
               order by sig.updated_at desc limit 500) x), '[]'::jsonb),
    'seenShorts', coalesce((
      select jsonb_agg(x.short_id order by x.seen_at desc)
        from (select sig.short_id, sig.updated_at as seen_at
                from public.short_user_signals sig
               where sig.user_id = v_uid
                 and (sig.impressions > 0 or sig.completed)
               order by sig.updated_at desc limit 500) x), '[]'::jsonb),
    'likedShorts', coalesce((
      select jsonb_agg(x.short_id)
        from (select sl.short_id from public.short_likes sl
               where sl.user_id = v_uid order by sl.created_at desc limit 500) x), '[]'::jsonb),
    'savedShorts', coalesce((
      select jsonb_agg(x.short_id)
        from (select si.short_id from public.saved_items si
               where si.user_id = v_uid and si.short_id is not null
               order by si.created_at desc limit 500) x), '[]'::jsonb),
    'repostedShorts', coalesce((
      select jsonb_agg(x.short_id)
        from (select sr.short_id from public.short_reposts sr
               where sr.user_id = v_uid order by sr.created_at desc limit 500) x), '[]'::jsonb),
    'storyAuthorsEngaged', coalesce((
      select jsonb_object_agg(x.author_id, x.n)
        from (select tp2.user_id as author_id, count(*) as n
                from public.path_signal_events e
                join public.turismo_posts tp2 on tp2.id = e.entity_id
               where e.user_id = v_uid and e.entity_kind = 'story'
                 and e.created_at > now() - interval '30 days'
               group by tp2.user_id
               order by count(*) desc limit 200) x), '{}'::jsonb),
    -- Specialist authors whose articles were recommended (Sim) by the viewer's
    -- companions / acompanhados. Rating gate removes weak client averages.
    'endorsedAuthors', coalesce((
      select jsonb_agg(x.author_id order by x.yes_n desc)
        from (
          select bp.author_id, count(*)::integer as yes_n
            from public.article_recommendations ar
            join public.blog_posts bp on bp.id = ar.article_id
           where ar.recommend = true
             and coalesce(bp.is_news, false) = false
             and coalesce(bp.is_published, false) = true
             and bp.author_id is not null
             and bp.author_id <> v_uid
             and ar.user_id in (
               select uf.followed_id from public.user_follows uf where uf.follower_id = v_uid
               union
               select uf.follower_id from public.user_follows uf where uf.followed_id = v_uid
             )
             and (select g.allows_boost from public.specialist_rating_gate(bp.author_id) g)
           group by bp.author_id
           order by count(*) desc
           limit 200
        ) x), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.feed_viewer_vector() from public, anon;
grant execute on function public.feed_viewer_vector() to authenticated;

notify pgrst, 'reload schema';
