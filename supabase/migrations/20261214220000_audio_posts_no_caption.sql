-- Voice-note posts are audio only — no caption/content text.
-- Owner 2026-12-14: remove optional caption from /compose audio and enforce in DB.

-- Clear leftover captions on existing audio posts.
update public.posts
set content = null
where nullif(btrim(audio_url), '') is not null
  and nullif(btrim(content), '') is not null;

create or replace function public.reject_audio_post_caption()
returns trigger
language plpgsql
as $$
begin
  if nullif(btrim(new.audio_url), '') is not null
     and nullif(btrim(new.content), '') is not null then
    raise exception 'audio posts cannot include a caption'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_reject_audio_post_caption on public.posts;
create trigger trg_reject_audio_post_caption
  before insert or update of audio_url, content
  on public.posts
  for each row
  execute function public.reject_audio_post_caption();

comment on function public.reject_audio_post_caption() is
  'Blocks non-empty content on posts that carry an audio_url (voice-note posts).';
