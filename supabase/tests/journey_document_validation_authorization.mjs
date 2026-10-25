#!/usr/bin/env node
/**
 * Journey document validation — authorization tests (live database, writes nothing).
 *
 *   node supabase/tests/journey_document_validation_authorization.mjs              (the migration is applied)
 *   node supabase/tests/journey_document_validation_authorization.mjs --rehearse   (before applying it: the
 *       migration 20261025120000_journey_document_validated.sql runs first, in the same transaction)
 *
 * Everything runs in ONE transaction that ends by raising, so the migration (when rehearsed), the
 * seeds and every write roll back; the report comes back inside that exception's message. If the
 * Vault key is not set yet, the block creates a throwaway one inside the same transaction.
 *
 * Checks: only the function validates, and only the member's own document whose current file the
 * signed AI review approved; a direct write or insert of 'validated' is refused; a self-written
 * 'approved' is not enough; another member's document is not found; validating twice is harmless;
 * a validated document stays completed; a new review approving the same file keeps it validated,
 * one that rejects it does not; another file voids it; every validation is audited; the guard is
 * unreachable to API roles. Credentials: SUPABASE_ACCESS_TOKEN or the repo's gitignored .mcp.json.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
const token = process.env.SUPABASE_ACCESS_TOKEN
  || JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
// Rehearsed INSIDE the block that rolls back: as a separate statement it could be committed on its own.
// `--rehearse <file>` rehearses another copy of the migration (a sabotaged one must make the suite fail).
const rehearse = process.argv.indexOf('--rehearse');
const MIGRATION = rehearse === -1 ? '' : `execute $mig$${readFileSync(
  process.argv[rehearse + 1] ?? `${REPO}/supabase/migrations/20261025120000_journey_document_validated.sql`, 'utf8')}$mig$;`;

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

const review = (verdict) => `{"status":"${verdict}","feedback":"Documento legível e válido.","suggestions":[],"model_id":"google-ai-studio/gemini-3.5-flash","prompt_version":"document_review@2","file_sha256":"${'a'.repeat(64)}"}`;

const sql = `
do $do$
declare
  a uuid := '${a}'; b uuid := '${b}';
  doc_a uuid; doc_pending uuid; doc_b uuid; doc_r uuid;
  key_a text := 'private/journey/${a}/test-validate.jpg';
  key_r text := 'private/journey/${a}/test-reject.jpg';
  signing text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  approved text := '${review('approved')}';
  rejected text := '${review('rejected')}';
  msg text := ''; pass int := 0; fail int := 0;
  v_status text; v_done boolean; v_verified boolean; v_result jsonb; v_audits int; v_err text;
begin
  ${MIGRATION}
  select decrypted_secret into signing from vault.decrypted_secrets where name = 'journey_ai_review_signing_key';
  if signing is null then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'journey_ai_review_signing_key', 'test only (rolled back)');
    select decrypted_secret into signing from vault.decrypted_secrets where name = 'journey_ai_review_signing_key';
  end if;

  insert into public.journey_documents (user_id, title, level, storage_key) values (a, 'Passaporte', 1, key_a) returning id into doc_a;
  insert into public.journey_documents (user_id, title, level, storage_key) values (a, 'Extrato', 1, 'private/journey/' || a || '/pending.jpg') returning id into doc_pending;
  insert into public.journey_documents (user_id, title, level, storage_key) values (a, 'Registo criminal', 1, key_r) returning id into doc_r;
  insert into public.journey_documents (user_id, title, level, storage_key) values (b, 'Passaporte', 1, 'private/journey/' || b || '/other.jpg') returning id into doc_b;

  -- 0. privileges (checked as the owner, before becoming the member)
  if has_function_privilege('authenticated', 'public.journey_document_validate(uuid,text)', 'execute')
     and not has_function_privilege('anon', 'public.journey_document_validate(uuid,text)', 'execute')
     and not has_function_privilege('authenticated', 'public.journey_documents_guard_validated()', 'execute')
     and not has_function_privilege('anon', 'public.journey_documents_guard_validated()', 'execute') then
    pass := pass + 1;
  else msg := msg || E'\\nFAIL privileges'; fail := fail + 1; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  -- The AI review approves doc_a and doc_r, as the member, through the signed path.
  perform public.journey_record_ai_review(doc_a, key_a, now_ms, approved,
    encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_a::text,a::text,key_a,now_ms::text,approved),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex'));
  perform public.journey_record_ai_review(doc_r, key_r, now_ms, approved,
    encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_r::text,a::text,key_r,now_ms::text,approved),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex'));

  -- 1. a direct write of 'validated' is refused, even on an approved document
  begin
    update public.journey_documents set status = 'validated' where id = doc_a;
    msg := msg || E'\\nFAIL direct validated accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '42501' then pass := pass + 1; else msg := msg || E'\\nFAIL direct validated: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 2. an insert of 'validated' is refused
  begin
    insert into public.journey_documents (user_id, title, level, status) values (a, 'Falso', 1, 'validated');
    msg := msg || E'\\nFAIL validated insert accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '42501' then pass := pass + 1; else msg := msg || E'\\nFAIL validated insert: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 3. a document the review never approved
  begin
    perform public.journey_document_validate(doc_pending, 'panfilo');
    msg := msg || E'\\nFAIL pending validated'; fail := fail + 1;
  exception when others then
    if sqlstate = '22023' then pass := pass + 1; else msg := msg || E'\\nFAIL pending: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 4. 'approved' written by the member is not an approval
  update public.journey_documents set status = 'approved', is_completed = true where id = doc_pending;
  begin
    perform public.journey_document_validate(doc_pending, 'panfilo');
    msg := msg || E'\\nFAIL self-approved validated'; fail := fail + 1;
  exception when others then
    if sqlstate = '22023' then pass := pass + 1; else msg := msg || E'\\nFAIL self-approved: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 5. another member's document is not found
  begin
    perform public.journey_document_validate(doc_b, 'panfilo');
    msg := msg || E'\\nFAIL foreign document validated'; fail := fail + 1;
  exception when others then
    if sqlstate = 'P0002' then pass := pass + 1; else msg := msg || E'\\nFAIL foreign: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 6. an actor a client may not claim
  begin
    perform public.journey_document_validate(doc_a, 'staff');
    msg := msg || E'\\nFAIL staff actor accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '22023' then pass := pass + 1; else msg := msg || E'\\nFAIL staff actor: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 7. the approved document is validated, completed, and audited
  begin
    v_result := public.journey_document_validate(doc_a, 'panfilo');
    select status, is_completed into v_status, v_done from public.journey_documents where id = doc_a;
    select count(*) into v_audits from public.journey_audit_events where entity_id = doc_a and action = 'document.validated' and actor = 'panfilo';
    if v_status = 'validated' and v_done and v_result ->> 'status' = 'validated' and v_audits = 1 then pass := pass + 1;
    else msg := msg || E'\\nFAIL validate: ' || coalesce(v_status, 'null') || ' audits=' || v_audits; fail := fail + 1; end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    msg := msg || E'\\nFAIL validate: ' || sqlstate || ' ' || v_err; fail := fail + 1;
  end;
  -- 8. validating twice is harmless, and audits once
  begin
    v_result := public.journey_document_validate(doc_a, 'panfilo');
    select count(*) into v_audits from public.journey_audit_events where entity_id = doc_a and action = 'document.validated';
    if v_result ->> 'status' = 'validated' and v_audits = 1 then pass := pass + 1;
    else msg := msg || E'\\nFAIL second validate audits=' || v_audits; fail := fail + 1; end if;
  exception when others then
    msg := msg || E'\\nFAIL second validate: ' || sqlstate; fail := fail + 1;
  end;
  -- 9. a validated document stays completed
  update public.journey_documents set is_completed = false where id = doc_a;
  select status, is_completed into v_status, v_done from public.journey_documents where id = doc_a;
  if v_status = 'validated' and v_done then pass := pass + 1; else msg := msg || E'\\nFAIL validated uncompleted'; fail := fail + 1; end if;
  -- 10. a new review approving the same file keeps it validated
  begin
    perform public.journey_record_ai_review(doc_a, key_a, now_ms + 1, approved,
      encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_a::text,a::text,key_a,(now_ms + 1)::text,approved),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex'));
    select status, is_completed, ai_verified into v_status, v_done, v_verified from public.journey_documents where id = doc_a;
    if v_status = 'validated' and v_done and v_verified then pass := pass + 1;
    else msg := msg || E'\\nFAIL re-approval: ' || coalesce(v_status, 'null'); fail := fail + 1; end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    msg := msg || E'\\nFAIL re-approval: ' || sqlstate || ' ' || v_err; fail := fail + 1;
  end;
  -- 11. a new review rejecting a validated file takes the review's verdict
  begin
    perform public.journey_document_validate(doc_r, 'member');
    perform public.journey_record_ai_review(doc_r, key_r, now_ms + 2, rejected,
      encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_r::text,a::text,key_r,(now_ms + 2)::text,rejected),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex'));
    select status, is_completed, ai_verified into v_status, v_done, v_verified from public.journey_documents where id = doc_r;
    if v_status = 'rejected' and not v_done and not v_verified then pass := pass + 1;
    else msg := msg || E'\\nFAIL re-rejection: ' || coalesce(v_status, 'null'); fail := fail + 1; end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    msg := msg || E'\\nFAIL re-rejection: ' || sqlstate || ' ' || v_err; fail := fail + 1;
  end;
  -- 12. another file voids the validation
  update public.journey_documents set storage_key = 'private/journey/' || a || '/replaced.jpg' where id = doc_a;
  select status, is_completed, ai_verified into v_status, v_done, v_verified from public.journey_documents where id = doc_a;
  if v_status = 'uploaded' and not v_done and not v_verified then pass := pass + 1;
  else msg := msg || E'\\nFAIL new file kept validated: ' || coalesce(v_status, 'null'); fail := fail + 1; end if;
  -- 13. and it cannot be written back
  begin
    update public.journey_documents set status = 'validated' where id = doc_a;
    msg := msg || E'\\nFAIL validated written back'; fail := fail + 1;
  exception when others then
    if sqlstate = '42501' then pass := pass + 1; else msg := msg || E'\\nFAIL written back: ' || sqlstate; fail := fail + 1; end if;
  end;

  raise exception E'RESULTS passed=% failed=% %', pass, fail, msg;
end $do$;`;

const res = await query(sql);
const report = (res.text.match(/RESULTS[^"]*/) || [res.text])[0].replace(/\\n/g, '\n');
console.log(report);
process.exit(/failed=0(?!\d)/.test(report) ? 0 : 1);
