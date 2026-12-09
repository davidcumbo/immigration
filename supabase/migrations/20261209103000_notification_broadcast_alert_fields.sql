-- Browser alerts need title/body on the private notification topic (same channel
-- the shell already joins). Ids alone forced a second table read; these fields
-- are already the member's own notice. Email params stay off the wire.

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
      jsonb_build_object(
        'id', new.id,
        'type', left(coalesce(new.type, ''), 80),
        'title', left(coalesce(new.title, ''), 120),
        'content', left(coalesce(new.content, ''), 500),
        'link_path', left(coalesce(new.link_path, ''), 512)
      ),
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

comment on function public.notification_broadcast_insert() is
  'AFTER INSERT on notifications: announces id + display fields on user:<id>:notifications for the in-app list and browser Notification alerts. No email_params. Skips future scheduled rows.';
