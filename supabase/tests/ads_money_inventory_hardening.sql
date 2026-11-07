-- HIMMIH Ads — money and inventory hardening (20261107195000_himmih_ads_money_inventory_hardening.sql).
--
--   psql "$ADS_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ads_money_inventory_hardening.sql
--
-- Runs inside BEGIN ... ROLLBACK on a DISPOSABLE database with the Ads migrations applied (the database
-- run_ads_db_tests.sh or run_business_db_tests.sh leaves behind) — never production. Reaching the final
-- "ALL ADS HARDENING TESTS PASSED" notice means every case held.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', p_aal)::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then
    raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern;
  end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.avail() returns bigint language sql as $$
  select available_cents from public.ad_ledger_accounts where ad_account_id = current_setting('test.AA')::uuid
$$;
create function pg_temp.unit() returns jsonb language sql as $$
  select u from jsonb_array_elements(public.public_ad_inventory() -> 'units') u where u ->> 'id' = current_setting('test.UA')
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- ── Seed: advertiser A, Ads admin X, viewer V (old enough to see ads), reporters R1..R6 ────────────
do $$
declare n text; v uuid;
begin
  foreach n in array array['A', 'X', 'V', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email, created_at) values (v, lower(n) || '-' || left(v::text, 8) || '@hardening.invalid', now() - interval '30 days');
    insert into public.profiles (id, full_name) values (v, 'User ' || n) on conflict (id) do nothing;
  end loop;
  insert into public.business_profiles (id, owner_id, name, status) values (gen_random_uuid(), pg_temp.id('A'), 'Page A', 'active');
  perform set_config('test.PA', (select id::text from public.business_profiles where owner_id = pg_temp.id('A')), false);
  insert into public.user_roles (user_id, ads_role) values (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set ads_role = excluded.ads_role;
  update public.ads_settings set value = 'true' where key in ('ads.enabled', 'ads.feed', 'billing.manual_deposits_enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.AA', (public.ads_create_account('A Consulting', 'OTHER_BUSINESS', pg_temp.id('PA')) ->> 'id'), false);
reset role;
set local role service_role;
select set_config('test.MA', (public.ads_register_media_asset(pg_temp.id('AA'), pg_temp.id('A'),
  'ads/' || pg_temp.id('AA') || '/' || gen_random_uuid() || '.png', 'image/png', 1080, 1080, 20000, repeat('a', 64)) ->> 'id'), false);
reset role;
select pg_temp.act('A'); set local role authenticated;
select set_config('test.CR1', (public.ads_save_creative(pg_temp.id('AA'), null, 'Creative', pg_temp.id('MA'), 'Study in Lisbon', null, 'LEARN_MORE', 'https://a-consulting.pt/') ->> 'id'), false);
select set_config('test.CA', (public.ads_save_campaign(pg_temp.id('AA'), null, null, jsonb_build_object(
  'name', 'Spring intake', 'objective', 'TRAFFIC', 'budget_type', 'LIFETIME', 'budget_cents', 4000,
  'start_at', now() - interval '1 minute', 'end_at', now() + interval '6 days',
  'ad_set', jsonb_build_object('placements', jsonb_build_array('FEED'), 'billing_event', 'CPC', 'bid_cents', 40),
  'creative_ids', jsonb_build_array(pg_temp.id('CR1')))) ->> 'id'), false);
select set_config('test.PAY', (public.ads_begin_deposit(pg_temp.id('AA'), 5000) ->> 'payment_id'), false);
reset role;
set local role service_role;
select public.ads_attach_payment_session(pg_temp.id('PAY'), 'cs_test_session_h001');
select public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_h001', 5000, 'eur', 'pi_h1');
reset role;
select pg_temp.act('A'); set local role authenticated;
select public.ads_submit_campaign(pg_temp.id('AA'), pg_temp.id('CA'), null);
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check(public.ads_admin_review_campaign(pg_temp.id('CA'), 'APPROVED', null) ->> 'status' = 'ACTIVE', 'the campaign runs');
reset role;
select set_config('test.UA', (select u.id::text from public.ad_units u join public.ad_sets s on s.id = u.ad_set_id
                               where s.campaign_id = pg_temp.id('CA') limit 1), false);

-- ── 6. The shared inventory carries one weight, not the auction inputs ─────────────────────────────
set local role anon;
select pg_temp.check(pg_temp.unit() is not null, 'the running ad is in the anonymous inventory');
select pg_temp.check(not (pg_temp.unit() ?| array['stats', 'pacing', 'open_reports']), 'no click record, pacing or report count is published');
-- CPC 40 cents x prior click rate 0.01 = 0.4 cents per impression = 400 thousandths: not the bid (40).
select pg_temp.check((pg_temp.unit() ->> 'bid_cents')::int = 400 and pg_temp.unit() ->> 'billing_event' = 'CPM'
                     and (pg_temp.unit() ->> 'base_weight')::numeric = 0.4, 'the weight replaces the bid, in the unit the deployed client reads');
reset role;
-- 'Not relevant to me' never lowers delivery; a quality report does, never below a quarter.
insert into public.ad_unit_reports (ad_unit_id, campaign_id, ad_account_id, reporter_id, reason, status)
values (pg_temp.id('UA'), pg_temp.id('CA'), pg_temp.id('AA'), pg_temp.id('R1'), 'IRRELEVANT', 'OPEN');
set local role anon;
select pg_temp.check((pg_temp.unit() ->> 'bid_cents')::int = 400, 'an IRRELEVANT report does not change the weight');
reset role;
insert into public.ad_unit_reports (ad_unit_id, campaign_id, ad_account_id, reporter_id, reason, status)
values (pg_temp.id('UA'), pg_temp.id('CA'), pg_temp.id('AA'), pg_temp.id('R2'), 'SCAM', 'OPEN');
set local role anon;
select pg_temp.check((pg_temp.unit() ->> 'bid_cents')::int = 200, 'one open quality report halves the weight');
reset role;
insert into public.ad_unit_reports (ad_unit_id, campaign_id, ad_account_id, reporter_id, reason, status)
select pg_temp.id('UA'), pg_temp.id('CA'), pg_temp.id('AA'), pg_temp.id(r), 'MISLEADING', 'OPEN' from unnest(array['R3', 'R4', 'R5', 'R6']) r;
set local role anon;
select pg_temp.check((pg_temp.unit() ->> 'bid_cents')::int = 100, 'five reports cannot push the weight below a quarter');
reset role;
delete from public.ad_unit_reports where ad_unit_id = pg_temp.id('UA');

-- ── 1. A reversed deposit stops funding delivery ──────────────────────────────────────────────
set local role service_role;
select pg_temp.check((public.ads_record_payment_reversal(pg_temp.id('PAY'), 5000, 'refund', 're_h1') ->> 'ok')::boolean, 'the refund is recorded');
reset role;
select pg_temp.check(pg_temp.avail() = -4000, 'the refund takes the balance below zero');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_set_campaign_paused(%L, %L, false)$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'settle the negative balance');
reset role;
-- An APPROVED campaign of the account is not started by the tick.
update public.ad_campaigns set status = 'APPROVED' where id = pg_temp.id('CA');
select public.ads_lifecycle_tick();
select pg_temp.check((select status from public.ad_campaigns where id = pg_temp.id('CA')) = 'APPROVED', 'the tick does not start a campaign of an account in the red');
-- Even a campaign that is running bills nothing, and is not in the inventory.
update public.ad_campaigns set status = 'ACTIVE' where id = pg_temp.id('CA');
set local role anon;
select pg_temp.check(pg_temp.unit() is null, 'an account in the red has no ad in the inventory');
reset role;
set local role service_role;
select public.ads_ingest_events_v2(pg_temp.id('V'), 'PT', jsonb_build_array(
  jsonb_build_object('unit_id', pg_temp.id('UA'), 'event_type', 'IMPRESSION', 'idempotency_key', 'h-imp-1', 'placement', 'FEED'),
  jsonb_build_object('unit_id', pg_temp.id('UA'), 'event_type', 'LINK_CLICK', 'idempotency_key', 'h-clk-1', 'placement', 'FEED')));
reset role;
select pg_temp.check((select bool_and(not billable and reject_reason = 'balance_negative') and count(*) = 2
                        from public.ad_delivery_events where idempotency_key in ('h-imp-1', 'h-clk-1')), 'ingestion bills nothing for an account in the red');
-- A deposit that settles the balance lifts every guard.
update public.ad_campaigns set status = 'PAUSED' where id = pg_temp.id('CA');
select public.ads_ledger_post(pg_temp.id('AA'), null, 'DEPOSIT', 4000, 'hardening-settle-0001', null, 'Settled', 1);
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.ads_set_campaign_paused(pg_temp.id('AA'), pg_temp.id('CA'), false) ->> 'status' = 'ACTIVE', 'a settled account resumes');
reset role;

-- ── 2. An adjustment replay must agree on its direction ───────────────────────────────────────
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_money(pg_temp.id('AA'), 'ADJUSTMENT', 1, 100, 'Correction test', 'adjust-key-h000000001');
select pg_temp.check((public.ads_admin_money(pg_temp.id('AA'), 'ADJUSTMENT', 1, 100, 'Correction test', 'adjust-key-h000000001') ->> 'replayed')::boolean, 'the same adjustment replays');
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'ADJUSTMENT', -1, 100, 'Correction test', 'adjust-key-h000000001')$q$, pg_temp.id('AA')), 'reused with different parameters');
reset role;

-- ── 3. Separation of duties ─────────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.D1', (public.ads_request_manual_deposit(pg_temp.id('AA'), 5000) ->> 'id'), false);
select set_config('test.D2', (public.ads_request_manual_deposit(pg_temp.id('AA'), 6000) ->> 'id'), false);
reset role;
insert into public.ad_account_members (ad_account_id, user_id, role) values (pg_temp.id('AA'), pg_temp.id('X'), 'ANALYST');
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'CREDIT', 1, 500000, 'Own account', 'own-credit-key-000001')$q$, pg_temp.id('AA')), 'account they belong to');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'own-confirm-key-00001', 5000, 'EUR', 'none')$q$, pg_temp.id('D1')), 'handled by another administrator');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Rejecting my own')$q$, pg_temp.id('D2')), 'handled by another administrator');
reset role;
delete from public.ad_account_members where ad_account_id = pg_temp.id('AA') and user_id = pg_temp.id('X');
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((public.ads_admin_confirm_manual_deposit(pg_temp.id('D1'), 'other-confirm-key-001', 5000, 'EUR', 'none') ->> 'ok')::boolean, 'an administrator outside the account confirms');
select pg_temp.check((public.ads_admin_reject_manual_deposit(pg_temp.id('D2'), 'No transfer arrived') ->> 'ok')::boolean, 'and rejects');
reset role;

-- ── 5. Recording a lost dispute ─────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.PAY2', (public.ads_begin_deposit(pg_temp.id('AA'), 2000) ->> 'payment_id'), false);
reset role;
set local role service_role;
select public.ads_attach_payment_session(pg_temp.id('PAY2'), 'cs_test_session_h002');
select public.ads_complete_deposit(pg_temp.id('PAY2'), 'cs_test_session_h002', 2000, 'eur', 'pi_h2');
reset role;
select set_config('test.BEFORE', pg_temp.avail()::text, false);
select pg_temp.check(not has_function_privilege('anon', 'public.ads_admin_record_dispute_loss(uuid,text)', 'execute'), 'anon cannot record a dispute');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_record_dispute_loss(%L, 'Bank kept it')$q$, pg_temp.id('PAY2')), 'permission|staff|admin|not allowed|42501');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_record_dispute_loss(%L, 'Bank kept it')$q$, pg_temp.id('PAY2')), 'no dispute on record');
reset role;
set local role service_role;
select public.ads_hold_account(pg_temp.id('PAY2'), 'dispute');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_record_dispute_loss(%L, 'x')$q$, pg_temp.id('PAY2')), 'a reason is required');
select pg_temp.check((public.ads_admin_record_dispute_loss(pg_temp.id('PAY2'), 'Dispute lost at the bank') ->> 'reversed_cents')::int = 2000, 'the lost dispute is recorded');
select pg_temp.check((public.ads_admin_record_dispute_loss(pg_temp.id('PAY2'), 'Dispute lost at the bank') ->> 'replayed')::boolean, 'a second call reverses nothing');
reset role;
select pg_temp.check(pg_temp.avail() = current_setting('test.BEFORE')::bigint - 2000, 'the ledger lost the disputed amount once');
select pg_temp.check((select status from public.ad_payments where id = pg_temp.id('PAY2')) = 'DISPUTED', 'the payment is marked disputed');
select pg_temp.check((select count(*) from public.ad_audit_logs where action = 'billing.dispute_lost' and target_id = pg_temp.id('PAY2')) = 1, 'audited once, as staff');

-- ── 4. One bank claim, one delivery ───────────────────────────────────────────────────────────
-- The local databases carry no full payment_claims / ai_subscriptions (the shims lack the amount, the
-- currency and ai_subscriptions.payment_claim_id), so the claim case is exercised by the production
-- rehearsal; here only the guard's presence is pinned.
select pg_temp.check((select prosrc from pg_proc where oid = 'public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)'::regprocedure)
                     ~ 'ai_subscriptions s where s.payment_claim_id', 'a claim that paid an AI plan is refused');

do $$ begin raise notice 'ALL ADS HARDENING TESTS PASSED'; end $$;
rollback;
