-- Video stories: the size is the limit that matters; the duration ceiling moves to 30 minutes.
--
-- Owner's decision (2026-10-05): a story video may run up to thirty minutes, and what bounds
-- it is megabytes. The browser compresses each clip to fit the byte budget, lowering the
-- resolution as the clip gets longer; the Worker measures the uploaded bytes and enforces the
-- delivery profile; and these two functions are the database's own copy of the same limits,
-- so neither a modified client nor a Worker bug can get a larger or longer video recorded.
--
--   declared / assembled size   30 MB  -> 50 MB
--   measured duration           30 s   -> 1800 s
--
-- Both bodies are the live definitions (pg_get_functiondef) with only those numbers changed.
-- Keep in step with STORY_VIDEO_LIMITS (worker/storyVideo.ts) and STORY_VIDEO_FORMAT
-- (src/lib/storyVideoUpload.ts).

CREATE OR REPLACE FUNCTION public.story_video_begin_upload(p_declared_size_bytes bigint, p_part_size_bytes integer, p_idempotency_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
     or p_declared_size_bytes > 50 * 1024 * 1024 then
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
$function$;

CREATE OR REPLACE FUNCTION public.story_video_complete_upload(p_upload_id uuid, p_source_size_bytes bigint, p_media jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  if v_duration is null or v_duration <= 0 or v_duration > 1800 then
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
     or p_source_size_bytes > 50 * 1024 * 1024 then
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
$function$;
