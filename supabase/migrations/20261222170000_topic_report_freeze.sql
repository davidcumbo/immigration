-- Three distinct reporters on messages of the same topic freeze that topic
-- until staff clear frozen_at. General chat (topic_id null) is not frozen.

alter table public.group_topics
  add column if not exists frozen_at timestamptz;

comment on column public.group_topics.frozen_at is
  'Set when three distinct members report messages in this topic. New messages are refused until staff clear it.';

create or replace function public.topic_is_frozen(p_topic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.group_topics t
     where t.id = p_topic_id
       and t.frozen_at is not null
       and t.deleted_at is null
  );
$$;

revoke all on function public.topic_is_frozen(uuid) from public, anon;
grant execute on function public.topic_is_frozen(uuid) to authenticated, service_role;

create or replace function public.freeze_topic_after_reports()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_topic uuid;
  v_reporters integer;
begin
  if new.message_id is null then
    return new;
  end if;
  select m.topic_id into v_topic from public.messages m where m.id = new.message_id;
  if v_topic is null then
    return new;
  end if;

  select count(distinct r.reporter_id)::integer into v_reporters
    from public.reports r
    join public.messages m on m.id = r.message_id
   where m.topic_id = v_topic
     and r.reporter_id is not null;

  if v_reporters >= 3 then
    update public.group_topics
       set frozen_at = coalesce(frozen_at, now())
     where id = v_topic
       and frozen_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists freeze_topic_after_reports on public.reports;
create trigger freeze_topic_after_reports
  after insert on public.reports
  for each row execute function public.freeze_topic_after_reports();

create or replace function public.enforce_topic_not_frozen()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.topic_id is not null and public.topic_is_frozen(new.topic_id) then
    raise sqlstate 'PGRST' using
      message = '{"code":"423","message":"This topic is frozen for review.","hint":"topic_frozen"}',
      detail  = '{"status":423,"headers":{}}';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_topic_not_frozen on public.messages;
create trigger enforce_topic_not_frozen
  before insert on public.messages
  for each row execute function public.enforce_topic_not_frozen();

-- Staff clear a freeze after review. Members cannot.
create or replace function public.trust_unfreeze_topic(p_topic_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (
    coalesce(public.is_admin(), false)
    or coalesce(public.worker_has_permission('reports'), false)
  ) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Forbidden.","hint":"trust_staff_forbidden"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  if p_topic_id is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Choose a topic.","hint":"topic_target"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  update public.group_topics
     set frozen_at = null
   where id = p_topic_id
     and frozen_at is not null
     and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.trust_unfreeze_topic(uuid) from public, anon;
grant execute on function public.trust_unfreeze_topic(uuid) to authenticated, service_role;
