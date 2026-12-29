#!/usr/bin/env node
/**
 * Panfilo cases — authorization smoke (live DB, writes nothing permanently).
 *
 *   node supabase/tests/panfilo_cases_authorization.mjs
 *
 * Seeds inside a DO block that raises at the end so everything rolls back.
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
         (select p.id from public.profiles p where not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'admin') order by p.id offset 1 limit 1) as b;`);
if (!actors.ok) { console.error(actors.text); process.exit(2); }
const { a, b } = JSON.parse(actors.text)[0];

const sql = `
do $$
declare
  a uuid := '${a}'; b uuid := '${b}';
  t uuid; c uuid; appr uuid; appr_own uuid;
  msg text := ''; pass int := 0; fail int := 0;
  saw boolean;
begin
  insert into public.panfilo_tenants (slug, name, kind)
  values ('test-panfilo-' || substr(replace(a::text,'-',''),1,12), 'Test', 'personal')
  returning id into t;
  insert into public.panfilo_tenant_members (tenant_id, user_id, role) values (t, a, 'client');
  insert into public.panfilo_cases (tenant_id, client_user_id, case_type, status, title)
  values (t, a, 'residence', 'intake', 'Auth test') returning id into c;
  -- Fase 0 (C-1): the approval A decides must be requested by someone else
  -- (B) — deciding your own request is now refused. A second approval,
  -- requested by A, is seeded for the self-decide check below.
  insert into public.panfilo_approvals (
    tenant_id, case_id, tool_name, summary, payload_redacted, status, requested_by
  ) values (
    t, c, 'request_document', 'test',
    jsonb_build_object('document_type', 'passport', 'channel', 'in_app'),
    'pending', b
  ) returning id into appr;
  insert into public.panfilo_approvals (
    tenant_id, case_id, tool_name, summary, payload_redacted, status, requested_by
  ) values (
    t, c, 'request_document', 'test own request',
    jsonb_build_object('document_type', 'passport', 'channel', 'in_app'),
    'pending', a
  ) returning id into appr_own;

  -- RLS: B cannot see A's tenant
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select exists(select 1 from panfilo_cases where id = c) into saw;
  if not saw then pass := pass + 1; else msg := msg || E'\\nFAIL b_sees_a_case'; fail := fail + 1; end if;

  -- Client cannot decide approval
  begin
    perform public.panfilo_decide_approval(appr, 'approved');
    msg := msg || E'\\nFAIL client_decided'; fail := fail + 1;
  exception when others then
    if SQLERRM like '%forbidden%' or SQLERRM like '%not_authenticated%' then
      pass := pass + 1;
    else
      msg := msg || E'\\nFAIL unexpected=' || SQLERRM; fail := fail + 1;
    end if;
  end;

  -- A as consultant can decide + execute in-app request_document
  perform set_config('role', 'postgres', true);
  update panfilo_tenant_members set role = 'consultant' where tenant_id = t and user_id = a;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.panfilo_decide_approval(appr, 'approved');
    perform public.panfilo_execute_approved_tool(appr);
    pass := pass + 1;
  exception when others then
    msg := msg || E'\\nFAIL consultant_decide_execute=' || SQLERRM; fail := fail + 1;
  end;

  -- Fase 0 (C-1): A as consultant cannot decide an approval A requested
  begin
    perform public.panfilo_decide_approval(appr_own, 'approved');
    msg := msg || E'\\nFAIL self_decide_allowed'; fail := fail + 1;
  exception when others then
    if SQLERRM like '%cannot_decide_own_request%' then
      pass := pass + 1;
    else
      msg := msg || E'\\nFAIL self_decide=' || SQLERRM; fail := fail + 1;
    end if;
  end;

  -- Document bytes immutable after insert
  perform set_config('role', 'postgres', true);
  begin
    insert into public.panfilo_documents (
      tenant_id, case_id, uploaded_by, document_type, r2_bucket, r2_key, sha256, status
    ) values (
      t, c, a, 'passport', 'immigration-media', 'panfilo/test/key', repeat('a', 64), 'needs_review'
    );
    update public.panfilo_documents set r2_key = 'tampered' where case_id = c;
    msg := msg || E'\\nFAIL immutable_allowed'; fail := fail + 1;
  exception when others then
    if SQLERRM like '%panfilo_documents_immutable%' then
      pass := pass + 1;
    else
      msg := msg || E'\\nFAIL immutable=' || SQLERRM; fail := fail + 1;
    end if;
  end;

  raise exception 'PANFILO_AUTH_REPORT pass=% fail=% %', pass, fail, msg;
end $$;
`;

const res = await query(sql);
const text = res.text;
// The DO block always RAISE EXCEPTION with the report — Supabase returns that as an error body.
if (!text.includes('PANFILO_AUTH_REPORT')) {
  console.error(text);
  process.exit(2);
}
const m = text.match(/pass=(\d+) fail=(\d+)/);
if (!m) { console.error(text); process.exit(2); }
const pass = Number(m[1]); const fail = Number(m[2]);
console.log(`panfilo_cases_authorization: pass=${pass} fail=${fail}`);
if (fail > 0 || pass < 5) process.exit(1);
