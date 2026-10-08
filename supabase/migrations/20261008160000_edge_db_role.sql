-- ════════════════════════════════════════════════════════════════════════════════════════
-- The Worker's edge database role (Cloudflare Hyperdrive) — additive, idempotent, NO secret.
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Written, NOT applied: rehearse on production inside begin … rollback, run the disposable-DB
-- suite (supabase/tests/edge_db_role.sql, run by supabase/tests/run_engagement_db_tests.sh),
-- then apply with the owner's explicit go. Version 20261008160000 (20261008120000 belongs to
-- another release).
--
-- `himmih_edge` is the role worker/db/hyperdrive.ts logs in as, through Hyperdrive and the
-- Cloudflare Tunnel host (docs/runbooks/edge-db.md). It may EXECUTE exactly the ten functions
-- of section 4 — the service-role batch paths — and nothing else: no table, no sequence, no
-- other schema, NOBYPASSRLS, so a SECURITY INVOKER body or a stray table read sees zero rows.
-- Every granted function is SECURITY DEFINER owned by postgres, so what they call internally
-- (shorts_check_rate_limit_at, shorts_engagement_apply, rec_bridge_short_engagement,
-- shorts_recompute_score) needs no grant of its own. The migration ends with a fail-closed
-- audit (section 7): it refuses to complete if the role could execute or read anything else.
--
-- NETWORK: Supabase network restrictions stay DENY-ALL (as since 2026-09-02) plus ONLY the
-- tunnel host's static /32 (and its /128 if the IPv6 direct endpoint is used), applied with
-- scripts/supabase-network-restrictions.mjs — never Cloudflare's shared ranges. SSL enforcement
-- is already on; Hyperdrive verifies the Supabase root CA (sslmode verify-ca).
--
-- PASSWORD HANDLING (never in this file, never in git, never in Postgres' DDL log):
--   1. node scripts/scram-verifier.mjs      -- a 32-byte random password (printed ONCE, to the
--                                           -- terminal) and its SCRAM-SHA-256 verifier
--   2. alter role himmih_edge password '…';  -- … is the verifier the script prints, verbatim
--      -- (SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>). Postgres stores a pre-computed
--      -- verifier as-is: the plaintext never crosses the wire and never reaches the log that
--      -- log_statement = ddl writes (verified live 2026-10-08) — a plaintext password would.
--   3. The plaintext goes only into `wrangler hyperdrive create … --password` (from an
--      environment variable, not the command line history) and is then discarded.
--   Until step 2 runs the role has no password and cannot log in (fail-closed).
--   Rotation: a new verifier (steps 1–2) + `wrangler hyperdrive update <id> --origin-password`.
--   Rotating the `postgres` role's password stays recommended (defence in depth; the runbook).
--   Decommission: alter role himmih_edge nologin;
--                 select pg_terminate_backend(pid) from pg_stat_activity where usename = 'himmih_edge';
--
-- ROLLBACK (full):
--   drop function if exists public.feed_follower_page(text, uuid, uuid, integer);
--   drop function if exists public.feed_follower_count(text, uuid, integer);
--   revoke all on all functions in schema public from himmih_edge;
--   revoke usage on schema public from himmih_edge;
--   revoke connect on database postgres from himmih_edge;
--   drop role himmih_edge;   -- after `nologin` + terminate above
--   alter default privileges for role postgres grant execute on functions to public;
--     -- back to Postgres' built-in default (new functions PUBLIC-executable again, section 6)
--   alter default privileges for role postgres in schema extensions
--     revoke execute on functions from anon, authenticated, service_role, dashboard_user;
--     -- the per-schema row that pairs with the global one (section 6); a per-schema REVOKE
--     -- undoes a per-schema GRANT and nothing else
--   The sweep in section 6 needs no undoing: every PostgREST role keeps exactly the EXECUTE it
--   had, now granted explicitly instead of through PUBLIC.

-- ── 1. The role ─────────────────────────────────────────────────────────────────────────────
do $do$
begin
  if not exists (select 1 from pg_roles where rolname = 'himmih_edge') then
    -- Created WITHOUT a password: it cannot log in until the verifier is set out of band.
    create role himmih_edge with login nosuperuser nocreatedb nocreaterole noinherit
      nobypassrls noreplication connection limit 12;
  end if;
end
$do$;

-- Re-asserted on every run so a later manual change cannot widen the role silently.
-- Not `nosuperuser` here: since PostgreSQL 16 a CREATEROLE role that is not itself a superuser
-- (production's `postgres`) may not mention the SUPERUSER attribute in ALTER ROLE at all, even
-- unchanged ("permission denied to alter role", found in the live begin … rollback rehearsal of
-- 2026-10-08). The CREATE above sets it, and audit (f) refuses the migration if rolsuper is true.
alter role himmih_edge with login nocreatedb nocreaterole noinherit nobypassrls noreplication connection limit 12;

-- The budget PostgREST could not give (authenticator: 8 s): 30 s per statement, under the
-- Worker's 35 s call timeout so it never abandons a statement Postgres is still running; short
-- lock waits; no idle-in-transaction hogging (Hyperdrive pools in transaction mode — a leaked
-- transaction would pin an origin connection); strict search_path (the Worker always
-- schema-qualifies); identifiable in pg_stat_activity.
alter role himmih_edge set statement_timeout = '30s';
alter role himmih_edge set lock_timeout = '5s';
alter role himmih_edge set idle_in_transaction_session_timeout = '10s';
alter role himmih_edge set search_path = 'pg_catalog';
alter role himmih_edge set application_name = 'himmih-edge';

comment on role himmih_edge is
  'Cloudflare Hyperdrive login for the Worker''s service-role batch paths (worker/db/hyperdrive.ts). EXECUTE on ten named functions only; no table access; NOBYPASSRLS. Password is a SCRAM verifier set out of band (docs/runbooks/edge-db.md).';

-- ── 2. Nothing by default ───────────────────────────────────────────────────────────────────
grant connect on database postgres to himmih_edge;
grant usage on schema public to himmih_edge;
revoke create on schema public from himmih_edge;
revoke all on all tables    in schema public from himmih_edge;
revoke all on all sequences in schema public from himmih_edge;
revoke all on all functions in schema public from himmih_edge;
-- No other schema is reachable (usage was never granted); said explicitly for the reader, and
-- guarded because a disposable database has only some of these schemas. In production
-- postgres holds USAGE on all five (read 2026-10-08), so a revoke it cannot make is a warning,
-- never an error; section 7 asserts the outcome either way.
do $do$
declare
  v_schema text;
begin
  foreach v_schema in array array['auth', 'storage', 'extensions', 'vault', 'graphql_public'] loop
    if exists (select 1 from pg_namespace where nspname = v_schema) then
      execute format('revoke all on schema %I from himmih_edge', v_schema);
    end if;
  end loop;
end
$do$;

-- ── 3. The fan-out's follower reads become two bounded RPCs ────────────────────────────────
-- Today worker/events/fanout.ts reads business_followers / user_follows as service_role over
-- PostgREST (BYPASSRLS). `himmih_edge` has no table grants and RLS applies to it, so the same
-- two reads are exposed as SECURITY DEFINER functions that return follower ids only, keyset-
-- paged (never OFFSET), with the page size and the count capped inside the function. Both
-- transports (PostgREST as service_role, Hyperdrive as himmih_edge) call these from now on, so
-- the SQL is identical whichever wins the measurement. Indexes already present (verified live):
-- business_followers(business_id, user_id) unique; user_follows(followed_id, follower_id).
create or replace function public.feed_follower_count(p_source text, p_id uuid, p_cap integer default 10001)
returns integer
language plpgsql
security definer
stable
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_cap integer := least(greatest(coalesce(p_cap, 10001), 1), 20001);
  v_count integer;
begin
  -- An exact count, bounded at the threshold the caller cares about (celebrity rule), so it
  -- never scans a huge follower set and never relies on planner estimates.
  if p_source = 'business' then
    select count(*) into v_count from (select 1 from public.business_followers where business_id = p_id limit v_cap) r;
  elsif p_source = 'user' then
    select count(*) into v_count from (select 1 from public.user_follows where followed_id = p_id limit v_cap) r;
  else
    raise exception 'unknown follower source' using errcode = '22023';
  end if;
  return v_count;
end;
$function$;

create or replace function public.feed_follower_page(p_source text, p_id uuid, p_after uuid, p_limit integer default 1000)
returns setof uuid
language plpgsql
security definer
stable
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 1000);
begin
  if p_source = 'business' then
    return query
      select f.user_id from public.business_followers f
       where f.business_id = p_id and (p_after is null or f.user_id > p_after)
       order by f.user_id limit v_limit;
  elsif p_source = 'user' then
    return query
      select f.follower_id from public.user_follows f
       where f.followed_id = p_id and (p_after is null or f.follower_id > p_after)
       order by f.follower_id limit v_limit;
  else
    raise exception 'unknown follower source' using errcode = '22023';
  end if;
end;
$function$;

revoke all on function public.feed_follower_count(text, uuid, integer)      from public, anon, authenticated;
revoke all on function public.feed_follower_page(text, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.feed_follower_count(text, uuid, integer)      to service_role, himmih_edge;
grant execute on function public.feed_follower_page(text, uuid, uuid, integer) to service_role, himmih_edge;

comment on function public.feed_follower_count(text, uuid, integer) is
  'Exact follower count bounded at p_cap (default 10 001: one past the fan-out celebrity threshold). Fan-out only (worker/events/fanout.ts). service_role and himmih_edge.';
comment on function public.feed_follower_page(text, uuid, uuid, integer) is
  'One keyset page (≤ 1 000) of follower ids after p_after. Fan-out only (worker/events/fanout.ts). service_role and himmih_edge.';

-- ── 4. The allowlist — the ONLY ten functions himmih_edge may execute ──────────────────────
-- scripts/security-gate.mjs parses these ten lines and requires EDGE_FUNCTIONS in
-- worker/db/hyperdrive.ts to be exactly this set. One line per function, nothing else on it.
grant execute on function public.shorts_ingest_engagement_batch(jsonb, integer) to himmih_edge;
grant execute on function public.shorts_fold_counter_deltas(integer) to himmih_edge;
grant execute on function public.shorts_rescore_pending_apply(integer) to himmih_edge;
grant execute on function public.engagement_prune(integer) to himmih_edge;
grant execute on function public.feed_ranker_settings() to himmih_edge;
grant execute on function public.feed_pool_posts(integer) to himmih_edge;
grant execute on function public.feed_pool_stories(integer) to himmih_edge;
grant execute on function public.feed_pool_shorts_viral(integer) to himmih_edge;
grant execute on function public.feed_follower_count(text, uuid, integer) to himmih_edge;
grant execute on function public.feed_follower_page(text, uuid, uuid, integer) to himmih_edge;

-- ── 5. Explicit denials of the per-viewer functions (no-ops today, asserted by the suite) ──
-- These read auth.uid() or run as the caller; running them as himmih_edge would be running
-- them as nobody. They are listed so a future `grant … to himmih_edge` is a visible diff.
-- Guarded: a disposable database may not hold them all.
do $do$
declare
  v_sig text;
begin
  foreach v_sig in array array[
    'public.feed_viewer_vector()',
    'public.feed_page_overlay(uuid[], uuid[])',
    'public.feed_hydrate_posts(uuid[])',
    'public.shorts_record_engagement(uuid, jsonb, text)',
    'public.shorts_check_rate_limit_at(text, integer, integer, timestamptz)'
  ] loop
    if to_regprocedure(v_sig) is null then
      raise notice 'edge_db_role: % is not defined here, nothing to deny', v_sig;
      continue;
    end if;
    execute format('revoke execute on function %s from himmih_edge', v_sig);
  end loop;
end
$do$;

-- ── 6. The PUBLIC-EXECUTE sweep ────────────────────────────────────────────────────────────
-- Postgres grants EXECUTE to PUBLIC on every new function unless the default privileges say
-- otherwise (the PUBLIC-pseudo-role gotcha already documented for anon). Read live on
-- 2026-10-08: exactly five non-extension functions in public still carry it — two CHECK-
-- constraint validators of the Ads ledger and three trigger functions. Every role, this one
-- included, could execute them. Each loses PUBLIC and gets the same EXECUTE back explicitly
-- for the PostgREST roles, so anon, authenticated and service_role keep exactly what they had.
-- Guarded like section 5. The 31 pg_trgm functions (owner supabase_admin, extension-owned) are
-- not revocable by postgres and are excluded from the audit below, by that property.
do $do$
declare
  v_sig text;
begin
  foreach v_sig in array array[
    'public.ads_campaign_total_cents(text, bigint, timestamptz, timestamptz)',
    'public.ads_objective_allowed(text, text)',
    'public.enforce_post_referenced_article()',
    'public.sync_poll_option_votes_count()',
    'public.sync_story_comments_count()'
  ] loop
    if to_regprocedure(v_sig) is null then
      raise notice 'edge_db_role: % is not defined here, nothing to sweep', v_sig;
      continue;
    end if;
    execute format('revoke execute on function %s from public', v_sig);
    execute format('grant execute on function %s to anon, authenticated, service_role', v_sig);
  end loop;
end
$do$;

-- Functions created from now on must not carry PUBLIC either. NOTE THE FORM: a default ACL
-- "in schema public" is ADDED ON TOP of Postgres' hard-wired default (which grants EXECUTE to
-- PUBLIC), so `… in schema public revoke … from public` removes nothing — the live per-schema
-- row {postgres, authenticated, service_role} is exactly why the five functions above ended up
-- with {=X, postgres=X, authenticated=X, service_role=X}: every other migration revoked PUBLIC
-- by hand. Only a GLOBAL entry replaces the hard-wired default (SetDefaultACL in
-- src/backend/catalog/aclchk.c; verified with a probe function on PGlite 0.5.8 / PG 18).
--
-- WHAT THE GLOBAL ROW REACHES (read live 2026-10-08). postgres owns functions in exactly two
-- schemas: 738 in public and 49 in extensions — pgcrypto, uuid-ossp and pg_stat_statements are
-- postgres-owned there, and 139 column defaults in public call uuid_generate_v4() /
-- gen_random_uuid() / gen_salt() / crypt(). Those 49 carry {=X, postgres=X*, dashboard_user=X}:
-- anon, authenticated and service_role reach them ONLY through PUBLIC, and postgres has NO
-- per-schema default row in extensions (only supabase_admin has one). Existing functions keep
-- their ACLs whatever this migration does — but the dashboard's Enable-extension toggle and the
-- SQL editor run `create extension … schema extensions` and `alter extension … update` AS
-- POSTGRES, and after the global row alone every function such a later install creates would
-- be executable by postgres only: 42501 for every app role, months later, with nothing to
-- connect it to this migration. So the global row is PAIRED with a per-schema row for
-- extensions that gives the PostgREST roles (and dashboard_user, as the live ACLs do) EXECUTE on
-- what postgres creates there — the same convention Supabase's own {postgres, anon,
-- authenticated, service_role} row for storage follows. himmih_edge has no USAGE on extensions,
-- so its reach does not change. In public the per-schema row then adds {authenticated,
-- service_role} back: anon and himmih_edge need a grant by name, as this project's migrations
-- already give. Section 7 proves both with probe functions instead of reading the catalog rows.
alter default privileges for role postgres revoke execute on functions from public;
do $do$
declare
  v_roles text;
begin
  if not exists (select 1 from pg_namespace where nspname = 'extensions') then
    raise notice 'edge_db_role: no extensions schema here, nothing to pair the global default ACL with';
    return;
  end if;
  -- Only the roles that exist: a disposable database has the PostgREST three and no dashboard_user.
  select string_agg(quote_ident(rolname), ', ' order by rolname) into v_roles
    from pg_roles where rolname in ('anon', 'authenticated', 'service_role', 'dashboard_user');
  execute format('alter default privileges for role postgres in schema extensions grant execute on functions to %s', v_roles);
end
$do$;

-- ── 7. Fail-closed audit ───────────────────────────────────────────────────────────────────
-- The migration refuses to complete if the role is wider than the ten functions in any way.
do $do$
declare
  v_allowlist constant text[] := array[
    'public.shorts_ingest_engagement_batch(jsonb, integer)',
    'public.shorts_fold_counter_deltas(integer)',
    'public.shorts_rescore_pending_apply(integer)',
    'public.engagement_prune(integer)',
    'public.feed_ranker_settings()',
    'public.feed_pool_posts(integer)',
    'public.feed_pool_stories(integer)',
    'public.feed_pool_shorts_viral(integer)',
    'public.feed_follower_count(text, uuid, integer)',
    'public.feed_follower_page(text, uuid, uuid, integer)'
  ];
  v_allowed oid[];
  v_missing text;
  v_denied text;
  v_leaks text;
  v_schema text;
  v_role pg_roles%rowtype;
  v_extension_functions integer;
  v_outside_relations integer;
begin
  -- (a) The allowlist resolved through the catalog. Every entry MUST resolve: a NULL inside
  --     `<> all (…)` would make the comparison in (c) unknown for every row and the audit
  --     would pass having checked nothing.
  select coalesce(array_agg(to_regprocedure(s)::oid) filter (where to_regprocedure(s) is not null), '{}'::oid[]),
         string_agg(s, ', ') filter (where to_regprocedure(s) is null)
    into v_allowed, v_missing
    from unnest(v_allowlist) as s;
  if v_missing is not null then
    raise exception 'edge_db_role audit: allowlisted function(s) do not exist: %', v_missing using errcode = 'P0001';
  end if;

  -- (b) Each of the ten is executable (a dropped grant would surface as 42501 in the Worker).
  select string_agg(s, ', ') into v_denied
    from unnest(v_allowlist) as s
   where not has_function_privilege('himmih_edge', to_regprocedure(s)::oid, 'EXECUTE');
  if v_denied is not null then
    raise exception 'edge_db_role audit: himmih_edge cannot execute allowlisted function(s): %', v_denied using errcode = 'P0001';
  end if;

  -- (c) Nothing else in public: every non-extension function himmih_edge can execute must be
  --     one of the ten. Extension-owned functions (pg_trgm's, owner supabase_admin) keep
  --     Postgres' PUBLIC EXECUTE; postgres cannot revoke it and they are text helpers.
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
    into v_leaks
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
     and p.oid <> all (v_allowed)
     and has_function_privilege('himmih_edge', p.oid, 'EXECUTE');
  if v_leaks is not null then
    raise exception 'edge_db_role audit: himmih_edge can execute functions outside its allowlist, refusing to complete: %', v_leaks
      using errcode = 'P0001';
  end if;

  -- (d) No privilege on any relation in public, no CREATE there. The relations are selected
  --     first (offset 0 keeps the planner from pushing the privilege calls into the pg_class
  --     scan, where has_sequence_privilege would meet a toast table and raise).
  select string_agg(r.relname, ', ' order by r.relname) into v_leaks
    from (select c.oid, c.relkind, c.relname
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
          offset 0) r
   where case when r.relkind = 'S'
              then has_sequence_privilege('himmih_edge', r.oid, 'USAGE, SELECT, UPDATE')
              else has_table_privilege('himmih_edge', r.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') end;
  if v_leaks is not null then
    raise exception 'edge_db_role audit: himmih_edge holds privileges on relations in public: %', v_leaks using errcode = 'P0001';
  end if;
  if has_schema_privilege('himmih_edge', 'public', 'CREATE') then
    raise exception 'edge_db_role audit: himmih_edge can CREATE in schema public' using errcode = 'P0001';
  end if;

  -- (e) No USAGE on the platform schemas that exist here.
  foreach v_schema in array array['auth', 'storage', 'extensions', 'vault', 'graphql_public'] loop
    if exists (select 1 from pg_namespace where nspname = v_schema)
       and has_schema_privilege('himmih_edge', v_schema, 'USAGE') then
      raise exception 'edge_db_role audit: himmih_edge has USAGE on schema %', v_schema using errcode = 'P0001';
    end if;
  end loop;

  -- (f) The role itself: attributes, settings, no memberships (NOINHERIT would not stop SET ROLE).
  select * into v_role from pg_roles where rolname = 'himmih_edge';
  if not v_role.rolcanlogin or v_role.rolsuper or v_role.rolinherit or v_role.rolcreaterole
     or v_role.rolcreatedb or v_role.rolreplication or v_role.rolbypassrls or v_role.rolconnlimit <> 12 then
    raise exception 'edge_db_role audit: role attributes are not login nosuperuser noinherit nocreaterole nocreatedb noreplication nobypassrls connection limit 12'
      using errcode = 'P0001';
  end if;
  if not ('statement_timeout=30s' = any (v_role.rolconfig)
          and 'lock_timeout=5s' = any (v_role.rolconfig)
          and 'idle_in_transaction_session_timeout=10s' = any (v_role.rolconfig)) then
    raise exception 'edge_db_role audit: role settings are not statement_timeout 30s, lock_timeout 5s, idle_in_transaction_session_timeout 10s'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_auth_members where member = v_role.oid) then
    raise exception 'edge_db_role audit: himmih_edge must not be a member of any role' using errcode = 'P0001';
  end if;

  -- (g) Functions created in public from now on must not be PUBLIC-executable either: proven
  --     with a probe function (created and dropped here), because a per-schema pg_default_acl
  --     row without PUBLIC proves nothing (section 6). The transaction drops the probe on any
  --     failure.
  execute 'create function public.edge_db_role_probe() returns integer language sql as $probe$ select 1 $probe$';
  if has_function_privilege('himmih_edge', 'public.edge_db_role_probe()', 'EXECUTE')
     or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = 'public.edge_db_role_probe()'::regprocedure and a.grantee = 0) then
    raise exception 'edge_db_role audit: a function created in public after this migration is still executable by PUBLIC (default privileges)'
      using errcode = 'P0001';
  end if;
  execute 'drop function public.edge_db_role_probe()';
  if not exists (select 1 from pg_default_acl d
                  where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f') then
    raise exception 'edge_db_role audit: the global default function ACL for postgres is missing' using errcode = 'P0001';
  end if;
  --     And the pairing (section 6): a function postgres creates in extensions from now on is
  --     executable by the PostgREST roles, as PUBLIC let them before, and never by himmih_edge.
  if exists (select 1 from pg_namespace where nspname = 'extensions') then
    execute 'create function extensions.edge_db_role_probe() returns integer language sql as $probe$ select 1 $probe$';
    if has_function_privilege('himmih_edge', 'extensions.edge_db_role_probe()', 'EXECUTE')
       or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where p.oid = 'extensions.edge_db_role_probe()'::regprocedure and a.grantee = 0) then
      raise exception 'edge_db_role audit: a function created in extensions after this migration is executable by PUBLIC or by himmih_edge'
        using errcode = 'P0001';
    end if;
    if not (has_function_privilege('anon', 'extensions.edge_db_role_probe()', 'EXECUTE')
            and has_function_privilege('authenticated', 'extensions.edge_db_role_probe()', 'EXECUTE')
            and has_function_privilege('service_role', 'extensions.edge_db_role_probe()', 'EXECUTE')) then
      raise exception 'edge_db_role audit: the PostgREST roles would lose EXECUTE on functions created in extensions (the per-schema default ACL that pairs with the global one is missing)'
        using errcode = 'P0001';
    end if;
    execute 'drop function extensions.edge_db_role_probe()';
  end if;

  -- (h) What stays reachable is stated, not hidden — and bounded BY NAME. Supabase-managed
  --     objects grant to PUBLIC and postgres cannot revoke that: pg_trgm's functions in public,
  --     and pg_net's functions and queue tables in net (net.http_request_queue /
  --     net._http_response, read live 2026-10-08: {=arwdDxtm/supabase_admin}) — every role in
  --     this database can reach them, this one included (so a holder of the Hyperdrive credential
  --     could make the database VM issue HTTP requests, or delete rows from the webhook queue:
  --     docs/runbooks/edge-db.md, threat model). The Worker's SQL is built from the fixed
  --     EDGE_FUNCTIONS map (scripts/security-gate.mjs), so no caller-controlled text ever reaches
  --     this connection. Any OTHER extension whose functions the role could execute (a future
  --     http or dblink would let it call out), or any reachable relation outside net, is a
  --     widening this migration refuses to complete with.
  select string_agg(distinct e.extname, ', ') into v_leaks
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
    join pg_extension e on e.oid = d.refobjid
   where n.nspname not in ('pg_catalog', 'information_schema')
     and has_schema_privilege('himmih_edge', n.oid, 'USAGE')
     and has_function_privilege('himmih_edge', p.oid, 'EXECUTE')
     and e.extname not in ('pg_trgm', 'pg_net');
  if v_leaks is not null then
    raise exception 'edge_db_role audit: himmih_edge can execute functions of extension(s) outside the tolerated pg_trgm / pg_net, refusing to complete: %', v_leaks
      using errcode = 'P0001';
  end if;
  select count(*) into v_extension_functions
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname not in ('pg_catalog', 'information_schema')
     and has_schema_privilege('himmih_edge', n.oid, 'USAGE')
     and exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
     and has_function_privilege('himmih_edge', p.oid, 'EXECUTE');
  select string_agg(r.nspname || '.' || r.relname, ', ' order by r.nspname, r.relname), count(*) filter (where r.nspname = 'net')
    into v_leaks, v_outside_relations
    from (select c.oid, c.relkind, c.relname, n.nspname
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname not in ('pg_catalog', 'information_schema', 'public')
             and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp%'
             and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
             and has_schema_privilege('himmih_edge', n.oid, 'USAGE')
          offset 0) r
   where case when r.relkind = 'S'
              then has_sequence_privilege('himmih_edge', r.oid, 'USAGE, SELECT, UPDATE')
              else has_table_privilege('himmih_edge', r.oid, 'SELECT, INSERT, UPDATE, DELETE') end
     and r.nspname <> 'net';
  if v_leaks is not null then
    raise exception 'edge_db_role audit: himmih_edge holds privileges on relations outside public and net, refusing to complete: %', v_leaks
      using errcode = 'P0001';
  end if;
  raise notice 'edge_db_role audit passed: himmih_edge executes exactly % functions in public; % extension-owned functions (pg_trgm, pg_net only) and % relations in net stay reachable through PUBLIC grants Supabase manages',
    array_length(v_allowlist, 1), v_extension_functions, coalesce(v_outside_relations, 0);
end
$do$;

-- PostgREST is not involved in this role, but the two new functions are visible to it:
notify pgrst, 'reload schema';
