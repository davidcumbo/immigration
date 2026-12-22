-- C3: AI comment verdicts enforce. flagged hides the comment; flagged and
-- review_required open a moderation_queue row. Never deletes. Safe stays log-only.

alter table public.comments
  add column if not exists hidden_at timestamptz;

comment on column public.comments.hidden_at is
  'Set by moderation_ai_enforce when the AI verdict is flagged. Hidden from every member except staff.';

-- Shared story-comment cache is the same payload for every viewer, so a hidden
-- comment must drop for everyone — including the author — until staff restore it.
drop policy if exists comments_hidden_select on public.comments;
create policy comments_hidden_select on public.comments
  as restrictive
  for select
  to authenticated
  using (
    hidden_at is null
    or coalesce((select public.is_admin()), false)
    or coalesce((select public.worker_has_permission('reports')), false)
  );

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
    and c.hidden_at is null
    and exists (
      select 1
      from public.turismo_posts tp
      where tp.id = p_story_id
        and tp.status = 'approved'
        and (tp.expires_at is null or tp.expires_at > now())
    )
  order by c.created_at asc;
$$;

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

  -- Certain AI flag hides the comment. review_required waits for a human and stays visible.
  if p_verdict = 'flagged' and p_content_type = 'comment' then
    update public.comments
       set hidden_at = coalesce(hidden_at, now())
     where id = p_content_id;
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

  return jsonb_build_object('hidden', v_hidden, 'queued', v_queued);
end;
$$;

revoke all on function public.moderation_ai_enforce(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.moderation_ai_enforce(text, uuid, text, text) to service_role;

comment on function public.moderation_ai_enforce(text, uuid, text, text) is
  'Social Worker: hide a flagged comment and enqueue flagged/review_required for staff. Idempotent per open queue row.';
