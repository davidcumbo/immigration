-- One emoji reaction per person per message (DM + group). A new emoji
-- replaces the previous; the Worker / client delete-before-insert. Cap was 2.

-- Drop extras first (keep the newest row per person per message).
delete from public.message_reactions mr
using public.message_reactions newer
where mr.message_id = newer.message_id
  and mr.user_id = newer.user_id
  and mr.emoji <> newer.emoji
  and (
    newer.created_at > mr.created_at
    or (newer.created_at = mr.created_at and newer.emoji > mr.emoji)
  );

delete from public.direct_message_reactions mr
using public.direct_message_reactions newer
where mr.message_id = newer.message_id
  and mr.user_id = newer.user_id
  and mr.emoji <> newer.emoji
  and (
    newer.created_at > mr.created_at
    or (newer.created_at = mr.created_at and newer.emoji > mr.emoji)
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
  ) >= 1 then
    raise exception 'message reaction cap' using errcode = '23514';
  end if;
  return new;
end;
$$;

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
  ) >= 1 then
    raise exception 'direct message reaction cap' using errcode = '23514';
  end if;
  return new;
end;
$$;
