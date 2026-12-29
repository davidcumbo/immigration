-- L0 may view, like, and follow. Posts, stories, and Shorts start at L1.
-- Missing standing is L0. Never edit 20261222180000.

create or replace function public.enforce_l0_publish()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid;
begin
  if tg_table_name = 'posts' then
    v_uid := coalesce(auth.uid(), new.author_id);
  elsif tg_table_name = 'turismo_posts' then
    v_uid := coalesce(auth.uid(), new.user_id);
  elsif tg_table_name = 'shorts' then
    v_uid := coalesce(auth.uid(), new.author_user_id);
  else
    v_uid := auth.uid();
  end if;
  if v_uid is not null and public.trust_level_of(v_uid) <= 0 then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"New accounts cannot publish yet.","hint":"trust_l0_publish"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_l0_publish() from public, anon, authenticated;

drop trigger if exists enforce_l0_publish_post on public.posts;
create trigger enforce_l0_publish_post
  before insert on public.posts
  for each row execute function public.enforce_l0_publish();

drop trigger if exists enforce_l0_publish_story on public.turismo_posts;
create trigger enforce_l0_publish_story
  before insert on public.turismo_posts
  for each row execute function public.enforce_l0_publish();

drop trigger if exists enforce_l0_publish_short on public.shorts;
create trigger enforce_l0_publish_short
  before insert on public.shorts
  for each row execute function public.enforce_l0_publish();
