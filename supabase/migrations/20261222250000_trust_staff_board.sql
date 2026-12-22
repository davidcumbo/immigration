-- Staff read of the moderation queue and pending appeals, and a decision on one appeal.

create or replace function public.trust_staff_allowed()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.is_admin(), false)
      or coalesce(public.worker_has_permission('reports'), false);
$$;

revoke all on function public.trust_staff_allowed() from public, anon;
grant execute on function public.trust_staff_allowed() to authenticated, service_role;

create or replace function public.trust_staff_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.trust_staff_allowed() then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Forbidden.","hint":"trust_staff_forbidden"}',
      detail  = '{"status":403,"headers":{}}';
  end if;

  return jsonb_build_object(
    'queue', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id,
        'content_type', q.content_type,
        'content_id', q.content_id,
        'reason', q.reason,
        'status', q.status,
        'created_at', q.created_at
      ) order by q.created_at desc)
      from (
        select * from public.moderation_queue
         where status in ('pending', 'assigned')
         order by created_at desc
         limit 50
      ) q
    ), '[]'::jsonb),
    'appeals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', a.user_id,
        'reason', a.reason,
        'status', a.status,
        'created_at', a.created_at
      ) order by a.created_at desc)
      from (
        select * from public.trust_appeals
         where status = 'pending'
         order by created_at desc
         limit 50
      ) a
    ), '[]'::jsonb),
    'frozen_topics', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'group_id', t.group_id,
        'name', t.name,
        'frozen_at', t.frozen_at
      ) order by t.frozen_at desc)
      from (
        select id, group_id, name, frozen_at
          from public.group_topics
         where frozen_at is not null
           and deleted_at is null
         order by frozen_at desc
         limit 50
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.trust_staff_board() from public, anon;
grant execute on function public.trust_staff_board() to authenticated;

create or replace function public.trust_decide_appeal(p_user_id uuid, p_accept boolean, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.trust_staff_allowed() then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Forbidden.","hint":"trust_staff_forbidden"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  if p_user_id is null or p_accept is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Choose an appeal.","hint":"appeal_target"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"The note is too long.","hint":"appeal_note"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  update public.trust_appeals
     set status = case when p_accept then 'accepted' else 'rejected' end,
         decided_at = now(),
         decision_note = v_note
   where user_id = p_user_id
     and status = 'pending';
  if not found then
    raise sqlstate 'PGRST' using
      message = '{"code":"404","message":"No pending appeal.","hint":"appeal_missing"}',
      detail  = '{"status":404,"headers":{}}';
  end if;

  update public.moderation_queue
     set status = 'resolved'
   where content_type = 'appeal'
     and content_id = p_user_id
     and status in ('pending', 'assigned');

  -- Accepting the one appeal lifts the feature locks the member contested.
  -- A ban on the account itself stays with the existing ban tools.
  if p_accept then
    delete from public.restrictions
     where user_id = p_user_id
       and until > now();
  end if;

  insert into public.moderation_actions (user_id, target_type, target_id, action, reason, points, created_by)
  values (
    p_user_id,
    'account',
    p_user_id,
    case when p_accept then 'appeal_accepted' else 'appeal_rejected' end,
    coalesce(v_note, case when p_accept then 'appeal accepted' else 'appeal rejected' end),
    0,
    auth.uid()
  );

  return jsonb_build_object('ok', true, 'status', case when p_accept then 'accepted' else 'rejected' end);
end;
$$;

revoke all on function public.trust_decide_appeal(uuid, boolean, text) from public, anon;
grant execute on function public.trust_decide_appeal(uuid, boolean, text) to authenticated;
