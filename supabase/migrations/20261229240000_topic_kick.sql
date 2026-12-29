-- The topic owner may exclude a member from that topic. The member stays in the group.
-- Never edit 20261009260000 or 20261222170000.

create table if not exists public.topic_exclusions (
  topic_id uuid not null references public.group_topics(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  excluded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (topic_id, user_id)
);

alter table public.topic_exclusions enable row level security;

revoke all on public.topic_exclusions from public, anon, authenticated;
grant select on public.topic_exclusions to authenticated;
grant all on public.topic_exclusions to service_role;

drop policy if exists topic_exclusions_select_own on public.topic_exclusions;
create policy topic_exclusions_select_own on public.topic_exclusions
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.topic_member_excluded(p_topic_id uuid, p_user_id uuid)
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
        from public.topic_exclusions e
       where e.topic_id = p_topic_id
         and e.user_id = p_user_id
    )
  end;
$$;

revoke all on function public.topic_member_excluded(uuid, uuid) from public, anon;
grant execute on function public.topic_member_excluded(uuid, uuid) to authenticated, service_role;

create or replace function public.topic_set_exclusion(p_topic_id uuid, p_user_id uuid, p_excluded boolean)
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
  if v_owner is null and not exists (select 1 from public.group_topics t where t.id = p_topic_id) then
    raise sqlstate 'PGRST' using
      message = '{"code":"404","message":"No such topic.","hint":"topic_missing"}',
      detail  = '{"status":404,"headers":{}}';
  end if;
  if v_owner is distinct from v_uid and not coalesce(public.is_admin(), false) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Only the topic owner can remove someone from this topic.","hint":"topic_owner_required"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  if p_user_id is null or p_user_id = v_uid or p_user_id = v_owner then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"The topic owner stays in the topic.","hint":"topic_owner_stays"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if p_excluded then
    insert into public.topic_exclusions (topic_id, user_id, excluded_by)
    values (p_topic_id, p_user_id, v_uid)
    on conflict (topic_id, user_id) do nothing;
  else
    delete from public.topic_exclusions
     where topic_id = p_topic_id and user_id = p_user_id;
  end if;
  return jsonb_build_object('ok', true, 'excluded', p_excluded);
end;
$$;

revoke all on function public.topic_set_exclusion(uuid, uuid, boolean) from public, anon;
grant execute on function public.topic_set_exclusion(uuid, uuid, boolean) to authenticated, service_role;

create or replace function public.enforce_topic_exclusion()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.topic_id is not null
     and public.topic_member_excluded(new.topic_id, coalesce(new.sender_id, auth.uid())) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"You were removed from this topic.","hint":"topic_excluded"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_topic_exclusion() from public, anon, authenticated;

drop trigger if exists enforce_topic_exclusion on public.messages;
create trigger enforce_topic_exclusion
  before insert on public.messages
  for each row execute function public.enforce_topic_exclusion();
