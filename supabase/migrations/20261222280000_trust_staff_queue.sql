-- After a staff member limits a post, story, or Short, the matching queue row is closed.
-- Numbered after 20261222270000 so this replacement is the one that remains.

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
    -- A published Short must stay approved (shorts_published_requires_media).
    -- The same review decision the moderation desk uses moves it to moderation_pending,
    -- which hides it from public reads. The author still reads their own row.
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

  update public.moderation_queue
     set status = 'resolved'
   where content_type = p_content_type
     and content_id = p_content_id
     and status in ('pending', 'assigned');

  return jsonb_build_object('ok', true, 'reach', 0.1);
end;
$$;

revoke all on function public.trust_shadowban_content(text, uuid, text) from public, anon;
grant execute on function public.trust_shadowban_content(text, uuid, text) to authenticated, service_role;
