-- Settings › Qualidade dos conteúdos follows the ACCOUNT, the way the look and accessibility do.
-- Three switches: use less mobile data, upload at the higher quality, turn off HDR presentation.
-- The phone keeps a copy so the choice paints before the profile arrives; the account is what
-- another phone receives at sign-in.
--
-- profiles.content_quality (jsonb, NULL = never chosen):
--   { "less_mobile_data": bool, "high_upload": bool, "hdr_off": bool }
-- Every key optional; no other key; only real booleans (content_quality_prefs_valid).
--
-- Read: profiles_private, masked like accessibility (the row's owner and an administrator).
-- Write: account_set_content_quality(p_prefs) — auth.uid() only, no user id taken,
--        authenticated only, never anon.
--
-- ROLLBACK (as postgres, in one transaction):
--   alter table public.profiles drop constraint if exists profiles_content_quality_check;
--   alter table public.profiles drop column if exists content_quality;
--   drop function if exists public.account_set_content_quality(jsonb);
--   drop function if exists public.content_quality_prefs_valid(jsonb);
-- The view column stays: a view cannot lose a column in place. The restored client never reads it.

set local lock_timeout = '5s';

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
      where e.key not in ('less_mobile_data', 'high_upload', 'hdr_off')
         or jsonb_typeof(e.value) <> 'boolean'
    )
  )
$$;
revoke all on function public.content_quality_prefs_valid(jsonb) from public, anon, authenticated;

alter table public.profiles add column if not exists content_quality jsonb;
do $c$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'profiles_content_quality_check'
  ) then
    alter table public.profiles
      add constraint profiles_content_quality_check check (public.content_quality_prefs_valid(content_quality));
  end if;
end
$c$;
comment on column public.profiles.content_quality is
  'Settings › Qualidade dos conteúdos. NULL = never chosen. Booleans only: less_mobile_data, high_upload, hdr_off.';

create or replace function public.account_set_content_quality(p_prefs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_prefs is null or not public.content_quality_prefs_valid(p_prefs) then
    raise exception 'invalid content quality' using errcode = '22023';
  end if;
  update public.profiles set content_quality = p_prefs where id = v_uid;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.account_set_content_quality(jsonb) from public, anon;
grant execute on function public.account_set_content_quality(jsonb) to authenticated;

do $read$
declare
  v_def text;
  v_next text;
  v_pattern text := 'WHEN g\.full_record THEN p\.accessibility[[:space:]]+ELSE NULL::jsonb[[:space:]]+END AS accessibility';
  v_replacement text := 'WHEN g.full_record THEN p.accessibility ELSE NULL::jsonb END AS accessibility, CASE WHEN g.full_record THEN p.content_quality ELSE NULL::jsonb END AS content_quality';
begin
  if to_regclass('public.profiles_private') is null then
    return;
  end if;
  v_def := pg_catalog.pg_get_viewdef('public.profiles_private'::regclass, true);
  if position('p.content_quality' in v_def) > 0 then
    return;
  end if;
  if (select count(*) from regexp_matches(v_def, v_pattern, 'g')) <> 1 then
    raise exception 'profiles_private does not hold the accessibility column exactly once, refusing to add content_quality';
  end if;
  v_next := regexp_replace(v_def, v_pattern, v_replacement);
  execute format(
    'create or replace view %s with (security_barrier = true, security_invoker = false) as %s',
    'public.profiles_private', v_next);
end
$read$;
