-- Posts, stories, and Shorts can be shadowbanned: the author still sees the item,
-- public reads keep their existing approved/ready/published filters and drop it.
-- A restricted account cannot publish a post or a story.

alter table public.posts drop constraint if exists posts_status_check;
alter table public.posts
  add constraint posts_status_check check (status in ('pending', 'approved', 'rejected', 'shadowbanned'));

alter table public.turismo_posts drop constraint if exists turismo_posts_status_check;
alter table public.turismo_posts
  add constraint turismo_posts_status_check
  check (status in ('draft', 'ready', 'approved', 'pending', 'rejected', 'shadowbanned'));

create or replace function public.enforce_post_publish_restriction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.author_id);
begin
  if v_uid is not null and public.trust_feature_restricted('post', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Publishing is restricted on this account.","hint":"trust_restricted_post"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_post_publish_restriction() from public, anon, authenticated;

drop trigger if exists enforce_post_publish_restriction on public.posts;
create trigger enforce_post_publish_restriction
  before insert on public.posts
  for each row execute function public.enforce_post_publish_restriction();

create or replace function public.enforce_story_publish_restriction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.user_id);
begin
  if v_uid is not null and public.trust_feature_restricted('post', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Publishing is restricted on this account.","hint":"trust_restricted_post"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_story_publish_restriction() from public, anon, authenticated;

drop trigger if exists enforce_story_publish_restriction on public.turismo_posts;
create trigger enforce_story_publish_restriction
  before insert on public.turismo_posts
  for each row execute function public.enforce_story_publish_restriction();

create or replace function public.trust_shadowban_content(p_content_type text, p_content_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not (
    coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
    or coalesce(public.is_admin(), false)
    or coalesce(public.worker_has_permission('reports'), false)
  ) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Forbidden.","hint":"trust_staff_forbidden"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  if p_content_type not in ('post', 'story', 'short') or p_content_id is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Choose content to limit.","hint":"shadowban_target"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if v_reason is null then
    v_reason := 'shadowban';
  end if;

  if p_content_type = 'post' then
    update public.posts
       set status = 'shadowbanned',
           moderation_note = left(v_reason, 500)
     where id = p_content_id
       and status = 'approved';
  elsif p_content_type = 'story' then
    update public.turismo_posts
       set status = 'shadowbanned'
     where id = p_content_id
       and status in ('ready', 'approved');
  else
    -- A published Short must leave published: shorts_published_requires_media
    -- requires an approved, published row to keep its media. moderation_pending
    -- hides it from public reads. The author still reads their own row.
    update public.shorts
       set moderation_status = 'under_review',
           status = case when status = 'published' then 'moderation_pending' else status end,
           moderation_reason = left(v_reason, 500),
           moderated_at = now()
     where id = p_content_id
       and moderation_status = 'approved'
       and deleted_at is null;
  end if;

  if not found then
    return jsonb_build_object('ok', false);
  end if;

  insert into public.moderation_actions (user_id, target_type, target_id, action, reason, points, created_by)
  select author_id, p_content_type, p_content_id, 'shadowban', left(v_reason, 1000), 0, auth.uid()
    from (
      select coalesce(p.author_id, tp.user_id, s.author_user_id) as author_id
        from (select 1) x
        left join public.posts p on p_content_type = 'post' and p.id = p_content_id
        left join public.turismo_posts tp on p_content_type = 'story' and tp.id = p_content_id
        left join public.shorts s on p_content_type = 'short' and s.id = p_content_id
    ) found
   where author_id is not null;

  return jsonb_build_object('ok', true, 'reach', 0.1);
end;
$$;

revoke all on function public.trust_shadowban_content(text, uuid, text) from public, anon;
grant execute on function public.trust_shadowban_content(text, uuid, text) to authenticated, service_role;

create or replace function public.profile_stories_page(
  p_user_id uuid,
  p_limit integer default 12
)
returns table (
  id uuid,
  user_id uuid,
  media_url text,
  media_type text,
  created_at timestamptz,
  expires_at timestamptz,
  description text
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 24);
  v_viewer uuid := (select auth.uid());
begin
  if p_user_id is null then
    return;
  end if;
  if v_viewer is not null
     and v_viewer <> p_user_id
     and public.users_are_blocked(v_viewer, p_user_id) then
    return;
  end if;

  return query
  select
    tp.id,
    tp.user_id,
    tp.media_url,
    tp.media_type,
    tp.created_at,
    tp.expires_at,
    tp.description
  from public.turismo_posts tp
  where tp.user_id = p_user_id
    and (
      tp.status in ('ready', 'approved')
      or (v_viewer = p_user_id and tp.status = 'shadowbanned')
    )
    and tp.created_at is not null
    and (tp.expires_at is null or tp.expires_at > now())
  order by tp.created_at desc, tp.id desc
  limit v_limit;
end;
$$;
