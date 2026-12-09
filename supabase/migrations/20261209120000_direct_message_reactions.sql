-- Reactions on direct messages — same emoji set and per-person cap (2) as
-- group message_reactions. Only the two parties of the DM may read or write.

create table public.direct_message_reactions (
  message_id uuid not null references public.direct_messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji),
  constraint direct_message_reactions_emoji_known check (
    emoji in ('👍', '❤️', '😂', '🔥', '😮', '🙏')
  )
);

alter table public.direct_message_reactions enable row level security;

create policy direct_message_reactions_select on public.direct_message_reactions
  for select to authenticated
  using (
    exists (
      select 1 from public.direct_messages m
      where m.id = direct_message_reactions.message_id
        and (
          m.sender_id = (select auth.uid())
          or m.receiver_id = (select auth.uid())
        )
    )
  );

create policy direct_message_reactions_insert on public.direct_message_reactions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.direct_messages m
      where m.id = direct_message_reactions.message_id
        and (
          m.sender_id = (select auth.uid())
          or m.receiver_id = (select auth.uid())
        )
    )
  );

create policy direct_message_reactions_delete on public.direct_message_reactions
  for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.enforce_direct_message_reaction_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    select count(*) from public.direct_message_reactions
    where message_id = new.message_id and user_id = new.user_id
  ) >= 2 then
    raise exception 'direct message reaction cap' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_direct_message_reaction_cap() from public, anon, authenticated;

drop trigger if exists direct_message_reactions_cap on public.direct_message_reactions;
create trigger direct_message_reactions_cap
  before insert on public.direct_message_reactions
  for each row
  execute function public.enforce_direct_message_reaction_cap();

grant select, insert, delete on public.direct_message_reactions to authenticated;
