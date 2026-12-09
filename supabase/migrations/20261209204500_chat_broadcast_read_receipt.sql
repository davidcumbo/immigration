-- When a DM / support row flips to is_read, tell the SENDER on their private
-- topic so the open chat can show the visualized mark without postgres_changes
-- UPDATE (Realtime INSERT stays Broadcast-only for message tables).
--
-- Ids + is_read only in the payload. Failures must not roll back the mark-read
-- UPDATE. ROLLBACK: drop the two triggers and chat_broadcast_read().

create or replace function public.chat_broadcast_emit_event(
  p_table text,
  p_schema text,
  p_row jsonb,
  p_topic text,
  p_event text
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
begin
  if p_event is null or p_event not in ('INSERT', 'UPDATE') then
    return;
  end if;
  perform realtime.send(
    jsonb_build_object(
      'record', p_row,
      'old_record', null,
      'operation', p_event,
      'table', p_table,
      'schema', p_schema
    ),
    p_event,
    p_topic,
    true
  );
exception
  when others then
    raise warning 'chat_broadcast_emit_event: %', sqlerrm;
end;
$function$;

revoke all on function public.chat_broadcast_emit_event(text, text, jsonb, text, text)
  from public, anon, authenticated;

comment on function public.chat_broadcast_emit_event(text, text, jsonb, text, text) is
  'Private Realtime Broadcast of a chat row (INSERT or UPDATE event name). Owner-only.';

create or replace function public.chat_broadcast_read()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if tg_op is distinct from 'UPDATE' then
    return null;
  end if;
  if new.is_read is not true then
    return null;
  end if;
  if old.is_read is not distinct from true then
    return null;
  end if;
  if new.sender_id is null then
    return null;
  end if;

  if tg_table_name = 'direct_messages' then
    perform public.chat_broadcast_emit_event(
      tg_table_name, tg_table_schema, to_jsonb(new),
      'dm:' || new.sender_id::text, 'UPDATE'
    );
    return null;
  end if;

  if tg_table_name = 'admin_user_messages' then
    perform public.chat_broadcast_emit_event(
      tg_table_name, tg_table_schema, to_jsonb(new),
      'support:' || new.sender_id::text, 'UPDATE'
    );
    return null;
  end if;

  return null;
exception
  when others then
    return null;
end;
$function$;

revoke all on function public.chat_broadcast_read() from public, anon, authenticated;

comment on function public.chat_broadcast_read() is
  'AFTER UPDATE OF is_read: when a row becomes read, Broadcast UPDATE to the sender topic so the visualized mark can light live.';

drop trigger if exists chat_broadcast_read on public.direct_messages;
create trigger chat_broadcast_read
  after update of is_read on public.direct_messages
  for each row execute function public.chat_broadcast_read();

drop trigger if exists chat_broadcast_read on public.admin_user_messages;
create trigger chat_broadcast_read
  after update of is_read on public.admin_user_messages
  for each row execute function public.chat_broadcast_read();
