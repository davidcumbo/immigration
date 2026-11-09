-- Panfilo.ai for business: save a HIMMIH Ads campaign as a DRAFT from Business.
-- The member confirms a card first (Worker); this function only runs with their token.
-- The account must be linked to the organization, active, and the member must have
-- campaigns.write on that Ads account — the same bar as Promote with Ads.

create or replace function public.business_ads_save_campaign_draft(
  p_org_id uuid,
  p_account_id uuid,
  p_draft jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_ok boolean := false;
  v_result jsonb;
begin
  perform public.business_require(p_org_id, 'panfilo.use');
  if not (public.business_flag('business.panfilo.enabled') or public.business_is_staff()) then
    raise exception 'business: Panfilo.ai for business is not open yet' using errcode = '42501';
  end if;
  if not (public.business_flag('business.adsIntegration.enabled') or public.business_is_staff()) then
    raise exception 'business: Ads is not connected to Business yet' using errcode = '42501';
  end if;
  if p_account_id is null or p_draft is null or jsonb_typeof(p_draft) is distinct from 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;

  select true into v_ok
  from public.ad_accounts a
  join public.ad_account_members m on m.ad_account_id = a.id and m.user_id = auth.uid()
  where a.id = p_account_id
    and a.organization_id = p_org_id
    and a.status = 'active'
    and public.ads_role_allows(m.role, 'campaigns.write');
  if not coalesce(v_ok, false) then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;

  begin
    -- Always create (null campaign id): Panfilo never edits an existing Ads campaign.
    v_result := public.ads_save_campaign(p_account_id, null, null, p_draft);
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;

  perform public.business_audit(
    'ads.campaign_draft_from_panfilo',
    p_org_id,
    'ad_campaign',
    (v_result ->> 'id')::uuid,
    jsonb_build_object('account_id', p_account_id, 'name', left(coalesce(p_draft ->> 'name', ''), 120))
  );
  return v_result || jsonb_build_object('account_id', p_account_id);
end;
$$;

revoke all on function public.business_ads_save_campaign_draft(uuid, uuid, jsonb) from public, anon;
grant execute on function public.business_ads_save_campaign_draft(uuid, uuid, jsonb) to authenticated;

comment on function public.business_ads_save_campaign_draft(uuid, uuid, jsonb) is
  'Panfilo.ai for business: creates a DRAFT campaign on a linked Ads account the member can write. Never publishes.';
