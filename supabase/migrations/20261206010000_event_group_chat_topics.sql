-- Event group chat via existing group topics (no second chat stack).
-- One community_groups row per event (event_id UNIQUE, ON DELETE CASCADE).
-- One group_topics row named after the event title; confirmed participants
-- (inscrito/presente) become group_members. Deleted when the event is deleted.
-- Excluded from feed_group_topics discovery. Listed for the inbox via event_my_chats().

alter table public.community_groups
  add column if not exists event_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'community_groups_event_id_fkey'
  ) then
    alter table public.community_groups
      add constraint community_groups_event_id_fkey
      foreign key (event_id) references public.events(id) on delete cascade;
  end if;
end $$;

create unique index if not exists community_groups_event_id_uidx
  on public.community_groups (event_id)
  where event_id is not null;

comment on column public.community_groups.event_id is
  'When set, this group is the event meetup chat shell; cascading delete removes topics and messages.';

-- ---------------------------------------------------------------------------
-- Membership cap: event meetup groups do not count toward the 20-group limit.
-- ---------------------------------------------------------------------------
create or replace function public.check_group_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  group_count integer;
  is_event_group boolean;
begin
  select exists (
    select 1 from public.community_groups g
    where g.id = new.group_id and g.event_id is not null
  ) into is_event_group;
  if is_event_group then
    return new;
  end if;

  select count(*) into group_count
  from public.group_members gm
  join public.community_groups g on g.id = gm.group_id
  where gm.user_id = new.user_id
    and g.event_id is null;

  if group_count >= 20 then
    raise exception 'Você atingiu o limite máximo de 20 grupos. Saia de algum grupo para entrar em um novo.';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ensure group + topic for an event; sync caller's membership when confirmed.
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

  -- Caller must be organizer or a confirmed participant.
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

  select g.id into v_group_id
  from public.community_groups g
  where g.event_id = p_event_id
  limit 1;

  if v_group_id is null then
    insert into public.community_groups (
      name, description, created_by, event_id, category, color, member_count, members_count
    ) values (
      v_title,
      left(coalesce(nullif(btrim(v_event.description), ''), ''), 500),
      v_event.organizer_id,
      p_event_id,
      'event',
      '#1d9bf0',
      0,
      0
    )
    returning id into v_group_id;
  end if;

  select t.id into v_topic_id
  from public.group_topics t
  where t.group_id = v_group_id
    and t.deleted_at is null
  order by t.created_at asc nulls last
  limit 1;

  if v_topic_id is null then
    insert into public.group_topics (group_id, name, color, created_by, expires_at)
    values (v_group_id, v_title, '#1d9bf0', v_event.organizer_id, v_expires)
    returning id into v_topic_id;
  else
    -- Keep the theme name aligned with the event title.
    update public.group_topics
       set name = v_title,
           expires_at = greatest(expires_at, v_expires)
     where id = v_topic_id
       and (name is distinct from v_title or expires_at < v_expires);
  end if;

  -- Organizer always a member.
  insert into public.group_members (group_id, user_id, role)
  values (v_group_id, v_event.organizer_id, 'admin')
  on conflict (group_id, user_id) do nothing;

  -- Caller (if confirmed participant / organizer).
  insert into public.group_members (group_id, user_id, role)
  values (v_group_id, v_uid, case when v_uid = v_event.organizer_id then 'admin' else 'member' end)
  on conflict (group_id, user_id) do nothing;

  return jsonb_build_object(
    'group_id', v_group_id,
    'topic_id', v_topic_id,
    'event_id', p_event_id,
    'name', v_title,
    'path', '/chat-group/' || v_group_id::text || '?topic=' || v_topic_id::text
  );
end;
$$;

comment on function public.event_ensure_group_chat(uuid) is
  'Creates or returns the event meetup group + topic (title = event title) and joins the confirmed caller.';

revoke all on function public.event_ensure_group_chat(uuid) from public, anon;
grant execute on function public.event_ensure_group_chat(uuid) to authenticated;

-- Sync membership when participation becomes confirmed / cancelled.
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
begin
  if tg_op = 'UPDATE'
     and new.status = 'cancelou'
     and old.status in ('inscrito', 'presente') then
    select g.id into v_group_id
    from public.community_groups g
    where g.event_id = new.event_id
    limit 1;
    if v_group_id is not null then
      delete from public.group_members
      where group_id = v_group_id and user_id = new.user_id;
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

  select g.id into v_group_id
  from public.community_groups g
  where g.event_id = new.event_id
  limit 1;

  if v_group_id is null then
    insert into public.community_groups (
      name, description, created_by, event_id, category, color, member_count, members_count
    ) values (
      v_title,
      left(coalesce(nullif(btrim(v_event.description), ''), ''), 500),
      v_event.organizer_id,
      new.event_id,
      'event',
      '#1d9bf0',
      0,
      0
    )
    returning id into v_group_id;

    insert into public.group_members (group_id, user_id, role)
    values (v_group_id, v_event.organizer_id, 'admin')
    on conflict (group_id, user_id) do nothing;
  end if;

  select t.id into v_topic_id
  from public.group_topics t
  where t.group_id = v_group_id and t.deleted_at is null
  order by t.created_at asc nulls last
  limit 1;

  if v_topic_id is null then
    insert into public.group_topics (group_id, name, color, created_by, expires_at)
    values (v_group_id, v_title, '#1d9bf0', v_event.organizer_id, v_expires);
  end if;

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
-- Inbox: only event topics the viewer participates in (confirmed).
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
      g.id as group_id,
      t.id as topic_id,
      '/chat-group/' || g.id::text || '?topic=' || t.id::text as path,
      left(coalesce(nullif(btrim(lm.text), ''), nullif(btrim(lm.body), ''), ''), 240) as last_message,
      lm.created_at as last_message_at
    from public.community_groups g
    join public.events e on e.id = g.event_id
    join public.group_topics t
      on t.group_id = g.id
     and t.deleted_at is null
    join public.group_members gm
      on gm.group_id = g.id
     and gm.user_id = v_uid
    left join lateral (
      select m.text, m.body, m.created_at
      from public.messages m
      where m.topic_id = t.id
      order by m.created_at desc nulls last
      limit 1
    ) lm on true
    where g.event_id is not null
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
  'Event meetup topics for the Messages inbox: only themes the viewer is confirmed into.';

revoke all on function public.event_my_chats() from public, anon;
grant execute on function public.event_my_chats() to authenticated;

-- ---------------------------------------------------------------------------
-- Discovery: never surface event meetup topics on Home.
-- (Recreate feed_group_topics from 20261204172000 + event_id filter.)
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
        and g.event_id is null
    ) s
    order by s.score desc, s.created_at desc nulls last, s.id
    limit v_limit
  ) q;

  return jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
end;
$$;

comment on function public.feed_group_topics(integer) is
  'Ranked live group topics for the Home Feed (excludes event meetup topics).';

revoke all on function public.feed_group_topics(integer) from public, anon;
grant execute on function public.feed_group_topics(integer) to authenticated;

notify pgrst, 'reload schema';
