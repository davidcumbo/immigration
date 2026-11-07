-- The second factor enforced where the data lives, for members (1 of 2): the helpers and the sensitive member
-- functions. Companion: 20261107191100_second_factor_member_tables.sql (the restrictive policy on member tables).
--
-- A member who enrolled TOTP (Settings › Two-factor) was protected only by the browser: App.tsx renders the challenge
-- gate when a session is aal1 and a factor is verified, and that is all. GoTrue issues an aal1 session to anyone who
-- knows the password, so a phished or reused password gave full access to PostgREST and to every Worker route, the
-- irreversible ones included. Four gaps, each reproduced against the live catalogue (2026-11-07 audit, NATIVE-1,
-- AUTH-2, AUTH-4, NATIVE-2 / AUTH-5); none shows signs of use (production on 2026-11-07: no account deletion, no
-- two-factor reset link on record, no push registration yet; two accounts have a verified factor).
--
-- 1. account_delete_self() took any signed-in session. A password alone could delete an account protected by
--    two-factor, and a token whose session had already been revoked ("sign out of other devices", a password change)
--    could still delete it for the rest of the token's lifetime, straight at PostgREST, skipping the Worker's R2
--    purge. It now requires a session that still exists in auth.sessions and, for an enrolled member, aal2 — both
--    checked before the claims are set aside and before a row changes. No legitimate caller loses anything: the
--    only caller is the member on Settings › Account, which is behind the challenge gate, so an enrolled member
--    holds aal2 there; a member without a factor is untouched. The confirmed-services hold (20261106110000) stays.
--
-- 2. request_mfa_reset() accepted any signed-in session as proof that "the password is already known", but a
--    session opened from the recovery link that /api/auth/recover e-mails is aal1 with no password at all. The
--    mailbox alone could therefore remove TOTP, then set a new password and enrol its own factor. The request
--    now needs a session whose first factor was a credential: amr 'password', or 'oauth' (GoTrue records 'oauth' for
--    the site's Google redirect and for the app's Apple / Google id-token sign-in alike). An 'oauth' session counts
--    only while every Google / Apple identity of the account was created before its second factor: GoTrue links a
--    new Google or Apple identity to an existing account with the same e-mail, and anyone holding the mailbox can
--    open a Google or Apple account on that address, so an identity linked after enrolment is the mailbox again.
--    A session from an e-mailed link (recovery, magic link, one-time code, signup confirmation), or such an
--    'oauth' session, is answered { sent: false, reason: 'password_session_required' }. A member who lost both the password and the authenticator
--    can no longer recover alone: the recovery link cannot change the password of an enrolled account at aal1
--    (GoTrue's own rule), so that member needs the support team. Staff accounts (user_roles: an administrator
--    or a finance, Ads or Business staff role; or an active workers row — the same accounts as staff_account() in
--    20261107194000, read from the tables so the answer does not depend on is_admin()'s assurance level) are
--    answered { sent: false, reason: 'staff_contact_admin' } — the console's layer 5 rests on this factor and the
--    Access PIN goes to the same inbox — and redeem_mfa_reset() refuses a staff account's link all the same (the
--    link is spent, the factors stay, the generic answer). The member who lost their authenticator keeps the flow
--    exactly as before: they sign in with the password (or Google / Apple), meet the gate, and ask for the link
--    from there. Neither refusal spends the member's two links a day. (The e-mail itself still leaves through
--    pg_net with the Resend key; moving it to the Worker is the separate finding on net.http_request_queue.)
--
-- 3. device_push_tokens rows were bound to the member only, never to the session that registered them, and the
--    announcement sent to every row of the member. A lost phone kept receiving every notification's title and text
--    after "sign out of other devices"; an attacker's phone registered from a password-only session kept them after
--    the victim changed the password. A registration now carries the session that made it (session_id) and needs a
--    live session at aal2 for an enrolled member; the announcement joins auth.sessions, so a phone whose session is
--    gone is not told; a daily job removes the dead rows. The native app registers at every auth event and only
--    marks the phone registered on success, so an enrolled member's phone registers once the challenge is answered
--    (MFA_CHALLENGE_VERIFIED), with the same session id. Rows registered before this change (session_id null) stop
--    receiving until the app's next start registers them again; production holds none today.
--
-- The helpers:
--   session_has_second_factor()           true when the JWT is aal2, or when the member has no verified factor
--                                         (members without two-factor are unaffected everywhere). STABLE, so a
--                                         policy written as (select public.session_has_second_factor()) evaluates it
--                                         once per statement. Executable by members: policies call it as them.
--   require_second_factor()               raises 42501, hint 'aal2_required', unless the above holds. Internal.
--   require_live_session()                the session id from the JWT, after checking auth.sessions still holds it
--                                         for this member and it has not expired; raises 42501, hint 'session_ended'
--                                         otherwise. Internal.
--   session_first_factor_is_credential()  whether the JWT's amr names 'password' or 'oauth'. Internal.
--   push_tokens_housekeeping()            removes registrations whose session is gone (and the unbound legacy rows),
--                                         once a day at 02:41 (pg_cron 'push-tokens-housekeeping'). Internal.
--
-- COMPATIBILITY. The Worker and the site deployed today keep working. A refusal is SQLSTATE 42501 with a hint;
-- worker/account/delete.ts answers it as 503 ACCOUNT_DELETE_FAILED (nothing deleted, files untouched) and
-- worker/push/routes.ts as 503 PUSH_UNAVAILABLE until they map the hints to 403 (follow-up in the code); the gate's
-- recovery button shows its generic error for the two new reasons until MfaChallengeGate maps them. Members without
-- a factor see no difference. Business and Ads sessions never call these functions.
--
-- DRIFT. Each replaced function is checked against the production definition this file was written from (md5 of
-- pg_get_functiondef) and against the definition this file writes, so the file is safe to apply twice and refuses
-- to overwrite a definition someone changed in between.
--
-- ROLLBACK (in one transaction): re-run the previous definitions — account_delete_self from 20261106110000,
-- request_mfa_reset from 20260903160000 then 20261106190200, redeem_mfa_reset from 20260903160000,
-- push_register_device from 20261105130000, push_announce_notification from 20261106100000 — then
--   select cron.unschedule('push-tokens-housekeeping');
--   drop function public.push_tokens_housekeeping(), public.require_live_session(), public.require_second_factor(),
--                 public.session_first_factor_is_credential();
--   drop function public.session_has_second_factor();   -- only after 20261107191100 is rolled back
--   alter table public.device_push_tokens drop column session_id;
--
-- REHEARSE before applying: inside BEGIN … ROLLBACK, then supabase/tests/run_second_factor_db_tests.sh and the
-- live-database suites (AGENTS.md).

set local lock_timeout = '5s';

-- A function someone changed since is never overwritten: each one must still be the production definition this
-- file was written against, or the one it writes (so the file can be applied twice).
do $drift$
declare
  v_fn record;
begin
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found
      from (values
        -- the definition this was written against, then the one this file writes
        ('public.account_delete_self()',                        array['ff606bb7046d58c4fff2573f97fb2065', '50371905b5ba3537b9e881e48a1825c0']),
        ('public.request_mfa_reset()',                          array['8616735dd6bac70304c4eb8bc2a4fdee', '9ea3842083450f9e94d0092c07923b16']),
        ('public.redeem_mfa_reset(text)',                       array['9cb773945542f12c25982d57a8ef023b', '0d590529e6ec5083c5cd4fbc4dd2f41e']),
        ('public.push_register_device(text, text, text)',       array['a4abc8bfff30d41185831e268b297f7d', 'f20c71d475249ff4578f7f47983d5cda']),
        ('public.push_announce_notification()',                 array['30792b159ac77203f43bdec90ade8cf5', '8c907852d7e92d10678b740c5988fb06'])
      ) as f(signature, accepted)
  loop
    if v_fn.found is null or not (v_fn.found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261107191000 was written against (md5 %), refusing to replace it',
        v_fn.signature, v_fn.found;
    end if;
  end loop;
end
$drift$;

-- ── The helpers ─────────────────────────────────────────────────────────────────────────────────────────────────

-- True when this session may act on what two-factor protects: the JWT says aal2, or the member never verified a
-- factor. A policy calls it as (select public.session_has_second_factor()) — an initplan, once per statement. Reads
-- auth.mfa_factors as the owner, which members cannot; answers only about the caller.
create or replace function public.session_has_second_factor()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (
           select 1
             from auth.mfa_factors f
            where f.user_id = (select auth.uid())
              and f.status = 'verified'
         )
$$;
revoke all on function public.session_has_second_factor() from public, anon;
grant execute on function public.session_has_second_factor() to authenticated, service_role;
comment on function public.session_has_second_factor() is
  'Whether this session may act on what two-factor protects: the JWT is aal2, or the member has no verified factor (members without two-factor are unaffected). STABLE; written as (select public.session_has_second_factor()) in policies so it runs once per statement.';

-- The refusal the sensitive member functions share. Internal: called by SECURITY DEFINER functions, as their owner.
create or replace function public.require_second_factor()
returns void
language plpgsql
stable
set search_path = pg_catalog, public
as $$
begin
  if not public.session_has_second_factor() then
    raise exception 'Second factor required' using errcode = '42501', hint = 'aal2_required';
  end if;
end;
$$;
revoke all on function public.require_second_factor() from public, anon, authenticated;
comment on function public.require_second_factor() is
  'Raises 42501 (hint aal2_required) unless session_has_second_factor(). For the sensitive member functions; no client may execute it.';

-- The session behind the token must still exist for this member and not have expired: a token outlives "sign out of
-- other devices" and a password change for up to an hour, and an irreversible action must not. Returns the session id
-- (what a push registration is bound to). Internal.
create or replace function public.require_live_session()
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_claim text := (select auth.jwt()) ->> 'session_id';
  v_sid uuid;
begin
  if v_uid is null
     or v_claim is null
     or v_claim !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Session ended' using errcode = '42501', hint = 'session_ended';
  end if;
  v_sid := v_claim::uuid;
  if not exists (
    select 1
      from auth.sessions s
     where s.id = v_sid
       and s.user_id = v_uid
       and (s.not_after is null or s.not_after > now())
  ) then
    raise exception 'Session ended' using errcode = '42501', hint = 'session_ended';
  end if;
  return v_sid;
end;
$$;
revoke all on function public.require_live_session() from public, anon, authenticated;
comment on function public.require_live_session() is
  'The JWT''s session id, once auth.sessions confirms the session still exists for this member and has not expired; raises 42501 (hint session_ended) otherwise. For the irreversible member functions and push registration; no client may execute it.';

-- Whether the session was opened with a credential — the password, or Google / Apple sign-in (amr 'oauth') — and
-- not only from an e-mailed link (amr 'recovery', 'magiclink', 'otp'). Reads the JWT only. Internal.
create or replace function public.session_first_factor_is_credential()
returns boolean
language sql
stable
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from jsonb_array_elements(
             case when jsonb_typeof((select auth.jwt()) -> 'amr') = 'array'
                  then (select auth.jwt()) -> 'amr'
                  else '[]'::jsonb
             end
           ) m
     where m ->> 'method' in ('password', 'oauth')
  )
$$;
revoke all on function public.session_first_factor_is_credential() from public, anon, authenticated;
comment on function public.session_first_factor_is_credential() is
  'Whether the JWT''s amr names password or oauth: a session opened with a credential, not only from an e-mailed link. For request_mfa_reset; no client may execute it.';

-- ── 1. account_delete_self: a live session, and aal2 for an enrolled member ──────────────────────────────────────

create or replace function public.account_delete_self()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_prev_sub text := current_setting('request.jwt.claim.sub', true);
  v_prev_claims text := current_setting('request.jwt.claims', true);
  v_cleared integer := 0;
  v_kept integer := 0;
  v_hold jsonb;
  v_tombstone text;
  r record;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.account_deletions where user_id = v_uid) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  -- 20261107191000. The most irreversible action on the platform asks two more things of the session, before the
  -- claims are set aside and before a single row changes: the session behind the token must still exist (a token
  -- outliving "sign out of other devices" or a password change could otherwise still delete the account), and a
  -- member who enrolled a second factor must have passed it in this session (a password alone is not enough to
  -- delete an account protected by two-factor). Both refuse with 42501; the hint names which one.
  perform public.require_live_session();
  perform public.require_second_factor();

  -- A specialist with a confirmed service still to be performed cannot leave (the header of this migration): refused here,
  -- before the claims are set aside and before a single row changes. The refusal is an error, never an answer, so the Worker
  -- route reads it as a failure and does not touch the member's files.
  v_hold := public.account_exit_hold(v_uid);
  if (v_hold ->> 'count')::integer > 0 then
    perform public.booking_refuse(409, 'confirmed_services', 'Confirmed services must finish first.', v_hold::text);
  end if;

  -- From here the function is the trusted server-side path (see THE GUARDS); v_uid is all it uses.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- (1) What a hard delete would have done, from the catalogue: single-column foreign keys of
  --     public tables to profiles or auth.users. Deletes first, then the references cleared.
  --     Besides the cascades, the member's own private modules (see WHAT GOES) are deleted.
  for r in
    select k.tbl, k.col, k.act
      from (
        select con.conrelid::regclass as tbl, att.attname as col,
               case
                 when con.confdeltype = 'c' then 'delete'
                 when con.confdeltype = 'n' then 'clear'
                 when rel.relname like 'journey\_%' or rel.relname = 'publicity_screens' then 'delete'
               end as act
          from pg_constraint con
          join pg_class rel on rel.oid = con.conrelid
          join pg_namespace nsp on nsp.oid = rel.relnamespace
          join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
         where con.contype = 'f'
           and array_length(con.conkey, 1) = 1
           and nsp.nspname = 'public'
           and con.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
           and con.conrelid <> 'public.profiles'::regclass
           and con.conrelid <> 'public.account_deletions'::regclass
      ) k
     where k.act is not null
     order by case k.act when 'delete' then 0 else 1 end, k.tbl::text
  loop
    begin
      if r.act = 'delete' then
        execute format('delete from %s where %I = $1', r.tbl, r.col) using v_uid;
      else
        execute format('update %s set %I = null where %I = $1', r.tbl, r.col, r.col) using v_uid;
      end if;
      v_cleared := v_cleared + 1;
    exception when insufficient_privilege or foreign_key_violation then
      -- (a) An append-only ledger or audit trail (financial_*, ad_*, organization_audit_logs,
      -- community contributions…): the guard that makes it append-only answers 42501 to this
      -- statement as it would to any other. (b) A row a kept record still points at — an advertiser's
      -- creative on the media asset the member uploaded, a contribution on the event they organised —
      -- answers 23503, as a hard delete would. Either way the rows stay, pointing at a profile with
      -- nothing of the person left in it, like the references below. Any other error ends the call
      -- and leaves the account whole.
      v_kept := v_kept + 1;
    end;
    -- Everything else with 'r' (restrict), 'a' (no action) or 'd' (set default) is kept, as a hard
    -- delete would have refused: the ledgers, help requests, advertiser and organisation records.
  end loop;

  -- (2) The profile stays for the ledgers that point at it, with nothing of the person in it.
  update public.profiles
     set full_name = 'Conta eliminada',
         username = null,
         email = null,
         avatar_url = null,
         poster_url = null,
         poster_background_id = null,
         bio = null,
         birth_date = null,
         gender = null,
         profession = null,
         interests = '{}',
         spoken_languages = '{}',
         language = null,
         preferred_language = null,
         continent = null,
         country = null,
         country_code = null,
         current_city = null,
         current_city_id = null,
         origin_continent = null,
         origin_country = null,
         origin_country_code = null,
         origin_city = null,
         origin_city_id = null,
         destination_country = null,
         destination_country_code = null,
         leadership_city = null,
         leadership_country_id = null,
         platform_role = 'user',
         appointed_at = null,
         appointed_by = null,
         status = 'deactivated',
         deactivated_until = '9999-12-31 00:00:00+00'::timestamptz,
         deactivation_reason = 'account_deleted'
   where id = v_uid;

  -- (3) The sign-in identity ends. The e-mail is freed, the password gone, every provider link,
  --     session, refresh token and MFA factor removed, and sign-in refused for good.
  v_tombstone := 'deleted-' || replace(v_uid::text, '-', '') || '@deleted.invalid';
  for r in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'auth' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
     order by c.table_name
  loop
    execute format('delete from auth.%I where user_id::text = $1', r.table_name) using v_uid::text;
  end loop;
  update auth.users
     set email = v_tombstone,
         encrypted_password = null,
         email_change = '',
         email_change_token_new = '',
         email_change_token_current = '',
         phone = null,
         phone_change = '',
         raw_user_meta_data = '{}'::jsonb,
         raw_app_meta_data = jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'deleted_at', now()),
         banned_until = '9999-12-31 00:00:00+00'::timestamptz,
         updated_at = now()
   where id = v_uid;

  insert into public.account_deletions (user_id, references_cleared) values (v_uid, v_cleared);
  perform set_config('request.jwt.claim.sub', coalesce(v_prev_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);
  return jsonb_build_object('ok', true, 'cleared', v_cleared, 'kept', v_kept);
end;
$$;
revoke all on function public.account_delete_self() from public, anon;
grant execute on function public.account_delete_self() to authenticated;
comment on function public.account_delete_self() is
  'The signed-in member deletes their own account: rows a hard delete would cascade are deleted, references it would clear are cleared (from the catalogue), the Painel de Viagem and publicity screens are deleted, the profile is anonymised, the auth identity tombstoned and banned, every GoTrue row of the account removed. Idempotent. REFUSED (409 confirmed_services) while the member owns a business with a confirmed service still to be performed; REFUSED (42501, hint session_ended) when the token''s session no longer exists; REFUSED (42501, hint aal2_required) for a member with a verified second factor whose session has not passed it. Called by the Worker (worker/account/delete.ts) after a fresh session check.';

-- ── 2. The two-factor reset: a credential session, never staff ──────────────────────────────────────────────────

create or replace function public.request_mfa_reset()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_email   text;
  v_lang    text;
  v_count   int;
  v_last    timestamptz;
  v_oldest  timestamptz;
  v_token   text;
  v_key     text;
  v_link    text;
  v_subject text;
  v_html    text;
  v_intro   text;
  v_cta     text;
  v_note    text;
  v_ignore  text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Nothing to recover if two-factor is not actually enabled.
  if not exists (
    select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified'
  ) then
    return jsonb_build_object('sent', false, 'reason', 'no_factor');
  end if;

  -- 20261107191000. The mailbox alone must never remove the second factor. A session opened from an e-mailed link
  -- (a recovery link, a magic link, a one-time code) proves only the inbox, which is also where this link goes;
  -- the request needs a session whose first factor was a credential: the password, or Google / Apple sign-in.
  if not public.session_first_factor_is_credential() then
    return jsonb_build_object('sent', false, 'reason', 'password_session_required');
  end if;
  -- A Google / Apple session counts only while every such identity of the account predates its second factor.
  -- GoTrue links a new Google or Apple identity to an existing account whose e-mail matches, and whoever controls
  -- the mailbox can open a Google or Apple account on that address: an identity linked after enrolment proves no
  -- more than the inbox.
  if not (coalesce((select auth.jwt()) -> 'amr', '[]'::jsonb) @> '[{"method": "password"}]'::jsonb)
     and exists (
       select 1
         from auth.identities i
        where i.user_id = v_uid
          and i.provider not in ('email', 'phone')
          and i.created_at >= (select min(f.created_at) from auth.mfa_factors f
                                where f.user_id = v_uid and f.status = 'verified')
     ) then
    return jsonb_build_object('sent', false, 'reason', 'password_session_required');
  end if;
  -- Staff are never reset by e-mail (docs/runbooks/staff-console.md, layer 5): an administrator, a holder of a
  -- finance, Ads or Business staff role, or an active console worker asks another administrator. Read from the
  -- tables, not through the is_admin helper, so the answer does not depend on the session's assurance level.
  if exists (select 1 from public.user_roles ur
              where ur.user_id = v_uid
                and (ur.role = 'admin' or ur.financial_role is not null
                     or ur.ads_role is not null or ur.business_role is not null))
     or exists (select 1 from public.workers w where w.id = v_uid and w.is_active) then
    return jsonb_build_object('sent', false, 'reason', 'staff_contact_admin');
  end if;

  select count(*), max(created_at), min(created_at)
    into v_count, v_last, v_oldest
    from public.mfa_reset_tokens
   where user_id = v_uid and created_at > now() - interval '24 hours';

  -- At most 2 per rolling 24h.
  if v_count >= 2 then
    return jsonb_build_object(
      'sent', false, 'reason', 'daily_limit',
      'retry_after_seconds', greatest(0, ceil(extract(epoch from (v_oldest + interval '24 hours' - now())))::int)
    );
  end if;

  -- ...and never two inside 5 hours.
  if v_last is not null and v_last > now() - interval '5 hours' then
    return jsonb_build_object(
      'sent', false, 'reason', 'cooldown',
      'retry_after_seconds', greatest(0, ceil(extract(epoch from (v_last + interval '5 hours' - now())))::int)
    );
  end if;

  select u.email into v_email from auth.users u where u.id = v_uid;
  if v_email is null or v_email = '' then
    return jsonb_build_object('sent', false, 'reason', 'no_email');
  end if;

  select coalesce(nullif(p.language, ''), 'pt') into v_lang from public.profiles p where p.id = v_uid;
  v_lang := coalesce(v_lang, 'pt');

  -- Issuing a new link retires every earlier unused one.
  update public.mfa_reset_tokens set used_at = now()
   where user_id = v_uid and used_at is null;

  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.mfa_reset_tokens (user_id, token_hash, expires_at)
  values (v_uid, encode(digest(v_token, 'sha256'), 'hex'), now() + interval '30 minutes');

  v_link := 'https://immitrip.com/mfa-reset?token=' || v_token;

  v_subject := case v_lang
    when 'en' then 'Reset your two-factor authentication'
    when 'es' then 'Restablecer tu autenticacion de dos factores'
    when 'fr' then 'Reinitialiser votre authentification a deux facteurs'
    when 'sw' then 'Weka upya uthibitishaji wako wa hatua mbili'
    else 'Repor a sua autenticacao de dois fatores' end;
  v_intro := case v_lang
    when 'en' then 'You asked to reset two-factor authentication on your IMMIH account. Click the button below to turn it off, then sign in and set it up again.'
    when 'es' then 'Has solicitado restablecer la autenticacion de dos factores de tu cuenta IMMIH. Pulsa el boton para desactivarla, luego inicia sesion y vuelve a configurarla.'
    when 'fr' then 'Vous avez demande a reinitialiser l''authentification a deux facteurs de votre compte IMMIH. Cliquez sur le bouton pour la desactiver, puis connectez-vous et reconfigurez-la.'
    when 'sw' then 'Uliomba kuweka upya uthibitishaji wa hatua mbili wa akaunti yako ya HIMMIH. Bofya kitufe hapa chini ili kuuzima, kisha uingie na uuweke tena.'
    else 'Pediu para repor a autenticacao de dois fatores da sua conta IMMIH. Clique no botao abaixo para a desativar, depois inicie sessao e volte a configura-la.' end;
  v_cta := case v_lang
    when 'en' then 'Disable two-factor authentication'
    when 'es' then 'Desactivar la autenticacion de dos factores'
    when 'fr' then 'Desactiver l''authentification a deux facteurs'
    when 'sw' then 'Zima uthibitishaji wa hatua mbili'
    else 'Desativar autenticacao de dois fatores' end;
  v_note := case v_lang
    when 'en' then 'This link works once and expires in 30 minutes.'
    when 'es' then 'Este enlace funciona una sola vez y caduca en 30 minutos.'
    when 'fr' then 'Ce lien fonctionne une seule fois et expire dans 30 minutes.'
    when 'sw' then 'Kiungo hiki kinafanya kazi mara moja tu na muda wake unaisha baada ya dakika 30.'
    else 'Este link funciona uma unica vez e expira em 30 minutos.' end;
  v_ignore := case v_lang
    when 'en' then 'If you did not request this, ignore this email — your account is unchanged and two-factor stays on.'
    when 'es' then 'Si no lo solicitaste, ignora este correo: tu cuenta no cambia y la verificacion en dos pasos sigue activa.'
    when 'fr' then 'Si vous n''etes pas a l''origine de cette demande, ignorez cet e-mail : votre compte reste inchange et la double authentification reste active.'
    when 'sw' then 'Ikiwa si wewe uliyeomba, puuza barua pepe hii — akaunti yako haijabadilika na uthibitishaji wa hatua mbili unabaki umewashwa.'
    else 'Se nao foi voce a pedir, ignore este email — a sua conta fica inalterada e a verificacao em dois passos continua ativa.' end;

  v_html :=
    '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:520px">' ||
    '<p>' || v_intro || '</p>' ||
    '<p style="margin:28px 0"><a href="' || v_link || '" style="background:#2E6194;color:#fff;padding:12px 20px;border-radius:4px;text-decoration:none;display:inline-block">' || v_cta || '</a></p>' ||
    '<p style="color:#555;font-size:13px">' || v_note || '</p>' ||
    '<p style="color:#555;font-size:13px">' || v_ignore || '</p>' ||
    '</div>';

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';
  if v_key is null then
    return jsonb_build_object('sent', false, 'reason', 'mail_unavailable');
  end if;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', 'IMMIH <noreply@immitrip.com>',
      'to', jsonb_build_array(v_email),
      'subject', v_subject,
      'html', v_html
    )
  );

  -- Masked so the UI can say exactly where it went without exposing the address.
  return jsonb_build_object(
    'sent', true,
    'email_masked', left(v_email, 1) || '***@' || split_part(v_email, '@', 2)
  );
end;
$$;

create or replace function public.redeem_mfa_reset(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_row public.mfa_reset_tokens;
begin
  -- Shape check first so a malformed value never reaches the hash/lookup.
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false);
  end if;

  select * into v_row
    from public.mfa_reset_tokens
   where token_hash = encode(digest(p_token, 'sha256'), 'hex')
     and used_at is null
     and expires_at > now()
   for update;

  -- One generic answer for expired, already-used and never-existed, so the endpoint cannot be
  -- used to probe which tokens are real.
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  -- 20261107191000. A staff account is never reset by e-mail (docs/runbooks/staff-console.md, layer 5): the
  -- link is spent, the factors stay, and the answer is the generic one.
  if exists (select 1 from public.user_roles ur
              where ur.user_id = v_row.user_id
                and (ur.role = 'admin' or ur.financial_role is not null
                     or ur.ads_role is not null or ur.business_role is not null))
     or exists (select 1 from public.workers w where w.id = v_row.user_id and w.is_active) then
    update public.mfa_reset_tokens set used_at = now() where id = v_row.id;
    return jsonb_build_object('ok', false);
  end if;

  delete from auth.mfa_factors where user_id = v_row.user_id;
  update public.mfa_reset_tokens set used_at = now() where id = v_row.id;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.request_mfa_reset() from public, anon;
grant execute on function public.request_mfa_reset() to authenticated;
revoke all on function public.redeem_mfa_reset(text) from public;
grant execute on function public.redeem_mfa_reset(text) to anon, authenticated;

-- ── 3. Push registrations bound to their session ────────────────────────────────────────────────────────────────

alter table public.device_push_tokens add column if not exists session_id uuid;
comment on column public.device_push_tokens.session_id is
  'The auth.sessions row that registered this phone (20261107191000). The announcement tells only phones whose session still exists; null marks a row from before the binding, which receives nothing and is removed by push_tokens_housekeeping().';

create or replace function public.push_register_device(p_token text, p_platform text, p_app_version text default '')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  -- 20261107191000. The registration is bound to the session that made it, so a phone signed out from elsewhere
  -- ("sign out of other devices", a password change) stops receiving the moment its session is gone; and a member
  -- who enrolled a second factor registers a phone only from a session that passed it — the app registers again
  -- once the challenge is answered (src/native/push.ts, AuthContext on MFA_CHALLENGE_VERIFIED).
  v_sid := public.require_live_session();
  perform public.require_second_factor();
  if p_token is null or char_length(p_token) not between 32 and 4096 or p_token !~ '^[A-Za-z0-9_:.-]+$' then
    raise exception 'Invalid token' using errcode = '22023';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android') then
    raise exception 'Invalid platform' using errcode = '22023';
  end if;

  insert into public.device_push_tokens as d (token, user_id, session_id, platform, app_version)
  values (p_token, v_uid, v_sid, p_platform, left(coalesce(p_app_version, ''), 32))
  on conflict (token) do update
    set user_id = excluded.user_id,
        session_id = excluded.session_id,
        platform = excluded.platform,
        app_version = excluded.app_version,
        last_seen_at = now();

  -- At most ten devices per member: the ones not seen for longest go.
  delete from public.device_push_tokens d
   where d.user_id = v_uid
     and d.token not in (
       select token from public.device_push_tokens
        where user_id = v_uid
        order by last_seen_at desc
        limit 10
     );
end;
$$;

create or replace function public.push_announce_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_tokens jsonb;
  v_body jsonb;
  v_ts bigint;
  v_sig text;
begin
  if new.user_id is null then
    return null;
  end if;
  -- Due later: whatever delivers it then is what should announce it.
  if new.scheduled_for is not null and new.scheduled_for > now() then
    return null;
  end if;
  -- The member asked for no push, or muted this category: it stays in the app.
  if not public.notification_wanted(new.user_id, new.type, 'push') then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('token', t.token, 'platform', t.platform)), '[]'::jsonb)
    into v_tokens
    from (
      -- 20261107191000: only phones whose session still exists. A registration from before registrations were
      -- bound to a session (session_id null) is not told; that phone registers again at the app's next start.
      select d.token, d.platform
        from public.device_push_tokens d
        join auth.sessions s on s.id = d.session_id and s.user_id = d.user_id
       where d.user_id = new.user_id
         and (s.not_after is null or s.not_after > now())
       order by d.last_seen_at desc
       limit 10
    ) t;
  if v_tokens = '[]'::jsonb then
    return null;
  end if;

  -- Configuration from Vault (shared with feed_notify_edge). Absent or malformed: do nothing.
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'feed_webhook_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'feed_webhook_secret' limit 1;
  if v_url is null or v_url !~ '^https://[a-z0-9.-]+/api/internal/db-event$' or v_secret is null or char_length(v_secret) < 32 then
    return null;
  end if;

  v_body := jsonb_build_object(
    'v', 1,
    'kind', 'push',
    'notification_id', new.id,
    'user_id', new.user_id,
    'title', left(coalesce(new.title, ''), 120),
    'body', left(coalesce(new.content, ''), 500),
    'url', new.link_path,
    'tokens', v_tokens,
    'at', now()
  );
  v_ts := extract(epoch from clock_timestamp())::bigint;
  v_sig := encode(extensions.hmac(convert_to(v_ts::text || '.' || v_body::text, 'UTF8'),
                                  convert_to(v_secret, 'UTF8'), 'sha256'), 'hex');
  perform net.http_post(
    url := v_url,
    body := v_body,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'User-Agent', 'himmih-db-events/1',
      'X-Himmih-Signature', format('t=%s,v1=%s', v_ts, v_sig)
    ),
    timeout_milliseconds := 5000
  );
  return null;
exception when others then
  -- Never fail the notification being written; the member still sees it in the app.
  return null;
end;
$$;
revoke all on function public.push_register_device(text, text, text) from public, anon;
grant execute on function public.push_register_device(text, text, text) to authenticated;
-- The trigger function stays nobody's to call (as 20261105150000 left it).
revoke all on function public.push_announce_notification() from public, anon, authenticated;

comment on function public.push_announce_notification() is
  'AFTER INSERT on notifications: for a member who wants push for this category (notification_wanted) and has a phone registered from a session that still exists (device_push_tokens joined to auth.sessions), posts the notification''s title, text, screen and that member''s devices to the Worker through pg_net, signed, so the phone is told (worker/events/pushEvents.ts). Inert until the vault secrets feed_webhook_url / feed_webhook_secret exist. Never raises.';

-- The dead registrations: a session that ended, or a row from before registrations were bound to one. Once a day.
create or replace function public.push_tokens_housekeeping()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_removed integer;
begin
  delete from public.device_push_tokens d
   where d.session_id is null
      or not exists (
           select 1
             from auth.sessions s
            where s.id = d.session_id
              and s.user_id = d.user_id
              and (s.not_after is null or s.not_after > now())
         );
  get diagnostics v_removed = row_count;
  return v_removed;
end;
$$;
revoke all on function public.push_tokens_housekeeping() from public, anon, authenticated;
comment on function public.push_tokens_housekeeping() is
  'Removes push registrations whose session no longer exists (or has expired), and the unbound rows from before 20261107191000. Returns how many. Daily (pg_cron push-tokens-housekeeping); no client may execute it.';

-- Once a day, on a minute no other job uses (the job list of 2026-11-07: 03:01, 03:36, 04:01, 04:18, 05:31, 07:01,
-- 07:03, 08:13, 09:01; 02:41 is free).
do $cron$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is not installed; push-tokens-housekeeping not scheduled';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'push-tokens-housekeeping') then
    perform cron.unschedule('push-tokens-housekeeping');
  end if;
  perform cron.schedule('push-tokens-housekeeping', '41 2 * * *', 'select public.push_tokens_housekeeping();');
end;
$cron$;

-- The rule, checked against what is scheduled now: no other active job may fire at 02:41.
do $cron_check$
declare
  v_other text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return;
  end if;
  with jobs as (
    select jobname, split_part(btrim(schedule), ' ', 1) as m, split_part(btrim(schedule), ' ', 2) as h
      from cron.job
     where active and jobname <> 'push-tokens-housekeeping'
  )
  select string_agg(j.jobname, ', ' order by j.jobname) into v_other
    from jobs j
   where (j.h = '*' or (j.h ~ '^\d+$' and j.h::integer = 2) or (j.h ~ '^\*/\d+$' and 2 % split_part(j.h, '/', 2)::integer = 0))
     and (j.m = '*'
       or (j.m ~ '^\d+$' and j.m::integer = 41)
       or (j.m ~ '^\*/\d+$' and 41 % split_part(j.m, '/', 2)::integer = 0)
       or (j.m ~ '^\d+-\d+/\d+$'
           and 41 between split_part(split_part(j.m, '/', 1), '-', 1)::integer and split_part(split_part(j.m, '/', 1), '-', 2)::integer
           and (41 - split_part(split_part(j.m, '/', 1), '-', 1)::integer) % split_part(j.m, '/', 2)::integer = 0));
  if v_other is not null then
    raise exception 'push-tokens-housekeeping would share 02:41 with: %', v_other;
  end if;
end;
$cron_check$;

-- Self-check: the migration aborts unless every gap is closed and nothing a caller needs was lost.
do $check$
declare
  v_src text;
  v_missing boolean;
begin
  -- The helpers: members may ask the question; the guards and the housekeeping are nobody's to call.
  if not has_function_privilege('authenticated', 'public.session_has_second_factor()', 'execute')
     or has_function_privilege('anon', 'public.session_has_second_factor()', 'execute') then
    raise exception 'second factor: session_has_second_factor() grants are not as intended';
  end if;
  if has_function_privilege('authenticated', 'public.require_second_factor()', 'execute')
     or has_function_privilege('authenticated', 'public.require_live_session()', 'execute')
     or has_function_privilege('authenticated', 'public.session_first_factor_is_credential()', 'execute')
     or has_function_privilege('authenticated', 'public.push_tokens_housekeeping()', 'execute')
     or has_function_privilege('anon', 'public.require_second_factor()', 'execute')
     or has_function_privilege('anon', 'public.require_live_session()', 'execute')
     or has_function_privilege('anon', 'public.session_first_factor_is_credential()', 'execute')
     or has_function_privilege('anon', 'public.push_tokens_housekeeping()', 'execute') then
    raise exception 'second factor: an internal guard is executable by a client role';
  end if;
  if not (select p.prosecdef and p.provolatile = 's' from pg_proc p where p.oid = 'public.session_has_second_factor()'::regprocedure) then
    raise exception 'second factor: session_has_second_factor() must be STABLE SECURITY DEFINER';
  end if;

  -- 1. account_delete_self carries both guards and kept the confirmed-services hold and its grants.
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.account_delete_self()'::regprocedure;
  if v_src !~ 'require_live_session' or v_src !~ 'require_second_factor' then
    raise exception 'second factor: account_delete_self() lacks a guard';
  end if;
  if v_src !~ 'account_exit_hold' or v_src !~ 'booking_refuse' then
    raise exception 'second factor: account_delete_self() lost the confirmed-services hold';
  end if;
  if position('require_second_factor' in v_src) > position('set_config(''request.jwt.claim.sub'', ''''' in v_src) then
    raise exception 'second factor: account_delete_self() checks the session after setting the claims aside';
  end if;
  if not has_function_privilege('authenticated', 'public.account_delete_self()', 'execute')
     or has_function_privilege('anon', 'public.account_delete_self()', 'execute') then
    raise exception 'second factor: account_delete_self() grants changed';
  end if;

  -- 2. The reset: the credential check and the staff refusals, on the production body (its Kiswahili text kept).
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.request_mfa_reset()'::regprocedure;
  if v_src !~ 'password_session_required' or v_src !~ 'staff_contact_admin' or v_src !~ 'session_first_factor_is_credential'
     or v_src !~ 'auth\.identities' then
    raise exception 'second factor: request_mfa_reset() lacks a refusal';
  end if;
  if position('staff_contact_admin' in v_src) > position('insert into public.mfa_reset_tokens' in v_src)
     or position('auth.identities' in v_src) > position('insert into public.mfa_reset_tokens' in v_src) then
    raise exception 'second factor: request_mfa_reset() refuses after issuing the link';
  end if;
  if v_src !~ 'Weka upya uthibitishaji' then
    raise exception 'second factor: request_mfa_reset() is not built on the production body (20261106190200)';
  end if;
  if v_src ~ 'is_admin\(' or v_src !~ 'business_role' or v_src !~ 'public\.workers' then
    raise exception 'second factor: request_mfa_reset() must read the staff roles from the tables';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.redeem_mfa_reset(text)'::regprocedure;
  if v_src !~ 'public\.workers' or v_src !~ 'public\.user_roles' or v_src !~ 'business_role' then
    raise exception 'second factor: redeem_mfa_reset() would still reset a staff account';
  end if;
  if position('business_role' in v_src) > position('delete from auth.mfa_factors' in v_src) then
    raise exception 'second factor: redeem_mfa_reset() checks for staff after removing the factors';
  end if;
  if not has_function_privilege('authenticated', 'public.request_mfa_reset()', 'execute')
     or has_function_privilege('anon', 'public.request_mfa_reset()', 'execute')
     or not has_function_privilege('anon', 'public.redeem_mfa_reset(text)', 'execute') then
    raise exception 'second factor: the reset functions'' grants changed';
  end if;

  -- 3. Push: the column, the bound registration, the session-aware announcement, the housekeeping.
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'device_push_tokens' and column_name = 'session_id') then
    raise exception 'second factor: device_push_tokens.session_id is missing';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.push_register_device(text, text, text)'::regprocedure;
  if v_src !~ 'require_live_session' or v_src !~ 'require_second_factor' or v_src !~ 'session_id = excluded.session_id' then
    raise exception 'second factor: push_register_device() does not bind the registration to the session';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.push_announce_notification()'::regprocedure;
  if v_src !~ 'join auth.sessions' or v_src !~ 'notification_wanted' then
    raise exception 'second factor: push_announce_notification() would still tell a phone whose session ended';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.notifications'::regclass and t.tgname = 'push_announce_notification') then
    raise exception 'second factor: the announcement trigger is gone';
  end if;
  if not has_function_privilege('authenticated', 'public.push_register_device(text, text, text)', 'execute')
     or has_function_privilege('anon', 'public.push_register_device(text, text, text)', 'execute') then
    raise exception 'second factor: push_register_device() grants changed';
  end if;
  if has_function_privilege('authenticated', 'public.push_announce_notification()', 'execute')
     or has_function_privilege('anon', 'public.push_announce_notification()', 'execute') then
    raise exception 'second factor: push_announce_notification() is executable by a client role';
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select not exists (select 1 from cron.job where jobname = 'push-tokens-housekeeping' and active
                                    and schedule = '41 2 * * *' and command ~ 'push_tokens_housekeeping')$q$
       into v_missing;
    if v_missing then
      raise exception 'second factor: push-tokens-housekeeping is not scheduled';
    end if;
  end if;
end
$check$;
