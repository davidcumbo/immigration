-- Panfilo.ai for business: creatives, attach to draft campaigns, submit for review.
-- Same bar as the campaign draft bridge: linked Ads account, member role on that account,
-- panfilo.use + flags. Never bypasses ads_save_creative / ads_submit_campaign checks.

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
  if p_account_id is null or p_capability is null or p_capability not in ('creatives.write', 'campaigns.write', 'campaigns.read') then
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

comment on function public.business_ads_assert_linked_writer(uuid, uuid, text) is
  'Internal: linked active Ads account + Ads capability for Panfilo.ai bridges.';

-- May the member upload a creative image for this linked account? Used by /api/biz/panfilo/media.
create or replace function public.business_ads_can_upload_creative(
  p_org_id uuid,
  p_account_id uuid
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'creatives.write');
  return true;
end;
$$;

revoke all on function public.business_ads_can_upload_creative(uuid, uuid) from public, anon;
grant execute on function public.business_ads_can_upload_creative(uuid, uuid) to authenticated;

create or replace function public.business_ads_list_creatives(
  p_org_id uuid,
  p_account_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.read');
  begin
    return public.ads_list_creatives(p_account_id);
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;
end;
$$;

revoke all on function public.business_ads_list_creatives(uuid, uuid) from public, anon;
grant execute on function public.business_ads_list_creatives(uuid, uuid) to authenticated;

create or replace function public.business_ads_save_creative(
  p_org_id uuid,
  p_account_id uuid,
  p_draft jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
  v_media uuid;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'creatives.write');
  if p_draft is null or jsonb_typeof(p_draft) is distinct from 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  begin
    v_media := nullif(p_draft ->> 'media_asset_id', '')::uuid;
  exception when others then
    raise exception 'business: upload an image for this ad' using errcode = '22023';
  end;
  if v_media is null then
    raise exception 'business: upload an image for this ad' using errcode = '22023';
  end if;

  begin
    -- Always create (null creative id): Panfilo never edits an existing Ads creative.
    v_result := public.ads_save_creative(
      p_account_id,
      null,
      nullif(btrim(coalesce(p_draft ->> 'name', '')), ''),
      v_media,
      nullif(btrim(coalesce(p_draft ->> 'headline', '')), ''),
      nullif(btrim(coalesce(p_draft ->> 'primary_text', '')), ''),
      nullif(btrim(coalesce(p_draft ->> 'cta', '')), ''),
      nullif(btrim(coalesce(p_draft ->> 'destination_url', '')), '')
    );
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;

  perform public.business_audit(
    'ads.creative_from_panfilo',
    p_org_id,
    'ad_creative',
    (v_result ->> 'id')::uuid,
    jsonb_build_object('account_id', p_account_id, 'name', left(coalesce(p_draft ->> 'name', ''), 120))
  );
  return v_result || jsonb_build_object('account_id', p_account_id);
end;
$$;

revoke all on function public.business_ads_save_creative(uuid, uuid, jsonb) from public, anon;
grant execute on function public.business_ads_save_creative(uuid, uuid, jsonb) to authenticated;

comment on function public.business_ads_save_creative(uuid, uuid, jsonb) is
  'Panfilo.ai for business: creates a creative on a linked Ads account. Never publishes a campaign.';

-- Attach up to 5 creatives to a DRAFT campaign (rebuilds the draft from the live row).
create or replace function public.business_ads_attach_creatives(
  p_org_id uuid,
  p_account_id uuid,
  p_campaign_id uuid,
  p_creative_ids uuid[],
  p_expected_version integer
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_c public.ad_campaigns%rowtype;
  v_set public.ad_sets%rowtype;
  v_ids uuid[];
  v_draft jsonb;
  v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.write');
  if p_campaign_id is null or p_creative_ids is null then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(p_creative_ids) x;
  if coalesce(cardinality(v_ids), 0) = 0 or coalesce(cardinality(v_ids), 0) > 5 then
    raise exception 'business: choose between 1 and 5 creatives' using errcode = '22023';
  end if;

  select * into v_c from public.ad_campaigns c
  where c.id = p_campaign_id and c.ad_account_id = p_account_id;
  if v_c.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_c.status not in ('DRAFT', 'PENDING_PAYMENT', 'REJECTED') then
    raise exception 'business: a submitted campaign cannot be edited; withdraw it or duplicate it' using errcode = '22023';
  end if;

  select * into v_set from public.ad_sets s where s.campaign_id = v_c.id order by s.created_at limit 1;

  v_draft := jsonb_build_object(
    'name', v_c.name,
    'objective', v_c.objective,
    'budget_type', v_c.budget_type,
    'budget_cents', v_c.budget_cents,
    'start_at', v_c.start_at,
    'end_at', v_c.end_at,
    'ad_set', case when v_set.id is null then jsonb_build_object(
        'placement_mode', 'AUTO', 'placements', '[]'::jsonb, 'billing_event', 'CPM', 'frequency_cap_per_day', 3, 'targeting', '{}'::jsonb
      ) else jsonb_build_object(
        'placement_mode', v_set.placement_mode,
        'placements', to_jsonb(v_set.placements),
        'billing_event', v_set.billing_event,
        'bid_cents', v_set.bid_cents,
        'frequency_cap_per_day', v_set.frequency_cap_per_day,
        'targeting', coalesce(v_set.targeting, '{}'::jsonb)
      ) end,
    'creative_ids', to_jsonb(v_ids)
  );

  begin
    v_result := public.ads_save_campaign(p_account_id, p_campaign_id, p_expected_version, v_draft);
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;

  perform public.business_audit(
    'ads.creatives_attached_from_panfilo',
    p_org_id,
    'ad_campaign',
    p_campaign_id,
    jsonb_build_object('account_id', p_account_id, 'creative_count', cardinality(v_ids))
  );
  return v_result || jsonb_build_object('account_id', p_account_id, 'campaign_id', p_campaign_id);
end;
$$;

revoke all on function public.business_ads_attach_creatives(uuid, uuid, uuid, uuid[], integer) from public, anon;
grant execute on function public.business_ads_attach_creatives(uuid, uuid, uuid, uuid[], integer) to authenticated;

create or replace function public.business_ads_submit_campaign(
  p_org_id uuid,
  p_account_id uuid,
  p_campaign_id uuid,
  p_expected_version integer
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.write');
  if p_campaign_id is null then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;

  begin
    v_result := public.ads_submit_campaign(p_account_id, p_campaign_id, p_expected_version);
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;

  perform public.business_audit(
    'ads.campaign_submit_from_panfilo',
    p_org_id,
    'ad_campaign',
    p_campaign_id,
    jsonb_build_object('account_id', p_account_id, 'status', v_result ->> 'status')
  );
  return v_result || jsonb_build_object('account_id', p_account_id, 'campaign_id', p_campaign_id);
end;
$$;

revoke all on function public.business_ads_submit_campaign(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.business_ads_submit_campaign(uuid, uuid, uuid, integer) to authenticated;

comment on function public.business_ads_submit_campaign(uuid, uuid, uuid, integer) is
  'Panfilo.ai for business: submits a linked DRAFT campaign for Ads review after the member confirms a card.';

-- Read one campaign (version + creative_ids) so Panfilo can attach/submit safely.
create or replace function public.business_ads_get_campaign(
  p_org_id uuid,
  p_account_id uuid,
  p_campaign_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_result jsonb;
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.read');
  if p_campaign_id is null then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  begin
    v_result := public.ads_get_campaign(p_account_id, p_campaign_id);
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;
  return v_result || jsonb_build_object('account_id', p_account_id);
end;
$$;

revoke all on function public.business_ads_get_campaign(uuid, uuid, uuid) from public, anon;
grant execute on function public.business_ads_get_campaign(uuid, uuid, uuid) to authenticated;
