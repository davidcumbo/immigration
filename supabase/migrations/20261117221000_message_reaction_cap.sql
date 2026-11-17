-- The insert rule counted this table from inside its own policy, and Postgres
-- refused every reaction with "infinite recursion". The cap now lives in a
-- trigger that reads the table as its owner, so the policy no longer queries
-- itself. A member still inserts only their own reaction, and only on a
-- message in a group they belong to. A third reaction for the same person
-- on the same message is refused.

drop policy if exists message_reactions_insert on public.message_reactions;

create policy message_reactions_insert on public.message_reactions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.messages m
      join public.group_members gm on gm.group_id = m.group_id
      where m.id = message_reactions.message_id
        and gm.user_id = (select auth.uid())
    )
  );

create or replace function public.enforce_message_reaction_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    select count(*) from public.message_reactions
    where message_id = new.message_id and user_id = new.user_id
  ) >= 2 then
    raise exception 'message reaction cap' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_message_reaction_cap() from public, anon, authenticated;

drop trigger if exists message_reactions_cap on public.message_reactions;
create trigger message_reactions_cap
  before insert on public.message_reactions
  for each row
  execute function public.enforce_message_reaction_cap();
