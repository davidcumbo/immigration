-- HIMMIH Business and HIMMIH Ads follow the account's look — all four of them (the owner, 2026-11-07:
-- "Implementar também todos modos para funcionar no business e no ads"; "Os modos do business e do ads
-- devem obrigatoriamente seguir sempre o modo da conta do usuario").
--
-- profiles.theme holds 'dark', 'light', 'pink' or 'mono' since 20261106200000_profile_theme_pink_mono.sql.
--
-- Business: business_bootstrap returned the account's theme only when it was dark or light, and
-- business_set_preferences refused anything else, so an account in Pink opened Business in its last
-- dark/light look and could not save Pink from there. Both lists are widened in place (the same
-- surgical edit as 20261106190000: it refuses unless the old list appears exactly once, and does
-- nothing on a second run); the definitions it replaces are kept in business_rollback_20261107100000.
--
-- Ads: Ads Manager had no way to read or save the account's look (it kept its own on the device).
-- Two functions, called through the Ads gateway as the signed-in member (worker/ads/api.ts allowlist):
--   ads_account_preferences()      → { "theme": <the account's look> }
--   ads_set_account_theme(p_theme) → saves one of the four looks to the caller's own account.
-- Both act on auth.uid() only; neither takes a user id.
--
-- ROLLBACK (as postgres, in one transaction):
--   do $$ declare d jsonb; begin for d in select definition from public.business_rollback_20261107100000 loop execute d #>> '{}'; end loop; end $$;
--   drop table if exists public.business_rollback_20261107100000;
--   drop function if exists public.ads_account_preferences();
--   drop function if exists public.ads_set_account_theme(text);

set local lock_timeout = '5s';

create table if not exists public.business_rollback_20261107100000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.business_rollback_20261107100000 enable row level security;
revoke all on public.business_rollback_20261107100000 from public, anon, authenticated, service_role;

do $looks$
declare
  v_edit record;
  v_body text;
  v_def text;
  v_old_count int;
  v_new_count int;
begin
  for v_edit in
    select e.signature, e.old_list, e.new_list
      from (values
        ('public.business_set_preferences(text, text)',
         $l$p_theme not in ('dark', 'light')$l$,
         $l$p_theme not in ('dark', 'light', 'pink', 'mono')$l$),
        ('public.business_bootstrap()',
         $l$p.theme in ('dark', 'light')$l$,
         $l$p.theme in ('dark', 'light', 'pink', 'mono')$l$)
      ) as e(signature, old_list, new_list)
  loop
    if to_regprocedure(v_edit.signature) is null then
      raise exception '% does not exist: apply the HIMMIH Business migrations first', v_edit.signature;
    end if;
    select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_edit.signature);
    v_old_count := (length(v_body) - length(replace(v_body, v_edit.old_list, ''))) / length(v_edit.old_list);
    v_new_count := (length(v_body) - length(replace(v_body, v_edit.new_list, ''))) / length(v_edit.new_list);

    if v_new_count = 1 and v_old_count = 0 then
      continue; -- already applied
    end if;
    if not (v_old_count = 1 and v_new_count = 0) then
      raise exception '% does not hold the theme list 20261107100000 edits exactly once (found % old, % new), refusing to replace it',
        v_edit.signature, v_old_count, v_new_count;
    end if;

    v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_edit.signature));
    insert into public.business_rollback_20261107100000 (signature, definition)
    values (v_edit.signature, to_jsonb(v_def))
    on conflict (signature) do nothing;
    execute replace(v_def, v_edit.old_list, v_edit.new_list);
  end loop;
end
$looks$;

-- Ads Manager: the account's look, read and saved by the member themself.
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
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  select p.theme into v_theme from public.profiles p where p.id = v_uid;
  return jsonb_build_object('theme', case when v_theme in ('dark', 'light', 'pink', 'mono') then v_theme end);
end;
$$;

create or replace function public.ads_set_account_theme(p_theme text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  if p_theme is null or p_theme not in ('dark', 'light', 'pink', 'mono') then
    raise exception 'ads: invalid appearance' using errcode = '22023';
  end if;
  update public.profiles set theme = p_theme where id = v_uid;
  return jsonb_build_object('ok', true, 'theme', p_theme);
end;
$$;

revoke all on function public.ads_account_preferences() from public, anon;
revoke all on function public.ads_set_account_theme(text) from public, anon;
grant execute on function public.ads_account_preferences() to authenticated;
grant execute on function public.ads_set_account_theme(text) to authenticated;

comment on column public.profiles.theme is
  'The account''s look on immitrip.com, HIMMIH Business and HIMMIH Ads: dark, light, pink or mono (src/lib/themeModes.ts).';

NOTIFY pgrst, 'reload schema';
