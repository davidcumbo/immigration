#!/usr/bin/env node
/**
 * Community Help — financial + authorization boundary tests.
 *
 *   node supabase/tests/community_help_authorization.mjs
 *
 * Same technique as community_authorization.mjs (which this file otherwise
 * mirrors): every case runs against the live database inside a rolled-back
 * transaction, impersonating a real user via `set local role authenticated`
 * + `request.jwt.claims` — the same path PostgREST takes. Nothing here is
 * ever committed.
 *
 * Unlike the pure-authorization suite, several cases here need a whole
 * lifecycle (create draft -> submit -> approve -> contribute -> confirm) to
 * reach the state under test, and the actor changes mid-flow (member, then
 * leader, then a different member). Each such case is one multi-statement
 * `do $$ ... $$` block that switches identity itself via repeated
 * `perform set_config('request.jwt.claims', ..., true)` calls, ending in a
 * single `select` whose row is what gets asserted on — the Management API
 * endpoint only returns the last statement's result, so every block is
 * written to end with exactly that.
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

function claimsSql(uid) {
  return `perform set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;
}

// ---------------------------------------------------------------------------
// Discover real actors: a country leader, a second country leader in a
// different country (cross-country IDOR), a city leader (cross-city IDOR),
// and two plain members. Falls back gracefully with a clear message rather
// than a cryptic SQL error if this database has none of a required kind.
// ---------------------------------------------------------------------------
async function discoverActors() {
  const res = await query(`
    select
      (select p.id from public.profiles p
        where p.platform_role = 'leader' and p.leadership_country_id is not null
          and exists (select 1 from public.community_local_chapters ch
                       join public.communities cm on cm.id = ch.community_id
                       where cm.country_id = p.leadership_country_id and ch.status = 'active')
        limit 1) as leader,
      (select p.id from public.profiles p
        where p.platform_role = 'leader' and p.leadership_country_id is not null
          and p.leadership_country_id <> coalesce((
            select p2.leadership_country_id from public.profiles p2
             where p2.platform_role = 'leader' and p2.leadership_country_id is not null
               and exists (select 1 from public.community_local_chapters ch
                            join public.communities cm on cm.id = ch.community_id
                            where cm.country_id = p2.leadership_country_id and ch.status = 'active')
             limit 1), '00000000-0000-0000-0000-000000000000'::uuid)
        limit 1) as other_leader,
      (select p.id from public.profiles p where p.platform_role = 'user'
        order by p.created_at limit 1) as member,
      (select p.id from public.profiles p where p.platform_role = 'user'
        order by p.created_at desc limit 1) as member2;`);
  if (!res.ok) throw new Error(res.text);
  const a = JSON.parse(res.text)[0];

  const ctx = await query(`
    select
      (select p.leadership_country_id from public.profiles p where p.id = '${a.leader}') as leader_country,
      (select ch.id from public.community_local_chapters ch
        join public.communities cm on cm.id = ch.community_id
        where cm.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.leader}')
          and ch.status = 'active'
        order by ch.city limit 1) as chapter_a,
      (select ch.id from public.community_local_chapters ch
        join public.communities cm on cm.id = ch.community_id
        where cm.country_id = (select p.leadership_country_id from public.profiles p where p.id = '${a.leader}')
          and ch.status = 'active'
        order by ch.city desc limit 1) as chapter_b,
      (select p.id from public.profiles p
        where p.platform_role = 'coordinator'
          and p.leadership_country_id = (select p2.leadership_country_id from public.profiles p2 where p2.id = '${a.leader}')
          and public.community_city_key(p.leadership_city) <> (
            select ch.city_key from public.community_local_chapters ch
             join public.communities cm on cm.id = ch.community_id
             where cm.country_id = (select p2.leadership_country_id from public.profiles p2 where p2.id = '${a.leader}')
               and ch.status = 'active' order by ch.city limit 1)
        limit 1) as city_leader;`);
  if (!ctx.ok) throw new Error(ctx.text);
  return { ...a, ...JSON.parse(ctx.text)[0] };
}

const A = await discoverActors();
for (const required of ['leader', 'other_leader', 'member', 'member2', 'chapter_a', 'chapter_b']) {
  if (!A[required]) {
    console.error(`Cannot run: no ${required} found (need a country leader with an active chapter, a second country's leader, two members, two chapters).`);
    process.exit(2);
  }
}
// A city leader whose own chapter differs from chapter_a is optional (scenario F);
// skip that one case gracefully if this database has none.
const HAVE_CITY_LEADER = !!A.city_leader;

const cases = [];
const T = (name, sql, check) => cases.push({ name, sql, check });

// ---------------------------------------------------------------------------
// Scenario A + full lifecycle + B/C/D/E/F/G/H/I/J/K/L/M/N, chained: later
// cases reuse state (draft ids, contribution ids) a temp table carries
// forward within the SAME transaction -- exactly like community_authorization
// discovers actors instead of hardcoding them, this discovers real chapters
// instead of hardcoding "Lisboa"/"Cabinda".
// ---------------------------------------------------------------------------

const SETUP = `
create temp table if not exists t_state (key text primary key, val text);
do $$
declare v_res jsonb;
begin
  ${claimsSql(A.member)}
  select public.community_help_create_draft(
    '${A.leader_country}'::uuid, '${A.chapter_a}'::uuid,
    'Test help request', 'medical', 'Situação descrita em detalhe para o teste automatizado.',
    'Objetivo de teste', 'EUR', 1000
  ) into v_res;
  insert into t_state values ('req', v_res->>'id') on conflict (key) do update set val = excluded.val;
  perform public.community_help_submit((v_res->>'id')::uuid);
end $$;
`;

T('setup: draft/submit lifecycle reaches pending_review',
  `${SETUP}
   select status from public.community_help_requests where id = (select val::uuid from t_state where key='req');`,
  (r) => r[0].status === 'pending_review');

T('A: draft preview 1000 EUR splits 400/600 (40% bps)',
  `do $$ begin ${claimsSql(A.member)} end $$;
   select platform_amount, beneficiary_amount from public.community_help_calculate_split(1000, 4000);`,
  (r) => Number(r[0].platform_amount) === 400 && Number(r[0].beneficiary_amount) === 600);

T('E: member cannot approve their own request',
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.member)}
     perform public.community_help_review(v_req, 'approve', null);
   end $$;`,
  null); // expect === 'error' handled via the `expect` field below instead

T('G: a different country\'s leader cannot approve this request',
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.other_leader)}
     perform public.community_help_review(v_req, 'approve', null);
   end $$;`,
  null);

T('setup: the correct leader approves -> active, then confirm a 100 EUR contribution -> 40/60 split',
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.leader)}
     perform public.community_help_review(v_req, 'approve', null);
   end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req'); v_res jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_contribute(v_req, 100, gen_random_uuid()) into v_res;
     insert into t_state values ('contrib', v_res->>'id') on conflict (key) do update set val = excluded.val;
   end $$;
   do $$
   declare v_contrib uuid := (select val::uuid from t_state where key='contrib'); v_res jsonb;
   begin
     ${claimsSql(A.leader)}
     select public.community_help_confirm_contribution(v_contrib, null) into v_res;
     insert into t_state values ('confirm_result', v_res::text) on conflict (key) do update set val = excluded.val;
   end $$;
   select val::jsonb as res from t_state where key = 'confirm_result';`,
  (r) => Number(r[0].res.platform_amount) === 40 && Number(r[0].res.beneficiary_amount) === 60
    && Number(r[0].res.confirmed_total) === 100);

T('J: re-confirming the same contribution is rejected and does not double-count',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req'); v_res jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_contribute(v_req, 100, gen_random_uuid()) into v_res;
     insert into t_state values ('contrib', v_res->>'id') on conflict (key) do update set val = excluded.val;
   end $$;
   do $$ declare v_contrib uuid := (select val::uuid from t_state where key='contrib');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_contribution(v_contrib, null); end $$;
   do $$
   declare v_contrib uuid := (select val::uuid from t_state where key='contrib'); v_ok boolean := false;
   begin
     ${claimsSql(A.leader)}
     begin
       perform public.community_help_confirm_contribution(v_contrib, null);
     exception when others then v_ok := true;
     end;
     insert into t_state values ('double_confirm_blocked', v_ok::text) on conflict (key) do update set val = excluded.val;
   end $$;
   select
     (select val::boolean from t_state where key='double_confirm_blocked') as blocked,
     (select coalesce(sum(amount),0) from public.community_contributions
       where help_request_id = (select val::uuid from t_state where key='req') and status='confirmed') as total;`,
  (r) => r[0].blocked === true && Number(r[0].total) === 100);

T('K: replaying the same idempotency key does not create a second contribution',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req'); v_key uuid := gen_random_uuid();
   begin
     ${claimsSql(A.member2)}
     perform public.community_help_contribute(v_req, 25, v_key);
     perform public.community_help_contribute(v_req, 25, v_key);
     insert into t_state values ('idem_key', v_key::text) on conflict (key) do update set val = excluded.val;
   end $$;
   select count(*) as n from public.community_contributions
     where idempotency_key = (select val::uuid from t_state where key='idem_key');`,
  (r) => Number(r[0].n) === 1);

T('L: zero/negative/NaN/oversized amounts are all rejected',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
     v_zero boolean := false; v_neg boolean := false; v_nan boolean := false; v_huge boolean := false;
   begin
     ${claimsSql(A.member2)}
     begin perform public.community_help_contribute(v_req, 0, gen_random_uuid());
     exception when others then v_zero := true; end;
     begin perform public.community_help_contribute(v_req, -5, gen_random_uuid());
     exception when others then v_neg := true; end;
     begin perform public.community_help_contribute(v_req, 'NaN'::numeric, gen_random_uuid());
     exception when others then v_nan := true; end;
     begin perform public.community_help_contribute(v_req, 99999999999, gen_random_uuid());
     exception when others then v_huge := true; end;
     insert into t_state values ('l_result', jsonb_build_object('zero', v_zero, 'neg', v_neg, 'nan', v_nan, 'huge', v_huge)::text)
       on conflict (key) do update set val = excluded.val;
   end $$;
   select val::jsonb as r from t_state where key='l_result';`,
  (r) => r[0].r.zero === true && r[0].r.neg === true && r[0].r.nan === true && r[0].r.huge === true);

T('M: a rejected request refuses new contributions and is invisible to an unrelated member',
  `create temp table if not exists t_state (key text primary key, val text);
   do $$
   declare v_res jsonb;
   begin
     ${claimsSql(A.member)}
     select public.community_help_create_draft(
       '${A.leader_country}'::uuid, '${A.chapter_b}'::uuid,
       'Test rejected request', 'housing', 'Situação descrita em detalhe.', 'Objetivo', 'EUR', 500
     ) into v_res;
     insert into t_state values ('req2', v_res->>'id') on conflict (key) do update set val = excluded.val;
     perform public.community_help_submit((v_res->>'id')::uuid);
   end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req2');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'reject', 'motivo de teste'); end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req2'); v_blocked boolean := false; v_visible boolean;
   begin
     ${claimsSql(A.member2)}
     begin perform public.community_help_contribute(v_req, 10, gen_random_uuid());
     exception when others then v_blocked := true; end;
     set local role authenticated;
     select exists(select 1 from public.community_help_requests where id = v_req) into v_visible;
     reset role;
     insert into t_state values ('m_result', jsonb_build_object('blocked', v_blocked, 'visible', v_visible)::text)
       on conflict (key) do update set val = excluded.val;
   end $$;
   select val::jsonb as r from t_state where key='m_result';`,
  (r) => r[0].r.blocked === true && r[0].r.visible === false);

T('H: a direct table UPDATE bypassing every RPC is denied by the database itself',
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req'); v_denied boolean := false;
   begin
     set local role authenticated;
     ${claimsSql(A.member)}
     begin
       update public.community_help_requests set status = 'active' where id = v_req;
     exception when others then v_denied := true;
     end;
     reset role;
     insert into t_state values ('h_result', v_denied::text) on conflict (key) do update set val = excluded.val;
   end $$;
   select val::boolean as denied from t_state where key='h_result';`,
  (r) => r[0].denied === true);

T('I: a stored XSS payload survives as inert text, never executed at the DB layer',
  `create temp table if not exists t_state (key text primary key, val text);
   do $$
   declare v_res jsonb; v_desc text;
   begin
     ${claimsSql(A.member)}
     select public.community_help_create_draft(
       '${A.leader_country}'::uuid, null, 'XSS <script>alert(1)</script>', 'medical',
       '<img src=x onerror=alert(1)>javascript:alert(1)', 'obj', 'EUR', 100
     ) into v_res;
     select description into v_desc from public.community_help_requests where id = (v_res->>'id')::uuid;
     insert into t_state values ('xss', v_desc) on conflict (key) do update set val = excluded.val;
   end $$;
   select val from t_state where key='xss';`,
  (r) => r[0].val === '<img src=x onerror=alert(1)>javascript:alert(1)');

T('C: confirming contributions up to the target flips status to goal_reached at exactly 100%',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req'); v_res jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_contribute(v_req, 1000, gen_random_uuid()) into v_res;
     insert into t_state values ('contrib', v_res->>'id') on conflict (key) do update set val = excluded.val;
   end $$;
   do $$ declare v_contrib uuid := (select val::uuid from t_state where key='contrib');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_contribution(v_contrib, null); end $$;
   select
     r.status,
     (select coalesce(sum(amount),0) from public.community_contributions
       where help_request_id = r.id and status='confirmed') as gross,
     (select coalesce(sum(platform_amount),0) from public.community_contributions
       where help_request_id = r.id and status='confirmed') as platform_total,
     (select coalesce(sum(beneficiary_amount),0) from public.community_contributions
       where help_request_id = r.id and status='confirmed') as beneficiary_total
     from public.community_help_requests r where r.id = (select val::uuid from t_state where key='req');`,
  (r) => r[0].status === 'goal_reached' && Number(r[0].gross) === 1000
    && Number(r[0].platform_total) === 400 && Number(r[0].beneficiary_total) === 600);

T('N: only truly CONFIRMED contributions count toward the trust total -- a pending one does not',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req'); v_res jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_contribute(v_req, 50, gen_random_uuid()) into v_res;
     insert into t_state values ('contrib', v_res->>'id') on conflict (key) do update set val = excluded.val;
     -- a second, still-pending contribution from the same donor must not
     -- inflate their trust count -- only a truly confirmed one counts.
     perform public.community_help_contribute(v_req, 5, gen_random_uuid());
   end $$;
   do $$ declare v_contrib uuid := (select val::uuid from t_state where key='contrib');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_contribution(v_contrib, null); end $$;
   do $$ declare v_stats jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_my_participation() into v_stats;
     insert into t_state values ('stats', v_stats::text) on conflict (key) do update set val = excluded.val;
   end $$;
   select val::jsonb as r from t_state where key='stats';`,
  (r) => r[0].r.help_contributions_confirmed === 1);

T('leader_note never leaks through the public list RPC',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', 'private leader note'); end $$;
   do $$ begin ${claimsSql(A.member2)} end $$;
   select (row_to_json(l.*)::jsonb ? 'leader_note') as leaks
     from public.community_help_public_list('${A.leader_country}'::uuid) l
    where l.id = (select val::uuid from t_state where key='req');`,
  (r) => r[0].leaks === false);

T("category='other' requires category_other; a non-'other' category ignores it",
  `create temp table if not exists t_state (key text primary key, val text);
   do $$
   declare v_blocked boolean := false; v_res jsonb; v_stored text;
   begin
     ${claimsSql(A.member)}
     begin
       perform public.community_help_create_draft(
         '${A.leader_country}'::uuid, null, 'no category text', 'other',
         'desc', 'obj', 'EUR', 100, null);
     exception when others then v_blocked := true;
     end;
     select public.community_help_create_draft(
       '${A.leader_country}'::uuid, null, 'with category text', 'other',
       'desc', 'obj', 'EUR', 100, 'Custom emigration situation'
     ) into v_res;
     select category_other into v_stored from public.community_help_requests where id = (v_res->>'id')::uuid;
     insert into t_state values ('r', jsonb_build_object('blocked', v_blocked, 'stored', v_stored)::text)
       on conflict (key) do update set val = excluded.val;
   end $$;
   select val::jsonb as r from t_state where key='r';`,
  (r) => r[0].r.blocked === true && r[0].r.stored === 'Custom emigration situation');

// ---------------------------------------------------------------------------
// Fulfillment stage: the requester can self-report as far as
// pending_confirmation, never straight to resolved; only the request's own
// leader can confirm or reject that claim, gated by the identical
// community_can('community.help.manage', ...) check as approve/suspend.
// ---------------------------------------------------------------------------

const APPROVE_AND_SELF_REPORT = `
${SETUP}
do $$
declare v_req uuid := (select val::uuid from t_state where key='req');
begin
  ${claimsSql(A.leader)}
  perform public.community_help_review(v_req, 'approve', null);
end $$;
do $$
declare v_req uuid := (select val::uuid from t_state where key='req');
begin
  ${claimsSql(A.member)}
  perform public.community_help_update_stage(v_req, 'resolving');
  perform public.community_help_update_stage(v_req, 'pending_confirmation');
end $$;
`;

T('stage: requester self-report reaches pending_confirmation (never resolved directly)',
  `${APPROVE_AND_SELF_REPORT}
   select fulfillment_stage from public.community_help_requests where id = (select val::uuid from t_state where key='req');`,
  (r) => r[0].fulfillment_stage === 'pending_confirmation');

T("stage: requester cannot set 'resolved' directly, even after pending_confirmation",
  `${APPROVE_AND_SELF_REPORT}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.member)}
     perform public.community_help_update_stage(v_req, 'resolved');
   end $$;`,
  null);

T("stage: a different member cannot confirm someone else's resolution claim",
  `${APPROVE_AND_SELF_REPORT}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.member2)}
     perform public.community_help_confirm_resolution(v_req, 'approve');
   end $$;`,
  null);

T("stage: a different country's leader cannot confirm a resolution claim",
  `${APPROVE_AND_SELF_REPORT}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.other_leader)}
     perform public.community_help_confirm_resolution(v_req, 'approve');
   end $$;`,
  null);

T('stage: the correct leader confirms the resolution claim -> resolved',
  `${APPROVE_AND_SELF_REPORT}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.leader)}
     perform public.community_help_confirm_resolution(v_req, 'approve');
   end $$;
   select fulfillment_stage from public.community_help_requests where id = (select val::uuid from t_state where key='req');`,
  (r) => r[0].fulfillment_stage === 'resolved');

T('stage: the correct leader can reject a resolution claim -> back to resolving',
  `${APPROVE_AND_SELF_REPORT}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.leader)}
     perform public.community_help_confirm_resolution(v_req, 'reject');
   end $$;
   select fulfillment_stage from public.community_help_requests where id = (select val::uuid from t_state where key='req');`,
  (r) => r[0].fulfillment_stage === 'resolving');

T('stage: confirming a resolution notifies every distinct confirmed contributor exactly once',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req'); v_res jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_contribute(v_req, 50, gen_random_uuid()) into v_res;
     insert into t_state values ('contrib2', v_res->>'id') on conflict (key) do update set val = excluded.val;
   end $$;
   do $$
   declare v_contrib uuid := (select val::uuid from t_state where key='contrib2');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_contribution(v_contrib, null); end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.member)}
     perform public.community_help_update_stage(v_req, 'resolving');
     perform public.community_help_update_stage(v_req, 'pending_confirmation');
   end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_resolution(v_req, 'approve'); end $$;
   select count(*) as n, bool_and(link_path = '/ajuda-comunidade/' || (select val from t_state where key='req')) as link_ok
     from public.notifications
    where user_id = '${A.member2}' and dedupe_key = 'help_resolved:' || (select val from t_state where key='req') || ':${A.member2}';`,
  (r) => Number(r[0].n) === 1 && r[0].link_ok === true);

// ---------------------------------------------------------------------------
// Story integration: approval must create exactly one ephemeral Story
// (media_type='text', tagged 'story' in the content graph); leaving
// active/goal_reached must delete it outright, not just let it expire.
// ---------------------------------------------------------------------------

T('story: approving a request creates one text Story tagged for distribution',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   select tp.media_type, tp.status, tp.description, tp.help_request_id,
          exists(select 1 from public.path_content_tags t where t.kind='story' and t.target_id=tp.id) as tagged
     from public.turismo_posts tp
    where tp.help_request_id = (select val::uuid from t_state where key='req');`,
  (r) => r.length === 1 && r[0].media_type === 'text' && r[0].status === 'ready' && r[0].tagged === true);

T('story: suspending an active request deletes its Story and story tag immediately',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_suspend(v_req, 'test suspension'); end $$;
   select count(*) as n from public.turismo_posts
    where help_request_id = (select val::uuid from t_state where key='req');`,
  (r) => Number(r[0].n) === 0);

// ---------------------------------------------------------------------------
// Leader delete: a SOFT delete (deleted_at set, row never removed) -- the
// live row IS the log the requester keeps seeing via
// community_help_my_requests(). Blocked by any confirmed contribution
// UNLESS fulfillment_stage = 'resolved' (leader-confirmed real-world
// resolution): the immutable community_contributions ledger is never at
// risk either way, since a soft delete never touches the FK at all.
// ---------------------------------------------------------------------------

T('delete: a member cannot delete their own request',
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.member)}
     perform public.community_help_delete(v_req, null);
   end $$;`,
  null);

T("delete: a different country's leader cannot delete this request",
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.other_leader)}
     perform public.community_help_delete(v_req, null);
   end $$;`,
  null);

T('delete: the scoped leader can delete a request with zero contributions (soft delete, row survives)',
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.leader)}
     perform public.community_help_delete(v_req, 'test cleanup');
   end $$;
   select deleted_at is not null as deleted, delete_reason
     from public.community_help_requests where id = (select val::uuid from t_state where key='req');`,
  (r) => r.length === 1 && r[0].deleted === true && r[0].delete_reason === 'test cleanup');

T('delete: a request with a confirmed contribution NOT yet resolved is refused, ledger preserved',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req'); v_res jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_contribute(v_req, 100, gen_random_uuid()) into v_res;
     insert into t_state values ('contrib', v_res->>'id') on conflict (key) do update set val = excluded.val;
   end $$;
   do $$ declare v_contrib uuid := (select val::uuid from t_state where key='contrib');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_contribution(v_contrib, null); end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_delete(v_req, null); end $$;`,
  null);

T('delete: a RESOLVED request with a confirmed contribution CAN be deleted, contribution untouched',
  `${SETUP}
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_review(v_req, 'approve', null); end $$;
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req'); v_res jsonb;
   begin
     ${claimsSql(A.member2)}
     select public.community_help_contribute(v_req, 100, gen_random_uuid()) into v_res;
     insert into t_state values ('contrib', v_res->>'id') on conflict (key) do update set val = excluded.val;
   end $$;
   do $$ declare v_contrib uuid := (select val::uuid from t_state where key='contrib');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_contribution(v_contrib, null); end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.member)}
     perform public.community_help_update_stage(v_req, 'resolving');
     perform public.community_help_update_stage(v_req, 'pending_confirmation');
   end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_confirm_resolution(v_req, 'approve'); end $$;
   do $$ declare v_req uuid := (select val::uuid from t_state where key='req');
   begin ${claimsSql(A.leader)} perform public.community_help_delete(v_req, 'resolved, archiving'); end $$;
   select
     (select deleted_at is not null from public.community_help_requests where id = (select val::uuid from t_state where key='req')) as deleted,
     (select count(*) from public.community_contributions where help_request_id = (select val::uuid from t_state where key='req') and status = 'confirmed') as contrib_count;`,
  (r) => r[0].deleted === true && Number(r[0].contrib_count) === 1);

T("delete: the requester still sees a deleted request (title, date, amount raised) via their own list",
  `${SETUP}
   do $$
   declare v_req uuid := (select val::uuid from t_state where key='req');
   begin
     ${claimsSql(A.leader)}
     perform public.community_help_delete(v_req, 'spam');
   end $$;
   do $$ begin ${claimsSql(A.member)} end $$;
   select title, delete_reason, deleted_at is not null as deleted, confirmed_gross
     from public.community_help_my_requests()
    where id = (select val::uuid from t_state where key='req');`,
  (r) => r.length === 1 && r[0].title === 'Test help request' && r[0].delete_reason === 'spam' && r[0].deleted === true);

if (HAVE_CITY_LEADER) {
  T('F: a city leader from a different city cannot approve this request',
    `${SETUP}
     do $$
     declare v_req uuid := (select val::uuid from t_state where key='req');
     begin
       ${claimsSql(A.city_leader)}
       perform public.community_help_review(v_req, 'approve', null);
     end $$;`,
    null);
}

// ---------------------------------------------------------------------------
// Cases whose expectation is "must raise" carry check === null and are run
// with expect:'error' below; everything else asserts on the final row.
// ---------------------------------------------------------------------------
const ERROR_CASES = new Set(['E: member cannot approve their own request',
  "G: a different country's leader cannot approve this request",
  'F: a city leader from a different city cannot approve this request',
  "stage: requester cannot set 'resolved' directly, even after pending_confirmation",
  "stage: a different member cannot confirm someone else's resolution claim",
  "stage: a different country's leader cannot confirm a resolution claim",
  'delete: a member cannot delete their own request',
  "delete: a different country's leader cannot delete this request",
  'delete: a request with a confirmed contribution NOT yet resolved is refused, ledger preserved']);

let failures = 0;
for (const c of cases) {
  const { ok, text } = await query(`begin;\n${c.sql}\nrollback;`);
  let pass, detail = '';
  if (ERROR_CASES.has(c.name)) {
    pass = !ok;
    if (!pass) detail = 'expected a refusal, got success';
  } else if (!ok) {
    pass = false;
    detail = (() => { try { return JSON.parse(text).message; } catch { return text; } })().slice(0, 300);
  } else {
    let rows = [];
    try { rows = JSON.parse(text); } catch { /* no result set */ }
    pass = c.check ? !!c.check(rows) : true;
    if (!pass) detail = 'assertion failed: ' + JSON.stringify(rows).slice(0, 300);
  }
  if (!pass) failures += 1;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.name}${detail ? '  -- ' + detail : ''}`);
}

console.log(`\n${cases.length - failures}/${cases.length} passed`);
process.exit(failures ? 1 : 0);
