-- Panfilo.ai for business (20261106160100_himmih_business_panfilo.sql): the switch, who may use it,
-- the platform's caps, reserve → settle → release, the organization's credits, buying them, what the
-- assistant reads about the organization, and HIMMIH staff's controls.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_business_db_tests.sh).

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
/** The SQLSTATE and DETAIL a statement raises ("" when it raises nothing). */
create function pg_temp.failure(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_detail text;
begin
  execute p_sql;
  return '';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_detail = pg_exception_detail;
  return v_state || '|' || coalesce(v_detail, '');
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
/** A typical turn: 6 000 prompt tokens, at most 4 096 out, on the journey model (3 credits). */
create function pg_temp.begin_turn(p_org uuid) returns jsonb language sql as $$
  select public.business_ai_begin_turn(p_org, 'glm_chat', '@cf/zai-org/glm-5.3-flash', 6000, 4096);
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of OA (verified).  N: its ANALYST.  R: its RECRUITER.  B: its BILLING_MANAGER.  M: a plain member.
-- Y: owner of OY.  S: HIMMIH Business reviewer.  X: HIMMIH Business administrator.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'N', 'R', 'B', 'M', 'Y', 'S', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@panfilo-test.invalid');
    insert into public.profiles (id, full_name, username) values (v, 'User ' || n, 'pf_' || lower(n) || left(v::text, 6));
  end loop;
  insert into public.user_roles (user_id, business_role) values (pg_temp.id('S'), 'reviewer'), (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set business_role = excluded.business_role;
  update public.business_settings set value = 'true' where key in ('business.enabled', 'business.talent.enabled', 'business.market.enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Travel', 'A Travel Lda', 'TRAVEL_AGENCY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('Y'); set local role authenticated;
select set_config('test.OY', (public.business_create_organization('Y School', 'Y School Lda', 'SCHOOL', 'PT', '501964843') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('N'), 'ANALYST'), (pg_temp.id('OA'), pg_temp.id('R'), 'RECRUITER'),
  (pg_temp.id('OA'), pg_temp.id('B'), 'BILLING_MANAGER'), (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
update public.organizations set verification_status = 'VERIFIED' where id in (pg_temp.id('OA'), pg_temp.id('OY'));
insert into public.talent_jobs (organization_id, title, description, employment_type, workplace, country_code, status, published_at)
values (pg_temp.id('OA'), 'Tour guide', repeat('Guide travellers around Lisbon. ', 3), 'FULL_TIME', 'ONSITE', 'PT', 'OPEN', now());

-- ── 1. Off, then who may use it ────────────────────────────────────────────────────────
select pg_temp.check((select value = 'false'::jsonb from public.business_settings where key = 'business.panfilo.enabled'), 'Panfilo.ai for business starts OFF');
select pg_temp.check((select bool_and(ai_plan_code = 'visa') from public.business_plans), 'every plan has the VISA caps of the platform by default');
select pg_temp.check(public.business_role_allows('ANALYST', 'panfilo.use') and public.business_role_allows('SALES_MANAGER', 'panfilo.use')
                     and not public.business_role_allows('MEMBER', 'panfilo.use')
                     and not coalesce(public.business_role_allows(null, 'panfilo.use'), false), 'every role but MEMBER');
select pg_temp.check(public.business_role_allows('BILLING_MANAGER', 'billing.manage') and public.business_role_allows('HIRING_MANAGER', 'relocation.manage'),
                     'the older permissions are untouched');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select pg_temp.begin_turn(%L)$q$, pg_temp.id('OA')), 'not open yet');
select pg_temp.check((public.business_panfilo_status(pg_temp.id('OA')) ->> 'enabled')::boolean = false, 'status says it is off');
reset role;
update public.business_settings set value = 'true' where key = 'business.panfilo.enabled';
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select pg_temp.begin_turn(%L)$q$, pg_temp.id('OA')), 'does not allow');
select pg_temp.check((public.business_panfilo_status(pg_temp.id('OA')) ->> 'can_use')::boolean = false
                     and public.business_panfilo_status(pg_temp.id('OA')) -> 'usage' = 'null'::jsonb, 'a plain member sees it closed and no allowance');
reset role;
select pg_temp.act('Y'); set local role authenticated;
select pg_temp.expect_error(format($q$select pg_temp.begin_turn(%L)$q$, pg_temp.id('OA')), 'not found');
select pg_temp.expect_error(format($q$select public.business_panfilo_context(%L)$q$, pg_temp.id('OA')), 'not found');
reset role;

-- The ledger is the functions' alone.
set local role authenticated;
select pg_temp.expect_error($q$select * from public.business_ai_turns$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.business_ai_wallets$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_ai_move_credits(gen_random_uuid(), 100, 'grant', 'x', null, null)$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_credit_complete_checkout(gen_random_uuid(), 'cs_test_aaaaaaaa', 500, 'usd', null)$q$, 'permission denied');
reset role;

-- ── 2. Reserve → settle → release, on the platform's caps ──────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.T1', pg_temp.begin_turn(pg_temp.id('OA')) ->> 'reservation_id', false);
reset role;
select pg_temp.check((select held_units = 3 and source = 'plan' and status = 'held' from public.business_ai_turns where id = pg_temp.id('T1')),
                     '6 000 in + 4 096 out on GLM-5.3-Flash holds 3 credits of the plan');
select pg_temp.check((select units_used = 3 from public.business_ai_sessions where organization_id = pg_temp.id('OA')), 'counted in the session');
select pg_temp.act('R'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_ai_settle_turn(%L, 100, 10)$q$, pg_temp.id('T1')), 'not found');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_ai_settle_turn(pg_temp.id('T1'), 5000, 300) ->> 'returned_units')::integer = 2, 'charged what was used (1), the rest back (2)');
select pg_temp.check((public.business_ai_settle_turn(pg_temp.id('T1'), 5000, 300) ->> 'already_settled')::boolean, 'settling twice changes nothing');
select pg_temp.check((public.business_panfilo_status(pg_temp.id('OA')) -> 'usage' -> 'session' ->> 'used')::integer = 1
                     and (public.business_panfilo_status(pg_temp.id('OA')) -> 'usage' -> 'session' ->> 'limit')::integer = 300
                     and (public.business_panfilo_status(pg_temp.id('OA')) -> 'usage' -> 'week' ->> 'limit')::integer = 2500, 'the session and week the chat shows');
select set_config('test.T2', pg_temp.begin_turn(pg_temp.id('OA')) ->> 'reservation_id', false);
select pg_temp.check((public.business_ai_release_turn(pg_temp.id('T2'), 'no answer') ->> 'returned_units')::integer = 3, 'nothing produced: all back');
reset role;
select pg_temp.check((select units_used = 1 from public.business_ai_sessions where organization_id = pg_temp.id('OA')), 'session back to 1');
select pg_temp.act('N'); set local role authenticated;
select set_config('test.T3', pg_temp.begin_turn(pg_temp.id('OA')) ->> 'reservation_id', false);
reset role;
select pg_temp.check((select user_id = pg_temp.id('N') from public.business_ai_turns where id = pg_temp.id('T3')), 'an analyst uses the same allowance');
select pg_temp.check((select units_used = 4 from public.business_ai_sessions where organization_id = pg_temp.id('OA')), 'one allowance for the organization');

-- ── 3. Caps reached → credits; none → the member's refusal shape ───────────────────────
update public.ai_plans set session_limit = 5 where code = 'visa';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(pg_temp.failure(format($q$select pg_temp.begin_turn(%L)$q$, pg_temp.id('OA'))) like 'D0005|{"cost": 3, "balance": 0, "plan_code": "visa"%"limit_type": "session"%',
                     'the session cap, with what the notice needs');
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.business_admin_grant_credits(pg_temp.id('OA'), 10, 'Launch partner');
reset role;
select pg_temp.check((select balance = 10 from public.business_ai_wallets where organization_id = pg_temp.id('OA')), 'granted credits');
select pg_temp.act('A'); set local role authenticated;
select set_config('test.T4', pg_temp.begin_turn(pg_temp.id('OA')) ->> 'reservation_id', false);
reset role;
select pg_temp.check((select source = 'credits' from public.business_ai_turns where id = pg_temp.id('T4'))
                     and (select balance = 7 from public.business_ai_wallets where organization_id = pg_temp.id('OA')), 'past the cap, the wallet pays');
select pg_temp.act('A'); set local role authenticated;
select public.business_ai_settle_turn(pg_temp.id('T4'), 100, 10);
reset role;
select pg_temp.check((select balance = 9 from public.business_ai_wallets where organization_id = pg_temp.id('OA')), 'the difference back to the wallet');
-- A hold nobody settled counts at the reserved amount on the next turn.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.T5', pg_temp.begin_turn(pg_temp.id('OA')) ->> 'reservation_id', false);
reset role;
update public.business_ai_turns set expires_at = now() - interval '1 minute' where id = pg_temp.id('T5');
select pg_temp.act('A'); set local role authenticated;
select set_config('test.T6', pg_temp.begin_turn(pg_temp.id('OA')) ->> 'reservation_id', false);
reset role;
select pg_temp.check((select status = 'expired' and settled_units = held_units from public.business_ai_turns where id = pg_temp.id('T5')), 'expired at the hold');
update public.ai_plans set session_limit = 300 where code = 'visa';
-- An account with a verification pending gets the member's own veto.
select set_config('test.pending_compliance', 'true', false);
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(pg_temp.failure(format($q$select pg_temp.begin_turn(%L)$q$, pg_temp.id('OA'))) like 'D0006|%', 'compliance veto');
reset role;
select set_config('test.pending_compliance', 'false', false);

-- ── 4. Plans on: it needs a plan that includes it ──────────────────────────────────────
update public.business_settings set value = 'true' where key = 'business.plans.enabled';
update public.business_plans set includes_panfilo = false where code = 'passaport';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select pg_temp.begin_turn(%L)$q$, pg_temp.id('OA')), 'your plan does not include this');
select pg_temp.check((public.business_panfilo_status(pg_temp.id('OA')) ->> 'planned')::boolean = false, 'status says the plan does not include it');
reset role;
update public.business_plans set includes_panfilo = true where code = 'passaport';
update public.organization_plans set trial_ends_at = now() - interval '1 minute' where organization_id = pg_temp.id('OA');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select pg_temp.begin_turn(%L)$q$, pg_temp.id('OA')), 'needs an active HIMMIH Business plan');
reset role;
update public.organization_plans set trial_ends_at = now() + interval '20 days' where organization_id = pg_temp.id('OA');
-- The caps follow the plan: the free month's plan here (Passaport → the platform's VISA, or what HIMMIH chooses).
select pg_temp.act('X'); set local role authenticated;
select public.business_admin_set_plan_ai('passaport', 'passaporte');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_panfilo_status(pg_temp.id('OA')) -> 'usage' -> 'session' ->> 'limit')::integer = 150, 'Passaporte caps now');
reset role;

-- ── 5. What the assistant reads: by role, aggregates only ──────────────────────────────
select pg_temp.act('R'); set local role authenticated;
select pg_temp.check(public.business_panfilo_context(pg_temp.id('OA')) -> 'talent' -> 'open_jobs' -> 0 ->> 'title' = 'Tour guide', 'a recruiter reads the jobs');
select pg_temp.check(public.business_panfilo_context(pg_temp.id('OA')) -> 'market' = 'null'::jsonb, 'but not the shop');
reset role;
select pg_temp.act('N'); set local role authenticated;
select pg_temp.check(public.business_panfilo_context(pg_temp.id('OA')) -> 'talent' = 'null'::jsonb, 'an analyst reads no hiring');
select pg_temp.check(public.business_panfilo_context(pg_temp.id('OA')) -> 'market' ? 'last_30_days', 'and reads the shop');
select pg_temp.check((public.business_panfilo_context(pg_temp.id('OA')) -> 'team' ->> 'members')::integer = 5, 'the team in numbers');
select pg_temp.check(not (public.business_panfilo_context(pg_temp.id('OA'))::text ~* 'email|tax_id|@panfilo-test'), 'no e-mail or tax ID in what it reads');
reset role;
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_panfilo_context(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;

-- ── 6. Buying credits: by transfer, by card; refunds take them back ────────────────────
select pg_temp.act('R'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_credit_request_transfer(%L, 'growth')$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_panfilo_status(pg_temp.id('OA')) -> 'packs') = 3, 'three packs on sale');
select pg_temp.expect_error(format($q$select public.business_credit_request_transfer(%L, 'gold')$q$, pg_temp.id('OA')), 'credit pack is not available');
select set_config('test.CR1', public.business_credit_request_transfer(pg_temp.id('OA'), 'growth') ->> 'id', false);
select pg_temp.expect_error(format($q$select public.business_credit_request_transfer(%L, 'scale')$q$, pg_temp.id('OA')), 'credit request is already waiting');
select pg_temp.check(public.business_panfilo_status(pg_temp.id('OA')) -> 'pending_request' ->> 'reference' ~ '^HC-[0-9A-Z]{6}(-[A-Z]+)+-[0-9]{14}$', 'the reference to transfer with, with the requester''s name (20261106170000) and the moment (20261106170400)');
reset role;
select pg_temp.check((select credits = 10000 and amount_cents = 1800 and currency = 'USD' from public.business_credit_requests where id = pg_temp.id('CR1')), 'Growth: 10 000 credits for $18');
select pg_temp.check((select r.source = 'business_credit_requests' from public.payment_references r
                        join public.business_credit_requests q on q.reference = r.reference where q.id = pg_temp.id('CR1')),
  'the credits reference is in the platform-wide registry');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_admin_panfilo() -> 'requests') = 1, 'the reviewer sees the queue');
select pg_temp.expect_error(format($q$select public.business_admin_review_credit_request(%L, true)$q$, pg_temp.id('CR1')), 'not found');
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.business_admin_review_credit_request(pg_temp.id('CR1'), true, 'Transfer received');
reset role;
select pg_temp.check((select balance from public.business_ai_wallets where organization_id = pg_temp.id('OA')) >= 10000, 'credits in the wallet');
select pg_temp.check((select source = 'transfer' and credits = 10000 from public.business_credit_purchases where request_id = pg_temp.id('CR1')), 'purchase recorded');

select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_credit_begin_checkout(%L, 'starter')$q$, pg_temp.id('OA')), 'card payments are not open yet');
reset role;
update public.business_settings set value = 'true' where key = 'business.plans.cardPayments.enabled';
select pg_temp.act('B'); set local role authenticated;
select set_config('test.CC1', public.business_credit_begin_checkout(pg_temp.id('OA'), 'starter') ->> 'checkout_id', false);
select set_config('test.CC2', public.business_credit_begin_checkout(pg_temp.id('OA'), 'starter') ->> 'checkout_id', false);
reset role;
set local role service_role;
select pg_temp.check((public.business_credit_attach_checkout(pg_temp.id('CC1'), 'cs_test_cc1aaaaaaa') ->> 'ok')::boolean, 'attached');
select pg_temp.check(public.business_credit_complete_checkout(pg_temp.id('CC1'), 'cs_test_cc1aaaaaaa', 100, 'usd', 'pi_cc1aaaaaaaa') ->> 'reason' = 'amount_mismatch', 'another amount refused');
select public.business_credit_attach_checkout(pg_temp.id('CC2'), 'cs_test_cc2aaaaaaa');
select pg_temp.check((public.business_credit_complete_checkout(pg_temp.id('CC2'), 'cs_test_cc2aaaaaaa', 500, 'usd', 'pi_cc2aaaaaaaa') ->> 'ok')::boolean, 'paid');
select pg_temp.check(public.business_credit_complete_checkout(pg_temp.id('CC2'), 'cs_test_cc2aaaaaaa', 500, 'usd', 'pi_cc2aaaaaaaa') ->> 'already' = 'true', 'once');
reset role;
select set_config('test.balance_before', (select balance::text from public.business_ai_wallets where organization_id = pg_temp.id('OA')), false);
set local role service_role;
select pg_temp.check(public.business_credit_record_reversal('pi_unknownaaaaa', 500, 'refund', 'ch_1') ->> 'reason' = 'unknown_payment', 'not ours');
select pg_temp.check(public.business_credit_record_reversal('pi_cc2aaaaaaaa', 100, 'refund', 'ch_2') ->> 'partial' = 'true', 'a partial refund is only recorded');
select pg_temp.check((public.business_credit_record_reversal('pi_cc2aaaaaaaa', 500, 'dispute', 'dp_1') ->> 'ok')::boolean, 'a dispute takes the credits back');
reset role;
select pg_temp.check((select balance from public.business_ai_wallets where organization_id = pg_temp.id('OA')) = current_setting('test.balance_before')::integer - 2500,
                     'exactly the pack''s 2 500 credits');
select pg_temp.check((select status = 'reversed' and reversal_kind = 'dispute' from public.business_credit_purchases where stripe_payment_intent = 'pi_cc2aaaaaaaa'), 'marked');

-- ── 7. Staff: packs and their limits ───────────────────────────────────────────────────
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_save_credit_pack('mega', 'Mega', 100000, 15000, true, 40)$q$, 'not found');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_save_credit_pack('tiny', 'Tiny', 50, 100, true, 1)$q$, '100 to 10000000 credits');
select pg_temp.expect_error($q$select public.business_admin_set_plan_ai('visa', 'gold')$q$, 'one of the Panfilo.ai plans');
select public.business_admin_save_credit_pack('mega', 'Mega', 100000, 15000, true, 40);
select pg_temp.check(jsonb_array_length(public.business_admin_panfilo() -> 'packs') = 4 and jsonb_array_length(public.business_admin_panfilo() -> 'caps') = 2,
                     'the packs and the caps to choose from');
reset role;
select pg_temp.check(exists (select 1 from public.organization_audit_logs where action = 'panfilo.pack_created' and actor_kind = 'staff'), 'audited');

do $$ begin raise notice 'ALL BUSINESS PANFILO TESTS PASSED'; end $$;
rollback;
