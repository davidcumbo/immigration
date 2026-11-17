-- A Short the viewer has already been shown leads neither the Home row nor Para ti.
-- It stays in the catalogue: once the unseen ones are finished, the seen ones still play.
-- seenShorts is the last 500 Shorts with an impression or a completion. An impression is
-- recorded when a card comes near the viewport, which is the same signal the for-you
-- penalty already used. Not-interested and reported stay a hard exclusion, elsewhere.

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
               order by count(*) desc limit 200) x), '{}'::jsonb)
  );
end;
$function$;

-- Para ti and the viral SQL fallback: unseen before seen, then the existing score.
do $patch$
declare
  v_def text;
  v_seen constant text := '(CASE WHEN EXISTS (SELECT 1 FROM public.short_user_signals sg WHERE sg.short_id = d.id AND sg.user_id = v_uid AND (sg.impressions > 0 OR sg.completed)) THEN 1 ELSE 0 END)';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'shorts_for_you_feed'
     and pg_get_function_identity_arguments(p.oid) = 'p_limit integer, p_exclude uuid[]';
  if v_def is null then
    raise exception 'shorts_for_you_feed(integer, uuid[]) not found';
  end if;
  if position('ORDER BY d.feed_score DESC' in v_def) = 0 then
    raise exception 'shorts_for_you_feed order not found';
  end if;
  v_def := replace(v_def, 'ORDER BY d.feed_score DESC', 'ORDER BY ' || v_seen || ', d.feed_score DESC');
  execute v_def;

  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'shorts_viral_feed'
     and pg_get_function_identity_arguments(p.oid) = 'p_limit integer, p_exclude uuid[]';
  if v_def is null then
    raise exception 'shorts_viral_feed(integer, uuid[]) not found';
  end if;
  if position('ORDER BY d.tier, d.feed_score DESC, d.published_at DESC' in v_def) = 0 then
    raise exception 'shorts_viral_feed order not found';
  end if;
  v_def := replace(
    v_def,
    'ORDER BY d.tier, d.feed_score DESC, d.published_at DESC',
    'ORDER BY ' || v_seen || ', d.tier, d.feed_score DESC, d.published_at DESC');
  execute v_def;
end;
$patch$;
