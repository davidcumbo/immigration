-- The topic owner may exclude a member from that topic. The member stays in the group
-- and loses that topic: they cannot read it or write in it.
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

-- A removed member does not see the topic or its messages. Mute is a different
-- table and leaves reading in place.
alter table public.messages enable row level security;
alter table public.group_topics enable row level security;

drop policy if exists messages_select_topic_not_excluded on public.messages;
create policy messages_select_topic_not_excluded on public.messages
  as restrictive
  for select
  to authenticated
  using (
    topic_id is null
    or not public.topic_member_excluded(topic_id, (select auth.uid()))
    or (select public.is_admin())
  );

drop policy if exists group_topics_select_not_excluded on public.group_topics;
create policy group_topics_select_not_excluded on public.group_topics
  as restrictive
  for select
  to authenticated
  using (
    not public.topic_member_excluded(id, (select auth.uid()))
    or (select public.is_admin())
  );

-- The hub catch-up page is shared by every member, so this read is identical for
-- the room. The history route then drops topics the caller cannot see.
-- service_role only: a member must not call it and skip the exclusion.
create or replace function public.chat_group_messages_room(
  p_group_id uuid, p_after bigint, p_until bigint default null, p_limit integer default 50)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  return query
  select case when coalesce(m.is_anonymous, false)
              then to_jsonb(m) - 'sender_id' - 'user_id' - 'text_search'
              else to_jsonb(m) - 'text_search' end
    from public.messages m
   where (m.group_id = p_group_id
          or (m.group_id is null and m.topic_id in (
                select gt.id from public.group_topics gt where gt.group_id = p_group_id)))
     and m.sequence is not null
     and m.sequence > coalesce(p_after, 0)
     and (p_until is null or m.sequence <= p_until)
   order by m.sequence desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

revoke all on function public.chat_group_messages_room(uuid, bigint, bigint, integer) from public, anon, authenticated;
grant execute on function public.chat_group_messages_room(uuid, bigint, bigint, integer) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'topic_exclusions'
     ) then
    alter publication supabase_realtime add table public.topic_exclusions;
  end if;
end $$;
