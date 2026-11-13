-- Sons e ecrã. The four switches are optional booleans on the same account value.
-- Missing app_sounds, shorts_sound and stories_sound mean on. Missing shorts_advance means off.

create or replace function public.content_quality_prefs_valid(p jsonb)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select p is null or (
    jsonb_typeof(p) = 'object'
    and not exists (
      select 1 from jsonb_each(p) e
      where e.key not in (
          'less_mobile_data', 'high_upload', 'hdr_off', 'auto_manage',
          'app_sounds', 'shorts_sound', 'stories_sound', 'shorts_advance'
        )
         or jsonb_typeof(e.value) <> 'boolean'
    )
  )
$$;
revoke all on function public.content_quality_prefs_valid(jsonb) from public, anon, authenticated;

comment on column public.profiles.content_quality is
  'Settings for content quality and playback. NULL = never chosen. Booleans only: less_mobile_data, high_upload, hdr_off, auto_manage, app_sounds, shorts_sound, stories_sound, shorts_advance. auto_manage, app_sounds, shorts_sound and stories_sound absent mean on. shorts_advance absent means off.';
