-- C2: verification asks for an identity document, a selfie and a profession proof.
-- The keys point at private R2 objects. Staff read them through a signed URL.

alter table public.specialist_verifications
  add column if not exists id_document_key text,
  add column if not exists selfie_key text,
  add column if not exists profession_key text;

create or replace function public.specialist_doc_key_ok(p_key text, p_uid uuid)
returns boolean
language sql
immutable
as $$
  select p_key is not null
     and p_uid is not null
     and p_key ~ ('^private/specialist-docs/' || p_uid::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$');
$$;

revoke all on function public.specialist_doc_key_ok(text, uuid) from public, anon;
grant execute on function public.specialist_doc_key_ok(text, uuid) to authenticated, service_role;

drop function if exists public.specialist_request_verification(
  uuid, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz
);

create function public.specialist_request_verification(
  p_business_id uuid,
  p_legal_name text,
  p_country_code text,
  p_tax_id text,
  p_registration_number text default null,
  p_website_url text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null,
  p_located_at timestamptz default null,
  p_id_document_key text default null,
  p_selfie_key text default null,
  p_profession_key text default null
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

  if not public.specialist_doc_key_ok(p_id_document_key, v_uid)
     or not public.specialist_doc_key_ok(p_selfie_key, v_uid)
     or not public.specialist_doc_key_ok(p_profession_key, v_uid) then
    perform public.specialist_refuse(422, 'docs_required', 'specialist: send the identity document, the selfie and the profession proof');
  end if;

  if exists (select 1 from public.specialist_verifications v
              where v.country_code = p_country_code and v.tax_id = v_tax and v.status in ('PENDING', 'APPROVED')) then
    perform public.specialist_refuse(409, 'tax_id_taken', 'specialist: this tax ID is already used by another specialist page on HIMMIH');
  end if;

  insert into public.specialist_verifications
    (business_id, legal_name, country_code, tax_id, registration_number, website_url, submitted_by,
     id_document_key, selfie_key, profession_key)
  values (p_business_id, btrim(p_legal_name), p_country_code, v_tax, v_registration, v_website, v_uid,
          p_id_document_key, p_selfie_key, p_profession_key)
  returning id into v_id;

  if v_has_location then
    insert into public.specialist_verification_locations (verification_id, latitude, longitude, accuracy_m, located_at)
    values (v_id, round(p_latitude::numeric, 6)::double precision, round(p_longitude::numeric, 6)::double precision,
            round(p_accuracy_m::numeric, 1)::double precision, p_located_at);
  end if;

  perform public.specialist_verification_log('verification.requested', p_business_id, v_id, 'owner',
    jsonb_build_object('country_code', p_country_code, 'location_recorded', v_has_location, 'docs_recorded', true));
  return jsonb_build_object('id', v_id);
exception
  when unique_violation then
    get stacked diagnostics v_index = constraint_name;
    if v_index = 'specialist_verifications_one_live_tax_id' then
      perform public.specialist_refuse(409, 'tax_id_taken', 'specialist: this tax ID is already used by another specialist page on HIMMIH');
    end if;
    perform public.specialist_refuse(409, 'already_pending', 'specialist: a verification request is already under review');
end;
$$;

revoke all on function public.specialist_request_verification(
  uuid, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz,
  text, text, text
) from public, anon;
grant execute on function public.specialist_request_verification(
  uuid, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz,
  text, text, text
) to authenticated;

-- Staff detail includes the private keys. The Worker mints the signed URL.
do $patch$
declare
  v_def text;
  v_sig regprocedure := 'public.specialist_admin_verification_detail(uuid)'::regprocedure;
  v_needle text := $n$'revoked_by', (select p.full_name from public.profiles p where p.id = v_ver.revoked_by)$n$;
  v_insert text := $i$'revoked_by', (select p.full_name from public.profiles p where p.id = v_ver.revoked_by),
      'id_document_key', v_ver.id_document_key,
      'selfie_key', v_ver.selfie_key,
      'profession_key', v_ver.profession_key$i$;
begin
  v_def := pg_get_functiondef(v_sig);
  if position('id_document_key' in v_def) > 0 then
    return;
  end if;
  if position(v_needle in v_def) = 0 then
    raise exception 'specialist detail: needle not found';
  end if;
  execute replace(v_def, v_needle, v_insert);
end
$patch$;
