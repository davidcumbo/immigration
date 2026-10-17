// Scheduling authorization — the grants and predicates of the services & scheduling release, proved on
// the live database inside ONE transaction that is rolled back. Read-only in effect: nothing is kept.
//
// When the scheduling tables are not there yet, both migrations are injected into the transaction
// (20261015160000 and 20261015165000, in version order), so the suite proves the release before it is
// applied; once applied, the injection is skipped and the same rules are proved on the real schema.
//
//   node supabase/tests/scheduling_authorization.mjs
//
// Credentials: SUPABASE_ACCESS_TOKEN from the environment, else the gitignored .mcp.json of this
// checkout, else the main checkout's (a git worktree has none). The token is never printed.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEDULING_MIGRATIONS, schedulingInjection } from './scheduling_migrations.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
const TOKEN_FILES = [
  resolve(REPO, '.mcp.json'),
  'C:/Users/Dav HUSTLER/Documents/IMMIGRATION/Immigration project/.mcp.json',
];

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  for (const file of TOKEN_FILES) {
    try {
      const token = JSON.parse(readFileSync(file, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
      if (token) return token;
    } catch {
      // not here; try the next location
    }
  }
  console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
  process.exit(2);
}

const token = accessToken();

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

// Every new and rewritten function, with the security mode, volatility and EXECUTE grantees of
// Appendix A.2 of the release. "client" = {authenticated, postgres, service_role}; "service" = {postgres, service_role}.
const CLIENT = "array['authenticated', 'postgres', 'service_role']";
const SERVICE = "array['postgres', 'service_role']";
const FUNCTIONS = [
  ['public.booking_menu(uuid)', true, CLIENT, 's'],
  ['public.booking_create(uuid,timestamptz,text,text,text)', true, CLIENT, 'v'],
  ['public.booking_decide(uuid,text,text)', true, CLIENT, 'v'],
  ['public.booking_cancel(uuid,text)', true, CLIENT, 'v'],
  ['public.booking_list(text,text,integer,text,uuid)', true, CLIENT, 's'],
  ['public.service_list_mine()', true, CLIENT, 's'],
  ['public.service_save(jsonb,uuid)', true, CLIENT, 'v'],
  ['public.service_remove(uuid)', true, CLIENT, 'v'],
  ['public.availability_get()', true, CLIENT, 's'],
  ['public.availability_save(jsonb)', true, CLIENT, 'v'],
  ['public.booking_slots_shared(uuid,date)', true, SERVICE, 's'],
  ['public.booking_housekeeping()', true, SERVICE, 'v'],
  ['public.booking_slot_candidates(uuid,timestamptz,timestamptz,boolean,timestamptz)', true, SERVICE, 's'],
  ['public.booking_business_state(uuid)', true, SERVICE, 's'],
  ['public.video_bookings_open(uuid)', true, SERVICE, 's'],
  ['public.bookings_notify()', true, SERVICE, 'v'],
  ['public.bookings_enforce_transition()', true, SERVICE, 'v'],
  ['public.bookings_derive_legacy_datetime()', true, SERVICE, 'v'],
  ['public.services_derive_duration()', true, SERVICE, 'v'],
  ['public.enforce_service_moderation()', true, SERVICE, 'v'],
  ['public.create_booking_reminders()', true, SERVICE, 'v'],
  ['public.html_escape(text)', false, SERVICE, 'i'],
  ['public.text_is_clean(text)', false, SERVICE, 'i'],
  ['public.service_is_listed(text,boolean,timestamptz)', false, CLIENT, 'i'],
  ['public.business_is_listed(text,timestamptz)', false, CLIENT, 's'],
  ['public.is_supported_time_zone(text)', false, CLIENT, 's'],
  ['public.booking_refuse(integer,text,text,text)', false, SERVICE, null],
  ['public.render_notification_email(text,text,jsonb)', false, SERVICE, null],
  ['public.dispatch_notification_email(uuid)', true, SERVICE, null],
  ['public.validate_business_timezone()', false, SERVICE, null],
  ['public.moderate_service(uuid,text,text)', true, CLIENT, null],
  ['public.fin_pending_approval_modules()', true, CLIENT, null],
  ['public.mentoring_booking_facts(uuid)', true, SERVICE, null],
  ['public.mentoring_upcoming()', true, CLIENT, null],
  ['public.mentoring_materialize_due(integer,uuid[],integer)', true, SERVICE, null],
  ['public.hub_overview()', true, CLIENT, null],
  ['public.hub_clients(text,text,integer,integer)', true, CLIENT, null],
  ['public.hub_client_detail(uuid)', true, CLIENT, null],
  ['public.hub_finance_summary()', true, CLIENT, null],
  ['public.hub_analytics()', true, CLIENT, null],
  ['public.search_project_entity(text,uuid)', true, SERVICE, null],
  ['public.search_hydrate_v1(jsonb)', false, CLIENT, null],
  ['public.get_cached_business_suggestions(uuid)', false, CLIENT, null],
  // The readers of the second file (20261015165000): the same ACL, the listed predicates.
  ['public.rec_surface_services(integer,integer)', true, CLIENT, null],
];
const NEW_TABLES = ['booking_settings', 'availability_rules', 'availability_time_off', 'booking_notes', 'mentoring_video_pilot'];
// The readers that must state the listed predicates themselves (A13): their definitions must name them.
const PREDICATE_READERS = [
  'public.rec_surface_services(integer,integer)',
  'public.get_cached_business_suggestions(uuid)',
  'public.search_project_entity(text,uuid)',
  'public.search_hydrate_v1(jsonb)',
];

const sqlLiteral = (s) => `'${String(s).replace(/'/g, "''")}'`;
const functionRows = FUNCTIONS.map(([sig, definer, grantees, vol]) =>
  `  perform pg_temp.want('ACL', ${sqlLiteral(sig)}, pg_temp.fn_reason(${sqlLiteral(sig)}, ${definer}, ${grantees}, ${vol === null ? 'null' : sqlLiteral(vol)}) is null,
    coalesce(pg_temp.fn_reason(${sqlLiteral(sig)}, ${definer}, ${grantees}, ${vol === null ? 'null' : sqlLiteral(vol)}), 'as A.2'));`).join('\n');


const helpers = `
create temp table results (ts timestamptz not null default clock_timestamp(), grp text not null, check_name text not null, outcome text not null);
create function pg_temp.want(p_grp text, p_name text, p_ok boolean, p_detail text default '') returns void language plpgsql as $f$
begin
  insert into results (grp, check_name, outcome) values (p_grp, p_name || coalesce(' (' || nullif(p_detail, 'as A.2') || ')', ''),
    case when p_ok is true then 'PASS' else 'FAIL' end);
end $f$;
create function pg_temp.fn_reason(p_sig text, p_definer boolean, p_grantees text[], p_vol text) returns text language plpgsql as $f$
declare v_oid oid; v_def boolean; v_vol text; v_acl text[];
begin
  v_oid := to_regprocedure(p_sig)::oid;
  if v_oid is null then return 'missing'; end if;
  select p.prosecdef, p.provolatile::text,
         (select array_agg(distinct coalesce(r.rolname, 'public') order by coalesce(r.rolname, 'public'))
            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a left join pg_roles r on r.oid = a.grantee
           where a.privilege_type = 'EXECUTE')
    into v_def, v_vol, v_acl
    from pg_proc p where p.oid = v_oid;
  if v_def is distinct from p_definer then return 'security definer is ' || v_def; end if;
  if p_vol is not null and v_vol is distinct from p_vol then return 'volatility is ' || v_vol; end if;
  if v_acl is distinct from p_grantees then return 'EXECUTE granted to ' || array_to_string(v_acl, ','); end if;
  return null;
end $f$;
`;

const sql = [
  'begin;',
  schedulingInjection(),
  helpers,
  // ACL: every function of Appendix A.2 (the readers of the second file included).
  'do $g$ begin',
  functionRows,
  'end $g$;',
  // Tables: closed to the client roles; services and bookings take no direct writes.
  `do $t$ declare t text; begin
  foreach t in array array[${NEW_TABLES.map((t) => sqlLiteral(t)).join(', ')}] loop
    perform pg_temp.want('TABLES', t || ' closed to client roles',
      (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)
      and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t)
      and not has_table_privilege('anon', 'public.' || t, 'select,insert,update,delete')
      and not has_table_privilege('authenticated', 'public.' || t, 'select,insert,update,delete'));
  end loop;
  perform pg_temp.want('TABLES', 'services take no direct writes from authenticated',
    not has_table_privilege('authenticated', 'public.services', 'insert,update,delete'));
  perform pg_temp.want('TABLES', 'bookings take no direct writes from authenticated',
    not has_table_privilege('authenticated', 'public.bookings', 'insert,update,delete'));
  perform pg_temp.want('TABLES', 'anon holds nothing on bookings or services',
    not has_table_privilege('anon', 'public.bookings', 'select,insert,update,delete')
    and not has_table_privilege('anon', 'public.services', 'select,insert,update,delete'));
end $t$;`,
  // Predicates: the readers name the listed predicates in their definitions (A13), and the search link is ?tab=services.
  `do $p$ begin
  perform pg_temp.want('PREDICATES', 'the readers state the listed predicates', ${PREDICATE_READERS.length} = (
    select count(*) from unnest(array[${PREDICATE_READERS.map((s) => sqlLiteral(s)).join(', ')}]) s
     where pg_get_functiondef(to_regprocedure(s)::oid) like '%service_is_listed%'
       and pg_get_functiondef(to_regprocedure(s)::oid) like '%business_is_listed%'));
  perform pg_temp.want('PREDICATES', 'a service link goes to its services tab',
    pg_get_functiondef(to_regprocedure('public.search_project_entity(text,uuid)')::oid) like '%tab=services%');
end $p$;`,
  'select grp, check_name, outcome from results order by ts, check_name;',
  'rollback;',
].join('\n');

const res = await query(sql);
if (!res.ok) {
  console.error(`SQL ERROR (HTTP ${res.status}) — the transaction was not completed; nothing is kept.`);
  console.error(res.text.slice(0, 3000));
  process.exit(1);
}
const rows = JSON.parse(res.text);
console.log(`scheduling authorization: one transaction, rolled back; migrations: ${SCHEDULING_MIGRATIONS.map((m) => m.name).join(', ')}`);
let failed = 0;
for (const row of rows) {
  if (row.outcome !== 'PASS') failed++;
  console.log(`  ${row.outcome === 'PASS' ? 'v' : 'x'} ${row.grp}: ${row.check_name}`);
}
console.log(`\n${rows.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 && rows.length > 0 ? 0 : 1);
