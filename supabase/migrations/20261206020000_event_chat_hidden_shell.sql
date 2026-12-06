-- One hidden shell group "CHAT DE EVENTO" (system_key = event_chat).
-- Every event gets a topic inside that shell (group_topics.event_id).
-- The shell never appears in community / Meus Grupos / Home discovery.
-- Topics are listed in the Messages inbox via event_my_chats().

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.community_groups
  add column if not exists system_key text;

alter table public.group_topics
  add column if not exists event_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'group_topics_event_id_fkey'
  ) then
    alter table public.group_topics
      add constraint group_topics_event_id_fkey
      foreign key (event_id) references public.events(id) on delete cascade;
  end if;
end $$;

create unique index if not exists community_groups_system_key_uidx
  on public.community_groups (system_key)
  where system_key is not null;

create unique index if not exists group_topics_event_id_uidx
  on public.group_topics (event_id)
  where event_id is not null;

comment on column public.community_groups.system_key is
  'Platform shell groups (e.g. event_chat). Hidden from discovery and member lists.';
comment on column public.group_topics.event_id is
  'When set, this topic is the meetup chat for that event; deleted with the event.';

-- ---------------------------------------------------------------------------
-- Ensure the hidden shell once.
-- ---------------------------------------------------------------------------
create or replace function public.event_chat_shell_id()
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_owner uuid;
begin
  select g.id into v_id
  from public.community_groups g
  where g.system_key = 'event_chat'
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  -- Prefer a platform staff profile as owner; fall back to any profile.
  select p.id into v_owner
  from public.profiles p
  where exists (
    select 1 from public.user_roles ur
    where ur.user_id = p.id and ur.role = 'admin'
  )
  order by p.created_at asc nulls last
  limit 1;
  if v_owner is null then
    select p.id into v_owner from public.profiles p order by p.created_at asc nulls last limit 1;
  end if;
  if v_owner is null then
    raise exception 'event chat shell requires a profile owner' using errcode = 'P0001';
  end if;

  insert into public.community_groups (
    name, description, created_by, system_key, category, color, member_count, members_count
  ) values (
    'CHAT DE EVENTO',
    'Shell oculto: um tema por evento. Nunca listado na comunidade.',
    v_owner,
    'event_chat',
    'event',
    '#1d9bf0',
    0,
    0
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.event_chat_shell_id() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Membership cap: shell group does not count.
-- ---------------------------------------------------------------------------
create or replace function public.check_group_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  group_count integer;
  is_shell boolean;
begin
  select exists (
    select 1 from public.community_groups g
    where g.id = new.group_id
      and (g.system_key = 'event_chat' or g.event_id is not null)
  ) into is_shell;
  if is_shell then
    return new;
  end if;

  select count(*) into group_count
  from public.group_members gm
  join public.community_groups g on g.id = gm.group_id
  where gm.user_id = new.user_id
    and g.system_key is distinct from 'event_chat'
    and g.event_id is null;

  if group_count >= 20 then
    raise exception 'Você atingiu o limite máximo de 20 grupos. Saia de algum grupo para entrar em um novo.';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migrate legacy per-event groups → shell topics.
-- ---------------------------------------------------------------------------
do $$
declare
  v_shell uuid;
  r record;
  v_topic uuid;
begin
  v_shell := public.event_chat_shell_id();

  for r in
    select g.id as group_id, g.event_id, g.name, g.created_by
    from public.community_groups g
    where g.event_id is not null
      and g.system_key is distinct from 'event_chat'
  loop
    select t.id into v_topic
    from public.group_topics t
    where t.group_id = r.group_id
      and t.deleted_at is null
    order by t.created_at asc nulls last
    limit 1;

    if v_topic is null then
      insert into public.group_topics (group_id, name, color, created_by, expires_at, event_id)
      values (
        v_shell,
        left(coalesce(nullif(btrim(r.name), ''), 'Evento'), 120),
        '#1d9bf0',
        coalesce(r.created_by, (select created_by from public.community_groups where id = v_shell)),
        now() + interval '365 days',
        r.event_id
      )
      returning id into v_topic;
    else
      update public.group_topics
         set group_id = v_shell,
             event_id = r.event_id,
             name = left(coalesce(nullif(btrim(r.name), ''), name, 'Evento'), 120)
       where id = v_topic;
    end if;

    -- Move any other topics from the legacy group onto the shell (mark deleted if no event).
    update public.group_topics
       set group_id = v_shell,
           deleted_at = coalesce(deleted_at, now())
     where group_id = r.group_id
       and id is distinct from v_topic;

    -- Memberships: re-home onto the shell.
    insert into public.group_members (group_id, user_id, role)
    select v_shell, gm.user_id, gm.role
    from public.group_members gm
    where gm.group_id = r.group_id
    on conflict (group_id, user_id) do nothing;

    delete from public.group_members where group_id = r.group_id;
    delete from public.community_groups where id = r.group_id;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Ensure topic on the hidden shell for one event.
-- ---------------------------------------------------------------------------
create or replace function public.event_ensure_group_chat(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event public.events%rowtype;
  v_group_id uuid;
  v_topic_id uuid;
  v_title text;
  v_expires timestamptz;
  v_ok boolean := false;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_event_id is null then
    raise exception 'event required' using errcode = '22023';
  end if;

  select * into v_event from public.events where id = p_event_id for update;
  if not found then
    raise exception 'event not found' using errcode = 'P0002';
  end if;

  if v_event.organizer_id = v_uid then
    v_ok := true;
  else
    select exists (
      select 1 from public.event_participants ep
      where ep.event_id = p_event_id
        and ep.user_id = v_uid
        and ep.status in ('inscrito', 'presente')
    ) into v_ok;
  end if;
  if not v_ok then
    raise exception 'not a confirmed participant' using errcode = '42501';
  end if;

  v_title := left(nullif(btrim(v_event.title), ''), 120);
  if v_title is null then
    v_title := 'Evento';
  end if;
  v_expires := greatest(
    coalesce((v_event.event_date::timestamp + coalesce(v_event.end_time, v_event.start_time, time '23:59')) at time zone 'UTC', now()),
    now()
  ) + interval '365 days';

  v_group_id := public.event_chat_shell_id();

  select t.id into v_topic_id
  from public.group_topics t
  where t.event_id = p_event_id
    and t.deleted_at is null
  limit 1;

  if v_topic_id is null then
    insert into public.group_topics (group_id, name, color, created_by, expires_at, event_id)
    values (v_group_id, v_title, '#1d9bf0', v_event.organizer_id, v_expires, p_event_id)
    returning id into v_topic_id;
  else
    update public.group_topics
       set name = v_title,
           group_id = v_group_id,
           expires_at = greatest(expires_at, v_expires)
     where id = v_topic_id
       and (
         name is distinct from v_title
         or group_id is distinct from v_group_id
         or expires_at < v_expires
       );
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v_group_id, v_event.organizer_id, 'admin')
  on conflict (group_id, user_id) do nothing;

  insert into public.group_members (group_id, user_id, role)
  values (v_group_id, v_uid, case when v_uid = v_event.organizer_id then 'admin' else 'member' end)
  on conflict (group_id, user_id) do nothing;

  return jsonb_build_object(
    'group_id', v_group_id,
    'topic_id', v_topic_id,
    'event_id', p_event_id,
    'name', v_title,
    'path', '/chat-group/' || v_group_id::text || '?topic=' || v_topic_id::text,
    'shell', true
  );
end;
$$;

comment on function public.event_ensure_group_chat(uuid) is
  'Ensures a topic named after the event inside the hidden CHAT DE EVENTO shell and joins the confirmed caller.';

revoke all on function public.event_ensure_group_chat(uuid) from public, anon;
grant execute on function public.event_ensure_group_chat(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Sync membership / topic when participation changes.
-- ---------------------------------------------------------------------------
create or replace function public.event_participant_chat_sync()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_group_id uuid;
  v_topic_id uuid;
  v_title text;
  v_event public.events%rowtype;
  v_expires timestamptz;
  v_other boolean;
begin
  if tg_op = 'UPDATE'
     and new.status = 'cancelou'
     and old.status in ('inscrito', 'presente') then
    -- Keep shell membership if the member still has another live event topic.
    select exists (
      select 1
      from public.event_participants ep
      join public.group_topics t on t.event_id = ep.event_id and t.deleted_at is null
      where ep.user_id = new.user_id
        and ep.status in ('inscrito', 'presente')
        and ep.event_id is distinct from new.event_id
    ) into v_other;
    if not v_other then
      select g.id into v_group_id
      from public.community_groups g
      where g.system_key = 'event_chat'
      limit 1;
      if v_group_id is not null then
        delete from public.group_members
        where group_id = v_group_id and user_id = new.user_id;
      end if;
    end if;
    return new;
  end if;

  if new.status not in ('inscrito', 'presente') then
    return new;
  end if;

  select * into v_event from public.events where id = new.event_id;
  if not found then
    return new;
  end if;

  v_title := left(nullif(btrim(v_event.title), ''), 120);
  if v_title is null then
    v_title := 'Evento';
  end if;
  v_expires := greatest(
    coalesce((v_event.event_date::timestamp + coalesce(v_event.end_time, v_event.start_time, time '23:59')) at time zone 'UTC', now()),
    now()
  ) + interval '365 days';

  v_group_id := public.event_chat_shell_id();

  select t.id into v_topic_id
  from public.group_topics t
  where t.event_id = new.event_id
    and t.deleted_at is null
  limit 1;

  if v_topic_id is null then
    insert into public.group_topics (group_id, name, color, created_by, expires_at, event_id)
    values (v_group_id, v_title, '#1d9bf0', v_event.organizer_id, v_expires, new.event_id);
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v_group_id, v_event.organizer_id, 'admin')
  on conflict (group_id, user_id) do nothing;

  insert into public.group_members (group_id, user_id, role)
  values (v_group_id, new.user_id, 'member')
  on conflict (group_id, user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists tr_event_participant_chat_sync on public.event_participants;
create trigger tr_event_participant_chat_sync
after insert or update of status on public.event_participants
for each row
execute function public.event_participant_chat_sync();

-- ---------------------------------------------------------------------------
-- Inbox: only event topics the viewer participates in.
-- ---------------------------------------------------------------------------
create or replace function public.event_my_chats()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_items jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('items', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(row_to_json(q)::jsonb order by q.last_message_at desc nulls last, q.event_id), '[]'::jsonb)
    into v_items
  from (
    select
      e.id as event_id,
      left(trim(e.title), 120) as title,
      t.group_id as group_id,
      t.id as topic_id,
      '/chat-group/' || t.group_id::text || '?topic=' || t.id::text as path,
      left(coalesce(nullif(btrim(lm.text), ''), nullif(btrim(lm.body), ''), ''), 240) as last_message,
      lm.created_at as last_message_at
    from public.group_topics t
    join public.events e on e.id = t.event_id
    join public.community_groups g on g.id = t.group_id and g.system_key = 'event_chat'
    join public.group_members gm
      on gm.group_id = t.group_id
     and gm.user_id = v_uid
    left join lateral (
      select m.text, m.body, m.created_at
      from public.messages m
      where m.topic_id = t.id
      order by m.created_at desc nulls last
      limit 1
    ) lm on true
    where t.deleted_at is null
      and t.event_id is not null
      and (
        e.organizer_id = v_uid
        or exists (
          select 1 from public.event_participants ep
          where ep.event_id = e.id
            and ep.user_id = v_uid
            and ep.status in ('inscrito', 'presente')
        )
      )
  ) q;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

comment on function public.event_my_chats() is
  'Event meetup topics for the Messages inbox (hidden CHAT DE EVENTO shell).';

revoke all on function public.event_my_chats() from public, anon;
grant execute on function public.event_my_chats() to authenticated;

-- ---------------------------------------------------------------------------
-- Discovery: never surface event topics or the shell group.
-- ---------------------------------------------------------------------------
create or replace function public.feed_group_topics(p_limit integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 24);
  v_origin text;
  v_here text;
  v_dest text;
  v_items jsonb;
  v_viral_max numeric := 420;
  v_viral_cap integer := 30;
begin
  if v_uid is null then
    return jsonb_build_object('items', '[]'::jsonb);
  end if;

  select p.origin_country_code, p.country_code, p.destination_country_code
    into v_origin, v_here, v_dest
  from public.profiles p
  where p.id = v_uid;

  select coalesce(jsonb_agg(row_to_json(q)::jsonb), '[]'::jsonb)
    into v_items
  from (
    select
      s.id,
      s.name,
      s.color,
      s.group_id,
      s.group_name,
      s.group_banner_url,
      s.group_flag,
      s.expires_at,
      s.created_at,
      s.is_member,
      s.message_count,
      s.viral,
      s.participant_avatars,
      s.participant_count
    from (
      select
        t.id,
        left(trim(t.name), 120) as name,
        case
          when t.color ~ '^#[0-9A-Fa-f]{6}$' then lower(t.color)
          else '#000000'
        end as color,
        t.group_id,
        left(coalesce(nullif(trim(g.name), ''), ''), 120) as group_name,
        left(coalesce(nullif(btrim(g.banner_url), ''), ''), 2048) as group_banner_url,
        left(coalesce(nullif(btrim(g.flag), ''), ''), 32) as group_flag,
        t.expires_at,
        t.created_at,
        exists (
          select 1
          from public.group_members gm
          where gm.group_id = t.group_id
            and gm.user_id = v_uid
        ) as is_member,
        coalesce(mc.message_count, 0)::integer as message_count,
        (coalesce(mc.message_count, 0) < v_viral_cap) as viral,
        coalesce(faces.avatars, '[]'::jsonb) as participant_avatars,
        coalesce(faces.face_count, 0)::integer as participant_count,
        (
          case when exists (
            select 1 from public.group_members gm
            where gm.group_id = t.group_id and gm.user_id = v_uid
          ) then 1000 else 0 end
          + case when v_origin is not null and g.origin_country_code = v_origin then 120 else 0 end
          + case when v_here is not null and g.host_country_code = v_here then 100 else 0 end
          + case when v_dest is not null and g.host_country_code = v_dest then 140 else 0 end
          + least(80, coalesce(g.members_count, g.member_count, 0) / 25)
          + greatest(
              0,
              48 - floor(extract(epoch from (now() - coalesce(t.created_at, now()))) / 3600)::integer
            )
          + greatest(
              0,
              round(
                v_viral_max
                - (coalesce(mc.message_count, 0)::numeric * (v_viral_max / v_viral_cap))
              )
            )
          + least(60, coalesce(faces.face_count, 0) * 20)
        )::numeric as score
      from public.group_topics t
      join public.community_groups g on g.id = t.group_id
      left join lateral (
        select count(*)::bigint as message_count
        from public.messages m
        where m.topic_id = t.id
      ) mc on true
      left join lateral (
        select
          coalesce(jsonb_agg(sub.url order by sub.rank, sub.full_name, sub.id), '[]'::jsonb) as avatars,
          count(*)::integer as face_count
        from (
          select
            nullif(btrim(p.avatar_url), '') as url,
            p.full_name,
            p.id,
            case
              when exists (
                select 1 from public.messages m
                where m.topic_id = t.id and m.user_id = p.id
              ) then 0
              else 1
            end as rank
          from public.profiles p
          where p.id <> v_uid
            and nullif(btrim(p.avatar_url), '') is not null
            and not public.users_are_blocked(v_uid, p.id)
            and exists (
              select 1 from public.user_follows uf
              where uf.follower_id = v_uid and uf.followed_id = p.id
            )
            and exists (
              select 1 from public.user_follows uf
              where uf.follower_id = p.id and uf.followed_id = v_uid
            )
            and (
              exists (
                select 1 from public.messages m
                where m.topic_id = t.id and m.user_id = p.id
              )
              or exists (
                select 1 from public.group_members gm
                where gm.group_id = t.group_id and gm.user_id = p.id
              )
            )
          order by rank, p.full_name nulls last, p.id
          limit 3
        ) sub
        where sub.url is not null
      ) faces on true
      where t.deleted_at is null
        and t.expires_at > now()
        and length(trim(t.name)) > 0
        and t.event_id is null
        and g.system_key is null
        and g.event_id is null
    ) s
    order by s.score desc, s.created_at desc nulls last, s.id
    limit v_limit
  ) q;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

comment on function public.feed_group_topics(integer) is
  'Ranked live group topics for the Home Feed (excludes event meetup shell/topics).';

revoke all on function public.feed_group_topics(integer) from public, anon;
grant execute on function public.feed_group_topics(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Event topics: only that event's confirmed participants (and organizer) may
-- see or write messages — shared shell membership must not open every meetup.
-- ---------------------------------------------------------------------------
create or replace function public.event_topic_participant_ok(p_topic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.group_topics t
    join public.events e on e.id = t.event_id
    where t.id = p_topic_id
      and t.event_id is not null
      and t.deleted_at is null
      and (
        e.organizer_id = (select auth.uid())
        or exists (
          select 1 from public.event_participants ep
          where ep.event_id = e.id
            and ep.user_id = (select auth.uid())
            and ep.status in ('inscrito', 'presente')
        )
      )
  );
$$;

revoke all on function public.event_topic_participant_ok(uuid) from public, anon;
grant execute on function public.event_topic_participant_ok(uuid) to authenticated;

drop policy if exists messages_event_topic_participants on public.messages;
create policy messages_event_topic_participants on public.messages
  as restrictive
  for all
  to authenticated
  using (
    topic_id is null
    or not exists (
      select 1 from public.group_topics t
      where t.id = messages.topic_id and t.event_id is not null
    )
    or public.event_topic_participant_ok(topic_id)
    or (select public.is_admin())
  )
  with check (
    topic_id is null
    or not exists (
      select 1 from public.group_topics t
      where t.id = messages.topic_id and t.event_id is not null
    )
    or public.event_topic_participant_ok(topic_id)
    or (select public.is_admin())
  );

drop policy if exists group_topics_event_participants on public.group_topics;
create policy group_topics_event_participants on public.group_topics
  as restrictive
  for select
  to authenticated
  using (
    event_id is null
    or public.event_topic_participant_ok(id)
    or (select public.is_admin())
  );

-- Hide the shell group from ordinary community discovery reads.
drop policy if exists community_groups_hide_system_shells on public.community_groups;
create policy community_groups_hide_system_shells on public.community_groups
  as restrictive
  for select
  to authenticated
  using (
    system_key is null
    or (select public.is_admin())
    or exists (
      select 1 from public.group_members gm
      where gm.group_id = community_groups.id
        and gm.user_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';
