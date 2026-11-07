-- The payment decision notices (20261107100000_payment_decision_notices.sql) in the reader's language:
-- every text notice_payment_decision() writes is matched by the catalogue of 20261106190200 and comes
-- out in en/fr/es/sw with the data (plan, credits, amount, reference, staff note) carried over.
-- The notices are written through the migration's own writer (notify_payment_decision), so what the
-- triggers write and what is translated cannot drift apart. Runs in BEGIN ... ROLLBACK on a DISPOSABLE
-- database (supabase/tests/run_platform_db_tests.sh), after the migration was applied twice; the
-- catalogue-wide rules (patterns compile, groups, four languages) are notifications_languages.sql's,
-- run again after this migration.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.usr(p_lang text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, preferred_language) values (v, 'Pessoa ' || p_lang, p_lang);
  return v;
end $$;
-- One decision notice, written as the triggers write it; returns what was stored.
create function pg_temp.notify(p_user uuid, p_kind text, p_decision text, p_subject text, p_reference text, p_detail text, p_note text)
returns table(type text, title text, content text) language plpgsql as $$
declare v_key text := 'langtest:' || gen_random_uuid()::text;
begin
  perform public.notify_payment_decision(p_user, p_kind, p_decision, p_subject, p_reference, p_detail, p_note, '/credits', v_key);
  return query select n.type, n.title, n.content from public.notifications n where n.dedupe_key = v_key;
end $$;

select pg_temp.check((select count(*) from public.notification_translations where type like 'payment\_%') = 31 * 4,
  'thirty-one patterns, four languages each: ' || (select count(*) from public.notification_translations where type like 'payment\_%'));

do $$
declare
  v_pt uuid := pg_temp.usr('pt');
  v_en uuid := pg_temp.usr('en');
  v_fr uuid := pg_temp.usr('fr');
  v_es uuid := pg_temp.usr('es');
  v_sw uuid := pg_temp.usr('sw');
  r record;
begin
  -- Portuguese stays as written.
  select * into r from pg_temp.notify(v_pt, 'plan', 'approved', 'Visa', 'HP-ANA-7Q2K91', '06/02/2027', null);
  perform pg_temp.check(r.type = 'payment_plan_approved' and r.title = 'Plano Visa ativo'
    and r.content = 'O pedido do plano Visa (referência HP-ANA-7Q2K91) foi aprovado. O plano está ativo até 06/02/2027.', 'pt plan approved: ' || r.content);

  -- Plans
  select * into r from pg_temp.notify(v_en, 'plan', 'approved', 'Visa', 'HP-ANA-7Q2K91', '06/02/2027', null);
  perform pg_temp.check(r.title = 'Visa plan active'
    and r.content = 'Your request for the Visa plan (reference HP-ANA-7Q2K91) was approved. The plan is active until 06/02/2027.', 'en plan approved: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'plan', 'approved', 'Passaporte', null, '06/12/2026', null);
  perform pg_temp.check(r.title = 'Mpango wa Passaporte unatumika'
    and r.content = 'Ombi lako la mpango wa Passaporte limeidhinishwa. Mpango unatumika hadi 06/12/2026.', 'sw plan approved, no reference: ' || r.content);
  select * into r from pg_temp.notify(v_fr, 'plan', 'approved', 'Visa', 'HP-ANA-7Q2K91', null, null);
  perform pg_temp.check(r.content = 'Votre demande du forfait Visa (référence HP-ANA-7Q2K91) a été approuvée.', 'fr plan approved, no date: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'plan', 'rejected', 'Visa', 'HP-ANA-7Q2K91', null, 'transferência não recebida');
  perform pg_temp.check(r.title = 'Ombi la mpango limekataliwa'
    and r.content = 'Ombi lako la mpango wa Visa (kumbukumbu HP-ANA-7Q2K91) limekataliwa: transferência não recebida', 'sw plan rejected, note kept: ' || r.content);
  select * into r from pg_temp.notify(v_es, 'plan', 'rejected', 'Visa', null, null, null);
  perform pg_temp.check(r.title = 'Solicitud de plan rechazada' and r.content = 'Su solicitud del plan Visa fue rechazada.', 'es plan rejected, bare: ' || r.content);
  select * into r from pg_temp.notify(v_en, 'plan', 'rejected', 'Visa', null, null, 'Valor errado');
  perform pg_temp.check(r.content = 'Your request for the Visa plan was declined: Valor errado', 'en plan rejected, note only: ' || r.content);
  select * into r from pg_temp.notify(v_fr, 'plan', 'rejected', 'Visa', 'HP-ANA-7Q2K91', null, null);
  perform pg_temp.check(r.content = 'Votre demande du forfait Visa (référence HP-ANA-7Q2K91) a été refusée.', 'fr plan rejected, reference only: ' || r.content);

  -- Credit packs
  select * into r from pg_temp.notify(v_en, 'credits', 'approved', '40', 'HK-ANA-7Q2K91', null, null);
  perform pg_temp.check(r.title = 'Credits added'
    and r.content = 'Your request for 40 credits (reference HK-ANA-7Q2K91) was approved. The credits are already in your balance.', 'en credits approved: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'credits', 'approved', '40', null, null, null);
  perform pg_temp.check(r.title = 'Krediti zimeongezwa' and r.content = 'Ombi lako la krediti 40 limeidhinishwa. Krediti tayari ziko kwenye salio lako.', 'sw credits approved: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'credits', 'rejected', '40', 'HK-ANA-7Q2K91', null, 'Duplicado');
  perform pg_temp.check(r.title = 'Ombi la krediti limekataliwa' and r.content = 'Ombi lako la krediti 40 (kumbukumbu HK-ANA-7Q2K91) limekataliwa: Duplicado', 'sw credits rejected: ' || r.content);
  select * into r from pg_temp.notify(v_es, 'credits', 'rejected', '40', 'HK-ANA-7Q2K91', null, null);
  perform pg_temp.check(r.content = 'Su solicitud de 40 créditos (referencia HK-ANA-7Q2K91) fue rechazada.', 'es credits rejected: ' || r.content);
  select * into r from pg_temp.notify(v_fr, 'credits', 'rejected', '40', null, null, 'Doublon');
  perform pg_temp.check(r.content = 'Votre demande de 40 crédits a été refusée : Doublon', 'fr credits rejected, note only: ' || r.content);
  select * into r from pg_temp.notify(v_en, 'credits', 'rejected', '40', null, null, null);
  perform pg_temp.check(r.content = 'Your request for 40 credits was declined.', 'en credits rejected, bare: ' || r.content);

  -- "Já paguei" claims
  select * into r from pg_temp.notify(v_en, 'claim', 'approved', '14.99 EUR', 'HT-ANA-7Q2K91', null, null);
  perform pg_temp.check(r.title = 'Payment confirmed' and r.content = 'Your payment of 14.99 EUR (reference HT-ANA-7Q2K91) was confirmed.', 'en claim approved: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'claim', 'approved', '3.00 USD', null, null, null);
  perform pg_temp.check(r.title = 'Malipo yamethibitishwa' and r.content = 'Malipo yako ya 3.00 USD yamethibitishwa.', 'sw claim approved: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'claim', 'rejected', '14.99 EUR', 'HT-ANA-7Q2K91', null, 'Valor diferente do extrato.');
  perform pg_temp.check(r.title = 'Malipo hayajathibitishwa'
    and r.content = 'Malipo yako ya 14.99 EUR (kumbukumbu HT-ANA-7Q2K91) hayajathibitishwa: Valor diferente do extrato.', 'sw claim rejected: ' || r.content);
  select * into r from pg_temp.notify(v_fr, 'claim', 'rejected', '14.99 EUR', 'HT-ANA-7Q2K91', null, null);
  perform pg_temp.check(r.content = 'Votre paiement de 14.99 EUR (référence HT-ANA-7Q2K91) n''a pas été confirmé.', 'fr claim rejected: ' || r.content);
  select * into r from pg_temp.notify(v_es, 'claim', 'rejected', '500.00 AOA', null, null, 'Sem comprovativo');
  perform pg_temp.check(r.content = 'Su pago de 500.00 AOA no fue confirmado: Sem comprovativo', 'es claim rejected, note only: ' || r.content);
  select * into r from pg_temp.notify(v_en, 'claim', 'rejected', '500.00 AOA', null, null, null);
  perform pg_temp.check(r.content = 'Your payment of 500.00 AOA was not confirmed.', 'en claim rejected, bare: ' || r.content);

  -- HIMMIH Ads deposits (the reference as the registry writes it: prefix, code, name, stamp)
  select * into r from pg_temp.notify(v_en, 'ad_deposit', 'approved', '48.00 EUR', 'HA-7Q2K91-USER-A-20261107101500', null, null);
  perform pg_temp.check(r.title = 'Deposit confirmed on HIMMIH Ads'
    and r.content = 'We received 48.00 EUR for transfer HA-7Q2K91-USER-A-20261107101500. The amount is already in your HIMMIH Ads account balance.', 'en ad deposit approved: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'ad_deposit', 'approved', '48.00 EUR', 'HA-7Q2K91-USER-A-20261107101500', null, null);
  perform pg_temp.check(r.title = 'Amana imethibitishwa kwenye HIMMIH Ads'
    and r.content = 'Tumepokea 48.00 EUR kwa uhamisho HA-7Q2K91-USER-A-20261107101500. Kiasi tayari kiko kwenye salio la akaunti yako ya HIMMIH Ads.', 'sw ad deposit approved: ' || r.content);
  select * into r from pg_temp.notify(v_fr, 'ad_deposit', 'rejected', '70.00 EUR', 'HA-7Q2K91-USER-A-20261107101500', null, 'Nothing arrived with this reference');
  perform pg_temp.check(r.title = 'Dépôt refusé sur HIMMIH Ads'
    and r.content = 'Le dépôt de 70.00 EUR par le virement HA-7Q2K91-USER-A-20261107101500 a été refusé : Nothing arrived with this reference', 'fr ad deposit rejected: ' || r.content);
  select * into r from pg_temp.notify(v_es, 'ad_deposit', 'rejected', '70.00 EUR', 'HA-7Q2K91-USER-A-20261107101500', null, null);
  perform pg_temp.check(r.content = 'El depósito de 70.00 EUR por la transferencia HA-7Q2K91-USER-A-20261107101500 fue rechazado.', 'es ad deposit rejected, bare: ' || r.content);

  -- Every one of the eight titles exists in every language.
  perform pg_temp.check((select count(distinct type) from public.notification_translations where type like 'payment\_%' and field = 'title') = 8, 'eight titles');
end $$;

-- A staff note that happens to look like a template ("foi aprovado.") is data, kept as written.
do $$
declare v uuid := pg_temp.usr('en'); r record;
begin
  select * into r from pg_temp.notify(v, 'credits', 'rejected', '40', 'HK-ANA-7Q2K91', null, 'o pedido foi aprovado. Os créditos já estão no seu saldo.');
  perform pg_temp.check(r.content = 'Your request for 40 credits (reference HK-ANA-7Q2K91) was declined: o pedido foi aprovado. Os créditos já estão no seu saldo.', 'note kept: ' || r.content);
end $$;

rollback;
\echo ALL PAYMENT DECISION NOTICE LANGUAGE TESTS PASSED
