-- A paid consultation stays on the platform booking. A chat-app link plus a
-- payment word is a redirect signal: the text still saves, staff see the queue.
-- Never edit 20261229170000.

create or replace function public.trust_payment_redirect(p_text text)
returns boolean
language sql
immutable
as $$
  select public.trust_text_has_chat_app_link(p_text)
     and coalesce(p_text, '') ~* '(pay|pagamento|pagar|payment|mpesa|iban|transfer)';
$$;

revoke all on function public.trust_payment_redirect(text) from public, anon;
grant execute on function public.trust_payment_redirect(text) to authenticated, service_role;

create or replace function public.queue_payment_redirect()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_text text;
  v_type text;
  v_id uuid;
begin
  if tg_table_name = 'direct_messages' then
    v_text := new.content;
    v_type := 'message';
    v_id := new.id;
  elsif tg_table_name = 'bookings' then
    v_text := new.customer_note;
    v_type := 'booking';
    v_id := new.id;
  elsif tg_table_name = 'menu_services' then
    v_text := coalesce(new.name, '') || ' ' || coalesce(new.description, '');
    v_type := 'service';
    v_id := new.id;
  else
    return new;
  end if;
  if v_id is null or not public.trust_payment_redirect(v_text) then
    return new;
  end if;
  if not exists (
    select 1 from public.moderation_queue q
     where q.content_type = v_type
       and q.content_id = v_id
       and q.status in ('pending', 'assigned')
  ) then
    insert into public.moderation_queue (content_type, content_id, reason, status)
    values (v_type, v_id, 'Payment was pointed at a chat app.', 'pending');
  end if;
  return new;
end;
$$;

revoke all on function public.queue_payment_redirect() from public, anon, authenticated;

drop trigger if exists queue_payment_redirect_dm on public.direct_messages;
create trigger queue_payment_redirect_dm
  after insert on public.direct_messages
  for each row execute function public.queue_payment_redirect();

drop trigger if exists queue_payment_redirect_booking on public.bookings;
create trigger queue_payment_redirect_booking
  after insert on public.bookings
  for each row execute function public.queue_payment_redirect();

drop trigger if exists queue_payment_redirect_service on public.menu_services;
create trigger queue_payment_redirect_service
  after insert or update of name, description on public.menu_services
  for each row execute function public.queue_payment_redirect();
