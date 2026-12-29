-- A post that carries a link is queued for review, then the social Worker classifies it.
-- A certain flag limits the post. The author still sees it.
-- Never edit 20260908160000, 20261222120000 or 20261222260000.

alter table public.moderation_log drop constraint if exists moderation_log_content_type_check;
alter table public.moderation_log
  add constraint moderation_log_content_type_check
  check (content_type in ('comment', 'journey_comment', 'post'));

create or replace function public.queue_post_link_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_text text := coalesce(new.title, '') || ' ' || coalesce(new.content, '') || ' ' || coalesce(new.youtube_url, '');
begin
  if public.trust_text_has_link(v_text) or nullif(btrim(coalesce(new.youtube_url, '')), '') is not null then
    if not exists (
      select 1 from public.moderation_queue q
       where q.content_type = 'post'
         and q.content_id = new.id
         and q.status in ('pending', 'assigned')
    ) then
      insert into public.moderation_queue (content_type, content_id, reason, status)
      values ('post', new.id, 'post_link', 'pending');
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.queue_post_link_review() from public, anon, authenticated;

drop trigger if exists queue_post_link_review on public.posts;
create trigger queue_post_link_review
  after insert or update of title, content, youtube_url on public.posts
  for each row execute function public.queue_post_link_review();

create or replace function public.trust_pending_post_links(p_limit integer default 10)
returns table (id uuid, author_id uuid, body text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.id,
         p.author_id,
         left(coalesce(p.title, '') || ' ' || coalesce(p.content, '') || ' ' || coalesce(p.youtube_url, ''), 5000)
    from public.posts p
    join public.moderation_queue q
      on q.content_type = 'post'
     and q.content_id = p.id
     and q.reason = 'post_link'
     and q.status in ('pending', 'assigned')
   where not exists (
     select 1 from public.moderation_log l
      where l.target_id = p.id and l.content_type = 'post'
   )
   order by q.created_at
   limit greatest(1, least(coalesce(p_limit, 10), 20));
$$;

revoke all on function public.trust_pending_post_links(integer) from public, anon, authenticated;
grant execute on function public.trust_pending_post_links(integer) to service_role;

create or replace function public.moderation_ai_enforce(
  p_content_type text,
  p_content_id uuid,
  p_verdict text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_hidden boolean := false;
  v_queued boolean := false;
begin
  if p_content_type is null or p_content_id is null or p_verdict is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"400","message":"Invalid moderation payload.","hint":"moderation_ai_invalid"}',
      detail  = '{"status":400,"headers":{}}';
  end if;

  if p_verdict = 'safe' then
    return jsonb_build_object('hidden', false, 'queued', false);
  end if;

  if p_verdict not in ('flagged', 'review_required') then
    raise sqlstate 'PGRST' using
      message = '{"code":"400","message":"Invalid verdict.","hint":"moderation_ai_verdict"}',
      detail  = '{"status":400,"headers":{}}';
  end if;

  if v_reason is null then
    v_reason := 'ai_' || p_verdict;
  end if;
  if char_length(v_reason) > 500 then
    v_reason := left(v_reason, 500);
  end if;

  if p_verdict = 'flagged' and p_content_type = 'comment' then
    update public.comments
       set reach = 0.1,
           hidden_at = null
     where id = p_content_id;
    v_hidden := found;
  end if;

  if p_verdict = 'flagged' and p_content_type = 'post' then
    update public.posts
       set status = 'shadowbanned',
           moderation_note = left(v_reason, 500)
     where id = p_content_id
       and status in ('pending', 'approved');
    v_hidden := found;
  end if;

  if not exists (
    select 1
      from public.moderation_queue q
     where q.content_type = p_content_type
       and q.content_id = p_content_id
       and q.status in ('pending', 'assigned')
  ) then
    insert into public.moderation_queue (content_type, content_id, reason, status)
    values (p_content_type, p_content_id, v_reason, 'pending');
    v_queued := true;
  end if;

  return jsonb_build_object('hidden', v_hidden, 'queued', v_queued, 'reach', case when v_hidden then 0.1 else 1 end);
end;
$$;

revoke all on function public.moderation_ai_enforce(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.moderation_ai_enforce(text, uuid, text, text) to service_role;
