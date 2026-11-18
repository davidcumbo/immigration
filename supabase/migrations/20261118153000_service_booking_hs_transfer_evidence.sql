-- Service bookings (HS-): same transfer-reference + evidence path as credits (HK-/HP-).
-- The 2026111814… migration added the HS check on purpose columns but never taught
-- transfer_reference_new / transfer_evidence_record / staff list about HS, so
-- booking_request_manual_payment fell back to a short HS-XXXXXXXX without name/time/place.

-- 1. Format: allow HS in the registry (was H[ABCKPT] only).
alter table public.payment_references drop constraint if exists payment_references_format;
alter table public.payment_references add constraint payment_references_format
  check (reference ~ '^H[ABCKPST]((-[A-Z]+)*-[0-9A-Z]{6,8}|-[0-9A-Z]{6,8}(-[A-Z]+)*-[0-9]{14}([NS][0-9]{6}[EW][0-9]{7})?)$'
    and char_length(reference) <= 140);

drop index if exists public.payment_references_code_key;
create unique index if not exists payment_references_code_key
  on public.payment_references ((split_part(reference, '-', 1)), (split_part(reference, '-', 2)))
  where reference ~ '^H[ABCKPST]-[0-9A-Z]{6,8}(-[A-Z]+)*-[0-9]{14}';

-- 2. transfer_evidence.purpose accepts HS.
alter table public.transfer_evidence drop constraint if exists transfer_evidence_purpose_check;
alter table public.transfer_evidence
  add constraint transfer_evidence_purpose_check
  check (purpose in ('HP', 'HK', 'HT', 'HA', 'HB', 'HC', 'HS'));

-- 3. Generator knows HS → service_booking_payment_requests.
create or replace function public.transfer_reference_new(p_prefix text, p_source text, p_user_id uuid)
returns text language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_expected text := case p_prefix
    when 'HB' then 'business_plan_requests'
    when 'HC' then 'business_credit_requests'
    when 'HP' then 'ai_subscription_requests'
    when 'HK' then 'ai_credit_purchase_requests'
    when 'HT' then 'payment_assistance_sessions'
    when 'HA' then 'ad_manual_deposits'
    when 'HS' then 'service_booking_payment_requests'
  end;
  v_full_name text;
  v_name text;
  v_evidence_id uuid;
  v_latitude numeric;
  v_longitude numeric;
  v_stamp text;
  v_reference text;
  v_attempt integer := 0;
begin
  if v_expected is null or p_source is null or v_expected <> p_source then
    raise exception 'payment reference: unknown prefix % for %', coalesce(p_prefix, 'null'), coalesce(p_source, 'null')
      using errcode = '22023';
  end if;
  select nullif(btrim(p.full_name), '') into v_full_name from public.profiles p where p.id = p_user_id;
  v_name := public.transfer_reference_name(v_full_name);
  select e.id, e.latitude, e.longitude into v_evidence_id, v_latitude, v_longitude
    from public.transfer_evidence e
   where e.user_id = p_user_id and e.purpose = p_prefix and e.used_at is null
     and e.created_at >= now() - interval '15 minutes'
   order by e.created_at desc, e.id
   limit 1
   for update skip locked;
  v_stamp := to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS')
    || case when v_latitude is null then '' else
         case when v_latitude < 0 then 'S' else 'N' end || lpad((round(abs(v_latitude) * 10000))::bigint::text, 6, '0')
         || case when v_longitude < 0 then 'W' else 'E' end || lpad((round(abs(v_longitude) * 10000))::bigint::text, 7, '0')
       end;
  loop
    v_attempt := v_attempt + 1;
    v_reference := p_prefix
      || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, case when v_name is null then 8 else 6 end))
      || coalesce('-' || v_name, '')
      || '-' || v_stamp;
    begin
      insert into public.payment_references (reference, source, user_id, full_name)
      values (v_reference, p_source, p_user_id, v_full_name);
      exit;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise;
      end if;
    end;
  end loop;
  if v_evidence_id is not null then
    update public.transfer_evidence set used_at = now(), reference = v_reference, source = p_source where id = v_evidence_id;
  end if;
  return v_reference;
end;
$$;
revoke all on function public.transfer_reference_new(text, text, uuid) from public, anon, authenticated, service_role;

-- 4. Record evidence for HS.
create or replace function public.transfer_evidence_record(
  p_user_id uuid,
  p_purpose text,
  p_photo_key text,
  p_photo_taken_at timestamptz,
  p_latitude numeric,
  p_longitude numeric,
  p_accuracy_m numeric,
  p_located_at timestamptz,
  p_network_country text,
  p_user_agent text
)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_created timestamptz;
  v_key text := nullif(btrim(coalesce(p_photo_key, '')), '');
  v_has_location boolean := p_latitude is not null and p_longitude is not null;
begin
  if p_user_id is null or not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'transfer evidence: unknown member' using errcode = '42501';
  end if;
  if p_purpose is null or p_purpose not in ('HP', 'HK', 'HT', 'HA', 'HB', 'HC', 'HS') then
    raise exception 'transfer evidence: unknown purpose' using errcode = '22023';
  end if;
  if v_key is not null and v_key !~ ('^private/transfer-evidence/' || p_user_id::text || '/[0-9a-f-]{36}\.(jpg|webp)$') then
    raise exception 'transfer evidence: the photo is not the member''s own' using errcode = '42501';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (v_has_location and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180))
     or (p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 100000)) then
    raise exception 'transfer evidence: invalid location' using errcode = '22023';
  end if;
  if v_key is null and not v_has_location then
    raise exception 'transfer evidence: nothing to record' using errcode = '22023';
  end if;
  if (p_photo_taken_at is not null and (p_photo_taken_at > now() + interval '5 minutes' or p_photo_taken_at < now() - interval '1 hour'))
     or (p_located_at is not null and (p_located_at > now() + interval '5 minutes' or p_located_at < now() - interval '1 hour')) then
    raise exception 'transfer evidence: invalid time' using errcode = '22023';
  end if;
  if (select count(*) from public.transfer_evidence e
       where e.user_id = p_user_id and e.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'transfer evidence: too many records' using errcode = '54000';
  end if;

  insert into public.transfer_evidence (user_id, purpose, latitude, longitude, accuracy_m, located_at, photo_key, photo_taken_at,
                                        network_country, user_agent)
  values (p_user_id, p_purpose,
          case when v_has_location then round(p_latitude, 4) end,
          case when v_has_location then round(p_longitude, 4) end,
          case when v_has_location then round(p_accuracy_m, 1) end,
          case when v_has_location then coalesce(p_located_at, now()) end,
          v_key,
          case when v_key is not null then coalesce(p_photo_taken_at, now()) end,
          case when upper(btrim(coalesce(p_network_country, ''))) ~ '^[A-Z]{2}$' then upper(btrim(p_network_country)) end,
          nullif(left(btrim(coalesce(p_user_agent, '')), 400), ''))
  returning id, created_at into v_id, v_created;
  return jsonb_build_object('id', v_id, 'created_at', v_created, 'has_photo', v_key is not null, 'has_location', v_has_location);
end;
$$;
revoke all on function public.transfer_evidence_record(uuid, text, text, timestamptz, numeric, numeric, numeric, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.transfer_evidence_record(uuid, text, text, timestamptz, numeric, numeric, numeric, timestamptz, text, text)
  to service_role;

-- 5. Staff of HIMMIH TRIP may see/manage HS evidence (same as HP/HK/HT).
create or replace function public.transfer_evidence_staff_may(p_source text)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_ok boolean := false;
begin
  if auth.uid() is null then
    return false;
  end if;
  if p_source in (
    'ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions',
    'service_booking_payment_requests'
  ) then
    if to_regprocedure('public.ai_can_manage()') is not null then
      execute 'select public.ai_can_manage()' into v_ok;
    end if;
    if not coalesce(v_ok, false) and to_regprocedure('public.fin_can_view()') is not null then
      execute 'select public.fin_can_view()' into v_ok;
    end if;
    if not coalesce(v_ok, false) and to_regprocedure('public.is_admin()') is not null then
      execute 'select public.is_admin()' into v_ok;
    end if;
  elsif p_source = 'ad_manual_deposits' then
    if to_regprocedure('public.ads_is_staff()') is not null then
      execute 'select public.ads_is_staff()' into v_ok;
    end if;
  elsif p_source in ('business_plan_requests', 'business_credit_requests') then
    if to_regprocedure('public.business_is_staff()') is not null then
      execute 'select public.business_is_staff()' into v_ok;
    end if;
  end if;
  return coalesce(v_ok, false);
end;
$$;
revoke all on function public.transfer_evidence_staff_may(text) from public, anon, authenticated, service_role;

create or replace function public.transfer_evidence_staff_may_manage(p_source text)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_ok boolean := false;
  v_fn text;
  v_candidates text[];
begin
  if auth.uid() is null then
    return false;
  end if;
  v_candidates := case
    when p_source in (
      'ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions',
      'service_booking_payment_requests'
    ) then array['is_admin', 'fin_can_manage', 'ai_can_manage']
    when p_source = 'ad_manual_deposits' then array['ads_is_admin']
    when p_source in ('business_plan_requests', 'business_credit_requests') then array['business_is_admin']
    else array[]::text[] end;
  foreach v_fn in array v_candidates loop
    if to_regprocedure(format('public.%I()', v_fn)) is not null then
      execute format('select public.%I()', v_fn) into v_ok;
      exit when coalesce(v_ok, false);
    end if;
  end loop;
  return coalesce(v_ok, false);
end;
$$;
revoke all on function public.transfer_evidence_staff_may_manage(text) from public, anon, authenticated, service_role;

create or replace function public.transfer_evidence_staff_list(p_references text[])
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.transfer_evidence_staff_may('ai_subscription_requests')
     and not public.transfer_evidence_staff_may('service_booking_payment_requests') then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  return public.transfer_evidence_list(p_references,
    array[
      'ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions',
      'service_booking_payment_requests'
    ]);
end;
$$;
revoke all on function public.transfer_evidence_staff_list(text[]) from public, anon, authenticated, service_role;
grant execute on function public.transfer_evidence_staff_list(text[]) to authenticated;

-- 6. Manual bank/crypto: always mint a real HS reference (no short fallback that skips evidence).
create or replace function public.booking_request_manual_payment(
  p_booking_id uuid,
  p_method text,
  p_proof_note text default null,
  p_crypto_hash text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_b public.bookings%rowtype;
  v_req_id uuid;
  v_ref text;
  v_amount integer;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to pay.');
  end if;
  if p_method is null or p_method not in ('bank', 'crypto') then
    perform public.booking_refuse(422, 'booking_state_invalid', 'Choose bank or crypto.');
  end if;

  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or v_b.user_id is distinct from v_uid then
    perform public.booking_refuse(404, 'booking_unavailable', 'Booking not found.');
  end if;
  if v_b.status is distinct from 'pending_payment' then
    perform public.booking_refuse(409, 'booking_state_invalid', 'This booking is not awaiting payment.');
  end if;
  if v_b.payment_expires_at is not null and v_b.payment_expires_at <= now() then
    update public.bookings
       set status = 'not_completed', not_completed_reason = 'expired',
           cancelled_by = 'system', cancelled_at = now(), cancel_reason = 'payment_expired',
           payment_expires_at = null, updated_at = now()
     where id = v_b.id;
    perform public.booking_refuse(409, 'booking_expired', 'The payment hold expired.');
  end if;

  v_amount := round(coalesce(v_b.price, 0) * 100)::integer;
  if v_amount <= 0 then
    perform public.booking_refuse(422, 'booking_state_invalid', 'Nothing to pay.');
  end if;

  -- Real HS-CODE-NAME-STAMP (date/time + location from freshest HS evidence when present).
  v_ref := public.transfer_reference_new('HS', 'service_booking_payment_requests', v_uid);

  insert into public.service_booking_payment_requests (
    booking_id, user_id, business_id, amount_cents, currency, method, status, reference, proof_note, crypto_hash
  ) values (
    v_b.id, v_uid, v_b.business_id, v_amount, lower(coalesce(v_b.currency, 'usd')),
    p_method, 'pending', v_ref, nullif(btrim(coalesce(p_proof_note, '')), ''),
    nullif(btrim(coalesce(p_crypto_hash, '')), '')
  )
  on conflict do nothing
  returning id into v_req_id;

  if v_req_id is null then
    select id, reference into v_req_id, v_ref
      from public.service_booking_payment_requests
     where booking_id = v_b.id and status = 'pending'
     limit 1;
  end if;

  update public.bookings
     set status = 'pending_approval',
         payment_method = p_method,
         payment_reference = v_ref,
         payment_expires_at = null,
         updated_at = now()
   where id = v_b.id;

  return jsonb_build_object(
    'ok', true,
    'request_id', v_req_id,
    'reference', v_ref,
    'booking_id', v_b.id
  );
end;
$$;
revoke all on function public.booking_request_manual_payment(uuid, text, text, text) from public, anon;
grant execute on function public.booking_request_manual_payment(uuid, text, text, text) to authenticated, service_role;

-- Card path unchanged: booking stays pending_payment until payment_fulfill_service_booking
-- runs from payment_apply_session after HandyPay confirms (webhook / confirm).
