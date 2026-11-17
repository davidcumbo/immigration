-- Geral has no topic row, so pinning that chat stores the group. One pin still:
-- a topic clears this, and this clears the topic. The public card stays on pinned_topic,
-- which profile reads already return. The member writes only the id.

set local lock_timeout = '5s';

alter table public.profiles
  add column if not exists pinned_group_chat_id uuid references public.community_groups(id) on delete set null;

comment on column public.profiles.pinned_group_chat_id is
  'The group whose own chat (Geral) this member pins, when they pin no topic. NULL = none.';

grant update (pinned_group_chat_id) on table public.profiles to authenticated;

create or replace function public.profiles_pin_topic()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_card jsonb;
begin
  if new.pinned_topic_id is not distinct from old.pinned_topic_id
     and new.pinned_group_chat_id is not distinct from old.pinned_group_chat_id
     and new.pinned_topic is not distinct from old.pinned_topic then
    return new;
  end if;

  if new.pinned_topic_id is not null then
    new.pinned_group_chat_id := null;
    if new.pinned_topic_id is distinct from old.pinned_topic_id
       and not exists (
         select 1
           from public.group_topics t
           join public.group_members m
             on m.group_id = t.group_id
            and m.user_id = new.id
          where t.id = new.pinned_topic_id
            and t.deleted_at is null
            and t.expires_at > now()
       ) then
      raise exception 'topic_not_pinnable' using errcode = '42501';
    end if;
    select jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'color', coalesce(t.color, '#000000'),
      'group_id', g.id,
      'group_name', g.name,
      'expires_at', t.expires_at
    )
      into v_card
      from public.group_topics t
      join public.community_groups g on g.id = t.group_id
     where t.id = new.pinned_topic_id
       and t.deleted_at is null
       and t.expires_at > now();
    if v_card is null then
      new.pinned_topic_id := null;
      new.pinned_topic := null;
      return new;
    end if;
    new.pinned_topic := v_card;
    return new;
  end if;

  if new.pinned_group_chat_id is not null then
    if new.pinned_group_chat_id is distinct from old.pinned_group_chat_id
       and not exists (
         select 1
           from public.group_members m
          where m.group_id = new.pinned_group_chat_id
            and m.user_id = new.id
       ) then
      raise exception 'topic_not_pinnable' using errcode = '42501';
    end if;
    select jsonb_build_object(
      'id', g.id,
      'name', 'Geral',
      'color', '#000000',
      'group_id', g.id,
      'group_name', g.name,
      'general', true
    )
      into v_card
      from public.community_groups g
     where g.id = new.pinned_group_chat_id;
    if v_card is null then
      new.pinned_group_chat_id := null;
      new.pinned_topic := null;
      return new;
    end if;
    new.pinned_topic := v_card;
    return new;
  end if;

  new.pinned_topic := null;
  return new;
end;
$$;

revoke all on function public.profiles_pin_topic() from public, anon, authenticated;

drop trigger if exists profiles_pin_topic on public.profiles;
create trigger profiles_pin_topic
  before update of pinned_topic_id, pinned_group_chat_id, pinned_topic on public.profiles
  for each row execute function public.profiles_pin_topic();

create or replace function public.profiles_pin_group_rename()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.profiles p
     set pinned_topic = null
    from public.group_topics t
   where t.id = p.pinned_topic_id
     and t.group_id = new.id;
  update public.profiles
     set pinned_topic = null
   where pinned_group_chat_id = new.id;
  return new;
end;
$$;

revoke all on function public.profiles_pin_group_rename() from public, anon, authenticated;
