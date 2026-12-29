-- A new account cannot put a link in a direct message.
-- Never edit 20261222180000 or 20261222220000.

create or replace function public.enforce_l0_dm_link()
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
  if public.trust_text_has_link(new.content) or public.trust_text_has_chat_app_link(new.content) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"New accounts cannot send links.","hint":"trust_l0_dm_link"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_l0_dm_link() from public, anon, authenticated;

drop trigger if exists enforce_l0_dm_link on public.direct_messages;
create trigger enforce_l0_dm_link
  before insert on public.direct_messages
  for each row execute function public.enforce_l0_dm_link();
