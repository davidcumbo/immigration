-- Who may touch the card-payment objects (DESIGN-FINAL 12.4, 4.10 item 4, S18).
--
-- This project default-grants EXECUTE on every new function, and every privilege on every new table, to anon and
-- authenticated (ALTER DEFAULT PRIVILEGES, mirrored by supabase/tests/ads_local_shim.sql). A function that forgets its
-- REVOKE is therefore callable by the public internet, and nothing else notices. So this suite never trusts a hand
-- list of "the objects we wrote": it ENUMERATES the catalog (pg_proc / pg_class whose name starts with payment_)
-- and compares what it finds with the matrix below, in both directions:
--     a payment_ object nobody classified            -> fails (it was never reviewed, so its ACL is a guess)
--     a classified object that does not exist        -> fails (the matrix and the migration drifted)
--     a grantee that the group does not allow        -> fails (a forgotten REVOKE, or a grant to the wrong role)
--
--   group  functions                         anon  authenticated  service_role  PUBLIC
--   M      member (rows 1-4, and the Business
--          catalogue and begin of 20261106170300) no  EXECUTE        no            no
--   S      service role (rows 5-23, 39, 40)  no    no             EXECUTE       no
--   A      staff (rows 24-30, 37, 38)        no    EXECUTE        no            no     (is_admin() or a capability is checked INSIDE)
--   I      internal (rows 31-36, 41, 42, and
--          the Business gate of 20261106170300) no   no             no            no
--   the 8 new tables: RLS on, no policy, no column privilege, service_role select/insert/update and nobody else.
--
-- The suite only READS the catalog (no begin, no temp object, no write), so it runs unchanged on the relocation test
-- database and, inside the rolled-back transaction of supabase/tests/payments_live_rollback.mjs, on the real catalog.
-- The Ads functions that the payment_* definers call are changed by workstream E (the Ads migration): their
-- assertions switch on by themselves when that migration is present and are skipped, with a notice, until then.

\set QUIET on
\pset tuples_only on
\pset format unaligned

do $acl$
declare
  v_functions constant jsonb := jsonb_build_object(
    -- M: member
    'payment_card_catalog', 'M', 'payment_begin_checkout', 'M', 'payment_my_checkout', 'M', 'payment_my_card_subscription', 'M',
    -- M: the HIMMIH Business plans and credits (20261106170300_business_card_payments.sql)
    'payment_card_catalog_business', 'M', 'payment_begin_business_checkout', 'M',
    -- S: service role (the Worker and the sweeper)
    'payment_attach_session', 'S', 'payment_fail_checkout', 'S', 'payment_resolve_subject', 'S', 'payment_touch_check', 'S',
    'payment_apply_session', 'S', 'payment_apply_subscription', 'S', 'payment_flag_reversal', 'S', 'payment_finish_refund', 'S',
    'payment_event_claim', 'S', 'payment_event_take', 'S', 'payment_event_finish', 'S', 'payment_event_due', 'S',
    'payment_sweep_candidates', 'S', 'payment_subscription_candidates', 'S', 'payment_task_due', 'S', 'payment_task_finish', 'S',
    'payment_record_provider_health', 'S', 'payment_record_provider_failure', 'S', 'payment_provider_subscription_for_user', 'S',
    'payment_reconcile_subscriptions', 'S', 'payment_purge_events', 'S',
    -- A: staff
    'payment_admin_state', 'A', 'payment_admin_set_card', 'A', 'payment_admin_set_card_items', 'A', 'payment_admin_list', 'A',
    'payment_admin_list_events', 'A', 'payment_admin_begin_refund', 'A', 'payment_admin_resolve_refund', 'A',
    'payment_admin_resolve', 'A', 'payment_admin_get', 'A',
    -- I: internal, no role may execute
    'payment_minor_units', 'I', 'payment_card_gate', 'I', 'payment_assert_no_card_subscription', 'I',
    'payment_enqueue_provider_cancel', 'I', 'payment_grant_included_credits', 'I', 'payment_notify_admins', 'I',
    'payment_is_currency_list', 'I', 'payment_enqueue_cancel_on_subscription_delete', 'I',
    'payment_card_gate_business', 'I');
  -- The tables of this work, and the finance tables that carry the payment_ prefix (their own ACLs are the finance
  -- system's business: here they only have to stay closed to anon and PUBLIC with RLS on). payment_references is the
  -- bank-transfer reference registry (20261106160300, 170000), read only through definer functions.
  v_tables constant text[] := array['payment_settings', 'payment_card_items', 'payment_checkouts', 'payment_events',
    'payment_provider_state', 'payment_tasks', 'payment_refunds', 'payment_subscription_periods'];
  v_finance constant text[] := array['payment_claims', 'payment_assistance_sessions', 'payment_references'];
  v_problems text[] := '{}';
  v_seen text[] := '{}';
  v_group text;
  v_want text[];
  r record;
  v_name text;
  v_count integer;
begin
  -- 1. Functions: enumerated from the catalog.
  for r in
    select p.oid, p.proname, n.nspname, p.proowner, p.prosecdef, p.proconfig, p.prorettype = 'trigger'::regtype as is_trigger,
           pg_get_function_identity_arguments(p.oid) as args,
           (select coalesce(array_agg(s.g order by s.g), '{}'::text[])
              from (select distinct case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end as g
                      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where a.grantee <> p.proowner) s) as grantees,
           (select coalesce(bool_or(a.is_grantable), false)
              from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee <> p.proowner) as regrantable
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.proname like 'payment\_%' and n.nspname not in ('pg_catalog', 'information_schema')
     order by p.proname, p.oid
  loop
    v_name := r.proname || '(' || r.args || ')';
    v_group := v_functions ->> r.proname;
    if r.nspname <> 'public' then
      v_problems := v_problems || format('%s lives in schema %s, not public', v_name, r.nspname);
      continue;
    end if;
    if v_group is null then
      v_problems := v_problems || format('%s is a payment_ function that no group of 12.4 lists: classify it and give it an explicit ACL', v_name);
      continue;
    end if;
    if r.proname = any (v_seen) then
      v_problems := v_problems || format('%s has a second overload; the matrix lists one signature per name', v_name);
      continue;
    end if;
    v_seen := v_seen || r.proname;

    v_want := case v_group when 'M' then array['authenticated'] when 'A' then array['authenticated'] when 'S' then array['service_role'] else '{}'::text[] end;
    if r.grantees is distinct from v_want then
      v_problems := v_problems || format('%s [%s] is executable by {%s}, expected {%s}', v_name, v_group, array_to_string(r.grantees, ','), array_to_string(v_want, ','));
    end if;
    if r.regrantable then
      v_problems := v_problems || format('%s lets a grantee pass its privilege on (grant option)', v_name);
    end if;
    -- The effective privileges, asked the way the server asks them (PUBLIC and role membership included), so a bug in the
    -- ACL walk above cannot hide a grant.
    if has_function_privilege('anon', r.oid, 'EXECUTE') then
      v_problems := v_problems || format('%s [%s] is executable by anon', v_name, v_group);
    end if;
    if has_function_privilege('authenticated', r.oid, 'EXECUTE') is distinct from (v_group in ('M', 'A')) then
      v_problems := v_problems || format('%s [%s]: authenticated EXECUTE should be %s', v_name, v_group, v_group in ('M', 'A'));
    end if;
    if has_function_privilege('service_role', r.oid, 'EXECUTE') is distinct from (v_group = 'S') then
      v_problems := v_problems || format('%s [%s]: service_role EXECUTE should be %s', v_name, v_group, v_group = 'S');
    end if;

    -- Every one of them runs with its owner's rights and a pinned search path, except the CHECK helper of payment_settings,
    -- which is a plain immutable SQL function that touches no table.
    if r.proname = 'payment_is_currency_list' then
      if r.prosecdef or r.proconfig is distinct from array['search_path=pg_catalog'] then
        v_problems := v_problems || format('%s must be an invoker function with search_path=pg_catalog', v_name);
      end if;
    elsif not r.prosecdef or r.proconfig is distinct from array['search_path=pg_catalog, public'] then
      v_problems := v_problems || format('%s must be SECURITY DEFINER with search_path=pg_catalog, public (has %s / %s)', v_name, r.prosecdef, r.proconfig);
    end if;
    if r.is_trigger and v_group <> 'I' then
      v_problems := v_problems || format('%s returns trigger but is not in the internal group', v_name);
    end if;
  end loop;
  for v_name in select k from jsonb_object_keys(v_functions) k order by k loop
    if not (v_name = any (v_seen)) then
      v_problems := v_problems || format('%s is in the matrix of 12.4 but does not exist', v_name);
    end if;
  end loop;
  select count(*) into v_count from jsonb_object_keys(v_functions);
  if v_count <> 45 then
    v_problems := v_problems || format('the matrix lists %s functions, the contract has 45 (6 + 21 + 9 + 9)', v_count);
  end if;

  -- 2. Relations: enumerated from the catalog (indexes and TOAST tables are not relations of ours).
  v_seen := '{}';
  for r in
    select c.oid, c.relname, c.relkind, c.relrowsecurity, n.nspname,
           (select coalesce(array_agg(s.x order by s.x), '{}'::text[])
              from (select distinct case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type as x
                      from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where a.grantee <> c.relowner) s) as grants,
           (select count(*) from pg_policy pol where pol.polrelid = c.oid) as policies,
           (select count(*) from pg_attribute att where att.attrelid = c.oid and att.attnum > 0 and not att.attisdropped and att.attacl is not null) as column_grants
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relname like 'payment\_%' and c.relkind not in ('i', 'I', 't')
       and n.nspname not in ('pg_catalog', 'information_schema')
     order by c.relname
  loop
    if r.nspname <> 'public' then
      v_problems := v_problems || format('relation %s lives in schema %s, not public', r.relname, r.nspname);
      continue;
    end if;
    if r.relname = any (v_finance) then
      if not r.relrowsecurity then
        v_problems := v_problems || format('finance table %s has no row level security', r.relname);
      end if;
      if has_table_privilege('anon', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or r.grants && array['PUBLIC:SELECT', 'PUBLIC:INSERT', 'PUBLIC:UPDATE', 'PUBLIC:DELETE'] then
        v_problems := v_problems || format('finance table %s is reachable by anon or PUBLIC', r.relname);
      end if;
      continue;
    end if;
    if r.relname <> all (v_tables) or r.relkind not in ('r', 'p') then
      v_problems := v_problems || format('relation %s (kind %s) is not one of the 8 tables of this work: classify it and give it an explicit ACL', r.relname, r.relkind);
      continue;
    end if;
    v_seen := v_seen || r.relname;
    if not r.relrowsecurity then
      v_problems := v_problems || format('table %s has no row level security', r.relname);
    end if;
    if r.policies <> 0 then
      v_problems := v_problems || format('table %s has %s policies; clients reach it only through the functions', r.relname, r.policies);
    end if;
    if r.column_grants <> 0 then
      v_problems := v_problems || format('table %s carries %s column-level grants', r.relname, r.column_grants);
    end if;
    if r.grants is distinct from array['service_role:INSERT', 'service_role:SELECT', 'service_role:UPDATE'] then
      v_problems := v_problems || format('table %s has grants {%s}, expected {service_role:INSERT,service_role:SELECT,service_role:UPDATE}', r.relname, array_to_string(r.grants, ','));
    end if;
    if has_table_privilege('anon', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege('authenticated', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', r.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_any_column_privilege('authenticated', r.oid, 'SELECT,INSERT,UPDATE,REFERENCES') then
      v_problems := v_problems || format('table %s is reachable by anon or authenticated', r.relname);
    end if;
  end loop;
  foreach v_name in array v_tables loop
    if not (v_name = any (v_seen)) then
      v_problems := v_problems || format('table %s is in the matrix of 12.4 but does not exist', v_name);
    end if;
  end loop;

  -- 3. The three manual functions restated by the migration keep their grants exactly (requirement R1): members
  --    reach them, nobody else does. platform_check_security_code is the staff code check shared by four staff
  --    functions (change request 1 of part 2): not a payment_ object on purpose, and internal like group I.
  for r in
    select p.oid, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, p.proname, p.prosecdef,
           (select coalesce(array_agg(s.g order by s.g), '{}'::text[])
              from (select distinct case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end as g
                      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee <> p.proowner) s) as grantees
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('ai_request_subscription', 'ai_admin_activate_subscription', 'ai_admin_cancel_subscription', 'platform_check_security_code')
  loop
    -- The manual three keep what their own migrations gave them: REVOKE from PUBLIC, anon, authenticated, then GRANT to
    -- authenticated. service_role was never revoked (the project default) and stays as it was: it has no auth.uid(), so
    -- each of them refuses it with 42501 at the first line. Requirement R1 is "unchanged", so that is not tightened here.
    v_want := case when r.proname = 'platform_check_security_code' then '{}'::text[] else array['authenticated', 'service_role'] end;
    if r.grantees is distinct from v_want
       and not (r.proname <> 'platform_check_security_code' and r.grantees = array['authenticated']) then
      v_problems := v_problems || format('%s is executable by {%s}, expected {%s}', r.sig, array_to_string(r.grantees, ','), array_to_string(v_want, ','));
    end if;
    if not r.prosecdef then
      v_problems := v_problems || format('%s must be SECURITY DEFINER', r.sig);
    end if;
    v_seen := v_seen || r.proname;
  end loop;
  foreach v_name in array array['ai_request_subscription', 'ai_admin_activate_subscription', 'ai_admin_cancel_subscription', 'platform_check_security_code'] loop
    if not (v_name = any (v_seen)) then
      v_problems := v_problems || format('%s does not exist', v_name);
    end if;
  end loop;

  -- 4. The Ads side (workstream E, DESIGN-FINAL 4.7). ads_hold_account exists only in the new Ads migration, so its
  --    presence switches these assertions on: until then the Ads functions are the old ones and are not judged here.
  if to_regprocedure('public.ads_hold_account(uuid, text)') is null then
    raise notice 'SKIPPED: Ads function grants are asserted once the Ads migration (workstream E) is present; ads_hold_account(uuid, text) does not exist here';
  else
    -- The old text-keyed reversal is DROPPED (a drop-and-recreate would otherwise leave the default ACL on the old one).
    if to_regprocedure('public.ads_record_payment_reversal(text, bigint, text, text)') is not null then
      v_problems := v_problems || 'ads_record_payment_reversal(text, bigint, text, text) still exists: the new (uuid, bigint, text, text) replaces it';
    end if;
    -- Reached only from inside the payment_ definers: no client role and no PUBLIC may execute them.
    for v_name in select unnest(array[
        'public.ads_attach_payment_session(uuid, text)', 'public.ads_complete_deposit(uuid, text, bigint, text, text)',
        'public.ads_expire_deposit(text)', 'public.ads_fail_deposit(uuid)',
        'public.ads_record_payment_reversal(uuid, bigint, text, text)', 'public.ads_hold_account(uuid, text)']) loop
      if to_regprocedure(v_name) is null then
        v_problems := v_problems || format('%s does not exist', v_name);
        continue;
      end if;
      select coalesce(array_agg(s.g order by s.g), '{}'::text[]) into v_want
        from (select distinct case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end as g
                from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               where p.oid = to_regprocedure(v_name) and a.grantee <> p.proowner) s;
      if v_want && array['PUBLIC', 'anon', 'authenticated'] then
        v_problems := v_problems || format('%s is executable by {%s}: only service_role may', v_name, array_to_string(v_want, ','));
      end if;
      if has_function_privilege('anon', to_regprocedure(v_name), 'EXECUTE') or has_function_privilege('authenticated', to_regprocedure(v_name), 'EXECUTE') then
        v_problems := v_problems || format('%s is effectively executable by a client role', v_name);
      end if;
    end loop;
    -- ads_begin_deposit keeps the grant it always had (the advertiser's own call path); anon and PUBLIC never get it.
    if to_regprocedure('public.ads_begin_deposit(uuid, bigint)') is null then
      v_problems := v_problems || 'public.ads_begin_deposit(uuid, bigint) does not exist';
    elsif has_function_privilege('anon', to_regprocedure('public.ads_begin_deposit(uuid, bigint)'), 'EXECUTE') then
      v_problems := v_problems || 'public.ads_begin_deposit(uuid, bigint) is executable by anon';
    end if;
  end if;

  -- 5. The two Business reversal helpers of 20261106170300: called only from inside payment_finish_refund and
  --    payment_flag_reversal, so no role at all may execute them, and they run with their owner's rights.
  foreach v_name in array array['public.business_plan_card_reversal(uuid, bigint, text)', 'public.business_credit_card_reversal(uuid, bigint, text, boolean)'] loop
    if to_regprocedure(v_name) is null then
      v_problems := v_problems || format('%s does not exist', v_name);
      continue;
    end if;
    if has_function_privilege('anon', to_regprocedure(v_name), 'EXECUTE') or has_function_privilege('authenticated', to_regprocedure(v_name), 'EXECUTE')
       or has_function_privilege('service_role', to_regprocedure(v_name), 'EXECUTE') then
      v_problems := v_problems || format('%s is executable by a role: it is internal', v_name);
    end if;
    if not (select p.prosecdef and p.proconfig = array['search_path=pg_catalog, public'] from pg_proc p where p.oid = to_regprocedure(v_name)) then
      v_problems := v_problems || format('%s must be SECURITY DEFINER with search_path=pg_catalog, public', v_name);
    end if;
  end loop;

  if cardinality(v_problems) > 0 then
    raise exception E'payment ACL audit found % problem(s):\n  %', cardinality(v_problems), array_to_string(v_problems, E'\n  ');
  end if;
  raise notice 'payment ACL audit: 45 functions and 8 tables match the matrix of 12.4';
end
$acl$;

select 'ALL PAYMENTS ACL TESTS PASSED';
