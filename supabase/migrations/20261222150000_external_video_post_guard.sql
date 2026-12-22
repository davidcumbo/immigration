-- External video posts: store a watch URL with an 11-character id, and refuse
-- titles or bodies that promise a guaranteed visa or job. Existence of the video
-- is checked by the Worker before the composer inserts.

create or replace function public.external_video_claim(p_text text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_text, '') ~* '(100\s*%\s*guaranteed\s+visa|guaranteed\s+visa|visa\s+guarantee|guaranteed\s+job|visto\s+garantido|emprego\s+garantido|trabalho\s+garantido)';
$$;

revoke all on function public.external_video_claim(text) from public, anon;
grant execute on function public.external_video_claim(text) to authenticated, service_role;

create or replace function public.enforce_external_video_post()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_url text := nullif(btrim(coalesce(new.youtube_url, '')), '');
begin
  if v_url is null then
    return new;
  end if;

  -- New writes store the watch URL. Older rows may still hold an embed snippet;
  -- a title edit must not fail those rows.
  if tg_op = 'INSERT' or new.youtube_url is distinct from old.youtube_url then
    if v_url !~ '^https://www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}$' then
      raise sqlstate 'PGRST' using
        message = '{"code":"422","message":"Store only the external video watch link.","hint":"external_video_url"}',
        detail  = '{"status":422,"headers":{}}';
    end if;
  end if;

  if public.external_video_claim(new.title) or public.external_video_claim(new.content) then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"A video post cannot promise a guaranteed visa or job.","hint":"external_video_claim"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_external_video_post on public.posts;
create trigger enforce_external_video_post
  before insert or update of youtube_url, title, content on public.posts
  for each row execute function public.enforce_external_video_post();
