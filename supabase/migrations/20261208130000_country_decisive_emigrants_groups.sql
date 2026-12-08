-- One Comunidade group per ISO destination: "Emigrantes Décisivos { país }".
-- Idempotent ensure RPC (service_role); backfill all path_country_codes rows.
-- Listed in discovery/search: system_key stays NULL (not the event_chat shell).

-- ---------------------------------------------------------------------------
-- Uniqueness: at most one auto group per host country for this category.
-- ---------------------------------------------------------------------------
create unique index if not exists community_groups_emigrantes_decisivos_host_uidx
  on public.community_groups (host_country_code)
  where category = 'emigrantes_decisivos' and system_key is null;

-- ---------------------------------------------------------------------------
-- Flag emoji from ISO 3166-1 alpha-2 (internal helper).
-- ---------------------------------------------------------------------------
create or replace function public.iso2_flag_emoji(p_iso2 text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when p_iso2 is null or length(btrim(p_iso2)) <> 2 then null
    else chr(127397 + ascii(upper(substring(btrim(p_iso2) from 1 for 1))))
       || chr(127397 + ascii(upper(substring(btrim(p_iso2) from 2 for 1))))
  end;
$$;

revoke all on function public.iso2_flag_emoji(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Platform owner for system-created groups (same pattern as event_chat_shell_id).
-- ---------------------------------------------------------------------------
create or replace function public.platform_group_bootstrap_owner()
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid;
begin
  select p.id into v_owner
  from public.profiles p
  where exists (
    select 1 from public.user_roles ur
    where ur.user_id = p.id and ur.role = 'admin'
  )
  order by p.created_at asc nulls last
  limit 1;
  if v_owner is null then
    select p.id into v_owner from public.profiles p order by p.created_at asc nulls last limit 1;
  end if;
  if v_owner is null then
    raise exception 'platform group bootstrap requires a profile owner' using errcode = 'P0001';
  end if;
  return v_owner;
end;
$$;

revoke all on function public.platform_group_bootstrap_owner() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Ensure one group for a destination ISO2 code.
-- ---------------------------------------------------------------------------
create or replace function public.country_decisive_emigrants_ensure_group(p_iso2 text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_iso text := upper(btrim(coalesce(p_iso2, '')));
  v_country_id uuid;
  v_country_name text;
  v_name text;
  v_id uuid;
  v_owner uuid;
  v_created boolean := false;
begin
  if v_iso = '' or length(v_iso) <> 2 then
    raise exception 'iso2 required' using errcode = '22023';
  end if;

  select pc.country_id, c.name
    into v_country_id, v_country_name
  from public.path_country_codes pc
  join public.countries c on c.id = pc.country_id
  where pc.iso2 = v_iso;
  if v_country_id is null then
    raise exception 'unknown iso2 %', v_iso using errcode = '22023';
  end if;

  v_name := 'Emigrantes Décisivos ' || v_country_name;

  select g.id into v_id
  from public.community_groups g
  where g.category = 'emigrantes_decisivos'
    and g.host_country_code = v_iso
    and g.system_key is null
  limit 1;

  if v_id is null then
    select g.id into v_id
    from public.community_groups g
    where g.name = v_name
      and g.system_key is null
    limit 1;

    if v_id is not null then
      update public.community_groups
         set category = 'emigrantes_decisivos',
             host_country_code = v_iso,
             description = coalesce(
               nullif(btrim(description), ''),
               'Comunidade oficial para emigrantes que decidiram viver em ' || v_country_name || '.'
             ),
             flag = coalesce(nullif(btrim(flag), ''), public.iso2_flag_emoji(v_iso))
       where id = v_id;
    end if;
  end if;

  if v_id is null then
    v_owner := public.platform_group_bootstrap_owner();
    insert into public.community_groups (
      name,
      description,
      created_by,
      category,
      color,
      flag,
      host_country_code,
      member_count,
      members_count
    ) values (
      v_name,
      'Comunidade oficial para emigrantes que decidiram viver em ' || v_country_name || '.',
      v_owner,
      'emigrantes_decisivos',
      '#1d9bf0',
      public.iso2_flag_emoji(v_iso),
      v_iso,
      0,
      0
    )
    on conflict (host_country_code)
      where category = 'emigrantes_decisivos' and system_key is null
    do nothing
    returning id into v_id;

    if v_id is not null then
      v_created := true;
    else
      select g.id into v_id
      from public.community_groups g
      where g.category = 'emigrantes_decisivos'
        and g.host_country_code = v_iso
        and g.system_key is null
      limit 1;
    end if;
  end if;

  if v_id is null then
    raise exception 'country_decisive_emigrants_ensure_group failed for %', v_iso using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'id', v_id,
    'name', v_name,
    'host_country_code', v_iso,
    'created', v_created
  );
end;
$$;

comment on function public.country_decisive_emigrants_ensure_group(text) is
  'Ensures the destination community group Emigrantes Décisivos {country}. Idempotent; service_role only.';

revoke all on function public.country_decisive_emigrants_ensure_group(text) from public, anon, authenticated;
grant execute on function public.country_decisive_emigrants_ensure_group(text) to service_role;

-- ---------------------------------------------------------------------------
-- Backfill helper: all product countries.
-- ---------------------------------------------------------------------------
create or replace function public.country_decisive_emigrants_ensure_all()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_was_created boolean;
  v_created integer := 0;
  v_total integer := 0;
  r record;
begin
  for r in
    select pc.iso2
    from public.path_country_codes pc
    order by pc.iso2
  loop
    v_total := v_total + 1;
    v_was_created := coalesce((public.country_decisive_emigrants_ensure_group(r.iso2)->>'created')::boolean, false);
    if v_was_created then
      v_created := v_created + 1;
    end if;
  end loop;

  return jsonb_build_object('countries', v_total, 'created', v_created);
end;
$$;

comment on function public.country_decisive_emigrants_ensure_all() is
  'Ensures Emigrantes Décisivos groups for every path_country_codes row. Idempotent backfill.';

revoke all on function public.country_decisive_emigrants_ensure_all() from public, anon, authenticated;
grant execute on function public.country_decisive_emigrants_ensure_all() to service_role;

-- ---------------------------------------------------------------------------
-- Search: destination facet follows host_country_code; hide event_chat shell.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_project_entity(p_entity_type text, p_entity_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_visible boolean := false;
  v_owner uuid;
  v_title text;
  v_summary text;
  v_extra text;
  v_category text;
  v_country text;
  v_city text;
  v_language text;
  v_thumb text;
  v_link text;
  v_created timestamptz;
  v_updated timestamptz;
BEGIN
  IF p_entity_id IS NULL THEN RETURN; END IF;

  -- Delegated: soft delete makes this branch's visibility rule non-trivial, and it is the
  -- one branch another team actively adds state columns to.
  IF p_entity_type = 'help_request' THEN
    PERFORM public.search_project_help_request(p_entity_id);
    RETURN;
  END IF;

  CASE p_entity_type
    WHEN 'profile' THEN
      SELECT p.id,
             NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now()),
             p.full_name, p.bio,
             concat_ws(' ', p.username, p.profession,
                       array_to_string(coalesce(p.interests, '{}'::text[]), ' '),
                       array_to_string(coalesce(p.spoken_languages, '{}'::text[]), ' ')),
             p.profession, coalesce(p.country, p.origin_country),
             coalesce(p.current_city, p.origin_city), p.preferred_language,
             p.avatar_url, '/profile/' || p.id::text, p.created_at, p.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_language, v_thumb, v_link, v_created, v_updated
        FROM public.profiles p WHERE p.id = p_entity_id;

    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       array_to_string(coalesce(p.hashtags, '{}'::text[]), ' '), p.route_phrase,
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce((select pm.moderated_at from public.post_moderation pm where pm.post_id = p.id), p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;

    WHEN 'community_group' THEN
      SELECT g.created_by, g.system_key IS NULL, g.name, g.description,
             concat_ws(' ', g.category, g.country_code, g.host_country_code), g.category,
             coalesce(lower(g.host_country_code), g.country_code),
             g.banner_url, '/chat-group/' || g.id::text, g.created_at, g.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_thumb, v_link, v_created, v_updated
        FROM public.community_groups g WHERE g.id = p_entity_id;

    WHEN 'business' THEN
      SELECT b.owner_id,
             b.status = 'active'
               AND (b.deactivated_until IS NULL OR b.deactivated_until < now()),
             coalesce(b.business_name, b.name), b.bio,
             concat_ws(' ', b.category, array_to_string(coalesce(b.categories, '{}'::text[]), ' '),
                       b.address, b.public_id,
                       public.search_business_category_terms(array_append(coalesce(b.categories, '{}'::text[]), b.category))),
             coalesce(b.category, b.categories[1]), b.address, b.logo_url,
             '/specialists/' || b.id::text, b.created_at, coalesce(b.updated_at, b.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_city,
             v_thumb, v_link, v_created, v_updated
        FROM public.business_profiles b WHERE b.id = p_entity_id;

    WHEN 'service' THEN
      SELECT b.owner_id,
             public.service_is_listed(s.status, s.paused, s.archived_at)
             AND public.business_is_listed(b.status, b.deactivated_until),
             coalesce(nullif(btrim(s.title), ''), s.name), s.description,
             concat_ws(' ', s.duration, coalesce(b.business_name, b.name)),
             '/specialists/' || coalesce(s.business_id::text, '') || '?tab=services',
             s.created_at, coalesce(s.moderated_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_link, v_created, v_updated
        FROM public.services s
        LEFT JOIN public.business_profiles b ON b.id = s.business_id
       WHERE s.id = p_entity_id;

    WHEN 'job' THEN
      -- HIMMIH Talent: only open jobs of active organizations are visible.
      SELECT j.created_by, public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at), j.title, j.description,
             concat_ws(' ', j.city, j.country_code, o.name), j.country_code, j.city,
             '/jobs/' || j.id::text, coalesce(j.published_at, j.created_at), j.updated_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_country, v_city,
             v_link, v_created, v_updated
        FROM public.talent_jobs j JOIN public.organizations o ON o.id = j.organization_id
       WHERE j.id = p_entity_id;

    WHEN 'accommodation' THEN
      SELECT a.owner_id, a.status = 'active', a.title, a.description,
             concat_ws(' ', a.property_type, a.location_city, a.location_country,
                       array_to_string(coalesce(a.amenities, '{}'::text[]), ' ')),
             a.property_type, a.location_country, a.location_city,
             (coalesce(a.images, '{}'::text[]))[1],
             '/accommodations/' || a.id::text, a.created_at,
             coalesce(a.moderated_at, a.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_thumb, v_link, v_created, v_updated
        FROM public.accommodations a WHERE a.id = p_entity_id;

    WHEN 'scholarship' THEN
      SELECT true, s.title, s.requirements,
             concat_ws(' ', s.provider, s.education_level, s.funding_type, s.country),
             s.education_level, s.country, '/statistics/' || s.id::text,
             s.created_at, s.created_at
        INTO v_visible, v_title, v_summary, v_extra, v_category, v_country, v_link,
             v_created, v_updated
        FROM public.scholarships s WHERE s.id = p_entity_id;

    WHEN 'event' THEN
      SELECT e.organizer_id, true, e.title, e.description,
             concat_ws(' ', e.category, e.venue_name, e.address, e.city, c.name),
             e.category, c.name, e.city, '/eventos/' || e.id::text,
             e.created_at, e.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_link, v_created, v_updated
        FROM public.events e
        LEFT JOIN public.countries c ON c.id = e.country_id
       WHERE e.id = p_entity_id;

    WHEN 'market_item' THEN
      SELECT m.seller_id, m.status = 'active', m.name,
             regexp_replace(coalesce(m.description, ''), '\s*(\[cat:[a-z_]+\])?(\[cur:[A-Z]+\])?\s*$', ''),
             concat_ws(' ', m.category, m.subcategory, m.brand, o.name, p.full_name, p.username),
             m.category, m.image, '/market/' || m.id::text, m.created_at,
             coalesce(m.updated_at, m.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.market_items m
        LEFT JOIN public.profiles p ON p.id = m.seller_id
        LEFT JOIN public.organizations o ON o.id = m.organization_id
       WHERE m.id = p_entity_id;

    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name, array_to_string(coalesce(s.hashtags, '{}'::text[]), ' '),
                       s.route_phrase, 'short shorts video vídeo vídeos reels curto'),
             s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;

    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000), 'artigo article conteudo content'),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;

    WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || c.id::text
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c WHERE c.id = p_entity_id;

    ELSE
      RETURN;
  END CASE;

  IF NOT FOUND OR NOT coalesce(v_visible, false) THEN
    PERFORM public.search_doc_remove(p_entity_type, p_entity_id);
  ELSE
    PERFORM public.search_doc_upsert(
      p_entity_type, p_entity_id, v_owner, v_title, v_summary, v_extra,
      v_category, v_country, v_city, v_language, 'public', v_thumb, v_link,
      v_created, v_updated
    );
  END IF;
END;
$function$;

revoke all on function public.search_project_entity(text, uuid) from public, anon, authenticated;

drop trigger if exists search_sync_community_groups on public.community_groups;
create trigger search_sync_community_groups after insert or delete or update of
  name, description, category, country_code, host_country_code, banner_url, created_by, system_key
  on public.community_groups for each row execute function public.search_sync_row();


-- ---------------------------------------------------------------------------
-- Backfill every destination country (idempotent).
-- ---------------------------------------------------------------------------
select public.country_decisive_emigrants_ensure_all();

do $check$
declare
  v_codes integer;
  v_groups integer;
begin
  select count(*) into v_codes from public.path_country_codes;
  select count(*) into v_groups
  from public.community_groups g
  where g.category = 'emigrantes_decisivos'
    and g.system_key is null
    and g.host_country_code is not null;

  if v_groups is distinct from v_codes then
    raise exception 'emigrantes_decisivos backfill: expected % groups, got %', v_codes, v_groups;
  end if;

  if exists (
    select 1
    from public.path_country_codes pc
    where not exists (
      select 1 from public.community_groups g
      where g.category = 'emigrantes_decisivos'
        and g.host_country_code = pc.iso2
        and g.system_key is null
    )
  ) then
    raise exception 'emigrantes_decisivos backfill: missing host for at least one iso2';
  end if;
end
$check$;

notify pgrst, 'reload schema';
