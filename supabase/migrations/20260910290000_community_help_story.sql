-- Community Help -- actual Story integration (§23 of the original brief).
-- 20260910180000_community_help_feed_story.sql only prepared the content
-- graph for it (widened the kind CHECK to 'help_request'); no Story content
-- was ever created. This migration closes that gap: an approved Help
-- Request gets exactly one auto-generated ephemeral text Story, authored as
-- the requester (a real profiles row -- turismo_posts.user_id is NOT NULL),
-- reusing the same text-story rendering path every user-created story
-- already uses (StoryText/background_id), so nothing downstream (the
-- recommendation ranker, the Stories bar) needs to know this Story is
-- different from any other.
--
-- media_url is a required column, but for media_type='text' it is only ever
-- used for the small Stories-bar thumbnail -- the actual full-screen content
-- is rendered live from description+background_id (StoryText.tsx). There is
-- no server-side equivalent of the client's canvas-based thumbnail renderer
-- (renderStoryTextToBlob), so this points at a static, already-deployed
-- asset rather than fabricating a broken/empty one.
--
-- Eligibility mirrors the request's own status exactly, enforced the same
-- two ways community_help_sync_content_tag() already enforces the feed
-- content-graph tag: (1) upserted only while status IN
-- ('active','goal_reached'), deleted outright the instant it leaves that
-- set -- never merely left to expire, so there is no TTL window where a
-- stale read could still surface a suspended/rejected story.

alter table public.turismo_posts
  add column if not exists help_request_id uuid references public.community_help_requests(id) on delete cascade;

grant select (help_request_id) on public.turismo_posts to authenticated;

-- Exactly one live story per help request; also the ON CONFLICT target for
-- the upsert below.
create unique index if not exists uq_turismo_posts_help_request
  on public.turismo_posts (help_request_id) where help_request_id is not null;

create index if not exists idx_turismo_posts_help_request
  on public.turismo_posts (help_request_id) where help_request_id is not null;

drop trigger if exists enforce_platform_text_safety_trigger on public.turismo_posts;
create trigger enforce_platform_text_safety_trigger
  before insert or update on public.turismo_posts
  for each row execute function public.enforce_platform_text_safety(
    'media_url', '4096', 'description', '20000', 'media_type', '100', 'status', '100',
    'video_path', '2000', 'poster_path', '2000', 'background_id', '2000'
  );

-- ---------------------------------------------------------------------------
-- get_paginated_turismo_posts: surface help_request_id so the Stories bar
-- and viewer can detect this Story kind and offer a tap-through to the
-- canonical /ajuda-comunidade/:id detail page instead of doing nothing.
-- CREATE OR REPLACE cannot change a RETURNS TABLE column set, so dropped
-- first; body otherwise reproduced verbatim from
-- 20260905200000_story_text_backgrounds.sql (the current definition).
-- ---------------------------------------------------------------------------

drop function if exists public.get_paginated_turismo_posts(timestamptz, integer);

create function public.get_paginated_turismo_posts(
  p_cursor timestamptz default null,
  p_limit integer default 10
)
returns table(
  id uuid, user_id uuid, media_url text, description text,
  created_at timestamptz, expires_at timestamptz,
  reactions_count integer, views_count integer,
  full_name text, avatar_url text,
  media_type text, video_path text, poster_path text,
  duration_seconds numeric, width integer, height integer,
  background_id text, help_request_id uuid
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  return query
  select
    tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at,
    tp.reactions_count, tp.views_count,
    p.full_name, p.avatar_url,
    tp.media_type, tp.video_path, tp.poster_path,
    tp.duration_seconds, tp.width, tp.height,
    tp.background_id, tp.help_request_id
  from public.turismo_posts tp
  left join public.profiles p on p.id = tp.user_id
  where (p_cursor is null or tp.created_at < p_cursor)
    and (tp.expires_at is null or tp.expires_at > now())
    and tp.status = 'ready'
  order by tp.created_at desc
  limit p_limit;
end;
$$;

revoke all on function public.get_paginated_turismo_posts(timestamptz, integer) from public;
revoke all on function public.get_paginated_turismo_posts(timestamptz, integer) from anon;
grant execute on function public.get_paginated_turismo_posts(timestamptz, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- community_help_sync_content_tag(): extended to also own the Story's
-- lifecycle, alongside the feed content-graph tag it already manages. Same
-- exception-swallowing wrapper as before -- Story bookkeeping must never
-- block the real state transition (approval/suspension/etc) a leader or
-- member is relying on.
-- ---------------------------------------------------------------------------

create or replace function public.community_help_sync_content_tag(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_scope record;
  v_story_id uuid;
begin
  select * into v_row from public.community_help_requests where id = p_request_id;
  if not found then
    return;
  end if;

  if v_row.status in ('active', 'goal_reached') then
    select * into v_scope from public.community_scope_of(v_row.community_id, v_row.local_chapter_id);
    insert into public.path_content_tags (
      kind, target_id, topics, intent_types, country_id, city, author_id, classifier_version, classified_at
    ) values (
      'help_request', p_request_id, '{}', '{}', v_scope.country_id, v_scope.city, v_row.requester_id, 1, now()
    )
    on conflict (kind, target_id) do update set
      country_id = excluded.country_id, city = excluded.city, classified_at = now();

    insert into public.turismo_posts (
      user_id, media_url, description, media_type, background_id,
      expires_at, status, help_request_id
    ) values (
      v_row.requester_id, 'https://immitrip.com/favicon.png', left(v_row.title, 2000), 'text', 'ink',
      now() + interval '2 days', 'ready', p_request_id
    )
    on conflict (help_request_id) where help_request_id is not null do update set
      description = excluded.description, expires_at = excluded.expires_at, status = 'ready'
    returning id into v_story_id;

    if v_story_id is not null then
      insert into public.path_content_tags (
        kind, target_id, topics, intent_types, country_id, city, author_id, classifier_version, classified_at
      ) values (
        'story', v_story_id, '{}', '{}', v_scope.country_id, v_scope.city, v_row.requester_id, 1, now()
      )
      on conflict (kind, target_id) do update set
        country_id = excluded.country_id, city = excluded.city, classified_at = now();
    end if;
  else
    delete from public.path_content_tags where kind = 'help_request' and target_id = p_request_id;

    delete from public.path_content_tags t
     using public.turismo_posts tp
     where t.kind = 'story' and t.target_id = tp.id and tp.help_request_id = p_request_id;
    delete from public.turismo_posts where help_request_id = p_request_id;
  end if;
exception when others then
  null;
end;
$$;
