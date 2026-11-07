#!/usr/bin/env node
/**
 * Paths — authorization, input-validation and inference-behaviour tests.
 *
 *   node supabase/tests/paths_authorization.mjs
 *
 * These cannot run under vitest: the boundary being tested is RLS, the grants and the
 * SECURITY DEFINER RPCs, which only exist in Postgres. The pure scoring formula IS unit
 * tested — see src/lib/paths/intentScoring.test.ts — but nothing there can prove that one
 * user cannot write into another's intent profile. That is what this file is for.
 *
 * Two groups of cases:
 *   AUTHORIZATION — cross-user reads and writes, forged payloads, admin gating.
 *   BEHAVIOUR     — the product rules from the brief: one video must not produce a Path,
 *                   sustained varied engagement must raise confidence, a rival
 *                   destination must reduce it, a dismissal must stick.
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

/**
 * Hashtags and a route phrase are required on every post with a video since 30b0c210
 * (paths_enforce_post_tags: paths_hashtags_required / paths_route_required). The classifier reads
 * both as text and the route's countries override the title's, so the fixtures carry NEUTRAL ones —
 * a hashtag no path_keywords entry matches and a phrase that names no country — and every case still
 * proves what the title alone produces.
 */
const FIXTURE_TAGS = "array['teste'], 'Guia de teste'";

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  return { ok: res.ok, text };
}

/**
 * Two distinct real users. Discovered rather than hardcoded so the suite survives the
 * data changing, and deliberately excluding admins from user B so the admin-gating cases
 * are meaningful.
 */
async function discoverActors() {
  const res = await query(`
    select
      (select p.id from public.profiles p
        where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
        order by p.id limit 1) as user_a,
      (select p.id from public.profiles p
        where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
        order by p.id offset 1 limit 1) as user_b,
      -- The admin-only cases need a real admin; without one they are skipped rather than
      -- silently passing against a caller who was never going to be refused anyway.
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
 * Shared preamble.
 *
 * Enables the feature and forces the rollout to 100% inside the transaction, so the tests
 * exercise the real code path regardless of how the flags happen to be set in production.
 * Rolled back with everything else.
 */
function preamble() {
  return `
begin;
update public.paths_settings
   set paths_enabled = true, path_suggestions_enabled = true,
       related_videos_enabled = true, rollout_percent = 100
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
    console.error(res.text);
    return [{ check_name: name, outcome: 'ERROR' }];
  }
  return JSON.parse(res.text);
}

// ---------------------------------------------------------------------------
// AUTHORIZATION
// ---------------------------------------------------------------------------
function authorizationCases(a, b) {
  return `${preamble()}

-- The actors are real accounts with real history, so every count below is a DELTA against
-- this snapshot, never an absolute number (absolute counts failed once the accounts were used).
create temp table baseline on commit drop as
select (select count(*) from public.path_signal_events where user_id='${a}') as a_events,
       (select count(*) from public.path_signal_events where user_id='${b}') as b_events;

${actAs(a)}
select public.paths_record_signals(jsonb_build_array(
  jsonb_build_object('type','job_view','countryId',(select id from public.countries where name='Portugal'),'intentType','work_in_country'),
  jsonb_build_object('type','job_view','countryId',(select id from public.countries where name='Portugal'),'intentType','work_in_country')
), 'video_page');

insert into results select 'A accumulates its own intent',
  case when (select count(*) from public.user_intent_scores where user_id='${a}') > 0
       then 'PASS' else 'FAIL' end;

${actAs(b)}

-- B must not see A's inferred Paths, though both call the identical RPC.
insert into results select 'B cannot read A intent via paths_my_state',
  case when jsonb_array_length(public.paths_my_state()->'paths') = 0
       then 'PASS' else 'FAIL' end;

-- A user id in the PAYLOAD must be ignored: identity comes from auth.uid() only.
select public.paths_record_signals(jsonb_build_array(
  jsonb_build_object('type','job_view','userId','${a}',
                     'countryId',(select id from public.countries where name='Espanha'),
                     'intentType','work_in_country')
), 'video_page');
insert into results select 'forged userId in payload ignored',
  case when (select count(*) from public.path_signal_events where user_id='${b}') - (select b_events from baseline) = 1
        and (select count(*) from public.path_signal_events where user_id='${a}') - (select a_events from baseline) = 2
        -- and the forged event (Espanha) landed on the caller, B, never on A
        and not exists (select 1 from public.path_signal_events
                         where user_id='${a}' and created_at >= now()
                           and country_id = (select id from public.countries where name='Espanha'))
       then 'PASS' else 'FAIL' end;

-- Path state is keyed by auth.uid(), so B dismissing writes B's row and never A's.
select public.paths_set_state((select id from public.paths where slug='trabalhar-em-portugal'), 'dismissed');
insert into results select 'set_state writes only the caller row',
  case when (select count(*) from public.user_path_state where user_id='${b}' and status='dismissed') = 1
        and (select count(*) from public.user_path_state where user_id='${a}' and status='dismissed') = 0
       then 'PASS' else 'FAIL' end;

-- An unknown Path id must be rejected rather than silently creating state.
do $$
declare v text;
begin
  begin
    perform public.paths_set_state('00000000-0000-0000-0000-000000000000', 'active');
    v := 'FAIL: unknown path accepted';
  exception when others then v := 'PASS';
  end;
  insert into results values ('unknown path id rejected', v);
end $$;

-- An unsupported status must be rejected: the state machine is closed.
do $$
declare v text;
begin
  begin
    perform public.paths_set_state((select id from public.paths where slug='trabalhar-em-portugal'), 'god_mode');
    v := 'FAIL: arbitrary status accepted';
  exception when others then v := 'PASS';
  end;
  insert into results values ('invalid status rejected', v);
end $$;

-- Admin surfaces re-check authorization in the function body, not only via RLS.
do $$
declare v text;
begin
  begin
    perform public.paths_admin_overview(30);
    v := case when public.is_admin() then 'SKIP (actor is admin)' else 'FAIL: non-admin allowed' end;
  exception when insufficient_privilege then v := 'PASS';
  end;
  insert into results values ('non-admin blocked from admin_overview', v);
end $$;

do $$
declare v text;
begin
  begin
    perform public.paths_admin_update_settings('{"rollout_percent":100}'::jsonb);
    v := case when public.is_admin() then 'SKIP (actor is admin)' else 'FAIL: non-admin allowed' end;
  exception when insufficient_privilege then v := 'PASS';
  end;
  insert into results values ('non-admin blocked from admin_update_settings', v);
end $$;`;
}

// ---------------------------------------------------------------------------
// INPUT VALIDATION — hostile and malformed payloads.
// ---------------------------------------------------------------------------
function validationCases(b) {
  return `${preamble()}

${actAs(b)}

-- Every one of these is invalid in a different way. None may raise, and none may write a
-- row: one bad event must not discard the good events sent alongside it either.
select public.paths_record_signals(jsonb_build_array(
  jsonb_build_object('type','definitely_not_an_event'),
  jsonb_build_object('type','video_open','postId','not-a-uuid'),
  jsonb_build_object('type','video_open','postId','00000000-0000-0000-0000-000000000000'),
  jsonb_build_object('type','job_view','intentType','religion'),
  jsonb_build_object('type','video_watch','watchSeconds',-99999),
  jsonb_build_object('type','video_watch','percentWatched',999),
  '"a string, not an object"'::jsonb,
  'null'::jsonb,
  '42'::jsonb
), 'video_page');

insert into results select 'unknown event type not stored',
  case when (select count(*) from public.path_signal_events where event_type='definitely_not_an_event') = 0
       then 'PASS' else 'FAIL' end;

-- The privacy boundary: a sensitive category must not be storable as an intent, even if
-- a client asks for it explicitly.
insert into results select 'sensitive intent_type rejected',
  case when (select count(*) from public.path_signal_events where intent_type='religion') = 0
       then 'PASS' else 'FAIL' end;

insert into results select 'negative watch time clamped',
  case when (select count(*) from public.path_signal_events where watch_seconds < 0) = 0
       then 'PASS' else 'FAIL' end;

insert into results select 'out-of-range percent clamped',
  case when (select count(*) from public.path_signal_events where percent_watched > 100) = 0
       then 'PASS' else 'FAIL' end;

insert into results select 'dangling post reference nulled not fatal',
  case when (select count(*) from public.path_signal_events
             where post_id='00000000-0000-0000-0000-000000000000') = 0
       then 'PASS' else 'FAIL' end;

-- Batch size is clamped server-side no matter what the client sends.
select public.paths_record_signals(
  (select jsonb_agg(jsonb_build_object('type','video_impression')) from generate_series(1,200)),
  'video_page');
insert into results select 'oversized batch clamped',
  case when (select count(*) from public.path_signal_events
             where user_id='${b}' and event_type='video_impression') <= 20
       then 'PASS' else 'FAIL' end;

-- A non-array payload is a client bug and should be refused loudly, not half-processed.
do $$
declare v text;
begin
  begin
    perform public.paths_record_signals('{"type":"video_open"}'::jsonb);
    v := 'FAIL: non-array accepted';
  exception when others then v := 'PASS';
  end;
  insert into results values ('non-array payload rejected', v);
end $$;`;
}

// ---------------------------------------------------------------------------
// BEHAVIOUR — the product rules the feature lives or dies by.
// ---------------------------------------------------------------------------
function behaviourCases(a) {
  return `${preamble()}

-- Synthetic classified videos: three about working in Portugal, one about Spain.
create temp table tv(post_id uuid, label text) on commit drop;
do $$
declare
  v_pt uuid := (select id from public.countries where name='Portugal');
  v_es uuid := (select id from public.countries where name='Espanha');
  v_id uuid;
  v_labels text[] := array['jobs-pt','cv-pt','salary-pt'];
  v_topics text[] := array['jobs','cv','salaries'];
  i int;
begin
  for i in 1..3 loop
    insert into public.posts(author_id, content, title, youtube_url, status, hashtags, route_phrase)
    values ('${a}', 'test', v_labels[i], 'https://youtu.be/t'||i, 'approved', ${FIXTURE_TAGS})
    returning id into v_id;
    insert into public.path_content_tags(kind, target_id, topics, intent_types, country_id, match_strength, classifier_version)
    values ('post', v_id, array[v_topics[i]], array['work_in_country'], v_pt, 5, 1)
    -- The post was already classified by its own insert (paths_reclassify_post_on_tags, a video with
    -- hashtags): the case needs THIS classification, so it replaces that one.
    on conflict (kind, target_id) do update set topics = excluded.topics, intent_types = excluded.intent_types,
      country_id = excluded.country_id, match_strength = excluded.match_strength, classifier_version = excluded.classifier_version;
    insert into tv values (v_id, v_labels[i]);
  end loop;
  insert into public.posts(author_id, content, title, youtube_url, status, hashtags, route_phrase)
  values ('${a}', 'test', 'jobs-es', 'https://youtu.be/te1', 'approved', ${FIXTURE_TAGS})
  returning id into v_id;
  insert into public.path_content_tags(kind, target_id, topics, intent_types, country_id, match_strength, classifier_version)
  values ('post', v_id, array['jobs'], array['work_in_country'], v_es, 5, 1)
  on conflict (kind, target_id) do update set topics = excluded.topics, intent_types = excluded.intent_types,
    country_id = excluded.country_id, match_strength = excluded.match_strength, classifier_version = excluded.classifier_version;
  insert into tv values (v_id, 'jobs-es');
end $$;

${actAs(a)}

-- RULE: one video is interest, not intent. It must NOT produce a Path.
select public.paths_record_signals(jsonb_build_array(
  jsonb_build_object('type','video_open','postId',(select post_id from tv where label='jobs-pt'))
), 'video_page');
insert into results select 'one video does not surface a Path',
  case when jsonb_array_length(public.paths_my_state()->'paths') = 0
       then 'PASS' else 'FAIL' end;
insert into results select 'one video stays low confidence',
  case when (select confidence from public.user_intent_scores where user_id='${a}' limit 1) = 'low'
       then 'PASS' else 'FAIL' end;

-- RULE: sustained, VARIED engagement raises confidence.
select public.paths_record_signals(jsonb_build_array(
  jsonb_build_object('type','video_watch','postId',(select post_id from tv where label='jobs-pt'),'watchSeconds',400),
  jsonb_build_object('type','video_open','postId',(select post_id from tv where label='cv-pt')),
  jsonb_build_object('type','video_save','postId',(select post_id from tv where label='cv-pt')),
  jsonb_build_object('type','video_open','postId',(select post_id from tv where label='salary-pt')),
  jsonb_build_object('type','video_watch','postId',(select post_id from tv where label='salary-pt'),'watchSeconds',400),
  jsonb_build_object('type','job_view','countryId',(select id from public.countries where name='Portugal'),'intentType','work_in_country')
), 'video_page');

insert into results select 'sustained varied engagement raises confidence',
  case when (select confidence from public.user_intent_scores
             where user_id='${a}' and country_id=(select id from public.countries where name='Portugal'))
            in ('medium','high')
       then 'PASS' else 'FAIL' end;
insert into results select 'distinct videos counted separately from repeats',
  case when (select entity_count from public.user_intent_scores
             where user_id='${a}' and country_id=(select id from public.countries where name='Portugal')) >= 3
       then 'PASS' else 'FAIL' end;

-- RULE: a rival destination REDUCES the incumbent, rather than merely outranking it.
create temp table before_pivot as
  select score from public.user_intent_scores
   where user_id='${a}' and country_id=(select id from public.countries where name='Portugal');

select public.paths_record_signals(jsonb_build_array(
  jsonb_build_object('type','video_open','postId',(select post_id from tv where label='jobs-es')),
  jsonb_build_object('type','video_save','postId',(select post_id from tv where label='jobs-es')),
  jsonb_build_object('type','video_watch','postId',(select post_id from tv where label='jobs-es'),'watchSeconds',400)
), 'video_page');

insert into results select 'competing destination decays the incumbent',
  case when (select score from public.user_intent_scores
             where user_id='${a}' and country_id=(select id from public.countries where name='Portugal'))
           < (select score from before_pivot)
       then 'PASS' else 'FAIL' end;

-- RULE: a dismissal sticks, and is not re-suggested on the next read.
select public.paths_set_state((select id from public.paths where slug='trabalhar-em-portugal'), 'dismissed');
insert into results select 'dismissed Path is not re-suggested',
  case when not exists (
    select 1 from jsonb_array_elements(public.paths_my_state()->'paths') e
     where e->>'slug' = 'trabalhar-em-portugal')
       then 'PASS' else 'FAIL' end;

-- RULE: related videos work regardless of intent, and never include the current video.
insert into results select 'related videos exclude the current video',
  case when not exists (
    select 1 from jsonb_array_elements(
      public.paths_related_videos((select post_id from tv where label='jobs-pt'), 6)->'videos') e
     where (e->>'id')::uuid = (select post_id from tv where label='jobs-pt'))
       then 'PASS' else 'FAIL' end;

insert into results select 'related videos returned',
  case when jsonb_array_length(
         public.paths_related_videos((select post_id from tv where label='jobs-pt'), 6)->'videos') > 0
       then 'PASS' else 'FAIL' end;

-- RULE: the flag is a real kill switch. Off means the engine accepts nothing.
update public.paths_settings set paths_enabled = false where id;
insert into results select 'master flag off disables ingestion',
  case when (public.paths_record_signals(
              jsonb_build_array(jsonb_build_object('type','video_open',
                'postId',(select post_id from tv where label='cv-pt'))), 'video_page')->>'enabled') = 'false'
       then 'PASS' else 'FAIL' end;
insert into results select 'master flag off returns no related videos',
  case when jsonb_array_length(
         public.paths_related_videos((select post_id from tv where label='jobs-pt'), 6)->'videos') = 0
       then 'PASS' else 'FAIL' end;`;
}

// ---------------------------------------------------------------------------
// CLASSIFIER — the content graph, and specifically direction.
//
// Regression cover for a real production miss: "Como Imigrar de Angola para Luxemburgo"
// was filed under Angola, because every bare country name carries the same weight and the
// tie broke alphabetically. Destination is what the entire intent layer keys on, so
// getting it backwards would push the wrong country's Paths at precisely the users this
// platform serves — the ones whose origin and destination appear in the same sentence.
// ---------------------------------------------------------------------------
function classifierCases(a) {
  const post = (title, body = '') => `
do $$
declare v_id uuid;
begin
  insert into public.posts(author_id, title, content, youtube_url, status, hashtags, route_phrase)
  values ('${a}', ${title}, ${body ? body : `''`}, 'https://youtu.be/clsfy', 'approved', ${FIXTURE_TAGS})
  returning id into v_id;
  perform public.paths_classify_post(v_id, true);
  insert into temp_classified
  select v_id, ${title},
         (select name from public.countries c
           join public.path_content_tags t on t.country_id = c.id where t.kind = 'post' and t.target_id = v_id),
         (select name from public.countries c
           join public.path_content_tags t on t.origin_country_id = c.id where t.kind = 'post' and t.target_id = v_id),
         (select topics from public.path_content_tags where kind = 'post' and target_id = v_id),
         (select intent_types from public.path_content_tags where kind = 'post' and target_id = v_id);
end $$;`;

  return `${preamble()}
create temp table temp_classified(
  id uuid, title text, destination text, origin text, topics text[], intents text[]
) on commit drop;

${post(`'Como Imigrar de Angola para Luxemburgo em 2025'`)}
${post(`'A Verdade Sobre Emigrar Para Luxemburgo'`)}
${post(`'Como arranjar emprego em Portugal para estrangeiros'`)}
${post(`'Arrendar casa em Espanha: contrato de arrendamento'`)}
${post(`'Receita de bacalhau à Brás'`)}

insert into results select 'destination wins over origin when both are named',
  case when (select destination from temp_classified
              where title like 'Como Imigrar de Angola%') = 'Luxemburgo'
       then 'PASS' else 'FAIL: got ' ||
            coalesce((select destination from temp_classified
                       where title like 'Como Imigrar de Angola%'), 'null') end;

insert into results select 'origin captured separately, not discarded',
  case when (select origin from temp_classified
              where title like 'Como Imigrar de Angola%') = 'Angola'
       then 'PASS' else 'FAIL' end;

insert into results select 'origin country never becomes the destination',
  case when (select destination from temp_classified
              where title like 'Como Imigrar de Angola%') <> 'Angola'
       then 'PASS' else 'FAIL' end;

insert into results select 'single destination has no spurious origin',
  case when (select origin from temp_classified
              where title like 'A Verdade Sobre Emigrar%') is null
       then 'PASS' else 'FAIL' end;

insert into results select 'employment content classified as work intent',
  case when (select intents from temp_classified where title like 'Como arranjar emprego%') @> array['work_in_country']
        and (select destination from temp_classified
              where title like 'Como arranjar emprego%') = 'Portugal'
       then 'PASS' else 'FAIL' end;

insert into results select 'housing content classified as accommodation intent',
  case when (select intents from temp_classified where title like 'Arrendar casa%') @> array['find_accommodation']
        and (select destination from temp_classified
              where title like 'Arrendar casa%') = 'Espanha'
       then 'PASS' else 'FAIL' end;

-- Unrelated content must classify to nothing rather than being forced into a Path.
insert into results select 'unrelated content yields no intent',
  case when coalesce(array_length((select intents from temp_classified
                                    where title like 'Receita%'), 1), 0) = 0
       then 'PASS' else 'FAIL' end;

-- Classification is cached: without p_force, a second pass must not run again. Compared
-- against whatever the current classifier version is, rather than a literal, so a version
-- bump does not turn this into a false failure.
insert into results select 'classification is not repeated without force',
  case when (select count(*) from public.path_content_tags t
              join temp_classified c on c.id = t.target_id
             where t.classifier_version
                   -- The POST classifier's version: each kind has its own (Shorts were at 4, posts at 3).
                   = (select max(classifier_version) from public.path_content_tags where kind = 'post')) = 5
       then 'PASS' else 'FAIL' end;`;
}

// ---------------------------------------------------------------------------
// CONTEXTUAL PATHS — thematic discovery, which must stay free of intent inference.
//
// The defining property under test: the answer depends ONLY on the video. A brand new
// account with no history gets the same result as a heavy user, because the question is
// "what is this video about" rather than "what does this person want".
// ---------------------------------------------------------------------------
function contextualCases(a, b) {
  const video = (title, label) => `
do $$
declare v_id uuid;
begin
  insert into public.posts(author_id, title, content, youtube_url, status, hashtags, route_phrase)
  values ('${a}', ${title}, '', 'https://youtu.be/ctx', 'approved', ${FIXTURE_TAGS})
  returning id into v_id;
  perform public.paths_classify_post(v_id, true);
  insert into ctx_videos values (v_id, ${label});
end $$;`;

  return `${preamble()}
create temp table ctx_videos(id uuid, label text) on commit drop;

${video(`'Como mudar para Luxemburgo: guia completo'`, `'move-lux'`)}
${video(`'Como arranjar emprego em Portugal para estrangeiros'`, `'jobs-pt'`)}
${video(`'Receita de bolo de chocolate'`, `'unrelated'`)}
${video(`'Turismo: o que visitar'`, `'no-country'`)}

${actAs(b)}

-- Case 1: a destination-led video resolves to that destination's Path.
insert into results select 'contextual: move-to video resolves to destination Path',
  case when public.paths_contextual_for_post((select id from ctx_videos where label='move-lux'))
            ->'path'->>'slug' = 'mudar-para-luxemburgo'
       then 'PASS' else 'FAIL: got ' || coalesce(
         public.paths_contextual_for_post((select id from ctx_videos where label='move-lux'))
           ->'path'->>'slug', 'null') end;

-- Case 2: an employment video prefers the WORK Path over the generic "moving there" one.
-- This is the tier-2 ordering rule; without it every video would collapse to move_to_country.
insert into results select 'contextual: jobs video prefers work Path over generic',
  case when public.paths_contextual_for_post((select id from ctx_videos where label='jobs-pt'))
            ->'path'->>'slug' = 'trabalhar-em-portugal'
       then 'PASS' else 'FAIL: got ' || coalesce(
         public.paths_contextual_for_post((select id from ctx_videos where label='jobs-pt'))
           ->'path'->>'slug', 'null') end;

-- Case 3: no reliable classification means NO block, not a generic filler Path.
insert into results select 'contextual: unrelated content yields no Path',
  case when (public.paths_contextual_for_post((select id from ctx_videos where label='unrelated'))
             ->>'found') = 'false'
       then 'PASS' else 'FAIL' end;

insert into results select 'contextual: no destination yields no Path',
  case when (public.paths_contextual_for_post((select id from ctx_videos where label='no-country'))
             ->>'found') = 'false'
       then 'PASS' else 'FAIL' end;

-- The whole point of the thematic surface: it works for someone with zero history.
insert into results select 'contextual: works for a user with no behavioural data',
  case when (select count(*) from public.path_signal_events where user_id='${b}') = 0
        and (public.paths_contextual_for_post((select id from ctx_videos where label='move-lux'))
             ->>'found') = 'true'
       then 'PASS' else 'FAIL' end;

-- Identical for two different viewers — the proof it is not personalization in disguise.
-- B's answer is captured first, then the same question is asked again as A.
create temp table ctx_seen_by_b as
  select public.paths_contextual_for_post((select id from ctx_videos where label='move-lux'))->'path'->>'slug' as slug;
${actAs(a)}
insert into results select 'contextual: same answer for a different account',
  case when (select slug from ctx_seen_by_b)
          = public.paths_contextual_for_post((select id from ctx_videos where label='move-lux'))->'path'->>'slug'
       then 'PASS' else 'FAIL' end;

-- Stage labels ride along so the card can render without a second round trip.
insert into results select 'contextual: returns stage labels for the card',
  case when jsonb_array_length(
         public.paths_contextual_for_post((select id from ctx_videos where label='move-lux'))->'stages') > 0
       then 'PASS' else 'FAIL' end;

-- The contextual events must carry NO intent weight: showing or clicking a topic label
-- is navigation, and must never push someone toward HIGH confidence.
${actAs(b)}
select public.paths_record_signals(jsonb_build_array(
  jsonb_build_object('type','path_contextual_impression'),
  jsonb_build_object('type','path_contextual_open'),
  jsonb_build_object('type','path_contextual_impression'),
  jsonb_build_object('type','path_contextual_open')
), 'video_page');
insert into results select 'contextual events carry no intent weight',
  case when coalesce((select sum(score) from public.user_intent_scores where user_id='${b}'), 0) = 0
       then 'PASS' else 'FAIL' end;
insert into results select 'contextual events are still logged for analytics',
  case when (select count(*) from public.path_signal_events
              where user_id='${b}' and event_type like 'path_contextual%') = 4
       then 'PASS' else 'FAIL' end;

-- Its own flag: turning thematic discovery off must not touch anything else.
update public.paths_settings set contextual_paths_enabled = false where id;
insert into results select 'contextual flag off disables only the thematic surface',
  case when (public.paths_contextual_for_post((select id from ctx_videos where label='move-lux'))
             ->>'found') = 'false'
        and (public.paths_get_config()->>'related_videos_enabled') = 'true'
       then 'PASS' else 'FAIL' end;`;
}

// ---------------------------------------------------------------------------
// ADMIN OBSERVABILITY — aggregate only, admin only.
// ---------------------------------------------------------------------------
function adminCases(b) {
  return `${preamble()}

${actAs(b)}

-- Every analytics RPC must refuse a non-admin in its own body, not merely be hidden
-- from the menu. Each is invoked directly, the way a crafted request would.
do $$
declare v text; fn text;
begin
  foreach fn in array array[
    'select public.paths_admin_overview(30)',
    'select public.paths_admin_distance_to_high()',
    'select public.paths_admin_intent_breakdown(30)',
    'select public.paths_admin_path_performance(30,25,0)',
    'select public.paths_admin_content_coverage()',
    'select public.paths_admin_funnel(30)',
    'select public.paths_admin_pending_enrichment(5)',
    'select public.paths_admin_store_enrichment(''[]''::jsonb)'
  ] loop
    begin
      execute fn;
      v := case when public.is_admin() then 'SKIP (actor is admin)' else 'FAIL: allowed' end;
    exception when insufficient_privilege then v := 'PASS';
    end;
    insert into results values ('non-admin blocked: ' || fn, v);
  end loop;
end $$;

-- The overview must keep the shape the staff console reads (signals, intent, surfaces, actions):
-- a restore of the earlier thin version (paths, events, intent_health) crashed that tab for weeks.
do $$
declare o jsonb;
begin
  if not public.is_admin() then
    insert into results values ('admin overview keeps the console shape', 'SKIP (actor is not admin)');
  else
    o := public.paths_admin_overview(30);
    insert into results values ('admin overview keeps the console shape',
      case when o ? 'signals' and o ? 'intent' and o ? 'surfaces' and o ? 'actions' then 'PASS'
           else 'FAIL: keys ' || (select string_agg(k, ',') from jsonb_object_keys(o) k) end);
  end if;
end $$;`;
}

// ---------------------------------------------------------------------------
// ENRICHMENT — the external video's metadata (title and author) written into the Paths sidecar.
//
// The property that matters most here is what this must NOT do: it must never write into
// posts.title. A fetched title is Paths' own view of a video, and silently rewriting an
// author's post would be a platform-wide content change nobody asked for.
//
// Runs as an admin, since these are admin RPCs; the non-admin refusal is covered above.
// ---------------------------------------------------------------------------
function enrichmentCases(admin) {
  // Uses an EXISTING video post rather than inserting one. enforce_platform_text_safety
  // validates URLs in text columns and rejects synthesised iframe markup, and reusing a
  // real row also means these cases run against the exact shape production stores. The
  // whole group is inside begin/rollback, so the row is restored either way.
  return `${preamble()}
create temp table enr(id uuid, original_title text) on commit drop;

insert into enr
select p.id, p.title
from public.posts p
where p.youtube_url is not null and p.status = 'approved'
order by p.created_at desc
limit 1;

-- Put the row back into a pre-enrichment state so the queue behaviour is observable.
update public.path_content_tags
   set youtube_title = null, youtube_author = null,
       youtube_fetched_at = null, youtube_fetch_attempts = 0
 where kind = 'post' and target_id = (select id from enr);

${actAs(admin)}

-- A text-less video is exactly what enrichment exists for, so it must be listed.
insert into results select 'enrichment: text-less video is pending',
  case when exists (
    select 1 from jsonb_array_elements(public.paths_admin_pending_enrichment(50)) e
     where (e->>'post_id')::uuid = (select id from enr))
       then 'PASS' else 'FAIL' end;

-- Storing a title must populate the sidecar and re-classify in one step.
select public.paths_admin_store_enrichment(jsonb_build_array(jsonb_build_object(
  'postId', (select id from enr), 'ok', true,
  'title', 'Como emigrar para Portugal e arranjar emprego', 'author', 'Canal Teste')));

insert into results select 'enrichment: title lands in the sidecar',
  case when (select youtube_title from public.path_content_tags where kind = 'post' and target_id = (select id from enr))
            = 'Como emigrar para Portugal e arranjar emprego'
       then 'PASS' else 'FAIL' end;

-- THE CRITICAL ONE: the author's own post is untouched. Compared against the title as it
-- was before the run, so this holds whether or not the post already had one.
insert into results select 'enrichment: never writes into posts.title',
  case when (select title from public.posts where id=(select id from enr))
         is not distinct from (select original_title from enr)
       then 'PASS' else 'FAIL: posts.title was modified' end;

-- The fetched title must actually reach the classifier, otherwise the whole exercise is
-- pointless: a video that classified to nothing should now carry destination + intent.
insert into results select 'enrichment: fetched title feeds the classifier',
  case when (select country_id from public.path_content_tags where kind = 'post' and target_id = (select id from enr))
            = (select id from public.countries where name='Portugal')
        and (select intent_types from public.path_content_tags where kind = 'post' and target_id = (select id from enr))
            @> array['work_in_country']
       then 'PASS' else 'FAIL' end;

-- Once fetched it leaves the queue, so a second run does not redo the same work.
insert into results select 'enrichment: fetched video leaves the pending queue',
  case when not exists (
    select 1 from jsonb_array_elements(public.paths_admin_pending_enrichment(50)) e
     where (e->>'post_id')::uuid = (select id from enr))
       then 'PASS' else 'FAIL' end;

-- A failed fetch increments the attempt counter, and three strikes retires the video so
-- an unavailable one cannot consume the batch budget forever.
do $$
declare v_id uuid := (select id from enr);
begin
  update public.path_content_tags
     set youtube_fetched_at = null, youtube_title = null, youtube_fetch_attempts = 0
   where kind = 'post' and target_id = v_id;
  for i in 1..3 loop
    perform public.paths_admin_store_enrichment(
      jsonb_build_array(jsonb_build_object('postId', v_id, 'ok', false)));
  end loop;
end $$;

insert into results select 'enrichment: three failures retire the video',
  case when (select youtube_fetch_attempts from public.path_content_tags where kind = 'post' and target_id = (select id from enr)) >= 3
        and not exists (
          select 1 from jsonb_array_elements(public.paths_admin_pending_enrichment(50)) e
           where (e->>'post_id')::uuid = (select id from enr))
       then 'PASS' else 'FAIL' end;

-- Hostile payloads: an over-long title must be truncated rather than stored whole, and a
-- malformed entry must be skipped rather than aborting the batch.
select public.paths_admin_store_enrichment(jsonb_build_array(
  jsonb_build_object('postId', (select id from enr), 'ok', true, 'title', repeat('x', 5000)),
  jsonb_build_object('postId', 'not-a-uuid', 'ok', true, 'title', 'ignored'),
  jsonb_build_object('postId', '00000000-0000-0000-0000-000000000000', 'ok', true, 'title', 'ignored'),
  '"a string"'::jsonb
));
insert into results select 'enrichment: over-long title is truncated',
  case when length((select youtube_title from public.path_content_tags where kind = 'post' and target_id = (select id from enr))) <= 300
       then 'PASS' else 'FAIL' end;

do $$
declare v text;
begin
  begin
    perform public.paths_admin_store_enrichment('{"not":"an array"}'::jsonb);
    v := 'FAIL: non-array accepted';
  exception when others then v := 'PASS';
  end;
  insert into results values ('enrichment: non-array payload rejected', v);
end $$;`;
}

// ---------------------------------------------------------------------------
const actors = await discoverActors();
/* eslint-disable prefer-const */
const groups = [
  ['AUTHORIZATION', authorizationCases(actors.user_a, actors.user_b)],
  ['INPUT VALIDATION', validationCases(actors.user_b)],
  ['CLASSIFIER', classifierCases(actors.user_a)],
  ['CONTEXTUAL PATHS', contextualCases(actors.user_a, actors.user_b)],
  ['ADMIN ACCESS', adminCases(actors.user_b)],
  ['BEHAVIOUR', behaviourCases(actors.user_a)],
];

if (actors.admin) {
  groups.push(['ENRICHMENT', enrichmentCases(actors.admin)]);
} else {
  console.log('\nENRICHMENT\n skip  no admin account found to run admin-only cases');
}

let failed = 0;
let skipped = 0;
let passed = 0;

for (const [name, sql] of groups) {
  console.log(`\n${name}`);
  const rows = await run(name, sql);
  for (const row of rows) {
    const outcome = row.outcome ?? 'ERROR';
    if (outcome === 'PASS') passed++;
    else if (outcome.startsWith('SKIP')) skipped++;
    else failed++;
    const mark = outcome === 'PASS' ? '  ok  ' : outcome.startsWith('SKIP') ? ' skip ' : ' FAIL ';
    console.log(`${mark} ${row.check_name}${outcome === 'PASS' ? '' : ` — ${outcome}`}`);
  }
}

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
process.exit(failed > 0 ? 1 : 0);
