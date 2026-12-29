-- A post with a link is queued, and a certain flag limits it (20261229260000). Rolled back.
begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000c101');
insert into public.profiles (id, full_name, role)
values ('00000000-0000-4000-8000-00000000c101', 'Author', 'user');
update public.trust_levels set level = 1
 where user_id = '00000000-0000-4000-8000-00000000c101';

insert into public.posts (id, author_id, content, status)
values ('00000000-0000-4000-8000-00000000c1a1', '00000000-0000-4000-8000-00000000c101', 'see https://example.invalid/a', 'approved');

do $$
begin
  if not exists (
    select 1 from public.moderation_queue
     where content_type = 'post'
       and content_id = '00000000-0000-4000-8000-00000000c1a1'
       and reason = 'post_link'
  ) then
    raise exception 'a post with a link was not queued';
  end if;
end $$;

select set_config('request.jwt.claim.role', 'service_role', true);
select public.moderation_ai_enforce('post', '00000000-0000-4000-8000-00000000c1a1', 'flagged', 'ai_flagged');

do $$
begin
  if (select status from public.posts where id = '00000000-0000-4000-8000-00000000c1a1') <> 'shadowbanned' then
    raise exception 'a flagged post stayed public';
  end if;
end $$;

insert into public.posts (id, author_id, content, status)
values ('00000000-0000-4000-8000-00000000c1a2', '00000000-0000-4000-8000-00000000c101', 'no link here', 'approved');

do $$
begin
  if exists (
    select 1 from public.moderation_queue
     where content_id = '00000000-0000-4000-8000-00000000c1a2'
  ) then
    raise exception 'a post without a link was queued';
  end if;
end $$;

do $$ begin raise notice 'PASSED post_link_review'; end $$;
rollback;
