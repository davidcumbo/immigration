#!/usr/bin/env node
/**
 * The specialist exit guard — rehearsed against the REAL database, and leave no trace.
 *
 *   node supabase/tests/account_exit_guard_live.mjs
 *
 * account_exit_guard.sql proves the rule on the disposable database, on the production functions and stubs of the bookings tables.
 * This proves it on production's own schema, triggers, grants and data (AGENTS.md: rehearse inside a transaction that is rolled back):
 * the migration 20261106090000_account_exit_guard.sql is applied INSIDE the transaction (or, once it is live, the live objects are
 * under test), a synthetic specialist is given confirmed services through the real booking guards, and the REAL account_delete_self and
 * worker_manage_user are called — as the member, and as a real staff member — with the claims PostgREST would set. The hold is also
 * asked of every real profile, to prove the new function can never error on production data and to count who is held today.
 *
 * LOCAL ONLY: the Supabase management token is read inside this process from SUPABASE_ACCESS_TOKEN or the gitignored .mcp.json and is
 * never printed or written. How nothing can be kept: the whole rehearsal is ONE `do` block (one statement, so one atomic unit) that
 * ends by raising an exception, which rolls back the migration, the synthetic people and bookings, the deletions and the notifications
 * (and the pg_net requests their triggers queue) — the same device as payments_live_rollback.mjs, whose report parser this reuses.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseResults } from './payments_live_rollback.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
export const MIGRATION = resolve(REPO, 'supabase', 'migrations', '20261106090000_account_exit_guard.sql');
export const ROLLBACK = resolve(REPO, 'docs', 'runbooks', 'account-exit-guard-rollback.sql');
/** How many PASS lines a complete run prints: a rehearsal that skipped a section must not look like a green one. */
export const EXPECTED_PASSES = 19;

/** A file embedded as a dollar-quoted string: refuse a file that contains the tag, which would end the string early. */
function embed(tag, text) {
  if (text.includes(`$${tag}$`)) throw new Error(`the text contains the dollar-quote tag ${tag}`);
  return `$${tag}$${text}$${tag}$`;
}

export function exitGuardRehearsal(migration, rollback) {
  return String.raw`do $live$
declare
  msg text := '';
  r jsonb; n integer;
  v_s uuid := gen_random_uuid();   -- the specialist
  v_s2 uuid := gen_random_uuid();  -- a specialist whose bookings hold nothing
  v_k uuid := gen_random_uuid();   -- a customer who never leaves
  v_c uuid := gen_random_uuid();   -- a customer with a confirmed booking, who deletes the account
  v_x uuid;                        -- a real staff member
  v_biz uuid; v_biz2 uuid; v_svc uuid; v_svc2 uuid; v_id uuid;
  v_t timestamptz := date_trunc('minute', now());
  v_total integer; v_held integer; v_services integer;
  v_ids jsonb := '{}'::jsonb;
  rec record;
  v_before_delete text; v_before_manage text; v_injected boolean := false;
  v_ok integer := 0; v_refused integer := 0; v_err integer := 0; v_errs text := ''; v_ms numeric := 0; v_t0 timestamptz;
begin
  perform set_config('lock_timeout', '5s', true);
  perform set_config('statement_timeout', '120s', true);
  if to_regprocedure('public.account_delete_self()') is null or to_regprocedure('public.worker_manage_user(uuid, text, text, integer)') is null
     or to_regprocedure('public.booking_refuse(integer, text, text, text)') is null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (account_delete_self, worker_manage_user or booking_refuse does not exist)';
  end if;
  select p.id into v_x from public.profiles p where p.role = 'admin' order by p.created_at, p.id limit 1;
  if v_x is null then
    raise exception 'RESULTS%', E'\nFAIL setup_invalid (needs one real admin to act as the staff)';
  end if;

  -- 1. The migration, inside the transaction, unless it is live already. What the two functions read like BEFORE it (CR removed) is kept
  -- for the rollback check at the end.
  if to_regprocedure('public.account_exit_hold(uuid)') is null then
    select md5(replace(prosrc, E'\r', '')) into v_before_delete from pg_proc where oid = 'public.account_delete_self()'::regprocedure;
    select md5(replace(prosrc, E'\r', '')) into v_before_manage from pg_proc where oid = 'public.worker_manage_user(uuid, text, text, integer)'::regprocedure;
    v_injected := true;
    begin
      execute ${embed('live_migration', migration)};
      msg := msg || E'PASS the migration applies to the real schema (inside this transaction, rolled back at the end)\n';
    exception when others then
      raise exception 'RESULTS%', msg || E'FAIL the migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
    end;
  else
    msg := msg || E'PASS the migration is applied already: the live objects are under test\n';
  end if;

  -- A caller that acts as one person the way PostgREST does (claims, then the role), and says what came back: the answer, the refusal
  -- of the bookings feature (hint, HTTP status, message, details) or any other error.
  execute $f$
    create function pg_temp.call_as(p_uid uuid, p_expr text) returns jsonb language plpgsql as $g$
    declare r jsonb; d text;
    begin
      perform set_config('request.jwt.claim.sub', p_uid::text, true);
      perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      begin
        execute 'set local role authenticated';
        execute 'select ' || p_expr into r;
        execute 'reset role';
      exception when sqlstate 'PGRST' then
        execute 'reset role';
        get stacked diagnostics d = pg_exception_detail;
        r := jsonb_build_object('refused', true, 'hint', sqlerrm::jsonb ->> 'hint', 'status', (d::jsonb ->> 'status')::integer,
                                'message', sqlerrm::jsonb ->> 'message', 'details', (sqlerrm::jsonb ->> 'details')::jsonb);
      when others then
        execute 'reset role';
        r := jsonb_build_object('error', sqlstate || ' ' || sqlerrm);
      end;
      perform set_config('request.jwt.claim.sub', '', true);
      perform set_config('request.jwt.claims', '', true);
      return r;
    end $g$;
  $f$;

  -- 2. The hold asked of EVERY real profile: it must never error on production data. Who is held today is the information.
  select count(*), count(*) filter (where (public.account_exit_hold(p.id) ->> 'count')::integer > 0),
         coalesce(sum((public.account_exit_hold(p.id) ->> 'count')::integer), 0)
    into v_total, v_held, v_services from public.profiles p;
  msg := msg || E'PASS the hold answers for all ' || v_total || E' real profiles without error: ' || v_held || ' held today, ' || v_services || E' confirmed services still to perform\n';

  -- 2b. The FINAL account_delete_self (the native app's function with the guard in front) run for EVERY real account, as that member, each
  -- in its own sub-block that is undone before the next account (the changes of a deletion would otherwise change the next account's
  -- data). Everything is rolled back with the statement anyway. Expected: every account deleted except the ones the guard holds; no error.
  for rec in select p.id from public.profiles p order by p.created_at, p.id loop
    v_t0 := clock_timestamp();
    begin
      r := pg_temp.call_as(rec.id, 'public.account_delete_self()');
      if r ->> 'ok' = 'true' then
        v_ok := v_ok + 1;
      elsif r ->> 'hint' = 'confirmed_services' then
        v_refused := v_refused + 1;
      else
        v_err := v_err + 1;
        v_errs := v_errs || left(r::text, 200) || ' | ';
      end if;
      v_ms := greatest(v_ms, extract(milliseconds from clock_timestamp() - v_t0));
      raise exception 'undo this account' using errcode = 'P0001';
    exception when sqlstate 'P0001' then
      null;
    end;
  end loop;
  if v_err = 0 and v_refused = v_held and v_ok + v_refused = v_total then
    msg := msg || E'PASS the final account_delete_self ran for all ' || v_total || ' real accounts, each undone before the next: ' || v_ok || ' deleted, ' || v_refused
        || ' refused (held by confirmed services), 0 errors; the slowest took ' || round(v_ms) || E' ms\n';
  else
    msg := msg || E'FAIL the final account_delete_self on the real accounts: ' || v_ok || ' ok, ' || v_refused || ' refused (expected ' || v_held || '), ' || v_err || ' errors: ' || v_errs || E'\n';
  end if;

  -- 3. The grants production leaves behind (default privileges, the revokes of the migration).
  if not has_function_privilege('anon', 'public.account_exit_hold(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.account_exit_hold(uuid)', 'execute')
     and not has_function_privilege('service_role', 'public.account_exit_hold(uuid)', 'execute')
     and has_function_privilege('authenticated', 'public.account_exit_hold_self()', 'execute')
     and not has_function_privilege('anon', 'public.account_exit_hold_self()', 'execute')
     and has_function_privilege('authenticated', 'public.account_delete_self()', 'execute')
     and not has_function_privilege('anon', 'public.account_delete_self()', 'execute')
     and has_function_privilege('authenticated', 'public.worker_manage_user(uuid, text, text, integer)', 'execute')
     and not has_function_privilege('anon', 'public.worker_manage_user(uuid, text, text, integer)', 'execute') then
    msg := msg || E'PASS no client role executes the internal hold; only the signed in ask about themself; the two redefined functions keep their grants\n';
  else
    msg := msg || E'FAIL the grants are not as the migration states\n';
  end if;

  -- 4. The fixture: a specialist with seven kinds of booking, a specialist whose bookings hold nothing, two customers.
  begin
    insert into public.profiles (id, full_name) values
      (v_s, 'Exit Guard Specialist'), (v_s2, 'Exit Guard Free Specialist'), (v_k, 'Exit Guard Customer'), (v_c, 'Exit Guard Leaving Customer');
    insert into public.business_profiles (owner_id, name, business_name, status) values (v_s, 'Exit Guard Business', 'Exit Guard Business', 'active') returning id into v_biz;
    insert into public.business_profiles (owner_id, name, business_name, status) values (v_s2, 'Exit Guard Business Two', 'Exit Guard Business Two', 'active') returning id into v_biz2;
    insert into public.services (business_id, title, status) values (v_biz, 'Exit guard service', 'active') returning id into v_svc;
    insert into public.services (business_id, title, status) values (v_biz2, 'Exit guard service two', 'active') returning id into v_svc2;
    -- A booking is written on the trusted path as a request (born pending) and decided the way the owner decides it
    -- (pending -> approved -> completed). Every slot of a business is its own hour: pending and approved ones may not overlap.
    for rec in
      select * from jsonb_to_recordset(jsonb_build_array(
        jsonb_build_object('name', 'b1',   'biz', 'S',  'who', 'K', 'off', '1 day',     'final', 'approved'),
        jsonb_build_object('name', 'b2',   'biz', 'S',  'who', 'K', 'off', '4 days',    'final', 'approved'),
        jsonb_build_object('name', 'cb',   'biz', 'S',  'who', 'C', 'off', '6 days',    'final', 'approved'),
        jsonb_build_object('name', 'pend', 'biz', 'S',  'who', 'K', 'off', '2 days',    'final', 'pending'),
        jsonb_build_object('name', 'canc', 'biz', 'S',  'who', 'K', 'off', '3 days',    'final', 'cancelled'),
        jsonb_build_object('name', 'rej',  'biz', 'S',  'who', 'K', 'off', '3 days 3 hours', 'final', 'rejected'),
        jsonb_build_object('name', 'done', 'biz', 'S',  'who', 'K', 'off', '-3 days',   'final', 'completed'),
        jsonb_build_object('name', 'over', 'biz', 'S',  'who', 'K', 'off', '-3 hours',  'final', 'approved'),
        jsonb_build_object('name', 's2a',  'biz', 'S2', 'who', 'K', 'off', '1 day',     'final', 'pending'),
        jsonb_build_object('name', 's2b',  'biz', 'S2', 'who', 'K', 'off', '2 days',    'final', 'cancelled'),
        jsonb_build_object('name', 's2c',  'biz', 'S2', 'who', 'K', 'off', '-1 day',    'final', 'completed'),
        jsonb_build_object('name', 's2d',  'biz', 'S2', 'who', 'K', 'off', '-3 hours',  'final', 'approved')
      )) as x(name text, biz text, who text, off text, final text)
    loop
      insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, mode)
      values (case rec.who when 'C' then v_c else v_k end, case rec.biz when 'S' then v_biz else v_biz2 end, case rec.biz when 'S' then v_svc else v_svc2 end,
              'pending', v_t + rec.off::interval, v_t + rec.off::interval + interval '60 minutes', v_t + rec.off::interval + interval '60 minutes',
              'Europe/Lisbon', 60, 'standard')
      returning id into v_id;
      if rec.final in ('approved', 'completed') then update public.bookings set status = 'approved' where id = v_id; end if;
      if rec.final = 'completed' then update public.bookings set status = 'completed' where id = v_id; end if;
      if rec.final = 'cancelled' then update public.bookings set status = 'cancelled', cancelled_by = 'customer', cancelled_at = now() where id = v_id; end if;
      if rec.final = 'rejected' then update public.bookings set status = 'rejected' where id = v_id; end if;
      v_ids := v_ids || jsonb_build_object(rec.name, v_id);
    end loop;
  exception when others then
    raise exception 'RESULTS%', msg || E'FAIL the fixture could not be built on the real schema: ' || sqlstate || ' ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;

  -- 5. What holds and what does not, on the real bookings.
  if (public.account_exit_hold(v_s) ->> 'count')::integer = 3
     and (public.account_exit_hold(v_s) ->> 'until')::timestamptz = (select ends_at from public.bookings where id = (v_ids ->> 'cb')::uuid)
     and (public.account_exit_hold(v_s2) ->> 'count')::integer = 0 and public.account_exit_hold(v_s2) -> 'until' = 'null'::jsonb
     and (public.account_exit_hold(v_k) ->> 'count')::integer = 0
     and (public.account_exit_hold(v_c) ->> 'count')::integer = 0 then
    msg := msg || E'PASS three confirmed services hold the specialist until the LAST ends; pending, cancelled, rejected, completed and over hold nothing; customers hold nothing\n';
  else
    msg := msg || E'FAIL the hold is wrong: ' || public.account_exit_hold(v_s)::text || ' / ' || public.account_exit_hold(v_s2)::text || E'\n';
  end if;

  -- 6. The member cannot delete the account: refused as the bookings feature refuses, and nothing changes.
  r := pg_temp.call_as(v_s, 'public.account_delete_self()');
  if r ->> 'refused' = 'true' and r ->> 'hint' = 'confirmed_services' and (r ->> 'status')::integer = 409 and (r -> 'details' ->> 'count')::integer = 3 then
    msg := msg || E'PASS the specialist''s account_delete_self is refused: HTTP 409 confirmed_services, three services, with the date of the last\n';
  else
    msg := msg || E'FAIL the specialist was not refused as expected: ' || r::text || E'\n';
  end if;
  if not exists (select 1 from public.account_deletions where user_id = v_s)
     and (select full_name = 'Exit Guard Specialist' and status = 'active' from public.profiles where id = v_s)
     and (select owner_id = v_s from public.business_profiles where id = v_biz)
     and (select count(*) from public.bookings where business_id = v_biz) = 8
     and (select count(*) from public.bookings where business_id = v_biz and status = 'approved') = 4 then
    msg := msg || E'PASS nothing changed: no deletion recorded, the profile, the business owner and every booking are as they were\n';
  else
    msg := msg || E'FAIL the refused deletion changed something\n';
  end if;

  -- 7. The staff cannot deactivate or delete her either; banning stays free; a customer is managed as before.
  r := pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''deactivate'', ''exit guard rehearsal'', 1)', v_s));
  if r ->> 'refused' = 'true' and r ->> 'hint' = 'confirmed_services' and (r ->> 'status')::integer = 409
     and r ->> 'message' like 'Este especialista tem serviços confirmados por realizar; o último termina em % UTC. %'
     and (select status = 'active' and deactivated_until is null from public.profiles where id = v_s) then
    msg := msg || E'PASS the staff''s deactivate is refused (409 confirmed_services, the console told in Portuguese) and the specialist stays active\n';
  else
    msg := msg || E'FAIL the staff''s deactivate was not refused as expected: ' || r::text || E'\n';
  end if;
  r := pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''delete'', ''exit guard rehearsal'', 1)', v_s));
  if r ->> 'refused' = 'true' and r ->> 'hint' = 'confirmed_services' and exists (select 1 from public.profiles where id = v_s) then
    msg := msg || E'PASS the staff''s delete is refused and the profile is still there\n';
  else
    msg := msg || E'FAIL the staff''s delete was not refused as expected: ' || r::text || E'\n';
  end if;
  r := pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''ban'', ''exit guard rehearsal'', 1)', v_s));
  n := (select count(*) from public.profiles where id = v_s and status = 'banned');
  r := r || jsonb_build_object('banned', n);
  perform pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''activate'', null, null)', v_s));
  if r ->> 'ok' = 'true' and (r ->> 'banned')::integer = 1 and (select status = 'active' from public.profiles where id = v_s) then
    msg := msg || E'PASS banning (and activating) stays possible for the staff: the emergency tool\n';
  else
    msg := msg || E'FAIL ban/activate did not work as before: ' || r::text || E'\n';
  end if;
  r := pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''deactivate'', ''exit guard rehearsal'', 1)', v_k));
  n := (select count(*) from public.profiles where id = v_k and status = 'deactivated');
  perform pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''activate'', null, null)', v_k));
  if r ->> 'ok' = 'true' and n = 1 and (select status = 'active' from public.profiles where id = v_k) then
    msg := msg || E'PASS a member who owns no business is deactivated and activated as before\n';
  else
    msg := msg || E'FAIL a customer could not be deactivated as before: ' || r::text || E'\n';
  end if;

  -- 8. A customer with a confirmed booking can delete the account; the hold of the specialist follows the data.
  r := pg_temp.call_as(v_c, 'public.account_delete_self()');
  if r ->> 'ok' = 'true' and exists (select 1 from public.account_deletions where user_id = v_c)
     and (public.account_exit_hold(v_s) ->> 'count')::integer = 2
     and (public.account_exit_hold(v_s) ->> 'until')::timestamptz = (select ends_at from public.bookings where id = (v_ids ->> 'b2')::uuid) then
    msg := msg || E'PASS a customer with a confirmed booking deletes the account; the specialist is then held for two services, until the last of them\n';
  else
    msg := msg || E'FAIL the customer''s deletion: ' || r::text || E'\n';
  end if;

  -- 9. The confirmed services end (here: the specialist cancels both, the way housekeeping would complete them): the hold is gone.
  update public.bookings set status = 'cancelled', cancelled_by = 'specialist', cancelled_at = now()
   where id in ((v_ids ->> 'b1')::uuid, (v_ids ->> 'b2')::uuid);
  if (public.account_exit_hold(v_s) ->> 'count')::integer = 0 and public.account_exit_hold(v_s) -> 'until' = 'null'::jsonb then
    msg := msg || E'PASS with no confirmed service left the hold is gone\n';
  else
    msg := msg || E'FAIL the hold did not go: ' || public.account_exit_hold(v_s)::text || E'\n';
  end if;
  r := pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''deactivate'', ''exit guard rehearsal'', 1)', v_s));
  n := (select count(*) from public.profiles where id = v_s and status = 'deactivated');
  perform pg_temp.call_as(v_x, format('public.worker_manage_user(%L, ''activate'', null, null)', v_s));
  if r ->> 'ok' = 'true' and n = 1 then
    msg := msg || E'PASS and the staff can then deactivate her\n';
  else
    msg := msg || E'FAIL the staff could not deactivate her after the hold: ' || r::text || E'\n';
  end if;

  -- 10. The member deletes the account now: the real function, anonymised, recorded; a second call answers at once.
  r := pg_temp.call_as(v_s, 'public.account_delete_self()');
  if r ->> 'ok' = 'true' and r ->> 'refused' is null and exists (select 1 from public.account_deletions where user_id = v_s)
     and (select lower(full_name) = 'conta eliminada' and status = 'deactivated' from public.profiles where id = v_s) then
    msg := msg || E'PASS and the specialist can then delete the account: recorded, anonymised\n';
  else
    msg := msg || E'FAIL the specialist''s deletion after the hold: ' || r::text || E'\n';
  end if;
  if pg_temp.call_as(v_s, 'public.account_delete_self()') ->> 'already' = 'true' then
    msg := msg || E'PASS a second call answers at once\n';
  else
    msg := msg || E'FAIL the second call did not answer already\n';
  end if;

  -- 11. A specialist whose bookings hold nothing deletes at once; the bystander is untouched.
  r := pg_temp.call_as(v_s2, 'public.account_delete_self()');
  if r ->> 'ok' = 'true' and exists (select 1 from public.account_deletions where user_id = v_s2) then
    msg := msg || E'PASS a specialist with nothing confirmed ahead deletes at once\n';
  else
    msg := msg || E'FAIL the free specialist''s deletion: ' || r::text || E'\n';
  end if;
  if (select full_name = 'Exit Guard Customer' and status = 'active' from public.profiles where id = v_k) and not exists (select 1 from public.account_deletions where user_id = v_k) then
    msg := msg || E'PASS the bystander customer is untouched\n';
  else
    msg := msg || E'FAIL the bystander changed\n';
  end if;

  -- 12. The way back, rehearsed: the rollback SQL is executed here, in this same transaction, and the two functions must read exactly as they did
  -- before the migration, the two new ones must be gone and the grants must be what they were. (Skipped, and said so, when the migration is live.)
  if not v_injected then
    msg := msg || E'PASS the rollback is not rehearsed here: the migration is live already (rehearse it before applying)\n';
  else
    begin
      execute ${embed('live_rollback', rollback)};
      if md5(replace((select prosrc from pg_proc where oid = 'public.account_delete_self()'::regprocedure), E'\r', '')) = v_before_delete
         and md5(replace((select prosrc from pg_proc where oid = 'public.worker_manage_user(uuid, text, text, integer)'::regprocedure), E'\r', '')) = v_before_manage
         and to_regprocedure('public.account_exit_hold(uuid)') is null and to_regprocedure('public.account_exit_hold_self()') is null
         and has_function_privilege('authenticated', 'public.account_delete_self()', 'execute') and not has_function_privilege('anon', 'public.account_delete_self()', 'execute')
         and has_function_privilege('authenticated', 'public.worker_manage_user(uuid, text, text, integer)', 'execute')
         and not has_function_privilege('anon', 'public.worker_manage_user(uuid, text, text, integer)', 'execute') then
        msg := msg || E'PASS the rollback SQL puts both functions back exactly as they were and removes the two new ones, grants unchanged\n';
      else
        msg := msg || E'FAIL after the rollback the functions do not read like the originals (or a new function is still there)\n';
      end if;
    exception when others then
      msg := msg || E'FAIL the rollback SQL did not run: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
    end;
  end if;

  raise exception 'RESULTS%', E'\n' || msg;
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
    console.error('usage: node supabase/tests/account_exit_guard_live.mjs');
    process.exit(2);
  }
  const token = accessToken();
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: exitGuardRehearsal(readFileSync(MIGRATION, 'utf8'), readFileSync(ROLLBACK, 'utf8')) }),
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
