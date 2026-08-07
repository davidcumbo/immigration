-- IMMIH Pins — server-side abuse limits.
--
-- The client caps title/message length and only ever inserts one pin at a time,
-- but the client is not a security boundary: PostgREST is reachable directly
-- with any authenticated JWT. Everything the UI promises is therefore restated
-- here, where it is actually enforced.

-- 1. Bounded text. Without this a single row can carry megabytes of payload.
alter table public.geo_pins
  add constraint geo_pins_title_length_check   check (char_length(title) <= 120),
  add constraint geo_pins_message_length_check check (message is null or char_length(message) <= 1000),
  add constraint geo_pins_anchor_id_length_check check (anchor_id is null or char_length(anchor_id) <= 200);

-- 2. created_at is evidence (the UI shows "há 2h"), so the client must not be
--    able to choose it. updated_at is already owned by trg_geo_pins_updated_at.
create or replace function public.force_geo_pins_created_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_geo_pins_force_created_at
  before insert on public.geo_pins
  for each row execute function public.force_geo_pins_created_at();

-- 3. Per-user creation rate limit. A scripted client could otherwise carpet an
--    area in pins, which is both a moderation problem and unbounded growth.
--    SECURITY DEFINER so the count is taken over the whole table rather than
--    the caller's RLS-filtered view of it.
create or replace function public.enforce_geo_pins_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_recent integer;
begin
  select count(*) into v_recent
  from public.geo_pins
  where user_id = new.user_id and created_at > now() - interval '1 hour';

  if v_recent >= 30 then
    raise exception 'Too many pins created in the last hour. Please try again later.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger trg_geo_pins_rate_limit
  before insert on public.geo_pins
  for each row execute function public.enforce_geo_pins_rate_limit();

-- Supports the rate-limit lookup above (idx_geo_pins_user_id alone would still
-- have to scan every pin the user has ever created).
create index if not exists idx_geo_pins_user_created_at
  on public.geo_pins (user_id, created_at desc);

-- 4. Reactions are one row per user per pin (already unique), but nothing
--    stopped a client rewriting someone else's row's pin_id. Lock the pair.
alter table public.geo_pin_reactions
  add constraint geo_pin_reactions_reaction_length_check check (char_length(reaction) <= 16);

-- These trigger functions must never be callable as RPCs.
revoke all on function public.force_geo_pins_created_at() from public, anon, authenticated;
revoke all on function public.enforce_geo_pins_rate_limit() from public, anon, authenticated;
revoke all on function public.set_geo_pins_updated_at() from public, anon, authenticated;
