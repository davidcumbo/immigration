-- Text placement for the cover and for each slide.
--
-- Both default to 'center' on purpose: that is the platform default the composer
-- starts every new cover/slide at, so existing rows read back exactly as they
-- already render and no backfill is needed.

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS text_align text NOT NULL DEFAULT 'center'
    CHECK (text_align IN ('left','center','right')),
  ADD COLUMN IF NOT EXISTS vertical_align text NOT NULL DEFAULT 'center'
    CHECK (vertical_align IN ('top','center','bottom'));

ALTER TABLE public.post_slides
  ADD COLUMN IF NOT EXISTS text_align text NOT NULL DEFAULT 'center'
    CHECK (text_align IN ('left','center','right')),
  ADD COLUMN IF NOT EXISTS vertical_align text NOT NULL DEFAULT 'center'
    CHECK (vertical_align IN ('top','center','bottom'));

-- Carry the two new fields through the slide-writing RPC. Unrecognised values
-- fall back to 'center' rather than raising, so a stale client can never fail a
-- save over presentation metadata; the CHECK constraints remain the hard floor.
CREATE OR REPLACE FUNCTION public.save_post_slides(p_post_id uuid, p_slides jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_author uuid;
  v_count integer;
  v_inserted integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_slides is not null and jsonb_typeof(p_slides) <> 'array' then
    raise exception 'p_slides must be a JSON array' using errcode = '22023';
  end if;

  select author_id into v_author from public.posts where id = p_post_id;
  if v_author is null then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;

  if v_author <> v_uid and not (select public.is_admin()) then
    raise exception 'Only the post author can edit its slides' using errcode = '42501';
  end if;

  v_count := coalesce(jsonb_array_length(coalesce(p_slides, '[]'::jsonb)), 0);
  if v_count > 20 then
    raise exception 'A post can have at most 20 slides' using errcode = '22023';
  end if;

  delete from public.post_slides where post_id = p_post_id;

  if v_count > 0 then
    insert into public.post_slides (post_id, position, background_color, title, content, text_align, vertical_align)
    select
      p_post_id,
      (t.ord - 1)::integer,
      coalesce(nullif(btrim(t.s ->> 'background_color'), ''), '#1B4551'),
      nullif(btrim(coalesce(t.s ->> 'title', '')), ''),
      nullif(btrim(coalesce(t.s ->> 'content', '')), ''),
      case when t.s ->> 'text_align' in ('left','center','right') then t.s ->> 'text_align' else 'center' end,
      case when t.s ->> 'vertical_align' in ('top','center','bottom') then t.s ->> 'vertical_align' else 'center' end
    from jsonb_array_elements(p_slides) with ordinality as t(s, ord);

    get diagnostics v_inserted = row_count;
  end if;

  return v_inserted;
end;
$function$;
