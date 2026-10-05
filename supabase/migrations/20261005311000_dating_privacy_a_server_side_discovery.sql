-- Relationships ("Namoro & Amizade"), step A of two: discovery and contacts answered by the
-- database.
--
-- Architecture audit of 2026-10-05, finding HIGH "contacts exposed in the relationships
-- area". Until now:
--   * `dating_profiles_select` returned every participating row, whole, to any signed-in
--     account — and the page asked for `whatsapp` and `instagram` of all of them. The
--     contacts reached the browser of anyone, long before any mutual interest;
--   * blocks were not applied anywhere here: a blocked person kept seeing the profile, and
--     could send an interest;
--   * a banned account stayed in discovery (the page cannot even see `profiles.status`).
--
-- This step is purely ADDITIVE, so it is safe with the frontend that is live today:
--   1. dating_discover()  — who can be discovered: participating, active, and not excluded
--      for this viewer (blocks both ways, the viewer's own mutes). NO contacts.
--   2. dating_matches()   — the caller's mutual interests, and only there the contacts,
--      and only while the other person is still taking part.
--   3. A guard on dating_likes: an interest can only be sent to someone the sender could
--      discover, with one indistinguishable refusal, and not more than 60 times an hour.
--
-- Step B (20261005312000) closes the direct reads. It must be applied only AFTER the
-- frontend that uses these functions is live: the page in production today still reads the
-- table directly, and narrowing first would empty its Discover tab.

-- The discoverable set, newest first. Tiny today; this keeps the read off a full scan later.
create index if not exists dating_profiles_discoverable_idx
  on public.dating_profiles (updated_at desc)
  where participating;

-- ---------------------------------------------------------------------------
-- Discovery: profiles, never contacts.
--
-- SECURITY DEFINER because it must apply rules the caller cannot evaluate: other people's
-- blocks (user_blocks is unreadable to them) and the account status of each profile. What
-- it returns about a person is what any signed-in user may already read from `profiles`,
-- plus the two fields they chose to show in discovery (looking_for, interests).
-- ---------------------------------------------------------------------------
create or replace function public.dating_discover(p_limit integer default 200, p_offset integer default 0)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(row_json order by updated_at desc, user_id), '[]'::jsonb)
    from (
      select d.user_id, d.updated_at,
             jsonb_build_object(
               'user_id', d.user_id,
               'looking_for', d.looking_for,
               'interests', d.interests,
               'profile', jsonb_build_object(
                 'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url, 'bio', p.bio,
                 'gender', p.gender, 'birth_date', p.birth_date,
                 'origin_city', p.origin_city, 'origin_country', p.origin_country,
                 'current_city', p.current_city, 'country', p.country)
             ) as row_json
        from public.dating_profiles d
        join public.profiles p on p.id = d.user_id
       where auth.uid() is not null
         and d.participating
         and d.user_id <> auth.uid()
         and coalesce(p.is_banned, false) = false
         and coalesce(p.status, 'active') = 'active'
         -- The platform's one exclusion set: people the viewer blocked or muted, and people
         -- who blocked the viewer. Being muted by someone does not hide them from you.
         -- (A scalar subquery, so it is computed once and not per profile.)
         and d.user_id <> all (coalesce((select public.rec_excluded_user_ids(auth.uid())), '{}'::uuid[]))
       order by d.updated_at desc, d.user_id
       limit least(greatest(coalesce(p_limit, 200), 1), 200)
      offset greatest(coalesce(p_offset, 0), 0)
    ) page;
$$;

revoke all on function public.dating_discover(integer, integer) from public, anon;
grant execute on function public.dating_discover(integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Connections: mutual interest, and only there the contacts.
--
-- A connection whose other side has left discovery stays a connection, without the fields
-- that belong to discovery (looking_for, interests, contacts) — the same thing RLS used to
-- do for the page. A block in either direction, or the caller's own mute, removes it.
-- ---------------------------------------------------------------------------
create or replace function public.dating_matches()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'user_id', p.id,
             'looking_for', case when d.participating then d.looking_for end,
             'interests', case when d.participating then d.interests else '{}'::text[] end,
             'whatsapp', case when d.participating then d.whatsapp end,
             'instagram', case when d.participating then d.instagram end,
             'profile', jsonb_build_object(
               'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url, 'bio', p.bio,
               'gender', p.gender, 'birth_date', p.birth_date,
               'origin_city', p.origin_city, 'origin_country', p.origin_country,
               'current_city', p.current_city, 'country', p.country)
           )
           order by greatest(mine.created_at, theirs.created_at) desc, p.id), '[]'::jsonb)
    from public.dating_likes mine
    join public.dating_likes theirs
      on theirs.liker_id = mine.liked_id and theirs.liked_id = mine.liker_id
    join public.profiles p on p.id = mine.liked_id
    left join public.dating_profiles d on d.user_id = mine.liked_id
   where auth.uid() is not null
     and mine.liker_id = auth.uid()
     and coalesce(p.is_banned, false) = false
     and coalesce(p.status, 'active') = 'active'
     and mine.liked_id <> all (coalesce((select public.rec_excluded_user_ids(auth.uid())), '{}'::uuid[]));
$$;

revoke all on function public.dating_matches() from public, anon;
grant execute on function public.dating_matches() to authenticated;

-- ---------------------------------------------------------------------------
-- Sending an interest: only to someone the sender could discover.
-- ---------------------------------------------------------------------------
create or replace function public.dating_likes_guard_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  -- Trusted server-side paths carry no JWT; `anon` has no grant on the table.
  if v_uid is null then
    return new;
  end if;

  if new.liker_id is distinct from v_uid then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"An interest is sent by the person it comes from.","hint":"dating_forbidden"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  new.created_at := now();

  -- One answer for "not in discovery", "account not active" and "one of you has blocked the
  -- other": the sender cannot tell which, so a block stays silent.
  if not exists (
       select 1
         from public.dating_profiles d
         join public.profiles p on p.id = d.user_id
        where d.user_id = new.liked_id
          and d.participating
          and coalesce(p.is_banned, false) = false
          and coalesce(p.status, 'active') = 'active')
     or public.users_are_blocked(v_uid, new.liked_id) then
    raise sqlstate 'PGRST' using
      message = '{"code":"409","message":"This profile is not available.","hint":"dating_unavailable"}',
      detail  = '{"status":409,"headers":{}}';
  end if;

  return new;
end;
$$;

revoke all on function public.dating_likes_guard_insert() from public, anon, authenticated;

drop trigger if exists dating_likes_guard_insert on public.dating_likes;
create trigger dating_likes_guard_insert
  before insert on public.dating_likes
  for each row execute function public.dating_likes_guard_insert();

drop trigger if exists rate_limit_dating_like_insert on public.dating_likes;
create trigger rate_limit_dating_like_insert
  before insert on public.dating_likes
  for each row execute function public.enforce_write_rate_limit('dating_like_insert', '60', '3600');

notify pgrst, 'reload schema';
