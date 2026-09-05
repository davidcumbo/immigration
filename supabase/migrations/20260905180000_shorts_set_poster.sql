-- A Short's poster must be repairable after publication.
--
-- WHY
-- Attaching a poster went through `shorts_attach_media`, whose status guard accepts only
-- quarantined/validating/processing/ready. Once a Short is 'published' that call raises
-- S0012, so a poster that failed to upload the first time could NEVER be added — the Short
-- kept a blank placeholder tile forever, with no way back short of deleting and reposting.
--
-- That is exactly what happened to every Short posted from an iPhone: Safari cannot encode
-- WebP (it returns PNG), the poster route demanded WebP and answered 415, and by the time
-- anyone noticed the Short was already published and therefore unrepairable. The 415 is
-- fixed in the Worker; this makes the resulting damage recoverable, and makes any future
-- transient poster failure recoverable too.
--
-- This is the SECOND time the status guard has silently eaten posters — see
-- 20260826140000_shorts_fix_poster_attach_order.sql, which had to add 'ready' to the same
-- list for the same reason. Rather than widen that list again (and again), posters get their
-- own function with no state coupling at all: a thumbnail is presentation, and nothing about
-- it should depend on where the Short sits in its lifecycle.
--
-- SECURITY
-- Deliberately the narrowest function that can do the job. It writes poster_path and
-- thumbnail_path and NOTHING else — it cannot touch video_path, status, moderation_status,
-- visibility or counters, so it can never publish, un-reject, or re-point a Short at another
-- video. Authorization is the page's own team (the same boundary shorts_attach_media uses)
-- OR a moderator, since repairing a published Short is a moderation-surface action. Paths
-- are still constrained to the Short's own thumbnails prefix, so no caller can attach an
-- object belonging to a different Short.

create or replace function public.shorts_set_poster(
  p_short_id uuid,
  p_poster_path text,
  p_thumbnail_path text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_short public.shorts;
  v_prefix text;
begin
  select * into v_short from public.shorts where id = p_short_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'S0006');
  end if;
  -- A deleted Short is the one state where this stays refused: nothing about it should be
  -- edited, and writing to it would resurrect storage a takedown was meant to orphan.
  if v_short.deleted_at is not null then
    return jsonb_build_object('success', false, 'error', 'S0012');
  end if;

  if not (public.shorts_can_manage_page(v_short.business_page_id)
          or public.shorts_can_moderate()) then
    return jsonb_build_object('success', false, 'error', 'S0003');
  end if;

  -- Object-key manipulation guard, identical to shorts_attach_media's: the path must live
  -- under THIS Short's thumbnails prefix.
  v_prefix := format('shorts/thumbnails/%s/', p_short_id);
  if p_poster_path is null or left(p_poster_path, length(v_prefix)) <> v_prefix then
    return jsonb_build_object('success', false, 'error', 'S0015');
  end if;
  if p_thumbnail_path is not null
     and left(p_thumbnail_path, length(v_prefix)) <> v_prefix then
    return jsonb_build_object('success', false, 'error', 'S0015');
  end if;

  update public.shorts
     set poster_path    = p_poster_path,
         thumbnail_path = coalesce(p_thumbnail_path, p_poster_path)
   where id = p_short_id;

  -- Same state in and out — the audit row records WHO changed a published Short's
  -- presentation, which is the only reason this needs auditing at all.
  perform public.shorts_audit('poster_set', p_short_id, v_short.business_page_id,
    v_short.status, v_short.status, '{}'::jsonb);

  return jsonb_build_object('success', true, 'poster_path', p_poster_path);
end;
$$;

revoke all on function public.shorts_set_poster(uuid, text, text) from public;
revoke all on function public.shorts_set_poster(uuid, text, text) from anon;
grant execute on function public.shorts_set_poster(uuid, text, text) to authenticated;
