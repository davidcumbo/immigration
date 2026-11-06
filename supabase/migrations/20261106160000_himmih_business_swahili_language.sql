-- HIMMIH Business — Kiswahili as an account language (owner's request, 2026-11-06: Kiswahili in
-- HIMMIH, HIMMIH Ads and HIMMIH Business).
--
-- Business now offers Kiswahili ('sw', src/business/i18n/language.ts). A language the member picks
-- there is saved to their HIMMIH account (profiles.preferred_language, by business_set_preferences)
-- and adopted the next time Business loads (business_bootstrap). Both only knew en/pt/es/fr, so the
-- pick was refused and the account's old language came back on every load. This widens exactly
-- those two lists, nothing else:
--   * every other reader of preferred_language already falls back for a language it has no text for
--     (the notices write Portuguese; Panfilo's tables keep their four languages);
--   * HIMMIH keeps an account language it does not offer yet instead of overwriting it with the
--     device's (src/lib/accountPreferences.ts), so a Kiswahili pick survives a visit to immitrip.com.
--
-- Surgical on purpose: each function is edited in place, one list replaced by the same list plus
-- 'sw', so whatever else production holds in those bodies is kept. It refuses (and changes nothing)
-- unless the old list appears exactly once; on a second run it finds the new list and does nothing.
-- The definitions it replaces are kept in business_rollback_20261106160000.
--
-- ROLLBACK (as postgres, in one transaction):
--   do $$ declare d jsonb; begin for d in select definition from public.business_rollback_20261106160000 loop execute d #>> '{}'; end loop; end $$;
--   drop table if exists public.business_rollback_20261106160000;
--   (accounts that chose 'sw' keep it: HIMMIH and Business then treat it as no language they offer)
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

create table if not exists public.business_rollback_20261106160000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.business_rollback_20261106160000 enable row level security;
revoke all on public.business_rollback_20261106160000 from public, anon, authenticated, service_role;

do $swahili$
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
         $l$p_language not in ('en', 'pt', 'es', 'fr')$l$,
         $l$p_language not in ('en', 'pt', 'es', 'fr', 'sw')$l$),
        ('public.business_bootstrap()',
         $l$p.preferred_language in ('en', 'pt', 'es', 'fr')$l$,
         $l$p.preferred_language in ('en', 'pt', 'es', 'fr', 'sw')$l$)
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
      raise exception '% does not hold the language list 20261106160000 edits exactly once (found % old, % new), refusing to replace it',
        v_edit.signature, v_old_count, v_new_count;
    end if;

    v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_edit.signature));
    insert into public.business_rollback_20261106160000 (signature, definition)
    values (v_edit.signature, to_jsonb(v_def))
    on conflict (signature) do nothing;
    -- CREATE OR REPLACE keeps the function's owner, grants and every attribute pg_get_functiondef wrote.
    execute replace(v_def, v_edit.old_list, v_edit.new_list);
  end loop;
end
$swahili$;

comment on column public.profiles.preferred_language is
  'The account''s language: pt, en, fr, es or sw (Kiswahili, offered by HIMMIH Business). Null until the first sign-in saves the device''s language.';

NOTIFY pgrst, 'reload schema';
