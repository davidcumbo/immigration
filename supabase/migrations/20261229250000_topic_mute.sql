-- The topic owner may mute a member in that topic until the owner lifts it.
-- A mute is not a kick: the member stays able to read.
-- Never edit 20261229240000.

create table if not exists public.topic_mutes (
  topic_id uuid not null references public.group_topics(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  muted_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (topic_id, user_id)
);

alter table public.topic_mutes enable row level security;

revoke all on public.topic_mutes from public, anon, authenticated;
grant select on public.topic_mutes to authenticated;
grant all on public.topic_mutes to service_role;

drop policy if exists topic_mutes_select_own on public.topic_mutes;
create policy topic_mutes_select_own on public.topic_mutes
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.topic_member_muted(p_topic_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when p_user_id is distinct from (select auth.uid())
     and not coalesce(public.is_admin(), false)
     and not exists (
       select 1 from public.group_topics t
        where t.id = p_topic_id and t.created_by = (select auth.uid())
     )
    then false
    else exists (
      select 1
        from public.topic_mutes m
       where m.topic_id = p_topic_id
         and m.user_id = p_user_id
    )
  end;
$$;

revoke all on function public.topic_member_muted(uuid, uuid) from public, anon;
grant execute on function public.topic_member_muted(uuid, uuid) to authenticated, service_role;

create or replace function public.topic_muted_members(p_topic_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then
    return '{}';
  end if;
  select t.created_by into v_owner from public.group_topics t where t.id = p_topic_id;
  if v_owner is distinct from v_uid and not coalesce(public.is_admin(), false) then
    return '{}';
  end if;
  return coalesce((
    select array_agg(m.user_id order by m.created_at)
      from public.topic_mutes m
     where m.topic_id = p_topic_id
  ), '{}');
end;
$$;

revoke all on function public.topic_muted_members(uuid) from public, anon;
grant execute on function public.topic_muted_members(uuid) to authenticated, service_role;

create or replace function public.topic_set_mute(p_topic_id uuid, p_user_id uuid, p_muted boolean)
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
  select t.created_by into v_owner from public.group_topics t where t.id = p_topic_id;
  if not exists (select 1 from public.group_topics t where t.id = p_topic_id) then
    raise sqlstate 'PGRST' using
      message = '{"code":"404","message":"No such topic.","hint":"topic_missing"}',
      detail  = '{"status":404,"headers":{}}';
  end if;
  if v_owner is distinct from v_uid and not coalesce(public.is_admin(), false) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Only the topic owner can mute someone in this topic.","hint":"topic_owner_required"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  if p_user_id is null or p_user_id = v_uid or p_user_id = v_owner then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"The topic owner stays able to write.","hint":"topic_owner_stays"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if p_muted then
    insert into public.topic_mutes (topic_id, user_id, muted_by)
    values (p_topic_id, p_user_id, v_uid)
    on conflict (topic_id, user_id) do nothing;
  else
    delete from public.topic_mutes
     where topic_id = p_topic_id and user_id = p_user_id;
  end if;
  return jsonb_build_object('ok', true, 'muted', p_muted);
end;
$$;

revoke all on function public.topic_set_mute(uuid, uuid, boolean) from public, anon;
grant execute on function public.topic_set_mute(uuid, uuid, boolean) to authenticated, service_role;

create or replace function public.enforce_topic_mute()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.topic_id is not null
     and public.topic_member_muted(new.topic_id, coalesce(new.sender_id, auth.uid())) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"You are muted in this topic.","hint":"topic_muted"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_topic_mute() from public, anon, authenticated;

drop trigger if exists enforce_topic_mute on public.messages;
create trigger enforce_topic_mute
  before insert on public.messages
  for each row execute function public.enforce_topic_mute();
