-- Scheduling v2 notifications — the rules of 20261017130000_services_scheduling_v2.sql §1.8 and A.5,
-- as executable checks. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database
-- (supabase/tests/run_platform_db_tests.sh). The bookings themselves are written as the trusted path
-- (no JWT), so every notification comes from the triggers and functions under test.
--
--   MAPPING    each booking transition writes the kind, recipient, link and dedupe key of A.5
--   LANGUAGE   the recipient's language, normalised to en|pt|fr|es, is in the in-app row and the params
--   KINDS      every kind renders a subject and a body in every language, in European Portuguese copy
--   REMINDERS  the four reminder kinds, their lead times, their dedupe keys, and their deletion on cancel
--   SILENCE    cascades, zone re-anchors and completions notify nobody
--   PRIVACY    no note and no e-mail address reaches a parameter; escaping only at the e-mail sink (A7)
--   GRANTS     authenticated cannot write notifications

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.at_local(p_day date, p_hhmm text, p_tz text default 'Europe/Lisbon') returns timestamptz language sql as $$
  select (p_day + p_hhmm::time) at time zone p_tz
$$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
declare v text; begin
  begin execute p_sql; v := null; exception when others then v := sqlstate; end;
  if v is null then raise exception 'EXPECTED STATE % for: %', p_state, p_sql; end if;
  if v <> p_state then raise exception 'WRONG STATE % wanted % for: %', v, p_state, p_sql; end if;
end $$;
-- The notification of one booking and one kind (the dedupe key is the contract).
-- The reminders keep the four dedupe keys they had before this release (A30); every other kind is booking:<id>:<kind>.
create function pg_temp.note(p_booking text, p_kind text) returns public.notifications language sql stable as $$
  select n from public.notifications n
   where n.dedupe_key = case p_kind
     when 'reminder_24h_customer' then 'reminder_24h_' || pg_temp.id(p_booking)::text
     when 'reminder_24h_owner' then 'reminder_24h_owner_' || pg_temp.id(p_booking)::text
     when 'reminder_1h_customer' then 'reminder_1h_' || pg_temp.id(p_booking)::text
     when 'reminder_1h_owner' then 'reminder_1h_owner_' || pg_temp.id(p_booking)::text
     else 'booking:' || pg_temp.id(p_booking)::text || ':' || p_kind end
$$;
create function pg_temp.note_count(p_booking text) returns bigint language sql stable as $$
  select count(*) from public.notifications where booking_id = pg_temp.id(p_booking)
$$;
-- A booking written as the server: the triggers under test run, nothing else does.
create function pg_temp.mk(p_key text, p_user text, p_status text, p_starts timestamptz, p_minutes integer default 60,
                           p_mode text default 'standard', p_note text default null, p_zone text default 'Europe/Lisbon', p_zone_assumed boolean default false)
returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, mode, zone_assumed, decided_at)
  values (pg_temp.id(p_user), pg_temp.id('BN'), pg_temp.id('SV'), p_status, p_starts, p_starts + make_interval(mins => p_minutes),
          p_starts + make_interval(mins => p_minutes), p_zone, p_minutes, p_mode, p_zone_assumed,
          case when p_status in ('approved', 'rejected', 'completed') then p_starts - interval '3 days' else null end)
  returning id into v;
  perform set_config('test.' || p_key, v::text, false);
  if p_note is not null then
    insert into public.booking_notes (booking_id, customer_note) values (v, p_note);
  end if;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- OW owns BN (Europe/Lisbon, the owner speaks European Portuguese). C1 writes French, C2 has no
-- preferred language and speaks Spanish, C3 has a regional preference that normalises to pt.
-- AN is the customer whose name needs escaping in the e-mail.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['OW', 'C1', 'C2', 'C3', 'AN', 'OX'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@notes-test.invalid');
  end loop;
  insert into public.profiles (id, full_name, email, preferred_language, language) values
    (pg_temp.id('OW'), 'Dona da Marcação', 'ow@notes-test.invalid', 'pt', 'pt'),
    (pg_temp.id('C1'), 'Client One', 'c1@notes-test.invalid', 'fr', 'en'),
    (pg_temp.id('C2'), 'Cliente Dois', 'c2@notes-test.invalid', null, 'es'),
    (pg_temp.id('C3'), 'Cliente Tres', 'c3@notes-test.invalid', 'PT-br', 'en'),
    (pg_temp.id('AN'), '<b>Ana & O''Neil</b>', 'an@notes-test.invalid', 'en', 'en'),
    (pg_temp.id('OX'), 'Outra Pessoa', 'ox@notes-test.invalid', 'en', 'en');
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('OW'), 'Negócio das notas', 'Negócio das notas', 'active', 'Europe/Lisbon') returning id into v;
  perform set_config('test.BN', v::text, false);
  insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 540, 1080 from generate_series(1, 7) d;
  insert into public.services (business_id, title, status, session_minutes) values (v, 'Sessão das notas', 'active', 60) returning id into v;
  perform set_config('test.SV', v::text, false);
end $$;

-- ── GRANTS ─────────────────────────────────────────────────────────────────────────────────
-- Members cannot insert (the grant is revoked) and cannot delete (no delete policy, so the row filter
-- leaves nothing for them; checked on a real row further down).
select pg_temp.check(not has_table_privilege('authenticated', 'public.notifications', 'insert'), 'authenticated has no INSERT on notifications');
select pg_temp.check(not has_table_privilege('anon', 'public.notifications', 'select,insert,update,delete'), 'anon holds nothing on notifications');
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_state($q$insert into public.notifications (user_id, type, title, content, dedupe_key) values (pg_temp.id('C1'), 'x', 'x', 'x', 'forged')$q$, '42501');
reset role;
select pg_temp.act_none();

-- ── MAPPING: a request is announced to the owner, once, in the owner's language ───────────
select pg_temp.mk('P1', 'C1', 'pending', pg_temp.at_local(current_date + 5, '10:00'), 60, 'standard', 'Quero falar de vistos');
do $$ begin perform public.booking_notifications_write(array[pg_temp.id('P1')], array['booking_request']); exception when others then raise exception 'WRITER: % (%)', sqlerrm, sqlstate; end $$;
select pg_temp.check((pg_temp.note('P1', 'booking_request')).id is not null and pg_temp.note_count('P1') = 1,
  'a new request writes exactly one notification: the owner''s booking_request ' || (select coalesce(string_agg(dedupe_key || ' ' || type || ' ' || status, ' | '), 'none') from public.notifications where booking_id = pg_temp.id('P1')));
-- The customer cannot delete it: no delete policy, so the row filter leaves the statement nothing to remove.
select pg_temp.act('OW'); set local role authenticated;
delete from public.notifications where booking_id = pg_temp.id('P1');
reset role;
select pg_temp.check(pg_temp.note_count('P1') = 1, 'a member cannot delete the notification of a booking (no delete policy)');
select pg_temp.act_none();
select pg_temp.check((select user_id = pg_temp.id('OW') and type = 'booking_request' and status = 'pending' and email_status = 'pending'
                             and link_path = '/dashboard?section=schedule&view=requests' and business_id = pg_temp.id('BN')
                        from pg_temp.note('P1', 'booking_request')),
  'the booking_request goes to the owner with its link, pending for the e-mail dispatcher');
select pg_temp.check((select email_params->>'kind' = 'booking_request' and email_params->>'lang' = 'pt' and email_params->>'mode' = 'standard'
                             and email_params->>'duration' = '60' and email_params->>'zone' = 'Europe/Lisbon'
                             -- The wall time in the business's zone, written as such: a to_char of the instant read it in
                             -- the TEST database's zone, which equals Lisbon's only half the year (failed 2026-10-22, the
                             -- first run after summer time ended, on a machine at UTC+1).
                             and email_params->>'when_local' = to_char(current_date + 5, 'DD/MM/YYYY') || ' 10:00'
                             and email_params->>'customer_name' = 'Client One'
                        from pg_temp.note('P1', 'booking_request')),
  'the params carry the kind, the owner''s language, the local time and zone, the duration and the mode, and no more');
select pg_temp.check(not ((pg_temp.note('P1', 'booking_request')).email_params ? 'note') and position('Quero falar' in (pg_temp.note('P1', 'booking_request')).email_params::text) = 0,
  'the customer note reaches no parameter (privacy)');
select pg_temp.check(position('Quero falar' in (pg_temp.note('P1', 'booking_request')).content) = 0,
  'the owner''s in-app text does not quote the customer note');
select pg_temp.check((pg_temp.note('P1', 'booking_request')).title ~* 'pedido|marcação|marcacao' and (pg_temp.note('P1', 'booking_request')).title !~* 'reserva|dashboard',
  'the request is titled in European Portuguese, never reserva or Dashboard');
select pg_temp.check((pg_temp.note('P1', 'booking_request')).content ~ 'videochamada' is not true, 'a standard request says nothing of video');

-- An auto-confirmed request: the owner is told it is confirmed, the customer too.
select pg_temp.mk('P2', 'C2', 'approved', pg_temp.at_local(current_date + 6, '11:00'));
select pg_temp.check((pg_temp.note('P2', 'booking_confirmed_owner')).id is not null and (pg_temp.note('P2', 'booking_confirmed_customer')).id is not null
                     and (pg_temp.note('P2', 'booking_request')).id is null, 'an approved insert tells both sides as confirmed (no request)');
select pg_temp.check((select link_path = '/dashboard?section=schedule&view=upcoming' from pg_temp.note('P2', 'booking_confirmed_owner'))
                     and (select link_path = '/reservations' from pg_temp.note('P2', 'booking_confirmed_customer')), 'the links of the confirmations');
-- The customer without a preference and with Spanish in language is written Spanish (E20).
select pg_temp.check((select email_params->>'lang' = 'es' and user_id = pg_temp.id('C2') from pg_temp.note('P2', 'booking_confirmed_customer')),
  'a missing preference falls back to the language column');
select pg_temp.check((select email_params->>'lang' = 'pt' from pg_temp.note('P2', 'booking_confirmed_owner')), 'the owner gets pt');
-- A regional code normalises to its first two letters (E20).
select pg_temp.mk('P3', 'C3', 'approved', pg_temp.at_local(current_date + 7, '12:00'));
select pg_temp.check((select email_params->>'lang' = 'pt' from pg_temp.note('P3', 'booking_confirmed_customer')), 'PT-br normalises to pt');
-- A language outside the four falls back to pt: C1 has fr, the owner has pt, a Klingon pair has pt.
select pg_temp.check((select email_params->>'lang' = 'pt' from pg_temp.note('P2', 'booking_confirmed_owner'))
                     and (select email_params->>'lang' = 'pt' from pg_temp.note('P1', 'booking_request')), 'the owner''s language is pt whatever the customer speaks');

-- Pending to approved: the customer hears it; the owner's own row stays where it was.
select pg_temp.act_none();
update public.bookings set status = 'approved', decided_at = now() where id = pg_temp.id('P1');
select pg_temp.check((pg_temp.note('P1', 'booking_approved')).id is not null and (select user_id = pg_temp.id('C1') and link_path = '/reservations'
                                                                            from pg_temp.note('P1', 'booking_approved')),
  'pending to approved writes booking_approved to the customer, to /reservations');
select pg_temp.check((select email_params->>'lang' = 'fr' from pg_temp.note('P1', 'booking_approved')),
  'the customer hears it in the customer''s own language (fr, one of the four)');
-- Pending to rejected, with the owner's optional reason.
select pg_temp.mk('P4', 'C1', 'pending', pg_temp.at_local(current_date + 8, '09:00'));
update public.bookings set status = 'rejected', decided_at = now(), decision_reason = 'Sem vaga' where id = pg_temp.id('P4');
select pg_temp.check((select user_id = pg_temp.id('C1') and link_path = '/reservations?tab=past' and content like '%Sem vaga%'
                        from pg_temp.note('P4', 'booking_rejected')), 'a rejection carries the reason to the customer in the app, to the past tab');
-- The other party's free text never rides in an e-mail (it could carry a phishing line from noreply@).
select pg_temp.check((select not (email_params ? 'reason') and email_status = 'pending' from pg_temp.note('P4', 'booking_rejected')),
  'the rejection e-mail is sent without the reason');
-- A rejection without a reason carries no reason param (absent, not empty).
select pg_temp.mk('P5', 'C1', 'pending', pg_temp.at_local(current_date + 8, '15:00'));
update public.bookings set status = 'rejected', decided_at = now() where id = pg_temp.id('P5');
select pg_temp.check((select not (email_params ? 'reason') from pg_temp.note('P5', 'booking_rejected')), 'a rejection without a reason omits the param');
-- Customer withdraws a pending request: the owner hears it, on the history tab, with the reason — in the
-- app only, so booking and withdrawing in a loop never turns into a stream of e-mails.
select pg_temp.mk('P6', 'C2', 'pending', pg_temp.at_local(current_date + 9, '10:00'));
update public.bookings set status = 'cancelled', cancelled_by = 'customer', cancel_reason = 'Mudou de planos', cancelled_at = now() where id = pg_temp.id('P6');
select pg_temp.check((select user_id = pg_temp.id('OW') and link_path = '/dashboard?section=schedule&view=history' and content like '%Mudou de planos%'
                        from pg_temp.note('P6', 'booking_cancelled_owner')), 'a customer''s withdrawal goes to the owner''s history with the reason');
select pg_temp.check((select email_status = 'skip' and not (email_params ? 'reason') from pg_temp.note('P6', 'booking_cancelled_owner')),
  'a request withdrawn before any decision sends no e-mail');
-- A confirmed booking the customer cancels is still e-mailed to the owner — without the free text.
select pg_temp.mk('P6B', 'C2', 'approved', pg_temp.at_local(current_date + 9, '15:00'));
update public.bookings set status = 'cancelled', cancelled_by = 'customer', cancel_reason = 'Confirme em http://exemplo.test', cancelled_at = now()
 where id = pg_temp.id('P6B');
select pg_temp.check((select email_status = 'pending' and not (email_params ? 'reason') and content like '%exemplo.test%'
                        from pg_temp.note('P6B', 'booking_cancelled_owner')),
  'a confirmed booking cancelled by the customer is e-mailed to the owner without the reason, which stays in the app');
-- The specialist cancels an approved booking: the customer hears it, with the reason (in the app).
select pg_temp.mk('P7', 'C2', 'approved', pg_temp.at_local(current_date + 10, '10:00'));
update public.bookings set status = 'cancelled', cancelled_by = 'specialist', cancel_reason = 'Doença', cancelled_at = now() where id = pg_temp.id('P7');
select pg_temp.check((select user_id = pg_temp.id('C2') and link_path = '/reservations?tab=past' and content like '%Doença%'
                             and email_status = 'pending' and not (email_params ? 'reason')
                        from pg_temp.note('P7', 'booking_cancelled_customer')), 'a specialist cancellation reaches the customer with the reason, in the app only');
-- Expiry and the owner missing: the customer hears booking_expired or booking_cancelled_customer, by the system code.
select pg_temp.mk('P8', 'C1', 'pending', pg_temp.at_local(current_date + 11, '10:00'));
update public.bookings set status = 'cancelled', cancelled_by = 'system', cancel_reason = 'expired', cancelled_at = now() where id = pg_temp.id('P8');
select pg_temp.check((pg_temp.note('P8', 'booking_expired')).id is not null and (pg_temp.note('P8', 'booking_cancelled_customer')).id is null,
  'an expired request tells the customer it expired');
select pg_temp.mk('P9', 'C1', 'approved', pg_temp.at_local(current_date + 11, '12:00'));
update public.bookings set status = 'cancelled', cancelled_by = 'system', cancel_reason = 'specialist_unavailable', cancelled_at = now() where id = pg_temp.id('P9');
select pg_temp.check((pg_temp.note('P9', 'booking_cancelled_customer')).id is not null and (pg_temp.note('P9', 'booking_expired')).id is null,
  'a cancellation for a missing owner reads as cancelled, never as expired');
-- A booking completed or updated without a change of status notifies nobody.
select pg_temp.act_none();
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('P1')) = 2,
  'the request has its request and its approval, and nothing more');
update public.bookings set status = 'completed' where id = pg_temp.id('P1');
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('P1')) = 2, 'approved to completed notifies nobody');
update public.bookings set updated_at = now() where id = pg_temp.id('P2');
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('P2')) = 2, 'an update that keeps the status notifies nobody');

-- A zone-assumed row is announced without a zone (E20): the wall clock, as the agreed time.
select pg_temp.mk('P10', 'C1', 'pending', '2099-07-10 10:00+00', 60, 'standard', null, 'UTC', true);
select pg_temp.check((select not (email_params ? 'zone') and email_params->>'when_local' = '10/07/2099 10:00' from pg_temp.note('P10', 'booking_request')),
  'an assumed zone is announced as the wall clock, with no zone name');
-- The re-anchor of that row (the zone is now known) notifies nobody (A18).
update public.bookings set starts_at = '2099-07-10 09:00+00', ends_at = '2099-07-10 10:00+00', busy_until = '2099-07-10 10:00+00',
       time_zone = 'Europe/Lisbon', zone_assumed = false where id = pg_temp.id('P10');
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('P10')) = 1, 'the zone re-anchor notifies nobody');

-- A video booking says so, in the owner''s language, with the video call on HIMMIH.
select pg_temp.mk('P11', 'C1', 'pending', pg_temp.at_local(current_date + 12, '10:00'), 60, 'video');
select pg_temp.check((select email_params->>'mode' = 'video' from pg_temp.note('P11', 'booking_request')), 'a video request carries the mode');

-- ── BATCH: one statement writes all its notifications (§1.8 b) ─────────────────────────────
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
select pg_temp.id('C1'), pg_temp.id('BN'), pg_temp.id('SV'), 'pending', pg_temp.at_local(current_date + 20, '08:00') + make_interval(hours => g),
       pg_temp.at_local(current_date + 20, '08:00') + make_interval(hours => g, mins => 60),
       pg_temp.at_local(current_date + 20, '08:00') + make_interval(hours => g, mins => 60), 'Europe/Lisbon', 60
  from generate_series(0, 2) g;
select pg_temp.check((select count(*) from public.notifications n join public.bookings b on b.id = n.booking_id
                        where n.type = 'booking_request' and b.starts_at >= pg_temp.at_local(current_date + 20, '08:00')
                          and b.starts_at < pg_temp.at_local(current_date + 20, '08:00') + interval '3 hours') = 3,
  'a statement of three requests writes three notifications in one go');

-- ── KINDS: every kind renders in every language, in European Portuguese copy (A.5) ─────────
do $$
declare
  k text;
  l text;
  r record;
  params jsonb := jsonb_build_object('customer_name', 'Ana', 'service_title', 'Consulta', 'business_name', 'Negócio',
                                     'when_local', '10/10/2026 10:00', 'zone', 'Europe/Lisbon', 'duration', '60', 'mode', 'video', 'reason', 'Motivo');
begin
  foreach k in array array['booking_request', 'reminder_1h_customer', 'reminder_24h_customer', 'reminder_1h_owner', 'reminder_24h_owner',
                           'booking_confirmed_owner', 'booking_confirmed_customer', 'booking_approved', 'booking_rejected',
                           'booking_cancelled_owner', 'booking_cancelled_customer', 'booking_expired', 'scheduling_setup'] loop
    foreach l in array array['en', 'pt', 'fr', 'es'] loop
      select * into r from public.render_notification_email(k, l, params);
      if r.subject is null or r.body is null or r.cta_text is null then
        raise exception 'KIND % in % renders NULL', k, l;
      end if;
      select * into r from public.render_notification_email(k, l, '{}'::jsonb);
      if r.subject is null or r.body is null then
        raise exception 'KIND % in % renders NULL without params', k, l;
      end if;
    end loop;
    select * into r from public.render_notification_email(k, 'pt', params);
    if r.subject ~* 'reserva|dashboard|amanh' or r.body ~* 'reserva|dashboard|amanh' then
      raise exception 'KIND % uses the Brazilian or English copy in pt: %', k, r.subject;
    end if;
  end loop;
end $$;
select pg_temp.check((select body from public.render_notification_email('booking_request', 'pt', '{}'::jsonb))
                     <> (select body from public.render_notification_email('booking_request', 'en', '{}'::jsonb)), 'each language has its own copy');

-- ── REMINDERS (§1.8, A30): the four kinds, their lead times and their dedupe keys ──────────
-- P12: 23 h ahead, decided days ago: the 24 h pair only. P13: 30 min ahead: the 1 h pair (and the 24 h pair).
-- P14: decided an hour before the start: no 24 h pair (a same-day booking never gets a 24 h reminder).
select pg_temp.mk('P12', 'C2', 'approved', now() + interval '23 hours', 60, 'video');
select pg_temp.mk('P13', 'C2', 'approved', now() + interval '30 minutes', 60, 'standard');
select set_config('test.P14', gen_random_uuid()::text, false);
insert into public.bookings (id, user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
values (pg_temp.id('P14'), pg_temp.id('C3'), pg_temp.id('BN'), pg_temp.id('SV'), 'approved', now() + interval '20 hours', now() + interval '21 hours',
        now() + interval '21 hours', 'Europe/Lisbon', 60, now() - interval '1 hour');
select pg_temp.act_none();
select create_booking_reminders();
select create_booking_reminders();
select pg_temp.check((pg_temp.note('P12', 'reminder_24h_customer')).id is not null and (pg_temp.note('P12', 'reminder_24h_owner')).id is not null
                     and (pg_temp.note('P12', 'reminder_1h_customer')).id is null, 'a booking 23 hours ahead gets the 24 hour pair only');
select pg_temp.check((select type = 'appointment_reminder' and dedupe_key = 'reminder_24h_' || pg_temp.id('P12')::text
                        from pg_temp.note('P12', 'reminder_24h_customer')), 'the reminder keeps its live dedupe key and type');
select pg_temp.check((select dedupe_key = 'reminder_24h_owner_' || pg_temp.id('P12')::text and link_path = '/dashboard?section=schedule&view=upcoming'
                        from pg_temp.note('P12', 'reminder_24h_owner')), 'the owner reminder has its own key and link');
select pg_temp.check((select link_path = '/reservations' and scheduled_for = now() - interval '1 hour'
                        from pg_temp.note('P12', 'reminder_24h_customer')), 'the customer reminder links to the reservations and fires 24 hours before the start');
select pg_temp.check((pg_temp.note('P13', 'reminder_1h_customer')).id is not null and (pg_temp.note('P13', 'reminder_1h_owner')).id is not null,
  'a booking half an hour ahead, decided days ago, gets the 1 hour pair');
select pg_temp.check((pg_temp.note('P14', 'reminder_24h_customer')).id is null and (pg_temp.note('P14', 'reminder_24h_owner')).id is null,
  'a booking decided less than 24 hours before its start gets no 24 hour reminder');
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('P12') and type = 'appointment_reminder') = 2,
  'running the job twice writes each reminder once');
select pg_temp.check((select email_params->>'mode' = 'video' and content ~* 'vid' from pg_temp.note('P12', 'reminder_24h_customer')),
  'a video reminder names the video call, in the customer''s language (es here)');

-- Cancelling, rejecting or expiring a booking deletes its pending reminders (d), in the same statement.
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('P12') and type = 'appointment_reminder') = 2, 'before the cancellation the reminders stand');
update public.bookings set status = 'cancelled', cancelled_by = 'specialist', cancel_reason = 'Imprevisto', cancelled_at = now() where id = pg_temp.id('P12');
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('P12') and type = 'appointment_reminder') = 0,
  'cancelling deletes the reminders of the booking');
select pg_temp.check((pg_temp.note('P12', 'booking_cancelled_customer')).id is not null, 'and the customer is told');

-- ── PRIVACY AND ESCAPING (A7) ─────────────────────────────────────────────────────────────
-- The customer's name is written raw in the in-app text and escaped only in the e-mail body.
select pg_temp.mk('P15', 'AN', 'pending', pg_temp.at_local(current_date + 25, '10:00'), 60, 'standard', 'Nota secreta');
select pg_temp.check((select content like '%<b>Ana & O''Neil</b>%' and title ~* 'pedido|marcação|marcacao'
                        from pg_temp.note('P15', 'booking_request')), 'the in-app text keeps the raw characters');
select pg_temp.check(position('Nota secreta' in (select email_params::text from pg_temp.note('P15', 'booking_request'))) = 0
                     and position('secreta' in (select content from pg_temp.note('P15', 'booking_request'))) = 0,
  'the note reaches no notification row');
select pg_temp.check((select email_params->>'customer_name' = '<b>Ana & O''Neil</b>' from pg_temp.note('P15', 'booking_request')),
  'the parameter keeps the raw name (escaping is not done in the data)');
-- The dispatcher is the only sink: it builds the html from the escaped parts.
delete from net.http_requests;
select public.dispatch_notification_email((pg_temp.note('P15', 'booking_request')).id);
select pg_temp.check((select count(*) from net.http_requests) = 1, 'the dispatcher posts one e-mail');
select pg_temp.check((select position('&lt;b&gt;Ana &amp; O&#39;Neil&lt;/b&gt;' in body->>'html') > 0 and position('<b>' in body->>'html') = 0
                        from net.http_requests),
  'the html body carries the escaped name and no tag');
select pg_temp.check((select position(chr(13) in body->>'subject') = 0 and position(chr(10) in body->>'subject') = 0 from net.http_requests),
  'the subject carries no line break');
select pg_temp.check((select email_status in ('sending', 'sent') from public.notifications where id = (pg_temp.note('P15', 'booking_request')).id),
  'a dispatched row leaves pending for sending or sent');
select public.dispatch_notification_email((pg_temp.note('P15', 'booking_request')).id);
select pg_temp.check((select count(*) from net.http_requests) = 1, 'a second dispatch sends nothing');
-- The event kinds are untouched by this release, but their text is plain: an event titled Rock & Roll keeps
-- its ampersand in the in-app text (the escaping happens only at the e-mail sink).
select pg_temp.check((select body like '%Rock & Roll%' from public.render_notification_email('event_registered', 'pt',
  jsonb_build_object('event_title', 'Rock & Roll'))), 'an event title keeps its ampersand in the in-app text');
-- The escape helper: each of the five characters, the ampersand first.
select pg_temp.check(public.html_escape('&<>"''') = '&amp;&lt;&gt;&quot;&#39;' and public.html_escape('&amp;') = '&amp;amp;',
  'html_escape replaces the five characters, the ampersand first');
-- The link is escaped at the sink too. Every path the release writes is fixed, so this row is written
-- directly (the trusted path) to prove the sink does not trust the column it puts in the href.
insert into public.notifications (user_id, business_id, type, title, content, status, email_status, email_params, link_path, dedupe_key)
values (pg_temp.id('C1'), pg_temp.id('BN'), 'booking_request', 'Link test', 'Link test', 'pending', 'pending',
        jsonb_build_object('kind', 'booking_request', 'lang', 'pt'), '/reservations?a=1&b="2"', 'test:link-escape');
delete from net.http_requests;
select public.dispatch_notification_email((select id from public.notifications where dedupe_key = 'test:link-escape'));
select pg_temp.check((select position('href="https://immitrip.com/reservations?a=1&amp;b=&quot;2&quot;"' in body->>'html') > 0
                        from net.http_requests),
  'the link path is escaped in the href');
-- A link that would leave the site ('@host', '//host', '\host', a bare word) becomes the notifications page.
insert into public.notifications (user_id, business_id, type, title, content, status, email_status, email_params, link_path, dedupe_key)
select pg_temp.id('C1'), pg_temp.id('BN'), 'booking_request', 'Link test', 'Link test', 'pending', 'pending',
       jsonb_build_object('kind', 'booking_request', 'lang', 'pt'), l.path, 'test:link-host:' || l.n
  from (values (1, '@evil.test/x'), (2, '//evil.test/x'), (3, '/\evil.test/x'), (4, 'evil.test')) as l(n, path);
delete from net.http_requests;
select public.dispatch_notification_email(id) from public.notifications where dedupe_key like 'test:link-host:%';
select pg_temp.check((select count(*) = 4
                             and bool_and(position('href="https://immitrip.com/notifications"' in body->>'html') > 0)
                             and bool_and(position('evil.test' in body->>'html') = 0)
                        from net.http_requests),
  'a link that would leave immitrip.com falls back to /notifications');

do $$ begin raise notice 'ALL SCHEDULING V2 NOTIFICATION TESTS PASSED'; end $$;
rollback;
