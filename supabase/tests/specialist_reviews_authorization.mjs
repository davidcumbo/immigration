#!/usr/bin/env node
/**
 * Verified specialist reviews — who may write and read what (migration 20261024140000).
 *
 *   node supabase/tests/specialist_reviews_authorization.mjs
 *   node supabase/tests/specialist_reviews_authorization.mjs --with-migration <path>   (rehearsal)
 *
 * Same technique as notifications_authorization.mjs: every case runs against the live database inside
 * a rolled-back transaction, impersonating REAL accounts through `set local role authenticated` +
 * `request.jwt.claims` — the path PostgREST takes. Nothing is ever committed. With --with-migration,
 * the migration runs first inside each transaction, so the cases prove it before it is applied.
 *
 * Actors (discovered, never hard-coded): C, a customer whose confirmed session with a listed
 * specialist has come; O, that specialist; M, a member with no booking of O's page.
 * Prints case names and counts only — never an id, a token or a secret.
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
const MIGRATION = migrationArg > 0 ? readFileSync(process.argv[migrationArg + 1], 'utf8') : '';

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
  with c as (
    select b.user_id as c, b.business_id as biz, bp.owner_id as o
      from public.bookings b
      join public.business_profiles bp on bp.id = b.business_id
      join public.profiles p on p.id = b.user_id
      join public.profiles op on op.id = bp.owner_id
     where b.status in ('approved', 'completed') and b.starts_at <= now()
       and public.business_is_listed(bp.status, bp.deactivated_until)
       and bp.owner_id <> b.user_id
       and not coalesce(p.is_banned, false) and (p.deactivated_until is null or p.deactivated_until <= now())
       and not coalesce(op.is_banned, false)
       and not exists (select 1 from public.compliance_demands d where d.user_id = b.user_id and d.status = 'pending')
     order by b.starts_at desc limit 1
  ), m as (
    select p.id as m from public.profiles p join auth.users u on u.id = p.id, c
     where p.id not in (c.c, c.o)
       and not exists (select 1 from public.bookings b where b.user_id = p.id and b.business_id = c.biz)
       and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
       and not coalesce(p.is_banned, false)
       and not exists (select 1 from public.compliance_demands d where d.user_id = p.id and d.status = 'pending')
     order by p.created_at limit 1
  )
  select c.c, c.biz, c.o, m.m from c, m;`);
if (!actors.ok) throw new Error(actors.text.slice(0, 300));
const A = JSON.parse(actors.text)[0];
if (!A || !A.c || !A.biz || !A.o || !A.m) {
  console.error('Cannot run: need a customer whose confirmed session with a listed specialist has come, and a member with no booking there.');
  process.exit(2);
}

const as = (uid) => `perform set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true); set local role authenticated;`;
const asAnon = `perform set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;`;
const back = `reset role; perform set_config('request.jwt.claims', '', true);`;
// A statement's outcome: '<n> rows' or the SQLSTATE it raised.
const attempt = (key, statement) => `
  begin
    ${statement};
    get diagnostics v_n = row_count;
    insert into t_out values ('${key}', v_n || ' rows');
  exception when others then
    insert into t_out values ('${key}', 'ERROR ' || sqlstate);
  end;`;

const SETUP = `
${MIGRATION}
create temp table t_out (k text primary key, v text) on commit drop;
grant select, insert on t_out to authenticated, anon;
`;

const cases = [];
const T = (name, body, check) => cases.push({ name, sql: `${SETUP}\ndo $$\ndeclare v_n int; r jsonb;\nbegin\n${body}\nend $$;\nselect k, v from t_out order by k;`, check });
const out = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.v]));

T('privileges: members read; nobody with a session inserts or updates; only the administrators\' policy deletes; anon has nothing', `
  insert into t_out values
    ('insert', has_table_privilege('authenticated', 'public.reviews', 'INSERT')::text),
    ('update', has_any_column_privilege('authenticated', 'public.reviews', 'UPDATE')::text),
    ('select', has_table_privilege('authenticated', 'public.reviews', 'SELECT')::text),
    ('anon', (has_any_column_privilege('anon', 'public.reviews', 'SELECT') or has_table_privilege('anon', 'public.reviews', 'INSERT')
              or has_any_column_privilege('anon', 'public.reviews', 'UPDATE') or has_table_privilege('anon', 'public.reviews', 'DELETE'))::text),
    ('policies', (select string_agg(polname || ':' || polcmd::text, ',' order by polname) from pg_policy where polrelid = 'public.reviews'::regclass)),
    ('rpcs_member', (has_function_privilege('authenticated', 'public.review_submit(uuid,integer,text)', 'EXECUTE')
                     and has_function_privilege('authenticated', 'public.review_delete(uuid)', 'EXECUTE')
                     and has_function_privilege('authenticated', 'public.specialist_reviews(uuid,timestamptz,uuid,integer)', 'EXECUTE'))::text),
    ('rpcs_anon', (has_function_privilege('anon', 'public.review_submit(uuid,integer,text)', 'EXECUTE')
                   or has_function_privilege('anon', 'public.review_delete(uuid)', 'EXECUTE')
                   or has_function_privilege('anon', 'public.specialist_reviews(uuid,timestamptz,uuid,integer)', 'EXECUTE')
                   or has_function_privilege('anon', 'public.review_json(uuid)', 'EXECUTE'))::text),
    ('guard_callable', (has_function_privilege('authenticated', 'public.reviews_integrity_guard()', 'EXECUTE')
                        or has_function_privilege('anon', 'public.reviews_integrity_guard()', 'EXECUTE'))::text),
    ('backup_closed', (has_table_privilege('authenticated', 'public.reviews_unverified_20261024', 'SELECT')
                       or has_table_privilege('anon', 'public.reviews_unverified_20261024', 'SELECT'))::text);`,
  (r) => out(r).insert === 'false' && out(r).update === 'false' && out(r).select === 'true' && out(r).anon === 'false'
    && out(r).policies === 'reviews_admin_all:*,reviews_public_select:r'
    && out(r).rpcs_member === 'true' && out(r).rpcs_anon === 'false' && out(r).guard_callable === 'false' && out(r).backup_closed === 'false');

T('every review is backed by its author\'s confirmed session with that specialist, which has come', `
  insert into t_out select 'unbacked', count(*)::text from public.reviews r
   where not exists (select 1 from public.bookings b where b.id = r.booking_id and b.user_id = r.user_id and b.business_id = r.business_id
                       and b.status in ('approved', 'completed') and b.starts_at <= now());
  insert into t_out select 'one_per_customer', (count(*) = count(distinct (business_id, user_id)))::text from public.reviews;`,
  (r) => out(r).unbacked === '0' && out(r).one_per_customer === 'true');

T('the customer whose confirmed session has come reviews; a second call edits the same review', `
  ${as(A.c)}
  r := public.review_submit('${A.biz}'::uuid, 5, 'Sessao muito util e bem preparada.');
  insert into t_out values ('first', r ->> 'ok');
  r := public.review_submit('${A.biz}'::uuid, 4, 'Pensei melhor e fico pelas quatro.');
  insert into t_out values ('second', r ->> 'ok');
  insert into t_out values ('leak', (position('booking' in r::text) > 0)::text);
  ${back}
  insert into t_out select 'rows', count(*)::text from public.reviews where business_id = '${A.biz}' and user_id = '${A.c}';
  insert into t_out select 'state', (rating = 4 and edited_at is not null
      and exists (select 1 from public.bookings b where b.id = booking_id and b.user_id = '${A.c}' and b.business_id = '${A.biz}'
                    and b.status in ('approved', 'completed') and b.starts_at <= now()))::text
    from public.reviews where business_id = '${A.biz}' and user_id = '${A.c}';`,
  (r) => out(r).first === 'true' && out(r).second === 'true' && out(r).rows === '1' && out(r).state === 'true' && out(r).leak === 'false');

T('a member with no booking is refused — through the RPC, and straight at the table', `
  ${as(A.m)}
  r := public.review_submit('${A.biz}'::uuid, 1, 'Nunca tive sessao nenhuma aqui.');
  insert into t_out values ('rpc', coalesce(r ->> 'reason', 'none'));
  ${attempt('insert', `insert into public.reviews (business_id, user_id, booking_id, rating, comment) select '${A.biz}', '${A.m}', b.id, 1, 'Directo para a tabela.' from public.bookings b where b.user_id = '${A.c}' and b.business_id = '${A.biz}' limit 1`)}
  ${attempt('update', `update public.reviews set rating = 1 where business_id = '${A.biz}'`)}
  ${attempt('delete', `delete from public.reviews where business_id = '${A.biz}'`)}
  ${back}`,
  (r) => out(r).rpc === 'booking_required' && out(r).insert === 'ERROR 42501' && out(r).update === 'ERROR 42501' && out(r).delete === '0 rows');

T('the specialist cannot review their own page', `
  ${as(A.o)}
  r := public.review_submit('${A.biz}'::uuid, 5, 'A minha propria pagina, claro.');
  insert into t_out values ('rpc', coalesce(r ->> 'reason', 'none'));
  ${back}`,
  (r) => out(r).rpc === 'own_profile');

T('the table refuses a review no confirmed session backs, even written by postgres', `
  ${attempt('postgres', `insert into public.reviews (business_id, user_id, booking_id, rating, comment) select '${A.biz}', '${A.m}', b.id, 5, 'A sessao de outra pessoa.' from public.bookings b where b.user_id = '${A.c}' and b.business_id = '${A.biz}' limit 1`)}
  ${attempt('backdate', `update public.reviews set created_at = created_at - interval '1 year' where business_id = '${A.biz}'`)}`,
  (r) => out(r).postgres === 'ERROR 42501' && (out(r).backdate === 'ERROR 42501' || out(r).backdate === '0 rows'));

T('what a member reads: the summary of every review, their own state, and never a booking', `
  insert into t_out select 'expected', count(*)::text from public.reviews where business_id = '${A.biz}';
  ${as(A.m)}
  r := public.specialist_reviews('${A.biz}'::uuid);
  insert into t_out values ('count', r -> 'summary' ->> 'count'), ('state', r -> 'viewer' ->> 'state'),
    ('items', jsonb_array_length(r -> 'items')::text), ('leak', (position('booking_id' in r::text) > 0)::text);
  ${back}`,
  (r) => out(r).count === out(r).expected && out(r).state === 'booking_required' && Number(out(r).items) <= 10 && out(r).leak === 'false');

T('the readers that average reviews still answer, and agree with the tab', `
  ${as(A.c)}
  perform public.review_submit('${A.biz}'::uuid, 5, 'Sessao muito util e bem preparada.');
  insert into t_out values ('tab', (public.specialist_reviews('${A.biz}'::uuid) -> 'summary' ->> 'count'));
  insert into t_out values ('profile_view', (public.get_cached_profile_view('${A.o}'::uuid) -> 'businessProfile' ->> 'reviews'));
  insert into t_out select 'summaries', s.reviews::text from public.specialist_review_summaries(array['${A.biz}'::uuid]) s;
  ${back}
  ${asAnon}
  insert into t_out values ('public', (public.public_specialist_profile('${A.o}'::uuid) -> 'specialist' ->> 'reviews'));
  ${back}`,
  (r) => out(r).tab !== undefined && out(r).profile_view === out(r).tab && out(r).summaries === out(r).tab && out(r).public === out(r).tab);

T('review_delete removes only the author\'s own review', `
  ${as(A.c)}
  perform public.review_submit('${A.biz}'::uuid, 3, 'Uma avaliacao para apagar depois.');
  insert into t_out values ('own', (public.review_delete('${A.biz}'::uuid) ->> 'deleted'));
  ${back}
  ${as(A.m)}
  insert into t_out values ('other', (public.review_delete('${A.biz}'::uuid) ->> 'deleted'));
  ${back}
  insert into t_out select 'left', count(*)::text from public.reviews where business_id = '${A.biz}' and user_id = '${A.c}';`,
  (r) => out(r).own === 'true' && out(r).other === 'false' && out(r).left === '0');

T('anon reaches nothing: no table, no RPC', `
  ${asAnon}
  ${attempt('select', `perform count(*) from public.reviews`)}
  ${attempt('read', `perform public.specialist_reviews('${A.biz}'::uuid)`)}
  ${attempt('write', `perform public.review_submit('${A.biz}'::uuid, 5, 'Sem sessao nenhuma aqui.')`)}
  ${back}`,
  (r) => out(r).select === 'ERROR 42501' && out(r).read === 'ERROR 42501' && out(r).write === 'ERROR 42501');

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
    if (!pass) detail = 'got ' + JSON.stringify(out(rows)).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>').slice(0, 300);
  }
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${detail ? '  -- ' + detail : ''}`);
}

console.log(`\n${cases.length - failures}/${cases.length} passed`);
process.exit(failures ? 1 : 0);
