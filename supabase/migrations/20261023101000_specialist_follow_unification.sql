-- One follow relation: Acompanhar (user_follows). business_followers becomes a one-way mirror
-- of it until phase 2 drops it (owner's decision 3, 2026-10-22).
--
-- WHAT WAS WRONG
--   Following a specialist and accompanying the person were two relations with two buttons,
--   two counters and two notification paths. A block deleted user_follows and left the page
--   follow behind.
--
-- WHAT CHANGES (one transaction; the order matters)
--   1. Backup of business_followers (16 rows on 2026-10-22), locked down.
--   2. Every page follow becomes a companion relation of the page's owner: the distinct
--      (follower, owner) pairs that are not self-follows, are not across a block and do not
--      exist yet. A block removed the companion relation (block_user) and follow_user refuses
--      to recreate it (users_are_blocked): a page follow older than the block is not promoted,
--      and step 3 drops it with the rebuild. The migration computes the number itself and
--      refuses to continue if the INSERT disagrees (10 on 2026-10-23: 16 rows − 2 self-follows
--      − 2 already companions − 2 pairs across a block). sync_user_follows_count runs per row,
--      so companions_count/accompanying_count merge on their own; follow_user is not involved,
--      so nobody is notified.
--   3. business_followers is rebuilt from user_follows: a row per (page, follower) where the
--      follower accompanies the page's owner. business_followers_count_sync keeps followers_count
--      in step; the migration proves it.
--   4. Two mirror triggers keep it that way, ONE direction only (user_follows → business_followers):
--      a follow/unfollow (and a block, which deletes user_follows) is mirrored at once; a new page
--      starts with the followers its owner already had.
--   5. Writes to business_followers are closed for clients: the INSERT/DELETE grants and the three
--      write policies go. SELECT stays (AdminBusinessDetail counts rows; the Shorts RPCs are DEFINER).
--
-- Readers that stay right through the mirror: rec_viewer_profile.followedBusinesses, rec_feed_posts,
-- shorts_following_feed, the Worker's followers-only Shorts filter, the ranker, hub_analytics.followers,
-- feed_follower_count('business').
--
-- ROLLBACK: docs/runbooks/specialist-profile-rollback.sql, section "B down".

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Backup
-- ---------------------------------------------------------------------------
create table if not exists public.business_followers_backup_20261023 as
  select f.*, now() as backed_up_at
    from public.business_followers f;

alter table public.business_followers_backup_20261023 enable row level security;
revoke all on table public.business_followers_backup_20261023 from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Page follows become companions
-- ---------------------------------------------------------------------------
do $$
declare
  v_expected bigint;
  v_inserted bigint;
begin
  select count(*) into v_expected
    from (
      select distinct bf.user_id, bp.owner_id
        from public.business_followers bf
        join public.business_profiles bp on bp.id = bf.business_id
       where bp.owner_id is not null
         and bf.user_id <> bp.owner_id
         and not public.users_are_blocked(bf.user_id, bp.owner_id)
         and not exists (select 1 from public.user_follows uf
                          where uf.follower_id = bf.user_id and uf.followed_id = bp.owner_id)
    ) pairs;

  insert into public.user_follows (follower_id, followed_id, created_at)
  select bf.user_id, bp.owner_id, bf.created_at
    from public.business_followers bf
    join public.business_profiles bp on bp.id = bf.business_id
   where bp.owner_id is not null
     and bf.user_id <> bp.owner_id
     and not public.users_are_blocked(bf.user_id, bp.owner_id)
  on conflict (follower_id, followed_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted <> v_expected then
    raise exception 'specialist: % page follows became companions, % expected', v_inserted, v_expected;
  end if;
  raise notice 'specialist: % page follows became companions (user_follows); self-follows, pairs across a block and existing companions left out', v_inserted;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. business_followers rebuilt as the mirror
-- ---------------------------------------------------------------------------
do $$
declare
  v_mismatch bigint;
begin
  delete from public.business_followers;

  insert into public.business_followers (business_id, user_id, created_at)
  select bp.id, uf.follower_id, uf.created_at
    from public.user_follows uf
    join public.business_profiles bp on bp.owner_id = uf.followed_id;

  select count(*) into v_mismatch
    from public.business_profiles bp
   where bp.followers_count <> (select count(*) from public.business_followers f where f.business_id = bp.id);
  if v_mismatch > 0 then
    raise exception 'specialist: followers_count out of step on % page(s) after the rebuild', v_mismatch;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The mirror triggers (user_follows → business_followers, never back)
-- ---------------------------------------------------------------------------
create or replace function public.user_follows_mirror_page()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.business_followers (business_id, user_id, created_at)
    select bp.id, new.follower_id, new.created_at
      from public.business_profiles bp
     where bp.owner_id = new.followed_id
    on conflict (business_id, user_id) do nothing;
    return null;
  end if;
  delete from public.business_followers f
   using public.business_profiles bp
   where bp.id = f.business_id
     and bp.owner_id = old.followed_id
     and f.user_id = old.follower_id;
  return null;
end;
$$;

revoke all on function public.user_follows_mirror_page() from public, anon, authenticated;

drop trigger if exists user_follows_mirror_page on public.user_follows;
create trigger user_follows_mirror_page
  after insert or delete on public.user_follows
  for each row execute function public.user_follows_mirror_page();

-- Whoever already accompanies the person follows the new page from its first day.
create or replace function public.business_profiles_mirror_followers()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.business_followers (business_id, user_id, created_at)
  select new.id, uf.follower_id, uf.created_at
    from public.user_follows uf
   where uf.followed_id = new.owner_id
  on conflict (business_id, user_id) do nothing;
  return null;
end;
$$;

revoke all on function public.business_profiles_mirror_followers() from public, anon, authenticated;

drop trigger if exists business_profiles_mirror_followers on public.business_profiles;
create trigger business_profiles_mirror_followers
  after insert on public.business_profiles
  for each row execute function public.business_profiles_mirror_followers();

-- ---------------------------------------------------------------------------
-- 5. Clients no longer write the mirror
-- ---------------------------------------------------------------------------
revoke insert, delete on public.business_followers from authenticated;
drop policy if exists "Users follow as themselves" on public.business_followers;
drop policy if exists "Users unfollow their own follow" on public.business_followers;
drop policy if exists compliance_gate_insert_business_followers on public.business_followers;

notify pgrst, 'reload schema';
