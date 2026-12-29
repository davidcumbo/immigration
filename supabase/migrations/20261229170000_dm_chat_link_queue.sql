-- A new account that puts a WhatsApp or Telegram link in a DM is a scam signal.
-- The message still delivers. Staff see it on the moderation queue.
-- Never edit 20261222220000.

create or replace function public.trust_text_has_chat_app_link(p_text text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_text, '') ~* '(wa\.me/|whatsapp\.com/|api\.whatsapp\.com/|t\.me/|telegram\.me/|telegram\.org/)';
$$;

revoke all on function public.trust_text_has_chat_app_link(text) from public, anon;
grant execute on function public.trust_text_has_chat_app_link(text) to authenticated, service_role;

create or replace function public.queue_l0_dm_chat_link()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.sender_id);
begin
  if v_uid is null or public.trust_level_of(v_uid) > 0 then
    return new;
  end if;
  if not public.trust_text_has_chat_app_link(new.content) then
    return new;
  end if;
  if not exists (
    select 1
      from public.moderation_queue q
     where q.content_type = 'message'
       and q.content_id = new.id
       and q.status in ('pending', 'assigned')
  ) then
    insert into public.moderation_queue (content_type, content_id, reason, status)
    values ('message', new.id, 'New account sent a WhatsApp or Telegram link.', 'pending');
  end if;
  return new;
end;
$$;

revoke all on function public.queue_l0_dm_chat_link() from public, anon, authenticated;

drop trigger if exists queue_l0_dm_chat_link on public.direct_messages;
create trigger queue_l0_dm_chat_link
  after insert on public.direct_messages
  for each row execute function public.queue_l0_dm_chat_link();
