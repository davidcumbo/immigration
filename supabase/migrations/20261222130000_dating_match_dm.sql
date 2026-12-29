-- Dating: a like that is not yet mutual cannot open a DM.
-- Profile, booking, hub and other message entry points stay open when the sender
-- never liked the receiver on dating. Existing threads keep working.

create or replace function public.dating_dm_open(p_receiver uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_receiver is null or p_receiver = v_uid then
    return false;
  end if;

  -- No dating like toward this person: not a dating outreach.
  if not exists (
    select 1 from public.dating_likes
     where liker_id = v_uid and liked_id = p_receiver
  ) then
    return true;
  end if;

  -- Mutual like = match.
  if exists (
    select 1 from public.dating_likes
     where liker_id = p_receiver and liked_id = v_uid
  ) then
    return true;
  end if;

  -- A thread that already exists is left alone.
  if exists (
    select 1 from public.direct_messages
     where (sender_id = v_uid and receiver_id = p_receiver)
        or (sender_id = p_receiver and receiver_id = v_uid)
  ) then
    return true;
  end if;

  return false;
end;
$$;

revoke all on function public.dating_dm_open(uuid) from public, anon;
grant execute on function public.dating_dm_open(uuid) to authenticated, service_role;

create or replace function public.enforce_dating_match_dm()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if not public.dating_dm_open(new.receiver_id) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Messaging opens after a mutual match.","hint":"dating_match_required"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_dating_match_dm() from public, anon, authenticated;

drop trigger if exists enforce_dating_match_dm on public.direct_messages;
create trigger enforce_dating_match_dm
  before insert on public.direct_messages
  for each row execute function public.enforce_dating_match_dm();

comment on function public.dating_dm_open(uuid) is
  'True when the caller may DM this person: no one-sided dating like, or a mutual match, or an existing thread.';
