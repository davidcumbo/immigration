#!/usr/bin/env node
/**
 * Orphan purge of the recommendation engine's derived rows — behaviour tests.
 *
 *   node supabase/tests/rec_purge_orphans.mjs
 *
 * What is proved, against the live database and rolled back:
 *   SWEEP     — the nightly story sweep deletes the expired story AND its tag, signals and
 *               exposure in the same run; a live story keeps all of its rows.
 *   KINDS     — a signal and an exposure for a job that does not exist are purged; rows of
 *               every kind whose entity exists are not touched (counts before = after).
 *   METRICS   — every signal the purge deletes was rolled into recommendation_daily_metrics
 *               first (the day's event count grows by exactly the seeded rows), and a signal
 *               above the rollup watermark is never deleted.
 *   GRANTS    — anon and authenticated cannot execute rec_purge_orphans.
 *
 * Everything runs inside ONE `do` block that ends by raising an exception carrying the
 * report, which rolls back the seeds and every delete (the Management API returns only the
 * last statement's result, so a select-then-rollback would lose it).
 *
 * Credentials: SUPABASE_ACCESS_TOKEN from the environment, or the repo's gitignored .mcp.json.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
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

/** Optional: a migration file to apply inside the same transaction first (rehearsal). */
const prelude = process.env.REC_PURGE_PRELUDE ? readFileSync(process.env.REC_PURGE_PRELUDE, 'utf8') : '';

const SQL = String.raw`
${prelude}
do $t$
declare
  report jsonb := '{}'::jsonb;
  pass boolean;
  v_user uuid;
  v_expired uuid;
  v_live uuid;
  v_job uuid := gen_random_uuid();
  v_before_tags bigint; v_before_events bigint; v_before_exposures bigint;
  v_metrics_before bigint; v_metrics_after bigint;
  v_watermark_before bigint;
  v_high_signal bigint;
  v_swept bigint;
  v_purge jsonb;
begin
  select p.id into v_user from public.profiles p
   where exists (select 1 from auth.users u where u.id = p.id) order by p.id limit 1;
  if v_user is null then raise exception 'REPORT %', '{"no member to seed with": "FAIL"}'; end if;

  -- "Live" = the entity exists, by the same kind → table map the purge uses. Rolled back
  -- with everything else (pg_temp).
  create function pg_temp.rec_live(p_kind text, p_id uuid) returns boolean language sql stable as $f$
    select case p_kind
      when 'post' then exists (select 1 from public.posts p where p.id = p_id)
      when 'short' then exists (select 1 from public.shorts p where p.id = p_id)
      when 'story' then exists (select 1 from public.turismo_posts p where p.id = p_id)
      when 'profile' then exists (select 1 from public.profiles p where p.id = p_id)
      when 'specialist' then exists (select 1 from public.business_profiles p where p.id = p_id)
      when 'service' then exists (select 1 from public.services p where p.id = p_id)
      when 'community' then exists (select 1 from public.community_groups p where p.id = p_id)
      when 'job' then exists (select 1 from public.talent_jobs p where p.id = p_id)
      when 'accommodation' then exists (select 1 from public.accommodations p where p.id = p_id)
      when 'event' then exists (select 1 from public.events p where p.id = p_id)
      when 'blog' then exists (select 1 from public.blog_posts p where p.id = p_id)
      when 'help_request' then exists (select 1 from public.community_help_requests p where p.id = p_id)
      else true end
  $f$;

  -- Freeze the picture of live rows: nothing of theirs may change.
  select count(*) into v_before_tags from public.path_content_tags t where pg_temp.rec_live(t.kind, t.target_id);
  select count(*) into v_before_exposures from public.recommendation_exposures x where pg_temp.rec_live(x.entity_kind, x.entity_id);
  select count(*) into v_before_events from public.path_signal_events e
   where e.entity_kind is null or pg_temp.rec_live(e.entity_kind, e.entity_id);

  -- Seeds: an expired story and a live one, each with a tag, a signal and an exposure.
  insert into public.turismo_posts (user_id, media_url, media_type, status, expires_at)
  values (v_user, 'https://immitrip.com/test/expired.jpg', 'image', 'ready', now() - interval '1 hour')
  returning id into v_expired;
  insert into public.turismo_posts (user_id, media_url, media_type, status, expires_at)
  values (v_user, 'https://immitrip.com/test/live.jpg', 'image', 'ready', now() + interval '20 hours')
  returning id into v_live;

  insert into public.path_content_tags (kind, target_id, author_id, language, entity_created_at)
  values ('story', v_expired, v_user, 'pt', now()), ('story', v_live, v_user, 'pt', now());
  insert into public.recommendation_exposures (user_id, entity_kind, entity_id, impressions, engagements, first_seen_at, last_seen_at)
  values (v_user, 'story', v_expired, 1, 0, now(), now()),
         (v_user, 'story', v_live, 1, 0, now(), now()),
         (v_user, 'job', v_job, 1, 0, now(), now());
  insert into public.path_signal_events (user_id, event_type, entity_kind, entity_id, surface)
  values (v_user, 'story_open', 'story', v_expired, 'test'),
         (v_user, 'story_complete', 'story', v_expired, 'test'),
         (v_user, 'story_open', 'story', v_live, 'test'),
         (v_user, 'entity_open', 'job', v_job, 'test');

  select coalesce(sum(events), 0) into v_metrics_before from public.recommendation_daily_metrics
   where day = current_date and surface = 'test';

  -- SWEEP: the nightly function removes the expired story and everything derived from it.
  v_swept := public.delete_expired_turism_post();
  report := report || jsonb_build_object(
    'sweep deletes the expired story', case when v_swept >= 1 and not exists (select 1 from public.turismo_posts where id = v_expired) then 'PASS' else 'FAIL' end,
    'sweep purges the expired story tag', case when not exists (select 1 from public.path_content_tags where kind = 'story' and target_id = v_expired) then 'PASS' else 'FAIL' end,
    'sweep purges the expired story signals', case when not exists (select 1 from public.path_signal_events where entity_kind = 'story' and entity_id = v_expired) then 'PASS' else 'FAIL' end,
    'sweep purges the expired story exposure', case when not exists (select 1 from public.recommendation_exposures where entity_kind = 'story' and entity_id = v_expired) then 'PASS' else 'FAIL' end,
    'live story keeps its tag', case when exists (select 1 from public.path_content_tags where kind = 'story' and target_id = v_live) then 'PASS' else 'FAIL' end,
    'live story keeps its signal', case when exists (select 1 from public.path_signal_events where entity_kind = 'story' and entity_id = v_live) then 'PASS' else 'FAIL' end,
    'live story keeps its exposure', case when exists (select 1 from public.recommendation_exposures where entity_kind = 'story' and entity_id = v_live) then 'PASS' else 'FAIL' end,
    -- KINDS: a job that never existed.
    'missing job signal purged', case when not exists (select 1 from public.path_signal_events where entity_kind = 'job' and entity_id = v_job) then 'PASS' else 'FAIL' end,
    'missing job exposure purged', case when not exists (select 1 from public.recommendation_exposures where entity_kind = 'job' and entity_id = v_job) then 'PASS' else 'FAIL' end);

  -- Live rows of every kind: exactly the picture from before, plus the live story's seeds.
  report := report || jsonb_build_object(
    'live rows untouched (tags)', case when (select count(*) from public.path_content_tags t
        where pg_temp.rec_live(t.kind, t.target_id)) = v_before_tags + 1 then 'PASS' else 'FAIL' end,
    'live rows untouched (exposures)', case when (select count(*) from public.recommendation_exposures x
        where pg_temp.rec_live(x.entity_kind, x.entity_id)) = v_before_exposures + 1 then 'PASS' else 'FAIL' end,
    'live rows untouched (signals)', case when (select count(*) from public.path_signal_events e
        where e.entity_kind is null or pg_temp.rec_live(e.entity_kind, e.entity_id)) = v_before_events + 1 then 'PASS' else 'FAIL' end,
    'nothing orphan left unpurged (tags)', case when (select count(*) from public.path_content_tags t
        where not pg_temp.rec_live(t.kind, t.target_id)) = 0 then 'PASS' else 'FAIL' end,
    'nothing orphan left unpurged (exposures)', case when (select count(*) from public.recommendation_exposures x
        where not pg_temp.rec_live(x.entity_kind, x.entity_id)) = 0 then 'PASS' else 'FAIL' end);

  -- METRICS: the 4 seeded signals (3 deleted, 1 live) were rolled up before any delete.
  select coalesce(sum(events), 0) into v_metrics_after from public.recommendation_daily_metrics
   where day = current_date and surface = 'test';
  report := report || jsonb_build_object(
    'deleted signals were rolled into the metrics first',
    case when v_metrics_after - v_metrics_before = 4 then 'PASS' else 'FAIL (' || (v_metrics_after - v_metrics_before)::text || ')' end);

  -- A signal written after the last rollup, for a missing entity: rolled up, then purged —
  -- and the purge reports a watermark at or past it, which is the rule that protects it.
  select last_event_id into v_watermark_before from public.recommendation_metrics_state where id;
  insert into public.path_signal_events (user_id, event_type, entity_kind, entity_id, surface)
  values (v_user, 'entity_open', 'job', v_job, 'test') returning id into v_high_signal;
  v_purge := public.rec_purge_orphans(100);
  select coalesce(sum(events), 0) into v_metrics_after from public.recommendation_daily_metrics
   where day = current_date and surface = 'test';
  report := report || jsonb_build_object(
    'purge reports counts', case when v_purge ? 'events' and v_purge ? 'tags' and v_purge ? 'exposures' then 'PASS' else 'FAIL' end,
    'new signal was above the previous watermark', case when v_high_signal > v_watermark_before then 'PASS' else 'FAIL' end,
    'purge rolled up past the new signal before deleting it', case when (v_purge->>'watermark')::bigint >= v_high_signal
        and v_metrics_after - v_metrics_before = 5
        and not exists (select 1 from public.path_signal_events where id = v_high_signal) then 'PASS' else 'FAIL' end);

  -- GRANTS
  report := report || jsonb_build_object(
    'anon cannot execute rec_purge_orphans', case when has_function_privilege('anon', 'public.rec_purge_orphans(integer)', 'execute') then 'FAIL' else 'PASS' end,
    'authenticated cannot execute rec_purge_orphans', case when has_function_privilege('authenticated', 'public.rec_purge_orphans(integer)', 'execute') then 'FAIL' else 'PASS' end);

  raise exception 'REPORT %', report::text;
end
$t$;`;

const { text } = await query(SQL);
let message = text;
try { message = JSON.parse(text).message ?? text; } catch { /* not JSON */ }
const match = message.match(/REPORT (\{[^\n]*\})/);
if (!match) {
  console.error('rec_purge_orphans: SQL ERROR\n' + message.slice(0, 3000));
  process.exit(1);
}
const report = JSON.parse(match[1]);
let failed = 0;
for (const [name, outcome] of Object.entries(report).sort()) {
  if (!String(outcome).startsWith('PASS')) failed += 1;
  console.log(`${String(outcome).padEnd(32)} ${name}`);
}
console.log(failed === 0 ? '\nALL REC PURGE ORPHANS TESTS PASSED' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
