-- Text stories: a short message on a coloured background, like a Facebook status.
--
-- The third kind of story, alongside photo and video. The text itself lives in the existing
-- `description` column — for a photo story that column is the caption, for a text story it
-- IS the story — and `background_id` names one of a fixed set of presets defined in
-- src/lib/storyBackgrounds.ts.
--
-- WHY ONLY AN ID IS STORED
-- Never CSS, never a colour, never anything the browser composed. A story therefore cannot
-- carry a value that ends up in a `style` attribute, and an id nobody recognises falls back
-- to the default rather than rendering nothing — which also means a preset can be retired
-- later without breaking the stories that used it.
--
-- WHY media_url IS STILL FILLED
-- `media_url` is NOT NULL and every thumbnail surface — the coverflow strip, the /turismo
-- grid, the feed card, the map pin — renders an <img> from it. The composer paints the text
-- story into a 9:16 canvas and uploads that, so all of those keep working with NO changes.
-- The two full viewers render the text NATIVELY from description + background_id, so what a
-- reader opens is crisp at any size and selectable rather than a picture of words. Exactly
-- the arrangement video stories already use, where media_url holds the poster frame.
--
-- THE COLUMN-GRANT TRAP, AGAIN
-- `turismo_posts` is column-granted: `authenticated` holds SELECT on named columns only, and
-- TurismoStories.tsx does `.select('*')`. A bare ADD COLUMN therefore breaks that read the
-- moment it lands. The GRANT below is not optional and must ship in this same migration.

alter table public.turismo_posts
  add column if not exists background_id text;

-- 'text' joins the media types. The existing rows are all image/video, so widening the
-- CHECK cannot fail on data already there.
alter table public.turismo_posts drop constraint if exists turismo_posts_media_type_check;
alter table public.turismo_posts
  add constraint turismo_posts_media_type_check
    check (media_type in ('image', 'video', 'text'));

-- A published text story must name its background. Draft is exempt for the same reason the
-- other media checks are: a row mid-creation has not finished being described yet.
alter table public.turismo_posts drop constraint if exists turismo_posts_text_has_background_check;
alter table public.turismo_posts
  add constraint turismo_posts_text_has_background_check
    check (media_type <> 'text' or status <> 'ready' or background_id is not null);

-- Bounded so a client cannot store an unbounded string in a column that is echoed back to
-- every reader. The application's own list is much shorter; this is the backstop.
alter table public.turismo_posts drop constraint if exists turismo_posts_background_id_check;
alter table public.turismo_posts
  add constraint turismo_posts_background_id_check
    check (background_id is null or background_id ~ '^[a-z0-9_-]{1,40}$');

-- THE GRANT. Without it, `.select('*')` on turismo_posts starts failing in production.
grant select (background_id) on public.turismo_posts to authenticated;
-- INSERT too, unlike the video columns: a text story is written by the client in one plain
-- insert (there is no upload pipeline to own it), so the composer names this column itself.
-- Still no UPDATE — a posted story's background is not editable, and granting it would be a
-- privilege nothing in the product needs.
grant insert (background_id) on public.turismo_posts to authenticated;

-- The feed RPC has to return the new column. RETURNS TABLE changes, so it must be dropped
-- rather than replaced; new columns are appended at the end, and every consumer reads by
-- name (get_feed_page goes through to_jsonb, which is name-based).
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
  background_id text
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
    tp.background_id
  from public.turismo_posts tp
  left join public.profiles p on p.id = tp.user_id
  where (p_cursor is null or tp.created_at < p_cursor)
    and (tp.expires_at is null or tp.expires_at > now())
    and tp.status = 'ready'
  order by tp.created_at desc
  limit p_limit;
end;
$$;

-- CREATE FUNCTION hands EXECUTE to the PUBLIC pseudo-role by default, which is how anon
-- would silently regain a read the 2026-08-27 lockdown revoked. Revoke first, then grant.
revoke all on function public.get_paginated_turismo_posts(timestamptz, integer) from public;
revoke all on function public.get_paginated_turismo_posts(timestamptz, integer) from anon;
grant execute on function public.get_paginated_turismo_posts(timestamptz, integer) to authenticated;

comment on column public.turismo_posts.background_id is
  'Text stories only: names a preset in src/lib/storyBackgrounds.ts. Never CSS or a colour.';
