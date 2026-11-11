-- Panfilo.ai for business: full Ads ops the member asks for in chat (confirm on a card).
-- Wraps existing Ads RPCs; never bypasses ads_require / money / review rules.

create or replace function public.business_ads_assert_linked_writer(
  p_org_id uuid,
  p_account_id uuid,
  p_capability text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_ok boolean := false;
begin
  perform public.business_require(p_org_id, 'panfilo.use');
  if not (public.business_flag('business.panfilo.enabled') or public.business_is_staff()) then
    raise exception 'business: Panfilo.ai for business is not open yet' using errcode = '42501';
  end if;
  if not (public.business_flag('business.adsIntegration.enabled') or public.business_is_staff()) then
    raise exception 'business: Ads is not connected to Business yet' using errcode = '42501';
  end if;
  if p_account_id is null or p_capability is null or p_capability not in (
    'creatives.write', 'campaigns.write', 'campaigns.read',
    'reports.read', 'billing.read', 'account.read', 'account.manage'
  ) then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;

  select true into v_ok
  from public.ad_accounts a
  join public.ad_account_members m on m.ad_account_id = a.id and m.user_id = auth.uid()
  where a.id = p_account_id
    and a.organization_id = p_org_id
    and a.status = 'active'
    and public.ads_role_allows(m.role, p_capability);
  if not coalesce(v_ok, false) then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.business_ads_assert_linked_writer(uuid, uuid, text) from public, anon, authenticated;

-- ── Reads ────────────────────────────────────────────────────────────────────

create or replace function public.business_ads_list_ad_sets(p_org_id uuid, p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.read');
  begin
    return public.ads_list_ad_sets(p_account_id);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
end;
$$;
revoke all on function public.business_ads_list_ad_sets(uuid, uuid) from public, anon;
grant execute on function public.business_ads_list_ad_sets(uuid, uuid) to authenticated;

create or replace function public.business_ads_report(
  p_org_id uuid,
  p_account_id uuid,
  p_from date,
  p_to date,
  p_campaign_id uuid default null,
  p_placement text default null
) returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'reports.read');
  begin
    return public.ads_report(p_account_id, p_from, p_to, p_campaign_id, p_placement);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
end;
$$;
revoke all on function public.business_ads_report(uuid, uuid, date, date, uuid, text) from public, anon;
grant execute on function public.business_ads_report(uuid, uuid, date, date, uuid, text) to authenticated;

create or replace function public.business_ads_billing_overview(p_org_id uuid, p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'billing.read');
  begin
    return public.ads_billing_overview(p_account_id);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
end;
$$;
revoke all on function public.business_ads_billing_overview(uuid, uuid) from public, anon;
grant execute on function public.business_ads_billing_overview(uuid, uuid) to authenticated;

create or replace function public.business_ads_list_members(p_org_id uuid, p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'account.read');
  begin
    return public.ads_list_members(p_account_id);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
end;
$$;
revoke all on function public.business_ads_list_members(uuid, uuid) from public, anon;
grant execute on function public.business_ads_list_members(uuid, uuid) to authenticated;

create or replace function public.business_ads_account_summary(p_org_id uuid, p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'account.read');
  begin
    return public.ads_account_summary(p_account_id);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
end;
$$;
revoke all on function public.business_ads_account_summary(uuid, uuid) from public, anon;
grant execute on function public.business_ads_account_summary(uuid, uuid) to authenticated;

-- ── Writes (member confirms a Panfilo card first) ────────────────────────────

create or replace function public.business_ads_set_campaign_paused(
  p_org_id uuid, p_account_id uuid, p_campaign_id uuid, p_paused boolean
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.write');
  begin
    v_result := public.ads_set_campaign_paused(p_account_id, p_campaign_id, p_paused);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
  perform public.business_audit(
    case when p_paused then 'ads.campaign_paused_from_panfilo' else 'ads.campaign_resumed_from_panfilo' end,
    p_org_id, 'ad_campaign', p_campaign_id, jsonb_build_object('account_id', p_account_id, 'paused', p_paused)
  );
  return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('id', p_campaign_id, 'account_id', p_account_id, 'paused', p_paused);
end;
$$;
revoke all on function public.business_ads_set_campaign_paused(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.business_ads_set_campaign_paused(uuid, uuid, uuid, boolean) to authenticated;

create or replace function public.business_ads_withdraw_campaign(
  p_org_id uuid, p_account_id uuid, p_campaign_id uuid
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.write');
  begin
    v_result := public.ads_withdraw_campaign(p_account_id, p_campaign_id);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
  perform public.business_audit('ads.campaign_withdrawn_from_panfilo', p_org_id, 'ad_campaign', p_campaign_id,
    jsonb_build_object('account_id', p_account_id));
  return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('id', p_campaign_id, 'account_id', p_account_id);
end;
$$;
revoke all on function public.business_ads_withdraw_campaign(uuid, uuid, uuid) from public, anon;
grant execute on function public.business_ads_withdraw_campaign(uuid, uuid, uuid) to authenticated;

create or replace function public.business_ads_change_campaign_budget(
  p_org_id uuid, p_account_id uuid, p_campaign_id uuid, p_budget_cents bigint, p_expected_version integer
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.write');
  begin
    v_result := public.ads_change_campaign_budget(p_account_id, p_campaign_id, p_budget_cents, p_expected_version);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
  perform public.business_audit('ads.campaign_budget_from_panfilo', p_org_id, 'ad_campaign', p_campaign_id,
    jsonb_build_object('account_id', p_account_id, 'budget_cents', p_budget_cents));
  return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('id', p_campaign_id, 'account_id', p_account_id);
end;
$$;
revoke all on function public.business_ads_change_campaign_budget(uuid, uuid, uuid, bigint, integer) from public, anon;
grant execute on function public.business_ads_change_campaign_budget(uuid, uuid, uuid, bigint, integer) to authenticated;

-- Edit an existing DRAFT/REJECTED/PENDING_PAYMENT campaign (full draft patch via ads_save_campaign).
create or replace function public.business_ads_update_campaign(
  p_org_id uuid,
  p_account_id uuid,
  p_campaign_id uuid,
  p_expected_version integer,
  p_draft jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_c public.ad_campaigns%rowtype;
  v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.write');
  if p_campaign_id is null or p_expected_version is null or p_draft is null or jsonb_typeof(p_draft) is distinct from 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id;
  if v_c.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_c.status not in ('DRAFT', 'PENDING_PAYMENT', 'REJECTED') then
    raise exception 'business: only a draft (or rejected) campaign can be edited; pause, change budget, or withdraw instead' using errcode = '22023';
  end if;
  begin
    v_result := public.ads_save_campaign(p_account_id, p_campaign_id, p_expected_version, p_draft);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
  perform public.business_audit('ads.campaign_updated_from_panfilo', p_org_id, 'ad_campaign', p_campaign_id,
    jsonb_build_object('account_id', p_account_id, 'name', left(coalesce(p_draft ->> 'name', v_c.name, ''), 120)));
  return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('account_id', p_account_id);
end;
$$;
revoke all on function public.business_ads_update_campaign(uuid, uuid, uuid, integer, jsonb) from public, anon;
grant execute on function public.business_ads_update_campaign(uuid, uuid, uuid, integer, jsonb) to authenticated;

create or replace function public.business_ads_update_creative(
  p_org_id uuid,
  p_account_id uuid,
  p_creative_id uuid,
  p_draft jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_cr public.ad_creatives%rowtype;
  v_media uuid;
  v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'creatives.write');
  if p_creative_id is null or p_draft is null or jsonb_typeof(p_draft) is distinct from 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  select * into v_cr from public.ad_creatives c where c.id = p_creative_id and c.ad_account_id = p_account_id;
  if v_cr.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  begin
    v_media := nullif(p_draft ->> 'media_asset_id', '')::uuid;
  exception when others then
    v_media := null;
  end;
  if v_media is null then
    v_media := v_cr.media_asset_id;
  end if;
  if v_media is null then
    raise exception 'business: upload an image for this ad' using errcode = '22023';
  end if;
  begin
    v_result := public.ads_save_creative(
      p_account_id,
      p_creative_id,
      coalesce(nullif(btrim(coalesce(p_draft ->> 'name', '')), ''), v_cr.name),
      v_media,
      coalesce(nullif(btrim(coalesce(p_draft ->> 'headline', '')), ''), v_cr.headline),
      coalesce(nullif(btrim(coalesce(p_draft ->> 'primary_text', '')), ''), v_cr.primary_text),
      coalesce(nullif(btrim(coalesce(p_draft ->> 'cta', '')), ''), v_cr.cta),
      coalesce(nullif(btrim(coalesce(p_draft ->> 'destination_url', '')), ''), v_cr.destination_url)
    );
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
  perform public.business_audit('ads.creative_updated_from_panfilo', p_org_id, 'ad_creative', p_creative_id,
    jsonb_build_object('account_id', p_account_id));
  return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('account_id', p_account_id, 'id', p_creative_id);
end;
$$;
revoke all on function public.business_ads_update_creative(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.business_ads_update_creative(uuid, uuid, uuid, jsonb) to authenticated;

create or replace function public.business_ads_request_verification(
  p_org_id uuid,
  p_account_id uuid,
  p_requested_level text,
  p_legal_name text,
  p_registration_number text,
  p_website_url text,
  p_country_code text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'account.manage');
  begin
    v_result := public.ads_request_verification(
      p_account_id, p_requested_level, p_legal_name, p_registration_number, p_website_url, p_country_code
    );
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
  perform public.business_audit('ads.verification_from_panfilo', p_org_id, 'ad_account', p_account_id,
    jsonb_build_object('level', left(coalesce(p_requested_level, ''), 40)));
  return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('account_id', p_account_id);
end;
$$;
revoke all on function public.business_ads_request_verification(uuid, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.business_ads_request_verification(uuid, uuid, text, text, text, text, text) to authenticated;
