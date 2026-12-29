-- A group-message reaction is a comment. A restricted comment account cannot insert one.
-- Never edit 20261117204000 or 20261209133000.

create or replace function public.enforce_group_reaction_standing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.user_id);
begin
  if v_uid is not null and public.trust_feature_restricted('comment', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Comments are restricted on this account.","hint":"trust_restricted_comment"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_group_reaction_standing() from public, anon, authenticated;

drop trigger if exists enforce_group_reaction_standing on public.message_reactions;
create trigger enforce_group_reaction_standing
  before insert on public.message_reactions
  for each row execute function public.enforce_group_reaction_standing();
