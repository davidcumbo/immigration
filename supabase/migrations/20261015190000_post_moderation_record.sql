-- The staff's moderation decision leaves the posts every member reads
-- (docs/lembretes-de-carga.md, "Não esperar pela carga").
--
-- WHAT WAS WRONG
--   moderate_post wrote its decision onto the post itself: posts.moderation_note (the message a
--   moderator sends with an approval or a rejection), moderated_by and moderated_at. Every member
--   reads an approved post's row, so the three travelled to every browser:
--     * get_cached_feed_page and feed_hydrate_posts copied the note into the Worker's shared
--       cache entries (/api/feed/page, /api/home/page);
--     * get_cached_profile_view serialized the WHOLE row (to_jsonb over `select *`), the
--       moderator's id and the time included (/api/profile/view);
--     * any direct read — an explicit column, `select=*`, an embedded `posts(*)`, a filter, a
--       request written by hand — returned all three.
--   Read on 2026-10-16: 7 moderated posts, one of them with a note.
--
-- WHAT CHANGES (one transaction; the order of the steps matters)
--   0. Nothing is replaced unless each function below is still the definition this was written
--      against (or the one it writes, on a second run): see "BEFORE APPLYING".
--   1. public.post_moderation: the latest decision on a post, one row per moderated post. A member
--      reads the note of their OWN post; an admin reads every note. Nobody else — not a finance
--      employee, not a worker holding 'approvals' (fin_can_moderate() admits both, and neither
--      has a screen that needs a note). Only (post_id, note) is readable at all; no client role
--      writes; anon and service_role have nothing. moderate_post is its only writer.
--   2. search_project_entity: a post's "updated" time comes from the record (patched in place).
--   3. enforce_post_moderation: the three columns stay empty for every writer, admins included.
--      Before step 4, or the old guard would put the old values back during its UPDATE.
--   4. The records move to post_moderation and the columns are emptied. From the commit on, a
--      direct read, a `*` and an embedded posts(*) return null — whatever bundle asks.
--   5. moderate_post writes the record, and only an admin may call it: the guard already lets
--      only an admin change a status (an approvals worker used to see nothing happen while the
--      author was notified of a decision that never took effect), and nobody else may rewrite a
--      note, its moderator or send the author a message.
--   6-8. The three shared projections stop emitting the staff fields: get_cached_profile_view
--      shares an explicit list of 21 columns instead of the whole row; feed_hydrate_posts and
--      get_cached_feed_page drop the note. get_cached_feed_page stays the LAST function in this
--      file: worker/feedPage.test.ts reads its final jsonb_build_object.
--
-- BEFORE APPLYING: a full-body `create or replace` would silently undo a change someone made to
-- one of these since. md5(pg_get_functiondef(...)) of the five definitions it replaces, read on
-- production on 2026-10-17 (equal to the 2026-10-16 baseline):
--   enforce_post_moderation()                       ac4014f8c3b8960cbbf6705d8af8a480
--   moderate_post(uuid, text, text)                 6dd1c3ab99bf1a200d81878a2980450e
--   get_cached_profile_view(uuid)                   4aeb6fc6dd2d85ae0fa91cfd01e7fd0f
--   feed_hydrate_posts(uuid[])                      09ed740c7da9cd578a1ea07a664a15fe
--   get_cached_feed_page(integer, timestamptz)      948fb71c9ff459091e8a2a2c29043b4d
-- Step 0 refuses to run unless each is one of these or the definition this file writes (a second
-- run). search_project_entity (92fb55d44e57f0ff74c0b0bfffe05924) is patched in place, not
-- replaced, and its patch refuses on its own. Then rehearse:
-- supabase/tests/post_moderation_privacy.mjs --inject this file (every case rolled back).
--
-- ORDER (each step needs the owner's go; the branch's commits are in this order):
--   1. The Worker (worker/cache/sharedPostRow.ts): it strips the three fields from every post row
--      it reads from a cache tier or from the shared projections, before serving or storing it.
--      Safe with the SQL live today, which emits them on every row; once it is live nothing it
--      serves carries a note, and no copy cached before is served or kept with one.
--   2. This migration (and its tests).
--   3. Pages, which reads the note through
--      `moderation:post_moderation!post_moderation_post_id_fkey(note)` (src/lib/postModeration.ts).
--      Those src/ changes reach main ONLY after this migration is applied and post_moderation
--      exists: before it, every screen that embeds the record answers PGRST200.
-- The columns themselves are dropped by a later migration, once the API logs show nothing named
-- them for 24 h.
--
-- ROLLBACK: fix forward with a new migration. Never drop post_moderation while a deployed bundle
-- embeds it. In an emergency, re-running moderate_post from 20260813150000 and the guard from
-- 20260731180000 (and reversing the search patch) brings the old columns back for NEW decisions
-- only; the Worker keeps stripping them from what it shares.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 0. Nothing someone changed since is overwritten
-- ---------------------------------------------------------------------------
do $drift$
declare
  v_fn record;
begin
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found
      from (values
        -- the definition this was written against, then the one this file writes
        ('public.enforce_post_moderation()',                 array['ac4014f8c3b8960cbbf6705d8af8a480', 'd40b666d5ab5fe62bc717882aa28740a']),
        ('public.moderate_post(uuid, text, text)',            array['6dd1c3ab99bf1a200d81878a2980450e', '84381009868428f553448b01799262a8']),
        ('public.get_cached_profile_view(uuid)',              array['4aeb6fc6dd2d85ae0fa91cfd01e7fd0f', '085bc5cb74573e1391d4fff39d24e656']),
        ('public.feed_hydrate_posts(uuid[])',                 array['09ed740c7da9cd578a1ea07a664a15fe', '70d9eddf4fa01a605eb25a17b9d1a38e']),
        ('public.get_cached_feed_page(integer, timestamptz)', array['948fb71c9ff459091e8a2a2c29043b4d', '50ee21b8a93d8d67329e63584576b0ef'])
      ) as f(signature, accepted)
  loop
    if v_fn.found is null or not (v_fn.found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261015190000 was written against (md5 %), refusing to replace it',
        v_fn.signature, coalesce(v_fn.found, 'missing');
    end if;
  end loop;
end;
$drift$;

-- ---------------------------------------------------------------------------
-- 1. The record
-- ---------------------------------------------------------------------------
create table if not exists public.post_moderation (
  post_id      uuid        not null,
  note         text,
  -- No foreign key, as on posts: never a posts <-> profiles path for PostgREST to embed, and it
  -- never blocks deleting a staff member's profile.
  moderated_by uuid,
  moderated_at timestamptz not null default now(),
  constraint post_moderation_pkey primary key (post_id),
  constraint post_moderation_post_id_fkey foreign key (post_id) references public.posts (id) on delete cascade,
  constraint post_moderation_note_len check (note is null or char_length(note) between 1 and 2000)
);

comment on table public.post_moderation is
  'Latest moderation decision on a post (note, moderator, time). Staff data, kept off the posts row every member reads. Written only by moderate_post.';

alter table public.post_moderation enable row level security;

-- The project's default privileges give new tables to authenticated and service_role: undone here.
revoke all on table public.post_moderation from public, anon, authenticated, service_role;
grant select (post_id, note) on table public.post_moderation to authenticated;

drop policy if exists post_moderation_select_audience on public.post_moderation;
create policy post_moderation_select_audience on public.post_moderation
  for select to authenticated
  using ((select public.is_admin())
         or exists (select 1 from public.posts p
                     where p.id = post_moderation.post_id and p.author_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- 2. Search reads the decision time from the record
-- ---------------------------------------------------------------------------
-- Patched in place (read, substitute, assert), as 20261008120000 §7 did: the live function has
-- branches the repository's copies do not, and every other line must stay as it is.
do $patch_search$
declare
  v_def text;
  v_old constant text := 'coalesce(p.moderated_at, p.created_at)';
  v_new constant text := 'coalesce((select pm.moderated_at from public.post_moderation pm where pm.post_id = p.id), p.created_at)';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'search_project_entity'
     and pg_get_function_identity_arguments(p.oid) = 'p_entity_type text, p_entity_id uuid';
  if v_def is null then
    raise exception 'search_project_entity(text, uuid) not found - cannot patch';
  end if;
  if position(v_new in v_def) > 0 then
    return;
  end if;
  if (char_length(v_def) - char_length(replace(v_def, v_old, ''))) / char_length(v_old) <> 1 then
    raise exception 'search_project_entity does not read the post''s moderation time exactly once, refusing to patch';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch_search$;

-- ---------------------------------------------------------------------------
-- 3. The guard: the old columns stay empty
-- ---------------------------------------------------------------------------
create or replace function public.enforce_post_moderation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_moderation_on boolean;
begin
  -- The record lives in public.post_moderation. These stay empty for every writer, admins
  -- included, until a later migration drops them.
  new.moderation_note := null;
  new.moderated_by := null;
  new.moderated_at := null;

  if (select public.is_admin()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    select coalesce(bool_value, true) into v_moderation_on
    from public.platform_settings where key = 'post_moderation_enabled';

    new.status := case when coalesce(v_moderation_on, true) then 'pending' else 'approved' end;
    return new;
  end if;

  new.status := old.status;
  return new;
end;
$$;

revoke all on function public.enforce_post_moderation() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Move the records, empty the columns
-- ---------------------------------------------------------------------------
-- Creating the foreign key above took SHARE ROW EXCLUSIVE on posts: no write to posts can land
-- between the copy and the emptying. Emptying fires search_sync_posts (it lists moderated_at),
-- which re-projects each post through the patched function — the record's time, unchanged.
do $move$
declare
  v_left integer;
begin
  insert into public.post_moderation (post_id, note, moderated_by, moderated_at)
  select p.id, nullif(btrim(p.moderation_note), ''), p.moderated_by, coalesce(p.moderated_at, p.created_at)
    from public.posts p
   where p.moderation_note is not null or p.moderated_by is not null or p.moderated_at is not null
  on conflict (post_id) do nothing;

  select count(*) into v_left
    from public.posts p
   where nullif(btrim(p.moderation_note), '') is not null
     and not exists (select 1 from public.post_moderation pm
                      where pm.post_id = p.id and pm.note = nullif(btrim(p.moderation_note), ''));
  if v_left > 0 then
    raise exception 'post_moderation: % notes were not copied, refusing to empty the columns', v_left;
  end if;

  update public.posts
     set moderation_note = null, moderated_by = null, moderated_at = null
   where moderation_note is not null or moderated_by is not null or moderated_at is not null;

  select count(*) into v_left
    from public.posts
   where moderation_note is not null or moderated_by is not null or moderated_at is not null;
  if v_left > 0 then
    raise exception 'post_moderation: % posts still carry a moderation value', v_left;
  end if;
end;
$move$;

-- ---------------------------------------------------------------------------
-- 5. The writer
-- ---------------------------------------------------------------------------
create or replace function public.moderate_post(p_post_id uuid, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_author uuid;
  v_business uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  -- An admin only, as the guard (enforce_post_moderation) already decides for a status change:
  -- nobody else rewrites a decision's note or moderator, or sends its author a message.
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select author_id, business_id into v_author, v_business
  from public.posts where id = p_post_id for update;

  if not found then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;

  -- The record first: the search projection the status update below fires reads its time.
  insert into public.post_moderation (post_id, note, moderated_by, moderated_at)
  values (p_post_id, v_note, v_uid, now())
  on conflict (post_id) do update
    set note = excluded.note, moderated_by = excluded.moderated_by, moderated_at = excluded.moderated_at;

  update public.posts set status = p_status where id = p_post_id;

  if p_status in ('approved', 'rejected') then
    perform public.worker_log_action('approvals', p_status, 'post', p_post_id);
  end if;

  if p_status = 'approved' then
    v_title := 'Publicação aprovada';
    v_body := coalesce(v_note, 'A sua publicação foi aprovada e já está visível no feed.');
  elsif p_status = 'rejected' then
    v_title := 'Publicação rejeitada';
    v_body := coalesce(v_note, 'A sua publicação não foi aprovada pela equipa.');
  else
    v_title := 'Publicação em revisão';
    v_body := coalesce(v_note, 'A sua publicação voltou para revisão da equipa.');
  end if;

  if v_author is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_author,
      v_business,
      'post_moderation',
      v_title,
      v_body,
      'sent',
      '/post/' || p_post_id::text,
      'post_moderation:' || p_post_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('post_id', p_post_id, 'status', p_status, 'notified', v_author is not null);
end;
$$;

revoke all on function public.moderate_post(uuid, text, text) from public, anon;
grant execute on function public.moderate_post(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Someone else's profile through the Worker's shared cache (/api/profile/view)
-- ---------------------------------------------------------------------------
-- 20261009242000's body with one change: the posts and reposts it shares are the columns listed
-- in post_rows, not the whole row.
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
       where author_id = p_profile_id and business_id is null and status = 'approved'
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
    where p.author_id = p_profile_id and p.business_id is null and p.status = 'approved'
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
    where author_id = p_profile_id and business_id is null and status = 'approved'
  ),
  business as (
    select jsonb_build_object('id', b.id, 'public_id', b.public_id, 'status', b.status, 'owner_id', b.owner_id) as value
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
-- 7. Feed cards by id (/api/home/page)
-- ---------------------------------------------------------------------------
-- 20261007110000 §3 with one change: the card no longer carries the note.
create or replace function public.feed_hydrate_posts(p_ids uuid[])
returns jsonb
language sql
stable
security invoker
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  from (
    select p.id, p.title, p.content, p.image_url, p.background_id, p.youtube_url, p.created_at,
           p.author_id, p.business_id, p.text_align, p.vertical_align,
           p.likes_count, p.comments_count, p.reposts_count,
           p.status,
           jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role) as author,
           case when b.id is null then null else jsonb_build_object(
             'id', b.id, 'name', b.business_name, 'avatar', b.logo_url,
             'is_verified', b.is_verified, 'public_id', b.public_id
           ) end as business,
           case when ra.id is null then null else jsonb_build_object(
             'id', ra.id, 'title', ra.title, 'slug', ra.slug,
             'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
           ) end as referenced_article,
           coalesce((
             select jsonb_agg(jsonb_build_object(
               'id', s.id, 'position', s.position, 'background_color', s.background_color,
               'title', s.title, 'content', s.content, 'text_align', s.text_align,
               'vertical_align', s.vertical_align, 'created_at', s.created_at
             ) order by s.position)
             from public.post_slides s where s.post_id = p.id
           ), '[]'::jsonb) as slides,
           coalesce((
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
           ), null) as poll
      from public.posts p
      left join public.profiles a on a.id = p.author_id
      left join public.business_profiles b on b.id = p.business_id
      left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
      -- Bounded: a page is 20 ids; a hand-made request cannot turn this into a scan.
     where p.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:50])
       and p.status = 'approved' and p.youtube_url is null
  ) x;
$function$;

revoke all on function public.feed_hydrate_posts(uuid[]) from public, anon;
grant execute on function public.feed_hydrate_posts(uuid[]) to authenticated;

comment on function public.feed_hydrate_posts(uuid[]) is
  'Feed cards by id, in the exact shape get_cached_feed_page returns them (approved posts without a YouTube link). Up to 50 ids. Viewer-independent by construction; the Worker caches each row by id.';

-- ---------------------------------------------------------------------------
-- 8. The shared feed page (/api/feed/page) — the last function in this file
-- ---------------------------------------------------------------------------
-- 20261007101000's body with one change: the posts no longer carry the note.
create or replace function public.get_cached_feed_page(
  p_page integer default 0,
  p_turismo_cursor timestamptz default null
) returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  with bounds as (
    select greatest(0, least(coalesce(p_page, 0), 500)) as page
  ),
  feed_posts as (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) as value
    from (
      select p.id, p.title, p.content, p.image_url, p.background_id, p.youtube_url, p.created_at,
             p.author_id, p.business_id, p.text_align, p.vertical_align,
             p.likes_count, p.comments_count, p.reposts_count,
             p.status,
             jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role) as author,
             case when b.id is null then null else jsonb_build_object(
               'id', b.id, 'name', b.business_name, 'avatar', b.logo_url,
               'is_verified', b.is_verified, 'public_id', b.public_id
             ) end as business,
             case when ra.id is null then null else jsonb_build_object(
               'id', ra.id, 'title', ra.title, 'slug', ra.slug,
               'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
             ) end as referenced_article,
             coalesce((
               select jsonb_agg(jsonb_build_object(
                 'id', s.id, 'position', s.position, 'background_color', s.background_color,
                 'title', s.title, 'content', s.content, 'text_align', s.text_align,
                 'vertical_align', s.vertical_align, 'created_at', s.created_at
               ) order by s.position)
               from public.post_slides s where s.post_id = p.id
             ), '[]'::jsonb) as slides,
             coalesce((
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
             ), null) as poll
      from public.posts p
      left join public.profiles a on a.id = p.author_id
      left join public.business_profiles b on b.id = p.business_id
      left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
      cross join bounds z
      -- Invariant across callers on purpose (status = 'approved' only, never
      -- auth.uid()/is_admin()): this result is a shared, global cache entry.
      where p.status = 'approved' and p.youtube_url is null
      order by p.created_at desc
      limit 20 offset ((select page from bounds) * 20)
    ) x
  ),
  turismo as (
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) as value
    from public.get_paginated_turismo_posts(p_turismo_cursor, 10) t
  ),
  journeys as (
    select coalesce(jsonb_agg(
      to_jsonb(j) || jsonb_build_object('profiles', jsonb_build_object(
        'full_name', p.full_name, 'avatar_url', p.avatar_url, 'role', p.role
      )) order by j.created_at desc
    ), '[]'::jsonb) as value
    from (
      select tj.*
      from public.turismo_journeys tj
      cross join bounds
      where (tj.status = 'published' or tj.status is null)
      order by tj.created_at desc
      limit 5 offset ((select page from bounds) * 5)
    ) j
    left join public.profiles p on p.id = j.user_id
  ),
  feed_events as (
    select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]'::jsonb) as value
    from (
      select ev.id, ev.title, ev.description, ev.category, ev.city, ev.event_date,
             ev.start_time, ev.max_participants, ev.participant_count, ev.created_at,
             case when c.id is null then null else jsonb_build_object('name', c.name) end as countries
      from public.events ev
      left join public.countries c on c.id = ev.country_id
      cross join bounds
      order by ev.created_at desc
      limit 5 offset ((select page from bounds) * 5)
    ) e
  ),
  feed_help as (
    -- community_help_public_list() never branches on the caller: it returns the same
    -- 'active'/'goal_reached' rows for everyone, so it is safe inside a shared cache entry
    -- (20260910270000). It takes no offset, so later pages repeat page 0's five; the client
    -- (lib/homeFeed.ts) never shows a help request twice.
    select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc), '[]'::jsonb) as value
    from (
      select r.id, r.title, r.city, r.country_name, r.currency, r.target_amount,
             r.confirmed_gross, r.progress_pct, coalesce(r.reviewed_at, r.created_at) as created_at
      from public.community_help_public_list(null, null, null, 5, 0) r
      limit 5
    ) h
  )
  select jsonb_build_object(
    'posts', feed_posts.value,
    'turismo', turismo.value,
    'journeys', journeys.value,
    'events', feed_events.value,
    'help', feed_help.value
  )
  from feed_posts, turismo, journeys, feed_events, feed_help;
$function$;

revoke all on function public.get_cached_feed_page(integer, timestamptz) from public, anon;
grant execute on function public.get_cached_feed_page(integer, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. The columns that remain, empty
-- ---------------------------------------------------------------------------
comment on column public.posts.moderation_note is
  'Always null since 20261015190000: the decision lives in public.post_moderation. Dropped by a later migration.';
comment on column public.posts.moderated_by is
  'Always null since 20261015190000: the decision lives in public.post_moderation. Dropped by a later migration.';
comment on column public.posts.moderated_at is
  'Always null since 20261015190000: the decision lives in public.post_moderation. Dropped by a later migration.';

notify pgrst, 'reload schema';
