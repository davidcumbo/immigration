-- A specialist article stays unpublished and opens a review row (20261229300000). Rolled back.
begin;

insert into auth.users (id) values
  ('80000000-0000-4000-8000-000000000001'),
  ('80000000-0000-4000-8000-000000000002');
insert into public.profiles (id) values
  ('80000000-0000-4000-8000-000000000001'),
  ('80000000-0000-4000-8000-000000000002')
on conflict do nothing;
insert into public.user_roles (user_id, role) values
  ('80000000-0000-4000-8000-000000000002', 'admin');

select set_config('request.jwt.claim.sub', '80000000-0000-4000-8000-000000000001', true);

insert into public.blog_posts (id, title, slug, content, summary, author_id, is_published, is_news)
values (
  '81000000-0000-4000-8000-000000000001',
  'Visa steps',
  'visa-steps',
  'Bring the passport.',
  'A short note.',
  '80000000-0000-4000-8000-000000000001',
  true,
  false
);

insert into public.blog_posts (id, title, slug, content, summary, author_id, is_published, is_news)
values (
  '81000000-0000-4000-8000-000000000002',
  'Office hours',
  'office-hours',
  'The desk is open.',
  'News.',
  '80000000-0000-4000-8000-000000000002',
  true,
  true
);

do $$
begin
  if (select is_published from public.blog_posts where id = '81000000-0000-4000-8000-000000000001') then
    raise exception 'a specialist article was published before review';
  end if;
  if not exists (
    select 1 from public.moderation_queue
     where content_type = 'article'
       and content_id = '81000000-0000-4000-8000-000000000001'
       and reason = 'specialist_article'
       and status = 'pending'
  ) then
    raise exception 'a specialist article was not queued for review';
  end if;
  if not (select is_published from public.blog_posts where id = '81000000-0000-4000-8000-000000000002') then
    raise exception 'a news row was held for article review';
  end if;
  if exists (
    select 1 from public.moderation_queue
     where content_id = '81000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'a news row was queued as an article';
  end if;
end $$;

update public.blog_posts
   set is_published = true
 where id = '81000000-0000-4000-8000-000000000001';

do $$
begin
  if (select is_published from public.blog_posts where id = '81000000-0000-4000-8000-000000000001') then
    raise exception 'the author published the article without review';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '80000000-0000-4000-8000-000000000002', true);

update public.blog_posts
   set is_published = true
 where id = '81000000-0000-4000-8000-000000000001';

do $$
begin
  if not (select is_published from public.blog_posts where id = '81000000-0000-4000-8000-000000000001') then
    raise exception 'staff could not publish the reviewed article';
  end if;
  if exists (
    select 1 from public.moderation_queue
     where content_id = '81000000-0000-4000-8000-000000000001'
       and status in ('pending', 'assigned')
  ) then
    raise exception 'the article review row stayed open after publish';
  end if;
end $$;

do $$ begin raise notice 'PASSED article_review'; end $$;
rollback;
