-- Voice notes on posts and comments — same path as group chat (120s / 2 MB / audios/).
-- Adds media columns only; upload stays on Worker POST /api/upload → audios bucket.

begin;

alter table public.comments
  add column if not exists media_url text;

alter table public.posts
  add column if not exists audio_url text;

-- Empty text is allowed when a voice note carries the comment; still capped at 5000.
alter table public.comments
  drop constraint if exists comments_content_not_empty;
alter table public.comments
  drop constraint if exists comments_content_check;

-- Exactly one of text or voice (or both: caption + audio). Refuse a blank row.
alter table public.comments
  drop constraint if exists comments_content_or_media_check;
alter table public.comments
  add constraint comments_content_or_media_check
  check (
    (char_length(btrim(coalesce(content, ''))) > 0)
    or (media_url is not null and char_length(btrim(media_url)) > 0)
  );

alter table public.comments
  drop constraint if exists comments_media_url_length_check;
alter table public.comments
  add constraint comments_media_url_length_check
  check (media_url is null or char_length(media_url) <= 2048);

alter table public.posts
  drop constraint if exists posts_audio_url_length_check;
alter table public.posts
  add constraint posts_audio_url_length_check
  check (audio_url is null or char_length(audio_url) <= 2048);

comment on column public.comments.media_url is
  'Voice note under /media/audios/{author_id}/… — same caps as group chat (2 MB / 120 s).';
comment on column public.posts.audio_url is
  'Voice note under /media/audios/{author_id}/… — same caps as group chat (2 MB / 120 s).';

-- Story thread RPC (may already exist only in production): include media_url.
create or replace function public.get_story_comments(p_story_id uuid)
returns table (
  id uuid,
  parent_id uuid,
  author_id uuid,
  content text,
  media_url text,
  created_at timestamptz,
  likes_count integer,
  full_name text,
  avatar_url text
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.id,
    c.parent_id,
    c.author_id,
    c.content,
    c.media_url,
    c.created_at,
    coalesce(c.likes_count, 0)::integer as likes_count,
    coalesce(p.full_name, '')::text as full_name,
    p.avatar_url
  from public.comments c
  left join public.profiles p on p.id = c.author_id
  where c.story_id = p_story_id
    and exists (
      select 1
      from public.turismo_posts tp
      where tp.id = p_story_id
        and tp.status = 'approved'
        and (tp.expires_at is null or tp.expires_at > now())
    )
  order by c.created_at asc;
$$;

revoke all on function public.get_story_comments(uuid) from public;
grant execute on function public.get_story_comments(uuid) to authenticated;

commit;
