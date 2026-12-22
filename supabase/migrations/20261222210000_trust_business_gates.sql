-- Business gates on the trust spine.
-- Jobs stay draft until the organization has a tax ID and a member email on the website domain.
-- Legal services need trust level 3, a price, a duration, and what is included and excluded.
-- Listing copy may not promise a guaranteed visa or job.
-- A product or accommodation needs a real photo and a clear price before it can go live.
-- Two distinct "paid and did not receive" reports freeze the seller.

create or replace function public.trust_guarantee_claim(p_text text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(p_text, '') ~* '(100\s*%|guarantee|garanti|garantiz|visa garantid|visto garantid)'
     and coalesce(p_text, '') ~* '(visa|visto|approv|aprova|aprobac|job|emprego|empleo|trabalho|trabajo|residen|citizenship|cidadania|nationalit|nacionalidad|admission|admissao|admision|permit|autorizacao)';
$$;

revoke all on function public.trust_guarantee_claim(text) from public, anon;
grant execute on function public.trust_guarantee_claim(text) to authenticated, service_role;

create or replace function public.trust_business_is_legal(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from public.business_profiles b
     where b.id = p_business_id
       and (
         lower(coalesce(b.category, '')) = 'legal'
         or 'legal' = any (coalesce(b.categories, '{}'::text[]))
       )
  );
$$;

revoke all on function public.trust_business_is_legal(uuid) from public, anon;
grant execute on function public.trust_business_is_legal(uuid) to authenticated, service_role;

create or replace function public.business_website_host(p_url text)
returns text
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v text := lower(btrim(coalesce(p_url, '')));
begin
  if v = '' then
    return null;
  end if;
  v := regexp_replace(v, '^https://', '');
  v := regexp_replace(v, '^http://', '');
  v := split_part(v, '/', 1);
  v := split_part(v, ':', 1);
  v := regexp_replace(v, '^www\.', '');
  if v !~ '^[a-z0-9.-]+\.[a-z]{2,}$' then
    return null;
  end if;
  if v in ('gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com', 'live.com') then
    return null;
  end if;
  return v;
end;
$$;

revoke all on function public.business_website_host(text) from public, anon;
grant execute on function public.business_website_host(text) to authenticated, service_role;

create or replace function public.business_job_publish_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_site text;
  v_host text;
begin
  if new.status is distinct from 'OPEN' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'OPEN' then
    return new;
  end if;

  if not exists (
    select 1 from public.organization_tax_ids t
     where t.organization_id = new.organization_id
       and nullif(btrim(t.tax_id), '') is not null
  ) then
    raise exception 'business: add a tax ID before publishing jobs' using errcode = '42501';
  end if;

  select o.website_url into v_site from public.organizations o where o.id = new.organization_id;
  v_host := public.business_website_host(v_site);
  if v_host is null then
    raise exception 'business: add the organization website before publishing jobs' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.organization_members m
      join auth.users u on u.id = m.user_id
     where m.organization_id = new.organization_id
       and u.email_confirmed_at is not null
       and (
         lower(split_part(u.email, '@', 2)) = v_host
         or lower(split_part(u.email, '@', 2)) like '%.' || v_host
       )
  ) then
    raise exception 'business: use an email on the organization website domain before publishing jobs' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.business_job_publish_guard() from public, anon, authenticated;

drop trigger if exists business_job_publish_guard on public.talent_jobs;
create trigger business_job_publish_guard
  before insert or update of status on public.talent_jobs
  for each row execute function public.business_job_publish_guard();

-- Legal bookable services: level 3, a price, the session length already required, no guarantee copy.
do $patch$
declare
  v_def text;
  v_sig regprocedure := 'public.service_save(jsonb, uuid)'::regprocedure;
  v_needle text := 'perform public.community_rate_limit(''service.save'', 30, 3600);';
  v_insert text := $i$
  if public.trust_guarantee_claim(coalesce(v_service.title, '') || ' ' || coalesce(v_service.description, '')) then
    perform public.booking_refuse(422, 'service_guarantee_claim', 'A service cannot promise a guaranteed visa or job.', 'description');
  end if;
  if public.trust_business_is_legal(v_service.business_id) then
    if public.trust_level_of(v_uid) < 3 then
      perform public.booking_refuse(403, 'trust_l3_legal', 'Legal services need a specialist account.');
    end if;
    if v_service.price is null or v_service.price <= 0 then
      perform public.booking_refuse(422, 'service_field_invalid', 'A legal service needs a price.', 'price');
    end if;
    if v_service.session_minutes is null then
      perform public.booking_refuse(422, 'service_field_invalid', 'Choose a session length.', 'session_minutes');
    end if;
  end if;

  perform public.community_rate_limit('service.save', 30, 3600);
$i$;
begin
  v_def := pg_get_functiondef(v_sig);
  if position('service_guarantee_claim' in v_def) > 0 then
    return;
  end if;
  if position(v_needle in v_def) = 0 then
    raise exception 'service_save: rate-limit needle not found';
  end if;
  execute replace(v_def, v_needle, v_insert);
end
$patch$;

create or replace function public.trust_menu_service_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business uuid;
  v_owner uuid;
  v_legal boolean;
begin
  select m.business_id into v_business from public.interactive_menus m where m.id = new.menu_id;
  select b.owner_id into v_owner from public.business_profiles b where b.id = v_business;
  v_legal := public.trust_business_is_legal(v_business);

  if public.trust_guarantee_claim(coalesce(new.name, '') || ' ' || coalesce(new.description, '')) then
    raise exception 'A service cannot promise a guaranteed visa or job.' using errcode = '22023';
  end if;

  if v_legal then
    if public.trust_level_of(coalesce(auth.uid(), v_owner)) < 3 then
      raise exception 'Legal services need a specialist account.' using errcode = '42501';
    end if;
    if new.price is null or new.price <= 0 then
      raise exception 'A legal service needs a price.' using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(new.time, '')), '') is null then
      raise exception 'A legal service needs a duration.' using errcode = '22023';
    end if;
    if new.includes is null or cardinality(new.includes) < 1 then
      raise exception 'A legal service needs what is included.' using errcode = '22023';
    end if;
    if new.requirements is null or cardinality(new.requirements) < 1 then
      raise exception 'A legal service needs what is excluded.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.trust_menu_service_guard() from public, anon, authenticated;

drop trigger if exists trust_menu_service_guard on public.menu_services;
create trigger trust_menu_service_guard
  before insert or update on public.menu_services
  for each row execute function public.trust_menu_service_guard();

create or replace function public.trust_market_listing_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid;
begin
  if public.trust_guarantee_claim(coalesce(new.name, '') || ' ' || coalesce(new.description, '')) then
    raise exception 'business: a listing cannot promise a guaranteed visa or job' using errcode = '22023';
  end if;
  if new.price is null or new.price < 0.10 then
    raise exception 'business: check the price and currency' using errcode = '22023';
  end if;
  if new.status = 'active' then
    if coalesce(new.image, '') = '' then
      raise exception 'business: add a photo before publishing' using errcode = '22023';
    end if;
    v_owner := coalesce(new.seller_id, public.market_org_owner(new.organization_id));
    if v_owner is not null and public.trust_feature_restricted('sell', v_owner) then
      raise exception 'business: this seller cannot publish listings' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.trust_market_listing_guard() from public, anon, authenticated;

drop trigger if exists trust_market_listing_guard on public.market_items;
create trigger trust_market_listing_guard
  before insert or update on public.market_items
  for each row execute function public.trust_market_listing_guard();

create or replace function public.trust_accommodation_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.price is null or new.price <= 0 then
    raise exception 'An accommodation needs a clear price.' using errcode = '22023';
  end if;
  -- A freeze may move a live listing back to pending. The seller may not put one up again.
  if new.owner_id is not null and public.trust_feature_restricted('sell', new.owner_id) then
    if tg_op = 'INSERT' or (new.status = 'active' and old.status is distinct from 'active') then
      raise exception 'This seller cannot publish listings.' using errcode = '42501';
    end if;
  end if;
  if new.status = 'active' then
    if new.images is null or cardinality(new.images) < 1 or exists (
      select 1 from unnest(new.images) img where nullif(btrim(img), '') is null
    ) then
      raise exception 'An accommodation needs a real photo before it can go live.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.trust_accommodation_guard() from public, anon, authenticated;

drop trigger if exists trust_accommodation_guard on public.accommodations;
create trigger trust_accommodation_guard
  before insert or update on public.accommodations
  for each row execute function public.trust_accommodation_guard();

create or replace function public.trust_freeze_seller(p_user_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into public.restrictions (user_id, feature, until, reason)
  values (p_user_id, 'sell', now() + interval '100 years', left(btrim(p_reason), 500))
  on conflict (user_id, feature) do update
    set until = excluded.until,
        reason = excluded.reason;

  update public.market_items m
     set status = 'paused', updated_at = now()
   where m.status = 'active'
     and (
       m.seller_id = p_user_id
       or m.organization_id in (
         select o.id from public.organizations o where o.created_by = p_user_id
       )
     );

  update public.accommodations a
     set status = 'pending'
   where a.owner_id = p_user_id
     and a.status = 'active';
end;
$$;

revoke all on function public.trust_freeze_seller(uuid, text) from public, anon, authenticated;

create or replace function public.trust_report_listing(p_target_type text, p_target_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_seller uuid;
  v_count integer;
begin
  if v_uid is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"401","message":"Sign in to report a listing.","hint":"auth_required"}',
      detail  = '{"status":401,"headers":{}}';
  end if;
  if p_target_type not in ('product', 'accommodation') or p_target_id is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Choose a listing to report.","hint":"report_target"}',
      detail  = '{"status":422,"headers":{}}';
  end if;
  if v_reason not in ('paid_not_received', 'suspicious') then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"Choose a report reason.","hint":"report_reason"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  if p_target_type = 'product' then
    select coalesce(m.seller_id, public.market_org_owner(m.organization_id))
      into v_seller
      from public.market_items m
     where m.id = p_target_id;
  else
    select a.owner_id into v_seller from public.accommodations a where a.id = p_target_id;
  end if;
  if v_seller is null then
    raise sqlstate 'PGRST' using
      message = '{"code":"404","message":"No such listing.","hint":"report_missing"}',
      detail  = '{"status":404,"headers":{}}';
  end if;
  if v_seller = v_uid then
    raise sqlstate 'PGRST' using
      message = '{"code":"422","message":"You cannot report your own listing.","hint":"report_own"}',
      detail  = '{"status":422,"headers":{}}';
  end if;

  if exists (
    select 1 from public.moderation_reports r
     where r.reporter_id = v_uid
       and r.target_type = p_target_type
       and r.target_id = p_target_id
  ) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  insert into public.moderation_reports (reporter_id, target_type, target_id, reason, status)
  values (v_uid, p_target_type, p_target_id, v_reason, 'pending');

  if v_reason = 'paid_not_received' then
    select count(distinct r.reporter_id) into v_count
      from public.moderation_reports r
     where r.reason = 'paid_not_received'
       and r.status <> 'dismissed'
       and (
         (r.target_type = 'accommodation' and r.target_id in (
            select a.id from public.accommodations a where a.owner_id = v_seller
         ))
         or (r.target_type = 'product' and r.target_id in (
            select m.id from public.market_items m
             where coalesce(m.seller_id, public.market_org_owner(m.organization_id)) = v_seller
         ))
       );
    if v_count >= 2 then
      perform public.trust_freeze_seller(v_seller, 'Two buyers reported payment without delivery.');
    end if;
  end if;

  return jsonb_build_object('ok', true, 'frozen', coalesce(v_count, 0) >= 2);
end;
$$;

revoke all on function public.trust_report_listing(text, uuid, text) from public, anon;
grant execute on function public.trust_report_listing(text, uuid, text) to authenticated, service_role;
