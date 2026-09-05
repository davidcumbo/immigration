-- Video stories.
--
-- WHAT THIS ADDS
-- Stories (`turismo_posts`) could only ever be a photo. This lets any signed-in user post
-- a short video story, using the SAME machinery Shorts already use: a resumable R2
-- multipart upload, server-side probing of the bytes that actually landed, and token-gated
-- playback. Nothing about Shorts changes — Shorts stay business-page-scoped with their own
-- quotas, feed, moderation and ranking. A story stays a story: reactions, views, the map
-- pin and the 48h expiry, and deliberately NO comments.
--
-- WHY NOT REUSE THE `shorts` TABLE
-- `shorts.business_page_id` is NOT NULL and every quota, ownership check and feed query
-- hangs off it. Making it nullable to let individuals publish would reach into the feed,
-- viral ranking, ads placement, moderation and admin surfaces — a lot of risk in a working
-- system to gain a table. What is genuinely worth reusing is the MEDIA pipeline, and that
-- lives in the Worker (probeMp4, the multipart handlers, the HMAC playback tokens), which
-- this reuses directly rather than copying.
--
-- THE COLUMN-GRANT TRAP (this is why the GRANTs below are not optional)
-- `turismo_posts` is a column-granted table: `authenticated` holds SELECT on exactly the
-- eleven columns that existed before this migration, and nothing else. A bare ADD COLUMN
-- therefore NARROWS what the app can read — `TurismoStories.tsx` does
-- `.select('*').eq('id', ...)` for the deep-link path, PostgREST expands that to every
-- column, and Postgres rejects the whole statement the moment one of them is ungranted.
-- The GRANT has to ship in the same migration as the ADD COLUMN, or the deep link 403s in
-- production the instant this lands.
--
-- MEDIA LAYOUT (see docs/story-media-lifecycle.md)
-- Every object a story owns lives under the `stories/` prefix, which carries an R2
-- lifecycle rule that expires it after 4 days. That is what makes an expired story's bytes
-- actually leave R2 — the pg_cron job below only ever deleted the ROW, and for image
-- stories the object was left behind forever.
--
--   image story   media_url  -> /media/stories/{userId}/{uuid}.jpg          (public)
--   video story   media_url  -> /media/stories/{userId}/{storyId}/poster.webp (public)
--                 video_path -> stories/video/{storyId}/video.mp4          (token-gated)
--
-- The poster is served on the public /media route because it is one frame of an image
-- story's worth of sensitivity, and because keeping `media_url` populated is what lets the
-- coverflow strip, the feed card and the map pin render a video story with no changes at
-- all. Only the viewer needs to know it is a video.

-- ---------------------------------------------------------------------------
-- 1. Columns on turismo_posts
-- ---------------------------------------------------------------------------
alter table public.turismo_posts
  add column if not exists media_type       text    not null default 'image',
  add column if not exists status           text    not null default 'ready',
  add column if not exists video_path       text,
  add column if not exists poster_path      text,
  add column if not exists duration_seconds numeric(6,2),
  add column if not exists width            integer,
  add column if not exists height           integer,
  add column if not exists source_size_bytes bigint;

alter table public.turismo_posts drop constraint if exists turismo_posts_media_type_check;
alter table public.turismo_posts drop constraint if exists turismo_posts_status_check;
alter table public.turismo_posts drop constraint if exists turismo_posts_ready_has_media_check;
alter table public.turismo_posts drop constraint if exists turismo_posts_video_has_path_check;

alter table public.turismo_posts
  add constraint turismo_posts_media_type_check check (media_type in ('image','video')),
  -- 'draft' is the quarantine state a video story sits in between "upload started" and
  -- "video attached". Every read path filters it out, so a half-uploaded story is never
  -- visible to anyone, including its own author.
  add constraint turismo_posts_status_check check (status in ('draft','ready')),
  -- `media_url` is NOT NULL and always has been. A draft video story has no poster yet, so
  -- it is created with '' and this constraint is what guarantees the empty string can never
  -- survive into a visible row.
  add constraint turismo_posts_ready_has_media_check
    check (status <> 'ready' or media_url <> ''),
  add constraint turismo_posts_video_has_path_check
    check (media_type <> 'video' or status <> 'ready' or video_path is not null);

-- THE GRANT. See the header — without this the app's `select('*')` stops working.
grant select (media_type, status, video_path, poster_path, duration_seconds,
              width, height, source_size_bytes)
  on public.turismo_posts to authenticated;

-- Deliberately NO insert/update grant on these columns. A client may still insert an image
-- story naming only the columns it always named (the defaults fill the rest in, which needs
-- no privilege); everything about a video story is written by the SECURITY DEFINER
-- functions below, so the browser can never set its own video_path or flip its own status.

-- The feed reads ready rows newest-first. Partial on status only: an `expires_at > now()`
-- predicate is not immutable and cannot be indexed.
create index if not exists turismo_posts_ready_created_idx
  on public.turismo_posts (created_at desc)
  where status = 'ready';

-- ---------------------------------------------------------------------------
-- 2. Upload sessions
-- ---------------------------------------------------------------------------
-- Mirrors `short_uploads`, minus the business page: a story belongs to a person. Kept as
-- its own table rather than widening short_uploads, because that table's FKs
-- (short_id -> shorts, business_page_id -> business_profiles) are both NOT NULL and both
-- meaningless here.
create table if not exists public.turismo_story_uploads (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.turismo_posts(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,

  -- A retried "start upload" after a dropped mobile connection must resume this session
  -- rather than minting a second story and a second R2 object.
  idempotency_key text,

  r2_temp_key text not null,
  r2_multipart_id text,

  status text not null default 'initialized' check (status in (
    'initialized','uploading','uploaded','aborted','expired','failed'
  )),

  declared_size_bytes bigint  check (declared_size_bytes is null or declared_size_bytes >= 0),
  source_size_bytes   bigint  check (source_size_bytes   is null or source_size_bytes   >= 0),
  part_size_bytes     integer check (part_size_bytes     is null or part_size_bytes      > 0),
  parts_total         integer check (parts_total         is null or parts_total          > 0),
  parts_completed     integer not null default 0 check (parts_completed >= 0),
  -- [{ "partNumber": 1, "etag": "..." }] — the R2 multipart receipt needed to complete.
  parts jsonb not null default '[]'::jsonb,

  upload_expires_at timestamptz not null,
  completed_at timestamptz,
  failure_reason text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists turismo_story_uploads_idempotency_uidx
  on public.turismo_story_uploads (user_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists turismo_story_uploads_user_live_idx
  on public.turismo_story_uploads (user_id, created_at desc);

alter table public.turismo_story_uploads enable row level security;

-- The Worker reads this row back with the CALLER's own token (callUserRest), so the owner
-- needs SELECT. Nothing else: every write goes through the SECURITY DEFINER functions.
drop policy if exists "own story uploads are readable" on public.turismo_story_uploads;
create policy "own story uploads are readable"
  on public.turismo_story_uploads for select
  to authenticated
  using (user_id = auth.uid());

revoke all on public.turismo_story_uploads from anon, authenticated;
grant select on public.turismo_story_uploads to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Read path
-- ---------------------------------------------------------------------------
-- The RETURNS TABLE changes, so the function has to be dropped rather than replaced. New
-- columns are appended at the end; `get_feed_page` consumes this through to_jsonb(t), which
-- is name-based, and every client reads by name too.
drop function if exists public.get_paginated_turismo_posts(timestamptz, integer);

create function public.get_paginated_turismo_posts(
  p_cursor timestamptz default null,
  p_limit integer default 10
)
returns table(
  id uuid, user_id uuid, media_url text, description text,
  created_at timestamptz, expires_at timestamptz,
  reactions_count integer, views_count integer,
  full_name text, avatar_url text,
  media_type text, video_path text, poster_path text,
  duration_seconds numeric, width integer, height integer
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  return query
  select
    tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at,
    tp.reactions_count, tp.views_count,
    p.full_name, p.avatar_url,
    tp.media_type, tp.video_path, tp.poster_path,
    tp.duration_seconds, tp.width, tp.height
  from public.turismo_posts tp
  left join public.profiles p on p.id = tp.user_id
  where (p_cursor is null or tp.created_at < p_cursor)
    and (tp.expires_at is null or tp.expires_at > now())
    -- New: a story still being uploaded is not a story yet.
    and tp.status = 'ready'
  order by tp.created_at desc
  limit p_limit;
end;
$$;

-- CREATE FUNCTION hands EXECUTE to the PUBLIC pseudo-role by default, which is how anon
-- would silently regain a read the 2026-08-27 lockdown revoked. Revoke first, then grant
-- the one role that should have it. (Same reasoning as 20260827104942.)
revoke all on function public.get_paginated_turismo_posts(timestamptz, integer) from public;
revoke all on function public.get_paginated_turismo_posts(timestamptz, integer) from anon;
grant execute on function public.get_paginated_turismo_posts(timestamptz, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Upload state machine
-- ---------------------------------------------------------------------------
-- Error codes are returned rather than raised so the Worker can map them onto HTTP status
-- codes without parsing messages. They intentionally use the same S00xx vocabulary the
-- Shorts handlers already translate.

create or replace function public.story_video_begin_upload(
  p_declared_size_bytes bigint,
  p_part_size_bytes integer,
  p_idempotency_key text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_existing public.turismo_story_uploads;
  v_story_id uuid;
  v_upload_id uuid;
  v_parts integer;
  v_temp_key text;
begin
  if v_user is null then
    return jsonb_build_object('success', false, 'error', 'S0001');
  end if;

  -- 30 MB is the ceiling for a 30-second story; the Worker re-checks the bytes that
  -- actually land, and the duration is measured server-side in story_video_complete_upload.
  if p_declared_size_bytes is null or p_declared_size_bytes <= 0
     or p_declared_size_bytes > 30 * 1024 * 1024 then
    return jsonb_build_object('success', false, 'error', 'S0002');
  end if;
  if p_part_size_bytes is null or p_part_size_bytes <= 0 then
    return jsonb_build_object('success', false, 'error', 'S0017');
  end if;

  -- Resume rather than restart. Checked before the quotas below, so a flaky connection
  -- retrying its way through an upload is never charged twice for it.
  if p_idempotency_key is not null then
    select * into v_existing
    from public.turismo_story_uploads
    where user_id = v_user and idempotency_key = p_idempotency_key;

    if found and v_existing.status in ('initialized','uploading')
       and v_existing.upload_expires_at > now() then
      return jsonb_build_object(
        'success', true, 'resumed', true,
        'upload_id', v_existing.id, 'story_id', v_existing.story_id,
        'temp_key', v_existing.r2_temp_key, 'multipart_id', v_existing.r2_multipart_id,
        'part_size_bytes', v_existing.part_size_bytes, 'parts_total', v_existing.parts_total,
        'parts', v_existing.parts, 'expires_at', v_existing.upload_expires_at
      );
    end if;
  end if;

  -- At most two uploads in flight per person: enough to retry without cancelling, few
  -- enough that nobody can hold open a pile of multipart uploads accruing R2 storage.
  if (select count(*) from public.turismo_story_uploads
      where user_id = v_user
        and status in ('initialized','uploading')
        and upload_expires_at > now()) >= 2 then
    return jsonb_build_object('success', false, 'error', 'S0007');
  end if;

  -- Daily cap. Counts ATTEMPTS, not successes, so a loop that fails validation every time
  -- still cannot be used to push unbounded bytes into the bucket.
  if (select count(*) from public.turismo_story_uploads
      where user_id = v_user and created_at > now() - interval '24 hours') >= 20 then
    return jsonb_build_object('success', false, 'error', 'S0008');
  end if;

  v_story_id  := gen_random_uuid();
  v_upload_id := gen_random_uuid();
  v_parts     := greatest(1, ceil(p_declared_size_bytes::numeric / p_part_size_bytes)::integer);
  v_temp_key  := 'stories/temp/' || v_user::text || '/' || v_upload_id::text || '/source';

  -- The story row is created up front so the object keys can be derived from a stable id,
  -- and starts in 'draft' with an empty media_url — invisible everywhere until the video is
  -- attached. `expires_at` takes its normal 48h default from creation, which is deliberate:
  -- an abandoned draft ages out with everything else.
  insert into public.turismo_posts (id, user_id, media_url, media_type, status)
  values (v_story_id, v_user, '', 'video', 'draft');

  insert into public.turismo_story_uploads (
    id, story_id, user_id, idempotency_key, r2_temp_key, status,
    declared_size_bytes, part_size_bytes, parts_total, upload_expires_at
  ) values (
    v_upload_id, v_story_id, v_user, p_idempotency_key, v_temp_key, 'initialized',
    p_declared_size_bytes, p_part_size_bytes, v_parts, now() + interval '30 minutes'
  );

  return jsonb_build_object(
    'success', true, 'resumed', false,
    'upload_id', v_upload_id, 'story_id', v_story_id,
    'temp_key', v_temp_key, 'multipart_id', null,
    'part_size_bytes', p_part_size_bytes, 'parts_total', v_parts,
    'parts', '[]'::jsonb, 'expires_at', now() + interval '30 minutes'
  );
end;
$$;

create or replace function public.story_video_record_upload_progress(
  p_upload_id uuid,
  p_multipart_id text default null,
  p_part_number integer default null,
  p_etag text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_row public.turismo_story_uploads;
  v_parts jsonb;
begin
  if v_user is null then
    return jsonb_build_object('success', false, 'error', 'S0001');
  end if;

  select * into v_row
  from public.turismo_story_uploads
  where id = p_upload_id and user_id = v_user
  for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'S0013');
  end if;
  if v_row.status not in ('initialized','uploading') then
    return jsonb_build_object('success', false, 'error', 'S0012');
  end if;
  if v_row.upload_expires_at <= now() then
    return jsonb_build_object('success', false, 'error', 'S0013');
  end if;

  if p_multipart_id is not null then
    update public.turismo_story_uploads
    set r2_multipart_id = p_multipart_id, status = 'uploading', updated_at = now()
    where id = p_upload_id;
    return jsonb_build_object('success', true);
  end if;

  if p_part_number is null or p_etag is null
     or p_part_number < 1
     or (v_row.parts_total is not null and p_part_number > v_row.parts_total) then
    return jsonb_build_object('success', false, 'error', 'S0014');
  end if;

  -- Idempotent by part number: a retried part replaces its own receipt instead of adding a
  -- second entry, which would make the completion call hand R2 a duplicate part.
  v_parts := (
    select coalesce(jsonb_agg(entry), '[]'::jsonb)
    from jsonb_array_elements(v_row.parts) entry
    where (entry->>'partNumber')::integer <> p_part_number
  ) || jsonb_build_array(jsonb_build_object('partNumber', p_part_number, 'etag', p_etag));

  update public.turismo_story_uploads
  set parts = v_parts,
      parts_completed = jsonb_array_length(v_parts),
      status = 'uploading',
      updated_at = now()
  where id = p_upload_id;

  return jsonb_build_object(
    'success', true,
    'parts_completed', jsonb_array_length(v_parts),
    'parts_total', v_row.parts_total
  );
end;
$$;

create or replace function public.story_video_complete_upload(
  p_upload_id uuid,
  p_source_size_bytes bigint,
  p_media jsonb
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_row public.turismo_story_uploads;
  v_duration numeric := (p_media->>'duration_seconds')::numeric;
  v_width integer    := (p_media->>'width')::integer;
  v_height integer   := (p_media->>'height')::integer;
begin
  if v_user is null then
    return jsonb_build_object('success', false, 'error', 'S0001');
  end if;

  select * into v_row
  from public.turismo_story_uploads
  where id = p_upload_id and user_id = v_user
  for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'S0013');
  end if;
  if v_row.status = 'uploaded' then
    -- Idempotent: a mobile client retrying a dropped response must not re-run this.
    return jsonb_build_object('success', true, 'duplicate', true, 'story_id', v_row.story_id);
  end if;
  if v_row.status not in ('initialized','uploading') then
    return jsonb_build_object('success', false, 'error', 'S0012');
  end if;

  -- These are the MEASURED facts, read out of R2 by the Worker's probe — not anything the
  -- browser claimed. `purge_key` is returned on every rejection so the caller can delete
  -- the object it just assembled rather than leaving it to bill someone.
  if v_duration is null or v_duration <= 0 or v_duration > 30 then
    update public.turismo_story_uploads
    set status = 'failed', failure_reason = 'duration_out_of_range', updated_at = now()
    where id = p_upload_id;
    return jsonb_build_object('success', false, 'error', 'duration_out_of_range',
                              'purge_key', v_row.r2_temp_key);
  end if;
  if v_width is null or v_height is null or v_width <= 0 or v_height <= 0
     or v_width > 1920 or v_height > 1920 then
    update public.turismo_story_uploads
    set status = 'failed', failure_reason = 'dimensions_out_of_range', updated_at = now()
    where id = p_upload_id;
    return jsonb_build_object('success', false, 'error', 'dimensions_out_of_range',
                              'purge_key', v_row.r2_temp_key);
  end if;
  if p_source_size_bytes is null or p_source_size_bytes <= 0
     or p_source_size_bytes > 30 * 1024 * 1024 then
    update public.turismo_story_uploads
    set status = 'failed', failure_reason = 'size_out_of_range', updated_at = now()
    where id = p_upload_id;
    return jsonb_build_object('success', false, 'error', 'size_out_of_range',
                              'purge_key', v_row.r2_temp_key);
  end if;

  update public.turismo_story_uploads
  set status = 'uploaded', source_size_bytes = p_source_size_bytes,
      completed_at = now(), updated_at = now()
  where id = p_upload_id;

  update public.turismo_posts
  set duration_seconds = round(v_duration, 2),
      width = v_width,
      height = v_height,
      source_size_bytes = p_source_size_bytes
  where id = v_row.story_id;

  return jsonb_build_object('success', true, 'story_id', v_row.story_id);
end;
$$;

-- Publishes the story: points the row at its final objects and makes it visible. This is
-- the ONLY thing that moves a story out of 'draft', and it is the moment the caption and
-- location the composer collected are written.
create or replace function public.story_video_attach_media(
  p_story_id uuid,
  p_video_path text,
  p_poster_url text,
  p_poster_path text,
  p_description text default null,
  p_latitude double precision default null,
  p_longitude double precision default null
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_row public.turismo_posts;
begin
  if v_user is null then
    return jsonb_build_object('success', false, 'error', 'S0001');
  end if;

  select * into v_row from public.turismo_posts
  where id = p_story_id and user_id = v_user
  for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'S0006');
  end if;
  if v_row.media_type <> 'video' then
    return jsonb_build_object('success', false, 'error', 'S0012');
  end if;

  -- The Worker owns the key layout; this refuses anything outside the story's own
  -- namespace so a compromised client cannot point a row at someone else's object.
  if p_video_path is null or p_video_path <> ('stories/video/' || p_story_id::text || '/video.mp4') then
    return jsonb_build_object('success', false, 'error', 'S0015');
  end if;
  if p_poster_path is null or p_poster_path <> ('stories/' || v_user::text || '/' || p_story_id::text || '/poster.webp') then
    return jsonb_build_object('success', false, 'error', 'S0015');
  end if;
  if p_poster_url is null or p_poster_url = '' then
    return jsonb_build_object('success', false, 'error', 'S0015');
  end if;

  update public.turismo_posts
  set video_path  = p_video_path,
      poster_path = p_poster_path,
      media_url   = p_poster_url,
      description = left(coalesce(p_description, ''), 2000),
      latitude    = p_latitude,
      longitude   = p_longitude,
      status      = 'ready',
      -- Restarted from publish time, not from when the upload began, so a slow upload does
      -- not eat into the 48h the story is actually visible for.
      expires_at  = now() + interval '2 days'
  where id = p_story_id;

  return jsonb_build_object('success', true, 'story_id', p_story_id);
end;
$$;

create or replace function public.story_video_abort_upload(
  p_upload_id uuid,
  p_reason text default 'cancelled'
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_row public.turismo_story_uploads;
begin
  if v_user is null then
    return jsonb_build_object('success', false, 'error', 'S0001');
  end if;

  select * into v_row
  from public.turismo_story_uploads
  where id = p_upload_id and user_id = v_user
  for update;

  if not found then
    return jsonb_build_object('success', true);
  end if;

  update public.turismo_story_uploads
  set status = 'aborted', failure_reason = left(coalesce(p_reason, 'cancelled'), 200),
      updated_at = now()
  where id = p_upload_id;

  -- Only a story that never became visible is removed. An abort arriving after a successful
  -- publish (a retried cancel, say) must not delete a live story.
  delete from public.turismo_posts
  where id = v_row.story_id and status = 'draft';

  return jsonb_build_object(
    'success', true,
    'purge_key', v_row.r2_temp_key,
    'multipart_id', v_row.r2_multipart_id
  );
end;
$$;

-- Same PUBLIC-pseudo-role revoke as above: these are all SECURITY DEFINER and must not be
-- reachable without a session.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.story_video_begin_upload(bigint, integer, text)',
    'public.story_video_record_upload_progress(uuid, text, integer, text)',
    'public.story_video_complete_upload(uuid, bigint, jsonb)',
    'public.story_video_attach_media(uuid, text, text, text, text, double precision, double precision)',
    'public.story_video_abort_upload(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public', fn);
    execute format('revoke all on function %s from anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Expiry sweep
-- ---------------------------------------------------------------------------
-- Unchanged in what it deletes, but drafts abandoned mid-upload now need collecting too:
-- they carry the normal 48h expires_at, so they fall out with everything else. The R2
-- objects are handled by the `stories/` lifecycle rule, not here — a Postgres function has
-- no way to reach R2, which is exactly why the old version left every story's image behind.
create or replace function public.delete_expired_turism_post()
returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_deleted bigint := 0;
begin
  delete from public.turismo_posts
  where expires_at is not null
    and expires_at <= now();

  get diagnostics v_deleted = row_count;

  -- Upload sessions cascade with their story. This only catches sessions whose story was
  -- already gone, plus the ones that never got one.
  delete from public.turismo_story_uploads
  where upload_expires_at < now() - interval '7 days';

  return v_deleted;
end;
$$;

comment on column public.turismo_posts.media_type is
  'image | video. Video stories carry video_path/poster_path and are played through the token-gated /story-media route.';
comment on column public.turismo_posts.status is
  'draft while a video is uploading, ready once attached. Every read path filters to ready.';
comment on column public.turismo_posts.video_path is
  'R2 object key (not a URL) under stories/video/{id}/. Expired by the stories/ R2 lifecycle rule.';
