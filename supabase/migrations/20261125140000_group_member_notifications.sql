-- A member can turn notices from one group off. The choice is their own row
-- (set_group_notifications). Mentions in that group skip them. Default stays on,
-- so existing members keep the notices they already receive.

alter table public.group_members
  add column if not exists notifications boolean not null default true;

comment on column public.group_members.notifications is
  'Whether this member wants notices from this group. A mention skips a member who turned them off.';

create or replace function public.set_group_notifications(p_group_id uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_on boolean := coalesce(p_on, true);
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_group_id is null then
    raise exception 'Invalid group' using errcode = '22023';
  end if;
  update public.group_members
     set notifications = v_on
   where group_id = p_group_id
     and user_id = v_uid;
  if not found then
    raise exception 'Not a member' using errcode = '42501';
  end if;
  return v_on;
end;
$$;

revoke all on function public.set_group_notifications(uuid, boolean) from public, anon;
grant execute on function public.set_group_notifications(uuid, boolean) to authenticated;

comment on function public.set_group_notifications(uuid, boolean) is
  'Turns notices from one group on or off for the signed-in member. Only their own membership row changes.';

-- Same mention rules as 20261120110000, plus the member's own switch.
create or replace function public.register_message_mentions(
  p_message_id uuid,
  p_mentioned_ids uuid[],
  p_link_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_sender uuid;
  v_group uuid;
  v_topic uuid;
  v_anonymous boolean;
  v_ids uuid[];
  v_allowed uuid[];
  v_name text;
  v_path text;
  v_id uuid;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_message_id is null then
    raise exception 'Invalid message' using errcode = '22023';
  end if;

  if p_link_path is null or btrim(p_link_path) = '' then
    v_path := null;
  elsif p_link_path ~ '^/[^[:space:]]{0,200}$' and p_link_path !~* '://' then
    v_path := p_link_path;
  else
    raise exception 'Invalid link' using errcode = '22023';
  end if;

  select m.sender_id, m.group_id, m.topic_id, coalesce(m.is_anonymous, false)
    into v_sender, v_group, v_topic, v_anonymous
    from public.messages m
   where m.id = p_message_id;

  if v_sender is null then
    raise exception 'Message not found' using errcode = 'P0002';
  end if;
  if v_sender <> v_uid then
    raise exception 'Not the author' using errcode = '42501';
  end if;
  if v_anonymous then
    return jsonb_build_object('ok', true, 'registered', 0);
  end if;
  if v_group is null then
    return jsonb_build_object('ok', true, 'registered', 0);
  end if;

  select coalesce(array_agg(x), array[]::uuid[])
    into v_ids
    from (
      select distinct u as x
        from unnest(coalesce(p_mentioned_ids, array[]::uuid[])) as u
       where u is not null and u <> v_uid
       limit 5
    ) s;

  if v_ids is null or cardinality(v_ids) = 0 then
    return jsonb_build_object('ok', true, 'registered', 0);
  end if;

  select coalesce(array_agg(p.id), array[]::uuid[])
    into v_allowed
    from public.profiles p
   where p.id = any (v_ids)
     and not coalesce(p.is_banned, false)
     and coalesce(p.status, 'active') = 'active'
     and exists (
       select 1 from public.group_members gm
        where gm.group_id = v_group
          and gm.user_id = p.id
          and coalesce(gm.notifications, true)
     )
     and exists (
       select 1 from public.messages prior
        where prior.group_id = v_group
          and prior.sender_id = p.id
          and coalesce(prior.is_anonymous, false) = false
          and (
            (v_topic is null and prior.topic_id is null)
            or (v_topic is not null and prior.topic_id = v_topic)
          )
     );

  select coalesce(nullif(btrim(pr.full_name), ''), pr.username, 'Alguém')
    into v_name
    from public.profiles pr where pr.id = v_uid;

  foreach v_id in array coalesce(v_allowed, array[]::uuid[]) loop
    insert into public.message_mentions (message_id, mentioned_user_id, author_id)
    values (p_message_id, v_id, v_uid)
    on conflict do nothing;

    insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_id,
      'message_mention',
      'Menção no chat do grupo',
      left(v_name, 80) || ' mencionou-o numa mensagem.',
      'sent',
      v_path,
      'message_mention:' || p_message_id::text || ':' || v_id::text
    )
    on conflict (dedupe_key) do nothing;

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'registered', v_count);
end;
$$;

comment on function public.register_message_mentions(uuid, uuid[], text) is
  'Stores up to 5 @mentions on a group message the caller sent, only for current members who already posted in the same topic and still want notices from that group, and notifies each once.';
