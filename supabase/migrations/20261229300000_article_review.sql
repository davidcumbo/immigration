-- A specialist article stays unpublished until staff publish it.
-- News rows and an administrator's own publish stay as they are.
-- Never edit 20261229290000.

create or replace function public.hold_specialist_article()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(new.is_news, false) then
    return new;
  end if;
  if coalesce(public.is_admin(), false) then
    return new;
  end if;
  new.is_published := false;
  return new;
end;
$$;

revoke all on function public.hold_specialist_article() from public, anon, authenticated;

drop trigger if exists hold_specialist_article on public.blog_posts;
create trigger hold_specialist_article
  before insert or update of title, summary, content, cover_image, is_published, is_news
  on public.blog_posts
  for each row execute function public.hold_specialist_article();

create or replace function public.queue_specialist_article()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if to_regclass('public.moderation_queue') is null then
    return new;
  end if;
  if coalesce(new.is_news, false) then
    return new;
  end if;
  if coalesce(new.is_published, false) then
    update public.moderation_queue
       set status = 'resolved'
     where content_type = 'article'
       and content_id = new.id
       and status in ('pending', 'assigned');
    return new;
  end if;
  if not exists (
    select 1 from public.moderation_queue q
     where q.content_type = 'article'
       and q.content_id = new.id
       and q.status in ('pending', 'assigned')
  ) then
    insert into public.moderation_queue (content_type, content_id, reason, status)
    values ('article', new.id, 'specialist_article', 'pending');
  end if;
  return new;
end;
$$;

revoke all on function public.queue_specialist_article() from public, anon, authenticated;

drop trigger if exists queue_specialist_article on public.blog_posts;
create trigger queue_specialist_article
  after insert or update of title, summary, content, cover_image, is_published, is_news
  on public.blog_posts
  for each row execute function public.queue_specialist_article();

drop policy if exists blog_posts_select_author on public.blog_posts;
create policy blog_posts_select_author on public.blog_posts
  for select to authenticated
  using (
    author_id = (select auth.uid())
    and coalesce(is_news, false) = false
  );
