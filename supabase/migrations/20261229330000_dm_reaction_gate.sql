-- A direct-message reaction is a message. A restricted messaging account cannot insert one.
-- Never edit 20261209120000.

create or replace function public.enforce_dm_reaction_standing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.user_id);
begin
  if v_uid is not null and public.trust_feature_restricted('dm', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Messaging is restricted on this account.","hint":"trust_restricted_dm"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_dm_reaction_standing() from public, anon, authenticated;

drop trigger if exists enforce_dm_reaction_standing on public.direct_message_reactions;
create trigger enforce_dm_reaction_standing
  before insert on public.direct_message_reactions
  for each row execute function public.enforce_dm_reaction_standing();
