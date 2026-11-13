-- Gerência automática de dados is the default. An older account that never stored
-- auto_manage stays valid: the key is optional, and only a real boolean is accepted.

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
      where e.key not in ('less_mobile_data', 'high_upload', 'hdr_off', 'auto_manage')
         or jsonb_typeof(e.value) <> 'boolean'
    )
  )
$$;
revoke all on function public.content_quality_prefs_valid(jsonb) from public, anon, authenticated;

comment on column public.profiles.content_quality is
  'Settings › Qualidade dos conteúdos. NULL = never chosen. Booleans only: less_mobile_data, high_upload, hdr_off, auto_manage. auto_manage absent means on.';
