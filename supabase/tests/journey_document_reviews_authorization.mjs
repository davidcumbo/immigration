#!/usr/bin/env node
/**
 * Journey document verdicts — authorization tests (live database, writes nothing).
 *
 *   node supabase/tests/journey_document_reviews_authorization.mjs
 *
 * Everything runs in ONE `do` block that ends by raising, so the seeds and every write roll
 * back; the report comes back inside that exception's message. If the Vault key is not set
 * yet, the block creates a throwaway one inside the same (rolled back) transaction.
 *
 * Checks: a correctly signed verdict is recorded and raises ai_verified; a tampered, expired,
 * foreign-document or stale-file verdict is refused; direct writes can never raise
 * ai_verified/ai_review_id (lowering is allowed); a new file voids the verdict; a storage key
 * outside the owner's prefix is refused; the review table and the guard are unreachable to API
 * roles. Credentials: SUPABASE_ACCESS_TOKEN or the repo's gitignored .mcp.json.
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
  doc_a uuid; doc_a2 uuid; doc_b uuid;
  key_a text := 'private/journey/${a}/test-review.jpg';
  signing text;
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  review text := '{"status":"approved","feedback":"Documento legível e válido.","suggestions":[],"model_id":"google-ai-studio/gemini-3.5-flash","prompt_version":"document_review@1","file_sha256":"${'a'.repeat(64)}"}';
  sig_ok text; sig_tampered_review text; sig_expired text; sig_foreign text; sig_stale text;
  msg text := ''; pass int := 0; fail int := 0;
  v_ok boolean; v_rid uuid; v_status text; v_err text;
begin
  select decrypted_secret into signing from vault.decrypted_secrets where name = 'journey_ai_review_signing_key';
  if signing is null then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'journey_ai_review_signing_key', 'test only (rolled back)');
    select decrypted_secret into signing from vault.decrypted_secrets where name = 'journey_ai_review_signing_key';
  end if;

  insert into public.journey_documents (user_id, title, level, storage_key) values (a, 'Passaporte', 1, key_a) returning id into doc_a;
  insert into public.journey_documents (user_id, title, level, storage_key) values (a, 'Extrato', 1, 'private/journey/' || a || '/second.jpg') returning id into doc_a2;
  insert into public.journey_documents (user_id, title, level, storage_key) values (b, 'Passaporte', 1, 'private/journey/' || b || '/other.jpg') returning id into doc_b;

  sig_ok := encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_a::text,a::text,key_a,now_ms::text,review),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex');
  sig_expired := encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_a::text,a::text,key_a,(now_ms-600000)::text,review),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex');
  sig_foreign := encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_b::text,a::text,'private/journey/' || b || '/other.jpg',now_ms::text,review),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex');
  sig_stale := encode(extensions.hmac(convert_to(concat_ws('|','journey-ai-review-v1',doc_a2::text,a::text,'private/journey/' || a || '/old.jpg',now_ms::text,review),'UTF8'), convert_to(signing,'UTF8'), 'sha256'), 'hex');

  -- 0. privileges (checked as the owner, before becoming the user)
  if not has_function_privilege('anon', 'public.journey_record_ai_review(uuid,text,bigint,text,text)', 'execute')
     and has_function_privilege('authenticated', 'public.journey_record_ai_review(uuid,text,bigint,text,text)', 'execute')
     and not has_function_privilege('authenticated', 'public.journey_documents_guard_ai_verdict()', 'execute')
     and not has_table_privilege('authenticated', 'public.journey_document_ai_reviews', 'INSERT')
     and not has_table_privilege('anon', 'public.journey_document_ai_reviews', 'SELECT') then
    pass := pass + 1;
  else msg := msg || E'\\nFAIL privileges'; fail := fail + 1; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  -- 1. tampered review text with the original signature
  begin
    perform public.journey_record_ai_review(doc_a, key_a, now_ms, replace(review, 'approved', 'rejected'), sig_ok);
    msg := msg || E'\\nFAIL tampered verdict accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '42501' then pass := pass + 1; else msg := msg || E'\\nFAIL tampered: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 2. expired signature
  begin
    perform public.journey_record_ai_review(doc_a, key_a, now_ms - 600000, review, sig_expired);
    msg := msg || E'\\nFAIL expired accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '22023' then pass := pass + 1; else msg := msg || E'\\nFAIL expired: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 3. someone else's document
  begin
    perform public.journey_record_ai_review(doc_b, 'private/journey/' || b || '/other.jpg', now_ms, review, sig_foreign);
    msg := msg || E'\\nFAIL foreign document accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = 'P0002' then pass := pass + 1; else msg := msg || E'\\nFAIL foreign: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 4. verdict about a file that was replaced
  begin
    perform public.journey_record_ai_review(doc_a2, 'private/journey/' || a || '/old.jpg', now_ms, review, sig_stale);
    msg := msg || E'\\nFAIL stale file accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '40001' then pass := pass + 1; else msg := msg || E'\\nFAIL stale: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 5. a correctly signed verdict is recorded
  begin
    perform public.journey_record_ai_review(doc_a, key_a, now_ms, review, sig_ok);
    select ai_verified, ai_review_id, status into v_ok, v_rid, v_status from public.journey_documents where id = doc_a;
    if v_ok and v_rid is not null and v_status = 'approved' then pass := pass + 1;
    else msg := msg || E'\\nFAIL signed verdict not applied'; fail := fail + 1; end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    msg := msg || E'\\nFAIL signed verdict: ' || sqlstate || ' ' || v_err; fail := fail + 1;
  end;
  -- 6. direct writes cannot raise the verdict on another document
  update public.journey_documents set ai_verified = true, ai_review_id = v_rid, status = 'approved' where id = doc_a2;
  select ai_verified, ai_review_id into v_ok, v_rid from public.journey_documents where id = doc_a2;
  if not v_ok and v_rid is null then pass := pass + 1; else msg := msg || E'\\nFAIL direct write raised ai_verified'; fail := fail + 1; end if;
  -- 7. a new file voids the verdict
  update public.journey_documents set storage_key = 'private/journey/' || a || '/replaced.jpg' where id = doc_a;
  select ai_verified, ai_review_id into v_ok, v_rid from public.journey_documents where id = doc_a;
  if not v_ok and v_rid is null then pass := pass + 1; else msg := msg || E'\\nFAIL new file kept the verdict'; fail := fail + 1; end if;
  -- 8. a key outside the owner's prefix
  begin
    update public.journey_documents set storage_key = 'private/journey/' || b || '/stolen.jpg' where id = doc_a2;
    msg := msg || E'\\nFAIL foreign storage key accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '23514' then pass := pass + 1; else msg := msg || E'\\nFAIL foreign key: ' || sqlstate; fail := fail + 1; end if;
  end;
  -- 9. the review table is read-only to the API
  begin
    insert into public.journey_document_ai_reviews (document_id, user_id, verdict, feedback, model_id, prompt_version, storage_key, file_sha256, issued_at)
    values (doc_a2, a, 'approved', 'x', 'model', 'v@1', 'k', '${'b'.repeat(64)}', now());
    msg := msg || E'\\nFAIL direct review insert accepted'; fail := fail + 1;
  exception when others then
    if sqlstate = '42501' then pass := pass + 1; else msg := msg || E'\\nFAIL review insert: ' || sqlstate; fail := fail + 1; end if;
  end;

  raise exception E'RESULTS passed=% failed=% %', pass, fail, msg;
end $$;`;

const res = await query(sql);
const report = (res.text.match(/RESULTS[^"]*/) || [res.text])[0].replace(/\\n/g, '\n');
console.log(report);
process.exit(/failed=0(?!\d)/.test(report) ? 0 : 1);
