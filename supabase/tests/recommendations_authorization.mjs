#!/usr/bin/env node
/**
 * Unified recommendation engine — authorization, privacy and behaviour tests.
 *
 *   node supabase/tests/recommendations_authorization.mjs
 *
 * These cannot run under vitest: the boundary being tested is RLS, the grants and the
 * SECURITY DEFINER RPCs, which only exist in Postgres. The batching and reason-code layers
 * ARE unit tested (src/lib/recommendations/*.test.ts), but nothing there can prove that
 * one user cannot read another's interest profile, or that a surface function refuses to
 * emit a moderated row. That is what this file is for.
 *
 * Four groups:
 *   AUTHORIZATION — cross-user reads/writes, forged payloads, grant surface.
 *   SAFETY        — moderated, expired and unpublished content must never be recommended.
 *   BEHAVIOUR     — cold start, learning, negative feedback, the opt-out switches.
 *   RESILIENCE    — fallbacks, pagination stability, malformed input.
 *
 * Nothing is written: every case runs inside begin/rollback against the live database,
 * impersonating real users the way PostgREST does.
 *
 * Credentials: SUPABASE_ACCESS_TOKEN from the environment, or the repo's gitignored
 * .mcp.json. Project ref: SUPABASE_PROJECT_REF or the default below.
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
  return { ok: res.ok, text: await res.text() };
}

async function discoverActors() {
  const res = await query(`
    select
      (select p.id from public.profiles p
        where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
        order by p.id limit 1) as user_a,
      (select p.id from public.profiles p
        where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
        order by p.id offset 1 limit 1) as user_b;`);
  if (!res.ok) {
    console.error('Could not discover test users:', res.text);
    process.exit(2);
  }
  const row = JSON.parse(res.text)[0];
  if (!row?.user_a || !row?.user_b) {
    console.error('Need at least two non-admin profiles to run these tests.');
    process.exit(2);
  }
  return row;
}

/**
 * Shared preamble. Forces the engine on and the rollout to 100% inside the transaction, so
 * the tests exercise the real path regardless of how production flags happen to be set.
 * Rolled back with everything else.
 */
function preamble() {
  return `
begin;
update public.recommendation_settings
   set recommendations_enabled = true, learning_enabled = true, rollout_percent = 100
 where id;
create temp table results(check_name text, outcome text) on commit drop;`;
}

function actAs(uid) {
  return `select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;
}

async function run(name, sql) {
  const res = await query(`${sql}\nselect check_name, outcome from results order by check_name;\nrollback;`);
  if (!res.ok) {
    console.error(`\n${name}: SQL ERROR`);
    console.error(res.text.slice(0, 3000));
    return [{ check_name: name, outcome: 'ERROR' }];
  }
  return JSON.parse(res.text);
}

// ---------------------------------------------------------------------------
// AUTHORIZATION — the profile is personal data and must behave like it.
// ---------------------------------------------------------------------------
function authorizationCases(a, b) {
  return `${preamble()}

${actAs(a)}
select public.rec_record_events(jsonb_build_array(
  jsonb_build_object('type','community_view','kind','community',
                     'id',(select id from public.community_groups order by created_at limit 1)),
  jsonb_build_object('type','search','query','trabalhar em portugal visto de trabalho')
), 'test');

insert into results select 'A accumulates its own affinity',
  case when (select count(*) from public.user_affinity_scores where user_id='${a}') > 0
       then 'PASS' else 'FAIL' end;

${actAs(b)}

-- B calls the identical RPC and must see nothing of A's.
insert into results select 'B cannot read A profile via rec_my_profile',
  case when jsonb_array_length(public.rec_my_profile()->'topics') = 0
        and jsonb_array_length(public.rec_my_profile()->'countries') = 0
       then 'PASS' else 'FAIL' end;

-- A user id in the PAYLOAD must be ignored: identity comes from auth.uid() only.
select public.rec_record_events(jsonb_build_array(
  jsonb_build_object('type','search','userId','${a}','query','estudar em espanha universidade')
), 'test');
insert into results select 'payload userId cannot write into another user',
  case when (select count(*) from public.user_affinity_scores
              where user_id='${a}' and value='universities') = 0
       then 'PASS' else 'FAIL' end;

-- Negative feedback is per-user and must not bleed across accounts.
select public.rec_not_interested('topic','visa');
insert into results select 'negative feedback is scoped to its owner',
  case when (select count(*) from public.user_negative_feedback where user_id='${a}') = 0
        and (select count(*) from public.user_negative_feedback where user_id='${b}') = 1
       then 'PASS' else 'FAIL' end;

-- The grant surface: no client role may touch these tables directly, whatever RLS says.
insert into results select 'no table grants to anon or authenticated',
  case when (select count(*) from information_schema.role_table_grants
              where table_schema='public'
                and table_name in ('recommendation_settings','user_affinity_scores',
                                   'user_content_preferences','user_negative_feedback',
                                   'recommendation_exposures','recommendation_rate_limits')
                and grantee in ('anon','authenticated')) = 0
       then 'PASS' else 'FAIL' end;

-- anon has no DB access on this platform; the engine must not be the exception.
insert into results select 'anon cannot execute any rec_ function',
  case when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
              where n.nspname='public' and p.proname like 'rec\\_%'
                and has_function_privilege('anon', p.oid, 'EXECUTE')) = 0
       then 'PASS' else 'FAIL' end;

-- The internal helpers publish the weighting; they must stay unreachable.
insert into results select 'ranking internals are not client-callable',
  case when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
              where n.nspname='public'
                and p.proname in ('rec_viewer_profile','rec_match_keywords','rec_rate_limit',
                                  'rec_credit_affinity','rec_credit_intent','rec_prune_retention')
                and has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 0
       then 'PASS' else 'FAIL' end;
`;
}

// ---------------------------------------------------------------------------
// SAFETY — moderation and expiry are candidate-eligibility rules, not a frontend hide.
// ---------------------------------------------------------------------------
function safetyCases(a) {
  return `${preamble()}
${actAs(a)}

-- Every specialist returned must be an active, non-deactivated business.
insert into results select 'specialists surface excludes inactive businesses',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_specialists(50,0)->'items') i
     join public.business_profiles bp on bp.id = (i->>'id')::uuid
    where bp.status <> 'active'
       or (bp.deactivated_until is not null and bp.deactivated_until >= now())
  ) then 'PASS' else 'FAIL' end;

insert into results select 'services surface excludes inactive services and providers',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_services(50,0)->'items') i
     join public.services s on s.id = (i->>'id')::uuid
     join public.business_profiles bp on bp.id = s.business_id
    where s.status <> 'active' or bp.status <> 'active'
  ) then 'PASS' else 'FAIL' end;

insert into results select 'home feed excludes unapproved posts',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_feed_posts(50,0)->'items') i
     join public.posts p on p.id = (i->>'id')::uuid
    where p.status <> 'approved'
  ) then 'PASS' else 'FAIL' end;

insert into results select 'stories surface excludes expired stories',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_stories(100)->'items') i
     join public.turismo_posts tp on tp.id = (i->>'id')::uuid
    where tp.expires_at <= now() or tp.status <> 'ready'
  ) then 'PASS' else 'FAIL' end;

insert into results select 'blog surface excludes unpublished articles',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_blog(50,0)->'items') i
     join public.blog_posts b on b.id = (i->>'id')::uuid
    where not b.is_published
  ) then 'PASS' else 'FAIL' end;

insert into results select 'people surface excludes banned and deactivated accounts',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_people(50,0)->'items') i
     join public.profiles pr on pr.id = (i->>'id')::uuid
    where coalesce(pr.is_banned,false)
       or coalesce(pr.status,'active') <> 'active'
       or (pr.deactivated_until is not null and pr.deactivated_until >= now())
  ) then 'PASS' else 'FAIL' end;

insert into results select 'people surface never suggests the viewer to themselves',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_people(50,0)->'items') i
    where (i->>'id')::uuid = '${a}'
  ) then 'PASS' else 'FAIL' end;

-- Reason codes are a closed set. A leak would show up as an unexpected value here.
insert into results select 'reason codes stay within the closed vocabulary',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_specialists(50,0)->'items') i
    where i->>'reason' not in ('social','followed','shared_community','country_and_topic',
                               'country','topic','discovery','popular','own','recent')
  ) then 'PASS' else 'FAIL' end;
`;
}

// ---------------------------------------------------------------------------
// BEHAVIOUR — the product rules.
// ---------------------------------------------------------------------------
function behaviourCases(a) {
  return `${preamble()}
${actAs(a)}

-- COLD START: a user with no behavioural history must still get a usable profile from
-- registration data alone, and every surface must return something.
delete from public.user_affinity_scores where user_id='${a}';
delete from public.user_intent_scores where user_id='${a}';
insert into results select 'cold-start profile is reported as cold',
  case when (public.rec_my_profile()->>'cold')::boolean then 'PASS' else 'FAIL' end;

insert into results select 'cold-start surfaces still return candidates',
  case when jsonb_array_length(public.rec_surface_specialists(10,0)->'items') > 0
        and jsonb_array_length(public.rec_feed_posts(10,0)->'items') > 0
       then 'PASS' else 'FAIL' end;

-- LEARNING: behaviour must move the profile, in the right dimensions.
select public.rec_record_events(jsonb_build_array(
  jsonb_build_object('type','search','query','visto de trabalho em portugal'),
  jsonb_build_object('type','search','query','emprego portugal salario'),
  jsonb_build_object('type','job_view','kind','job',
                     'id',(select id from public.jobs order by created_at desc limit 1))
), 'test');
insert into results select 'search moves topic affinity',
  case when (select count(*) from public.user_affinity_scores
              where user_id='${a}' and dimension='topic') > 0
       then 'PASS' else 'FAIL' end;

insert into results select 'search moves country affinity',
  case when (select count(*) from public.user_affinity_scores
              where user_id='${a}' and dimension='country') > 0
       then 'PASS' else 'FAIL' end;

-- The raw query text must never be stored — only what was derived from it.
insert into results select 'raw search text is never persisted',
  case when (select count(*) from public.path_signal_events
              where user_id='${a}' and event_type='search'
                and coalesce(topic,'') ilike '%salario%') = 0
       then 'PASS' else 'FAIL' end;

-- SHORT vs LONG term: both timescales are credited by the same event.
insert into results select 'both timescales are credited by one event',
  case when (select count(*) from public.user_affinity_scores
              where user_id='${a}' and long_score > 0 and short_score > 0) > 0
       then 'PASS' else 'FAIL' end;

-- CROSS-SURFACE: intent inferred from a search must reach the shared intent table that
-- Paths owns, rather than a second private copy.
insert into results select 'intent lands in the shared user_intent_scores table',
  case when (select count(*) from public.user_intent_scores where user_id='${a}') > 0
       then 'PASS' else 'FAIL' end;

-- NEGATIVE FEEDBACK: an entity dismissal removes that item from its surface.
select public.rec_not_interested('entity',
  (select (i->>'id') from jsonb_array_elements(public.rec_surface_specialists(1,0)->'items') i limit 1),
  'specialist','not_relevant');
insert into results select 'a dismissed entity stops being recommended',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_specialists(50,0)->'items') i
     join public.user_negative_feedback f
       on f.user_id='${a}' and f.scope='entity' and f.key = i->>'id'
  ) then 'PASS' else 'FAIL' end;

-- ...and an undo brings it back, so a dismissal is not a one-way door.
select public.rec_undo_not_interested('entity',
  (select key from public.user_negative_feedback where user_id='${a}' and scope='entity' limit 1));
insert into results select 'undo clears the dismissal',
  case when (select count(*) from public.user_negative_feedback
              where user_id='${a}' and scope='entity') = 0
       then 'PASS' else 'FAIL' end;

-- ENTITY-SCOPED dismissal must be permanent; broader scopes must expire.
select public.rec_not_interested('entity','00000000-0000-0000-0000-000000000001','post');
select public.rec_not_interested('country','00000000-0000-0000-0000-000000000002');
insert into results select 'entity dismissal is permanent, country dismissal expires',
  case when (select expires_at from public.user_negative_feedback
              where user_id='${a}' and scope='entity'
                and key='00000000-0000-0000-0000-000000000001') is null
        and (select expires_at from public.user_negative_feedback
              where user_id='${a}' and scope='country'
                and key='00000000-0000-0000-0000-000000000002') is not null
       then 'PASS' else 'FAIL' end;

-- OPT-OUT: turning personalization off must degrade to a working, non-personalized list.
select public.rec_set_preferences('{"personalizedRecommendations": false}'::jsonb);
insert into results select 'opting out still returns a usable feed',
  case when (public.rec_feed_posts(10,0)->>'personalized')::boolean = false
        and jsonb_array_length(public.rec_feed_posts(10,0)->'items') > 0
       then 'PASS' else 'FAIL' end;

-- ...and turning activity learning off must ERASE what was learned, not just freeze it.
select public.rec_set_preferences('{"personalizedRecommendations": true, "useActivity": false}'::jsonb);
insert into results select 'disabling activity learning erases the behavioural profile',
  case when (select count(*) from public.user_affinity_scores where user_id='${a}') = 0
        and (select count(*) from public.path_signal_events where user_id='${a}') = 0
       then 'PASS' else 'FAIL' end;

insert into results select 'events are discarded while activity learning is off',
  case when (public.rec_record_events(jsonb_build_array(
               jsonb_build_object('type','search','query','estudar em franca universidade')
             ),'test')->>'learning') = 'false'
        and (select count(*) from public.user_affinity_scores where user_id='${a}') = 0
       then 'PASS' else 'FAIL' end;
`;
}

// ---------------------------------------------------------------------------
// RESILIENCE — malformed input, fallbacks, pagination.
// ---------------------------------------------------------------------------
function resilienceCases(a) {
  return `${preamble()}
${actAs(a)}

-- One bad event must not discard the good ones batched alongside it.
insert into results select 'malformed events are skipped, not fatal',
  case when (public.rec_record_events(jsonb_build_array(
               jsonb_build_object('type','not_a_real_event','kind','post','id','nonsense'),
               jsonb_build_object('type','entity_open','kind','post','id','also-not-a-uuid'),
               jsonb_build_object('type','search','query','habitacao no porto arrendamento')
             ),'test')->>'accepted')::int >= 1
       then 'PASS' else 'FAIL' end;

-- An unknown surface must return the empty shape rather than raising.
insert into results select 'unknown surface returns an empty result, not an error',
  case when jsonb_array_length(public.rec_recommend('does_not_exist',10,0)->'items') = 0
       then 'PASS' else 'FAIL' end;

-- The kill switch must produce a working, non-personalized platform.
update public.recommendation_settings set recommendations_enabled = false where id;
insert into results select 'kill switch degrades to a non-personalized feed',
  case when (public.rec_feed_posts(10,0)->>'personalized')::boolean = false
        and jsonb_array_length(public.rec_feed_posts(10,0)->'items') > 0
       then 'PASS' else 'FAIL' end;
insert into results select 'kill switch reports the engine as off',
  case when (public.rec_get_config()->>'enabled')::boolean = false
       then 'PASS' else 'FAIL' end;
update public.recommendation_settings set recommendations_enabled = true where id;

-- Pagination must not repeat an item across pages. The feed's exploration term uses a
-- hashed per-(viewer,post) jitter rather than random() precisely so this holds.
insert into results select 'pagination does not duplicate across pages',
  case when not exists (
    select (i->>'id') from jsonb_array_elements(public.rec_feed_posts(3,0)->'items') i
    intersect
    select (j->>'id') from jsonb_array_elements(public.rec_feed_posts(3,3)->'items') j
  ) then 'PASS' else 'FAIL' end;

insert into results select 'the same page twice returns the same order',
  case when (select jsonb_agg(i->>'id') from jsonb_array_elements(public.rec_feed_posts(5,0)->'items') i)
          = (select jsonb_agg(j->>'id') from jsonb_array_elements(public.rec_feed_posts(5,0)->'items') j)
       then 'PASS' else 'FAIL' end;

-- Limits are clamped rather than trusted.
insert into results select 'an absurd limit is clamped',
  case when jsonb_array_length(public.rec_surface_specialists(100000,0)->'items') <= 50
       then 'PASS' else 'FAIL' end;

-- Preference writes validate their input instead of storing whatever arrives.
select public.rec_set_preferences('{"goals":["work_in_country","not_a_real_goal"]}'::jsonb);
insert into results select 'invalid goals are dropped, valid ones kept',
  case when (select goals from public.user_content_preferences where user_id='${a}')
            = array['work_in_country']::text[]
       then 'PASS' else 'FAIL' end;

-- The content graph must never hand back a kind it does not know.
insert into results select 'classifier ignores an unknown entity kind',
  case when (select count(*) from public.path_content_tags where kind='bogus') = 0
       then 'PASS' else 'FAIL' end;
`;
}

const actors = await discoverActors();
const groups = [
  ['AUTHORIZATION', authorizationCases(actors.user_a, actors.user_b)],
  ['SAFETY', safetyCases(actors.user_a)],
  ['BEHAVIOUR', behaviourCases(actors.user_a)],
  ['RESILIENCE', resilienceCases(actors.user_a)],
];

let failures = 0;
let total = 0;
for (const [name, sql] of groups) {
  console.log(`\n${name}`);
  const rows = await run(name, sql);
  for (const row of rows) {
    total += 1;
    if (row.outcome !== 'PASS') failures += 1;
    console.log(`  ${row.outcome === 'PASS' ? 'PASS' : 'FAIL'}  ${row.check_name}`);
  }
}

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures === 0 ? 0 : 1);
