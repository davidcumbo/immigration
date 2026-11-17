-- Live message delivery moves from postgres_changes to a private Broadcast.
--
-- The message row is still the history. After a successful INSERT the database
-- emits one Broadcast, and only to the topic of that conversation. DELETE is
-- not emitted: a cleanup of old rows must not fan out as a live event.
--
-- The tables stay in supabase_realtime. A browser still running the previous
-- bundle listens to postgres_changes; dropping the publication here would
-- silence it. The new client does not open those INSERT subscriptions.
--
-- realtime.send defaults to a private message. There is no INSERT policy on
-- realtime.messages for authenticated, so a client cannot publish into these
-- topics. The trigger runs as its owner and only after the row exists.

create or replace function public.chat_broadcast_topic_id(p_topic text, p_prefix text)
returns uuid
language plpgsql
stable
set search_path to 'pg_catalog'
as $function$
declare
  v_rest text;
begin
  if p_topic is null or p_prefix is null or left(p_topic, length(p_prefix)) is distinct from p_prefix then
    return null;
  end if;
  v_rest := substr(p_topic, length(p_prefix) + 1);
  if v_rest !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return v_rest::uuid;
exception
  when others then
    return null;
end;
$function$;

revoke all on function public.chat_broadcast_topic_id(text, text) from public, anon;
grant execute on function public.chat_broadcast_topic_id(text, text) to authenticated;

-- One private INSERT event. A failure here must not roll back the message.
create or replace function public.chat_broadcast_emit(p_table text, p_schema text, p_row jsonb, p_topic text)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
begin
  perform realtime.send(
    jsonb_build_object('record', p_row, 'old_record', null, 'operation', 'INSERT', 'table', p_table, 'schema', p_schema),
    'INSERT', p_topic, true);
exception
  when others then
    raise warning 'chat_broadcast_emit: %', sqlerrm;
end;
$function$;

revoke all on function public.chat_broadcast_emit(text, text, jsonb, text) from public, anon, authenticated;

create or replace function public.chat_broadcast_insert()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_group uuid;
begin
  if tg_op is distinct from 'INSERT' then
    return null;
  end if;

  if tg_table_name = 'messages' then
    v_group := new.group_id;
    if v_group is null and new.topic_id is not null then
      select gt.group_id into v_group from public.group_topics gt where gt.id = new.topic_id;
    end if;
    if v_group is null then
      return null;
    end if;
    perform public.chat_broadcast_emit(tg_table_name, tg_table_schema, to_jsonb(new), 'group:' || v_group::text);
    return null;
  end if;

  if tg_table_name = 'direct_messages' then
    perform public.chat_broadcast_emit(tg_table_name, tg_table_schema, to_jsonb(new), 'dm:' || new.sender_id::text);
    if new.receiver_id is distinct from new.sender_id then
      perform public.chat_broadcast_emit(tg_table_name, tg_table_schema, to_jsonb(new), 'dm:' || new.receiver_id::text);
    end if;
    return null;
  end if;

  if tg_table_name = 'admin_user_messages' then
    perform public.chat_broadcast_emit(tg_table_name, tg_table_schema, to_jsonb(new), 'support:' || new.sender_id::text);
    if new.receiver_id is distinct from new.sender_id then
      perform public.chat_broadcast_emit(tg_table_name, tg_table_schema, to_jsonb(new), 'support:' || new.receiver_id::text);
    end if;
  end if;

  return null;
end;
$function$;

revoke all on function public.chat_broadcast_insert() from public, anon, authenticated;

drop trigger if exists chat_broadcast_insert on public.messages;
create trigger chat_broadcast_insert
  after insert on public.messages
  for each row execute function public.chat_broadcast_insert();

drop trigger if exists chat_broadcast_insert on public.direct_messages;
create trigger chat_broadcast_insert
  after insert on public.direct_messages
  for each row execute function public.chat_broadcast_insert();

drop trigger if exists chat_broadcast_insert on public.admin_user_messages;
create trigger chat_broadcast_insert
  after insert on public.admin_user_messages
  for each row execute function public.chat_broadcast_insert();

-- Receiving. A topic names one conversation; the predicate is the same
-- membership the message tables already enforce. No INSERT policy: clients
-- do not publish.
drop policy if exists chat_broadcast_group_receive on realtime.messages;
create policy chat_broadcast_group_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.chat_broadcast_topic_id(realtime.topic(), 'group:') is not null
    and exists (
      select 1 from public.group_members gm
      where gm.user_id = (select auth.uid())
        and gm.group_id = public.chat_broadcast_topic_id(realtime.topic(), 'group:')
    )
  );

drop policy if exists chat_broadcast_dm_receive on realtime.messages;
create policy chat_broadcast_dm_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.chat_broadcast_topic_id(realtime.topic(), 'dm:') = (select auth.uid())
  );

drop policy if exists chat_broadcast_support_receive on realtime.messages;
create policy chat_broadcast_support_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.chat_broadcast_topic_id(realtime.topic(), 'support:') is not null
    and (
      public.chat_broadcast_topic_id(realtime.topic(), 'support:') = (select auth.uid())
      or (select public.is_admin())
      or (select public.worker_has_permission('messages'))
    )
  );

-- Support history is read by the pair and ordered by created_at. The other
-- two message tables already have that index; this one did not.
create index if not exists admin_user_messages_sender_receiver_created_idx
  on public.admin_user_messages (sender_id, receiver_id, created_at desc, id desc);

create index if not exists admin_user_messages_receiver_sender_created_idx
  on public.admin_user_messages (receiver_id, sender_id, created_at desc, id desc);
