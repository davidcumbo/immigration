-- Second factor enforced where the data lives, for Panfilo (Fase 0, C-6): one RESTRICTIVE policy on every
-- Panfilo member-private table, so a session of a member who enrolled TOTP reads and writes nothing there until
-- it has passed the challenge. Same pattern as 20261107191100_second_factor_member_tables.sql, which this file
-- extends to the tables Panfilo gained since.
--
-- Requires 20261107191000_second_factor_member_functions.sql (the helper) AND
-- 20261228120000_panfilo_role_rls.sql (the role-scoped client policies this policy ANDs with). Apply in that
-- order: functions, RLS, then this file. Kept in its own file so the RLS migration can land first and this one
-- when ready: it changes the access of every enrolled member at once.
--
-- THE GAP. The MVP (20261110160000) gave the Panfilo tables client policies, and the RLS migration narrowed
-- them by role — but an aal1 token (what GoTrue hands anyone who knows the password of an enrolled member)
-- still reads and writes every row those policies allow. Two-factor added nothing against a stolen password
-- on a case, its documents, its checklist, its approvals or its audit trail.
--
-- THE POLICY. On each table below:
--   create policy second_factor_when_enrolled on public.<t> as restrictive for all to authenticated
--     using ((select public.session_has_second_factor())) with check ((select public.session_has_second_factor()));
-- RESTRICTIVE: it is AND-ed with the table's own role-scoped policies, which stay as they are. The subselect is
-- an initplan, evaluated once per statement: a JWT claim read and, for an aal1 session only, one indexed lookup
-- of auth.mfa_factors. A member with no verified factor is unaffected: the helper is true for them. The owner
-- (postgres) and service_role bypass RLS, so every trigger, SECURITY DEFINER function (panfilo_decide_approval,
-- panfilo_execute_approved_tool, the case RPCs), scheduled job and Worker service call keeps working; anon is
-- not named, so public reads are untouched.
--
-- COVERED (9 tables):
--   panfilo_tenants, panfilo_tenant_members, panfilo_cases, panfilo_documents, panfilo_case_checklist_items,
--   panfilo_tasks, panfilo_approvals, panfilo_ai_runs, panfilo_audit_logs
--
-- EXCLUDED, and why:
--   panfilo_regulatory_sources, panfilo_regulatory_versions, panfilo_regulatory_sections
--                                Official sources, public by design; the member reads them to check a rule.
--   panfilo_regulatory_embeddings
--                                No client policy at all (fail-closed by design) — nothing to narrow.
--   ad_*, ads_*, organization_*, business_*, talent_*
--                                HIMMIH Business and HIMMIH Ads sessions are magic-link sessions minted by the
--                                Worker after an aal2 handoff: aal1 by construction. A restrictive policy here
--                                would lock every Business/Ads member out. Same reason as the EXCLUDED section
--                                of 20261107191100.
--   Correction to that file's note: its "function-only tables … panfilo_*…: no client policy, so nothing to
--   narrow" stopped being true when the MVP (2026-11-10) added client policies to the Panfilo tables. This
--   file is the correction — the nine tables above are covered here now.
--
-- COMPATIBILITY. The site and the Worker deployed today keep working for every member without a factor and for
-- every enrolled member past the gate. A refused write surfaces as 42501 "new row violates row-level security
-- policy"; a refused read or update simply finds no row. The Panfilo case flow reads its case, checklist and
-- documents through PostgREST after sign-in: an enrolled member sees them empty until they pass the challenge,
-- exactly as the Painel de Viagem behaves under 20261107191100. The Worker and the queue consumer reach the
-- database through SECURITY DEFINER functions and the service role, so turns keep running for an aal1 session
-- that already holds a turn lock — the gate binds the member's direct reads, not the agent's work.
--
-- APPLY. Every table in the list must exist with RLS on, or the migration stops (a renamed or dropped table
-- means the list needs a review). On a test database (its name ends in _test) a missing table or a shim without
-- RLS is skipped with a NOTICE instead, so the suite can run against the tables the shim has. CREATE POLICY
-- takes a brief ACCESS EXCLUSIVE lock on each table, held until commit: apply at a quiet moment; lock_timeout
-- is 5s.
--
-- ROLLBACK (in one transaction):
--   drop policy if exists second_factor_when_enrolled on public.panfilo_tenants;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_tenant_members;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_cases;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_documents;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_case_checklist_items;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_tasks;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_approvals;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_ai_runs;
--   drop policy if exists second_factor_when_enrolled on public.panfilo_audit_logs;
--
-- REHEARSE before applying: inside BEGIN … ROLLBACK, then the live-database suites
-- (supabase/tests/panfilo_role_rls_fase0.mjs and panfilo_cases_authorization.mjs).

set local lock_timeout = '5s';

do $apply$
declare
  v_tables constant text[] := array[
    'panfilo_tenants', 'panfilo_tenant_members', 'panfilo_cases',
    'panfilo_documents', 'panfilo_case_checklist_items', 'panfilo_tasks',
    'panfilo_approvals', 'panfilo_ai_runs', 'panfilo_audit_logs'
  ];
  v_lenient constant boolean := current_database() like '%\_test';
  v_t text;
  v_oid oid;
  v_rls boolean;
  v_covered integer := 0;
  v_skipped text[] := '{}';
begin
  if to_regprocedure('public.session_has_second_factor()') is null then
    raise exception 'second factor: apply 20261107191000_second_factor_member_functions.sql first';
  end if;
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'panfilo_cases'
       and policyname = 'panfilo_cases_select'
  ) then
    raise exception 'second factor: apply 20261228120000_panfilo_role_rls.sql first';
  end if;
  if array_length(v_tables, 1) <> 9 or (select count(distinct t) from unnest(v_tables) t) <> 9 then
    raise exception 'second factor: the table list is not the 9 distinct tables the header names';
  end if;

  foreach v_t in array v_tables loop
    v_oid := null;
    v_rls := null;
    select c.oid, c.relrowsecurity
      into v_oid, v_rls
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = v_t and c.relkind in ('r', 'p');
    if v_oid is null or not v_rls then
      if v_lenient then
        v_skipped := v_skipped || v_t;
        continue;
      end if;
      raise exception 'second factor: public.% is missing or has no row level security; the list in this migration needs a review', v_t;
    end if;
    execute format('drop policy if exists second_factor_when_enrolled on public.%I', v_t);
    execute format(
      'create policy second_factor_when_enrolled on public.%I as restrictive for all to authenticated '
      'using ((select public.session_has_second_factor())) with check ((select public.session_has_second_factor()))',
      v_t);
    v_covered := v_covered + 1;
  end loop;

  raise notice 'second factor (panfilo): % tables covered%', v_covered,
    case when v_skipped = '{}' then '' else ', skipped on this test database: ' || array_to_string(v_skipped, ', ') end;
end
$apply$;

-- Self-check: every covered table carries the policy as intended; no table outside the list carries it.
do $check$
declare
  v_bad text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_bad
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
     and c.relname in (
       'panfilo_tenants', 'panfilo_tenant_members', 'panfilo_cases',
       'panfilo_documents', 'panfilo_case_checklist_items', 'panfilo_tasks',
       'panfilo_approvals', 'panfilo_ai_runs', 'panfilo_audit_logs')
     and not exists (
       select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'second_factor_when_enrolled'
          and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and p.roles = '{authenticated}'::name[]
          and p.qual ~ 'session_has_second_factor' and p.with_check ~ 'session_has_second_factor');
  if v_bad is not null then
    raise exception 'second factor (panfilo): the policy is missing or not as intended on: %', v_bad;
  end if;

  -- Never on the regulatory corpus, and never on a Business/Ads table.
  select string_agg(p.tablename, ', ' order by p.tablename) into v_bad
    from pg_policies p
   where p.policyname = 'second_factor_when_enrolled'
     and (p.schemaname <> 'public' or p.tablename in ('panfilo_regulatory_sources', 'panfilo_regulatory_versions',
          'panfilo_regulatory_sections', 'panfilo_regulatory_embeddings')
          or p.tablename like 'ad\_%' or p.tablename like 'ads\_%' or p.tablename like 'organization\_%'
          or p.tablename like 'business\_%' or p.tablename like 'talent\_%');
  if v_bad is not null then
    raise exception 'second factor (panfilo): the policy must never sit on: %', v_bad;
  end if;
end
$check$;
