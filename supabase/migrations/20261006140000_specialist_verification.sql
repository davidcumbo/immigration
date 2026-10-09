-- Specialist verification — the process HIMMIH Business uses for organizations, for specialists.
--
-- Until now a specialist's badge (business_profiles.is_verified) was switched on by
-- moderate_business() whenever the page was APPROVED: every published page wore it, so it
-- certified nothing. The owner decided (2026-10-06):
--
--   * verification is its own process, exactly like an organization's in HIMMIH Business: the
--     specialist asks for it with their legal name, country and tax ID, and — as the policies
--     require — their professional registration number, their website and their location; HIMMIH
--     staff review the request with everything they need; the badge exists only after an
--     approval, and staff can withdraw it with a reason;
--   * the badges given by approval are removed: every specialist starts UNVERIFIED and asks;
--   * staff review in the HIMMIH admin (immitrip.com/admin, tab "Verificações"): administrators
--     and workers holding the new 'verifications' permission.
--
-- 1. Tables, all fail-closed (RLS on, no policy, no client grant — every read and write goes
--    through the functions below):
--      specialist_verifications           the requests: PENDING, APPROVED, REJECTED, REVOKED.
--                                         One pending request per page; one live claim (pending
--                                         or approved) per tax ID and country. The tax ID lives
--                                         here and is seen in full only by reviewers.
--      specialist_verification_locations  where the request was made: the device's GPS fix,
--                                         when the specialist shared it. Seen only by reviewers.
--      specialist_verification_audit      every request, decision, withdrawal, policy change and
--                                         staff read. Append-only.
-- 2. Policies (platform_settings, all OFF): registration number, website, location required.
-- 3. The badge: is_verified is written ONLY by these functions. A guard trigger refuses any
--    other change from a signed-in caller — administrators included: an administrator verifies
--    through the review, which records who decided and when. moderate_business() stops
--    touching it: approving a page publishes it; it does not verify it.
-- 4. Functions: the owner's state and request; the staff queue, request page, decision,
--    withdrawal and policy switch.
-- 5. Data: the 10 badges given by approval are removed. No other row changes.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.specialist_verifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED')),
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 200),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  -- Normalized like organization_tax_ids (business_normalize_tax_id): letters and digits only.
  tax_id text not null check (tax_id ~ '^[A-Z0-9]{4,30}$'),
  registration_number text check (registration_number is null or char_length(registration_number) <= 80),
  website_url text check (website_url is null or char_length(website_url) <= 300),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text check (review_note is null or char_length(review_note) <= 2000),
  -- clock_timestamp, not now(): "the page's latest request" must have one answer even for two
  -- requests written in one transaction.
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  -- A withdrawal keeps the approval it ends: who approved, when, and who withdrew it, why.
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text check (revoke_reason is null or char_length(revoke_reason) <= 500)
);

create unique index if not exists specialist_verifications_one_pending
  on public.specialist_verifications (business_id) where status = 'PENDING';
-- One live claim per tax ID: a rejected or withdrawn request does not keep the number from
-- the specialist it really belongs to.
create unique index if not exists specialist_verifications_one_live_tax_id
  on public.specialist_verifications (country_code, tax_id) where status in ('PENDING', 'APPROVED');
create index if not exists specialist_verifications_queue_idx
  on public.specialist_verifications (status, created_at);
create index if not exists specialist_verifications_business_idx
  on public.specialist_verifications (business_id, created_at desc);

create table if not exists public.specialist_verification_locations (
  verification_id uuid primary key references public.specialist_verifications(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision check (accuracy_m is null or accuracy_m between 0 and 1000000),
  located_at timestamptz not null,
  recorded_at timestamptz not null default now()
);

-- No foreign keys on purpose: the trail outlives the page and the request it describes.
create table if not exists public.specialist_verification_audit (
  id bigint generated always as identity primary key,
  business_id uuid,
  verification_id uuid,
  actor_id uuid,
  actor_kind text not null check (actor_kind in ('owner', 'staff', 'system')),
  action text not null check (char_length(action) <= 64),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists specialist_verification_audit_business_idx
  on public.specialist_verification_audit (business_id, id desc);

alter table public.specialist_verifications enable row level security;
alter table public.specialist_verification_locations enable row level security;
alter table public.specialist_verification_audit enable row level security;
revoke all on public.specialist_verifications, public.specialist_verification_locations,
              public.specialist_verification_audit from public, anon, authenticated;
grant select, insert, update, delete on public.specialist_verifications,
               public.specialist_verification_locations to service_role;
grant select, insert on public.specialist_verification_audit to service_role;

drop trigger if exists specialist_verification_audit_append_only on public.specialist_verification_audit;
create trigger specialist_verification_audit_append_only
  before update or delete on public.specialist_verification_audit
  for each row execute function public.fin_block_mutation();

-- ---------------------------------------------------------------------------
-- 2. Policies staff can adjust (all OFF, like the Business verification policies)
-- ---------------------------------------------------------------------------
insert into public.platform_settings (key, bool_value) values
  ('specialist_verification_require_registration', false),
  ('specialist_verification_require_website', false),
  ('specialist_verification_require_location', false)
on conflict (key) do nothing;

create or replace function public.specialist_verification_policy(p_key text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select s.bool_value from public.platform_settings s where s.key = p_key), false);
$$;
revoke all on function public.specialist_verification_policy(text) from public, anon, authenticated;

create or replace function public.specialist_verification_policies()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'require_registration', public.specialist_verification_policy('specialist_verification_require_registration'),
    'require_website', public.specialist_verification_policy('specialist_verification_require_website'),
    'require_location', public.specialist_verification_policy('specialist_verification_require_location')
  );
$$;
revoke all on function public.specialist_verification_policies() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers: refusals the browser can tell apart, staff, audit, the page's state
-- ---------------------------------------------------------------------------

-- Same PostgREST convention as booking_refuse(): SQLSTATE 'PGRST' becomes a real HTTP status,
-- and `hint` is the stable identifier the client translates (src/lib/specialistVerification.ts).
create or replace function public.specialist_refuse(p_status integer, p_hint text, p_message text)
returns void language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise sqlstate 'PGRST' using
    message = json_build_object('code', p_status::text, 'message', p_message, 'hint', p_hint)::text,
    detail  = json_build_object('status', p_status, 'headers', json_build_object())::text;
end;
$$;
revoke all on function public.specialist_refuse(integer, text, text) from public, anon, authenticated;

/** HIMMIH staff who review specialists: administrators and workers holding 'verifications'. */
create or replace function public.specialist_verification_is_staff()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
     and (coalesce(public.is_admin(), false) or public.worker_has_permission('verifications'));
$$;
revoke all on function public.specialist_verification_is_staff() from public, anon;
grant execute on function public.specialist_verification_is_staff() to authenticated;

-- Like business_require_staff(): anyone else is told the thing does not exist.
create or replace function public.specialist_require_verification_staff()
returns void language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.specialist_verification_is_staff() then
    perform public.specialist_refuse(404, 'not_found', 'specialist: not found');
  end if;
end;
$$;
revoke all on function public.specialist_require_verification_staff() from public, anon, authenticated;

create or replace function public.specialist_verification_log(
  p_action text, p_business_id uuid, p_verification_id uuid, p_actor_kind text, p_metadata jsonb default '{}'::jsonb
)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.specialist_verification_audit (business_id, verification_id, actor_id, actor_kind, action, metadata)
  values (p_business_id, p_verification_id, auth.uid(), p_actor_kind, p_action, coalesce(p_metadata, '{}'::jsonb));
$$;
revoke all on function public.specialist_verification_log(text, uuid, uuid, text, jsonb) from public, anon, authenticated;

/** UNVERIFIED, PENDING, VERIFIED or REJECTED — the four states of an organization's verification. */
create or replace function public.specialist_verification_page_state(p_business_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, public
as $$
  select case
           when b.is_verified then 'VERIFIED'
           when latest.status = 'PENDING' then 'PENDING'
           when latest.status = 'REJECTED' then 'REJECTED'
           else 'UNVERIFIED'
         end
    from public.business_profiles b
    left join lateral (
      select v.status from public.specialist_verifications v
       where v.business_id = b.id
       order by v.created_at desc
       limit 1
    ) latest on true
   where b.id = p_business_id;
$$;
revoke all on function public.specialist_verification_page_state(uuid) from public, anon, authenticated;

/** The owner hears about every decision, in their own language. */
create or replace function public.specialist_verification_notify(p_business_id uuid, p_kind text, p_note text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid;
  v_lang text;
  v_title text;
  v_body text;
begin
  select b.owner_id, lower(left(coalesce(p.preferred_language, 'pt'), 2))
    into v_owner, v_lang
    from public.business_profiles b
    left join public.profiles p on p.id = b.owner_id
   where b.id = p_business_id;
  if v_owner is null then
    return;
  end if;
  if v_lang not in ('pt', 'en', 'es', 'fr') then
    v_lang := 'pt';
  end if;

  v_title := case p_kind || ':' || v_lang
    when 'approved:pt' then 'Página verificada'
    when 'approved:en' then 'Page verified'
    when 'approved:es' then 'Página verificada'
    when 'approved:fr' then 'Page vérifiée'
    when 'rejected:pt' then 'Verificação não aprovada'
    when 'rejected:en' then 'Verification not approved'
    when 'rejected:es' then 'Verificación no aprobada'
    when 'rejected:fr' then 'Vérification non approuvée'
    when 'revoked:pt' then 'Verificação retirada'
    when 'revoked:en' then 'Verification withdrawn'
    when 'revoked:es' then 'Verificación retirada'
    when 'revoked:fr' then 'Vérification retirée'
  end;
  v_body := case p_kind || ':' || v_lang
    when 'approved:pt' then 'O HIMMIH confirmou a sua identidade. A sua página mostra agora o selo de verificação.'
    when 'approved:en' then 'HIMMIH confirmed your identity. Your page now shows the verification badge.'
    when 'approved:es' then 'HIMMIH confirmó su identidad. Su página muestra ahora el sello de verificación.'
    when 'approved:fr' then 'HIMMIH a confirmé votre identité. Votre page affiche désormais le badge de vérification.'
    when 'rejected:pt' then coalesce(p_note, 'O pedido não foi aprovado.') || ' Pode corrigir os dados e enviar outro pedido.'
    when 'rejected:en' then coalesce(p_note, 'The request was not approved.') || ' You can correct the details and send another request.'
    when 'rejected:es' then coalesce(p_note, 'La solicitud no fue aprobada.') || ' Puede corregir los datos y enviar otra solicitud.'
    when 'rejected:fr' then coalesce(p_note, 'La demande n''a pas été approuvée.') || ' Vous pouvez corriger les informations et envoyer une autre demande.'
    when 'revoked:pt' then p_note
    when 'revoked:en' then p_note
    when 'revoked:es' then p_note
    when 'revoked:fr' then p_note
  end;

  insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
  values (
    v_owner, p_business_id, 'specialist_verification_' || p_kind, v_title, v_body, 'sent',
    '/dashboard?section=mypage',
    'specialist_verification:' || p_business_id::text || ':' || p_kind || ':'
      || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
  );
end;
$$;
revoke all on function public.specialist_verification_notify(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The badge is written only by a verification decision
-- ---------------------------------------------------------------------------
create or replace function public.business_profiles_verification_guard()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  -- The decision functions below raise this flag for their own statement. The trusted
  -- server-side path (no JWT: migrations, the service role) is not stopped either.
  if current_setting('app.specialist_verification_writer', true) = 'on' or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.is_verified := false;
  elsif new.is_verified is distinct from old.is_verified then
    raise exception 'specialist: the verification badge is given only by a verification review'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.business_profiles_verification_guard() from public, anon, authenticated;

drop trigger if exists business_profiles_verification_guard on public.business_profiles;
create trigger business_profiles_verification_guard
  before insert or update of is_verified on public.business_profiles
  for each row execute function public.business_profiles_verification_guard();

-- The moderation guard keeps moderation only. Its two badge rules ("new pages start unverified",
-- "only an admin can verify") are the guard above now — and the second would refuse a
-- 'verifications' worker's approval, which is exactly who should give the badge. The live
-- definition (pg_get_functiondef, 2026-10-06: the commented text, which no migration file holds),
-- with those lines removed and nothing else changed.
CREATE OR REPLACE FUNCTION public.enforce_business_moderation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Trusted contexts (service/cron, auth.uid() null) and admins are unrestricted.
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      -- New businesses start pending, whatever the client sends. (Unverified: see
      -- business_profiles_verification_guard.)
      IF NEW.status = 'active' THEN
        NEW.status := 'pending';
      END IF;
    ELSE -- UPDATE
      IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Only an admin can activate a business (moderation review required).';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- Approving a page publishes it; it no longer verifies it. The live definition, with the one
-- line `is_verified = (p_status = 'active')` removed and nothing else changed.
create or replace function public.moderate_business(p_business_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_old_status text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.fin_can_moderate()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select owner_id, status into v_owner, v_old_status
  from public.business_profiles where id = p_business_id for update;
  if not found then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;

  update public.business_profiles
     set status = p_status,
         admin_message = v_note,
         moderated_at = now(),
         moderated_by = (select auth.uid()),
         updated_at = now()
   where id = p_business_id;

  if p_status in ('active', 'rejected') then
    perform public.worker_log_action('approvals', case when p_status = 'rejected' then 'rejected' else 'approved' end, 'business_profile', p_business_id);
  end if;

  if p_status = 'active' and v_old_status is distinct from 'active' then
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'business_activation',
        p_idempotency_key => 'business_activation:' || p_business_id::text || ':' || extract(epoch from clock_timestamp())::text,
        p_entity_type => 'business_profile', p_entity_id => p_business_id,
        p_subject_user_id => v_owner, p_business_id => p_business_id,
        p_employee_id => (select auth.uid()), p_approval_action => 'approved',
        p_description => 'Business page activation'
      );
    exception when others then
      raise warning 'business_activation charge skipped for %: %', p_business_id, sqlerrm;
    end;
  end if;

  if p_status = 'active' then
    v_title := 'Página de negócio aprovada';
    v_body := coalesce(v_note, 'A sua página de negócio foi aprovada e já está visível na plataforma.');
  elsif p_status = 'rejected' then
    v_title := 'Página de negócio rejeitada';
    v_body := coalesce(v_note, 'A sua página de negócio não foi aprovada pela equipa.');
  else
    v_title := 'Página de negócio em revisão';
    v_body := coalesce(v_note, 'A sua página de negócio voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner,
      p_business_id,
      'business_moderation',
      v_title,
      v_body,
      'sent',
      '/specialists/' || p_business_id::text,
      'business_moderation:' || p_business_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('business_id', p_business_id, 'status', p_status, 'notified', v_owner is not null);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4a. The owner: the page's verification, and asking for it
-- ---------------------------------------------------------------------------

/** The page's verification as its owner sees it (staff may read it too). The tax ID is masked. */
create or replace function public.specialist_verification_state(p_business_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid;
  v_page_status text;
begin
  if auth.uid() is null then
    perform public.specialist_refuse(401, 'auth_required', 'specialist: authentication required');
  end if;
  select b.owner_id, b.status into v_owner, v_page_status from public.business_profiles b where b.id = p_business_id;
  if v_owner is null or (v_owner <> auth.uid() and not public.specialist_verification_is_staff()) then
    perform public.specialist_refuse(404, 'not_found', 'specialist: not found');
  end if;
  return jsonb_build_object(
    'business_id', p_business_id,
    'status', public.specialist_verification_page_state(p_business_id),
    'page_status', v_page_status,
    'policies', public.specialist_verification_policies(),
    'latest', (
      select jsonb_build_object(
        'id', v.id, 'status', v.status, 'legal_name', v.legal_name, 'country_code', v.country_code,
        'tax_id_masked', public.business_mask_tax_id(v.tax_id),
        'registration_number', v.registration_number, 'website_url', v.website_url,
        'created_at', v.created_at, 'reviewed_at', v.reviewed_at, 'review_note', v.review_note,
        'revoked_at', v.revoked_at, 'revoke_reason', v.revoke_reason
      )
      from public.specialist_verifications v
      where v.business_id = p_business_id
      order by v.created_at desc
      limit 1
    )
  );
end;
$$;
revoke all on function public.specialist_verification_state(uuid) from public, anon;
grant execute on function public.specialist_verification_state(uuid) to authenticated;

create or replace function public.specialist_request_verification(
  p_business_id uuid,
  p_legal_name text,
  p_country_code text,
  p_tax_id text,
  p_registration_number text default null,
  p_website_url text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null,
  p_located_at timestamptz default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_page public.business_profiles%rowtype;
  v_tax text;
  v_registration text := nullif(btrim(coalesce(p_registration_number, '')), '');
  v_website text := nullif(btrim(coalesce(p_website_url, '')), '');
  v_has_location boolean := p_latitude is not null and p_longitude is not null;
  v_id uuid;
  v_index text;
begin
  if v_uid is null then
    perform public.specialist_refuse(401, 'auth_required', 'specialist: authentication required');
  end if;
  -- Ownership first: nothing below may tell a stranger anything about someone else's page.
  select * into v_page from public.business_profiles b where b.id = p_business_id for update;
  if v_page.id is null or v_page.owner_id is distinct from v_uid then
    perform public.specialist_refuse(404, 'not_found', 'specialist: not found');
  end if;
  if public.business_account_blocked(v_uid) then
    perform public.specialist_refuse(403, 'account_blocked', 'specialist: this account cannot ask for verification');
  end if;
  if v_page.status is distinct from 'active' then
    perform public.specialist_refuse(409, 'page_not_active', 'specialist: the page must be approved before it is verified');
  end if;
  if v_page.is_verified then
    perform public.specialist_refuse(409, 'already_verified', 'specialist: this page is already verified');
  end if;
  if exists (select 1 from public.specialist_verifications v where v.business_id = p_business_id and v.status = 'PENDING') then
    perform public.specialist_refuse(409, 'already_pending', 'specialist: a verification request is already under review');
  end if;

  if char_length(btrim(coalesce(p_legal_name, ''))) not between 2 and 200 then
    perform public.specialist_refuse(422, 'legal_name_invalid', 'specialist: the legal name must be 2 to 200 characters');
  end if;
  if p_country_code is null or p_country_code !~ '^[A-Z]{2}$' then
    perform public.specialist_refuse(422, 'country_invalid', 'specialist: choose a country');
  end if;
  v_tax := public.business_normalize_tax_id(p_country_code, p_tax_id);
  if not public.business_tax_id_valid(p_country_code, v_tax) then
    perform public.specialist_refuse(422, 'tax_id_invalid', 'specialist: enter a valid tax ID for the selected country');
  end if;
  if v_registration is not null and char_length(v_registration) > 80 then
    perform public.specialist_refuse(422, 'registration_too_long', 'specialist: the registration number must be 80 characters or fewer');
  end if;
  if v_registration is null and public.specialist_verification_policy('specialist_verification_require_registration') then
    perform public.specialist_refuse(422, 'registration_required', 'specialist: enter your professional registration number');
  end if;
  if v_website is not null and not public.business_website_valid(v_website) then
    perform public.specialist_refuse(422, 'website_invalid', 'specialist: the website must be an https:// address');
  end if;
  if v_website is null and public.specialist_verification_policy('specialist_verification_require_website') then
    perform public.specialist_refuse(422, 'website_required', 'specialist: enter your website');
  end if;

  -- Location: a fix from this device, taken just now (the rule business_create_organization uses).
  if (p_latitude is null) <> (p_longitude is null) then
    perform public.specialist_refuse(422, 'location_invalid', 'specialist: share your current location again');
  end if;
  if not v_has_location and public.specialist_verification_policy('specialist_verification_require_location') then
    perform public.specialist_refuse(422, 'location_required', 'specialist: share your current location to ask for verification');
  end if;
  if v_has_location then
    if p_latitude not between -90 and 90 or p_longitude not between -180 and 180
       or p_latitude <> p_latitude or p_longitude <> p_longitude
       or (p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 1000000 or p_accuracy_m <> p_accuracy_m)) then
      perform public.specialist_refuse(422, 'location_invalid', 'specialist: share your current location again');
    end if;
    if p_located_at is null or p_located_at < now() - interval '15 minutes' or p_located_at > now() + interval '5 minutes' then
      perform public.specialist_refuse(422, 'location_stale', 'specialist: the location is out of date; share it again');
    end if;
  end if;

  -- The message names no page: whose number it is stays with the reviewers.
  if exists (select 1 from public.specialist_verifications v
              where v.country_code = p_country_code and v.tax_id = v_tax and v.status in ('PENDING', 'APPROVED')) then
    perform public.specialist_refuse(409, 'tax_id_taken', 'specialist: this tax ID is already used by another specialist page on HIMMIH');
  end if;

  insert into public.specialist_verifications
    (business_id, legal_name, country_code, tax_id, registration_number, website_url, submitted_by)
  values (p_business_id, btrim(p_legal_name), p_country_code, v_tax, v_registration, v_website, v_uid)
  returning id into v_id;

  if v_has_location then
    insert into public.specialist_verification_locations (verification_id, latitude, longitude, accuracy_m, located_at)
    values (v_id, round(p_latitude::numeric, 6)::double precision, round(p_longitude::numeric, 6)::double precision,
            round(p_accuracy_m::numeric, 1)::double precision, p_located_at);
  end if;

  -- The trail never carries the tax ID or the coordinates.
  perform public.specialist_verification_log('verification.requested', p_business_id, v_id, 'owner',
    jsonb_build_object('country_code', p_country_code, 'location_recorded', v_has_location));
  return jsonb_build_object('id', v_id);
exception
  when unique_violation then
    -- Two requests at the same moment: the indexes settle it, and the loser hears why.
    get stacked diagnostics v_index = constraint_name;
    if v_index = 'specialist_verifications_one_live_tax_id' then
      perform public.specialist_refuse(409, 'tax_id_taken', 'specialist: this tax ID is already used by another specialist page on HIMMIH');
    end if;
    perform public.specialist_refuse(409, 'already_pending', 'specialist: a verification request is already under review');
end;
$$;

revoke all on function public.specialist_request_verification(uuid, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz) from public, anon;
grant execute on function public.specialist_request_verification(uuid, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 4b. Staff: the queue, one request in full, the decision, a withdrawal, the policies
-- ---------------------------------------------------------------------------

/** Pending requests (oldest first), the latest decisions, and the policies. Every read is recorded. */
create or replace function public.specialist_admin_verification_queue()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_pending jsonb;
  v_decided jsonb;
begin
  perform public.specialist_require_verification_staff();

  select coalesce(jsonb_agg(q.item order by q.created_at), '[]'::jsonb)
    into v_pending
  from (
    select v.created_at, jsonb_build_object(
      'id', v.id, 'business_id', b.id, 'business_name', coalesce(b.business_name, b.name),
      'logo_url', b.logo_url, 'legal_name', v.legal_name, 'country_code', v.country_code,
      'created_at', v.created_at,
      'submitted_by', (select p.full_name from public.profiles p where p.id = v.submitted_by)
    ) as item
    from public.specialist_verifications v
    join public.business_profiles b on b.id = v.business_id
    where v.status = 'PENDING'
    order by v.created_at
    limit 200
  ) q;

  select coalesce(jsonb_agg(d.item order by d.decided_at desc), '[]'::jsonb)
    into v_decided
  from (
    select coalesce(v.revoked_at, v.reviewed_at) as decided_at, jsonb_build_object(
      'id', v.id, 'business_id', b.id, 'business_name', coalesce(b.business_name, b.name),
      'logo_url', b.logo_url, 'status', v.status, 'country_code', v.country_code,
      'decided_at', coalesce(v.revoked_at, v.reviewed_at)
    ) as item
    from public.specialist_verifications v
    join public.business_profiles b on b.id = v.business_id
    where v.status <> 'PENDING'
    order by coalesce(v.revoked_at, v.reviewed_at) desc nulls last
    limit 30
  ) d;

  perform public.specialist_verification_log('staff.queue_viewed', null, null, 'staff');
  return jsonb_build_object(
    'pending', v_pending,
    'decided', v_decided,
    'policies', public.specialist_verification_policies(),
    'can_change_policies', coalesce(public.is_admin(), false)
  );
end;
$$;
revoke all on function public.specialist_admin_verification_queue() from public, anon;
grant execute on function public.specialist_admin_verification_queue() to authenticated;

/**
 * One request with everything a reviewer needs — the page, the tax ID in full, the account that
 * owns the page, where the request was made, and the page's earlier requests. Every read is
 * recorded.
 */
create or replace function public.specialist_admin_verification_detail(p_verification_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_ver public.specialist_verifications%rowtype;
  v_page public.business_profiles%rowtype;
  v_result jsonb;
begin
  perform public.specialist_require_verification_staff();
  select * into v_ver from public.specialist_verifications v where v.id = p_verification_id;
  if v_ver.id is null then
    perform public.specialist_refuse(404, 'not_found', 'specialist: not found');
  end if;
  select * into v_page from public.business_profiles b where b.id = v_ver.business_id;

  v_result := jsonb_build_object(
    'verification', jsonb_build_object(
      'id', v_ver.id, 'status', v_ver.status, 'legal_name', v_ver.legal_name,
      'country_code', v_ver.country_code, 'tax_id', v_ver.tax_id,
      'registration_number', v_ver.registration_number, 'website_url', v_ver.website_url,
      'created_at', v_ver.created_at, 'reviewed_at', v_ver.reviewed_at, 'review_note', v_ver.review_note,
      'revoked_at', v_ver.revoked_at, 'revoke_reason', v_ver.revoke_reason,
      'submitted_by', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url)
                         from public.profiles p where p.id = v_ver.submitted_by),
      'reviewed_by', (select p.full_name from public.profiles p where p.id = v_ver.reviewed_by),
      'revoked_by', (select p.full_name from public.profiles p where p.id = v_ver.revoked_by)
    ),
    'page', jsonb_build_object(
      'id', v_page.id, 'name', coalesce(v_page.business_name, v_page.name), 'logo_url', v_page.logo_url,
      'public_id', v_page.public_id, 'categories', coalesce(to_jsonb(v_page.categories),
        case when v_page.category is not null then jsonb_build_array(v_page.category) else '[]'::jsonb end),
      'address', v_page.address, 'bio', v_page.bio, 'email', v_page.email, 'phone', v_page.phone,
      'status', v_page.status, 'is_verified', v_page.is_verified,
      'verification_status', public.specialist_verification_page_state(v_page.id),
      'created_at', v_page.created_at, 'updated_at', v_page.updated_at
    ),
    'owner', (
      select jsonb_build_object(
        'id', u.id, 'email', u.email, 'account_created_at', u.created_at,
        'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
        'country', p.country, 'city', p.current_city,
        'blocked', public.business_account_blocked(u.id),
        'pages_created', (select count(*) from public.business_profiles b where b.owner_id = u.id)
      )
      from auth.users u left join public.profiles p on p.id = u.id
      where u.id = v_page.owner_id
    ),
    'location', (
      select jsonb_build_object('latitude', l.latitude, 'longitude', l.longitude, 'accuracy_m', l.accuracy_m,
                                'located_at', l.located_at, 'recorded_at', l.recorded_at)
      from public.specialist_verification_locations l where l.verification_id = v_ver.id
    ),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'status', h.status, 'created_at', h.created_at,
                                          'reviewed_at', h.reviewed_at, 'review_note', h.review_note,
                                          'revoked_at', h.revoked_at, 'revoke_reason', h.revoke_reason)
                       order by h.created_at desc)
      from (select * from public.specialist_verifications h
             where h.business_id = v_ver.business_id and h.id <> v_ver.id
             order by h.created_at desc limit 20) h
    ), '[]'::jsonb)
  );
  perform public.specialist_verification_log('staff.verification_viewed', v_ver.business_id, v_ver.id, 'staff');
  return v_result;
end;
$$;
revoke all on function public.specialist_admin_verification_detail(uuid) from public, anon;
grant execute on function public.specialist_admin_verification_detail(uuid) to authenticated;

/** Approve or reject a pending request. Rejecting needs a note: the specialist must know what to fix. */
create or replace function public.specialist_admin_review_verification(p_verification_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_ver public.specialist_verifications%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.specialist_require_verification_staff();
  if p_approve is null then
    perform public.specialist_refuse(422, 'decision_required', 'specialist: approve or reject the request');
  end if;
  if v_note is not null and char_length(v_note) > 2000 then
    perform public.specialist_refuse(422, 'note_too_long', 'specialist: the note must be 2000 characters or fewer');
  end if;
  if not p_approve and coalesce(char_length(v_note), 0) < 3 then
    perform public.specialist_refuse(422, 'note_required', 'specialist: write a short note so the specialist knows what to correct');
  end if;
  select * into v_ver from public.specialist_verifications v where v.id = p_verification_id for update;
  if v_ver.id is null or v_ver.status <> 'PENDING' then
    perform public.specialist_refuse(404, 'not_found', 'specialist: not found');
  end if;

  update public.specialist_verifications
     set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
   where id = v_ver.id;

  if p_approve then
    perform set_config('app.specialist_verification_writer', 'on', true);
    update public.business_profiles set is_verified = true, updated_at = now() where id = v_ver.business_id;
    perform set_config('app.specialist_verification_writer', 'off', true);
  end if;

  perform public.specialist_verification_log(
    case when p_approve then 'verification.approved' else 'verification.rejected' end,
    v_ver.business_id, v_ver.id, 'staff');
  perform public.worker_log_action('verifications', case when p_approve then 'approved' else 'rejected' end,
    'specialist_verification', v_ver.id);
  perform public.specialist_verification_notify(v_ver.business_id, case when p_approve then 'approved' else 'rejected' end, v_note);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.specialist_admin_review_verification(uuid, boolean, text) from public, anon;
grant execute on function public.specialist_admin_review_verification(uuid, boolean, text) to authenticated;

/** Withdraw a page's verification (a lapsed licence, a page that changed hands). A reason is required. */
create or replace function public.specialist_admin_revoke_verification(p_verification_id uuid, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_ver public.specialist_verifications%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.specialist_require_verification_staff();
  if coalesce(char_length(v_reason), 0) not between 3 and 500 then
    perform public.specialist_refuse(422, 'reason_required', 'specialist: give a reason of 3 to 500 characters');
  end if;
  select * into v_ver from public.specialist_verifications v where v.id = p_verification_id for update;
  if v_ver.id is null or v_ver.status <> 'APPROVED' then
    perform public.specialist_refuse(404, 'not_found', 'specialist: not found');
  end if;

  update public.specialist_verifications
     set status = 'REVOKED', revoked_by = auth.uid(), revoked_at = now(), revoke_reason = v_reason
   where id = v_ver.id;

  perform set_config('app.specialist_verification_writer', 'on', true);
  update public.business_profiles set is_verified = false, updated_at = now() where id = v_ver.business_id;
  perform set_config('app.specialist_verification_writer', 'off', true);

  perform public.specialist_verification_log('verification.revoked', v_ver.business_id, v_ver.id, 'staff');
  perform public.worker_log_action('verifications', 'revoked', 'specialist_verification', v_ver.id);
  perform public.specialist_verification_notify(v_ver.business_id, 'revoked', v_reason);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.specialist_admin_revoke_verification(uuid, text) from public, anon;
grant execute on function public.specialist_admin_revoke_verification(uuid, text) to authenticated;

/** The three policies. Administrators only, like business_admin_update_setting; recorded. */
create or replace function public.specialist_admin_set_verification_policy(p_key text, p_value boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_old boolean;
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then
    perform public.specialist_refuse(404, 'not_found', 'specialist: not found');
  end if;
  if p_key not in ('specialist_verification_require_registration', 'specialist_verification_require_website',
                   'specialist_verification_require_location') or p_value is null then
    perform public.specialist_refuse(422, 'policy_invalid', 'specialist: unknown policy');
  end if;
  v_old := public.specialist_verification_policy(p_key);
  insert into public.platform_settings (key, bool_value, updated_at, updated_by)
  values (p_key, p_value, now(), auth.uid())
  on conflict (key) do update set bool_value = excluded.bool_value, updated_at = now(), updated_by = auth.uid();
  perform public.specialist_verification_log('policy.updated', null, null, 'staff',
    jsonb_build_object('key', p_key, 'from', v_old, 'to', p_value));
  return public.specialist_verification_policies();
end;
$$;
revoke all on function public.specialist_admin_set_verification_policy(text, boolean) from public, anon;
grant execute on function public.specialist_admin_set_verification_policy(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The badges given by approval are removed (owner's decision, 2026-10-06)
-- ---------------------------------------------------------------------------
update public.business_profiles set is_verified = false where is_verified;

NOTIFY pgrst, 'reload schema';
