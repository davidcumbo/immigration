-- ════════════════════════════════════════════════════════════════════════════════════════
-- The off-site backup's database role — additive, idempotent, NO secret.
-- ════════════════════════════════════════════════════════════════════════════════════════
-- `backup_reader` is the login the off-site backup host (infra/offsite-backup, runbook
-- docs/runbooks/offsite-backup.md) uses once a day for pg_dump and `pg_dumpall --roles-only`.
-- It READS everything — that is what a backup is — and can change nothing:
--   * member of pg_read_all_data (SELECT on every table, view and sequence, USAGE on every
--     schema) and BYPASSRLS. pg_dump runs with row_security = off and REFUSES — it does not
--     filter silently — when a policy would hide rows; every table in public has RLS, so
--     without BYPASSRLS there is no backup at all, never a partial one;
--   * no write privilege on any relation, no CREATE on any schema or on the database, no
--     membership but pg_read_all_data: section 3 refuses to complete otherwise;
--   * sessions start read-only (pg_dump opens its own READ ONLY transaction anyway), a
--     connection limit of 3 (pg_dump and pg_dumpall run one after the other, plus one probe;
--     the pooler's session mode holds one server connection per client on an instance with 60).
--
-- PASSWORD (never in this file, never in git, never in the Postgres log — production logs
-- DDL, so a plaintext `alter role … password` would be written there): the host's installer
-- generates the password ON THE HOST and prints only its SCRAM-SHA-256 verifier, which is set
-- with
--   alter role backup_reader password 'SCRAM-SHA-256$4096:…';
-- Until then the role has no password and cannot log in (fail-closed). The host does not try
-- to connect before it is armed (`himmih-backup arm`): Supabase bans an address after two
-- failed passwords.
--
-- NETWORK: the host's static IPv4 /32 is ADDED to the Supabase allowlist next to the entries
-- already there (the edge tunnel host's /32 and /128). The apply endpoint REPLACES the whole
-- list, so every current entry is passed again.
--
-- ROLLBACK (full):
--   alter role backup_reader nologin;
--   select pg_terminate_backend(pid) from pg_stat_activity where usename = 'backup_reader';
--   drop role backup_reader;   -- it owns nothing; its membership goes with it
--   and remove its /32 from the allowlist.

-- ── 1. The role ─────────────────────────────────────────────────────────────────────────────
do $do$
begin
  if not exists (select 1 from pg_roles where rolname = 'backup_reader') then
    -- Created WITHOUT a password: it cannot log in until the verifier is set out of band.
    create role backup_reader with login nosuperuser nocreatedb nocreaterole inherit
      bypassrls noreplication connection limit 3;
  end if;
end
$do$;

-- Re-asserted on every run so a later manual change cannot widen the role silently. Not
-- `nosuperuser` here: since PostgreSQL 16 a CREATEROLE role that is not itself a superuser
-- (production's `postgres`) may not mention the SUPERUSER attribute in ALTER ROLE at all, even
-- unchanged (measured in the edge role's live rehearsal, 2026-10-08). CREATE sets it and the
-- audit refuses the migration if rolsuper is true. INHERIT is required: the role reads through
-- pg_read_all_data's privileges without SET ROLE.
alter role backup_reader with login nocreatedb nocreaterole inherit bypassrls noreplication connection limit 3;

alter role backup_reader set default_transaction_read_only = on;
alter role backup_reader set statement_timeout = '30min';
alter role backup_reader set lock_timeout = '60s';
alter role backup_reader set idle_in_transaction_session_timeout = '30min';
alter role backup_reader set search_path = 'pg_catalog';
alter role backup_reader set application_name = 'himmih-offsite-backup';

comment on role backup_reader is
  'Off-site backup login (infra/offsite-backup): pg_dump and pg_dumpall --roles-only once a day. pg_read_all_data + BYPASSRLS, no write privilege, no CREATE, read-only sessions, connection limit 3. Password is a SCRAM verifier set out of band (docs/runbooks/offsite-backup.md).';

-- ── 2. What it may do ───────────────────────────────────────────────────────────────────────
do $do$
begin
  execute format('grant connect on database %I to backup_reader', current_database());
end
$do$;
grant pg_read_all_data to backup_reader;

-- ── 3. Fail-closed audit ────────────────────────────────────────────────────────────────────
-- The migration refuses to complete if the role can do more than read.
do $do$
declare
  v_role pg_roles%rowtype;
  v_memberships text;
  v_members text;
  v_leaks text;
begin
  select * into v_role from pg_roles where rolname = 'backup_reader';
  if v_role.rolname is null then
    raise exception 'offsite_backup_reader audit: the role does not exist' using errcode = 'P0001';
  end if;

  -- (a) Attributes.
  if not v_role.rolcanlogin or v_role.rolsuper or not v_role.rolinherit or v_role.rolcreaterole
     or v_role.rolcreatedb or v_role.rolreplication or not v_role.rolbypassrls or v_role.rolconnlimit <> 3 then
    raise exception 'offsite_backup_reader audit: role attributes are not login nosuperuser inherit nocreaterole nocreatedb noreplication bypassrls connection limit 3'
      using errcode = 'P0001';
  end if;

  -- (b) Settings, as the role's own defaults.
  if not ('default_transaction_read_only=on' = any (v_role.rolconfig)
          and 'statement_timeout=30min' = any (v_role.rolconfig)
          and 'lock_timeout=60s' = any (v_role.rolconfig)
          and 'idle_in_transaction_session_timeout=30min' = any (v_role.rolconfig)) then
    raise exception 'offsite_backup_reader audit: role settings are not read-only sessions with statement_timeout 30min, lock_timeout 60s, idle_in_transaction_session_timeout 30min'
      using errcode = 'P0001';
  end if;

  -- (c) It belongs to pg_read_all_data and to nothing else (a membership would carry that
  --     role's privileges, and SET ROLE to it).
  select string_agg(r.rolname, ', ' order by r.rolname) into v_memberships
    from pg_auth_members m join pg_roles r on r.oid = m.roleid
   where m.member = v_role.oid;
  if v_memberships is distinct from 'pg_read_all_data' then
    raise exception 'offsite_backup_reader audit: memberships must be exactly pg_read_all_data, found: %', coalesce(v_memberships, '(none)')
      using errcode = 'P0001';
  end if;

  -- (d) Nobody can become it except the administrators that created it (a member of
  --     backup_reader could read everything through it).
  select string_agg(r.rolname, ', ' order by r.rolname) into v_members
    from pg_auth_members m join pg_roles r on r.oid = m.member
   where m.roleid = v_role.oid
     and not r.rolsuper
     and r.rolname <> 'postgres';
  if v_members is not null then
    raise exception 'offsite_backup_reader audit: roles other than postgres and superusers are members of backup_reader: %', v_members
      using errcode = 'P0001';
  end if;

  -- (e) No write privilege on any relation in any schema — with ONE exception, and only
  --     where it is not ours to remove: tables and sequences that belong to an EXTENSION and
  --     grant that very privilege to PUBLIC. In production that is pg_net's queue, responses
  --     and sequence (PUBLIC holds every privilege, and PUBLIC has USAGE on schema net: every
  --     role in the database already has them) and pg_cron's job_run_details (PUBLIC holds
  --     SELECT and DELETE; pg_read_all_data's implicit USAGE on schema cron makes the DELETE
  --     reachable — run logs only). Their owner is supabase_admin; postgres cannot revoke a
  --     grant it did not make (read 2026-10-08). Anything else — any write privilege that is
  --     not exactly an extension's PUBLIC grant — refuses the migration.
  --     The relations are selected first (offset 0 keeps the planner from pushing the
  --     privilege calls into the pg_class scan, where has_sequence_privilege would meet a
  --     table and raise).
  select string_agg(format('%I.%I', r.nspname, r.relname), ', ' order by r.nspname, r.relname) into v_leaks
    from (select c.oid, c.relkind, c.relname, n.nspname,
                 exists (select 1 from pg_depend d
                          where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e') as extension_member
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
             and n.nspname not in ('pg_catalog', 'information_schema')
             and n.nspname not like 'pg\_toast%'
             and n.nspname not like 'pg\_temp\_%'
          offset 0) r
   where exists (
           select 1
             from unnest(case when r.relkind = 'S' then array['UPDATE', 'USAGE']
                              else array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] end) as p(privilege)
            where (case when r.relkind = 'S' then has_sequence_privilege('backup_reader', r.oid, p.privilege)
                        else has_table_privilege('backup_reader', r.oid, p.privilege) end)
              and not (r.extension_member
                       and (case when r.relkind = 'S' then has_sequence_privilege('public', r.oid, p.privilege)
                                 else has_table_privilege('public', r.oid, p.privilege) end)));
  if v_leaks is not null then
    raise exception 'offsite_backup_reader audit: backup_reader holds write privileges on: %', v_leaks
      using errcode = 'P0001';
  end if;

  -- (f) No CREATE on any schema, nor on the database (CREATE SCHEMA).
  select string_agg(quote_ident(n.nspname), ', ' order by n.nspname) into v_leaks
    from pg_namespace n
   where n.nspname not like 'pg\_toast%'
     and n.nspname not like 'pg\_temp\_%'
     and has_schema_privilege('backup_reader', n.oid, 'CREATE');
  if v_leaks is not null then
    raise exception 'offsite_backup_reader audit: backup_reader can CREATE in schema(s): %', v_leaks
      using errcode = 'P0001';
  end if;
  if has_database_privilege('backup_reader', current_database(), 'CREATE') then
    raise exception 'offsite_backup_reader audit: backup_reader can CREATE in the database'
      using errcode = 'P0001';
  end if;
end
$do$;
