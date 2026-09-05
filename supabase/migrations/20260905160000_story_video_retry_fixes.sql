-- Video stories: make a retry possible.
--
-- Found from production edge logs after a real posting attempt from an iPhone. The upload
-- itself worked end to end (begin -> parts -> complete all 200), but publishing failed, and
-- then EVERY retry answered a raw 409 that no error message could explain.
--
-- THE 409
-- `story_video_begin_upload` only resumed a session whose status was 'initialized' or
-- 'uploading'. Once `story_video_complete_upload` had moved it to 'uploaded' — which is
-- exactly the state a session is in when the video is safely stored but the publish step
-- failed — the resume branch was skipped and the function fell through to its INSERT. That
-- INSERT reuses the caller's idempotency key, which collides with
-- `turismo_story_uploads_idempotency_uidx`, so PostgREST returned 409 before the function's
-- own error handling could say anything useful. The composer holds ONE key per story, so
-- the user was permanently stuck: every attempt hit the same wall.
--
-- Two changes:
--   1. 'uploaded' now RESUMES. The client skips the parts it already sent, gets the
--      idempotent duplicate answer from complete, and carries straight on to the poster and
--      publish steps — which is precisely the recovery this case needs, and it re-sends none
--      of the video.
--   2. Any other stale session (aborted, failed, expired, or simply past its 30-minute
--      window) RELEASES its idempotency key instead of leaving it to collide. A fresh
--      attempt then starts cleanly rather than failing forever.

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
    where user_id = v_user and idempotency_key = p_idempotency_key
    for update;

    if found then
      -- 'uploaded' is included deliberately: the video is already in R2 and validated, and
      -- the caller is retrying because a LATER step (poster, publish) failed. Handing the
      -- session back lets it finish without re-sending a byte.
      if v_existing.status in ('initialized', 'uploading', 'uploaded')
         and v_existing.upload_expires_at > now() then
        return jsonb_build_object(
          'success', true, 'resumed', true,
          'upload_id', v_existing.id, 'story_id', v_existing.story_id,
          'temp_key', v_existing.r2_temp_key, 'multipart_id', v_existing.r2_multipart_id,
          'part_size_bytes', v_existing.part_size_bytes, 'parts_total', v_existing.parts_total,
          'parts', v_existing.parts, 'expires_at', v_existing.upload_expires_at
        );
      end if;

      -- Not resumable any more. Release the key so the INSERT below cannot collide with the
      -- partial unique index — that collision is what produced the unexplainable 409.
      update public.turismo_story_uploads
      set idempotency_key = null, updated_at = now()
      where id = v_existing.id;
    end if;
  end if;

  if (select count(*) from public.turismo_story_uploads
      where user_id = v_user
        and status in ('initialized','uploading')
        and upload_expires_at > now()) >= 2 then
    return jsonb_build_object('success', false, 'error', 'S0007');
  end if;

  if (select count(*) from public.turismo_story_uploads
      where user_id = v_user and created_at > now() - interval '24 hours') >= 20 then
    return jsonb_build_object('success', false, 'error', 'S0008');
  end if;

  v_story_id  := gen_random_uuid();
  v_upload_id := gen_random_uuid();
  v_parts     := greatest(1, ceil(p_declared_size_bytes::numeric / p_part_size_bytes)::integer);
  v_temp_key  := 'stories/temp/' || v_user::text || '/' || v_upload_id::text || '/source';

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

revoke all on function public.story_video_begin_upload(bigint, integer, text) from public;
revoke all on function public.story_video_begin_upload(bigint, integer, text) from anon;
grant execute on function public.story_video_begin_upload(bigint, integer, text) to authenticated;

-- The poster's stored object is no longer guaranteed to be WebP (Safari cannot produce it —
-- see worker/storyVideo.ts), so the path check has to allow the format the browser actually
-- managed. The extension is nominal; R2 stores the real Content-Type and that is what every
-- consumer reads. Everything else about the check is unchanged: the path must still be
-- exactly the one the Worker derives for THIS user and THIS story, so a client still cannot
-- point a row at somebody else's object.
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
  v_prefix text;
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

  if p_video_path is null or p_video_path <> ('stories/video/' || p_story_id::text || '/video.mp4') then
    return jsonb_build_object('success', false, 'error', 'S0015');
  end if;

  v_prefix := 'stories/' || v_user::text || '/' || p_story_id::text || '/poster.';
  if p_poster_path is null
     or p_poster_path not in (v_prefix || 'webp', v_prefix || 'jpg', v_prefix || 'png') then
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
      expires_at  = now() + interval '2 days'
  where id = p_story_id;

  return jsonb_build_object('success', true, 'story_id', p_story_id);
end;
$$;

revoke all on function public.story_video_attach_media(uuid, text, text, text, text, double precision, double precision) from public;
revoke all on function public.story_video_attach_media(uuid, text, text, text, text, double precision, double precision) from anon;
grant execute on function public.story_video_attach_media(uuid, text, text, text, text, double precision, double precision) to authenticated;
