-- Validation executed successfully with user approval; all changes rolled back.
-- Run in a transaction after including the candidate migration, then ROLLBACK.
begin;
set local statement_timeout = '10s';
set local lock_timeout = '2s';
-- Backs the story-reply thumbnail's click-through in MessagesPage: tapping the
-- thumbnail needs to re-fetch that one story to reopen it in StoryLightbox, without
-- pulling a whole feed page just to find one row. Mirrors get_paginated_turismo_posts'
-- own select exactly (same columns, same "ready" + not-expired visibility rule) so a
-- story that has expired or been hard-deleted by delete_expired_turism_post() correctly
-- comes back as no rows, matching what the feed itself would already treat as gone.
create or replace function public.get_turismo_post_by_id(p_post_id uuid)
returns table(
  id uuid, user_id uuid, media_url text, description text, created_at timestamptz,
  expires_at timestamptz, reactions_count integer, views_count integer,
  full_name text, avatar_url text, media_type text, video_path text, poster_path text,
  duration_seconds numeric, width integer, height integer, background_id text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  return query
  select
    tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at,
    tp.reactions_count, tp.views_count,
    p.full_name, p.avatar_url,
    tp.media_type, tp.video_path, tp.poster_path,
    tp.duration_seconds, tp.width, tp.height,
    tp.background_id
  from public.turismo_posts tp
  left join public.profiles p on p.id = tp.user_id
  where tp.id = p_post_id
    and (tp.expires_at is null or tp.expires_at > now())
    and tp.status = 'ready'
    and not public.users_are_blocked(auth.uid(), tp.user_id);
end;
$$;

revoke all on function public.get_turismo_post_by_id(uuid) from public, anon;

grant execute on function public.get_turismo_post_by_id(uuid) to authenticated;


do $test$
begin
  if has_function_privilege('anon', 'public.get_turismo_post_by_id(uuid)', 'execute') then
    raise exception 'anon retains execute permission';
  end if;
  if not has_function_privilege('authenticated', 'public.get_turismo_post_by_id(uuid)', 'execute') then
    raise exception 'authenticated lost execute permission';
  end if;
end;
$test$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);
do $test$
begin
  begin
    perform * from public.get_turismo_post_by_id('11111111-1111-4111-8111-111111111111');
    raise exception 'missing session was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select count(*) as rows_for_missing_story from public.get_turismo_post_by_id('00000000-0000-0000-0000-000000000000');
reset role;
rollback;
