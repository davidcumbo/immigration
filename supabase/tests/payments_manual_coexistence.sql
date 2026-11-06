-- Manual bank-transfer payments and card payments, side by side (owner requirements R1 and R4): the member chooses, and
-- the two ways never charge twice or leave contradictory state.
--   R1  the manual flows are not changed: supabase/tests/payments_manual_characterization.sql runs UNMODIFIED against the
--       restated functions (the runner runs it after the card migration); here the same functions are exercised next to
--       the card functions, and their signatures and ACLs are pinned;
--   R4a a pending manual request is superseded when the member pays the same thing by card (at completion, not before);
--   R4b a running card subscription refuses a manual request and a staff manual activation, a member with paid manual
--       time cannot start a card subscription, and nothing is ever replaced silently;
--   R4c card and manual rows land in the same tables and ledger, told apart only by `source`;
--   R4d the staff screens keep working and show card payments as such.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh) after the migration.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.j(p_key text) returns jsonb language sql as $$ select current_setting('test.' || p_key)::jsonb $$;
create function pg_temp.wallet(p_user text) returns integer language sql as $$
  select coalesce((select w.balance from public.ai_credit_wallets w where w.id = pg_temp.id(p_user)), 0);
$$;
create function pg_temp.tasks(p_sub text) returns integer language sql as $$
  select count(*)::integer from public.payment_tasks where provider_subscription_id = p_sub and status = 'pending';
$$;
create function pg_temp.active_rows(p_user text) returns integer language sql as $$
  select count(*)::integer from public.ai_subscriptions where user_id = pg_temp.id(p_user) and status = 'active';
$$;
create function pg_temp.source_of(p_user text) returns text language sql as $$
  select source from public.ai_subscriptions where user_id = pg_temp.id(p_user) and status = 'active';
$$;
create function pg_temp.sess(p_checkout uuid) returns text language sql immutable as $$ select 'cs_' || replace(p_checkout::text, '-', '') $$;
create function pg_temp.tier(p_user text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(p_user);
  set local role authenticated;
  v := public.immitrip_entitlements() ->> 'tier';
  reset role;
  return v;
end $$;
-- Everything the card gate looks at, open for packs P1 and P2 and the plans PASS and VISA.
create function pg_temp.open_card(p_mode text default 'on') returns void language plpgsql as $$
begin
  update public.payment_settings set card_mode = p_mode, card_purposes = array['credit_pack', 'ai_plan'], card_currencies = array['usd'],
         min_account_age_hours = 24, replace_manual_max_days = 3, renewal_confirm_hours = 3;
  insert into public.payment_card_items (purpose, item_id, enabled)
  select 'credit_pack', pg_temp.id(k), true from unnest(array['P1', 'P2']) k on conflict (purpose, item_id) do update set enabled = true;
  insert into public.payment_card_items (purpose, item_id, enabled)
  select 'ai_plan', pg_temp.id(k), true from unnest(array['PASS', 'VISA']) k on conflict (purpose, item_id) do update set enabled = true;
  update public.payment_provider_state set status = 'ok', code = null, degraded_until = null, webhook_active = true, checked_at = now();
end $$;
-- The member pays by card the way the product does: begin (the member), attach (the Worker), and the paid session
-- (the Worker) with the facts HandyPay would report. Returns the checkout id. Plans carry a subscription id and a period.
create function pg_temp.pay(p_user text, p_purpose text, p_item text, p_sub text default null, p_complete boolean default true) returns uuid language plpgsql as $$
declare
  v jsonb;
  v_id uuid;
begin
  perform pg_temp.act(p_user);
  set local role authenticated;
  v := public.payment_begin_checkout(p_purpose, pg_temp.id(p_item), null, null, true);
  reset role;
  v_id := (v ->> 'checkout_id')::uuid;
  set local role service_role;
  perform public.payment_attach_session(v_id, pg_temp.sess(v_id), 'https://pay.example/c/' || v_id::text);
  if p_complete then
    perform public.payment_apply_session(pg_temp.sess(v_id), 'paid', 'complete', (v ->> 'amount_minor')::bigint, v ->> 'currency', true, p_sub, null, null,
      case when p_sub is not null then now() end, case when p_sub is not null then now() + interval '1 month' end);
  end if;
  reset role;
  return v_id;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- Members A..K and L; S is a platform admin, W a worker with the AI-credits permission. Plans and packs are priced in USD:
-- the only currency the card engine allows in v1.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'S', 'W'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@coexistence.invalid');
    insert into public.profiles (id, full_name, role, created_at) values (v, 'User ' || n, case when n = 'S' then 'admin' else 'user' end, now() - interval '3 days');
  end loop;
  insert into public.workers (id, permissions) values (current_setting('test.W')::uuid, '["ai_credits"]'::jsonb);
  update public.ai_plans set included_credits = 100, currency = 'USD' where code = 'passaporte';
  update public.ai_plans set currency = 'USD' where code = 'visa';
  perform set_config('test.PASS', (select id::text from public.ai_plans where code = 'passaporte'), false);
  perform set_config('test.VISA', (select id::text from public.ai_plans where code = 'visa'), false);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos 1', 20, 300, 'usd', 1);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Panfilos 2', 40, 600, 'usd', 2);
  perform set_config('test.P1', (select id::text from public.ai_credit_packages where name = 'Panfilos 1'), false);
  perform set_config('test.P2', (select id::text from public.ai_credit_packages where name = 'Panfilos 2'), false);
end $$;
-- The staff list names the Ads account behind a deposit; the relocation database has no Ads tables, so the table is stood in for.
create table public.ad_accounts (id uuid primary key default gen_random_uuid(), name text not null default 'Conta de anúncios');
select pg_temp.open_card('on');

-- ───────────────────────────── 1. Both ways, one table and one ledger (R4c) ─────────────────────
-- A pays the manual way: the request, then staff activate after the transfer is verified.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.A_REQ', public.ai_request_subscription(pg_temp.id('PASS'), 1)::text, false);
reset role;
select pg_temp.act('S'); set local role authenticated;
select set_config('test.A_ACT', public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('PASS'), 1, (pg_temp.j('A_REQ') ->> 'request_id')::uuid)::text, false);
reset role;
-- B pays by card: the member begins, the Worker attaches the session, and HandyPay says it is paid.
select set_config('test.B_CO', pg_temp.pay('B', 'ai_plan', 'PASS', 'sub_coex00001')::text, false);
select pg_temp.check((select count(*) = 2 from public.ai_subscriptions where status = 'active' and user_id in (pg_temp.id('A'), pg_temp.id('B'))), 'both members now have an active subscription');
select pg_temp.check(pg_temp.source_of('A') = 'manual' and pg_temp.source_of('B') = 'card', 'the two rows are told apart by `source`, and only by it');
select pg_temp.check((select provider_subscription_id is null and payment_claim_id is null from public.ai_subscriptions where user_id = pg_temp.id('A') and status = 'active')
  and (select provider_subscription_id = 'sub_coex00001' and plan_id = pg_temp.id('PASS') and current_period_end > now() + interval '27 days' and activated_by is null
        from public.ai_subscriptions where user_id = pg_temp.id('B') and status = 'active'), 'the card row names HandyPay''s subscription; the manual row names staff');
select pg_temp.check(pg_temp.tier('A') = 'plus' and pg_temp.tier('B') = 'plus', 'the entitlement reader does not care how the plan was paid');
select pg_temp.check(pg_temp.wallet('A') = 120 and pg_temp.wallet('B') = 120, 'the included credits reach the same wallet for both (20 free + 100)');
select pg_temp.check((select type = 'admin_grant' from public.ai_credit_transactions where user_id = pg_temp.id('A') and amount = 100)
  and (select type = 'purchase' from public.ai_credit_transactions where user_id = pg_temp.id('B') and amount = 100), 'and the same ledger, each with its own type');

-- ───────────────────────────── 2. A running card subscription refuses the manual way (R4b) ──────
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, 1) $$, pg_temp.id('PASS')), '^already_subscribed_by_card$');
select pg_temp.expect_error(format($$ select public.ai_request_subscription(%L, 1) $$, pg_temp.id('VISA')), '^already_subscribed_by_card$');
reset role;
select pg_temp.check((select count(*) = 0 from public.ai_subscription_requests where user_id = pg_temp.id('B') and status = 'pending'), 'the refused request leaves no row behind');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 1) $$, pg_temp.id('B'), pg_temp.id('PASS')), 'subscrição por cartão ativa');
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 1) $$, pg_temp.id('B'), pg_temp.id('VISA')), 'Cancela-a primeiro');
reset role;
select pg_temp.act('W'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 1) $$, pg_temp.id('B'), pg_temp.id('PASS')), 'subscrição por cartão ativa');
reset role;
select pg_temp.check(pg_temp.active_rows('B') = 1 and pg_temp.source_of('B') = 'card' and pg_temp.wallet('B') = 120
  and (select count(*) = 1 from public.ai_subscriptions where user_id = pg_temp.id('B')), 'staff cannot activate a manual plan over a running card subscription: the card row is the only one, the wallet untouched');
-- The guard is per member: the card subscription of B blocks nobody else, and does not block B''s neighbours' extensions.
select pg_temp.act('C'); set local role authenticated;
select pg_temp.check((public.ai_request_subscription(pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'another member can still ask for a manual plan');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'and staff can still extend the manual plan of A');
reset role;
-- Closing a card subscription by hand also tells HandyPay to stop billing it; closing a manual one tells nobody.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(public.ai_admin_cancel_subscription(pg_temp.id('A'), 'pedido do membro') ->> 'success' = 'true', 'staff cancel the manual subscription of A');
reset role;
select pg_temp.check((select count(*) = 0 from public.payment_tasks), 'a manual cancel enqueues nothing at HandyPay');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(public.ai_admin_cancel_subscription(pg_temp.id('A'), 'again') = '{"success": false, "reason": "no_active_subscription"}'::jsonb, 'cancelling again says there is nothing active, as before');
select pg_temp.check(public.ai_admin_cancel_subscription(pg_temp.id('B'), 'pedido do membro') ->> 'success' = 'true', 'staff cancel the card subscription of B');
reset role;
select pg_temp.check(pg_temp.tasks('sub_coex00001') = 1 and (select reason = 'staff_cancel' and not at_period_end and kind = 'cancel_subscription' from public.payment_tasks where provider_subscription_id = 'sub_coex00001'),
  'the cancel at HandyPay is queued, now, for the reason staff_cancel');
select pg_temp.check((select status = 'cancelled' and cancelled_by = pg_temp.id('S') and note = 'pedido do membro' from public.ai_subscriptions where provider_subscription_id = 'sub_coex00001'), 'and the row is closed here as before');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((public.ai_request_subscription(pg_temp.id('VISA'), 1) ->> 'success')::boolean, 'once the card subscription is closed, B can ask for a manual plan');
reset role;
select pg_temp.check((select count(*) = 1 from public.financial_audit_logs where action = 'ai_subscription_cancelled' and (metadata ->> 'user_id')::uuid = pg_temp.id('B')), 'the cancel is audited exactly as a manual one');

-- ───────────────────────────── 3. A pending manual request is superseded when the card pays the same thing (R4a) ─
-- D asks for the plan the manual way, then pays it by card before staff have looked.
select pg_temp.act('D'); set local role authenticated;
select set_config('test.D_REQ', public.ai_request_subscription(pg_temp.id('PASS'), 1, 'vou pagar por transferência')::text, false);
reset role;
select pg_temp.check((select status = 'pending' from public.ai_subscription_requests where id = (pg_temp.j('D_REQ') ->> 'request_id')::uuid), 'the manual request is pending');
select set_config('test.D_CO', pg_temp.pay('D', 'ai_plan', 'PASS', 'sub_coex00002', false)::text, false);
select pg_temp.check((select status = 'pending' from public.ai_subscription_requests where id = (pg_temp.j('D_REQ') ->> 'request_id')::uuid),
  'opening a card checkout does not touch the manual request (a card page that fails must never strand the member)');
select pg_temp.check(pg_temp.active_rows('D') = 0, 'and nothing is active yet');
set local role service_role;
select pg_temp.check(public.payment_apply_session(pg_temp.sess(pg_temp.id('D_CO')), 'paid', 'complete', 1499, 'usd', true, 'sub_coex00002', null, null, now(), now() + interval '1 month') ->> 'result' = 'completed', 'HandyPay confirms the payment');
reset role;
select pg_temp.check((select status = 'superseded' and handled_note = 'card:' || pg_temp.id('D_CO')::text and handled_at is not null and handled_by is null
  and subscription_id = (select id from public.ai_subscriptions where provider_subscription_id = 'sub_coex00002')
  from public.ai_subscription_requests where id = (pg_temp.j('D_REQ') ->> 'request_id')::uuid),
  'at completion the request is superseded, says by which payment, and points at the card subscription');
select pg_temp.check((select count(*) = 0 from public.ai_subscription_requests where user_id = pg_temp.id('D') and status = 'pending'), 'no pending request is left for staff to fulfil later');
select pg_temp.check(pg_temp.source_of('D') = 'card' and pg_temp.tier('D') = 'plus' and pg_temp.wallet('D') = 120, 'the member has the plan once: a card row, its included credits once');
select pg_temp.act('D'); set local role authenticated;
select pg_temp.check((public.payment_my_checkout(pg_temp.id('D_CO')) ->> 'superseded_request')::boolean and public.payment_my_checkout(pg_temp.id('D_CO')) ->> 'status' = 'completed',
  'the member is told that the card payment replaced the bank-transfer request');
select pg_temp.check((public.ai_cancel_my_request() ->> 'success')::boolean, 'cancelling a request that is not pending still answers as before');
reset role;
select pg_temp.check((select status = 'superseded' from public.ai_subscription_requests where id = (pg_temp.j('D_REQ') ->> 'request_id')::uuid), 'and leaves the superseded row alone');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(public.ai_admin_reject_request((pg_temp.j('D_REQ') ->> 'request_id')::uuid, 'x') = '{"success": false, "reason": "not_pending"}'::jsonb, 'staff cannot reject it: it is not pending');
select pg_temp.expect_error(format($$ select public.ai_admin_activate_subscription(%L, %L, 1, %L) $$, pg_temp.id('D'), pg_temp.id('PASS'), (pg_temp.j('D_REQ') ->> 'request_id')::uuid), 'subscrição por cartão ativa');
reset role;
select pg_temp.check(pg_temp.active_rows('D') = 1 and pg_temp.wallet('D') = 120, 'nor activate it: the member is not charged and served twice');
-- A request for ANOTHER plan is not the same thing: it stays pending, and staff can see it.
select pg_temp.act('E'); set local role authenticated;
select set_config('test.E_REQ', public.ai_request_subscription(pg_temp.id('VISA'), 1)::text, false);
reset role;
select pg_temp.pay('E', 'ai_plan', 'PASS', 'sub_coex00003');
select pg_temp.check((select status = 'pending' from public.ai_subscription_requests where id = (pg_temp.j('E_REQ') ->> 'request_id')::uuid), 'a pending request for another plan is left pending');
-- Credit packs: the same rule.
select pg_temp.act('F'); set local role authenticated;
select set_config('test.F_REQ', public.ai_request_credit_purchase(pg_temp.id('P1'), 'transferência enviada')::text, false);
reset role;
select pg_temp.act('G'); set local role authenticated;
select set_config('test.G_REQ', public.ai_request_credit_purchase(pg_temp.id('P2'))::text, false);
reset role;
select pg_temp.act('H'); set local role authenticated;
select set_config('test.H_REQ', public.ai_request_credit_purchase(pg_temp.id('P1'))::text, false);
reset role;
select set_config('test.F_CO', pg_temp.pay('F', 'credit_pack', 'P1')::text, false);
select pg_temp.pay('G', 'credit_pack', 'P1');
select pg_temp.check((select status = 'superseded' and handled_note = 'card:' || pg_temp.id('F_CO')::text and handled_at is not null
  from public.ai_credit_purchase_requests where id = (pg_temp.j('F_REQ') ->> 'request_id')::uuid), 'a pending manual request for the pack that was paid by card is superseded');
select pg_temp.check((select status = 'pending' from public.ai_credit_purchase_requests where id = (pg_temp.j('G_REQ') ->> 'request_id')::uuid), 'a request for another pack stays pending');
select pg_temp.check((select status = 'pending' from public.ai_credit_purchase_requests where id = (pg_temp.j('H_REQ') ->> 'request_id')::uuid), 'and so does another member''s request for the same pack');
select pg_temp.check(pg_temp.wallet('F') = 40 and (select type = 'purchase' and amount = 20 and reason = 'Compra por cartão: Panfilos 1' and actor_id is null and related_purchase_id is not null
  from public.ai_credit_transactions where user_id = pg_temp.id('F')), 'the credits were granted once, by the card payment (20 free + 20), as a purchase row tied to the purchase record');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($$ select public.ai_admin_fulfill_credit_purchase(%L, %L, %L) $$, pg_temp.id('F'), pg_temp.id('P1'), (pg_temp.j('F_REQ') ->> 'request_id')::uuid), 'já processado');
reset role;
select pg_temp.check(pg_temp.wallet('F') = 40, 'staff citing the superseded request cannot grant the credits a second time');
select pg_temp.act('F'); set local role authenticated;
select pg_temp.check((public.ai_cancel_my_credit_request() ->> 'cancelled')::boolean is false, 'the member has nothing left to cancel');
reset role;
-- The manual way still works for the others, and the staff queues show only what is pending.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_fulfill_credit_purchase(pg_temp.id('H'), pg_temp.id('P1'), (pg_temp.j('H_REQ') ->> 'request_id')::uuid) ->> 'success')::boolean, 'staff fulfil the other member''s manual request as before');
reset role;
select pg_temp.check(pg_temp.wallet('H') = 40 and (select type = 'purchase' and reason = 'Compra manual: Panfilos 1' and actor_id = pg_temp.id('S') and related_purchase_id is null
  from public.ai_credit_transactions where user_id = pg_temp.id('H') and amount = 20), 'the credits arrive in the same ledger: a manual purchase row naming staff, no purchase record');
select pg_temp.check((select count(*) = 1 and bool_and(user_id = pg_temp.id('G')) from public.ai_credit_purchase_requests where status = 'pending'),
  'the pending queue of credit requests holds only the request that is still waiting');
select pg_temp.check((select count(*) = 3 and bool_and(user_id in (pg_temp.id('B'), pg_temp.id('C'), pg_temp.id('E'))) from public.ai_subscription_requests where status = 'pending'),
  'the pending queue of plan requests holds the three requests nobody has answered (not D''s, which the card payment replaced)');

-- ───────────────────────────── 4. What staff see (R4d) ─────────────────────────────────────────
select pg_temp.act('S'); set local role authenticated;
select set_config('test.SUP', public.payment_admin_list('completed', 'superseded', 100, null)::text, false);
reset role;
select pg_temp.check((select count(*) = 2 and bool_or((i ->> 'id')::uuid = pg_temp.id('D_CO')) and bool_or((i ->> 'id')::uuid = pg_temp.id('F_CO'))
  from jsonb_array_elements(pg_temp.j('SUP') -> 'items') i), 'staff can list the card payments that superseded a manual request');
select pg_temp.check((select (i ->> 'superseded_request_id')::uuid = (pg_temp.j('D_REQ') ->> 'request_id')::uuid and i ->> 'summary' = 'Passaporte (monthly)' and i ->> 'purpose' = 'ai_plan'
  from jsonb_array_elements(pg_temp.j('SUP') -> 'items') i where (i ->> 'id')::uuid = pg_temp.id('D_CO')), 'each names the request it replaced and what was bought');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_activate_subscription(pg_temp.id('C'), pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'staff activate the request of C the manual way');
reset role;
select pg_temp.check((select array_agg(distinct source order by source) = array['card', 'manual'] from public.ai_subscriptions where status = 'active')
  and pg_temp.source_of('C') = 'manual' and pg_temp.source_of('D') = 'card' and pg_temp.source_of('E') = 'card', 'the active subscriptions list carries a source that tells a card row from a manual one');

-- ───────────────────────────── 5. Paid manual time is never replaced silently; a failed card page strands nobody ─
create function pg_temp.detail(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v = pg_exception_detail;
  return v;
end $$;
-- The reason the gate gives this member, and a check that the function itself refuses them WITHOUT handing the reason over
-- (L5-4: any member can call it straight through PostgREST, which returns the DETAIL).
create function pg_temp.begin_as(p_user text, p_item text) returns text language plpgsql as $$
declare
  v_reason text;
begin
  perform pg_temp.act(p_user);
  select g.reason into v_reason from public.payment_card_gate('ai_plan', pg_temp.id(p_item), null) g;
  set local role authenticated;
  if coalesce(pg_temp.detail(format($q$ select public.payment_begin_checkout('ai_plan', %L, null, null, true) $q$, pg_temp.id(p_item))), '') <> '' then
    raise exception 'a member was handed the reason of the gate';
  end if;
  return v_reason;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;
-- J has a month of manual time left: the card is closed for every plan (D47), so nobody pays twice for the same time.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_activate_subscription(pg_temp.id('J'), pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'staff activate a manual plan for J');
reset role;
select pg_temp.check(pg_temp.begin_as('J', 'VISA') = 'subscription_active', 'J cannot start a card subscription for another plan over paid manual time');
reset role;
select pg_temp.check(pg_temp.begin_as('J', 'PASS') = 'subscription_active', 'nor for the same plan');
reset role;
select pg_temp.check((select count(*) = 0 from public.payment_checkouts where user_id = pg_temp.id('J')), 'and no checkout was created');
-- K has less than the replacement window (3 days) left: the card is open, and completing it replaces the manual row.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_activate_subscription(pg_temp.id('K'), pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'staff activate a manual plan for K');
reset role;
update public.ai_subscriptions set current_period_end = now() + interval '2 days' where user_id = pg_temp.id('K');
select set_config('test.K_CO', pg_temp.pay('K', 'ai_plan', 'VISA', 'sub_coex00004')::text, false);
select pg_temp.check(pg_temp.active_rows('K') = 1 and pg_temp.source_of('K') = 'card' and pg_temp.tier('K') = 'premium', 'K now has one active row, a card one, on the new plan');
select pg_temp.check((select status = 'cancelled' and cancelled_at is not null and source = 'manual' from public.ai_subscriptions where user_id = pg_temp.id('K') and plan_id = pg_temp.id('PASS')),
  'the manual row was closed by the card payment, not left running beside it');
select pg_temp.check((select count(*) = 0 from public.payment_tasks where provider_subscription_id is distinct from 'sub_coex00001'), 'closing a manual row asks nothing of HandyPay');
-- I asks for a plan the manual way and opens a card page that never gets paid: the request is still there for staff.
select pg_temp.act('I'); set local role authenticated;
select set_config('test.I_REQ', public.ai_request_subscription(pg_temp.id('VISA'), 1)::text, false);
reset role;
select set_config('test.I_CO', pg_temp.pay('I', 'ai_plan', 'VISA', null, false)::text, false);
select pg_temp.check((select status = 'open' from public.payment_checkouts where id = pg_temp.id('I_CO')), 'the card page is open');
set local role service_role;
select pg_temp.check(public.payment_apply_session(pg_temp.sess(pg_temp.id('I_CO')), 'unpaid', 'expired', null, null, true) ->> 'result' = 'expired', 'and the member never pays it');
reset role;
select pg_temp.check((select status = 'pending' from public.ai_subscription_requests where id = (pg_temp.j('I_REQ') ->> 'request_id')::uuid), 'the manual request is still pending');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_activate_subscription(pg_temp.id('I'), pg_temp.id('VISA'), 1, (pg_temp.j('I_REQ') ->> 'request_id')::uuid) ->> 'success')::boolean, 'staff fulfil it as always');
reset role;
select pg_temp.check(pg_temp.source_of('I') = 'manual' and (select status = 'approved' from public.ai_subscription_requests where id = (pg_temp.j('I_REQ') ->> 'request_id')::uuid), 'a manual row, the request approved');
-- With card closed the manual flows are exactly what they were.
update public.payment_settings set card_mode = 'off';
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_fulfill_credit_purchase(pg_temp.id('G'), pg_temp.id('P2'), (pg_temp.j('G_REQ') ->> 'request_id')::uuid) ->> 'success')::boolean, 'with the card switched off staff fulfil a pending credit request');
reset role;
select pg_temp.check(pg_temp.wallet('G') = 80, 'the credits arrive (20 free + 20 by card + 40 by transfer)');
select pg_temp.open_card('on');

-- ───────────────────────────── 6. A lapsed card row is not paid time ───────────────────────────
-- The card row says active but its period ended yesterday and no renewal was ever confirmed.
insert into public.ai_subscriptions (user_id, plan_id, status, current_period_end, source, provider_subscription_id, provider_period_end)
values (pg_temp.id('L'), pg_temp.id('PASS'), 'active', now() - interval '1 day', 'card', 'sub_coex00009', now() - interval '1 day');
insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, amount_minor, currency, status, completed_at, provider_session_id, provider_subscription_id)
values ('ai_plan', true, pg_temp.id('L'), pg_temp.id('PASS'), 1499, 'usd', 'completed', now() - interval '31 days', 'cs_coexlapsed01', 'sub_coex00009');
select pg_temp.act('L'); set local role authenticated;
select pg_temp.check((public.ai_request_subscription(pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'a lapsed card row does not stop L from asking for a manual plan');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.ai_admin_activate_subscription(pg_temp.id('L'), pg_temp.id('PASS'), 1) ->> 'success')::boolean, 'nor staff from activating it');
reset role;
select pg_temp.check(pg_temp.active_rows('L') = 1 and pg_temp.source_of('L') = 'manual' and (select status = 'cancelled' from public.ai_subscriptions where provider_subscription_id = 'sub_coex00009'),
  'the lapsed card row is closed and the manual row is the only active one');
-- L5-5: closing the lapsed card row by hand also tells HandyPay at once (it was left to the next renewal, which is one charge too late).
select pg_temp.check(pg_temp.tasks('sub_coex00009') = 1 and (select reason = 'replaced_manual' from public.payment_tasks where provider_subscription_id = 'sub_coex00009'), 'staff replacing it queued the cancel at HandyPay');
-- HandyPay may still be billing it: the next word about that subscription stops the billing and reopens nothing.
set local role service_role;
select set_config('test.LAPSED', public.payment_apply_subscription('sub_coex00009', 'active', now(), now() + interval '30 days', false, 1499, 'usd', 1, true)::text, false);
reset role;
select pg_temp.check(pg_temp.j('LAPSED') ->> 'result' = 'cancel_enqueued' and (pg_temp.j('LAPSED') ->> 'ok')::boolean, 'a renewal reported for it is answered with a cancel, not an extension');
select pg_temp.check(pg_temp.tasks('sub_coex00009') = 1 and (select reason = 'replaced_manual' from public.payment_tasks where provider_subscription_id = 'sub_coex00009'), 'HandyPay is told to stop billing it, once (the second request finds the first one still open)');
select pg_temp.check(pg_temp.active_rows('L') = 1 and pg_temp.source_of('L') = 'manual' and (select current_period_end < now() + interval '40 days' from public.ai_subscriptions where user_id = pg_temp.id('L') and status = 'active'),
  'and the member''s manual subscription is untouched');

-- ───────────────────────────── 7. The manual functions are the ones production has (R1) ───────────
select pg_temp.check((select count(*) = 9 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('ai_request_subscription', 'ai_cancel_my_request',
  'ai_admin_activate_subscription', 'ai_admin_cancel_subscription', 'ai_admin_reject_request', 'ai_request_credit_purchase', 'ai_cancel_my_credit_request',
  'ai_admin_fulfill_credit_purchase', 'ai_admin_reject_credit_request')), 'there are nine manual functions and no overload was added');
select pg_temp.check(not exists (
  select 1 from (select p.oid, p.proname, pg_get_function_arguments(p.oid) as args, p.prorettype, p.prosecdef, p.proconfig
                   from pg_proc p where p.pronamespace = 'public'::regnamespace) p
  join (values
    ('ai_request_subscription', 'p_plan_id uuid, p_cycles integer DEFAULT 1, p_note text DEFAULT NULL::text'),
    ('ai_cancel_my_request', ''),
    ('ai_admin_activate_subscription', 'p_user_id uuid, p_plan_id uuid, p_cycles integer DEFAULT 1, p_request_id uuid DEFAULT NULL::uuid, p_payment_claim_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text'),
    ('ai_admin_cancel_subscription', 'p_user_id uuid, p_reason text DEFAULT NULL::text'),
    ('ai_admin_reject_request', 'p_request_id uuid, p_note text DEFAULT NULL::text'),
    ('ai_request_credit_purchase', 'p_package_id uuid, p_note text DEFAULT NULL::text'),
    ('ai_cancel_my_credit_request', ''),
    ('ai_admin_fulfill_credit_purchase', 'p_user_id uuid, p_package_id uuid, p_request_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text'),
    ('ai_admin_reject_credit_request', 'p_request_id uuid, p_note text DEFAULT NULL::text')) as e(name, args) on e.name = p.proname
  where p.args is distinct from e.args or p.prorettype <> 'jsonb'::regtype or not p.prosecdef or not (p.proconfig @> array['search_path=pg_catalog, public'])
     or not has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')),
  'signatures, return type, definer, search path and ACL of the nine are what production has: ' || coalesce((
    select string_agg(p.proname || ' (' || pg_get_function_arguments(p.oid) || ')', '; ') from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('ai_request_subscription', 'ai_cancel_my_request', 'ai_admin_activate_subscription', 'ai_admin_cancel_subscription', 'ai_admin_reject_request',
       'ai_request_credit_purchase', 'ai_cancel_my_credit_request', 'ai_admin_fulfill_credit_purchase', 'ai_admin_reject_credit_request')), ''));
set local role anon;
select pg_temp.expect_error($$ select public.ai_request_subscription(gen_random_uuid(), 1) $$, 'permission denied');
select pg_temp.expect_error($$ select public.ai_admin_activate_subscription(gen_random_uuid(), gen_random_uuid(), 1) $$, 'permission denied');
select pg_temp.expect_error($$ select public.ai_admin_cancel_subscription(gen_random_uuid()) $$, 'permission denied');
reset role;
-- The manual request tables learn the word `superseded` and keep the four they had.
select pg_temp.check((select count(*) = 1 from pg_constraint where conrelid = 'public.ai_subscription_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%superseded%'), 'plan requests know `superseded`');
select pg_temp.check((select count(*) = 1 from pg_constraint where conrelid = 'public.ai_credit_purchase_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%superseded%'), 'credit requests too');
select pg_temp.expect_error(format($$ insert into public.ai_subscription_requests (user_id, plan_id, status) values (%L, %L, 'bogus') $$, pg_temp.id('A'), pg_temp.id('PASS')), 'check|violates');
select pg_temp.expect_error(format($$ insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount, status) values (%L, %L, 20, 'bogus') $$, pg_temp.id('A'), pg_temp.id('P1')), 'check|violates');

select 'ALL MANUAL COEXISTENCE TESTS PASSED';
rollback;
