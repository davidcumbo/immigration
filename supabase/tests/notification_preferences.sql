-- Notification preferences — the rules of 20261106100000_notification_preferences.sql as executable
-- checks. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh),
-- after 20261105130000_device_push_tokens.sql, whose announcement the preferences gate.
--
--   CATEGORIES  every type lands in one of the five names the screen draws; the list is the contract
--   DEFAULTS    a member with no row has every channel on, and get() says so
--   WRITES      set() writes only the caller's row, keeps only known categories, once each, and is idempotent
--   PUSH        a notification is posted to the Worker only when the member wants push and the category
--   EMAIL       the dispatcher sends only when the member wants e-mail; otherwise 'skip', and nothing leaves
--   GRANTS      the table is reached through the two member functions only; anon holds nothing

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
-- A notification written by the platform (the trusted path): the triggers under test run, nothing else does.
create function pg_temp.notify(p_user text, p_type text, p_key text, p_email boolean default false) returns void language plpgsql as $$
begin
  insert into public.notifications (user_id, type, title, content, status, email_status, email_params, link_path, dedupe_key)
  values (pg_temp.id(p_user), p_type, 'Título', 'Texto', 'pending', case when p_email then 'pending' else 'skip' end,
          case when p_email then jsonb_build_object('kind', 'booking_request', 'lang', 'pt') else null end, '/notifications', 'prefs:' || p_key);
end $$;
create function pg_temp.pushes(p_user text) returns bigint language sql stable as $$
  select count(*) from net.http_requests where body->>'kind' = 'push' and body->>'user_id' = pg_temp.id(p_user)::text
$$;
create function pg_temp.emails() returns bigint language sql stable as $$
  select count(*) from net.http_requests where url = 'https://api.resend.com/emails'
$$;
create function pg_temp.email_status(p_key text) returns text language sql stable as $$
  select email_status from public.notifications where dedupe_key = 'prefs:' || p_key
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- M is a member with a phone registered; N has no phone and never touches the settings.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['M', 'N'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@prefs-test.invalid');
  end loop;
  insert into public.profiles (id, full_name, email, preferred_language, language) values
    (pg_temp.id('M'), 'Membro Um', 'm@prefs-test.invalid', 'pt', 'pt'),
    (pg_temp.id('N'), 'Member Two', 'n@prefs-test.invalid', 'en', 'en');
  -- The Worker's event channel, as the Vault holds it in production (shared with the feed events).
  insert into vault.decrypted_secrets (name, decrypted_secret) values
    ('feed_webhook_url', 'https://immitrip.com/api/internal/db-event'),
    ('feed_webhook_secret', repeat('s', 40))
  on conflict (name) do update set decrypted_secret = excluded.decrypted_secret;
end $$;
select pg_temp.act('M');
select public.push_register_device(repeat('a', 40), 'ios', '1.0.0');
select pg_temp.act_none();
select pg_temp.check((select count(*) = 1 from public.device_push_tokens where user_id = pg_temp.id('M')), 'M has one phone registered');

-- ── CATEGORIES ─────────────────────────────────────────────────────────────────────────────
select pg_temp.check(public.notification_categories() = array['bookings', 'journey', 'community', 'business', 'other'],
  'the five categories, in the order the screen draws them');
select pg_temp.check(public.notification_category('booking_request') = 'bookings' and public.notification_category('reminder_1h_owner') = 'bookings'
                     and public.notification_category('appointment_reminder') = 'bookings' and public.notification_category('scheduling_setup') = 'bookings'
                     and public.notification_category('mentoring_provider_rejected') = 'bookings',
  'bookings: requests, reminders, scheduling, mentoring sessions');
select pg_temp.check(public.notification_category('journey_docs') = 'journey' and public.notification_category('journey_documents_reminder') = 'journey'
                     and public.notification_category('talent_application') = 'journey' and public.notification_category('relocation_case') = 'journey',
  'journey: documents, applications, relocation');
select pg_temp.check(public.notification_category('community_message') = 'community' and public.notification_category('new_companion') = 'community'
                     and public.notification_category('help_request_resolved') = 'community' and public.notification_category('event_approved') = 'community'
                     and public.notification_category('post_like') = 'community' and public.notification_category('post_comment') = 'community'
                     and public.notification_category('group_topic_created') = 'community',
  'community: messages, companions, help requests, events');
select pg_temp.check(public.notification_category('business_invitation') = 'business' and public.notification_category('specialist_verification_approved') = 'business'
                     and public.notification_category('market_order') = 'business' and public.notification_category('service_moderation') = 'business',
  'business: invitations, verification, market orders, moderation');
select pg_temp.check(public.notification_category('nauth_probe') = 'other' and public.notification_category('') = 'other' and public.notification_category(null) = 'other',
  'anything else, the empty type and null: other');
select pg_temp.check((select bool_and(public.notification_category(t) = any (public.notification_categories()))
                        from unnest(array['booking_request', 'journey_docs', 'community_message', 'business_invitation', 'x', '']) t),
  'every answer is one of the five names');

-- ── DEFAULTS ───────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select pg_temp.check(public.notification_preferences_get() = '{"push": true, "email": true, "muted": []}'::jsonb,
  'a member with no row has every channel on');
reset role; select pg_temp.act_none();
select pg_temp.check(public.notification_wanted(pg_temp.id('N'), 'booking_request', 'push') and public.notification_wanted(pg_temp.id('N'), 'booking_request', 'email'),
  'the senders see every channel on for a member with no row');
select pg_temp.expect_state('select public.notification_preferences_set(true, true, null)', '42501');

-- ── WRITES ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select pg_temp.check(public.notification_preferences_set(false, true, array['bookings', 'bogus', 'bookings', 'journey']) = '{"push": false, "email": true, "muted": ["bookings", "journey"]}'::jsonb,
  'set() keeps only the known categories, once each, and answers the row');
select pg_temp.check(public.notification_preferences_set(false, true, array['bookings', 'journey']) = '{"push": false, "email": true, "muted": ["bookings", "journey"]}'::jsonb,
  'set() is idempotent');
select pg_temp.check(public.notification_preferences_set(null, null, null) = '{"push": true, "email": true, "muted": []}'::jsonb,
  'nulls mean on and nothing muted');
select pg_temp.check(public.notification_preferences_get() = '{"push": true, "email": true, "muted": []}'::jsonb, 'get() reads the row back');
select pg_temp.expect_state('select * from public.notification_preferences', '42501');
select pg_temp.expect_state($q$insert into public.notification_preferences (user_id) values (pg_temp.id('N'))$q$, '42501');
select pg_temp.expect_state($q$update public.notification_preferences set push_enabled = false$q$, '42501');
select pg_temp.expect_state($q$delete from public.notification_preferences$q$, '42501');
select pg_temp.expect_state($q$select public.notification_wanted(pg_temp.id('M'), 'x', 'push')$q$, '42501');
reset role; select pg_temp.act_none();
select pg_temp.check((select count(*) = 1 and bool_and(user_id = pg_temp.id('M')) from public.notification_preferences),
  'only the caller''s row was written');
select pg_temp.expect_state($q$insert into public.notification_preferences (user_id, muted_categories) values (pg_temp.id('N'), array['bogus'])$q$, '23514');

-- ── PUSH ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M'); select public.notification_preferences_set(true, true, '{}'); select pg_temp.act_none();
delete from net.http_requests;
select pg_temp.notify('M', 'community_message', 'push-1');
select pg_temp.check(pg_temp.pushes('M') = 1, 'a notification is announced to the Worker when the member wants push');
select pg_temp.check((select body->>'title' = 'Título' and body->>'url' = '/notifications' and jsonb_array_length(body->'tokens') = 1
                        from net.http_requests where body->>'kind' = 'push'),
  'the announcement carries the title, the screen and the member''s phone');

select pg_temp.act('M'); select public.notification_preferences_set(true, true, array['community']); select pg_temp.act_none();
delete from net.http_requests;
select pg_temp.notify('M', 'community_message', 'push-2');
select pg_temp.check(pg_temp.pushes('M') = 0, 'a muted category is not announced');
select pg_temp.notify('M', 'booking_request', 'push-3');
select pg_temp.check(pg_temp.pushes('M') = 1, 'another category still is');

select pg_temp.act('M'); select public.notification_preferences_set(false, true, '{}'); select pg_temp.act_none();
delete from net.http_requests;
select pg_temp.notify('M', 'booking_request', 'push-4');
select pg_temp.check(pg_temp.pushes('M') = 0, 'push off: nothing is announced, whatever the category');
select pg_temp.check((select count(*) = 4 from public.notifications where user_id = pg_temp.id('M') and dedupe_key like 'prefs:push-%'),
  'every notification was still written: the list in the app is never filtered');

select pg_temp.notify('N', 'booking_request', 'push-5');
select pg_temp.check(pg_temp.pushes('N') = 0, 'a member with no phone registered is announced nowhere');

-- ── EMAIL ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M'); select public.notification_preferences_set(true, true, '{}'); select pg_temp.act_none();
delete from net.http_requests;
select pg_temp.notify('M', 'booking_request', 'email-1', true);
select public.dispatch_pending_notification_emails();
select pg_temp.check(pg_temp.email_status('email-1') = 'sent' and pg_temp.emails() = 1, 'a pending notification is e-mailed when the member wants e-mail');

select pg_temp.act('M'); select public.notification_preferences_set(true, false, '{}'); select pg_temp.act_none();
delete from net.http_requests;
select pg_temp.notify('M', 'booking_request', 'email-2', true);
select public.dispatch_pending_notification_emails();
select pg_temp.check(pg_temp.email_status('email-2') = 'skip' and pg_temp.emails() = 0, 'e-mail off: the notification is marked skip and nothing leaves');

select pg_temp.act('M'); select public.notification_preferences_set(true, true, array['bookings']); select pg_temp.act_none();
delete from net.http_requests;
select pg_temp.notify('M', 'booking_request', 'email-3', true);
select public.dispatch_pending_notification_emails();
select pg_temp.check(pg_temp.email_status('email-3') = 'skip' and pg_temp.emails() = 0, 'a muted category is not e-mailed either');

delete from net.http_requests;
select pg_temp.notify('N', 'booking_request', 'email-4', true);
select public.dispatch_pending_notification_emails();
select pg_temp.check(pg_temp.email_status('email-4') = 'sent' and pg_temp.emails() = 1, 'a member with no row is still e-mailed');
select pg_temp.check((select bool_and(email_status in ('sent', 'skip')) from public.notifications where dedupe_key like 'prefs:email-%'),
  'the dispatcher leaves nothing pending');

-- ── GRANTS ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_table_privilege('authenticated', 'public.notification_preferences', 'select,insert,update,delete'),
  'authenticated holds nothing on the table');
select pg_temp.check(not has_table_privilege('anon', 'public.notification_preferences', 'select,insert,update,delete'),
  'anon holds nothing on the table');
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.notification_preferences'::regclass), 'RLS is on');
select pg_temp.check((select count(*) = 0 from pg_policy where polrelid = 'public.notification_preferences'::regclass),
  'no policy: the two functions are the only way in');
select pg_temp.check(has_function_privilege('authenticated', 'public.notification_preferences_get()', 'execute')
                     and has_function_privilege('authenticated', 'public.notification_preferences_set(boolean, boolean, text[])', 'execute')
                     and not has_function_privilege('anon', 'public.notification_preferences_get()', 'execute')
                     and not has_function_privilege('anon', 'public.notification_preferences_set(boolean, boolean, text[])', 'execute')
                     and not has_function_privilege('authenticated', 'public.notification_wanted(uuid, text, text)', 'execute')
                     and not has_function_privilege('authenticated', 'public.dispatch_pending_notification_emails()', 'execute'),
  'members run get/set only; the senders'' functions are theirs alone');

do $$ begin raise notice 'ALL NOTIFICATION PREFERENCES TESTS PASSED'; end $$;
rollback;
