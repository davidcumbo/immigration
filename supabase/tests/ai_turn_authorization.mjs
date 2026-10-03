#!/usr/bin/env node
/**
 * Token-metered AI turns — money and authorization tests.
 *
 *   node supabase/tests/ai_turn_authorization.mjs
 *
 * The boundary under test only exists in Postgres (SECURITY DEFINER RPCs, grants, RLS, the
 * ledger's unique refund index), so this runs against the live database — and writes
 * nothing: every scenario runs inside ONE `do` block that ends by raising an exception, which
 * rolls back the seeds and everything the scenarios wrote. The accumulated report travels back
 * inside that exception's message (the Management API only returns the last statement's
 * result, so a select-then-rollback would lose it).
 *
 * Groups:
 *   MONEY      — reserve, settle (never above the reservation), release, idempotency, the
 *                plan allowance and the credit wallet both returned to the exact cent.
 *   EXPIRY     — an abandoned reservation is settled at the reserved amount, lazily.
 *   ISOLATION  — another user can neither settle nor release your reservation.
 *   VALIDATION — unknown model/feature, oversized and negative estimates, no session.
 *   PRIVILEGES — internal helpers and the new tables are unreachable to API roles; non-staff
 *                cannot touch prices or settings.
 *
 * Not covered here, by construction: two concurrent ai_begin_turn calls. One transaction
 * cannot race itself. They take the same row locks, in the same order, as consume_ai_usage
 * (subscription → session → week → wallet), and the Durable Object serialises a user's turns
 * before they reach the database at all.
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
  return { ok: res.ok, status: res.status, text: await res.text() };
}

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function discoverActors() {
  // Two different ordinary users (no active plan, no pending compliance demand, not admin),
  // and the paid plan used for the plan-allowance scenario.
  const eligible = `
    from public.profiles p
    join public.ai_credit_wallets w on w.id = p.id
    where not exists (select 1 from public.ai_subscriptions s where s.user_id = p.id and s.status = 'active')
      and not exists (select 1 from public.compliance_demands c where c.user_id = p.id and c.status = 'pending')
      and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')`;
  const res = await query(`
    select
      (select p.id ${eligible} order by p.id limit 1) as user_a,
      (select p.id ${eligible} order by p.id offset 1 limit 1) as user_b,
      (select id from public.ai_plans where is_active and not is_default order by session_limit limit 1) as plan_id;`);
  if (!res.ok) {
    console.error('Could not discover test actors:', res.text);
    process.exit(2);
  }
  const row = JSON.parse(res.text)[0];
  for (const key of ['user_a', 'user_b', 'plan_id']) {
    if (!row?.[key] || !UUID_RE.test(row[key])) {
      console.error(`Missing test actor "${key}" — cannot run these tests against this database.`);
      process.exit(2);
    }
  }
  return row;
}

function scenarioBlock({ user_a: a, user_b: b, plan_id: plan }) {
  return `
do $test$
declare
  a uuid := '${a}';
  b uuid := '${b}';
  plan uuid := '${plan}';
  msg text := '';
  r jsonb;
  res_id uuid;
  res_release uuid;
  res_expired uuid;
  res_small uuid;
  hold_tx uuid;
  bal int;
  n int;
  s_before int;
  w_before int;
  s_after int;
  w_after int;
  st text;
  det text;
  detail_ok boolean;
begin
  -- ---------- seeds (as table owner; rolled back at the end) ----------
  update public.ai_credit_wallets set balance = 50 where id = a;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  if public.ai_can_manage() then
    raise exception 'RESULTS SETUP INVALID: user_a is AI staff';
  end if;

  -- ================= MONEY: credits path =================
  r := public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 100000, 8000);
  res_id := (r->>'reservation_id')::uuid;
  select balance into bal from public.ai_credit_wallets where id = a;
  select credit_transaction_id into hold_tx from public.ai_turn_reservations where id = res_id;
  msg := msg || case when r->>'source' = 'credits' and (r->>'held_units')::int = 10 and bal = 40 and hold_tx is not null
                     then 'PASS' else 'FAIL' end
             || format(' credits_reserve_debits_max_cost (source=%s held=%s balance=%s)', r->>'source', r->>'held_units', bal) || E'\\n';

  r := public.ai_settle_turn(res_id, 6000, 800, null, false, 'general@1');
  select balance into bal from public.ai_credit_wallets where id = a;
  select count(*) into n from public.ai_credit_transactions where related_transaction_id = hold_tx and type = 'refund' and amount = 9;
  msg := msg || case when (r->>'settled_units')::int = 1 and (r->>'returned_units')::int = 9 and bal = 49 and n = 1
                     then 'PASS' else 'FAIL' end
             || format(' settle_charges_real_usage_and_refunds_rest (settled=%s returned=%s balance=%s refund_rows=%s)', r->>'settled_units', r->>'returned_units', bal, n) || E'\\n';

  select count(*) into n from public.ai_usage_events
   where reservation_id = res_id and units = 1 and input_tokens = 6000 and output_tokens = 800
     and model_id = '@cf/zai-org/glm-4.7-flash' and prompt_version = 'general@1' and source = 'credits';
  msg := msg || case when n = 1 then 'PASS' else 'FAIL' end || format(' settle_records_one_usage_event_with_tokens (rows=%s)', n) || E'\\n';

  r := public.ai_settle_turn(res_id, 100000, 8000);
  select balance into bal from public.ai_credit_wallets where id = a;
  select count(*) into n from public.ai_credit_transactions where related_transaction_id = hold_tx and type = 'refund';
  msg := msg || case when (r->>'already_settled')::boolean and bal = 49 and n = 1 then 'PASS' else 'FAIL' end
             || format(' settle_is_idempotent (already=%s balance=%s refund_rows=%s)', r->>'already_settled', bal, n) || E'\\n';

  -- settle can never charge above the reservation, whatever token counts are reported
  r := public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 1000, 500);
  res_small := (r->>'reservation_id')::uuid;
  r := public.ai_settle_turn(res_small, 190000, 16000);
  select balance into bal from public.ai_credit_wallets where id = a;
  msg := msg || case when (r->>'settled_units')::int = (r->>'held_units')::int and bal = 48 then 'PASS' else 'FAIL' end
             || format(' settle_never_exceeds_reservation (held=%s settled=%s balance=%s)', r->>'held_units', r->>'settled_units', bal) || E'\\n';

  -- ================= MONEY: release =================
  r := public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 100000, 8000);
  res_release := (r->>'reservation_id')::uuid;
  r := public.ai_release_turn(res_release, 'provider failed before first byte');
  select balance into bal from public.ai_credit_wallets where id = a;
  select status into st from public.ai_turn_reservations where id = res_release;
  msg := msg || case when (r->>'returned_units')::int = 10 and bal = 48 and st = 'released' then 'PASS' else 'FAIL' end
             || format(' release_returns_everything (returned=%s balance=%s status=%s)', r->>'returned_units', bal, st) || E'\\n';

  r := public.ai_settle_turn(res_release, 6000, 800);
  select balance into bal from public.ai_credit_wallets where id = a;
  msg := msg || case when (r->>'already_settled')::boolean and bal = 48 then 'PASS' else 'FAIL' end
             || format(' settle_after_release_changes_nothing (balance=%s)', bal) || E'\\n';

  -- ================= MONEY: insufficient credits =================
  update public.ai_credit_wallets set balance = 3 where id = a;
  begin
    perform public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 100000, 8000);
    msg := msg || 'FAIL insufficient_credits_refused (allowed)' || E'\\n';
  exception when others then
    get stacked diagnostics det = PG_EXCEPTION_DETAIL;
    select balance into bal from public.ai_credit_wallets where id = a;
    detail_ok := false;
    if sqlstate = 'D0005' and coalesce(det, '') <> '' then
      detail_ok := (det::jsonb->>'limit_type') = 'credits' and (det::jsonb->>'cost')::int = 10;
    end if;
    msg := msg || case when sqlstate = 'D0005' and bal = 3 and detail_ok then 'PASS' else 'FAIL' end
               || format(' insufficient_credits_refused (state=%s balance=%s)', sqlstate, bal) || E'\\n';
  end;

  -- ================= EXPIRY =================
  update public.ai_credit_wallets set balance = 50 where id = a;
  r := public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 100000, 8000);
  res_expired := (r->>'reservation_id')::uuid;
  update public.ai_turn_reservations set expires_at = now() - interval '1 minute' where id = res_expired;
  r := public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 1000, 100);
  res_small := (r->>'reservation_id')::uuid;
  select status into st from public.ai_turn_reservations where id = res_expired;
  select count(*) into n from public.ai_usage_events where reservation_id = res_expired and units = 10 and tokens_estimated;
  select balance into bal from public.ai_credit_wallets where id = a;
  msg := msg || case when st = 'expired' and n = 1 and bal = 39 then 'PASS' else 'FAIL' end
             || format(' abandoned_reservation_settles_lazily_at_hold (status=%s events=%s balance=%s)', st, n, bal) || E'\\n';
  perform public.ai_release_turn(res_small);

  -- ================= ISOLATION =================
  r := public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 100000, 8000);
  res_id := (r->>'reservation_id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  begin
    perform public.ai_settle_turn(res_id, 1, 1);
    msg := msg || 'FAIL other_user_cannot_settle (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = 'P0002' then 'PASS' else 'FAIL' end || format(' other_user_cannot_settle (state=%s)', sqlstate) || E'\\n';
  end;
  begin
    perform public.ai_release_turn(res_id);
    msg := msg || 'FAIL other_user_cannot_release (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = 'P0002' then 'PASS' else 'FAIL' end || format(' other_user_cannot_release (state=%s)', sqlstate) || E'\\n';
  end;
  select status into st from public.ai_turn_reservations where id = res_id;
  msg := msg || case when st = 'held' then 'PASS' else 'FAIL' end || format(' victim_reservation_untouched (status=%s)', st) || E'\\n';

  -- ================= VALIDATION =================
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin
    perform public.ai_begin_turn('glm_chat', 'free-model-that-does-not-exist', 10, 10);
    msg := msg || 'FAIL unknown_model_refused (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = 'P0002' then 'PASS' else 'FAIL' end || format(' unknown_model_refused (state=%s)', sqlstate) || E'\\n';
  end;
  begin
    perform public.ai_begin_turn('made_up_feature', '@cf/zai-org/glm-4.7-flash', 10, 10);
    msg := msg || 'FAIL unknown_feature_refused (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = 'P0002' then 'PASS' else 'FAIL' end || format(' unknown_feature_refused (state=%s)', sqlstate) || E'\\n';
  end;
  begin
    perform public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 5000000, 100);
    msg := msg || 'FAIL oversized_estimate_refused (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = '22023' then 'PASS' else 'FAIL' end || format(' oversized_estimate_refused (state=%s)', sqlstate) || E'\\n';
  end;
  begin
    perform public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', -1, 100);
    msg := msg || 'FAIL negative_estimate_refused (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = '22023' then 'PASS' else 'FAIL' end || format(' negative_estimate_refused (state=%s)', sqlstate) || E'\\n';
  end;
  begin
    perform public.ai_settle_turn(res_id, -5, 10);
    msg := msg || 'FAIL negative_tokens_refused (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = '22023' then 'PASS' else 'FAIL' end || format(' negative_tokens_refused (state=%s)', sqlstate) || E'\\n';
  end;
  perform public.ai_release_turn(res_id);

  -- ================= MONEY: plan allowance path =================
  insert into public.ai_subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
  values (a, plan, 'active', now(), now() + interval '30 days');
  r := public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 100000, 8000);
  res_id := (r->>'reservation_id')::uuid;
  select s.units_used into s_before from public.ai_usage_sessions s join public.ai_turn_reservations t on t.session_id = s.id where t.id = res_id;
  select w.units_used into w_before from public.ai_usage_weeks w join public.ai_turn_reservations t on t.week_start = w.week_start and w.user_id = t.user_id where t.id = res_id;
  r := public.ai_settle_turn(res_id, 6000, 800);
  select s.units_used into s_after from public.ai_usage_sessions s join public.ai_turn_reservations t on t.session_id = s.id where t.id = res_id;
  select w.units_used into w_after from public.ai_usage_weeks w join public.ai_turn_reservations t on t.week_start = w.week_start and w.user_id = t.user_id where t.id = res_id;
  select balance into bal from public.ai_credit_wallets where id = a;
  msg := msg || case when (select source from public.ai_turn_reservations where id = res_id) = 'plan'
                          and s_after = s_before - 9 and w_after = w_before - 9 and bal = 40
                     then 'PASS' else 'FAIL' end
             || format(' plan_reserve_then_return_difference (session %s->%s week %s->%s balance=%s)', s_before, s_after, w_before, w_after, bal) || E'\\n';

  -- ================= NO SESSION =================
  perform set_config('request.jwt.claims', '{}', true);
  begin
    perform public.ai_begin_turn('glm_chat', '@cf/zai-org/glm-4.7-flash', 10, 10);
    msg := msg || 'FAIL anonymous_begin_refused (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = '42501' then 'PASS' else 'FAIL' end || format(' anonymous_begin_refused (state=%s)', sqlstate) || E'\\n';
  end;

  -- ================= PRIVILEGES (last: the role switch is one-way) =================
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin
    perform public.ai_admin_upsert_model_price('@cf/zai-org/glm-4.7-flash', 'cheap', 0, 0, true);
    msg := msg || 'FAIL non_staff_cannot_set_prices (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = '42501' then 'PASS' else 'FAIL' end || format(' non_staff_cannot_set_prices (state=%s)', sqlstate) || E'\\n';
  end;
  begin
    perform public.ai_admin_update_settings(1000);
    msg := msg || 'FAIL non_staff_cannot_change_credit_value (allowed)' || E'\\n';
  exception when others then
    msg := msg || case when sqlstate = '42501' then 'PASS' else 'FAIL' end || format(' non_staff_cannot_change_credit_value (state=%s)', sqlstate) || E'\\n';
  end;

  perform set_config('role', 'authenticated', true);
  begin
    insert into public.ai_turn_reservations (user_id, feature, model_id, held_units, source, estimated_input_tokens, max_output_tokens, expires_at)
    values (a, 'glm_chat', '@cf/zai-org/glm-4.7-flash', 1, 'plan', 1, 1, now() + interval '1 hour');
    msg := msg || 'FAIL direct_reservation_insert_denied (allowed)' || E'\\n';
  exception when others then
    msg := msg || 'PASS direct_reservation_insert_denied (' || sqlstate || ')' || E'\\n';
  end;
  begin
    update public.ai_model_prices set input_usd_per_mtok = 0;
    get diagnostics n = row_count;
    msg := msg || case when n = 0 then 'PASS' else 'FAIL' end || format(' direct_price_update_denied (rows=%s)', n) || E'\\n';
  exception when others then
    msg := msg || 'PASS direct_price_update_denied (' || sqlstate || ')' || E'\\n';
  end;
  begin
    select count(*) into n from public.ai_model_prices;
    msg := msg || case when n = 0 then 'PASS' else 'FAIL' end || format(' prices_invisible_to_non_staff (rows=%s)', n) || E'\\n';
  exception when others then
    msg := msg || 'PASS prices_invisible_to_non_staff (' || sqlstate || ')' || E'\\n';
  end;
  begin
    perform public.ai_credits_for_tokens('@cf/zai-org/glm-4.7-flash', 1, 1);
    msg := msg || 'FAIL internal_helper_not_executable (allowed)' || E'\\n';
  exception when others then
    msg := msg || 'PASS internal_helper_not_executable (' || sqlstate || ')' || E'\\n';
  end;
  begin
    perform public.ai_settle_expired_turns(b);
    msg := msg || 'FAIL expiry_helper_not_executable (allowed)' || E'\\n';
  exception when others then
    msg := msg || 'PASS expiry_helper_not_executable (' || sqlstate || ')' || E'\\n';
  end;

  raise exception 'RESULTS%', E'\\n' || msg;
end
$test$;`;
}

async function main() {
  const actors = await discoverActors();
  const res = await query(scenarioBlock(actors));
  let message = res.text;
  try {
    message = JSON.parse(res.text).message ?? res.text;
  } catch {
    // Not JSON: keep the raw text for the error report below.
  }
  const idx = message.indexOf('RESULTS');
  if (res.ok || idx < 0) {
    console.error('Unexpected response (the block must end by raising RESULTS):');
    console.error(message.slice(0, 4000));
    process.exit(2);
  }
  const body = message.slice(idx + 'RESULTS'.length);
  if (body.startsWith(' SETUP INVALID')) {
    console.error(body);
    process.exit(2);
  }
  // Postgres appends CONTEXT lines after the message; only the PASS/FAIL lines are results.
  const lines = body.split('\n').map((line) => line.trim()).filter((line) => /^(PASS|FAIL) /.test(line));
  if (lines.length === 0) {
    console.error('No results were reported:', message.slice(0, 4000));
    process.exit(2);
  }
  const failed = lines.filter((line) => !line.startsWith('PASS'));
  for (const line of lines) console.log(line);
  console.log(`\n${lines.length - failed.length}/${lines.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main();
