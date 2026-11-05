#!/usr/bin/env node
/**
 * Notifications — who may write what (migration 20261015140000).
 *
 *   node supabase/tests/notifications_authorization.mjs
 *
 * Same technique as community_help_authorization.mjs: every case runs against the live database
 * inside a rolled-back transaction, impersonating REAL accounts through `set local role
 * authenticated` + `request.jwt.claims` — the path PostgREST takes. Nothing is ever committed.
 *
 * The rules under test: a member reads, marks read (is_read -> true, nothing else) and deletes only
 * notifications addressed to them and already due; nobody inserts one directly (every legitimate
 * writer is a SECURITY DEFINER function); owning a business page gives no power over the
 * notifications of other accounts that carry the page's id. Before 20261015140000 the cases marked
 * GAP fail on production — that is the hole this migration closes.
 *
 * Actors (discovered, never hard-coded): O, an owner of a business page who is not an admin; M, a
 * member with no page; C, a third account (a customer), active and blocking neither.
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
  with o as (
    select bp.owner_id as id, bp.id as biz from public.business_profiles bp join auth.users u on u.id = bp.owner_id
     where not exists (select 1 from public.user_roles ur where ur.user_id = bp.owner_id and ur.role = 'admin')
     order by bp.created_at limit 1
  ), m as (
    select p.id from public.profiles p join auth.users u on u.id = p.id, o
     where p.id <> o.id
       and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
       and not exists (select 1 from public.business_profiles b where b.owner_id = p.id)
     order by p.created_at limit 1
  ), c as (
    select p.id from public.profiles p join auth.users u on u.id = p.id, o, m
     where p.id not in (o.id, m.id)
       and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
       and not coalesce(p.is_banned, false) and coalesce(p.status, 'active') = 'active'
       and (p.deactivated_until is null or p.deactivated_until < now())
       and not public.users_are_blocked(m.id, p.id) and not public.users_are_blocked(o.id, p.id)
       and not exists (select 1 from public.user_follows f where f.follower_id = m.id and f.followed_id = p.id)
     order by p.created_at limit 1
  )
  select o.id as o, o.biz, m.id as m, c.id as c from o, m, c;`);
if (!actors.ok) throw new Error(actors.text.slice(0, 300));
const A = JSON.parse(actors.text)[0];
if (!A || !A.o || !A.biz || !A.m || !A.c) {
  console.error('Cannot run: need a non-admin page owner, a member with no page and a third active account.');
  process.exit(2);
}

const as = (uid) => `perform set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true); set local role authenticated;`;
const back = `reset role; perform set_config('request.jwt.claims', '', true);`;
// A statement's outcome: '<n> rows', 'inserted' or the SQLSTATE it raised.
const attempt = (key, statement) => `
  begin
    ${statement};
    get diagnostics v_n = row_count;
    insert into t_out values ('${key}', v_n || ' rows');
  exception when others then
    insert into t_out values ('${key}', 'ERROR ' || sqlstate);
  end;`;

// The fixture, written by the platform (postgres) before anyone acts: M has two due notifications and
// one not due yet; O has one about its page; C has a booking reminder that carries O's page.
const SETUP = `
create temp table t_out (k text primary key, v text) on commit drop;
create temp table t_ids (k text primary key, id uuid) on commit drop;
-- The cases record their outcome while acting as a member.
grant select, insert on t_out to authenticated;
grant select on t_ids to authenticated;
insert into public.notifications (user_id, business_id, type, title, dedupe_key, is_read, scheduled_for) values
  ('${A.m}', null, 'nauth_probe', 'M1', 'nauth_' || gen_random_uuid(), false, null),
  ('${A.m}', null, 'nauth_probe', 'M2', 'nauth_' || gen_random_uuid(), false, null),
  ('${A.m}', null, 'nauth_probe', 'M later', 'nauth_' || gen_random_uuid(), false, now() + interval '2 days'),
  ('${A.o}', '${A.biz}', 'nauth_probe', 'O page', 'nauth_' || gen_random_uuid(), false, null),
  ('${A.c}', '${A.biz}', 'nauth_probe', 'C reminder', 'nauth_' || gen_random_uuid(), false, null);
insert into t_ids select title, id from public.notifications where type = 'nauth_probe';
`;
const id = (k) => `(select id from t_ids where k = '${k}')`;

const cases = [];
const T = (name, body, check) => cases.push({ name, sql: `${SETUP}\ndo $$\ndeclare v_n int;\nbegin\n${body}\nend $$;\nselect k, v from t_out order by k;`, check });
const out = (rows) => Object.fromEntries(rows.map((r) => [r.k, r.v]));

T('a member reads its own due notifications, not the one scheduled for later', `
  ${as(A.m)}
  insert into t_out select 'visible', count(*)::text from public.notifications where type = 'nauth_probe';
  ${back}`,
  (r) => out(r).visible === '2');

T('a member marks its own notifications read (NotificationsPage)', `
  ${as(A.m)}
  ${attempt('mark', `update public.notifications set is_read = true where user_id = '${A.m}' and is_read = false and type = 'nauth_probe'`)}
  ${back}
  insert into t_out select 'later_unread', (not is_read)::text from public.notifications where id = ${id('M later')};`,
  (r) => out(r).mark === '2 rows' && out(r).later_unread === 'true');

T('GAP: a member cannot set its own notification back to unread', `
  update public.notifications set is_read = true where id = ${id('M1')};
  ${as(A.m)}
  ${attempt('unread', `update public.notifications set is_read = false where id = ${id('M1')}`)}
  ${back}`,
  (r) => out(r).unread === 'ERROR 42501');

T('GAP: a member cannot rewrite its own notification (text, link, e-mail, page, recipient)', `
  ${as(A.m)}
  ${attempt('title', `update public.notifications set title = 'rewritten', content = 'x' where id = ${id('M1')}`)}
  ${attempt('link', `update public.notifications set link_path = '/elsewhere' where id = ${id('M1')}`)}
  ${attempt('email', `update public.notifications set email_status = 'pending', email_params = '{"kind":"x"}' where id = ${id('M1')}`)}
  ${attempt('page', `update public.notifications set business_id = '${A.biz}' where id = ${id('M1')}`)}
  ${attempt('recipient', `update public.notifications set user_id = '${A.c}' where id = ${id('M1')}`)}
  ${back}`,
  (r) => ['title', 'link', 'email', 'page', 'recipient'].every((k) => out(r)[k] === 'ERROR 42501'));

T('GAP: a member cannot insert a notification, not even for itself', `
  ${as(A.m)}
  ${attempt('self', `insert into public.notifications (user_id, type, title, dedupe_key) values ('${A.m}', 'nauth_probe', 'self', 'nauth_' || gen_random_uuid())`)}
  ${back}`,
  (r) => out(r).self === 'ERROR 42501');

T('a member cannot delete notifications (by id or "clear all"): deleted booking reminders would be re-created and re-sent every 5 minutes', `
  ${as(A.m)}
  ${attempt('by_id', `delete from public.notifications where id = ${id('M1')}`)}
  ${attempt('clear_all', `delete from public.notifications where user_id = '${A.m}' and type = 'nauth_probe'`)}
  ${back}
  insert into t_out select 'left', count(*)::text from public.notifications where user_id = '${A.m}' and type = 'nauth_probe';
  insert into t_out select 'later_left', count(*)::text from public.notifications where id = ${id('M later')};`,
  (r) => out(r).by_id === '0 rows' && out(r).clear_all === '0 rows' && out(r).left === '3' && out(r).later_left === '1');

T('GAP: a page owner cannot write a notification into another account under its page', `
  ${as(A.o)}
  ${attempt('forge', `insert into public.notifications (user_id, business_id, type, title, content, link_path, dedupe_key)
                        values ('${A.c}', '${A.biz}', 'nauth_probe', 'forged', 'written by a page owner', '/anywhere', 'nauth_' || gen_random_uuid())`)}
  ${back}
  insert into t_out select 'forged_rows', count(*)::text from public.notifications where user_id = '${A.c}' and title = 'forged';`,
  (r) => out(r).forge === 'ERROR 42501' && out(r).forged_rows === '0');

T("GAP: a page owner cannot read, mark read, toggle or delete a customer's notification that carries its page", `
  ${as(A.o)}
  insert into t_out select 'visible', count(*)::text from public.notifications where id = ${id('C reminder')};
  ${attempt('mark', `update public.notifications set is_read = true where business_id = '${A.biz}' and id = ${id('C reminder')}`)}
  ${attempt('toggle', `update public.notifications set is_read = false where id = ${id('C reminder')}`)}
  ${attempt('delete', `delete from public.notifications where id = ${id('C reminder')}`)}
  ${back}
  insert into t_out select 'after', coalesce((select (not is_read)::text from public.notifications where id = ${id('C reminder')}), 'gone');`,
  (r) => out(r).visible === '0' && out(r).mark === '0 rows' && out(r).toggle === '0 rows' && out(r).delete === '0 rows' && out(r).after === 'true');

T("GAP: statements that read no column (judged by the UPDATE/DELETE policies alone) mark read only the caller's own due rows and delete nothing", `
  ${as(A.o)}
  update public.notifications set is_read = true where true;
  delete from public.notifications where true;
  ${back}
  ${as(A.m)}
  update public.notifications set is_read = true where true;
  delete from public.notifications where true;
  ${back}
  insert into t_out select 'customer_row', coalesce((select (not is_read)::text from public.notifications where id = ${id('C reminder')}), 'gone');
  insert into t_out select 'later_row', coalesce((select (not is_read)::text from public.notifications where id = ${id('M later')}), 'gone');
  insert into t_out select 'own_rows_gone', (not exists (select 1 from public.notifications where id in (${id('M1')}, ${id('M2')}, ${id('O page')})))::text;`,
  (r) => out(r).customer_row === 'true' && out(r).later_row === 'true' && out(r).own_rows_gone === 'false');

T('a page owner still reads and marks read the notifications addressed to it about its page (BusinessPage); delete does nothing, as live', `
  ${as(A.o)}
  insert into t_out select 'own_visible', count(*)::text from public.notifications where business_id = '${A.biz}' and id = ${id('O page')};
  update public.notifications set is_read = true where business_id = '${A.biz}' and is_read = false and type = 'nauth_probe';
  ${back}
  insert into t_out select 'own_read', is_read::text from public.notifications where id = ${id('O page')};
  ${as(A.o)}
  ${attempt('delete', `delete from public.notifications where id = ${id('O page')}`)}
  ${back}`,
  (r) => out(r).own_visible === '1' && out(r).own_read === 'true' && out(r).delete === '0 rows');

T('GAP: a page owner cannot re-address its own page notification to another account', `
  ${as(A.o)}
  ${attempt('readdress', `update public.notifications set user_id = '${A.c}' where id = ${id('O page')}`)}
  ${back}`,
  (r) => out(r).readdress === 'ERROR 42501');

T("SECURITY DEFINER writers still deliver: a member's follow writes the followed account's notification", `
  ${as(A.m)}
  perform public.follow_user('${A.c}'::uuid);
  ${back}
  insert into t_out select 'notified', count(*)::text from public.notifications
   where user_id = '${A.c}' and type = 'new_companion' and link_path = '/profile/${A.m}';`,
  (r) => out(r).notified === '1');

T('session_pulse() still answers a member, and sees its due unread notification', `
  ${as(A.m)}
  insert into t_out select 'unread', (public.session_pulse() ->> 'unread_notifications');
  insert into t_out select 'keys', (select string_agg(k, ',' order by k) from jsonb_object_keys(public.session_pulse()) k);
  ${back}`,
  // next_session is the session countdown's key (20261022150000).
  (r) => out(r).unread === 'true' && out(r).keys === 'next_session,pending_compliance,unread_messages,unread_notifications');

T('GAP: privileges — authenticated may not INSERT, may UPDATE only is_read; anon has nothing', `
  insert into t_out values
    ('insert', has_table_privilege('authenticated', 'public.notifications', 'INSERT')::text),
    ('update_table', has_table_privilege('authenticated', 'public.notifications', 'UPDATE')::text),
    ('update_is_read', has_column_privilege('authenticated', 'public.notifications', 'is_read', 'UPDATE')::text),
    ('update_other', has_any_column_privilege('authenticated', 'public.notifications', 'UPDATE')::text),
    ('update_title', has_column_privilege('authenticated', 'public.notifications', 'title', 'UPDATE')::text),
    ('anon', (has_any_column_privilege('anon', 'public.notifications', 'SELECT')
              or has_any_column_privilege('anon', 'public.notifications', 'INSERT')
              or has_any_column_privilege('anon', 'public.notifications', 'UPDATE')
              or has_table_privilege('anon', 'public.notifications', 'DELETE'))::text),
    ('policies', (select string_agg(polname || ':' || polcmd::text, ',' order by polname) from pg_policy
                   where polrelid = 'public.notifications'::regclass));`,
  (r) => out(r).insert === 'false' && out(r).update_table === 'false' && out(r).update_is_read === 'true'
    && out(r).update_title === 'false' && out(r).anon === 'false'
    && out(r).policies === 'notifications_select_own:r,notifications_update_own:w');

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
