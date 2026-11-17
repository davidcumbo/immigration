-- A reaction on a group message. One row per person per emoji. The reader may
-- keep two; a third is refused. Removing the message removes its reactions.

create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji),
  constraint message_reactions_emoji_known check (
    emoji in ('👍', '❤️', '😂', '🔥', '😮', '🙏')
  )
);

alter table public.message_reactions enable row level security;

create policy message_reactions_select on public.message_reactions
  for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_reactions.message_id
        and (
          m.sender_id = (select auth.uid())
          or exists (
            select 1 from public.group_members gm
            where gm.user_id = (select auth.uid())
              and gm.group_id = m.group_id
          )
        )
    )
  );

create policy message_reactions_insert on public.message_reactions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      select count(*) from public.message_reactions existing
      where existing.message_id = message_reactions.message_id
        and existing.user_id = (select auth.uid())
    ) < 2
    and exists (
      select 1 from public.messages m
      join public.group_members gm on gm.group_id = m.group_id
      where m.id = message_reactions.message_id
        and gm.user_id = (select auth.uid())
    )
  );

create policy message_reactions_delete on public.message_reactions
  for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, delete on public.message_reactions to authenticated;
