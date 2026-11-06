-- HIMMIH — the database accepts Kiswahili ('sw') wherever it accepts the four languages (owner,
-- 2026-11-06: "Se a plataforma e a base de dados já aceitam as línguas existentes, então essa também
-- deve ser aceite, uma vez que está no mesmo sistema").
--
-- HIMMIH now offers Kiswahili in the same i18n system as pt/en/fr/es. What the database VALIDATES
-- as a language now takes 'sw' too:
--   * panfilo_requests.language and panfilo_request_texts.language (check constraints);
--   * panfilo_request_create: the language a member's request is written in;
--   * panfilo_account_language: the language a specialist reads requests in, so a Kiswahili
--     account gets its requests translated into Kiswahili like the four others.
-- What the database WRITES in a language (notices, e-mails) keeps its fallback for 'sw' until those
-- texts exist in Kiswahili; nothing there fails or goes blank for a Kiswahili account.
--
-- Surgical, like 20261106160000: each function is edited in place, one list replaced by the same list
-- plus 'sw', so everything else production holds in those bodies is kept. It refuses (and changes
-- nothing) unless the old list appears exactly once; run again, it finds the new list and does
-- nothing. The definitions it replaces are kept in platform_rollback_20261106170000.
--
-- ROLLBACK (as postgres, in one transaction; only while no row holds 'sw'):
--   do $$ declare d jsonb; begin for d in select definition from public.platform_rollback_20261106170000 loop execute d #>> '{}'; end loop; end $$;
--   alter table public.panfilo_requests drop constraint panfilo_requests_language_check,
--     add constraint panfilo_requests_language_check check (language in ('pt', 'en', 'fr', 'es'));
--   alter table public.panfilo_request_texts drop constraint panfilo_request_texts_language_check,
--     add constraint panfilo_request_texts_language_check check (language in ('pt', 'en', 'fr', 'es'));
--   drop table if exists public.platform_rollback_20261106170000;
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $guard$
begin
  if to_regclass('public.panfilo_requests') is null or to_regclass('public.panfilo_request_texts') is null then
    raise exception 'apply 20261030100000_panfilo_negotiation.sql and 20261031100000_panfilo_request_texts.sql first';
  end if;
end
$guard$;

create table if not exists public.platform_rollback_20261106170000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.platform_rollback_20261106170000 enable row level security;
revoke all on public.platform_rollback_20261106170000 from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. The two tables: their language check, whatever name production gave it.
-- ---------------------------------------------------------------------------
do $tables$
declare
  v_table text;
  v_con record;
begin
  foreach v_table in array array['panfilo_requests', 'panfilo_request_texts'] loop
    for v_con in
      select c.conname
        from pg_catalog.pg_constraint c
       where c.conrelid = format('public.%I', v_table)::regclass
         and c.contype = 'c'
         and pg_catalog.pg_get_constraintdef(c.oid) ~ '\mlanguage\M'
         and pg_catalog.pg_get_constraintdef(c.oid) !~ '''sw'''
    loop
      execute format('alter table public.%I drop constraint %I', v_table, v_con.conname);
    end loop;
    if not exists (select 1 from pg_catalog.pg_constraint c
                    where c.conrelid = format('public.%I', v_table)::regclass and c.conname = v_table || '_language_check') then
      execute format('alter table public.%I add constraint %I check (language in (''pt'', ''en'', ''fr'', ''es'', ''sw''))',
                     v_table, v_table || '_language_check');
    end if;
  end loop;
end
$tables$;

-- ---------------------------------------------------------------------------
-- 2. The two functions that validate a language.
-- ---------------------------------------------------------------------------
do $functions$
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
        ('public.panfilo_request_create(jsonb)',
         $l$v_language not in ('pt', 'en', 'fr', 'es')$l$,
         $l$v_language not in ('pt', 'en', 'fr', 'es', 'sw')$l$),
        ('public.panfilo_account_language(uuid)',
         $l$l.code in ('en', 'pt', 'fr', 'es')$l$,
         $l$l.code in ('en', 'pt', 'fr', 'es', 'sw')$l$)
      ) as e(signature, old_list, new_list)
  loop
    if to_regprocedure(v_edit.signature) is null then
      raise exception '% does not exist: apply the Panfilo migrations first', v_edit.signature;
    end if;
    select p.prosrc into v_body from pg_catalog.pg_proc p where p.oid = to_regprocedure(v_edit.signature);
    v_old_count := (length(v_body) - length(replace(v_body, v_edit.old_list, ''))) / length(v_edit.old_list);
    v_new_count := (length(v_body) - length(replace(v_body, v_edit.new_list, ''))) / length(v_edit.new_list);

    if v_new_count = 1 and v_old_count = 0 then
      continue; -- already applied
    end if;
    if not (v_old_count = 1 and v_new_count = 0) then
      raise exception '% does not hold the language list 20261106170000 edits exactly once (found % old, % new), refusing to replace it',
        v_edit.signature, v_old_count, v_new_count;
    end if;

    v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_edit.signature));
    insert into public.platform_rollback_20261106170000 (signature, definition)
    values (v_edit.signature, to_jsonb(v_def))
    on conflict (signature) do nothing;
    -- CREATE OR REPLACE keeps the function's owner, grants and every attribute pg_get_functiondef wrote.
    execute replace(v_def, v_edit.old_list, v_edit.new_list);
  end loop;
end
$functions$;

NOTIFY pgrst, 'reload schema';
