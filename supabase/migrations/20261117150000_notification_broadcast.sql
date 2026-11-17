-- A new in-app notification is announced on one private topic, user:<id>:notifications.
-- The row in public.notifications stays the history. The socket carries the id
-- only: title, body, link and email fields are not broadcast. A row that is
-- not due yet (scheduled_for in the future) is not announced; the table's
-- select policy already hides it. DELETE is not announced.

create or replace function public.notification_broadcast_user(p_topic text)
returns uuid
language plpgsql
stable
set search_path to 'pg_catalog'
as $function$
declare
  v_id text;
begin
  if p_topic is null
     or left(p_topic, 5) is distinct from 'user:'
     or right(p_topic, 14) is distinct from ':notifications' then
    return null;
  end if;
  v_id := substr(p_topic, 6, length(p_topic) - 19);
  if v_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v_id::uuid;
exception
  when others then
    return null;
end;
$function$;

revoke all on function public.notification_broadcast_user(text) from public, anon;
grant execute on function public.notification_broadcast_user(text) to authenticated;

create or replace function public.notification_broadcast_insert()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
begin
  if tg_op is distinct from 'INSERT' then
    return null;
  end if;
  if new.user_id is null then
    return null;
  end if;
  if new.scheduled_for is not null and new.scheduled_for > now() then
    return null;
  end if;
  begin
    perform realtime.send(
      jsonb_build_object('id', new.id),
      'INSERT',
      'user:' || new.user_id::text || ':notifications',
      true);
  exception
    when others then
      raise warning 'notification_broadcast_insert: %', sqlerrm;
  end;
  return null;
end;
$function$;

revoke all on function public.notification_broadcast_insert() from public, anon, authenticated;

drop trigger if exists notification_broadcast_insert on public.notifications;
create trigger notification_broadcast_insert
  after insert on public.notifications
  for each row execute function public.notification_broadcast_insert();

drop policy if exists notification_broadcast_receive on realtime.messages;
create policy notification_broadcast_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.notification_broadcast_user(realtime.topic()) = (select auth.uid())
  );
