#!/usr/bin/env node
/**
 * Panfilo role RLS + HIMMIH Business isolation — Fase 0 (C-1).
 * Live DB, writes nothing permanently.
 *
 *   node supabase/tests/panfilo_role_rls_fase0.mjs
 *
 * Seeds inside a DO block that raises at the end so everything rolls back.
 * Requires 20261228120000_panfilo_role_rls.sql applied (and the MFA file
 * NOT applied — an enrolled test member at aal1 would see zero rows).
 *
 * What it checks
 *   1. A client cannot see another client's case in the same tenant.
 *   2. A direct UPDATE on panfilo_cases by a client touches 0 rows.
 *   3. A direct DELETE on panfilo_approvals by a client touches 0 rows.
 *   4. A consultant who did not request the approval can decide it.
 *   5. Business: an advertiser of org OA sees OA's tenant cases and none
 *      of org OB's.
 *   6. Business: an org member of OA (its OWNER, mapped to tenant
 *      manager) cannot decide OA's approval — the decider must be external.
 *   7. Business: an external consultant decides OA's approval.
 *   8. Ads: the campaign write policies exist with the status guard that
 *      makes self-approval impossible (no APPROVED/ACTIVE via PostgREST),
 *      and there is no DELETE policy on ad_campaigns. This is a
 *      policy-definition check: seeding a full ad account needs a
 *      business_profiles row, which the ads suite owns — the live
 *      behaviour of the guard belongs to that suite's tests.
 *   9. Marketplace: the buyer/seller read policy on market_purchases
 *      exists (policy-definition check, same reason as 8).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
const token = process.env.SUPABASE_ACCESS_TOKEN
  || JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  return { ok: res.ok, text: await res.text() };
}

const actors = await query(`
  select (select p.id from public.profiles p where not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin') order by p.id limit 1) as a,
         (select p.id from public.profiles p where not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin') order by p.id offset 1 limit 1) as b,
         (select p.id from public.profiles p where not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin') order by p.id offset 2 limit 1) as c;`);
if (!actors.ok) { console.error(actors.text); process.exit(2); }
const { a, b, c } = JSON.parse(actors.text)[0];
if (!a || !b || !c) { console.error('need three non-admin profiles'); process.exit(2); }

const sql = `
do $$
declare
  a uuid := '${a}'; b uuid := '${b}'; c uuid := '${c}';
  t uuid; c1 uuid; p1 uuid;
  oa uuid; ob uuid; tb_a uuid; tb_b uuid; cb_a uuid; cb_b uuid; pb_a uuid;
  msg text := ''; pass int := 0; fail int := 0;
  saw boolean; n int;
begin
  -- Seeds run as postgres (RLS bypassed), like the authorization suite.
  perform set_config('role', 'postgres', true);
  -- Personal tenant: A and B are both clients; the case belongs to A.
  insert into public.panfilo_tenants (slug, name, kind)
  values ('test-rls-' || substr(replace(a::text,'-',''),1,12), 'Test RLS', 'personal')
  returning id into t;
  insert into public.panfilo_tenant_members (tenant_id, user_id, role)
  values (t, a, 'client'), (t, b, 'client');
  insert into public.panfilo_cases (tenant_id, client_user_id, case_type, status, title)
  values (t, a, 'residence', 'intake', 'RLS test') returning id into c1;
  insert into public.panfilo_approvals (
    tenant_id, case_id, tool_name, summary, payload_redacted, status, requested_by
  ) values (
    t, c1, 'request_document', 'test',
    jsonb_build_object('document_type', 'passport', 'channel', 'in_app'),
    'pending', b
  ) returning id into p1;

  -- Business: org OA (A is OWNER) and org OB (B is OWNER), one tenant each.
  -- B is an advertiser on OA's tenant and NOT a member of OB's tenant at
  -- all; neither business case belongs to B as a client — so check 5 can
  -- only pass through the advertiser path (OA) and the isolation (OB).
  insert into public.organizations (name, legal_name, org_type, country_code, created_by)
  values ('Test OA', 'Test OA Lda', 'COMPANY', 'PT', a) returning id into oa;
  insert into public.organizations (name, legal_name, org_type, country_code, created_by)
  values ('Test OB', 'Test OB Lda', 'COMPANY', 'PT', b) returning id into ob;
  insert into public.organization_members (organization_id, user_id, role)
  values (oa, a, 'OWNER'), (ob, b, 'OWNER');
  insert into public.panfilo_tenants (slug, name, kind, organization_id)
  values ('test-biz-a-' || substr(replace(a::text,'-',''),1,8), 'Test OA', 'business', oa)
  returning id into tb_a;
  insert into public.panfilo_tenants (slug, name, kind, organization_id)
  values ('test-biz-b-' || substr(replace(b::text,'-',''),1,8), 'Test OB', 'business', ob)
  returning id into tb_b;
  insert into public.panfilo_tenant_members (tenant_id, user_id, role)
  values (tb_a, a, 'manager'), (tb_a, b, 'advertiser'), (tb_a, c, 'consultant'),
         (tb_b, c, 'manager');
  insert into public.panfilo_cases (tenant_id, client_user_id, case_type, status, title)
  values (tb_a, c, 'work', 'intake', 'OA case') returning id into cb_a;
  insert into public.panfilo_cases (tenant_id, client_user_id, case_type, status, title)
  values (tb_b, c, 'work', 'intake', 'OB case') returning id into cb_b;
  insert into public.panfilo_approvals (
    tenant_id, case_id, tool_name, summary, payload_redacted, status, requested_by
  ) values (
    tb_a, cb_a, 'request_document', 'OA approval',
    jsonb_build_object('document_type', 'passport', 'channel', 'in_app'),
    'pending', b
  ) returning id into pb_a;

  -- 1. Client B cannot see A's case in the same tenant.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select exists(select 1 from panfilo_cases where id = c1) into saw;
  if not saw then pass := pass + 1; else msg := msg || E'\\nFAIL b_sees_a_case'; fail := fail + 1; end if;

  -- 2. A direct UPDATE on panfilo_cases by client A touches 0 rows.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  update public.panfilo_cases set title = 'tampered' where id = c1;
  get diagnostics n = row_count;
  if n = 0 then pass := pass + 1; else msg := msg || E'\\nFAIL client_updated_case'; fail := fail + 1; end if;

  -- 3. A direct DELETE on panfilo_approvals by client A touches 0 rows.
  delete from public.panfilo_approvals where id = p1;
  get diagnostics n = row_count;
  if n = 0 then pass := pass + 1; else msg := msg || E'\\nFAIL client_deleted_approval'; fail := fail + 1; end if;

  -- 4. A as consultant (not the requester) can decide the approval.
  perform set_config('role', 'postgres', true);
  update panfilo_tenant_members set role = 'consultant' where tenant_id = t and user_id = a;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.panfilo_decide_approval(p1, 'approved');
    pass := pass + 1;
  exception when others then
    msg := msg || E'\\nFAIL consultant_decide=' || SQLERRM; fail := fail + 1;
  end;

  -- 5. Business: B (advertiser of OA) sees OA's case and none of OB's.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select exists(select 1 from panfilo_cases where id = cb_a) into saw;
  if saw then pass := pass + 1; else msg := msg || E'\\nFAIL advertiser_misses_own_case'; fail := fail + 1; end if;
  select exists(select 1 from panfilo_cases where id = cb_b) into saw;
  if not saw then pass := pass + 1; else msg := msg || E'\\nFAIL advertiser_sees_other_org_case'; fail := fail + 1; end if;

  -- 6. Business: A (OWNER of OA, tenant manager) cannot decide OA's approval.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin
    perform public.panfilo_decide_approval(pb_a, 'approved');
    msg := msg || E'\\nFAIL org_member_decided_own_case'; fail := fail + 1;
  exception when others then
    if SQLERRM like '%business_decider_must_be_external%' then
      pass := pass + 1;
    else
      msg := msg || E'\\nFAIL org_member_decide=' || SQLERRM; fail := fail + 1;
    end if;
  end;

  -- 7. Business: C (external consultant on OA's tenant) decides it.
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  begin
    perform public.panfilo_decide_approval(pb_a, 'approved');
    pass := pass + 1;
  exception when others then
    msg := msg || E'\\nFAIL external_consultant_decide=' || SQLERRM; fail := fail + 1;
  end;

  -- 8. Ads campaign write guard (policy-definition check, see header).
  perform set_config('role', 'postgres', true);
  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename = 'ad_campaigns'
     and policyname = 'ad_campaigns_write' and cmd = 'INSERT'
     and with_check like '%DRAFT%' and with_check like '%PENDING_PAYMENT%'
     and with_check not like '%APPROVED%' and with_check not like '%ACTIVE%';
  if n = 1 then pass := pass + 1; else msg := msg || E'\\nFAIL ad_campaigns_write_guard'; fail := fail + 1; end if;
  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename = 'ad_campaigns'
     and policyname = 'ad_campaigns_update' and cmd = 'UPDATE'
     and qual like '%DRAFT%' and with_check like '%PENDING_REVIEW%'
     and with_check not like '%APPROVED%' and with_check not like '%ACTIVE%';
  if n = 1 then pass := pass + 1; else msg := msg || E'\\nFAIL ad_campaigns_update_guard'; fail := fail + 1; end if;
  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename = 'ad_campaigns' and cmd = 'DELETE';
  if n = 0 then pass := pass + 1; else msg := msg || E'\\nFAIL ad_campaigns_delete_policy'; fail := fail + 1; end if;

  -- 9. Marketplace purchases have the buyer/seller read policy.
  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename = 'market_purchases'
     and policyname = 'market_purchases_buyer_seller_read' and cmd = 'SELECT';
  if n = 1 then pass := pass + 1; else msg := msg || E'\\nFAIL market_purchases_read_policy'; fail := fail + 1; end if;

  raise exception 'PANFILO_RLS_FASE0_REPORT pass=% fail=% %', pass, fail, msg;
end $$;
`;

const res = await query(sql);
const text = res.text;
// The DO block always RAISE EXCEPTION with the report — Supabase returns that as an error body.
if (!text.includes('PANFILO_RLS_FASE0_REPORT')) {
  console.error(text);
  process.exit(2);
}
const m = text.match(/pass=(\d+) fail=(\d+)/);
if (!m) { console.error(text); process.exit(2); }
const pass = Number(m[1]); const fail = Number(m[2]);
console.log(`panfilo_role_rls_fase0: pass=${pass} fail=${fail}`);
if (fail > 0 || pass < 12) process.exit(1);
