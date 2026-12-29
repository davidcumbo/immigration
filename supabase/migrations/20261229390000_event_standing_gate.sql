-- An event insert checks a post restriction on the organizer.
-- Level 2 stays on enforce_l2_create. Never edit 20261229160000 or 20261222260000.

create or replace function public.enforce_event_standing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.organizer_id);
begin
  if v_uid is not null and public.trust_feature_restricted('post', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Publishing is restricted on this account.","hint":"trust_restricted_post"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_event_standing() from public, anon, authenticated;

drop trigger if exists enforce_event_standing on public.events;
create trigger enforce_event_standing
  before insert on public.events
  for each row execute function public.enforce_event_standing();
