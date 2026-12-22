-- A second message with a link waits until the other person has replied.
-- The first link in a conversation is allowed. Messages without a link stay open.
-- Staff support threads (admin_user_messages) are not covered.

create or replace function public.enforce_dm_second_link()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.sender_id);
  v_prior_link boolean;
  v_replied boolean;
begin
  if v_uid is null or not public.trust_text_has_link(new.content) then
    return new;
  end if;

  select exists (
    select 1
      from public.direct_messages m
     where m.sender_id = new.sender_id
       and m.receiver_id = new.receiver_id
       and public.trust_text_has_link(m.content)
  ) into v_prior_link;

  if not v_prior_link then
    return new;
  end if;

  select exists (
    select 1
      from public.direct_messages m
     where m.sender_id = new.receiver_id
       and m.receiver_id = new.sender_id
  ) into v_replied;

  if not v_replied then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Wait for a reply before sending another link.","hint":"trust_dm_link"}',
      detail  = '{"status":403,"headers":{}}';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_dm_second_link() from public, anon, authenticated;

drop trigger if exists enforce_dm_second_link on public.direct_messages;
create trigger enforce_dm_second_link
  before insert on public.direct_messages
  for each row execute function public.enforce_dm_second_link();
