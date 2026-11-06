-- Every notification and e-mail the database writes, in the reader's language — the rules of
-- 20261106190200_notifications_five_languages.sql as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh), after
-- the migration was applied twice.
--
--   ACL        the catalogue and the rollback closed to every client role; the trigger function and the
--              Kiswahili renderer not callable by them
--   CATALOGUE  every pattern compiles and is anchored; every template refers only to groups its pattern
--              has; every Portuguese template has en/fr/es/sw (Kiswahili alone where the producer already
--              writes en/fr/es)
--   TRIGGER    a Portuguese reader's row is untouched; en/fr/es/sw readers get the message in their
--              language with the data (names, references, dates, notes) carried over; a text nothing
--              matches (a community message, a staff note) is kept; no profile, no type: untouched
--   E-MAILS    every kind render_notification_email knows renders in Kiswahili; the other languages are
--              as they were; booking notices keep 'sw'; the two-factor recovery e-mail has its lines

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.usr(p_lang text, p_ui text default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, preferred_language, language) values (v, 'Pessoa ' || coalesce(p_lang, '-'), p_lang, p_ui);
  return v;
end $$;
-- Writes one notification the way a producer does and returns what was stored.
create function pg_temp.notify(p_user uuid, p_type text, p_title text, p_content text)
returns table(title text, content text) language plpgsql as $$
declare v_id uuid;
begin
  insert into public.notifications (user_id, type, title, content, status, dedupe_key)
  values (p_user, p_type, p_title, p_content, 'sent', 'langtest:' || gen_random_uuid()::text)
  returning id into v_id;
  return query select n.title, n.content from public.notifications n where n.id = v_id;
end $$;

-- ── ACL ───────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_table_privilege(r, 'public.notification_translations', 'select'), 'catalogue closed to ' || r)
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.check(not has_table_privilege(r, 'public.platform_rollback_20261106180000', 'select'), 'rollback closed to ' || r)
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.check(not has_function_privilege(r, 'public.notifications_localize()', 'execute'), 'trigger function closed to ' || r)
  from unnest(array['anon', 'authenticated']) r;
select pg_temp.check(not has_function_privilege(r, 'public.render_notification_email_sw(text, jsonb)', 'execute'), 'renderer closed to ' || r)
  from unnest(array['anon', 'authenticated']) r;
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.notification_translations'::regclass), 'catalogue has RLS');
select pg_temp.check(exists (select 1 from pg_trigger where tgname = 'aa_notifications_localize' and tgrelid = 'public.notifications'::regclass and not tgisinternal),
  'the trigger is on notifications');

-- ── CATALOGUE ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.check((select count(*) from public.notification_translations) > 400, 'catalogue is populated');
-- Running every pattern proves it compiles (an invalid one raises here).
select pg_temp.check((select count(*) from public.notification_translations where 'x' ~ pattern) = 0, 'no pattern matches anything');
select pg_temp.check(not exists (
  select 1 from public.notification_translations t
   where coalesce((select max(m[1]::int) from regexp_matches(t.template, '\\([0-9])', 'g') as m), 0)
         > (select count(*) from regexp_matches(t.pattern, '\(\.\+\??\)', 'g'))
), 'every template uses only groups its pattern has');
-- Every Portuguese template: the four languages, or Kiswahili alone where the producer speaks the rest.
select pg_temp.check(not exists (
  select 1 from (
    select type, field, pattern, array_agg(lang order by lang) as langs
      from public.notification_translations group by type, field, pattern
  ) g
   where g.langs <> array['en', 'es', 'fr', 'sw']
     and not (g.langs = array['sw'] and (g.type like 'panfilo_%' or g.type like 'specialist_verification_%'))
), 'every template has every language it needs');
select pg_temp.check((select count(distinct type) from public.notification_translations) >= 40, 'the producers are all there');

-- ── TRIGGER ───────────────────────────────────────────────────────────────────────────────────
do $$
declare
  v_pt uuid := pg_temp.usr('pt');
  v_en uuid := pg_temp.usr('en');
  v_fr uuid := pg_temp.usr('fr');
  v_es uuid := pg_temp.usr('es');
  v_sw uuid := pg_temp.usr('sw');
  v_ui uuid := pg_temp.usr(null, 'sw-TZ');
  r record;
begin
  -- Portuguese stays Portuguese.
  select * into r from pg_temp.notify(v_pt, 'post_moderation', 'Publicação aprovada', 'A sua publicação foi aprovada e já está visível no feed.');
  perform pg_temp.check(r.title = 'Publicação aprovada' and r.content = 'A sua publicação foi aprovada e já está visível no feed.', 'pt untouched');

  -- Each language, with the data carried over.
  select * into r from pg_temp.notify(v_en, 'post_moderation', 'Publicação aprovada', 'A sua publicação foi aprovada e já está visível no feed.');
  perform pg_temp.check(r.title = 'Post approved' and r.content = 'Your post was approved and is now visible in the feed.', 'en moderation');
  select * into r from pg_temp.notify(v_fr, 'business_plan', 'Pedido de créditos recusado', 'O pedido de créditos (referência HC-7Q2K-91) foi recusado: transferência não recebida');
  perform pg_temp.check(r.title = 'Demande de crédits refusée'
    and r.content = 'La demande de crédits (référence HC-7Q2K-91) a été refusée : transferência não recebida', 'fr business, reference and note kept: ' || r.content);
  select * into r from pg_temp.notify(v_es, 'talent_application', 'Tem uma proposta', 'Acme Lda quer fazer-lhe uma proposta para Enfermeira (m/f).');
  perform pg_temp.check(r.title = 'Tiene una oferta' and r.content = 'Acme Lda quiere hacerle una oferta para Enfermeira (m/f).', 'es talent: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'business_plan', 'Plano Trip ativo', 'O plano Trip do HIMMIH Business está ativo até 06/12/2026.');
  perform pg_temp.check(r.title = 'Mpango wa Trip unatumika' and r.content = 'Mpango wa Trip wa HIMMIH Business unatumika hadi 06/12/2026.', 'sw plan: ' || r.title || ' / ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'new_companion', 'Novo companheiro', 'Ana Maria começou a acompanhar-te.');
  perform pg_temp.check(r.title = 'Mwandani mpya' and r.content = 'Ana Maria ameanza kukuandamana.', 'sw companion');
  select * into r from pg_temp.notify(v_en, 'journey_documents_reminder', 'Documentos pendentes na sua jornada', 'Tem 2 documento(s) por concluir na sua jornada: Passaporte, NIF.');
  perform pg_temp.check(r.content = 'You have 2 document(s) to complete in your journey: Passaporte, NIF.', 'en journey: ' || r.content);
  -- The interface language counts when there is no preferred one.
  select * into r from pg_temp.notify(v_ui, 'short_moderation', 'Short aprovado', 'O teu Short foi aprovado e já está visível na plataforma.');
  perform pg_temp.check(r.title = 'Short imeidhinishwa', 'interface language sw-TZ read as sw');

  -- Producers that already speak en/fr/es: only Kiswahili is added; the specific form before the general.
  select * into r from pg_temp.notify(v_sw, 'panfilo_quote', 'Proposta de Clínica Lisboa para o pedido PF-12AB', 'Gratuito · 30 min, válida até 08/11 18:00 (Europe/Lisbon). Compare as propostas em As minhas marcações, Propostas.');
  perform pg_temp.check(r.title = 'Pendekezo la Clínica Lisboa kwa ombi PF-12AB'
    and r.content = 'Bure · 30 min, halali hadi 08/11 18:00 (Europe/Lisbon). Linganisha mapendekezo katika Nafasi nilizoweka, Mapendekezo.', 'sw panfilo: ' || r.content);
  select * into r from pg_temp.notify(v_sw, 'panfilo_quote', 'Proposta de o especialista para o pedido PF-12AB', '45.00 EUR · 60 min, válida até 08/11 18:00 (UTC). Compare as propostas em As minhas marcações, Propostas.');
  perform pg_temp.check(r.title = 'Pendekezo la mtaalamu kwa ombi PF-12AB' and r.content like '45.00 EUR · 60 min, halali hadi%', 'sw panfilo unnamed');
  select * into r from pg_temp.notify(v_en, 'panfilo_quote', 'Proposal from X for request PF-1', 'already English');
  perform pg_temp.check(r.title = 'Proposal from X for request PF-1' and r.content = 'already English', 'an English row is left alone');
  select * into r from pg_temp.notify(v_sw, 'specialist_verification_rejected', 'Verificação não aprovada', 'Falta o registo profissional. Pode corrigir os dados e enviar outro pedido.');
  perform pg_temp.check(r.title = 'Uthibitishaji haukuidhinishwa'
    and r.content = 'Falta o registo profissional. Unaweza kusahihisha maelezo na kutuma ombi jingine.', 'sw verification, staff note kept: ' || r.content);

  -- What nothing matches is kept as written.
  select * into r from pg_temp.notify(v_en, 'post_moderation', 'Publicação rejeitada', 'Contém um número de telefone.');
  perform pg_temp.check(r.title = 'Post rejected' and r.content = 'Contém um número de telefone.', 'a staff note is kept');
  select * into r from pg_temp.notify(v_fr, 'community_message', 'Encontro sábado', 'Traga um amigo.');
  perform pg_temp.check(r.title = 'Encontro sábado' and r.content = 'Traga um amigo.', 'a community message is kept');
  select * into r from pg_temp.notify(v_es, 'community_help_submitted', 'Novo pedido de ajuda da comunidade', 'Preciso de ajuda com o NIF');
  perform pg_temp.check(r.title = 'Nueva solicitud de ayuda de la comunidad' and r.content = 'Preciso de ajuda com o NIF', 'a help request title is kept');
  select * into r from pg_temp.notify(v_sw, 'some_new_type', 'Publicação aprovada', 'x');
  perform pg_temp.check(r.title = 'Publicação aprovada', 'an unknown type is untouched');
  select * into r from pg_temp.notify(v_sw, 'post_moderation', null, null);
  perform pg_temp.check(r.title is null and r.content is null, 'empty texts stay empty');
end $$;

-- A bulk write (one statement, many readers) gives each reader their own language.
do $$
declare v_a uuid := pg_temp.usr('fr'); v_b uuid := pg_temp.usr('pt');
begin
  insert into public.notifications (user_id, type, title, content, status, dedupe_key)
  select u, 'business_plan', 'Empregos pausados: o plano terminou',
         'Acme: 3 emprego(s) foram pausados porque o plano do HIMMIH Business terminou. Escolha um plano para os voltar a abrir; as candidaturas continuam guardadas.',
         'sent', 'bulk:' || u::text
    from unnest(array[v_a, v_b]) u;
  perform pg_temp.check((select title from public.notifications where dedupe_key = 'bulk:' || v_a::text) = 'Offres en pause : le forfait est terminé', 'bulk fr');
  perform pg_temp.check((select content from public.notifications where dedupe_key = 'bulk:' || v_a::text) like 'Acme : 3 offre(s)%', 'bulk fr content');
  perform pg_temp.check((select title from public.notifications where dedupe_key = 'bulk:' || v_b::text) = 'Empregos pausados: o plano terminou', 'bulk pt');
end $$;

-- ── E-MAILS ───────────────────────────────────────────────────────────────────────────────────
do $$
declare
  v_kind text;
  v_params jsonb := jsonb_build_object('customer_name', 'Ana', 'service_title', 'Consulta de vistos', 'business_name', 'Clínica Lisboa',
    'when_local', '08/11/2026 10:00', 'zone', 'Europe/Lisbon', 'duration', '30', 'mode', 'video', 'reason', 'Doença',
    'missing_count', '2', 'titles', 'Passaporte', 'event_title', 'Encontro de Luanda', 'event_city', 'Lisboa',
    'event_date', '10/11/2026', 'event_time', '18:00', 'event_venue', 'Casa de Angola');
  r record;
begin
  foreach v_kind in array array['booking_request', 'booking_confirmed_owner', 'booking_confirmed_customer', 'booking_approved',
    'booking_rejected', 'booking_cancelled_owner', 'booking_cancelled_customer', 'booking_expired', 'reminder_1h_customer',
    'reminder_24h_customer', 'reminder_1h_owner', 'reminder_24h_owner', 'scheduling_setup', 'journey_docs',
    'event_registered', 'event_rejected', 'event_reminder'] loop
    select * into r from public.render_notification_email(v_kind, 'sw', v_params);
    perform pg_temp.check(r.subject is not null and r.body is not null and r.cta_text = 'Tazama kwenye HIMMIH', 'sw e-mail for ' || v_kind);
    perform pg_temp.check(r.subject !~ '(Reserva|Booking|réservation|Evento)', 'sw subject is Kiswahili for ' || v_kind || ': ' || r.subject);
    select * into r from public.render_notification_email(v_kind, 'en', v_params);
    perform pg_temp.check(r.cta_text = 'View on HIMMIH', 'en e-mail unchanged for ' || v_kind);
    select * into r from public.render_notification_email(v_kind, 'pt', v_params);
    perform pg_temp.check(r.cta_text = 'Ver em HIMMIH', 'pt e-mail unchanged for ' || v_kind);
  end loop;
  select * into r from public.render_notification_email('booking_rejected', 'sw', v_params);
  perform pg_temp.check(r.body like '%Sababu: Doença%' and r.body like '%Tarehe: 08/11/2026 10:00 (Europe/Lisbon).%', 'sw booking carries the data: ' || r.body);
  select * into r from public.render_notification_email('event_registered', 'sw-KE', v_params);
  perform pg_temp.check(r.subject = 'Usajili umethibitishwa: Encontro de Luanda' and r.body like '%Tarehe: 10/11/2026 saa 18:00.%', 'sw-KE read as sw: ' || r.body);
  select * into r from public.render_notification_email('unknown_kind', 'sw', v_params);
  perform pg_temp.check(r.subject is null, 'an unknown kind renders nothing, as in the other languages');
end $$;

select pg_temp.check((select prosrc from pg_proc where oid = 'public.booking_notifications_write(uuid[], text[])'::regprocedure)
  like '%(''en'', ''pt'', ''fr'', ''es'', ''sw'')%', 'booking notices keep sw');
select pg_temp.check((select prosrc from pg_proc where oid = 'public.request_mfa_reset()'::regprocedure) like '%when ''sw'' then ''Weka upya uthibitishaji wako wa hatua mbili''%',
  'the two-factor recovery e-mail speaks Kiswahili');
select pg_temp.check((select count(*) from pg_proc where oid = 'public.request_mfa_reset()'::regprocedure and prosrc like '%when ''sw''%when ''sw''%when ''sw''%when ''sw''%when ''sw''%') = 1,
  'all five lines of the recovery e-mail');
select pg_temp.check((select count(*) from public.platform_rollback_20261106180000) = 3, 'the three replaced definitions are kept');

rollback;
\echo ALL NOTIFICATION LANGUAGE TESTS PASSED
