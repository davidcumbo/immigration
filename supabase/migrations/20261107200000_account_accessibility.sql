-- The member's accessibility choices follow the ACCOUNT, as the look does (the owner, 2026-11-07: "a escolha
-- de acessibilidade está ficando gravado no dispositivo e não na base de dados, como acontece com os modos …
-- melhor corrigir"). Until now Settings › Acessibilidade (text size, reading spacing, high contrast, reduce
-- motion and the "Ajuste padrão para a visão") lived only in each browser's storage, per device and per site.
--
-- profiles.accessibility (jsonb, NULL = never chosen):
--   { "text_scale": 1 | 1.15 | 1.3 | 1.5 | 1.75 | 2, "reading_spacing": bool, "high_contrast": bool,
--     "reduce_motion": bool, "vision_preset": bool }
-- Every key optional; no other key, no other value (profiles_accessibility_check, accessibility_prefs_valid).
--
-- Read:  immitrip.com — the profile the session already loads (session_bootstrap → profiles_private, which
--        gains the column at its end); HIMMIH Business — business_bootstrap (edited in place, like
--        20261107140000); HIMMIH Ads — ads_account_preferences.
-- Write: account_set_accessibility(p_prefs) — the caller's own row only (auth.uid(); no user id taken),
--        authenticated only, never anon — reached from Business and Ads as business_set_accessibility and
--        ads_set_account_accessibility (their gateways' prefixes). immitrip.com saves it with the same
--        own-row profiles update that saves the look (src/lib/accountPreferences.ts); the CHECK guards both.
--
-- ROLLBACK (as postgres, in one transaction):
--   do $$ declare d jsonb; begin for d in select definition from public.accessibility_rollback_20261107200000 loop execute d #>> '{}'; end loop; end $$;
--   (restores business_bootstrap and ads_account_preferences; then)
--   drop table if exists public.accessibility_rollback_20261107200000;
--   drop function if exists public.business_set_accessibility(jsonb);
--   drop function if exists public.ads_set_account_accessibility(jsonb);
--   drop function if exists public.account_set_accessibility(jsonb);
-- The column, its CHECK and profiles_private's last column STAY: a view cannot lose a column in place
-- (dropping and recreating profiles_private would drop its grants), and the restored code never reads them.
-- Roll the frontend back FIRST (it is what writes the column), then this.

set local lock_timeout = '5s';

create table if not exists public.accessibility_rollback_20261107200000 (
  object text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.accessibility_rollback_20261107200000 enable row level security;
revoke all on public.accessibility_rollback_20261107200000 from public, anon, authenticated, service_role;

-- ── the value and its rule ───────────────────────────────────────────────────────────────────────────
create or replace function public.accessibility_prefs_valid(p jsonb)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select p is null or (
    jsonb_typeof(p) = 'object'
    and not exists (
      select 1 from jsonb_each(p) e
      where e.key not in ('text_scale', 'reading_spacing', 'high_contrast', 'reduce_motion', 'vision_preset')
         or (e.key = 'text_scale' and (jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not in (1, 1.15, 1.3, 1.5, 1.75, 2)))
         or (e.key <> 'text_scale' and jsonb_typeof(e.value) <> 'boolean')
    )
  )
$$;
revoke all on function public.accessibility_prefs_valid(jsonb) from public, anon;
grant execute on function public.accessibility_prefs_valid(jsonb) to authenticated, service_role;

alter table public.profiles add column if not exists accessibility jsonb;
do $c$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_accessibility_check') then
    alter table public.profiles add constraint profiles_accessibility_check check (public.accessibility_prefs_valid(accessibility));
  end if;
end
$c$;
comment on column public.profiles.accessibility is
  'Settings › Acessibilidade, on every device and on immitrip.com, HIMMIH Business and HIMMIH Ads (src/lib/accountAccessibility.ts). NULL = never chosen.';

-- ── write: the caller's own account only ─────────────────────────────────────────────────────────────
create or replace function public.account_set_accessibility(p_prefs jsonb)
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
  if p_prefs is null or not public.accessibility_prefs_valid(p_prefs) then
    raise exception 'invalid accessibility preferences' using errcode = '22023';
  end if;
  update public.profiles set accessibility = p_prefs where id = v_uid;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.account_set_accessibility(jsonb) from public, anon;
grant execute on function public.account_set_accessibility(jsonb) to authenticated;

-- The names the Business and Ads gateways allow (worker/business/api.ts and worker/ads/api.ts accept only
-- their own prefix): the same write, for the same caller.
create or replace function public.business_set_accessibility(p_prefs jsonb)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$ select public.account_set_accessibility(p_prefs) $$;
create or replace function public.ads_set_account_accessibility(p_prefs jsonb)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$ select public.account_set_accessibility(p_prefs) $$;
revoke all on function public.business_set_accessibility(jsonb) from public, anon;
revoke all on function public.ads_set_account_accessibility(jsonb) from public, anon;
grant execute on function public.business_set_accessibility(jsonb) to authenticated;
grant execute on function public.ads_set_account_accessibility(jsonb) to authenticated;

-- ── read: the three places the account's preferences already travel ─────────────────────────────────
do $read$
declare
  v_def text;
  v_old text;
  v_new text;
  v_count int;
begin
  -- 1. immitrip.com: profiles_private (session_bootstrap's to_jsonb(row)) gains the column at its end.
  if to_regclass('public.profiles_private') is not null then
    v_def := pg_catalog.pg_get_viewdef('public.profiles_private'::regclass, true);
    if position('accessibility' in v_def) = 0 then
      v_old := E'destination_country\n   FROM profiles p';
      v_count := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
      if v_count <> 1 then
        raise exception 'profiles_private does not end with destination_country exactly once (found %), refusing to replace it', v_count;
      end if;
      -- Not kept for a rollback: a view cannot lose a column in place, and the restored code ignores it.
      -- Built with format() so the view's source of truth stays the migration that defines it statically
      -- (src/test/migrations.ts reads the latest literal definition).
      execute format('create or replace view %s with (security_barrier = true, security_invoker = false) as %s',
        'public.profiles_private', replace(v_def, v_old, E'destination_country,\n    accessibility\n   FROM profiles p'));
    end if;
  end if;

  -- 2. HIMMIH Business: business_bootstrap returns it beside the look.
  if to_regprocedure('public.business_bootstrap()') is not null then
    v_def := pg_catalog.pg_get_functiondef('public.business_bootstrap()'::regprocedure);
    v_old := $l$'theme', case when p.theme in ('dark', 'light', 'pink', 'mono') then p.theme end,$l$;
    v_new := $l$'accessibility', p.accessibility, 'theme', case when p.theme in ('dark', 'light', 'pink', 'mono') then p.theme end,$l$;
    if position(v_new in v_def) = 0 then
      v_count := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
      if v_count <> 1 then
        raise exception 'business_bootstrap() does not hold the theme line 20261107200000 edits exactly once (found %), refusing to replace it', v_count;
      end if;
      insert into public.accessibility_rollback_20261107200000 (object, definition)
      values ('function public.business_bootstrap()', to_jsonb(v_def))
      on conflict (object) do nothing;
      execute replace(v_def, v_old, v_new);
    end if;
  end if;

  -- 3. HIMMIH Ads: ads_account_preferences returns it beside the look (20261107140000's function).
  if to_regprocedure('public.ads_account_preferences()') is not null then
    insert into public.accessibility_rollback_20261107200000 (object, definition)
    values ('function public.ads_account_preferences()', to_jsonb(pg_catalog.pg_get_functiondef('public.ads_account_preferences()'::regprocedure)))
    on conflict (object) do nothing;
  end if;
end
$read$;

create or replace function public.ads_account_preferences()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_theme text;
  v_access jsonb;
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  select p.theme, p.accessibility into v_theme, v_access from public.profiles p where p.id = v_uid;
  return jsonb_build_object('theme', case when v_theme in ('dark', 'light', 'pink', 'mono') then v_theme end, 'accessibility', v_access);
end;
$$;
revoke all on function public.ads_account_preferences() from public, anon;
grant execute on function public.ads_account_preferences() to authenticated;

NOTIFY pgrst, 'reload schema';
