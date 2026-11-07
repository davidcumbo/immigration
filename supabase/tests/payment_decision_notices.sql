-- The member is told when staff approve or reject a payment request — the rules of
-- 20261107100000_payment_decision_notices.sql as executable checks, on the HIMMIH TRIP tables
-- (plans, credit packs, "Já paguei" claims). The Ads deposits have their own suite
-- (payment_decision_notices_ads.sql, run_ads_db_tests.sh); the other languages are proven in
-- payment_decision_notices_languages.sql (run_platform_db_tests.sh, where the catalogue lives).
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh),
-- after the migration was applied twice and every other suite ran with it in place.
--
--   ACL       the four functions are closed to client roles; one trigger per table, on status only
--   APPROVE   one notice to the right member: type, title, text with the plan / credits / amount and
--             the reference, the date a plan is active until, the link
--   REJECT    one notice, with the staff note (or without one)
--   NOTHING   a member's cancel, the card flow's 'superseded', a refund, a plan change on a waiting
--             request, an update that keeps the status, a decision applied again: no notice
--   SAFETY    a notice the table refuses is written without the note; one it still refuses is given
--             up — the decision always commits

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
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
-- The notices of one member, of one type.
create function pg_temp.notices(p_user text, p_type text) returns integer language sql as $$
  select count(*)::integer from public.notifications where user_id = pg_temp.id(p_user) and type = p_type;
$$;
create function pg_temp.notice(p_user text, p_type text) returns public.notifications language sql as $$
  select n from public.notifications n where n.user_id = pg_temp.id(p_user) and n.type = p_type order by n.created_at desc limit 1;
$$;
create function pg_temp.decision_notices() returns integer language sql as $$
  select count(*)::integer from public.notifications where dedupe_key like 'payment\_decision:%';
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ── ACL ───────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_function_privilege(r, f, 'execute'), f || ' closed to ' || r)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.notice_payment_decision(text, text, text, text, text, text)',
                    'public.notify_payment_decision(uuid, text, text, text, text, text, text, text, text)',
                    'public.notify_payment_decision_plan()', 'public.notify_payment_decision_credits()',
                    'public.notify_payment_decision_claim()', 'public.notify_payment_decision_ad_deposit()']) f;
select pg_temp.check((select count(*) = 3 from pg_trigger t
                       where t.tgname = 'payment_decision_notice' and not t.tgisinternal
                         and t.tgrelid in ('public.ai_subscription_requests'::regclass, 'public.ai_credit_purchase_requests'::regclass, 'public.payment_claims'::regclass)
                         and t.tgattr::text = (select attnum::text from pg_attribute where attrelid = t.tgrelid and attname = 'status')),
  'one trigger per table, on the status column only');

-- ── Seed ──────────────────────────────────────────────────────────────────────────────────────
-- A, B: plans. C, D: credit packs. E: claims. S: staff (admin).
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'D', 'E', 'S'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@notices.invalid');
    insert into public.profiles (id, full_name, role) values (v, 'Membro ' || n, case when n = 'S' then 'admin' else 'user' end);
  end loop;
  perform set_config('test.PASS', (select id::text from public.ai_plans where code = 'passaporte'), false);
  perform set_config('test.VISA', (select id::text from public.ai_plans where code = 'visa'), false);
  insert into public.ai_credit_packages (name, credits_amount, price_cents, currency, sort_order) values ('Avisos 40', 40, 600, 'eur', 1);
  perform set_config('test.PK', (select id::text from public.ai_credit_packages where name = 'Avisos 40'), false);
end $$;
select set_config('test.BEFORE', pg_temp.decision_notices()::text, false);

-- ── Plans ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
-- Changing the plan of a waiting request is not a decision.
select public.ai_request_subscription(pg_temp.id('VISA'), 1);
reset role;
select pg_temp.check(pg_temp.notices('A', 'payment_plan_approved') + pg_temp.notices('A', 'payment_plan_rejected') = 0, 'asking and changing the plan: no notice');
select set_config('test.RA', (select id::text from public.ai_subscription_requests where user_id = pg_temp.id('A') and status = 'pending'), false);
select set_config('test.REFA', (select reference from public.ai_subscription_requests where id = pg_temp.id('RA')), false);
select pg_temp.check(current_setting('test.REFA') ~ '^HP-', 'the request has its HP- reference: ' || current_setting('test.REFA'));

select pg_temp.act('S'); set local role authenticated;
select public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('VISA'), 1, pg_temp.id('RA'), null, 'pago');
reset role;
do $$
declare
  n public.notifications := pg_temp.notice('A', 'payment_plan_approved');
  v_until text := (select to_char(s.current_period_end at time zone 'UTC', 'DD/MM/YYYY') from public.ai_subscriptions s
                    where s.id = (select subscription_id from public.ai_subscription_requests where id = pg_temp.id('RA')));
begin
  perform pg_temp.check(pg_temp.notices('A', 'payment_plan_approved') = 1, 'approve: one notice to the member');
  perform pg_temp.check(n.title = 'Plano Visa ativo', 'approve title: ' || n.title);
  perform pg_temp.check(n.content = 'O pedido do plano Visa (referência ' || current_setting('test.REFA') || ') foi aprovado. O plano está ativo até ' || v_until || '.',
    'approve text: ' || n.content);
  perform pg_temp.check(n.link_path = '/credits' and n.status = 'sent' and not n.is_read
    and n.dedupe_key = 'payment_decision:ai_subscription_requests:' || pg_temp.id('RA')::text || ':approved', 'approve link, status and key');
  perform pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('S') and dedupe_key like 'payment\_decision:%') = 0, 'staff are not told their own decision');
end $$;
-- Applied again (staff renew the same plan, nothing pending): no second notice. A status update that keeps the
-- status: none. The trigger firing again on the same decision (back to pending and approved again): the key holds.
select pg_temp.act('S'); set local role authenticated;
select public.ai_admin_activate_subscription(pg_temp.id('A'), pg_temp.id('VISA'), 1, pg_temp.id('RA'));
reset role;
update public.ai_subscription_requests set status = 'approved', handled_note = 'retocado' where id = pg_temp.id('RA');
update public.ai_subscription_requests set status = 'pending' where id = pg_temp.id('RA');
update public.ai_subscription_requests set status = 'approved' where id = pg_temp.id('RA');
select pg_temp.check(pg_temp.notices('A', 'payment_plan_approved') = 1, 'a decision applied again writes no second notice');
update public.ai_subscription_requests set status = 'superseded' where id = pg_temp.id('RA');
select pg_temp.check(pg_temp.notices('A', 'payment_plan_approved') + pg_temp.notices('A', 'payment_plan_rejected') = 1, 'superseded (the card flow): no notice');

-- Rejected with a note.
select pg_temp.act('B'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 2);
reset role;
select set_config('test.RB', (select id::text from public.ai_subscription_requests where user_id = pg_temp.id('B') and status = 'pending'), false);
select pg_temp.act('S'); set local role authenticated;
select public.ai_admin_reject_request(pg_temp.id('RB'), '  transferência
não recebida  ');
-- Rejecting again: not pending, nothing changes.
select public.ai_admin_reject_request(pg_temp.id('RB'), 'outra vez');
reset role;
select pg_temp.check(pg_temp.notices('B', 'payment_plan_rejected') = 1, 'reject: one notice');
select pg_temp.check((pg_temp.notice('B', 'payment_plan_rejected')).title = 'Pedido de plano recusado', 'reject title');
select pg_temp.check((pg_temp.notice('B', 'payment_plan_rejected')).content = 'O pedido do plano Passaporte (referência '
  || (select reference from public.ai_subscription_requests where id = pg_temp.id('RB')) || ') foi recusado: transferência não recebida',
  'reject text carries the note on one line: ' || (pg_temp.notice('B', 'payment_plan_rejected')).content);

-- The member cancels: no notice.
select pg_temp.act('C'); set local role authenticated;
select public.ai_request_subscription(pg_temp.id('PASS'), 1);
select public.ai_cancel_my_request();
reset role;
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('C')) = 0, 'a member''s cancel: no notice');

-- ── Credit packs ──────────────────────────────────────────────────────────────────────────────
select pg_temp.act('C'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
reset role;
select set_config('test.KC', (select id::text from public.ai_credit_purchase_requests where user_id = pg_temp.id('C') and status = 'pending'), false);
select pg_temp.act('S'); set local role authenticated;
select public.ai_admin_fulfill_credit_purchase(pg_temp.id('C'), pg_temp.id('PK'), pg_temp.id('KC'));
reset role;
select pg_temp.check(pg_temp.notices('C', 'payment_credits_approved') = 1, 'credits approved: one notice');
select pg_temp.check((pg_temp.notice('C', 'payment_credits_approved')).title = 'Créditos adicionados'
  and (pg_temp.notice('C', 'payment_credits_approved')).content = 'O pedido de 40 créditos (referência '
      || (select reference from public.ai_credit_purchase_requests where id = pg_temp.id('KC')) || ') foi aprovado. Os créditos já estão no seu saldo.'
  and (pg_temp.notice('C', 'payment_credits_approved')).link_path = '/credits',
  'credits approved text: ' || (pg_temp.notice('C', 'payment_credits_approved')).content);

-- Rejected without a note; then a request the member cancels.
select pg_temp.act('D'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
reset role;
select set_config('test.KD', (select id::text from public.ai_credit_purchase_requests where user_id = pg_temp.id('D') and status = 'pending'), false);
select pg_temp.act('S'); set local role authenticated;
select public.ai_admin_reject_credit_request(pg_temp.id('KD'));
reset role;
select pg_temp.check(pg_temp.notices('D', 'payment_credits_rejected') = 1
  and (pg_temp.notice('D', 'payment_credits_rejected')).title = 'Pedido de créditos recusado'
  and (pg_temp.notice('D', 'payment_credits_rejected')).content = 'O pedido de 40 créditos (referência '
      || (select reference from public.ai_credit_purchase_requests where id = pg_temp.id('KD')) || ') foi recusado.',
  'credits rejected without a note: ' || (pg_temp.notice('D', 'payment_credits_rejected')).content);
select pg_temp.act('D'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
select public.ai_cancel_my_credit_request();
reset role;
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('D')) = 1, 'a cancelled credit request: no notice');
-- A request without a reference (written before references existed) reads without one.
insert into public.ai_credit_purchase_requests (user_id, package_id, credits_amount, status) values (pg_temp.id('D'), pg_temp.id('PK'), 40, 'pending');
update public.ai_credit_purchase_requests set reference = null where user_id = pg_temp.id('D') and status = 'pending';
update public.ai_credit_purchase_requests set status = 'rejected', handled_note = 'Duplicado' where user_id = pg_temp.id('D') and status = 'pending';
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('D') and type = 'payment_credits_rejected'
                       and content = 'O pedido de 40 créditos foi recusado: Duplicado'), 'no reference: the text reads without one');

-- ── "Já paguei" claims ────────────────────────────────────────────────────────────────────────
-- (fin_verify_payment_claim / fin_reject_payment_claim are not in this database: their writes are.)
insert into public.payment_claims (user_id, amount_claimed, currency, note, reference)
values (pg_temp.id('E'), 14.99, 'EUR', 'transferi', 'HT-MEMBRO-E-7Q2K91');
insert into public.payment_claims (user_id, amount_claimed, currency) values (pg_temp.id('E'), 3, 'USD');
insert into public.payment_claims (user_id, amount_claimed, currency) values (pg_temp.id('E'), 500, 'AOA');
select set_config('test.CL1', (select id::text from public.payment_claims where user_id = pg_temp.id('E') and currency = 'EUR'), false);
select set_config('test.CL2', (select id::text from public.payment_claims where user_id = pg_temp.id('E') and currency = 'USD'), false);
select set_config('test.CL3', (select id::text from public.payment_claims where user_id = pg_temp.id('E') and currency = 'AOA'), false);
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('E')) = 0, 'claiming: no notice');
update public.payment_claims set status = 'verified', reviewed_by = pg_temp.id('S'), reviewed_at = now(), review_note = 'ok'
 where id = pg_temp.id('CL1') and status = 'claimed';
select pg_temp.check(pg_temp.notices('E', 'payment_claim_approved') = 1
  and (pg_temp.notice('E', 'payment_claim_approved')).title = 'Pagamento confirmado'
  and (pg_temp.notice('E', 'payment_claim_approved')).content = 'O seu pagamento de 14.99 EUR (referência HT-MEMBRO-E-7Q2K91) foi confirmado.'
  and (pg_temp.notice('E', 'payment_claim_approved')).link_path = '/messages?type=admin',
  'claim verified: ' || (pg_temp.notice('E', 'payment_claim_approved')).content);
-- A refund of the verified claim is not a decision on a request.
update public.payment_claims set status = 'refunded' where id = pg_temp.id('CL1');
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('E')) = 1, 'a refund: no notice');
update public.payment_claims set status = 'rejected', reviewed_by = pg_temp.id('S'), reviewed_at = now(), review_note = 'Valor diferente do extrato.'
 where id = pg_temp.id('CL2') and status = 'claimed';
select pg_temp.check(pg_temp.notices('E', 'payment_claim_rejected') = 1
  and (pg_temp.notice('E', 'payment_claim_rejected')).title = 'Pagamento não confirmado'
  and (pg_temp.notice('E', 'payment_claim_rejected')).content = 'O seu pagamento de 3.00 USD não foi confirmado: Valor diferente do extrato.',
  'claim rejected with a note, no reference: ' || (pg_temp.notice('E', 'payment_claim_rejected')).content);

-- ── SAFETY ────────────────────────────────────────────────────────────────────────────────────
-- The table refuses the note (as the platform's text guard would a forbidden text): the notice goes without it.
alter table public.notifications add constraint pg_temp_no_forbidden check (content not like '%PROIBIDO%') not valid;
update public.payment_claims set status = 'rejected', review_note = 'texto PROIBIDO' where id = pg_temp.id('CL3');
select pg_temp.check((select status from public.payment_claims where id = pg_temp.id('CL3')) = 'rejected', 'the decision commits');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('E') and type = 'payment_claim_rejected'
                       and content = 'O seu pagamento de 500.00 AOA não foi confirmado.'), 'the refused note is left out, the notice is written');
alter table public.notifications drop constraint pg_temp_no_forbidden;
-- Refused even without the note: the decision still commits, no notice.
alter table public.notifications add constraint pg_temp_no_credits check (type <> 'payment_credits_approved') not valid;
select pg_temp.act('D'); set local role authenticated;
select public.ai_request_credit_purchase(pg_temp.id('PK'));
reset role;
select pg_temp.act('S'); set local role authenticated;
select public.ai_admin_fulfill_credit_purchase(pg_temp.id('D'), pg_temp.id('PK'),
  (select id from public.ai_credit_purchase_requests where user_id = pg_temp.id('D') and status = 'pending'));
reset role;
select pg_temp.check((select count(*) = 1 from public.ai_credit_purchase_requests where user_id = pg_temp.id('D') and status = 'approved'), 'the approval commits');
select pg_temp.check(pg_temp.notices('D', 'payment_credits_approved') = 0, 'and the notice is given up');
alter table public.notifications drop constraint pg_temp_no_credits;

select pg_temp.check(pg_temp.decision_notices() - current_setting('test.BEFORE')::integer = 8, 'eight notices for the eight decisions that wrote one: '
  || (pg_temp.decision_notices() - current_setting('test.BEFORE')::integer));

select 'ALL PAYMENT DECISION NOTICE TESTS PASSED';
rollback;
