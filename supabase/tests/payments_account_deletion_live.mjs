#!/usr/bin/env node
/**
 * Card payments x deleting the account — rehearsed against the REAL database, and leave no trace.
 *
 *   node supabase/tests/payments_account_deletion_live.mjs     # BEFORE the core migration is live
 *
 * payments_account_deletion.sql proves the same on the disposable database, with the production function and a shim of the
 * schema. This proves it on production's own catalog, guards and data (AGENTS.md: rehearse inside a transaction that is rolled
 * back): the core migration is applied INSIDE the transaction, a real member is given a card plan, a paid pack and an open
 * payment page as fixtures, the member's own `account_delete_self()` (20261105140000, already live) is called as that member,
 * and the money events that would arrive afterwards are applied. LOCAL ONLY: the Supabase management token is read inside this
 * process from SUPABASE_ACCESS_TOKEN or the gitignored .mcp.json and is never printed or written.
 *
 * How nothing can be kept: the whole rehearsal is ONE `do` block (one statement, so one atomic unit) that ends by raising an
 * exception, which rolls back the migration, the fixtures, the deletion and everything the probes wrote — the same device as
 * payments_live_rollback.mjs, whose report parser this reuses. A notification inserted for an admin is rolled back with the rest,
 * and so is the pg_net request the push trigger would queue for it.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MIGRATION as GUARD_MIGRATION } from './account_exit_guard_live.mjs';
import { CORE_MIGRATION, parseResults } from './payments_live_rollback.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
/** How many PASS lines a complete run prints: a rehearsal that skipped a section must not look like a green one. */
export const EXPECTED_PASSES = 7;

/** A file embedded as a dollar-quoted string: refuse a file that contains the tag, which would end the string early. */
function embed(tag, text) {
  if (text.includes(`$${tag}$`)) throw new Error(`the text contains the dollar-quote tag ${tag}`);
  return `$${tag}$${text}$${tag}$`;
}

/**
 * `guard` is the specialist exit guard (20261106090000), which redefines account_delete_self: it is applied inside the transaction
 * first (unless it is live), so the function under test is the FINAL one — the guard in front of the native app's deletion.
 */
export function deletionRehearsal(migration, guard) {
  return String.raw`do $live$
declare
  msg text := '';
  v_m uuid; v_b uuid; v_plan uuid; v_pack uuid;
  r jsonb; n integer; v_credits integer;
  v_sub text := 'sub_live' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 14);
  ck_plan uuid := gen_random_uuid(); ck_pack uuid := gen_random_uuid(); ck_open uuid := gen_random_uuid(); ck_b uuid := gen_random_uuid();
  v_admins integer;
begin
  perform set_config('lock_timeout', '5s', true);
  perform set_config('statement_timeout', '120s', true);
  if to_regclass('public.payment_settings') is not null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (payment_settings exists: the migration is applied already)';
  end if;
  if to_regprocedure('public.account_delete_self()') is null then
    raise exception 'RESULTS%', E'\nFAIL not_rehearsable (account_delete_self does not exist: the native app migrations are not live)';
  end if;

  -- The specialist exit guard first (it redefines account_delete_self): the deletion below is the final function.
  if to_regprocedure('public.account_exit_hold(uuid)') is null then
    begin
      execute ${embed('live_guard', guard)};
    exception when others then
      raise exception 'RESULTS%', E'FAIL the exit guard migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
    end;
  end if;

  -- Two real members who hold nothing yet: M is deleted, B is the bystander. One paid plan, one pack. Neither is a specialist held by
  -- confirmed services (that member would be refused, correctly: account_exit_guard_live.mjs proves it).
  select p.id into v_m from public.profiles p
   where coalesce(p.role, 'user') <> 'admin'
     and not exists (select 1 from public.ai_subscriptions s where s.user_id = p.id and s.status = 'active')
     and not exists (select 1 from public.account_deletions d where d.user_id = p.id)
     and (public.account_exit_hold(p.id) ->> 'count')::integer = 0
   order by p.created_at desc, p.id limit 1;
  select p.id into v_b from public.profiles p
   where coalesce(p.role, 'user') <> 'admin' and p.id <> v_m
     and not exists (select 1 from public.account_deletions d where d.user_id = p.id)
     and (public.account_exit_hold(p.id) ->> 'count')::integer = 0
   order by p.created_at desc, p.id limit 1;
  select pl.id into v_plan from public.ai_plans pl where pl.is_active and not pl.is_default and pl.price_amount > 0 order by pl.price_amount, pl.id limit 1;
  select pk.id, pk.credits_amount into v_pack, v_credits from public.ai_credit_packages pk where pk.is_active order by pk.credits_amount, pk.id limit 1;
  select count(*) into v_admins from public.profiles a where a.role = 'admin';
  if v_m is null or v_b is null or v_plan is null or v_pack is null or v_admins = 0 then
    raise exception 'RESULTS%', E'\nFAIL setup_invalid (needs two ordinary members, one active paid plan, one active pack and an admin)';
  end if;

  begin
    execute ${embed('live_migration', migration)};
    msg := msg || E'PASS the migration applies to the real schema\n';
  exception when others then
    raise exception 'RESULTS%', msg || E'FAIL the migration did not apply: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;

  -- Fixtures for M: a card plan that is running (its paid checkout), a paid pack with its purchase, and a payment page left open.
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status, provider_session_id, opened_at, completed_at, provider_subscription_id)
  values (ck_plan, 'ai_plan', true, v_m, v_plan, 1499, 'usd', '{}'::jsonb, 'completed', 'cs_' || replace(ck_plan::text, '-', ''), now(), now(), v_sub);
  insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id)
  values (v_m, v_plan, 'active', now() + interval '20 days', 'card', v_sub);
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status, provider_session_id, opened_at, completed_at)
  values (ck_pack, 'credit_pack', true, v_m, v_pack, 300, 'usd', jsonb_build_object('credits', v_credits), 'completed', 'cs_' || replace(ck_pack::text, '-', ''), now(), now());
  insert into public.ai_credit_purchases (user_id, package_id, credits_amount, amount_cents, currency, status, checkout_id, provider_session_id)
  values (v_m, v_pack, v_credits, 300, 'usd', 'completed', ck_pack, 'cs_' || replace(ck_pack::text, '-', ''));
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status, provider_session_id, checkout_url, opened_at)
  values (ck_open, 'credit_pack', true, v_m, v_pack, 300, 'usd', jsonb_build_object('credits', v_credits), 'open', 'cs_' || replace(ck_open::text, '-', ''),
          'https://pay.example/c/' || ck_open::text, now());
  insert into public.payment_checkouts (id, purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot, status, provider_session_id, opened_at, completed_at)
  values (ck_b, 'credit_pack', true, v_b, v_pack, 300, 'usd', jsonb_build_object('credits', v_credits), 'completed', 'cs_' || replace(ck_b::text, '-', ''), now(), now());

  -- M deletes the account: the real function, as the signed-in member.
  perform set_config('request.jwt.claim.sub', v_m::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_m, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin
    set local role authenticated;
    r := public.account_delete_self();
  exception when others then
    r := jsonb_build_object('error', sqlerrm);
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  if r ->> 'ok' = 'true' then
    msg := msg || E'PASS account_delete_self answers ok for a member who holds a card plan, a paid pack and an open page (kept ' || coalesce(r ->> 'kept', '?') || E')\n';
  else
    msg := msg || E'FAIL account_delete_self did not answer ok: ' || r::text || E'\n';
  end if;

  select count(*) into n from public.payment_tasks where provider_subscription_id = v_sub and status = 'pending' and kind = 'cancel_subscription' and reason = 'row_deleted' and not at_period_end;
  if not exists (select 1 from public.ai_subscriptions where user_id = v_m) and n = 1
     and (select count(*) from public.payment_tasks where provider_subscription_id = v_sub) = 1 then
    msg := msg || E'PASS the card subscription is gone and exactly one immediate cancel is queued for it\n';
  else
    msg := msg || E'FAIL the subscription or its cancel is wrong (cancels queued: ' || n || E')\n';
  end if;

  if (select count(*) = 3 and bool_and(user_id is null) from public.payment_checkouts where id in (ck_plan, ck_pack, ck_open))
     and (select status = 'completed' and amount_minor = 1499 and provider_subscription_id = v_sub from public.payment_checkouts where id = ck_plan)
     and (select status = 'open' from public.payment_checkouts where id = ck_open)
     and (select user_id = v_b from public.payment_checkouts where id = ck_b) then
    msg := msg || E'PASS the payment records stay without the link to the person; the bystander keeps hers\n';
  else
    msg := msg || E'FAIL the payment records after the deletion are not as expected\n';
  end if;

  -- Money that arrives afterwards. The open page is paid:
  begin
    set local role service_role;
    r := public.payment_apply_session('cs_' || replace(ck_open::text, '-', ''), 'paid', 'complete', 300, 'usd', true, null, null, null, null, null);
  exception when others then
    r := jsonb_build_object('error', sqlerrm);
  end;
  reset role;
  if r ->> 'review_reason' = 'user_gone' and not exists (select 1 from public.ai_credit_purchases where checkout_id = ck_open)
     and not exists (select 1 from public.ai_credit_wallets where id = v_m)
     and (select count(*) from public.notifications where dedupe_key like 'payment:review:' || ck_open::text || ':%') = v_admins then
    msg := msg || E'PASS a payment that arrives after the deletion goes to review (user_gone), credits nothing and rings each admin once\n';
  else
    msg := msg || E'FAIL a payment after the deletion was not a clean review: ' || r::text || E'\n';
  end if;

  -- The subscription renews at HandyPay, then HandyPay says it ended:
  begin
    set local role service_role;
    r := public.payment_apply_subscription(v_sub, 'active', now(), now() + interval '30 days', false, 1499, 'usd', 1, true);
    n := (select count(*) from public.payment_tasks where provider_subscription_id = v_sub and status = 'pending');
    if r ->> 'review_reason' = 'user_gone' and n = 1
       and public.payment_apply_subscription(v_sub, 'canceled', now() - interval '10 days', now(), false, 1499, 'usd', 1, true) ->> 'result' = 'ended'
       and not exists (select 1 from public.ai_subscriptions where user_id = v_m) then
      msg := msg || E'PASS a renewal for the deleted member is a review with a reason, the cancel stays one, and "ended" is simply done\n';
    else
      msg := msg || E'FAIL the renewal after the deletion: ' || r::text || E' (cancels ' || n || E')\n';
    end if;
  exception when others then
    msg := msg || E'FAIL the renewal after the deletion raised: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;
  reset role;

  -- A refund and a dispute reported for the paid pack:
  begin
    set local role service_role;
    if public.payment_flag_reversal(ck_pack, 'refund', 're_liveprobe001') ->> 'result' = 'flagged'
       and public.payment_flag_reversal(ck_pack, 'dispute_opened', 'dp_liveprobe001') ->> 'result' = 'held' then
      msg := msg || E'PASS a refund and a dispute reported for the deleted member''s payment are flagged without error\n';
    else
      msg := msg || E'FAIL the refund or dispute flags did not answer flagged / held\n';
    end if;
  exception when others then
    msg := msg || E'FAIL the refund or dispute flag raised: ' || replace(sqlerrm, E'\n', ' | ') || E'\n';
  end;
  reset role;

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
    console.error('usage: node supabase/tests/payments_account_deletion_live.mjs');
    process.exit(2);
  }
  const token = accessToken();
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: deletionRehearsal(readFileSync(CORE_MIGRATION, 'utf8'), readFileSync(GUARD_MIGRATION, 'utf8')) }),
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
