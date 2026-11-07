#!/usr/bin/env node
/**
 * Member data integrity and privacy — rehearsed against the REAL database, leaving no trace.
 *
 *   node supabase/tests/member_integrity_live.mjs
 *
 * 20261107190500_member_integrity_and_privacy.sql ends with its own self-check (the grants, policies and function bodies
 * it promises). This proves the behaviour on production's own schema, triggers and grants (AGENTS.md: rehearse inside a
 * transaction that is rolled back): the migration is applied INSIDE the transaction (or, once it is live, the live objects
 * are under test), three synthetic members are created, and they act with the claims PostgREST would set:
 *   - a member's own post and profile keep their counters whatever the member writes;
 *   - another member's gender and date of birth are not readable, the member's own still are;
 *   - users_are_blocked answers the two people concerned only, and a blocked viewer gets an empty follow list;
 *   - a member cannot write into another member's Support chat, and still reaches support;
 *   - one viewer adds one reaction to a story, however often they ask.
 *
 * LOCAL ONLY: the Supabase management token is read inside this process from SUPABASE_ACCESS_TOKEN or the gitignored
 * .mcp.json and is never printed or written. How nothing can be kept: the whole rehearsal is ONE `do` block (one statement,
 * so one atomic unit) that ends by raising an exception, which rolls back the migration, the synthetic members and
 * everything they wrote — the device of payments_live_rollback.mjs, whose report parser this reuses.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseResults } from './payments_live_rollback.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
export const MIGRATION = resolve(REPO, 'supabase', 'migrations', '20261107190500_member_integrity_and_privacy.sql');
/** How many PASS lines a complete run prints: a rehearsal that skipped a section must not look like a green one. */
export const EXPECTED_PASSES = 11;

/** A file embedded as a dollar-quoted string: refuse a file that contains the tag, which would end the string early. */
function embed(tag, text) {
  if (text.includes(`$${tag}$`)) throw new Error(`the text contains the dollar-quote tag ${tag}`);
  return `$${tag}$${text}$${tag}$`;
}

export function memberIntegrityRehearsal(migration) {
  return String.raw`do $live$
declare
  msg text := '';
  r jsonb; r2 jsonb;
  v_a uuid := gen_random_uuid();   -- the author: blocks B
  v_b uuid := gen_random_uuid();   -- blocked by A
  v_c uuid := gen_random_uuid();   -- a third member, who accompanies A
  v_post uuid; v_story uuid; v_support uuid;
  v_companions integer; v_visas integer; v_reactions integer;
begin
  perform set_config('lock_timeout', '5s', true);
  perform set_config('statement_timeout', '120s', true);

  -- 1. The migration, inside the transaction, unless it is live already (its own self-check runs at its end).
  if to_regprocedure('public.business_record_creation_network(uuid,uuid,text,text)') is null then
    begin
      execute ${embed('live_migration', migration)};
      msg := msg || E'PASS the migration applies to the real schema and its self-check holds (inside this transaction, rolled back at the end)\n';
    exception when others then
      raise exception 'RESULTS%', msg || E'FAIL the migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
    end;
  else
    msg := msg || E'PASS the migration is applied already: the live objects are under test\n';
  end if;

  -- One person acting the way PostgREST does (claims, then the role): the statement's single jsonb answer, or the error.
  execute $f$
    create function pg_temp.call_as(p_uid uuid, p_sql text) returns jsonb language plpgsql as $g$
    declare r jsonb;
    begin
      perform set_config('request.jwt.claim.sub', p_uid::text, true);
      perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        execute 'set local role authenticated';
        execute p_sql into r;
        execute 'reset role';
      exception when others then
        execute 'reset role';
        r := jsonb_build_object('error', sqlstate, 'message', sqlerrm);
      end;
      perform set_config('request.jwt.claim.sub', '', true);
      perform set_config('request.jwt.claims', '', true);
      return r;
    end $g$;
  $f$;

  -- 2. The fixture, written by the trusted path.
  begin
    -- admin_user_messages.sender_id / receiver_id reference auth.users, so the members are real accounts
    -- (inside this transaction only); on_auth_user_created may already have written their profile rows.
    insert into auth.users (id, email) values
      (v_a, 'member-integrity-a-' || left(v_a::text, 8) || '@member-integrity.invalid'),
      (v_b, 'member-integrity-b-' || left(v_b::text, 8) || '@member-integrity.invalid'),
      (v_c, 'member-integrity-c-' || left(v_c::text, 8) || '@member-integrity.invalid');
    insert into public.profiles (id, full_name, gender, birth_date) values
      (v_a, 'Member Integrity A', 'feminino', date '1990-05-01'),
      (v_b, 'Member Integrity B', 'masculino', date '1991-06-02'),
      (v_c, 'Member Integrity C', null, null)
    on conflict (id) do update
      set full_name = excluded.full_name, gender = excluded.gender, birth_date = excluded.birth_date;
    insert into public.user_blocks (blocker_id, blocked_id, kind) values (v_a, v_b, 'block');
    insert into public.user_follows (follower_id, followed_id) values (v_c, v_a);
    insert into public.turismo_posts (user_id, media_url, media_type, status, expires_at)
    values (v_c, 'https://example.invalid/member-integrity.jpg', 'image', 'ready', now() + interval '1 day')
    returning id into v_story;
    v_support := public.support_contact_id();
  exception when others then
    raise exception 'RESULTS%', msg || E'FAIL setup_invalid: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;
  if v_support is null then
    raise exception 'RESULTS%', msg || E'FAIL setup_invalid (support_contact_id() names nobody)\n';
  end if;

  -- 3. A member's own post: the counters are the database's, on INSERT and on UPDATE; the content is the member's.
  r := pg_temp.call_as(v_a, $q$insert into public.posts (author_id, content, likes_count, comments_count, reposts_count)
                               values (auth.uid(), 'member integrity rehearsal', 100000, 5000, 70)
                               returning jsonb_build_object('id', id, 'likes', likes_count, 'comments', comments_count, 'reposts', reposts_count)$q$);
  if r ? 'id' and (r ->> 'likes')::integer = 0 and (r ->> 'comments')::integer = 0 and (r ->> 'reposts')::integer = 0 then
    v_post := (r ->> 'id')::uuid;
    msg := msg || E'PASS a member''s new post is stored with zero counters whatever the member sent\n';
  else
    msg := msg || E'FAIL a member''s new post: ' || coalesce(r::text, 'null') || E'\n';
  end if;
  if v_post is not null then
    r := pg_temp.call_as(v_a, format($q$update public.posts set likes_count = 99999, content = 'member integrity rehearsal, edited'
                                       where id = %L returning jsonb_build_object('likes', likes_count, 'content', content)$q$, v_post));
    if (r ->> 'likes')::integer = 0 and r ->> 'content' = 'member integrity rehearsal, edited' then
      msg := msg || E'PASS editing one''s post keeps the counters and saves the edit\n';
    else
      msg := msg || E'FAIL editing one''s post: ' || coalesce(r::text, 'null') || E'\n';
    end if;
  else
    msg := msg || E'FAIL editing one''s post: no post to edit\n';
  end if;

  -- 4. The member's own profile edit still saves; the followers and visas counters do not move.
  select companions_count, community_visas into v_companions, v_visas from public.profiles where id = v_a;
  r := pg_temp.call_as(v_a, $q$update public.profiles set companions_count = 250000, community_visas = 999, bio = 'member integrity bio'
                               where id = auth.uid() returning jsonb_build_object('companions', companions_count, 'visas', community_visas, 'bio', bio)$q$);
  if (r ->> 'companions')::integer is not distinct from v_companions and (r ->> 'visas')::integer is not distinct from v_visas
     and r ->> 'bio' = 'member integrity bio' then
    msg := msg || E'PASS the own profile edit saves; companions_count and community_visas keep the database''s values\n';
  else
    msg := msg || E'FAIL the own profile edit: ' || coalesce(r::text, 'null') || ' (expected companions ' || coalesce(v_companions::text, 'null') || ', visas ' || coalesce(v_visas::text, 'null') || E')\n';
  end if;

  -- 5. Gender and date of birth: the member's own, nobody else's.
  r := pg_temp.call_as(v_c, format($q$select public.get_profile_by_id(%L)$q$, v_a));
  r2 := pg_temp.call_as(v_a, format($q$select public.get_profile_by_id(%L)$q$, v_a));
  if r ->> 'full_name' = 'Member Integrity A' and r -> 'gender' = 'null'::jsonb and r -> 'birth_date' = 'null'::jsonb
     and r2 ->> 'gender' = 'feminino' and r2 ->> 'birth_date' = '1990-05-01' then
    msg := msg || E'PASS get_profile_by_id gives gender and birth date to the member only\n';
  else
    msg := msg || E'FAIL get_profile_by_id: other ' || coalesce(r::text, 'null') || ' own ' || coalesce(r2::text, 'null') || E'\n';
  end if;
  r := pg_temp.call_as(v_c, format($q$select jsonb_build_object('b', birth_date) from public.profiles where id = %L$q$, v_a));
  if r ->> 'error' = '42501' and not has_column_privilege('authenticated', 'public.profiles', 'gender', 'select') then
    msg := msg || E'PASS profiles.birth_date and profiles.gender are not readable by members\n';
  else
    msg := msg || E'FAIL a member read another''s birth date directly: ' || coalesce(r::text, 'null') || E'\n';
  end if;

  -- 6. Blocks belong to the two people concerned; a blocked viewer sees no follow list.
  r := pg_temp.call_as(v_c, format($q$select coalesce(to_jsonb(public.users_are_blocked(%L, %L)), 'null'::jsonb)$q$, v_a, v_b));
  r2 := pg_temp.call_as(v_a, format($q$select coalesce(to_jsonb(public.users_are_blocked(%L, %L)), 'null'::jsonb)$q$, v_a, v_b));
  if r = 'null'::jsonb and r2 = 'true'::jsonb then
    msg := msg || E'PASS users_are_blocked answers the two parties (true) and nobody else (null)\n';
  else
    msg := msg || E'FAIL users_are_blocked: third party ' || coalesce(r::text, 'sql null') || ', party ' || coalesce(r2::text, 'sql null') || E'\n';
  end if;
  r := pg_temp.call_as(v_b, format($q$select public.list_companions(%L, 40, 0)$q$, v_a));
  r2 := pg_temp.call_as(v_c, format($q$select public.list_companions(%L, 40, 0)$q$, v_a));
  if r = '[]'::jsonb and jsonb_typeof(r2) = 'array' and jsonb_array_length(r2) >= 1 then
    msg := msg || E'PASS a blocked viewer gets an empty follow list; another member still sees it\n';
  else
    msg := msg || E'FAIL list_companions: blocked ' || coalesce(r::text, 'null') || ', other ' || left(coalesce(r2::text, 'null'), 200) || E'\n';
  end if;

  -- 7. The Support chat: never into another member's thread; support is still reached.
  r := pg_temp.call_as(v_a, format($q$insert into public.admin_user_messages (sender_id, receiver_id, message)
                                     values (auth.uid(), %L, 'member integrity rehearsal') returning jsonb_build_object('id', id)$q$, v_c));
  r2 := pg_temp.call_as(v_a, format($q$insert into public.admin_user_messages (sender_id, receiver_id, message)
                                      values (auth.uid(), %L, 'member integrity rehearsal') returning jsonb_build_object('id', id)$q$, v_support));
  if r ->> 'error' = '42501' and r2 ? 'id' then
    msg := msg || E'PASS a member reaches support and cannot write into another member''s Support chat\n';
  else
    msg := msg || E'FAIL the Support chat: to a member ' || coalesce(r::text, 'null') || ', to support ' || coalesce(r2::text, 'null') || E'\n';
  end if;

  -- 8. One reaction per viewer per story.
  r := pg_temp.call_as(v_a, format($q$select to_jsonb(1) from public.increment_turismo_reactions(%L)$q$, v_story));
  r := pg_temp.call_as(v_a, format($q$select to_jsonb(1) from public.increment_turismo_reactions(%L)$q$, v_story));
  r := pg_temp.call_as(v_a, format($q$select to_jsonb(1) from public.increment_turismo_reactions(%L)$q$, v_story));
  select reactions_count into v_reactions from public.turismo_posts where id = v_story;
  if v_reactions = 1 and not (r ? 'error') then
    msg := msg || E'PASS three reactions by one viewer count once\n';
  else
    msg := msg || E'FAIL story reactions: ' || coalesce(v_reactions::text, 'null') || ' after three calls, last answer ' || coalesce(r::text, 'null') || E'\n';
  end if;

  -- 9. The rankers are reached only through the throttled wrappers.
  if not has_function_privilege('authenticated', 'public.rec_surface_people(integer,integer)', 'execute')
     and not has_function_privilege('anon', 'public.rec_surface_people(integer,integer)', 'execute') then
    msg := msg || E'PASS rec_surface_people is no longer callable by members directly\n';
  else
    msg := msg || E'FAIL rec_surface_people is still callable by members\n';
  end if;

  raise exception 'RESULTS%', E'\n' || coalesce(msg, E'FAIL the report itself was lost (a NULL in a message)\n');
end
$live$;`;
}

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(resolve(REPO, '.mcp.json'), 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}

async function main() {
  if (process.argv.length > 2) {
    console.error('usage: node supabase/tests/member_integrity_live.mjs');
    process.exit(2);
  }
  const token = accessToken();
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: memberIntegrityRehearsal(readFileSync(MIGRATION, 'utf8')) }),
  });
  const text = await res.text();
  const lines = parseResults(res.status, text);
  if (lines === null) {
    // The block must end by raising RESULTS. Anything else means it did not run as written: print the server's words.
    console.error(`Unexpected answer (HTTP ${res.status}); the rehearsal ends by raising RESULTS, so nothing was kept:`);
    console.error(text.slice(0, 4000));
    process.exit(2);
  }
  for (const line of lines) console.log(line);
  const failed = lines.filter((line) => !line.startsWith('PASS'));
  const passed = lines.length - failed.length;
  console.log(`\n${passed} passed, ${failed.length} failed (expected ${EXPECTED_PASSES} passes). The transaction was rolled back.`);
  process.exit(failed.length === 0 && passed === EXPECTED_PASSES ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
