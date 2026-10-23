-- One person = one profile: the specialist page becomes the professional extension of the
-- owner's profile (owner's decisions 1–8 of 2026-10-22).
--
-- WHAT WAS WRONG
--   A specialist had two identities: profiles (name, avatar, cartaz, bio) and business_profiles
--   (business_name/name, logo_url, cover_url, cover_background_id, bio), each with its own
--   editors. On 2026-10-22, 9 of 9 pages carried a name different from the person's, and 38 SQL
--   readers (feeds, Shorts, search, notifications, console, sitemap) showed the page's columns.
--
-- WHAT CHANGES (one transaction; the order of the steps matters)
--   0. Nothing is replaced unless each function below is still the definition this was written
--      against (or the one it writes, on a second run).
--   1. Backups of what steps 2, 3 and 9 overwrite or delete; locked down (RLS, no client grant).
--   2. The ownerless page "António Cumbo" is deleted (decision 4), with its two reviews.
--   3. The profile receives what only the page had (decisions 1–2): the person's avatar wins,
--      the page's logo fills an empty avatar, the page's cover fills a profile with no cartaz at
--      all, the page's bio fills an empty bio. full_name is never touched.
--   4. Mirror: from now on a page's six identity columns are a projection of its owner's profile
--      (specialist_identity_of), written by specialist_identity_from_profile whenever the profile
--      changes (profiles_mirror_specialist_identity, AFTER so it sees the normalized name). Every
--      reader of business_name/logo_url keeps working and shows the person from day one; phase 2
--      moves the readers to profiles.
--   5. Guard: nobody else writes those six columns (business_profiles_identity_guard). A new
--      page is its owner's profile whatever the client sent. A page whose owner's account is
--      deleted (owner_id is ON DELETE SET NULL: how the page of step 2 arose) has no profile to
--      mirror: it is deactivated, loses the six columns and its followers (business_profiles_orphaned).
--   6. Decision 8: a specialist cannot be anonymous — a profile that owns a page cannot clear its
--      name or its photo, not even to blanks (profiles_specialist_identity_required, 42501 /
--      specialist_identity_required).
--   7. Policies: a page is created only by specialist_register (RLS has no INSERT policy left);
--      a direct UPDATE is an admin's (the staff console writes status, deactivated_until and
--      deactivation_reason directly). Table grants are untouched.
--   8. RPCs: specialist_register (status 'pending', public_id from the live trigger, identity from
--      the guard; refuses profile_incomplete, already_registered, invalid_*, rate_limited) and
--      specialist_update (categories, continent_id, country_id, address, email, phone only — the
--      status is never touched: decision 5). Validation lives once, in specialist_validate_patch.
--   9. posts.business_id is emptied (4 rows): a post is the person's (decision 7).
--  10. get_cached_profile_view: the three `business_id is null` predicates go and businessProfile
--      carries the professional summary (SPECIALIST_SUMMARY_COLUMNS + has_menu, rating, reviews).
--      Still SECURITY INVOKER; post_rows and every other key unchanged (the Worker tests read it).
--  11. hub_analytics: 'posts' counts the owner's posts, not the page's.
--  12. rec_surface_specialists: the display carries ownerId (the link is /profile/<owner>).
--
-- BEFORE APPLYING: md5(pg_get_functiondef(...)) of the live definitions this file replaces, read
-- on production on 2026-10-22 (each equal to its last migration body):
--   get_cached_profile_view(uuid)              085bc5cb74573e1391d4fff39d24e656  (= 20261015190000)
--   hub_analytics()                            7da114fb5d38d0cc0dd14aae3a5756b8  (= 20261017130000)
--   rec_surface_specialists(integer, integer)  793d7d7f0bd58e542aee503718eb5bc6  (= 20260907090100)
-- Rehearsed on production inside one rolled-back DO block (figures in the release notes) and in
-- the disposable-database suite (supabase/tests/specialist_profile_identity.sql).
--
-- ROLLBACK: docs/runbooks/specialist-profile-rollback.sql, section "A down". The profile backfill
-- of step 3 is not reverted (the owner's decisions); the page's old identity stays in the backup.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 0. Nothing someone changed since is overwritten
-- ---------------------------------------------------------------------------
do $$
declare
  v_fn record;
begin
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found
      from (values
        -- the definition this was written against, then the one this file writes
        ('public.get_cached_profile_view(uuid)',             array['085bc5cb74573e1391d4fff39d24e656', '2d91fd9b438b773d4dcee5254d44e228']),
        ('public.hub_analytics()',                           array['7da114fb5d38d0cc0dd14aae3a5756b8', 'ee4cddf4ee87b7508ae6a3067b5c8599']),
        ('public.rec_surface_specialists(integer, integer)', array['793d7d7f0bd58e542aee503718eb5bc6', '034b3254a089d00fe03fb5944fb84227'])
      ) as f(signature, accepted)
  loop
    -- A database that never had the function (the disposable CI database) has nothing to protect.
    if v_fn.found is not null and not (v_fn.found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261023100000 was written against (md5 %), refusing to replace it',
        v_fn.signature, v_fn.found;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Backups (restored by docs/runbooks/specialist-profile-rollback.sql)
-- ---------------------------------------------------------------------------
-- Whole rows, not only the six identity columns: the rollback recreates the deleted page from
-- here. The project's default privileges give new tables to anon and authenticated: undone.
create table if not exists public.business_profiles_identity_backup_20261023 as
  select b.*, now() as backed_up_at
    from public.business_profiles b;

create table if not exists public.posts_business_id_backup_20261023 as
  select p.id as post_id, p.business_id, now() as backed_up_at
    from public.posts p
   where p.business_id is not null;

-- The ownerless page's reviews (reviews.business_id ON DELETE CASCADE) go with the page.
create table if not exists public.reviews_ownerless_page_backup_20261023 as
  select r.*, now() as backed_up_at
    from public.reviews r
   where r.business_id = 'de6bc035-f617-44f2-8725-c05aa5e508ef';

alter table public.business_profiles_identity_backup_20261023 enable row level security;
alter table public.posts_business_id_backup_20261023 enable row level security;
alter table public.reviews_ownerless_page_backup_20261023 enable row level security;
revoke all on table public.business_profiles_identity_backup_20261023,
                    public.posts_business_id_backup_20261023,
                    public.reviews_ownerless_page_backup_20261023
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The ownerless page is deleted (decision 4)
-- ---------------------------------------------------------------------------
-- Read on 2026-10-22: nothing points at it except two reviews (backed up above). Every foreign
-- key is counted first, so a row that appeared since stops the migration instead of cascading
-- away or blocking the delete half-way.
do $$
declare
  v_page constant uuid := 'de6bc035-f617-44f2-8725-c05aa5e508ef';
  v_fk record;
  v_count bigint;
  v_refs text := '';
begin
  if not exists (select 1 from public.business_profiles where id = v_page and owner_id is null) then
    return;
  end if;
  delete from public.reviews where business_id = v_page;
  for v_fk in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid = 'public.business_profiles'::regclass
  loop
    execute format('select count(*) from %s where %I = $1', v_fk.tbl, v_fk.col) into v_count using v_page;
    if v_count > 0 then
      v_refs := v_refs || format(' %s.%s=%s', v_fk.tbl, v_fk.col, v_count);
    end if;
  end loop;
  if v_refs <> '' then
    raise exception 'specialist: the ownerless page is still referenced:%', v_refs;
  end if;
  delete from public.business_profiles where id = v_page and owner_id is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The profile receives what only the page had (decisions 1–2)
-- ---------------------------------------------------------------------------
-- An empty string counts as absent on both sides. A chosen poster background is a cartaz
-- (profileEditForm.ts keeps poster_url and poster_background_id exclusive), so only a profile
-- with neither receives the page's cover — and never both. The UPDATE fires the profile's own
-- triggers (search sync, geo): that re-projection is wanted.
update public.profiles p
   set avatar_url = coalesce(nullif(p.avatar_url, ''), b.logo_url),
       poster_url = case when nullif(p.poster_url, '') is null and p.poster_background_id is null
                         then nullif(b.cover_url, '')
                         else p.poster_url end,
       poster_background_id = case when nullif(p.poster_url, '') is null and p.poster_background_id is null
                                        and nullif(b.cover_url, '') is null
                                   then b.cover_background_id
                                   else p.poster_background_id end,
       bio = coalesce(nullif(btrim(p.bio), ''), b.bio)
  from public.business_profiles b
 where b.owner_id = p.id;

-- ---------------------------------------------------------------------------
-- 4. The mirror: a page's identity is a projection of its owner's profile
-- ---------------------------------------------------------------------------
-- The one projection, read by the mirror (step 4) and by the guard's INSERT path (step 5).
create or replace function public.specialist_identity_of(p_owner uuid)
returns table (display_name text, logo_url text, cover_url text, cover_background_id text, bio text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(nullif(btrim(p.full_name), ''), p.username),
         p.avatar_url, p.poster_url, p.poster_background_id, p.bio
    from public.profiles p
   where p.id = p_owner;
$$;

revoke all on function public.specialist_identity_of(uuid) from public, anon, authenticated;

-- Writes the projection onto the owner's page. The flag tells the guard this write apart from
-- anyone else's; it is transaction-local and switched off again right after, as the
-- verification guard's app.specialist_verification_writer is.
create or replace function public.specialist_identity_from_profile(p_owner uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform set_config('app.specialist_identity_sync', 'on', true);
  update public.business_profiles b
     set business_name = i.display_name,
         name = i.display_name,
         logo_url = i.logo_url,
         cover_url = i.cover_url,
         cover_background_id = i.cover_background_id,
         bio = i.bio,
         updated_at = now()
    from public.specialist_identity_of(p_owner) i
   where b.owner_id = p_owner;
  perform set_config('app.specialist_identity_sync', 'off', true);
end;
$$;

revoke all on function public.specialist_identity_from_profile(uuid) from public, anon, authenticated;

create or replace function public.profiles_mirror_specialist_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.specialist_identity_from_profile(new.id);
  return null;
end;
$$;

revoke all on function public.profiles_mirror_specialist_identity() from public, anon, authenticated;

drop trigger if exists profiles_mirror_specialist_identity on public.profiles;
-- AFTER: profiles_normalize_full_name (BEFORE) has already normalized the name it copies.
create trigger profiles_mirror_specialist_identity
  after update of full_name, username, avatar_url, poster_url, poster_background_id, bio on public.profiles
  for each row execute function public.profiles_mirror_specialist_identity();

-- The first full mirror: every page shows its owner from now on.
do $$
begin
  perform public.specialist_identity_from_profile(b.owner_id)
     from public.business_profiles b
    where b.owner_id is not null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Guard: nobody else writes a page's identity
-- ---------------------------------------------------------------------------
create or replace function public.business_profiles_identity_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  -- The mirror raises the flag for its own statement. The trusted server-side path (no JWT:
  -- migrations, the service role) is not stopped either — the verification guard's idiom.
  if current_setting('app.specialist_identity_sync', true) = 'on' or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- Whatever the client sent, a new page is its owner's profile.
    select i.display_name, i.display_name, i.logo_url, i.cover_url, i.cover_background_id, i.bio
      into new.business_name, new.name, new.logo_url, new.cover_url, new.cover_background_id, new.bio
      from public.specialist_identity_of(new.owner_id) i;
    return new;
  end if;
  if new.business_name is distinct from old.business_name
     or new.name is distinct from old.name
     or new.logo_url is distinct from old.logo_url
     or new.cover_url is distinct from old.cover_url
     or new.cover_background_id is distinct from old.cover_background_id
     or new.bio is distinct from old.bio then
    raise exception 'specialist: a page''s name, photo, cover and bio are its owner''s profile; edit the profile'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.business_profiles_identity_guard() from public, anon, authenticated;

drop trigger if exists business_profiles_identity_guard on public.business_profiles;
create trigger business_profiles_identity_guard
  before insert or update of business_name, name, logo_url, cover_url, cover_background_id, bio on public.business_profiles
  for each row execute function public.business_profiles_identity_guard();

-- A page without an owner has no profile to mirror and nobody to answer for it. When the
-- owner's account is deleted (worker_manage_user; business_profiles.owner_id is ON DELETE SET
-- NULL, which is how the ownerless page of step 2 arose) the page is deactivated, the six
-- mirrored columns are cleared and its page follows go: no reader lists a deleted person under
-- a frozen name and photo. The staff console still sees the page and may delete it. AFTER,
-- because the followers' counter writes this same page row, which a BEFORE trigger cannot have.
create or replace function public.business_profiles_orphaned()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform set_config('app.specialist_identity_sync', 'on', true);
  update public.business_profiles b
     set status = 'deactivated',
         deactivated_until = null,
         deactivation_reason = 'A conta do titular foi eliminada.',
         business_name = null,
         name = null,
         logo_url = null,
         cover_url = null,
         cover_background_id = null,
         bio = null,
         updated_at = now()
   where b.id = new.id;
  perform set_config('app.specialist_identity_sync', 'off', true);
  delete from public.business_followers f where f.business_id = new.id;
  return null;
end;
$$;

revoke all on function public.business_profiles_orphaned() from public, anon, authenticated;

drop trigger if exists business_profiles_orphaned on public.business_profiles;
create trigger business_profiles_orphaned
  after update of owner_id on public.business_profiles
  for each row
  when (old.owner_id is not null and new.owner_id is null)
  execute function public.business_profiles_orphaned();

-- ---------------------------------------------------------------------------
-- 6. Decision 8: a specialist cannot be anonymous
-- ---------------------------------------------------------------------------
create or replace function public.profiles_specialist_identity_required()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  -- The trusted server-side path (no JWT) passes, as in every guard of this table.
  if auth.uid() is null then
    return new;
  end if;
  -- Blanks are no name and no photo (the editor's hasSpecialistIdentity trims both).
  if (coalesce(btrim(new.full_name), '') = '' or coalesce(btrim(new.avatar_url), '') = '')
     and exists (select 1 from public.business_profiles b where b.owner_id = new.id) then
    raise exception 'specialist: a specialist needs a name and a photo'
      using errcode = '42501', hint = 'specialist_identity_required';
  end if;
  return new;
end;
$$;

revoke all on function public.profiles_specialist_identity_required() from public, anon, authenticated;

drop trigger if exists profiles_specialist_identity_required on public.profiles;
-- BEFORE, and after profiles_normalize_full_name (triggers fire in name order), so it judges
-- the normalized name.
create trigger profiles_specialist_identity_required
  before update of full_name, avatar_url on public.profiles
  for each row execute function public.profiles_specialist_identity_required();

-- ---------------------------------------------------------------------------
-- 7. Policies: a page is created by specialist_register; a direct UPDATE is an admin's
-- ---------------------------------------------------------------------------
-- Table grants stay as they are: the staff console (an admin) updates status, deactivated_until
-- and deactivation_reason directly, and deletes pages. The owner writes through the RPCs.
drop policy if exists business_profiles_insert on public.business_profiles;

drop policy if exists business_profiles_update on public.business_profiles;
create policy business_profiles_update on public.business_profiles
  for update to public
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 8. The RPCs
-- ---------------------------------------------------------------------------
-- Validation and normalization of the professional fields, shared by both RPCs: it checks the
-- keys present in the patch and returns them trimmed, with empty optional fields as null and
-- distinct categories. Refusals carry the hint the browser translates (src/lib/specialistProfile.ts).
create or replace function public.specialist_validate_patch(p_patch jsonb)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog, public
as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_categories text[];
  v_uuid uuid;
  v_text text;
begin
  if p_patch ? 'categories' then
    if jsonb_typeof(p_patch->'categories') <> 'array' then
      raise exception 'specialist: choose 1 to 5 categories' using errcode = '22023', hint = 'invalid_categories';
    end if;
    -- Distinct, in the order given.
    select coalesce(array_agg(c.value order by c.first_at), '{}'::text[]) into v_categories
      from (select e.value, min(e.ordinality) as first_at
              from jsonb_array_elements_text(p_patch->'categories') with ordinality e
             group by e.value) c;
    if cardinality(v_categories) not between 1 and 5
       or exists (select 1 from unnest(v_categories) c where c is null or c !~ '^[A-Za-z]{3,40}$') then
      raise exception 'specialist: choose 1 to 5 categories' using errcode = '22023', hint = 'invalid_categories';
    end if;
    v_out := v_out || jsonb_build_object('categories', to_jsonb(v_categories));
  end if;

  if p_patch ? 'continent_id' then
    select c.id into v_uuid from public.continents c where c.id::text = lower(btrim(coalesce(p_patch->>'continent_id', '')));
    if v_uuid is null then
      raise exception 'specialist: choose a continent' using errcode = '22023', hint = 'invalid_location';
    end if;
    v_out := v_out || jsonb_build_object('continent_id', v_uuid);
  end if;

  if p_patch ? 'country_id' then
    select c.id into v_uuid from public.countries c where c.id::text = lower(btrim(coalesce(p_patch->>'country_id', '')));
    if v_uuid is null then
      raise exception 'specialist: choose a country' using errcode = '22023', hint = 'invalid_location';
    end if;
    v_out := v_out || jsonb_build_object('country_id', v_uuid);
  end if;

  if p_patch ? 'address' then
    v_text := nullif(btrim(coalesce(p_patch->>'address', '')), '');
    if char_length(v_text) > 200 then
      raise exception 'specialist: the address must be 200 characters or fewer' using errcode = '22023', hint = 'invalid_location';
    end if;
    v_out := v_out || jsonb_build_object('address', v_text);
  end if;

  if p_patch ? 'email' then
    v_text := nullif(btrim(coalesce(p_patch->>'email', '')), '');
    if v_text is not null and (char_length(v_text) > 320 or v_text !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
      raise exception 'specialist: enter a valid professional email' using errcode = '22023', hint = 'invalid_contact';
    end if;
    v_out := v_out || jsonb_build_object('email', v_text);
  end if;

  if p_patch ? 'phone' then
    v_text := nullif(btrim(coalesce(p_patch->>'phone', '')), '');
    if v_text is not null and v_text !~ '^[+0-9 ()\-]{6,32}$' then
      raise exception 'specialist: enter a valid professional phone' using errcode = '22023', hint = 'invalid_contact';
    end if;
    v_out := v_out || jsonb_build_object('phone', v_text);
  end if;

  return v_out;
end;
$$;

revoke all on function public.specialist_validate_patch(jsonb) from public, anon, authenticated;

-- Registering adds a page to the caller's profile. The client never sends an identity, a
-- status or a public_id: the guard copies the profile, enforce_business_moderation keeps the
-- page pending, set_business_public_id_trigger numbers it.
create or replace function public.specialist_register(
  p_categories text[],
  p_continent_id uuid,
  p_country_id uuid,
  p_address text,
  p_email text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_full_name text;
  v_avatar text;
  v_patch jsonb;
  v_id uuid;
  v_status text;
begin
  if v_uid is null then
    raise exception 'specialist: authentication required' using errcode = '42501';
  end if;
  if not public.rec_rate_limit('specialist_register', 5, 86400) then
    raise exception 'specialist: too many attempts, try again tomorrow' using errcode = '53400', hint = 'rate_limited';
  end if;

  -- Decision 8: no anonymous specialist. The profile's name and photo are the page's.
  select p.full_name, p.avatar_url into v_full_name, v_avatar from public.profiles p where p.id = v_uid;
  if not found or coalesce(btrim(v_full_name), '') = '' or coalesce(btrim(v_avatar), '') = '' then
    raise exception 'specialist: complete your profile (name and photo) first' using errcode = '22023', hint = 'profile_incomplete';
  end if;
  if exists (select 1 from public.business_profiles b where b.owner_id = v_uid) then
    raise exception 'specialist: this profile already has a page' using errcode = '22023', hint = 'already_registered';
  end if;
  if p_continent_id is null or p_country_id is null then
    raise exception 'specialist: choose a continent and a country' using errcode = '22023', hint = 'invalid_location';
  end if;

  v_patch := public.specialist_validate_patch(jsonb_build_object(
    'categories', to_jsonb(coalesce(p_categories, '{}'::text[])),
    'continent_id', p_continent_id,
    'country_id', p_country_id,
    'address', p_address,
    'email', p_email,
    'phone', p_phone
  ));

  insert into public.business_profiles (owner_id, categories, continent_id, country_id, address, email, phone, status)
  values (
    v_uid,
    array(select jsonb_array_elements_text(v_patch->'categories')),
    (v_patch->>'continent_id')::uuid,
    (v_patch->>'country_id')::uuid,
    v_patch->>'address',
    v_patch->>'email',
    v_patch->>'phone',
    'pending'
  )
  returning id, status into v_id, v_status;

  return jsonb_build_object('id', v_id, 'status', v_status);
exception
  when unique_violation then
    -- Two registrations at the same moment: business_profiles_one_per_owner settles it.
    raise exception 'specialist: this profile already has a page' using errcode = '22023', hint = 'already_registered';
end;
$$;

revoke all on function public.specialist_register(text[], uuid, uuid, text, text, text) from public, anon;
grant execute on function public.specialist_register(text[], uuid, uuid, text, text, text) to authenticated;

-- The owner edits the professional fields. Only the keys sent change; the status never does
-- (decision 5: editing keeps the page active).
create or replace function public.specialist_update(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_page public.business_profiles%rowtype;
  v_unknown text;
  v_patch jsonb;
begin
  if v_uid is null then
    raise exception 'specialist: authentication required' using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'specialist: the patch must be an object' using errcode = '22023', hint = 'invalid_patch';
  end if;
  select string_agg(k, ', ' order by k) into v_unknown
    from jsonb_object_keys(p_patch) k
   where k not in ('categories', 'continent_id', 'country_id', 'address', 'email', 'phone');
  if v_unknown is not null then
    raise exception 'specialist: unknown field(s): %', v_unknown using errcode = '22023', hint = 'invalid_patch';
  end if;
  if not public.rec_rate_limit('specialist_update', 60, 3600) then
    raise exception 'specialist: too many changes, try again later' using errcode = '53400', hint = 'rate_limited';
  end if;

  select * into v_page from public.business_profiles b where b.owner_id = v_uid for update;
  if v_page.id is null then
    raise exception 'specialist: this profile has no page' using errcode = '42501';
  end if;

  v_patch := public.specialist_validate_patch(p_patch);

  update public.business_profiles b
     set categories = case when v_patch ? 'categories' then array(select jsonb_array_elements_text(v_patch->'categories')) else b.categories end,
         continent_id = case when v_patch ? 'continent_id' then (v_patch->>'continent_id')::uuid else b.continent_id end,
         country_id = case when v_patch ? 'country_id' then (v_patch->>'country_id')::uuid else b.country_id end,
         address = case when v_patch ? 'address' then v_patch->>'address' else b.address end,
         email = case when v_patch ? 'email' then v_patch->>'email' else b.email end,
         phone = case when v_patch ? 'phone' then v_patch->>'phone' else b.phone end,
         updated_at = now()
   where b.id = v_page.id
   returning * into v_page;

  -- SPECIALIST_SUMMARY_COLUMNS (src/lib/specialistProfile.ts), key for key.
  return jsonb_build_object(
    'id', v_page.id, 'owner_id', v_page.owner_id, 'public_id', v_page.public_id, 'status', v_page.status,
    'categories', v_page.categories, 'category', v_page.category, 'address', v_page.address,
    'email', v_page.email, 'phone', v_page.phone, 'continent_id', v_page.continent_id, 'country_id', v_page.country_id,
    'is_verified', v_page.is_verified, 'admin_message', v_page.admin_message, 'deactivated_until', v_page.deactivated_until
  );
end;
$$;

revoke all on function public.specialist_update(jsonb) from public, anon;
grant execute on function public.specialist_update(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. A post is the person's (decision 7)
-- ---------------------------------------------------------------------------
update public.posts set business_id = null where business_id is not null;

-- ---------------------------------------------------------------------------
-- 10. Someone else's profile through the Worker's shared cache (/api/profile/view)
-- ---------------------------------------------------------------------------
-- The live body (= 20261015190000) with two changes: the three `business_id is null` predicates
-- are gone (every post is the person's now), and businessProfile carries the professional
-- summary. has_menu means an ACTIVE menu, the one every viewer can open: the entry is shared
-- across viewers and must never depend on who asks.
create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
  -- The only post columns a profile view shares: a column joins only by being named here.
  with post_rows as not materialized (
    select id, author_id, business_id, title, content, image_url, background_id, youtube_url,
           text_align, vertical_align, is_turismo, status, likes_count, comments_count, reposts_count,
           created_at, referenced_article_id, hashtags, route_phrase, route_origin_country_id,
           route_destination_country_id
      from public.posts
  ),
  profile_row as (
    select jsonb_build_object(
      'id', p.id, 'username', p.username, 'full_name', p.full_name, 'created_at', p.created_at, 'role', p.role,
      'avatar_url', p.avatar_url, 'poster_url', p.poster_url, 'poster_background_id', p.poster_background_id,
      'continent', p.continent, 'country', p.country,
      'language', p.language, 'preferred_language', p.preferred_language, 'theme', p.theme,
      'bio', p.bio, 'origin_continent', p.origin_continent, 'origin_country', p.origin_country,
      'origin_city', p.origin_city, 'current_city', p.current_city,
      'destination_country', p.destination_country,
      'spoken_languages', p.spoken_languages, 'profession', p.profession,
      'interests', p.interests, 'platform_role', p.platform_role,
      'leadership_country_id', p.leadership_country_id, 'leadership_city', p.leadership_city,
      'appointed_at', p.appointed_at, 'appointed_by', p.appointed_by,
      'community_visas', p.community_visas,
      'leadership_country', case when c.id is null then null else jsonb_build_object('name', c.name) end
    ) as value
    from public.profiles p
    left join public.countries c on c.id = p.leadership_country_id
    where p.id = p_profile_id
    limit 1
  ),
  profile_posts as (
    select coalesce(jsonb_agg(
      to_jsonb(p) || jsonb_build_object(
        'author', jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role),
        'business', case when b.id is null then null else jsonb_build_object(
          'id', b.id, 'name', b.business_name, 'avatar', b.logo_url, 'is_verified', b.is_verified
        ) end,
        'referenced_article', case when ra.id is null then null else jsonb_build_object(
          'id', ra.id, 'title', ra.title, 'slug', ra.slug,
          'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
        ) end,
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb),
        'poll', coalesce((
          select jsonb_build_object(
            'id', pl.id, 'question', pl.question, 'allow_multiple', pl.allow_multiple,
            'expires_at', pl.expires_at, 'delete_at', pl.delete_at, 'creator_id', pl.creator_id,
            'options', (
              select jsonb_agg(jsonb_build_object(
                'id', o.id, 'position', o.position, 'label', o.label, 'votes_count', o.votes_count
              ) order by o.position)
              from public.poll_options o where o.poll_id = pl.id
            )
          )
          from public.polls pl where pl.post_id = p.id
        ), null)
      ) order by p.created_at desc, p.id desc
    ), '[]'::jsonb) as value
    -- The newest page only (PROFILE_GRID_PAGE_SIZE in ProfilePage.tsx); older posts are read
    -- directly, under the visitor's own RLS, as they ask for them.
    from (
      select * from post_rows
       where author_id = p_profile_id and status = 'approved'
       order by created_at desc, id desc
       limit 30
    ) p
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
    -- Same invariance requirement as get_cached_feed_page: this function's result is cached
    -- per p_profile_id, shared across every caller who views that profile — never
    -- conditioned on auth.uid()/is_admin(). ProfilePage.tsx already only routes here when
    -- viewing someone ELSE's profile (isOwnProfile is false); your own profile always uses
    -- the direct, uncached, RLS-backed query instead.
    where p.author_id = p_profile_id and p.status = 'approved'
  ),
  profile_reposts as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'created_at', r.created_at,
      'post', to_jsonb(p) || jsonb_build_object(
        'author', jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role),
        'business', case when b.id is null then null else jsonb_build_object(
          'id', b.id, 'name', b.business_name, 'avatar', b.logo_url, 'is_verified', b.is_verified
        ) end,
        'referenced_article', case when ra.id is null then null else jsonb_build_object(
          'id', ra.id, 'title', ra.title, 'slug', ra.slug,
          'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
        ) end,
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb),
        'poll', coalesce((
          select jsonb_build_object(
            'id', pl.id, 'question', pl.question, 'allow_multiple', pl.allow_multiple,
            'expires_at', pl.expires_at, 'delete_at', pl.delete_at, 'creator_id', pl.creator_id,
            'options', (
              select jsonb_agg(jsonb_build_object(
                'id', o.id, 'position', o.position, 'label', o.label, 'votes_count', o.votes_count
              ) order by o.position)
              from public.poll_options o where o.poll_id = pl.id
            )
          )
          from public.polls pl where pl.post_id = p.id
        ), null)
      )
    ) order by r.created_at desc), '[]'::jsonb) as value
    -- Likewise the newest page only.
    from (
      select rp.* from public.reposts rp
        join public.posts vp on vp.id = rp.post_id and vp.status = 'approved'
       where rp.author_id = p_profile_id
       order by rp.created_at desc
       limit 30
    ) r
    join post_rows p on p.id = r.post_id and p.status = 'approved'
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
    where r.author_id = p_profile_id
  ),
  profile_journeys as (
    select coalesce(jsonb_agg(
      to_jsonb(j) || jsonb_build_object('profiles', jsonb_build_object(
        'full_name', p.full_name, 'avatar_url', p.avatar_url, 'role', p.role
      )) order by j.created_at desc
    ), '[]'::jsonb) as value
    from public.turismo_journeys j
    left join public.profiles p on p.id = j.user_id
    where j.user_id = p_profile_id and (j.status = 'published' or j.status is null)
  ),
  posts_count as (
    select count(*) as value
    from public.posts
    where author_id = p_profile_id and status = 'approved'
  ),
  business as (
    -- The owner's ACTIVE page: SPECIALIST_SUMMARY_COLUMNS without the owner-only
    -- admin_message/deactivated_until, plus what the header shows (has_menu, rating, reviews).
    select jsonb_build_object(
      'id', b.id, 'owner_id', b.owner_id, 'public_id', b.public_id, 'status', b.status,
      'categories', b.categories, 'category', b.category, 'address', b.address,
      'email', b.email, 'phone', b.phone, 'continent_id', b.continent_id, 'country_id', b.country_id,
      'is_verified', b.is_verified,
      'has_menu', exists (select 1 from public.interactive_menus m where m.business_id = b.id and m.status = 'active'),
      'rating', (select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id),
      'reviews', (select count(*) from public.reviews r where r.business_id = b.id)
    ) as value
    from public.business_profiles b
    where b.owner_id = p_profile_id and b.status = 'active'
    limit 1
  )
  select jsonb_build_object(
    'profile', (select value from profile_row),
    'posts', profile_posts.value,
    'postsCount', (select value from posts_count),
    'reposts', profile_reposts.value,
    'journeys', profile_journeys.value,
    'businessProfile', (select value from business)
  )
  from profile_posts, profile_reposts, profile_journeys;
$$;

revoke all on function public.get_cached_profile_view(uuid) from public, anon;
grant execute on function public.get_cached_profile_view(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Hub analytics: the owner's posts
-- ---------------------------------------------------------------------------
-- The live body (= 20261017130000) with one change: 'posts' counts by author, since no post
-- carries business_id any more.
CREATE OR REPLACE FUNCTION public.hub_analytics()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $$
declare
  v_business_id uuid := public.hub_require_business();
  v_zone text := (select coalesce(bp.timezone, 'UTC') from public.business_profiles bp where bp.id = v_business_id);
begin
  return jsonb_build_object(
    'followers', (
      select count(*) from public.business_followers f where f.business_id = v_business_id
    ),
    'posts', (
      select count(*) from public.posts po where po.author_id = (select auth.uid())
    ),
    'services', (
      select count(*) from public.services s where s.business_id = v_business_id
    ),
    'bookings_total', (
      select count(*) from public.bookings b where b.business_id = v_business_id
    ),
    'bookings_approved', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status in ('approved', 'completed')
    ),
    'bookings_pending', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'distinct_clients', (
      select count(distinct b.user_id) from public.bookings b
       where b.business_id = v_business_id and b.user_id is not null
    ),
    'reviews_count', (
      select count(*) from public.reviews r where r.business_id = v_business_id
    ),
    'rating', (
      select round(avg(r.rating)::numeric, 1) from public.reviews r
       where r.business_id = v_business_id and r.rating is not null
    ),
    'bookings_by_month', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select to_char(date_trunc('month', b.starts_at at time zone v_zone), 'YYYY-MM') as month,
               count(*) as total,
               count(*) filter (where b.status in ('approved', 'completed')) as approved
          from public.bookings b
         where b.business_id = v_business_id
           and b.starts_at >= ((now() at time zone v_zone)::date - interval '6 months') at time zone v_zone
         group by 1 order by 1
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.hub_analytics() from public, anon;
grant execute on function public.hub_analytics() to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Suggested specialists link to the person
-- ---------------------------------------------------------------------------
-- The live body (= 20260907090100) with one change: the display carries ownerId.
CREATE OR REPLACE FUNCTION public.rec_surface_specialists(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_country integer;
  v_personalized boolean;
  v_items jsonb;
  v_fatigued uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'specialists', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_per_country := greatest(1, COALESCE((lim->>'max_per_country')::integer, 6));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'specialists')::boolean, true);

  -- Hoisted once instead of one rec_is_fatigued() call per candidate: everything the
  -- check needs (user, kind, thresholds) is known before candidates exist.
  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'specialist' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT b.id, b.business_name, b.name, b.logo_url, b.category, b.is_verified,
           b.public_id, b.country_id, b.owner_id, b.bio, b.created_at,
           t.topics AS topics, t.language AS lang,
           COALESCE(rv.avg_rating, 0) AS avg_rating, COALESCE(rv.n, 0) AS review_count
      FROM public.business_profiles b
      LEFT JOIN public.path_content_tags t ON t.kind = 'specialist' AND t.target_id = b.id
      LEFT JOIN LATERAL (
        SELECT avg(r.rating)::numeric AS avg_rating, count(*) AS n
          FROM public.reviews r WHERE r.business_id = b.id
      ) rv ON true
     WHERE b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now())
     ORDER BY b.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.5, 0, 20)
          * public.rec_dim_match(p, 'language', c.lang)
        ELSE 0 END)
      -- Trust and completeness apply whether or not personalization is on: they are
      -- properties of the listing, not of the viewer.
      + public.paths_knob(w, 'w_verified', 2.0, 0, 20) * (CASE WHEN c.is_verified THEN 1 ELSE 0 END)
      + public.paths_knob(w, 'w_completeness', 1.0, 0, 20)
        * ((CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.34 ELSE 0 END)
         + (CASE WHEN c.logo_url IS NOT NULL THEN 0.33 ELSE 0 END)
         + (CASE WHEN c.category IS NOT NULL THEN 0.33 ELSE 0 END))
      -- Rating damped by review count, so one five-star review cannot outrank a real
      -- track record. Zero-review pages score 0 here rather than being penalised.
      + public.paths_knob(w, 'w_rating', 1.5, 0, 20)
        * (COALESCE(c.avg_rating, 0) / 5.0)
        * (c.review_count::numeric / (c.review_count + 3))
      + public.paths_knob(w, 'w_freshness', 0.5, 0, 20)
        * public.rec_freshness(c.created_at, 720) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  ),
  ranked AS (
    SELECT sc.*, row_number() OVER (
             PARTITION BY COALESCE(sc.country_id, '00000000-0000-0000-0000-000000000000'::uuid)
             ORDER BY sc.score DESC, sc.created_at DESC) AS country_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'specialist', r.topics, r.country_id,
                                           r.owner_id, r.id, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'name', COALESCE(r.business_name, r.name), 'logoUrl', r.logo_url,
                 'category', r.category, 'isVerified', r.is_verified,
                 'publicId', r.public_id, 'countryId', r.country_id,
                 'ownerId', r.owner_id)
             ) AS obj,
             -- Diversity as a sort key, so a thin directory still fills the page.
             (r.country_rank <= v_per_country) AS diverse,
             r.score, r.created_at
        FROM ranked r
       ORDER BY diverse DESC, r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'specialists',
                            'personalized', v_personalized, 'items', v_items);
END;
$$;

revoke all on function public.rec_surface_specialists(integer, integer) from public, anon;
grant execute on function public.rec_surface_specialists(integer, integer) to authenticated;

notify pgrst, 'reload schema';
