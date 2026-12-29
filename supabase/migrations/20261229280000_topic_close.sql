-- The topic owner can close that topic. Members can still read it. Nobody writes until it is reopened.
-- Never edit 20261229250000.

alter table public.group_topics
  add column if not exists closed_at timestamptz;

create or replace function public.topic_is_closed(p_topic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.group_topics t
     where t.id = p_topic_id
       and t.closed_at is not null
       and t.deleted_at is null
  );
$$;

revoke all on function public.topic_is_closed(uuid) from public, anon;
grant execute on function public.topic_is_closed(uuid) to authenticated, service_role;

create or replace function public.topic_set_closed(p_topic_id uuid, p_closed boolean)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"401","message":"Sign in to manage this topic.","hint":"auth_required"}',
      detail  = '{"status":401,"headers":{}}';
  end if;
  if p_topic_id is null or p_closed is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"400","message":"Say whether the topic is closed.","hint":"topic_close_invalid"}',
      detail  = '{"status":400,"headers":{}}';
  end if;
  select t.created_by into v_owner
    from public.group_topics t
   where t.id = p_topic_id
     and t.deleted_at is null;
  if v_owner is null and not exists (
    select 1 from public.group_topics t where t.id = p_topic_id and t.deleted_at is null
  ) then
    raise sqlstate 'PGRST' using
      message = '{"code":"404","message":"No such topic.","hint":"topic_missing"}',
      detail  = '{"status":404,"headers":{}}';
  end if;
  if v_owner is distinct from v_uid and not coalesce(public.is_admin(), false) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Only the topic owner can close this topic.","hint":"topic_owner_required"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  update public.group_topics
     set closed_at = case when p_closed then coalesce(closed_at, now()) else null end
   where id = p_topic_id;
  return jsonb_build_object('ok', true, 'closed', p_closed);
end;
$$;

revoke all on function public.topic_set_closed(uuid, boolean) from public, anon;
grant execute on function public.topic_set_closed(uuid, boolean) to authenticated, service_role;

create or replace function public.enforce_topic_closed()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.topic_id is not null and public.topic_is_closed(new.topic_id) then
    raise sqlstate 'PGRST' using
      message = '{"code":"423","message":"This topic is closed.","hint":"topic_closed"}',
      detail  = '{"status":423,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_topic_closed() from public, anon, authenticated;

drop trigger if exists enforce_topic_closed on public.messages;
create trigger enforce_topic_closed
  before insert on public.messages
  for each row execute function public.enforce_topic_closed();
