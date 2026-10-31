#!/usr/bin/env node
/**
 * Modo PANFILO.ai, phases 2 and 3 — who may read and change what (migrations 20261030100000 and
 * 20261030101000).
 *
 *   node supabase/tests/panfilo_negotiation_authorization.mjs
 *   node supabase/tests/panfilo_negotiation_authorization.mjs --with-migration <path a> <path b>   (rehearsal)
 *
 * Same technique as panfilo_mode_authorization.mjs: every case runs against the live database inside
 * a rolled-back transaction, impersonating REAL accounts through `set local role authenticated` +
 * `request.jwt.claims`. Nothing is ever committed: the switch is opened inside the transaction, the
 * request a member makes to a real page is rolled back with everything it wrote. With
 * --with-migration the two files are applied, in order, at the start of every transaction, so a drift
 * guard that refuses aborts the rehearsal here and never on the live database.
 *
 * Actors (discovered, never hard-coded): O1, the owner of a verified page that takes bookings, not
 * blocked, no compliance request pending; O2, the owner of another active page; N1 and N2, active
 * members who own no page and have no block with O1; W, a member with a booking (for booking_list),
 * when one exists. Prints case names and outcomes only.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8'))
      .mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

const token = accessToken();
const migrationArg = process.argv.indexOf('--with-migration');
// Both files, in order: the second guards functions the first does not touch, and both roll back.
const MIGRATION = migrationArg > 0
  ? process.argv.slice(migrationArg + 1).filter((p) => !p.startsWith('--')).map((p) => readFileSync(p, 'utf8')).join('\n')
  : '';

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  return { ok: res.ok, text };
}

const actors = await query(`
  with o1 as (
    select bp.owner_id as o1, bp.id as p1 from public.business_profiles bp
      join public.profiles pr on pr.id = bp.owner_id
      left join public.panfilo_mode_settings m on m.business_id = bp.id
     where bp.status = 'active' and coalesce(bp.is_verified, false)
       and bp.id = (select b2.id from public.business_profiles b2 where b2.owner_id = bp.owner_id order by b2.created_at asc nulls last limit 1)
       and public.booking_business_state(bp.id) is null and coalesce(m.enabled, true)
       and not coalesce(pr.is_banned, false) and coalesce(pr.status, 'active') = 'active'
       and not exists (select 1 from public.compliance_demands c where c.user_id = bp.owner_id and c.status = 'pending')
     order by bp.created_at limit 1
  ), o2 as (
    select bp.owner_id as o2, bp.id as p2 from public.business_profiles bp, o1
     where bp.status = 'active' and bp.owner_id is not null and bp.owner_id <> o1.o1
       and bp.id = (select b2.id from public.business_profiles b2 where b2.owner_id = bp.owner_id order by b2.created_at asc nulls last limit 1)
     order by bp.created_at limit 1
  ), n as (
    select array_agg(x.id) as ns from (
      select p.id from public.profiles p join auth.users u on u.id = p.id, o1
       where not exists (select 1 from public.business_profiles bp where bp.owner_id = p.id)
         and coalesce(p.status, 'active') = 'active' and not coalesce(p.is_banned, false)
         and not public.users_are_blocked(p.id, o1.o1)
         and not exists (select 1 from public.compliance_demands c where c.user_id = p.id and c.status = 'pending')
         -- Plain members: staff read every report by design, which would blur the "nobody reads it back" check.
         and coalesce(p.role, '') <> 'admin'
         and not exists (select 1 from public.workers w where w.id = p.id and w.is_active)
       order by p.created_at limit 2) x
  ), w as (
    select b.user_id as w from public.bookings b join public.profiles p on p.id = b.user_id
     where not coalesce(p.is_banned, false) order by b.created_at desc limit 1
  )
  select o1.o1, o1.p1, o2.o2, o2.p2, n.ns[1] as n1, n.ns[2] as n2, (select w from w) as w from o1, o2, n;`);
if (!actors.ok) throw new Error(actors.text.slice(0, 300));
const A = JSON.parse(actors.text)[0];
if (!A || !A.o1 || !A.p1 || !A.o2 || !A.n1 || !A.n2) {
  console.error('Cannot run: need the owner of a verified page that takes bookings, the owner of another page, and two members with no page.');
  process.exit(2);
}

const as = (uid) => `perform set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated","aal":"aal1"}', true); set local role authenticated;`;
const asAnon = `perform set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;`;
const back = `reset role; perform set_config('request.jwt.claims', '', true);`;
// A statement's outcome: 'ok' or the SQLSTATE it raised (a booking_refuse() refusal adds its hint).
const attempt = (key, statement) => `
  begin
    ${statement};
    insert into t_out values ('${key}', 'ok');
  exception when others then
    insert into t_out values ('${key}', 'ERROR ' || sqlstate || case when sqlstate = 'PGRST' then ' ' || coalesce(sqlerrm::jsonb ->> 'hint', '') else '' end);
  end;`;

const SETUP = `
${MIGRATION}
create temp table t_out (k text primary key, v text) on commit drop;
grant select, insert on t_out to authenticated, anon;
`;
// The request card N1 confirms: a brief with no link or contact, a key the Worker would have hashed.
const PAYLOAD = (ids) => `jsonb_build_object(
  'specialist_ids', to_jsonb(array[${ids.map((i) => `'${i}'::uuid`).join(', ')}]),
  'title', 'Visto de trabalho em Portugal',
  'brief', 'Tenho uma proposta de emprego em Lisboa e preciso de perceber que visto pedir e que documentos juntar.',
  'case_type', 'no_listed_service', 'help_kind', 'lawyer', 'country_code', 'PT', 'language', 'pt',
  'mode_wanted', 'any', 'time_window', 'flexible', 'sensitive', false, 'reasons', '{}'::jsonb,
  'client_key', repeat('ab', 32), 'card_version', 'quote_request@1')`;
const OPEN = `update public.platform_settings set bool_value = true, jsonb_value = '{"audience": "all"}'::jsonb where key = 'panfilo_negotiation';`;

const cases = [];
const T = (name, body, check, declare = '') => cases.push({ name, sql: `${SETUP}\ndo $$\ndeclare r jsonb; ${declare}\nbegin\n${body}\nend $$;\nselect k, v from t_out order by k;`, check });
const out = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.v]));
const CLIENT = [
  'public.panfilo_case_candidates(uuid[], text)', 'public.panfilo_request_create(jsonb)', 'public.panfilo_requests_mine(uuid, integer)',
  'public.panfilo_request_withdraw(uuid)', 'public.panfilo_requests_export_mine()', 'public.panfilo_requests_erase_mine()',
  'public.panfilo_inbox(text, integer, text)', 'public.panfilo_request_open(uuid)', 'public.panfilo_slots(integer, timestamptz, timestamptz)',
  'public.panfilo_quote_send(uuid, jsonb)', 'public.panfilo_recipient_decline(uuid, text, boolean)', 'public.panfilo_recipients_decline_open()',
  'public.panfilo_request_report(uuid, text)', 'public.panfilo_quote_terms(uuid, timestamptz)', 'public.panfilo_quote_accept(uuid, timestamptz, text)',
  'public.panfilo_adjustment_ask(uuid, numeric, integer, boolean)', 'public.panfilo_adjustment_keep(uuid)',
  'public.panfilo_recipient_languages(uuid[], text)', 'public.panfilo_request_texts_add(uuid, jsonb)',
];
const SERVER = [
  'public.panfilo_text_ok(text, integer, integer)', 'public.panfilo_page_answers(uuid)', 'public.panfilo_specialist_eligible(uuid, uuid, text)',
  'public.panfilo_slot_candidates(uuid, integer, timestamptz, timestamptz, timestamptz)', 'public.panfilo_request_close(uuid, text, text, uuid)',
  'public.panfilo_notifications_write(text[], uuid[], uuid[])', 'public.panfilo_requests_of(uuid, uuid, integer, boolean)',
  'public.panfilo_inbox_item(uuid, boolean)', 'public.panfilo_housekeeping()', 'public.booking_items(uuid[], uuid, text)',
  'public.panfilo_account_language(uuid)', 'public.panfilo_request_texts_frozen()', 'public.panfilo_request_texts_redact()',
];
const TABLES = ['public.panfilo_requests', 'public.panfilo_request_recipients', 'public.panfilo_quotes', 'public.panfilo_case_events', 'public.panfilo_member_blocks', 'public.panfilo_request_texts'];

T('privileges: members call the client functions, nobody else anything; postgres alone opens the notice; definer with a pinned search_path', `
  insert into t_out values
    ('client_authenticated', (${CLIENT.map((f) => `has_function_privilege('authenticated', '${f}', 'EXECUTE')`).join(' and ')})::text),
    ('client_anon', (${CLIENT.map((f) => `has_function_privilege('anon', '${f}', 'EXECUTE')`).join(' or ')})::text),
    ('server_clients', (${SERVER.map((f) => `has_function_privilege('authenticated', '${f}', 'EXECUTE') or has_function_privilege('anon', '${f}', 'EXECUTE')`).join(' or ')})::text),
    ('open_queue', (has_function_privilege('service_role', 'public.panfilo_mode_open_queue(timestamptz)', 'EXECUTE') or has_function_privilege('authenticated', 'public.panfilo_mode_open_queue(timestamptz)', 'EXECUTE'))::text),
    ('public', (select coalesce(bool_or(x.grantee = 0), false) from pg_proc p, aclexplode(p.proacl) x
                 where p.oid in (${[...CLIENT, ...SERVER].map((f) => `'${f}'::regprocedure`).join(', ')}))::text),
    ('shape', (select string_agg(distinct p.prosecdef::text || ':' || array_to_string(p.proconfig, ';'), '|') from pg_proc p
                where p.oid in (${[...CLIENT, ...SERVER].map((f) => `'${f}'::regprocedure`).join(', ')}))),
    ('hub_overview', (has_function_privilege('authenticated', 'public.hub_overview()', 'EXECUTE') and not has_function_privilege('anon', 'public.hub_overview()', 'EXECUTE'))::text);`,
  (r) => out(r).client_authenticated === 'true' && out(r).client_anon === 'false' && out(r).server_clients === 'false' && out(r).open_queue === 'false'
    && out(r).public === 'false' && out(r).shape === 'true:search_path=pg_catalog, public' && out(r).hub_overview === 'true');

T('tables: row security on, no policy, no privilege for members or anon; reports keeps its live policies and its new link', `
  insert into t_out values
    ('rls', (select bool_and(c.relrowsecurity) from pg_class c where c.oid in (${TABLES.map((t) => `'${t}'::regclass`).join(', ')}))::text),
    ('policies', (select count(*) from pg_policies where schemaname = 'public' and tablename in ('panfilo_requests', 'panfilo_request_recipients', 'panfilo_quotes', 'panfilo_case_events', 'panfilo_member_blocks', 'panfilo_request_texts'))::text),
    ('client_privileges', (${TABLES.map((t) => `has_table_privilege('authenticated', '${t}', 'select,insert,update,delete,truncate,references,trigger') or has_table_privilege('anon', '${t}', 'select,insert,update,delete,truncate,references,trigger')`).join(' or ')})::text),
    ('reports_policies', (select string_agg(policyname, ',' order by policyname) from pg_policies where schemaname = 'public' and tablename = 'reports')),
    ('reports_link', (exists (select 1 from pg_constraint where conname = 'reports_panfilo_request_id_fkey') and exists (select 1 from pg_indexes where indexname = 'reports_reporter_panfilo_uidx'))::text);
  ${as(A.n1)}
  ${attempt('read_requests', 'perform count(*) from public.panfilo_requests')}
  ${attempt('read_recipients', 'perform count(*) from public.panfilo_request_recipients')}
  ${attempt('read_quotes', 'perform count(*) from public.panfilo_quotes')}
  ${attempt('read_events', 'perform count(*) from public.panfilo_case_events')}
  ${attempt('write_blocks', `insert into public.panfilo_member_blocks (business_id, member_id) values ('${A.p1}', '${A.n1}')`)}
  ${attempt('eligible', `perform public.panfilo_specialist_eligible('${A.p1}', '${A.n1}', 'no_listed_service')`)}
  ${back}`,
  (r) => out(r).rls === 'true' && out(r).policies === '0' && out(r).client_privileges === 'false'
    && out(r).reports_policies === 'reports_insert_own,reports_select_admin,reports_select_worker,reports_update_admin' && out(r).reports_link === 'true'
    && ['read_requests', 'read_recipients', 'read_quotes', 'read_events', 'write_blocks', 'eligible'].every((k) => out(r)[k] === 'ERROR 42501'));

T('the flow: N1 asks O1 and nobody else sees it; O2 cannot touch it; the specialist never reads the member; the report is written and never read back; every notice is in-app', `
  ${OPEN}
  ${as(A.n1)}
  r := public.panfilo_case_candidates(array['${A.p1}', '${A.p2}']::uuid[], 'no_listed_service');
  insert into t_out values ('candidate', (exists (select 1 from jsonb_array_elements(r -> 'candidates') c where c ->> 'id' = '${A.p1}'))::text);
  r := public.panfilo_request_create(${PAYLOAD([A.p1])});
  req := (r -> 'requests' -> 0 ->> 'id')::uuid;
  rec := (r -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'id')::uuid;
  insert into t_out values ('created', (r -> 'requests' -> 0 ->> 'status') || ':' || (r -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'status'));
  insert into t_out values ('replay', ((public.panfilo_request_create(${PAYLOAD([A.p1])}) -> 'requests' -> 0 ->> 'id')::uuid = req)::text);
  ${back}
  ${as(A.n2)}
  insert into t_out values ('n2_reads', (public.panfilo_requests_mine(req, 1) -> 'requests')::text);
  insert into t_out values ('n2_reads_reports', (select count(*) from public.reports)::text);
  ${attempt('n2_withdraws', 'perform public.panfilo_request_withdraw(req)')}
  ${back}
  ${as(A.o2)}
  ${attempt('o2_opens', 'perform public.panfilo_request_open(rec)')}
  ${attempt('o2_quotes', `perform public.panfilo_quote_send(rec, '{"price": 0, "currency": null, "price_includes_taxes": true, "duration_minutes": 60, "mode": "standard", "proposed_times": [], "panfilo_may_book": false, "validity_hours": 72}'::jsonb)`)}
  ${attempt('o2_declines', `perform public.panfilo_recipient_decline(rec, 'other')`)}
  ${attempt('o2_reports', `perform public.panfilo_request_report(rec, 'spam')`)}
  ${back}
  ${as(A.o1)}
  r := public.panfilo_inbox('new');
  insert into t_out values ('o1_sees', (exists (select 1 from jsonb_array_elements(r -> 'items') i where (i ->> 'recipient_id')::uuid = rec))::text);
  insert into t_out values ('o1_hygiene', (position('${A.n1}' in r::text) = 0 and position('name' in r::text) = 0 and position('avatar' in r::text) = 0 and position('brief' in r::text) = 0)::text);
  r := public.panfilo_request_open(rec);
  insert into t_out values ('o1_opens', (r ->> 'status') || ':' || (r ->> 'brief' like 'Tenho uma proposta%')::text || ':' || (position('${A.n1}' in r::text) = 0)::text);
  perform public.panfilo_request_report(rec, 'spam');
  -- A staff account reads every report by design (reports_select_admin / _worker); only a plain specialist proves the point.
  insert into t_out values ('o1_reads_report_back', case when public.is_admin() or public.worker_has_permission('reports') then 'staff' else (select count(*) from public.reports)::text end);
  ${back}
  insert into t_out values
    ('report_row', (select count(*) from public.reports where reporter_id = '${A.o1}' and reported_user_id = '${A.n1}' and panfilo_request_id = req and status = 'pending')::text),
    ('in_app_only', (select bool_and(email_status = 'skip') from public.notifications where type like 'panfilo\\_%' and type <> 'panfilo_mode_intro')::text),
    -- This request's notice only (its dedupe key names the recipient row): real requests to the same page exist since the opening.
    ('request_notice', (select count(*) from public.notifications where type = 'panfilo_request' and user_id = '${A.o1}' and business_id = '${A.p1}'
                          and dedupe_key = 'panfilo:' || rec::text || ':panfilo_request'
                          and position('Visto de trabalho' in title || content) = 0)::text);`,
  (r) => out(r).candidate === 'true' && out(r).created === 'open:sent' && out(r).replay === 'true' && out(r).n2_reads === '[]'
    && out(r).n2_withdraws === 'ERROR PGRST panfilo_request_unavailable'
    && ['o2_opens', 'o2_quotes', 'o2_declines', 'o2_reports'].every((k) => out(r)[k] === 'ERROR PGRST panfilo_request_unavailable')
    && out(r).o1_sees === 'true' && out(r).o1_hygiene === 'true' && out(r).o1_opens === 'seen:true:true' && ['0', 'staff'].includes(out(r).o1_reads_report_back)
    && out(r).n2_reads_reports === '0'
    && out(r).report_row === '1' && out(r).in_app_only === 'true' && out(r).request_notice === '1',
  'req uuid; rec uuid;');

T('translations: the member\'s request is written in the language of the specialist\'s account, the specialist reads it with the original beside, and nobody touches the table', `
  ${OPEN}
  ${as(A.n1)}
  -- Read before sending, as the Worker does: once the request exists the page takes no second one from N1.
  insert into t_out values ('languages', array_to_string(public.panfilo_recipient_languages(array['${A.p1}'::uuid], 'no_listed_service'), ','));
  r := public.panfilo_request_create(${PAYLOAD([A.p1])});
  req := (r -> 'requests' -> 0 ->> 'id')::uuid;
  rec := (r -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'id')::uuid;
  ${back}
  -- The live owner reads English or Portuguese: the case proves whichever is true, never assumes it.
  lang := public.panfilo_account_language('${A.o1}');
  insert into t_out values ('lang', lang);
  ${as(A.n1)}
  ${attempt('read_table', 'perform count(*) from public.panfilo_request_texts')}
  ${attempt('own_language', `perform public.panfilo_request_texts_add(req, jsonb_build_array(jsonb_build_object('language', 'pt', 'title', 'Visto de trabalho', 'brief', 'Tenho uma proposta de emprego em Lisboa e preciso de ajuda.')))`)}
  if lang <> 'pt' then
    insert into t_out values ('added', public.panfilo_request_texts_add(req, jsonb_build_array(jsonb_build_object(
      'language', lang, 'title', 'Work visa in Portugal',
      'brief', 'I have a job offer in Lisbon and need to understand which visa to apply for and which documents to gather.')))::text);
  end if;
  ${back}
  ${as(A.o2)}
  ${attempt('o2_adds', `perform public.panfilo_request_texts_add(req, jsonb_build_array(jsonb_build_object('language', 'en', 'title', 'Work visa', 'brief', 'I have a job offer in Lisbon and need help with the visa.')))`)}
  ${back}
  ${as(A.o1)}
  r := public.panfilo_request_open(rec);
  insert into t_out values ('o1_reads', coalesce(r ->> 'title', '') || '|' || coalesce(r ->> 'translated_from', '-') || '|' || coalesce(r ->> 'title_original', '-')
                                        || '|' || (coalesce(r ->> 'brief', '') like 'I have a job offer%')::text || '|' || (coalesce(r ->> 'brief_original', '') like 'Tenho uma proposta%')::text);
  ${back}`,
  (r) => {
    const o = out(r);
    const common = ['pt', 'en', 'fr', 'es'].includes(o.lang) && o.languages === o.lang && o.read_table === 'ERROR 42501'
      && o.own_language === 'ERROR PGRST panfilo_request_invalid' && o.o2_adds === 'ERROR PGRST panfilo_request_unavailable';
    return o.lang === 'pt'
      ? common && o.o1_reads === 'Visto de trabalho em Portugal|-|-|false|false'
      : common && o.added === '1' && o.o1_reads === 'Work visa in Portugal|pt|Visto de trabalho em Portugal|true|true';
  },
  'req uuid; rec uuid; lang text;');

T('a block either way: the page leaves the candidates, and a proposal already made cannot be accepted', `
  ${OPEN}
  ${as(A.n1)}
  r := public.panfilo_request_create(${PAYLOAD([A.p1])});
  req := (r -> 'requests' -> 0 ->> 'id')::uuid;
  rec := (r -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'id')::uuid;
  ${back}
  ${as(A.o1)}
  r := public.panfilo_slots(60, now(), now() + interval '14 days');
  -- A free time far enough ahead that the proposal keeps over an hour of validity.
  slot := (select min(s::timestamptz) from jsonb_array_elements_text(r -> 'slots') s where s::timestamptz > now() + interval '8 hours');
  insert into t_out values ('has_slot', (slot is not null)::text);
  if slot is not null then
    r := public.panfilo_quote_send(rec, jsonb_build_object('price', 0, 'currency', null, 'price_includes_taxes', true, 'duration_minutes', 60, 'mode', 'standard',
                                                            'proposed_times', jsonb_build_array(slot), 'panfilo_may_book', false, 'validity_hours', 72));
    q := (r -> 'quote' ->> 'id')::uuid;
  end if;
  ${back}
  ${as(A.n1)}
  insert into t_out values ('terms_before', case when slot is null then 'skipped' else (public.panfilo_quote_terms(q, slot) ->> 'quote_id' = q::text)::text end);
  ${back}
  insert into public.user_blocks (blocker_id, blocked_id, kind) values ('${A.n1}', '${A.o1}', 'block');
  ${as(A.n1)}
  insert into t_out values ('candidates_after', (public.panfilo_case_candidates(array['${A.p1}']::uuid[], 'no_listed_service') -> 'candidates')::text);
  ${slotDependent('terms_after', 'perform public.panfilo_quote_terms(q, slot)')}
  ${slotDependent('accept_after', 'perform public.panfilo_quote_accept(q, slot, null)')}
  ${back}`,
  (r) => out(r).candidates_after === '[]'
    && (out(r).has_slot === 'false'
      ? out(r).terms_before === 'skipped'
      : out(r).terms_before === 'true' && out(r).terms_after === 'ERROR PGRST booking_unavailable' && out(r).accept_after === 'ERROR PGRST booking_unavailable'),
  'req uuid; rec uuid; q uuid; slot timestamptz;');

T('anon, a session with no subject, and a member with no page are refused', `
  ${asAnon}
  ${attempt('anon_candidates', `perform public.panfilo_case_candidates(array['${A.p1}']::uuid[], 'no_listed_service')`)}
  ${attempt('anon_inbox', `perform public.panfilo_inbox('new')`)}
  ${back}
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true); set local role authenticated;
  ${attempt('no_subject', `perform public.panfilo_requests_mine(null, 20)`)}
  ${back}
  ${as(A.n1)}
  ${attempt('no_page_inbox', `perform public.panfilo_inbox('new')`)}
  ${attempt('no_page_decline_open', `perform public.panfilo_recipients_decline_open()`)}
  ${back}`,
  (r) => out(r).anon_candidates === 'ERROR 42501' && out(r).anon_inbox === 'ERROR 42501' && out(r).no_subject === 'ERROR PGRST auth_required'
    && out(r).no_page_inbox === 'ERROR PGRST business_required' && out(r).no_page_decline_open === 'ERROR PGRST business_required');

T('booking_items answers the new key to a member through booking_list, null for every ordinary booking', A.w ? `
  ${as(A.w)}
  r := public.booking_list('customer', 'upcoming');
  insert into t_out values ('upcoming', (select coalesce(bool_and(i ? 'panfilo' and i -> 'panfilo' = 'null'::jsonb), true) from jsonb_array_elements(r -> 'items') i)::text);
  r := public.booking_list('customer', 'past');
  insert into t_out values ('past', (select coalesce(bool_and(i ? 'panfilo' and i -> 'panfilo' = 'null'::jsonb), true) from jsonb_array_elements(r -> 'items') i)::text);
  ${back}` : `insert into t_out values ('upcoming', 'no booking to show'), ('past', 'no booking to show');`,
  (r) => A.w ? out(r).upcoming === 'true' && out(r).past === 'true' : true);

// A step that only makes sense when the page had a free slot to propose.
function slotDependent(key, statement) {
  return `
  if slot is null then
    insert into t_out values ('${key}', 'skipped');
  else
    ${attempt(key, statement)}
  end if;`;
}

let failures = 0;
for (const c of cases) {
  const { ok, text } = await query(`begin;\n${c.sql}\nrollback;`);
  let pass = false;
  let detail = '';
  if (!ok) {
    detail = (() => { try { return JSON.parse(text).message; } catch { return text; } })()
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>').slice(0, 300);
  } else {
    let rows = [];
    try { rows = JSON.parse(text); } catch { /* no result set */ }
    pass = !!c.check(rows);
    if (!pass) detail = 'got ' + JSON.stringify(out(rows)).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>').slice(0, 1200);
  }
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${detail ? '  -- ' + detail : ''}`);
}

console.log(`\n${cases.length - failures}/${cases.length} passed`);
process.exit(failures ? 1 : 0);
