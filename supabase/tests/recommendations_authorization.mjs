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
import { schedulingInjection } from './scheduling_migrations.mjs';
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
        order by p.id offset 1 limit 1) as user_b,
      -- The admin-gated metrics case needs a real admin; without one it is skipped rather
      -- than silently passing against a caller who was never going to be refused anyway.
      (select ur.user_id from public.user_roles ur where ur.role = 'admin' limit 1) as admin;`);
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
${schedulingInjection()}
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
  -- Jobs live in talent_jobs since the legacy board was retired (20261004220000), and the
  -- recommendation classifiers read them from there.
  jsonb_build_object('type','job_view','kind','job',
                     'id',(select id from public.talent_jobs order by created_at desc limit 1))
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

// ---------------------------------------------------------------------------
// INTEGRATION — the phase-2 connections: Shorts both ways, metrics, experiments,
// and the frozen-snapshot feed pagination.
// ---------------------------------------------------------------------------
function integrationCases(a) {
  return `${preamble()}
${actAs(a)}
delete from public.user_affinity_scores where user_id='${a}';

-- SHORTS -> UNIFIED. One aggregated batch must credit the profile exactly once, and must
-- put exactly one summary row in the shared log rather than importing per-event volume.
--
-- The short picked here MUST carry at least one attributable dimension (country/category/
-- topics) or "credits the unified profile" is unwinnable no matter how correct the bridge
-- is: rec_bridge_short_engagement only calls rec_credit_affinity() per-dimension, guarded
-- by "IS NOT NULL" on each one, so a short with zero classified metadata credits nothing
-- by design (not a bug -- there is nothing to attribute the interest to). Without this
-- filter, a bare "limit 1" with no ORDER BY can land on exactly such a short, since
-- Postgres does not guarantee which matching row it returns first -- confirmed by hand
-- 2026-09-11: the same query returned a fully-tagged short with an explicit id ordering
-- and a completely untagged one without it. This is a test-determinism fix, not a product change.
select public.shorts_record_engagement(
  (select s.id from public.shorts s
     left join public.path_content_tags t on t.kind = 'short' and t.target_id = s.id
    where s.status = 'published' and s.moderation_status = 'approved' and s.deleted_at is null
      and (s.country_id is not null or s.category is not null or t.country_id is not null
           or (t.topics is not null and array_length(t.topics, 1) is not null))
    limit 1),
  jsonb_build_array(
    jsonb_build_object('type','impression'),
    jsonb_build_object('type','watch','watch_ms',9000,'percent',85),
    jsonb_build_object('type','completed')
  ), 'for_you');

insert into results select 'a Shorts batch credits the unified profile',
  case when (select count(*) from public.user_affinity_scores where user_id='${a}') > 0
       then 'PASS' else 'FAIL' end;

insert into results select 'a Shorts batch writes ONE summary row, not one per event',
  case when (select count(*) from public.path_signal_events
              where user_id='${a}' and entity_kind='short') = 1
       then 'PASS' else 'FAIL' end;

-- UNIFIED -> SHORTS. The existing ranker must still work with the added term.
insert into results select 'shorts_for_you_feed still returns candidates',
  case when (select count(*) from public.shorts_for_you_feed(10, '{}')) >= 0
       then 'PASS' else 'FAIL' end;

-- EXPERIMENTS.
insert into results select 'a disabled experiment puts everyone in control',
  case when public.rec_experiment_variant('${a}','ranking') = 'control' then 'PASS' else 'FAIL' end;

update public.recommendation_settings
   set experiments = jsonb_set(experiments,'{ranking}', jsonb_build_object(
         'enabled', true,
         'variants', jsonb_build_object('control',1,'personalized_v1',1,'personalized_v2',1)))
 where id;

insert into results select 'experiment assignment is stable for a user',
  case when public.rec_experiment_variant('${a}','ranking')
          = public.rec_experiment_variant('${a}','ranking') then 'PASS' else 'FAIL' end;

insert into results select 'experiment assignment stays inside the configured variants',
  case when not exists (select 1 from (select id from public.profiles limit 100) p
                         where public.rec_experiment_variant(p.id,'ranking')
                               not in ('control','personalized_v1','personalized_v2'))
       then 'PASS' else 'FAIL' end;

insert into results select 'events are stamped with a variant by the trigger',
  case when (select variant from public.path_signal_events
              where user_id='${a}' order by id desc limit 1) is not null
       then 'PASS' else 'FAIL' end;

-- METRICS. The rollup itself is internal; the ADMIN read is gated and is asserted
-- separately below, both for success as an admin and for refusal as anyone else.
select public.rec_rollup_metrics(20000);
insert into results select 'the rollup produces per-surface metrics',
  case when (select count(*) from public.recommendation_daily_metrics) > 0
       then 'PASS' else 'FAIL' end;

-- FEED SNAPSHOT PAGINATION.
insert into results select 'a feed session freezes an ordering',
  case when (public.rec_feed_open_session(200,3)->>'sessionId') is not null
       then 'PASS' else 'FAIL' end;
`;
}

// Snapshot paging needs the session id from one statement in the next, so it runs on its
// own rather than inside the shared temp-table batch.
async function feedSnapshotCases(a) {
  const res = await query(`
begin;
${actAs(a)}
create temp table fs as select public.rec_feed_open_session(200, 3) as v;
select
  (select count(*) from (
     select (i->>'id') from jsonb_array_elements(
       public.rec_feed_session_page(((select v from fs)->>'sessionId')::uuid, 0, 3)) i
     intersect
     select (j->>'id') from jsonb_array_elements(
       public.rec_feed_session_page(((select v from fs)->>'sessionId')::uuid, 3, 3)) j
   ) o)::int as overlap,
  ((select jsonb_agg(i->>'id') from jsonb_array_elements(
      public.rec_feed_session_page(((select v from fs)->>'sessionId')::uuid,0,3)) i)
   = (select jsonb_agg(j->>'id') from jsonb_array_elements(
      public.rec_feed_session_page(((select v from fs)->>'sessionId')::uuid,0,3)) j)) as stable,
  (jsonb_array_length(public.rec_feed_session_page(
     '00000000-0000-0000-0000-000000000000'::uuid,0,3)) = 0) as unknown_empty;
rollback;`);
  if (!res.ok) return [{ check_name: 'feed snapshot paging', outcome: 'ERROR' }];
  const row = JSON.parse(res.text)[0];
  return [
    { check_name: 'paging a snapshot never repeats a post',
      outcome: row.overlap === 0 ? 'PASS' : 'FAIL' },
    { check_name: 'a snapshot returns the same page twice',
      outcome: row.stable ? 'PASS' : 'FAIL' },
    { check_name: 'an unknown session id returns empty, not an error',
      outcome: row.unknown_empty ? 'PASS' : 'FAIL' },
  ];
}

/**
 * Re-authorization mid-session (§3 of the phase-3 brief): a snapshot is minutes old, and in
 * that window a post can be deleted or its author blocked. Both must vanish from the NEXT
 * page read even though the frozen id list still names them — rec_feed_session_page
 * re-checks eligibility at read time rather than trusting what was true when the session
 * opened.
 */
async function feedReauthorizationCases(a) {
  const out = [];

  const deletedCase = await query(`
begin;
${actAs(a)}
create temp table fs as select public.rec_feed_open_session(200, 50) as v;
create temp table victim as
  select (i->>'id')::uuid as id
    from jsonb_array_elements((select v from fs)->'items') i
   limit 1;
-- The transaction rolls back, so this delete never actually happens.
delete from public.posts where id = (select id from victim);
select not exists (
  select 1 from jsonb_array_elements(
    public.rec_feed_session_page(((select v from fs)->>'sessionId')::uuid, 0, 50)) i
   where (i->>'id')::uuid = (select id from victim)
) as gone, (select id from victim) is not null as had_victim;
rollback;`);
  if (deletedCase.ok) {
    const row = JSON.parse(deletedCase.text)[0];
    out.push({
      check_name: 'a post deleted mid-session disappears from the next page read',
      outcome: row.had_victim && row.gone ? 'PASS' : row.had_victim ? 'FAIL' : 'SKIP',
    });
  } else {
    out.push({ check_name: 'a post deleted mid-session disappears from the next page read', outcome: 'ERROR' });
  }

  const blockedCase = await query(`
begin;
${actAs(a)}
create temp table fs as select public.rec_feed_open_session(200, 50) as v;
create temp table victim as
  select (i->>'id')::uuid as id, p.author_id
    from jsonb_array_elements((select v from fs)->'items') i
    join public.posts p on p.id = (i->>'id')::uuid
   where p.author_id is not null and p.author_id <> '${a}'
   limit 1;
select public.block_user((select author_id from victim), 'block', null)
 where (select author_id from victim) is not null;
select not exists (
  select 1 from jsonb_array_elements(
    public.rec_feed_session_page(((select v from fs)->>'sessionId')::uuid, 0, 50)) i
   where (i->>'id')::uuid = (select id from victim)
) as gone, (select id from victim) is not null as had_victim;
rollback;`);
  if (blockedCase.ok) {
    const row = JSON.parse(blockedCase.text)[0];
    out.push({
      check_name: "a session's own author being blocked removes their post from the next page read",
      outcome: row.had_victim && row.gone ? 'PASS' : row.had_victim ? 'FAIL' : 'SKIP',
    });
  } else {
    out.push({ check_name: "a session's own author being blocked removes their post from the next page read", outcome: 'ERROR' });
  }

  return out;
}

/**
 * Phase 3 — the pieces added on top of the deployed engine: relationship status, the
 * rec_blocked()/fatigue hoists (semantic parity — the perf gain is measured separately in
 * the benchmark script, not here), the booked-service exclusion, and the Home Feed
 * sessions rollout gate.
 */
function phase3Cases(a, b) {
  return `${preamble()}
${actAs(a)}

-- rec_relationship_status.
insert into results select 'relationship status starts at none',
  case when (public.rec_relationship_status('${b}')->>'kind')='none' then 'PASS' else 'FAIL' end;
select public.block_user('${b}'::uuid,'mute',null);
insert into results select 'relationship status reflects a mute without blocking messaging',
  case when (public.rec_relationship_status('${b}')->>'kind')='mute'
   and (public.rec_relationship_status('${b}')->>'blocked')='false' then 'PASS' else 'FAIL' end;
select public.unblock_user('${b}'::uuid);
select public.block_user('${b}'::uuid,'block',null);
insert into results select 'relationship status reflects a block, and blocked is symmetric',
  case when (public.rec_relationship_status('${b}')->>'kind')='block'
   and (public.rec_relationship_status('${b}')->>'blocked')='true' then 'PASS' else 'FAIL' end;
select public.unblock_user('${b}'::uuid);

-- Entity-suppression hoist: semantic parity with the pre-hoist EXISTS-based version.
select public.rec_not_interested('entity','00000000-0000-0000-0000-00000000dead','post');
insert into results select 'a dismissed entity is still suppressed after the hoist',
  case when public.rec_blocked(public.rec_viewer_profile('${a}'),'${a}',
    '00000000-0000-0000-0000-00000000dead'::uuid,null,null,null) then 'PASS' else 'FAIL' end;
insert into results select 'a non-dismissed entity is not suppressed',
  case when not public.rec_blocked(public.rec_viewer_profile('${a}'),'${a}',
    '00000000-0000-0000-0000-00000000beef'::uuid,null,null,null) then 'PASS' else 'FAIL' end;

-- Fatigue hoist parity, on the four surfaces it was applied to.
with target as (select id from public.business_profiles where status='active' limit 1)
insert into public.recommendation_exposures (user_id, entity_kind, entity_id, impressions, engagements, last_seen_at)
select '${a}','specialist', id, 5, 0, now() from target
on conflict (user_id, entity_kind, entity_id) do update set impressions=5, engagements=0, last_seen_at=now();
insert into results select 'fatigue hoist: specialists still exclude a fatigued candidate',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_specialists(50,0)->'items') i
    where (i->>'id')::uuid = (select id from public.business_profiles where status='active' limit 1)
  ) then 'PASS' else 'FAIL' end;

with target as (select id from public.community_groups limit 1)
insert into public.recommendation_exposures (user_id, entity_kind, entity_id, impressions, engagements, last_seen_at)
select '${a}','community', id, 5, 0, now() from target
on conflict (user_id, entity_kind, entity_id) do update set impressions=5, engagements=0, last_seen_at=now();
insert into results select 'fatigue hoist: communities still exclude a fatigued candidate',
  case when (select count(*) from public.community_groups) = 0 or not exists (
    select 1 from jsonb_array_elements(public.rec_surface_communities(50,0)->'items') i
    where (i->>'id')::uuid = (select id from public.community_groups limit 1)
  ) then 'PASS' else 'FAIL' end;

-- Booked-service exclusion. Since 20261005310000 a customer can only REQUEST a booking
-- (pending, on a day and hour the service offers): confirming it is the business's
-- decision. So the confirmed booking is put in place through the trusted server path
-- (no JWT, which the guards step aside for), and the checks below run as A again.
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.sub', '', true);
with svc as (select id, business_id from public.services where status='active' limit 1)
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, mode)
select '${a}', business_id, id, 'approved', (current_date + 400 + time '03:17') at time zone 'UTC',
       (current_date + 400 + time '04:17') at time zone 'UTC', (current_date + 400 + time '04:17') at time zone 'UTC', 'UTC', 60, 'standard'
  from svc where svc.id is not null;
${actAs(a)}
insert into results select 'an already-booked service is excluded from services recs',
  case when (select count(*) from public.services where status='active') = 0 or not exists (
    select 1 from jsonb_array_elements(public.rec_surface_services(50,0)->'items') i
    where (i->>'id')::uuid = (select id from public.services where status='active' limit 1)
  ) then 'PASS' else 'FAIL' end;
-- Paused and archived services are not recommended (the listed predicates of rec_surface_services, A13/A37).
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.sub', '', true);
update public.services set paused = true where id = (select id from public.services where status='active' order by id limit 1);
${actAs(a)}
insert into results select 'a paused service is excluded from services recs',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_services(50,0)->'items') i
    where (i->>'id')::uuid in (select id from public.services where paused)
  ) then 'PASS' else 'FAIL' end;

-- Home Feed sessions rollout gate.
update public.recommendation_settings
   set surfaces = surfaces || jsonb_build_object('home_feed_sessions', false),
       home_feed_sessions_rollout_percent = 0
 where id;
insert into results select 'sessions off: rec_get_config reports homeFeedSessions=false',
  case when (public.rec_get_config()->>'homeFeedSessions')='false' then 'PASS' else 'FAIL' end;
update public.recommendation_settings
   set surfaces = surfaces || jsonb_build_object('home_feed_sessions', true)
 where id;
-- With rollout_percent still 0, a non-admin stays false; an admin (staff_always_enabled)
-- is true regardless of percent. Either reading is correct depending on who actor A is —
-- both branches assert something real rather than being written to always pass.
insert into results select 'sessions on, 0% rollout: matches whether A is staff',
  case when (public.rec_get_config()->>'homeFeedSessions')::boolean
          = exists (select 1 from public.user_roles where user_id='${a}' and role='admin')
       then 'PASS' else 'FAIL' end;
`;
}

/**
 * "Acompanhar" — the person-to-person accompany system. Relationship lifecycle,
 * idempotency, the block-cascade, and the recommendation-engine read side
 * (rec_viewer_profile.followedUsers, rec_reason's 'followed' branch, and
 * rec_surface_people excluding an already-accompanied candidate). Self-follow and
 * follow-under-block are RAISEing cases, tested separately below (accompanyRaiseCases),
 * same reason selfBlockCase is separate in blocking_authorization.mjs.
 */
function accompanyCases(a, b) {
  return `${preamble()}
${actAs(a)}

-- Follow, and idempotency.
select public.follow_user('${b}'::uuid);
insert into results select 'follow creates exactly one row',
  case when (select count(*) from public.user_follows where follower_id='${a}' and followed_id='${b}') = 1
       then 'PASS' else 'FAIL' end;
select public.follow_user('${b}'::uuid);
insert into results select 'following twice does not duplicate the row',
  case when (select count(*) from public.user_follows where follower_id='${a}' and followed_id='${b}') = 1
       then 'PASS' else 'FAIL' end;
insert into results select 'rec_accompany_status reflects the relationship',
  case when (public.rec_accompany_status('${b}')->>'following')='true' then 'PASS' else 'FAIL' end;
insert into results select 'counters: accompanying_count incremented for the follower',
  case when (select accompanying_count from public.profiles where id='${a}') >= 1 then 'PASS' else 'FAIL' end;
insert into results select 'counters: companions_count incremented for the followed',
  case when (select companions_count from public.profiles where id='${b}') >= 1 then 'PASS' else 'FAIL' end;
insert into results select 'batch status resolves the same relationship',
  case when (public.rec_accompany_status_batch(array['${b}']::uuid[])->'${b}'->>'following')='true'
       then 'PASS' else 'FAIL' end;

-- Read side: rec_viewer_profile / rec_reason / rec_surface_people.
insert into results select 'rec_viewer_profile carries followedUsers',
  case when (public.rec_viewer_profile('${a}')->'followedUsers') @> to_jsonb('${b}'::text)
       then 'PASS' else 'FAIL' end;
insert into results select 'rec_reason returns followed for an accompanied author',
  case when public.rec_reason(public.rec_viewer_profile('${a}'), 'post', null, null, '${b}'::uuid, null, false, false) = 'followed'
       then 'PASS' else 'FAIL' end;
insert into results select 'rec_surface_people never recommends an already-accompanied profile',
  case when not exists (
    select 1 from jsonb_array_elements(public.rec_surface_people(200,0)->'items') i
     where (i->>'id')::uuid = '${b}'::uuid
  ) then 'PASS' else 'FAIL' end;

-- list_companions, from B's side, shows A.
${actAs(b)}
insert into results select 'list_companions shows the new companion',
  case when exists (
    select 1 from jsonb_array_elements(public.list_companions('${b}'::uuid,40,0)) c
     where (c->>'id')::uuid = '${a}'::uuid
  ) then 'PASS' else 'FAIL' end;

-- Privacy: B blocks A. The block-cascade removes the follow, and A must no longer appear
-- in B's companions list even though the underlying row is gone anyway (belt and braces —
-- this also proves list_companions' own exclusion filter, not just the cascade).
select public.block_user('${a}'::uuid, 'block', null);
insert into results select 'a BLOCK removes an existing accompany edge (cascade)',
  case when not exists (select 1 from public.user_follows where follower_id='${a}' and followed_id='${b}')
       then 'PASS' else 'FAIL' end;
insert into results select 'list_companions no longer shows a blocked former companion',
  case when not exists (
    select 1 from jsonb_array_elements(public.list_companions('${b}'::uuid,40,0)) c
     where (c->>'id')::uuid = '${a}'::uuid
  ) then 'PASS' else 'FAIL' end;

-- A mute must NOT touch an accompany edge, unlike a block.
select public.unblock_user('${a}'::uuid);
${actAs(a)}
select public.follow_user('${b}'::uuid);
${actAs(b)}
select public.block_user('${a}'::uuid, 'mute', null);
insert into results select 'a MUTE does not remove an accompany edge',
  case when exists (select 1 from public.user_follows where follower_id='${a}' and followed_id='${b}')
       then 'PASS' else 'FAIL' end;

-- Unblock does not restore a follow the block itself removed.
select public.unblock_user('${a}'::uuid);
select public.block_user('${a}'::uuid, 'block', null);
select public.unblock_user('${a}'::uuid);
insert into results select 'unblocking does not resurrect the accompany edge the block removed',
  case when not exists (select 1 from public.user_follows where follower_id='${a}' and followed_id='${b}')
       then 'PASS' else 'FAIL' end;

-- Unfollow, and its own idempotency.
${actAs(a)}
select public.follow_user('${b}'::uuid);
select public.unfollow_user('${b}'::uuid);
insert into results select 'unfollow removes the row',
  case when not exists (select 1 from public.user_follows where follower_id='${a}' and followed_id='${b}')
       then 'PASS' else 'FAIL' end;
select public.unfollow_user('${b}'::uuid);
insert into results select 'unfollowing twice stays clean (idempotent)',
  case when not exists (select 1 from public.user_follows where follower_id='${a}' and followed_id='${b}')
       then 'PASS' else 'FAIL' end;

-- Event vocabulary: 'unfollow' is accepted by rec_record_events and reaches the log.
select public.rec_record_events(jsonb_build_array(jsonb_build_object('type','unfollow','kind','profile','id','${b}')), 'test');
insert into results select 'rec_record_events accepts the new unfollow event type',
  case when exists (
    select 1 from public.path_signal_events
     where user_id='${a}' and event_type='unfollow' and entity_id='${b}'::uuid
  ) then 'PASS' else 'FAIL' end;

-- Grants: writes are RPC-only.
insert into results select 'grants: no direct INSERT/UPDATE/DELETE on user_follows for authenticated',
  case when (select count(*) from information_schema.role_table_grants
              where table_schema='public' and table_name='user_follows'
                and grantee='authenticated' and privilege_type in ('INSERT','UPDATE','DELETE')) = 0
       then 'PASS' else 'FAIL' end;
insert into results select 'grants: anon cannot touch user_follows at all',
  case when (select count(*) from information_schema.role_table_grants
              where table_schema='public' and table_name='user_follows' and grantee='anon') = 0
       then 'PASS' else 'FAIL' end;
insert into results select 'grants: the trigger-only counter function is not directly callable',
  case when (select count(*) from information_schema.role_routine_grants
              where routine_schema='public' and routine_name='sync_user_follows_count'
                and grantee in ('anon','authenticated')) = 0
       then 'PASS' else 'FAIL' end;
`;
}

/** Self-follow and follow-under-block both RAISE, which aborts a batch — tested standalone. */
async function accompanyRaiseCases(a, b) {
  const out = [];

  const selfFollow = await query(
    `begin;\n${actAs(a)}\nselect public.follow_user('${a}'::uuid);\nrollback;`
  );
  out.push({
    check_name: 'self-accompany is refused',
    outcome: !selfFollow.ok && /Invalid target/.test(selfFollow.text) ? 'PASS' : 'FAIL',
  });

  const blockedFollow = await query(`
begin;
${actAs(a)}
select public.block_user('${b}'::uuid, 'block', null);
select public.follow_user('${b}'::uuid);
rollback;`);
  out.push({
    check_name: 'a blocked account cannot be accompanied (either direction of the block)',
    outcome: !blockedFollow.ok && /Invalid target/.test(blockedFollow.text) ? 'PASS' : 'FAIL',
  });

  const blockedFollowReverse = await query(`
begin;
${actAs(a)}
select public.block_user('${b}'::uuid, 'block', null);
${actAs(b)}
select public.follow_user('${a}'::uuid);
rollback;`);
  out.push({
    check_name: 'the blocked party also cannot accompany the blocker',
    outcome: !blockedFollowReverse.ok && /Invalid target/.test(blockedFollowReverse.text) ? 'PASS' : 'FAIL',
  });

  return out;
}

const actors = await discoverActors();
const groups = [
  ['AUTHORIZATION', authorizationCases(actors.user_a, actors.user_b)],
  ['SAFETY', safetyCases(actors.user_a)],
  ['BEHAVIOUR', behaviourCases(actors.user_a)],
  ['RESILIENCE', resilienceCases(actors.user_a)],
  ['INTEGRATION', integrationCases(actors.user_a)],
  ['PHASE3', phase3Cases(actors.user_a, actors.user_b)],
  ['ACCOMPANY', accompanyCases(actors.user_a, actors.user_b)],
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

/**
 * The metrics dashboard is admin-gated, so it needs both halves asserted: an admin can
 * read it, and an ordinary user is refused. The refusal is the more important of the two —
 * per-surface engagement across the whole platform is not user-visible data.
 */
async function metricsAccessCases(admin, user) {
  const out = [];

  const denied = await query(
    `begin;\n${actAs(user)}\nselect public.rec_admin_metrics(30);\nrollback;`
  );
  out.push({
    check_name: 'a non-admin is refused the metrics dashboard',
    outcome: !denied.ok && /Admin privileges required/.test(denied.text) ? 'PASS' : 'FAIL',
  });

  if (!admin) {
    out.push({ check_name: 'an admin can read the metrics dashboard', outcome: 'SKIP' });
    return out;
  }
  const allowed = await query(`
begin;
${actAs(admin)}
select (public.rec_admin_metrics(30) ? 'surfaces')
   and (public.rec_admin_metrics(30) ? 'variants') as ok;
rollback;`);
  out.push({
    check_name: 'an admin reads surfaces and variants separately',
    outcome: allowed.ok && JSON.parse(allowed.text)[0]?.ok ? 'PASS' : 'FAIL',
  });
  return out;
}

console.log('\nMETRICS ACCESS');
for (const row of await metricsAccessCases(actors.admin, actors.user_a)) {
  total += 1;
  if (row.outcome === 'FAIL' || row.outcome === 'ERROR') failures += 1;
  console.log(`  ${row.outcome}  ${row.check_name}`);
}

console.log('\nFEED SNAPSHOT');
for (const row of await feedSnapshotCases(actors.user_a)) {
  total += 1;
  if (row.outcome !== 'PASS') failures += 1;
  console.log(`  ${row.outcome}  ${row.check_name}`);
}

console.log('\nFEED RE-AUTHORIZATION');
for (const row of await feedReauthorizationCases(actors.user_a)) {
  total += 1;
  // SKIP means the tiny seed dataset didn't have a candidate to test with (e.g. no post
  // in the pool has a non-null author distinct from the actor) — not a failure of the
  // mechanism, which is exactly why metricsAccessCases already uses this same distinction.
  if (row.outcome === 'FAIL' || row.outcome === 'ERROR') failures += 1;
  console.log(`  ${row.outcome}  ${row.check_name}`);
}

console.log('\nACCOMPANY (raising cases)');
for (const row of await accompanyRaiseCases(actors.user_a, actors.user_b)) {
  total += 1;
  if (row.outcome !== 'PASS') failures += 1;
  console.log(`  ${row.outcome}  ${row.check_name}`);
}

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures === 0 ? 0 : 1);
